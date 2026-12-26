"""Planlagt 'hjerteslag' til serverless-drift. Kaldes af Vercel Cron og/eller GitHub Actions – aldrig af brugere."""
from __future__ import annotations

from typing import Literal

import asyncio
import hmac
import logging
import os

from fastapi import APIRouter, Header, HTTPException, Query

from app.core.config import get_settings

router = APIRouter(prefix="/api/cron", tags=["cron"])
log = logging.getLogger("jarvis.cron")

# GitHub Actions kan bevise, hvem der kalder, med et kortlivet OIDC-token (signeret af GitHub). Så kræver
# hjerteslaget hvert 15. minut ingen hemmelighed i GitHub: kun workflowet cron-tick.yml på main i dit eget repo
# får adgang. Forks har et andet "repository"-claim og afvises.
GH_ISSUER = "https://token.actions.githubusercontent.com"
GH_AUDIENCE = "jarvis-cron"
_jwks = None


def _gh_repo() -> str:
    return os.environ.get("CRON_GITHUB_REPO", "ReneGardos/jarvis")


def check_github_claims(claims: dict, repo: str) -> bool:
    """Ren funktion: er tokenet fra cron-workflowet på main i det rigtige repo?"""
    return (claims.get("repository", "").lower() == repo.lower()
            and claims.get("ref") == "refs/heads/main"
            and str(claims.get("workflow_ref", "")).lower().startswith(f"{repo}/.github/workflows/cron-tick.yml@".lower())
            and claims.get("event_name") in ("schedule", "workflow_dispatch"))


def _verify_github_sync(token: str) -> dict:
    import jwt
    global _jwks
    if _jwks is None:
        _jwks = jwt.PyJWKClient(f"{GH_ISSUER}/.well-known/jwks", cache_keys=True, timeout=10)
    key = _jwks.get_signing_key_from_jwt(token)
    return jwt.decode(token, key.key, algorithms=["RS256"], audience=GH_AUDIENCE, issuer=GH_ISSUER)


async def _github_ok(token: str) -> bool:
    if token.count(".") != 2 or len(token) > 8000:
        return False
    try:
        claims = await asyncio.to_thread(_verify_github_sync, token)
    except Exception as e:  # noqa: BLE001 – ugyldigt/udløbet token eller GitHub utilgængelig
        log.info("GitHub-token afvist: %s", type(e).__name__)
        return False
    return check_github_claims(claims, _gh_repo())


def _authorized(authorization: str | None) -> bool:
    s = get_settings()
    given = (authorization or "").removeprefix("Bearer ").strip().encode()
    # en manglende eller for svag nøgle tæller ikke; er ingen sat, er endpointet slået fra (bortset fra GitHubs token)
    keys = [k for k in (s.cron_secret, s.cron_secret_clock) if k and len(k) >= 24]
    return any([hmac.compare_digest(given, k.encode()) for k in keys])


@router.api_route("/tick", methods=["GET", "POST"])
async def tick(authorization: str | None = Header(default=None)):
    if not _authorized(authorization) and not await _github_ok((authorization or "").removeprefix("Bearer ").strip()):
        raise HTTPException(401, "Ikke tilladt")
    from app.services.automation import tick as run_tick
    return await run_tick()


