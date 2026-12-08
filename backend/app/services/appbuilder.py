"""App-bygger: Jarvis laver rigtige apps i ejerens eget GitHub-repo, udgiver dem og retter dem løbende.

Flow (som når man beder Claude om at bygge noget):
  opret  → AI skriver alle filer → nyt repo (emne 'jarvis-app') → udgiv (Vercel hvis nøgle, ellers GitHub Pages)
  ret    → læs repoets filer → AI returnerer ændrede filer → ét commit på main → auto-deploy
  fortryd→ nyt commit der genskaber forrige version (historikken bevares)

Rene hjælpefunktioner (slugify, safe_path, parse_plan, select_context, detect_framework) testes uden netværk.
"""
from __future__ import annotations

import asyncio
import json
import posixpath
import re
from typing import Any

TOPIC = "jarvis-app"
MAX_FILES = 80
MAX_FILE = 300_000
MAX_TOTAL = 4_000_000
CONTEXT_CHARS = 110_000

TEXT_EXT = {".html", ".htm", ".css", ".scss", ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".json", ".md", ".txt",
            ".svg", ".xml", ".yml", ".yaml", ".toml", ".py", ".vue", ".svelte", ".webmanifest", ".env.example",
            ".gitignore", ".nojekyll", ".csv", ".sql", ".sh"}
SKIP_DIRS = ("node_modules/", "dist/", "build/", ".next/", ".vercel/", "coverage/", ".git/")
SKIP_FILES = {"package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb"}


class AppError(Exception):
    """Fejl der kan vises direkte til brugeren."""


# ------------------------------------------------------------------ rene hjælpefunktioner
def slugify(name: str) -> str:
    s = (name or "").strip().lower()
    for a, b in (("æ", "ae"), ("ø", "oe"), ("å", "aa"), ("é", "e"), ("ü", "u"), ("ö", "o"), ("ä", "a")):
        s = s.replace(a, b)
    s = re.sub(r"[^a-z0-9-]+", "-", s)
    s = re.sub(r"-{2,}", "-", s).strip("-")[:60].strip("-")
    return s or "jarvis-app"


def safe_path(p: Any) -> str:
    """Kun almindelige relative stier i repoet. Workflows og .git er udelukket (kræver ekstra rettigheder/farligt)."""
    if not isinstance(p, str):
        raise AppError("Ugyldigt filnavn")
    raw = p.strip().replace("\\", "/")
    if raw.startswith("./"):
        raw = raw[2:]
    if not raw or raw.startswith("/") or len(raw) > 200 or any(ord(c) < 32 for c in raw):
        raise AppError(f"Ugyldigt filnavn: {p!r}")
    norm = posixpath.normpath(raw)
    if norm != raw.rstrip("/") or norm.startswith("..") or "/../" in f"/{norm}/":
        raise AppError(f"Ugyldig sti: {p!r}")
    if norm == ".git" or norm.startswith(".git/") or norm.startswith(".github/workflows"):
        raise AppError(f"Jarvis må ikke skrive til {norm}")
    return norm


def _json_from(text: str) -> dict:
    t = (text or "").strip()
    m = re.search(r"```(?:json)?\s*(\{.*\})\s*```", t, re.S)
    if m:
        t = m.group(1)
    elif not t.startswith("{"):
        i, j = t.find("{"), t.rfind("}")
        t = t[i:j + 1] if i >= 0 and j > i else t
    try:
        d = json.loads(t)
    except json.JSONDecodeError as e:
        raise AppError(f"AI'en svarede ikke med gyldig JSON ({e.msg})") from e
    if not isinstance(d, dict):
        raise AppError("AI'en svarede ikke med et JSON-objekt")
    return d


def parse_plan(text: str, *, allow_empty: bool = False) -> dict:
    """AI-svar → {files: {sti: indhold}, delete: [sti], summary, commit}. Validerer stier og størrelser."""
    d = _json_from(text)
    raw = d.get("files") or []
    if isinstance(raw, dict):
        raw = [{"path": k, "content": v} for k, v in raw.items()]
    if not isinstance(raw, list):
        raise AppError("'files' skal være en liste")
    files: dict[str, str] = {}
    for f in raw:
        if not isinstance(f, dict) or not isinstance(f.get("content"), str):
            raise AppError("Hver fil skal have 'path' og 'content'")
        path = safe_path(f.get("path"))
        limit = 900_000 if f["content"].startswith("data:") else MAX_FILE     # billeder som data:-URL fylder ~1,37×
        if len(f["content"]) > limit:
            raise AppError(f"{path} er for stor")
        files[path] = f["content"]
    deletes = [safe_path(p) for p in (d.get("delete") or []) if isinstance(p, str)]
    if len(files) > MAX_FILES:
        raise AppError(f"For mange filer ({len(files)})")
    if sum(len(c) for c in files.values()) > MAX_TOTAL:
        raise AppError("Appen er for stor til ét commit")
    if not files and not deletes and not allow_empty:
        raise AppError("AI'en lavede ingen ændringer")
    summary = str(d.get("summary") or "").strip()[:2000]
    commit = str(d.get("commit") or summary.split("\n")[0] or "Opdateret af Jarvis").strip()[:120]
    return {"files": files, "delete": [p for p in deletes if p not in files], "summary": summary, "commit": commit}


def is_text_path(path: str) -> bool:
    name = path.rsplit("/", 1)[-1].lower()
    if name in SKIP_FILES or any(path.startswith(d) or f"/{d}" in path for d in SKIP_DIRS):
        return False
    if name in {"readme", "license", "dockerfile", "makefile", ".gitignore", ".nojekyll"}:
        return True
    return any(name.endswith(ext) for ext in TEXT_EXT)


def _priority(path: str) -> tuple:
    top = ("index.html", "package.json", "README.md", "vite.config.js", "next.config.js", "manifest.webmanifest")
    return (0 if path in top else 1 if path.startswith(("src/", "app/", "pages/", "components/")) else 2,
            path.count("/"), path)


def select_context(tree: list[dict], max_chars: int = CONTEXT_CHARS) -> list[str]:
    """Vælger de tekstfiler AI'en skal se ved en ændring – vigtigste først, inden for et tegnbudget."""
    picked, used = [], 0
    for it in sorted((t for t in tree if t.get("type") == "blob" and is_text_path(t.get("path", ""))),
                     key=lambda t: _priority(t["path"])):
        size = int(it.get("size") or 0)
        if size > MAX_FILE or used + size > max_chars:
            continue
        picked.append(it["path"])
        used += size
    return picked


def detect_framework(files: dict[str, str]) -> str | None:
    """Til Vercel-projektet: nextjs / vite / create-react-app / None (statisk)."""
    pkg = files.get("package.json")
    if not pkg:
        return None
    try:
        p = json.loads(pkg)
    except json.JSONDecodeError:
        return None
    deps = {**(p.get("dependencies") or {}), **(p.get("devDependencies") or {})}
    if "next" in deps:
        return "nextjs"
    if "vite" in deps:
        return "vite"
    if "react-scripts" in deps:
        return "create-react-app"
    return None


MEDIA = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
         ".ico": "image/x-icon", ".avif": "image/avif", ".mp3": "audio/mpeg", ".woff2": "font/woff2", ".woff": "font/woff"}
MAX_MEDIA = 600_000
_DATA = re.compile(r"^data:[\w.+/-]+(?:;[\w=.-]+)*;base64,([A-Za-z0-9+/=\s]+)$")


def mime_of(path: str) -> str:
    return MEDIA.get(posixpath.splitext(path.lower())[1], "application/octet-stream")


def data_url_base64(content: str) -> str | None:
    """base64-delen af en data:-URL (billeder fra Webstudiet) – ellers None (almindelig tekstfil)."""
    if not isinstance(content, str) or not content.startswith("data:"):
        return None
    m = _DATA.match(content.strip())
    return re.sub(r"\s+", "", m.group(1)) if m else None


def files_block(files: dict[str, str]) -> str:
    return "\n\n".join(f"=== {p} ===\n{c}" for p, c in files.items())