@router.api_route("/selftest", methods=["GET", "POST"])
async def selftest(authorization: str | None = Header(default=None)):
    """Prøver agent-motoren mod de rigtige tjenester: modelkald med værktøjer, websøgning og et endeligt svar.
    Kun læse-værktøjer, ingen brugerdata, intet gemmes ud over forbrugstal. Samme adgangskontrol som /tick."""
    if not _authorized(authorization) and not await _github_ok((authorization or "").removeprefix("Bearer ").strip()):
        raise HTTPException(401, "Ikke tilladt")
    import time
    from dataclasses import replace

    from sqlalchemy import select

    from app.agents.definitions import AGENTS
    from app.agents.runtime import run_agent
    from app.db.models import User
    from app.db.session import SessionLocal
    from app.db.tenant import system_session, user_session
    from app.services.assistant import make_llm
    from app.tools.framework import ToolContext
    from app.tools.framework import registry as tools

    out: dict = {"ok": False, "steps": []}
    t0 = time.monotonic()
    try:
        async with system_session(SessionLocal) as s:
            uid = await s.scalar(select(User.id).order_by(User.id).limit(1))
        async with user_session(SessionLocal, uid) as db:
            db.info["mode"] = "best"
            agent = replace(AGENTS["assistant"], tools=["current_time", "web_search"], max_steps=4)
            spans: list[dict] = []
            base = make_llm(db, None, "selftest")[0]

            async def llm(messages, tier, json_mode):
                try:
                    r = await base(messages, tier, json_mode)
                    spans.append({"llm": "ok", "tegn": len(r)})
                    return r
                except Exception as e:  # noqa: BLE001
                    spans.append({"llm": "fejl", "error": f"{type(e).__name__}: {e}"[:300]})
                    raise

            ctx = ToolContext(actor="agent", agent="assistant", db=db)
            res = await run_agent(agent, "Hvilken ugedag er det i dag (brug current_time)? Søg derefter på nettet efter "
                                         "Danmarks indbyggertal ifølge Danmarks Statistik, og svar kort med tallet og kilden.",
                                  [], ctx, tools, llm)
            out["steps"] = [{"tool": x.get("tool"), "ok": x.get("ok"), "error": (x.get("error") or "")[:300], "ms": x.get("ms")}
                            for x in res.steps]
            out["llm"] = spans
            out["answer"] = res.text[:700]
            out["ok"] = bool(res.text.strip()) and any(x.get("tool") == "web_search" and x.get("ok") for x in res.steps)
            # Firma-agent med HELE sin værktøjskasse (prøver at alle værktøjsskemaer accepteres). Kun læsning er tilladt.
            try:
                from app.core.policy import PolicyConfig, Risk
                boss = replace(AGENTS["executive"], max_steps=3)
                fctx = ToolContext(actor="agent", agent="executive", db=db, policy=PolicyConfig(auto_allow_max=Risk.READ))
                n0 = len(spans)
                fres = await run_agent(boss, "Brug værktøjet company_status én gang, og svar med én sætning om, hvor mange "
                                             "agenter firmaet har. Brug ingen andre værktøjer.", [], fctx, tools, llm)
                out["firm"] = {"ok": bool(fres.text.strip()) and any(x.get("ok") for x in fres.steps), "tools": len(boss.tools),
                               "steps": [{"tool": x.get("tool"), "ok": x.get("ok"), "error": (x.get("error") or "")[:200]} for x in fres.steps],
                               "llm": spans[n0:], "answer": fres.text[:300]}
            except Exception as e:  # noqa: BLE001
                out["firm"] = {"ok": False, "error": f"{type(e).__name__}: {e}"[:400]}
    except Exception as e:  # noqa: BLE001
        out["error"] = f"{type(e).__name__}: {e}"[:500]
        out["llm"] = locals().get("spans", [])
    out["s"] = round(time.monotonic() - t0, 1)
    return out


async def _guard(authorization: str | None) -> None:
    if not _authorized(authorization) and not await _github_ok((authorization or "").removeprefix("Bearer ").strip()):
        raise HTTPException(401, "Ikke tilladt")


async def _owner_db():
    """Session som ejeren (første super_admin) – det er ejerens GitHub-forbindelse, og beskeden skal til ham."""
    from sqlalchemy import select

    from app.db.models import User
    from app.db.session import SessionLocal
    from app.db.tenant import system_session
    async with system_session(SessionLocal) as s:
        return SessionLocal, await s.scalar(select(User.id).where(User.role == "super_admin").order_by(User.id).limit(1))


@router.api_route("/selfdev", methods=["GET", "POST"])
async def selfdev_step(authorization: str | None = Header(default=None)):
    """Ét skridt i den selvkørende udvikling (find idé, byg, ret testfejl eller meld klar)."""
    await _guard(authorization)
    from app.db.tenant import user_session
    from app.services import selfdev_auto
    factory, uid = await _owner_db()
    async with user_session(factory, uid) as db:
        return await selfdev_auto.step(db, chain=True)


@router.api_route("/selftest-teknik", methods=["GET", "POST"])
async def selftest_teknik(first: int = 0, n: int = 3, authorization: str | None = Header(default=None)):
    """Måler, hvor godt den rigtige AI læser typeskilte (tegnede prøvefotos med kendt facit). Ingen brugerdata, intet gemmes ud over forbrugstal."""
    await _guard(authorization)
    from app.db.tenant import user_session
    from app.engineering import selftest as T
    factory, uid = await _owner_db()
    async with user_session(factory, uid) as db:
        return await T.run(db, max(0, first), max(1, min(3, n)))


@router.api_route("/selftest-selfdev", methods=["GET", "POST"])
async def selftest_selfdev(what: Literal["aendring", "import", "logik", "udgiv"] = "aendring",
                           model: str = Query(default="", pattern=r"^[a-z0-9./-]{0,40}$"), authorization: str | None = Header(default=None)):
    """Prøver selvudviklingen mod rigtig GitHub og rigtig AI med faste, harmløse opgaver (se selfdev.SELFTESTS)."""
    await _guard(authorization)
    from app.db.tenant import user_session
    from app.services import selfdev
    factory, uid = await _owner_db()
    async with user_session(factory, uid) as db:
        return await selfdev.selftest(db, what, model)