RULES = """Svar KUN med ét JSON-objekt:
{"files": [{"path": "sti/fil.ext", "content": "HELE filens indhold"}], "delete": ["sti"], "summary": "kort forklaring på dansk til brugeren", "commit": "kort commit-besked"}
Regler:
- Skriv komplette, fungerende filer – aldrig "..." eller "resten uændret".
- Ingen hemmeligheder/nøgler i koden. Ingen filer i .github/workflows.
- Mobilvenligt, tilgængeligt (labels, kontrast), pænt moderne design. Dansk tekst i appen medmindre andet ønskes.
- Gem brugerdata i localStorage hvis appen skal huske noget og der ikke er en server."""

TARGET_RULES = {
    "pages": "Udgives på GitHub Pages: KUN statiske filer (HTML/CSS/JS), intet build-trin, ingen npm. index.html i roden. "
             "Brug relative stier (./style.css). Biblioteker må hentes fra CDN (esm.sh, cdn.jsdelivr.net).",
    "vercel": "Udgives på Vercel, som bygger automatisk. Foretræk statiske filer når det er nok; ellers Vite + React "
              "(package.json med build-script) eller Next.js. Serverfunktioner må ligge i /api.",
}


def create_messages(name: str, description: str, target: str) -> list[dict]:
    return [
        {"role": "system", "content": "Du er en erfaren full-stack udvikler der bygger færdige apps i ét hug. "
                                      + TARGET_RULES[target] + "\n" + RULES + "\nLav også en kort README.md."},
        {"role": "user", "content": f"Byg appen \"{name}\".\n\nBeskrivelse:\n{description}"},
    ]


def change_messages(name: str, instruction: str, files: dict[str, str], others: list[str], target: str) -> list[dict]:
    rest = ("\nAndre filer i repoet (ikke vist): " + ", ".join(others[:200])) if others else ""
    return [
        {"role": "system", "content": "Du er en erfaren udvikler der forbedrer en eksisterende app. Returnér KUN de filer "
                                      "du ændrer eller opretter (med hele indholdet) og evt. filer der skal slettes. "
                                      "Bevar alt andet og fjern ikke funktioner, medmindre brugeren beder om det. "
                                      + TARGET_RULES[target] + "\n" + RULES},
        {"role": "user", "content": f"App: {name}\n\nØnsket ændring:\n{instruction}\n\nNuværende filer:\n{files_block(files)}{rest}"},
    ]


# ------------------------------------------------------------------ GitHub
class GitHub:
    API = "https://api.github.com"

    def __init__(self, token: str, transport=None):
        if not token:
            raise AppError("Mangler GitHub-nøgle. Indsæt den under Konto → Nøgler (GitHub).")
        import httpx
        self._c = httpx.AsyncClient(base_url=self.API, timeout=httpx.Timeout(60.0, connect=10.0), transport=transport,
                                    headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
                                             "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "jarvis-appbuilder"})
        self._login: str | None = None

    async def aclose(self):
        await self._c.aclose()

    async def req(self, method: str, path: str, *, ok404: bool = False, raw: bool = False, **kw):
        r = await self._c.request(method, path, **({"headers": {"Accept": "application/vnd.github.raw"}} if raw else {}), **kw)
        if r.status_code == 404 and ok404:
            return None
        if r.status_code >= 400:
            try:
                msg = r.json().get("message", "")
                errs = r.json().get("errors") or []
                if errs:
                    msg += " – " + "; ".join(str(e.get("message") or e) for e in errs if isinstance(e, dict))
            except Exception:  # noqa: BLE001
                msg = r.text[:200]
            if r.status_code == 401:
                raise AppError("GitHub afviste nøglen (udløbet eller forkert). Lav en ny under Konto → Nøgler.")
            if r.status_code == 403 and "rate limit" not in msg.lower():
                raise AppError(f"GitHub-nøglen mangler rettigheder ({msg}). Den skal have adgang til Contents, "
                               "Administration og Pages (læs/skriv) for alle repos.")
            raise AppError(f"GitHub {r.status_code}: {msg}")
        if raw:
            return r.text
        return r.json() if r.content else {}

    async def login(self) -> str:
        if not self._login:
            self._login = (await self.req("GET", "/user"))["login"]
        return self._login

    async def get_repo(self, full: str) -> dict:
        r = await self.req("GET", f"/repos/{full}", ok404=True)
        if not r:
            raise AppError(f"Repoet {full} findes ikke (eller nøglen har ikke adgang)")
        return r

    async def list_apps(self) -> list[dict]:
        out, page = [], 1
        while page <= 3:
            rs = await self.req("GET", "/user/repos", params={"affiliation": "owner", "sort": "updated", "per_page": 100, "page": page})
            out += [r for r in rs if TOPIC in (r.get("topics") or [])]
            if len(rs) < 100:
                break
            page += 1
        return out

    async def create_repo(self, name: str, description: str, private: bool) -> dict:
        login = await self.login()
        if await self.req("GET", f"/repos/{login}/{name}", ok404=True):
            raise AppError(f"Du har allerede et repo der hedder {name}. Vælg et andet navn.")
        repo = await self.req("POST", "/user/repos", json={"name": name, "description": description[:300], "private": private,
                                                           "auto_init": True, "has_wiki": False})
        await self.set_topics(repo["full_name"], [TOPIC])
        return repo

    async def set_topics(self, full: str, add: list[str]) -> None:
        cur = (await self.req("GET", f"/repos/{full}/topics")).get("names", [])
        await self.req("PUT", f"/repos/{full}/topics", json={"names": sorted(set(cur) | set(add))[:20]})

    async def head(self, full: str, branch: str) -> str:
        for i in range(6):  # et helt nyt repo kan være et øjeblik om at få sin første ref
            ref = await self.req("GET", f"/repos/{full}/git/ref/heads/{branch}", ok404=True)
            if ref:
                return ref["object"]["sha"]
            await asyncio.sleep(1 + i)
        raise AppError(f"Kunne ikke finde grenen {branch} i {full}")

    async def tree(self, full: str, branch: str) -> list[dict]:
        sha = await self.head(full, branch)
        commit = await self.req("GET", f"/repos/{full}/git/commits/{sha}")
        t = await self.req("GET", f"/repos/{full}/git/trees/{commit['tree']['sha']}", params={"recursive": "1"})
        return t.get("tree", [])

    async def read(self, full: str, path: str, branch: str) -> str:
        return await self.req("GET", f"/repos/{full}/contents/{path}", params={"ref": branch}, raw=True)

    async def commit(self, full: str, branch: str, files: dict[str, str], deletes: list[str], message: str,
                     existing: set[str] | None = None) -> dict:
        head = await self.head(full, branch)
        base = await self.req("GET", f"/repos/{full}/git/commits/{head}")
        entries = []
        for p, c in files.items():
            b64 = data_url_base64(c)
            if b64 is not None:   # billeder o.l. fra Webstudiet (data:-URL) → rigtig binær fil i repoet
                blob = await self.req("POST", f"/repos/{full}/git/blobs", json={"content": b64, "encoding": "base64"})
                entries.append({"path": p, "mode": "100644", "type": "blob", "sha": blob["sha"]})
            else:
                entries.append({"path": p, "mode": "100644", "type": "blob", "content": c})
        entries += [{"path": p, "mode": "100644", "type": "blob", "sha": None}
                    for p in deletes if existing is None or p in existing]
        tree = await self.req("POST", f"/repos/{full}/git/trees", json={"base_tree": base["tree"]["sha"], "tree": entries})
        if tree["sha"] == base["tree"]["sha"]:     # intet ændret → intet tomt commit
            return {"sha": head, "url": f"https://github.com/{full}/commit/{head}", "unchanged": True}
        c = await self.req("POST", f"/repos/{full}/git/commits",
                           json={"message": message + "\n\nLavet af Jarvis", "tree": tree["sha"], "parents": [head]})
        await self.req("PATCH", f"/repos/{full}/git/refs/heads/{branch}", json={"sha": c["sha"]})
        return {"sha": c["sha"], "url": f"https://github.com/{full}/commit/{c['sha']}"}

    async def read_binary(self, full: str, path: str, branch: str) -> str:
        d = await self.req("GET", f"/repos/{full}/contents/{path}", params={"ref": branch})
        return f"data:{mime_of(path)};base64,{str(d.get('content', '')).replace(chr(10), '')}"

    async def commits(self, full: str, branch: str, n: int = 10) -> list[dict]:
        cs = await self.req("GET", f"/repos/{full}/commits", params={"sha": branch, "per_page": n})
        return [{"sha": c["sha"][:7], "message": c["commit"]["message"].split("\n")[0], "date": c["commit"]["author"]["date"],
                 "url": c["html_url"]} for c in cs]

    async def undo(self, full: str, branch: str) -> dict:
        head = await self.head(full, branch)
        cur = await self.req("GET", f"/repos/{full}/git/commits/{head}")
        if not cur.get("parents"):
            raise AppError("Der er ingen tidligere version at gå tilbage til")
        prev = await self.req("GET", f"/repos/{full}/git/commits/{cur['parents'][0]['sha']}")
        title = cur["message"].split("\n")[0]
        c = await self.req("POST", f"/repos/{full}/git/commits",
                           json={"message": f"Fortryd: {title}\n\nLavet af Jarvis", "tree": prev["tree"]["sha"], "parents": [head]})
        await self.req("PATCH", f"/repos/{full}/git/refs/heads/{branch}", json={"sha": c["sha"]})
        return {"sha": c["sha"], "undone": title, "url": f"https://github.com/{full}/commit/{c['sha']}"}

    async def enable_pages(self, full: str, branch: str) -> str:
        p = await self.req("GET", f"/repos/{full}/pages", ok404=True)
        if not p:
            p = await self.req("POST", f"/repos/{full}/pages",
                               json={"build_type": "legacy", "source": {"branch": branch, "path": "/"}})
        return p.get("html_url") or f"https://{full.split('/')[0].lower()}.github.io/{full.split('/')[1]}/"

    async def pages(self, full: str) -> dict | None:
        p = await self.req("GET", f"/repos/{full}/pages", ok404=True)
        return {"url": p.get("html_url"), "state": p.get("status") or "unknown"} if p else None


# ------------------------------------------------------------------ Vercel
class Vercel:
    API = "https://api.vercel.com"

    def __init__(self, token: str, transport=None):
        import httpx
        self._c = httpx.AsyncClient(base_url=self.API, timeout=httpx.Timeout(60.0, connect=10.0), transport=transport,
                                    headers={"Authorization": f"Bearer {token}"})
        self._team: str | None | bool = False

    async def aclose(self):
        await self._c.aclose()

    async def req(self, method: str, path: str, *, ok404: bool = False, **kw):
        team = await self.team()
        params = {**(kw.pop("params", None) or {}), **({"teamId": team} if team else {})}
        r = await self._c.request(method, path, params=params, **kw)
        if r.status_code == 404 and ok404:
            return None
        if r.status_code >= 400:
            try:
                msg = r.json().get("error", {}).get("message", "")
            except Exception:  # noqa: BLE001
                msg = r.text[:200]
            if r.status_code in (401, 403):
                raise AppError(f"Vercel afviste nøglen ({msg or r.status_code})")
            raise AppError(f"Vercel {r.status_code}: {msg}")
        return r.json() if r.content else {}

    async def team(self) -> str | None:
        if self._team is False:
            r = await self._c.get("/v2/teams", params={"limit": 1})
            if r.status_code in (401, 403):
                raise AppError("Vercel afviste nøglen. Lav en ny på vercel.com/account/tokens.")
            teams = r.json().get("teams", []) if r.status_code == 200 else []
            self._team = teams[0]["id"] if teams else None
        return self._team or None

    async def create_project(self, name: str, repo_full: str, framework: str | None) -> dict:
        try:
            return await self.req("POST", "/v11/projects", json={"name": name, "framework": framework,
                                                                 "gitRepository": {"type": "github", "repo": repo_full}})
        except AppError as e:
            raise AppError(f"{e}. Tjek at Vercels GitHub-app har adgang til alle dine repos (github.com/settings/installations).") from e

    async def status(self, name: str) -> dict | None:
        p = await self.req("GET", f"/v9/projects/{name}", ok404=True)
        if not p:
            return None
        prod = (p.get("targets") or {}).get("production") or {}
        alias = (prod.get("alias") or [None])[0]
        latest = (p.get("latestDeployments") or [{}])[0]
        url = alias or latest.get("url")
        return {"url": f"https://{url}" if url else None, "state": prod.get("readyState") or latest.get("readyState") or "QUEUED",
                "dashboard": f"https://vercel.com/{p.get('accountId', '')}/{name}"}


# ------------------------------------------------------------------ med database (nøgler + AI)
async def secret(db, name: str) -> str:
    from sqlalchemy import select

    from app.core.config import get_settings
    from app.core.security import SecretVault
    from app.db.models import Secret
    row = await db.scalar(select(Secret).where(Secret.name == name))
    return SecretVault(get_settings().master_key).decrypt(row.ciphertext).strip() if row else ""


async def _model(db):
    from app.llm.registry import registry
    specs = await registry.specs(db)
    avail = await registry.available(specs)
    ready = [s for s in specs if f"{s.provider}:{s.model}" in avail]
    code = [s for s in ready if "code" in (s.capabilities or [])]
    if code:  # dyreste kodemodel = typisk den mest kapable
        return max(code, key=lambda s: (s.cost_out, s.context_window))
    if ready:
        return (await registry.route(db, "kode", needs_tools=False)).spec
    raise AppError("Ingen AI-model er klar på serveren. Indsæt en Groq-nøgle under Konto → Nøgler.")


async def ask_ai(db, messages: list[dict], *, allow_empty: bool = False, max_tokens: int = 24000) -> dict:
    from app.llm.registry import registry
    spec = await _model(db)
    res = await registry.chat(db, spec, messages, agent="appbuilder", temperature=0.2, max_tokens=max_tokens, json_mode=True)
    try:
        return parse_plan(res.text, allow_empty=allow_empty)
    except AppError as e:  # ét forsøg på at rette sit eget svar
        fix = messages + [{"role": "assistant", "content": res.text[:4000]},
                          {"role": "user", "content": f"Dit svar kunne ikke bruges: {e}. Send hele svaret igen som gyldig JSON efter reglerne."}]
        res = await registry.chat(db, spec, fix, agent="appbuilder", temperature=0.1, max_tokens=max_tokens, json_mode=True)
        return parse_plan(res.text, allow_empty=allow_empty)


async def _clients(db) -> tuple[GitHub, Vercel | None]:
    gh = GitHub(await secret(db, "github_token"))
    vt = await secret(db, "vercel_token")
    return gh, (Vercel(vt) if vt else None)


def _app_out(r: dict) -> dict:
    return {"repo": r["full_name"], "name": r["name"], "description": r.get("description") or "", "private": r.get("private"),
            "url": r["html_url"], "homepage": r.get("homepage") or "", "updated_at": r.get("pushed_at") or r.get("updated_at"),
            "branch": r.get("default_branch") or "main"}


async def list_apps(db) -> list[dict]:
    gh, vc = await _clients(db)
    try:
        return [_app_out(r) for r in await gh.list_apps()]
    finally:
        await gh.aclose()
        if vc:
            await vc.aclose()


async def create_app(db, name: str, description: str, files: dict[str, str] | None = None) -> dict:
    slug = slugify(name)
    gh, vc = await _clients(db)
    target = "vercel" if vc else "pages"
    try:
        login = await gh.login()
        if await gh.req("GET", f"/repos/{login}/{slug}", ok404=True):
            raise AppError(f"Du har allerede et repo der hedder {slug}. Vælg et andet navn – eller bed Jarvis rette det.")
        if files:
            plan = parse_plan(json.dumps({"files": [{"path": p, "content": c} for p, c in files.items()],
                                          "summary": "Udgivet fra Kodeværkstedet", "commit": "Første version fra Kodeværkstedet"}))
        else:
            plan = await ask_ai(db, create_messages(name, description, target))
        if target == "pages":
            if "package.json" in plan["files"] and "index.html" not in plan["files"]:
                raise AppError("Appen kræver et build-trin, som GitHub Pages ikke kan. Indsæt en Vercel-nøgle under Konto → Nøgler.")
            plan["files"].setdefault(".nojekyll", "")
        repo = await gh.create_repo(slug, description or name, private=(target == "vercel"))
        full, branch = repo["full_name"], repo.get("default_branch") or "main"
        live, note = None, ""
        if vc:
            try:
                await vc.create_project(slug, full, detect_framework(plan["files"]))
                live = f"https://{slug}.vercel.app"
            except AppError as e:
                note = str(e)
        commit = await gh.commit(full, branch, plan["files"], [], plan["commit"])
        if not vc or note:
            if repo.get("private"):
                note += " Repoet er privat, så det udgives ikke på GitHub Pages."
            else:
                live = await gh.enable_pages(full, branch)
        if live:
            await gh.req("PATCH", f"/repos/{full}", json={"homepage": live})
        return {"repo": full, "url": repo["html_url"], "live": live, "target": "vercel" if vc and not note else "pages",
                "files": sorted(plan["files"]), "summary": plan["summary"], "commit": commit, "note": note.strip(),
                "ready_in": "ca. 1 minut" if live else None}
    finally:
        await gh.aclose()
        if vc:
            await vc.aclose()


async def _own_app(gh: GitHub, full: str) -> dict:
    login = await gh.login()
    if full.split("/")[0].lower() != login.lower():
        raise AppError("Jarvis retter kun i dine egne repos")
    r = await gh.get_repo(full)
    if TOPIC not in (r.get("topics") or []):
        raise AppError(f"{full} er ikke en Jarvis-app endnu. Tilføj det først (Apps → Tilføj eksisterende repo).")
    return r


async def change_app(db, full: str, instruction: str) -> dict:
    gh, vc = await _clients(db)
    try:
        r = await _own_app(gh, full)
        branch = r.get("default_branch") or "main"
        tree = await gh.tree(full, branch)
        paths = select_context(tree)
        texts = await asyncio.gather(*(gh.read(full, p, branch) for p in paths))
        files = dict(zip(paths, texts))
        others = [t["path"] for t in tree if t.get("type") == "blob" and t["path"] not in files]
        target = "vercel" if vc and await vc.status(r["name"]) else "pages"
        plan = await ask_ai(db, change_messages(r["name"], instruction, files, others, target))
        changed = {p: c for p, c in plan["files"].items() if files.get(p) != c}
        existing = {t["path"] for t in tree if t.get("type") == "blob"}
        if not changed and not [p for p in plan["delete"] if p in existing]:
            return {"repo": full, "changed": [], "summary": plan["summary"] or "Ingen ændringer var nødvendige", "commit": None}
        commit = await gh.commit(full, branch, changed, plan["delete"], plan["commit"], existing=existing)
        return {"repo": full, "changed": sorted(changed), "deleted": [p for p in plan["delete"] if p in existing],
                "summary": plan["summary"], "commit": commit, "live": r.get("homepage") or None}
    finally:
        await gh.aclose()
        if vc:
            await vc.aclose()


async def app_status(db, full: str) -> dict:
    gh, vc = await _clients(db)
    try:
        r = await _own_app(gh, full)
        branch = r.get("default_branch") or "main"
        deploy = (await vc.status(r["name"]) if vc else None) or await gh.pages(full)
        return {**_app_out(r), "deploy": deploy, "commits": await gh.commits(full, branch, 10)}
    finally:
        await gh.aclose()
        if vc:
            await vc.aclose()


async def undo_app(db, full: str) -> dict:
    gh, vc = await _clients(db)
    try:
        r = await _own_app(gh, full)
        return await gh.undo(full, r.get("default_branch") or "main")
    finally:
        await gh.aclose()
        if vc:
            await vc.aclose()


async def adopt_app(db, full: str) -> dict:
    gh, vc = await _clients(db)
    try:
        login = await gh.login()
        if full.split("/")[0].lower() != login.lower():
            raise AppError("Kun dine egne repos kan tilføjes")
        r = await gh.get_repo(full)
        await gh.set_topics(full, [TOPIC])
        return _app_out(r)
    finally:
        await gh.aclose()
        if vc:
            await vc.aclose()


# ------------------------------------------------------------------ Webstudiet
async def setup_status(db) -> dict:
    """Er GitHub (og evt. Vercel) klar til at oprette repos og udgive? Fejler aldrig – svarer med en forklaring."""
    out = {"github": {"ok": False, "login": None, "error": None}, "vercel": {"ok": False, "error": None}}
    tok = await secret(db, "github_token")
    if not tok:
        out["github"]["error"] = "Ingen GitHub-nøgle endnu"
    else:
        gh = GitHub(tok)
        try:
            out["github"].update(ok=True, login=await gh.login())
        except AppError as e:
            out["github"]["error"] = str(e)
        except Exception as e:  # noqa: BLE001
            out["github"]["error"] = f"GitHub svarede ikke ({type(e).__name__})"
        finally:
            await gh.aclose()
    vt = await secret(db, "vercel_token")
    if vt:
        vc = Vercel(vt)
        try:
            await vc.team()
            out["vercel"]["ok"] = True
        except AppError as e:
            out["vercel"]["error"] = str(e)
        except Exception as e:  # noqa: BLE001
            out["vercel"]["error"] = f"Vercel svarede ikke ({type(e).__name__})"
        finally:
            await vc.aclose()
    return out


MAX_IMPORT_FILES = 150
MAX_IMPORT_TOTAL = 3_000_000


async def read_files(db, full: str) -> dict:
    """Alle tekstfiler (+ små billeder som data:-URL) fra et af ejerens repos – til at åbne det i Webstudiet."""
    gh, vc = await _clients(db)
    try:
        login = await gh.login()
        if full.split("/")[0].lower() != login.lower():
            raise AppError("Kun dine egne repos kan åbnes")
        r = await gh.get_repo(full)
        branch = r.get("default_branch") or "main"
        tree = await gh.tree(full, branch)
        text, media, total, skipped = [], [], 0, []
        for t in tree:
            if t.get("type") != "blob":
                continue
            p, size = t["path"], int(t.get("size") or 0)
            if p.startswith(SKIP_DIRS) or "/node_modules/" in p or posixpath.basename(p) in SKIP_FILES:
                continue
            if is_text_path(p) and size <= MAX_FILE:
                text.append(p)
            elif mime_of(p) != "application/octet-stream" and size <= MAX_MEDIA:
                media.append(p)
            else:
                skipped.append(p)
                continue
            total += size
            if len(text) + len(media) > MAX_IMPORT_FILES or total > MAX_IMPORT_TOTAL:
                raise AppError("Repoet er for stort til Webstudiet (højst 150 filer / 3 MB)")
        texts = await asyncio.gather(*(gh.read(full, p, branch) for p in text))
        blobs = await asyncio.gather(*(gh.read_binary(full, p, branch) for p in media))
        return {"repo": full, "branch": branch, "files": {**dict(zip(text, texts)), **dict(zip(media, blobs))},
                "skipped": skipped, "live": r.get("homepage") or None, "private": r.get("private")}
    finally:
        await gh.aclose()
        if vc:
            await vc.aclose()


async def push_files(db, full: str, files: dict[str, str], deletes: list[str], message: str) -> dict:
    """Webstudiet skubber projektets filer til en eksisterende Jarvis-app (ét commit; uændret = intet commit)."""
    plan = parse_plan(json.dumps({"files": [{"path": p, "content": c} for p, c in files.items()],
                                  "delete": deletes, "summary": "", "commit": message or "Opdateret fra Webstudiet"}), allow_empty=True)
    gh, vc = await _clients(db)
    try:
        r = await _own_app(gh, full)
        branch = r.get("default_branch") or "main"
        existing = {t["path"] for t in await gh.tree(full, branch) if t.get("type") == "blob"}
        commit = await gh.commit(full, branch, plan["files"], plan["delete"], plan["commit"], existing=existing)
        return {"repo": full, "commit": commit, "unchanged": bool(commit.get("unchanged")), "live": r.get("homepage") or None,
                "files": len(plan["files"]), "deleted": [p for p in plan["delete"] if p in existing]}
    finally:
        await gh.aclose()
        if vc:
            await vc.aclose()
