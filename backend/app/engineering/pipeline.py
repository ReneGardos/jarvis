"""Orkestrator for en undersøgelse: vælger agenter, kører dem i rækkefølge og gemmer efter hvert trin.

Kender hverken database, net eller AI-udbyder: alt det kommer ind gennem `Deps`, så hele forløbet kan testes uden dem.
En undersøgelse kan altid genoptages: færdige trin køres ikke igen, og når tiden er ved at være brugt (Vercel stopper efter ca. 5 minutter),
stopper den pænt med status "paused".
"""
from __future__ import annotations

import asyncio
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from app.engineering import agents as A
from app.engineering import diagnose as D
from app.engineering import geometry as G
from app.engineering import domains, identify, knowledge, plate, safety, sourcing

FIX = re.compile(r"virker ikke|fungerer ikke|defekt|ødelagt|gået i stykker|i stykker|knæk|revne|utæt|drypper|lækker|reparer|fejl|larm|støj|brumm|bank|ryst|vibrer|lugter|"
                 r"starter ikke|tænder ikke|lader ikke|blinker|sidder fast|overophed|bliver varm|not working|broken|noise|leak|repair|fault|error", re.I)
MODES = ("full", "quick")
KNOWN_ENOUGH = 8          # så mange dokumenterede oplysninger skal der være, før et kendt produkt ikke søges igen
FRESH_DAYS = 120


@dataclass
class Step:
    key: str
    agent: str
    label: str
    seconds: int          # højeste tid
    needs: int = 12       # start ikke trinnet med mindre tid tilbage


STEPS = {s.key: s for s in [
    Step("vision", "vision", "Ser på billederne", 70, 20),
    Step("plate", "vision", "Læser typeskiltet tæt på", 35, 10),
    Step("identify", "identify", "Genkender tingen", 10, 3),
    Step("recall", "knowledge", "Tjekker, hvad jeg ved i forvejen", 10, 3),
    Step("research", "documentation", "Finder manualer og dokumentation", 80, 25),
    Step("components", "components", "Beskriver delene", 75, 20),
    Step("system", "mechanical", "Forklarer, hvordan den virker", 60, 15),
    Step("verify", "verification", "Efterprøver mod kilderne", 50, 12),
    Step("geometry", "cad", "Finder mål og tegner model", 60, 12),
    Step("repair", "repair", "Leder efter mulige fejl", 70, 15),
    Step("answer", "knowledge", "Svarer på dit spørgsmål", 40, 10),
    Step("store", "knowledge", "Gemmer og forbinder viden", 30, 8),
]}
# Trin, der ikke bygger på hinanden, kører samtidig, så svaret kommer hurtigere
TOGETHER = {"components": ("repair",), "system": ("verify", "geometry")}


@dataclass
class Deps:
    see: Callable[[list[int]], Awaitable[list[str]]]                      # billed-id'er → rå AI-svar (ét pr. sæt billeder)
    ask: Callable[[list[dict], str], Awaitable[str]]                      # beskeder, agent → AI-svar (JSON)
    research: Callable[[list[dict], dict, float], Awaitable[dict]]        # søgninger, genkendelse, sekunder → {"sources", "providers", "notes"}
    recall: Callable[[dict], Awaitable[dict]]                             # genkendelse → {"object_id", "facts", "parts", "system", "sources", "history", "age_days"}
    documents: Callable[[list[int]], Awaitable[list[dict]]]               # brugerens egne filer som kilder
    store: Callable[[dict], Awaitable[dict]]                              # hele tilstanden → {"object_id", "new", "reinforced", …}
    save: Callable[[dict, str], Awaitable[None]]                          # tilstand og status gemmes efter hvert trin
    cancelled: Callable[[], Awaitable[bool]]
    zoom: Callable[[list[dict]], Awaitable[list[str]]] | None = None      # [{"id", "box"}] → rå aflæsninger af de udklippede typeskilte


def new_state(*, question: str = "", images: list[int] | None = None, files: list[int] | None = None, codes: list[str] | None = None, user: dict | None = None,
              mode: str = "full", transcript: str = "") -> dict:
    return {"question": question[:2000], "transcript": transcript[:4000], "images": images or [], "files": files or [], "codes": (codes or [])[:5],
            "user": {k: str(v)[:120] for k, v in (user or {}).items() if v}, "mode": mode if mode in MODES else "full",
            "observations": [], "plates": [], "first": {}, "answer": None, "identity": {}, "known": {}, "sources": [], "providers": [], "parts": [], "facts": [], "system": {}, "summary": "", "unknown": [],
            "geometry": None, "diagnosis": None, "stored": {}, "notes": [], "steps": {}}


def wants_repair(state: dict) -> bool:
    return bool(FIX.search(f"{state['question']} {state['transcript']}") or state["identity"].get("damage"))


def plan_steps(state: dict) -> list[str]:
    """Hvilke agenter er der brug for? Kaldes igen efter hvert trin, fordi genkendelsen afgør resten. Ren funktion."""
    out = (["vision"] if state["images"] else []) + (["plate"] if plate.boxes(state["observations"], state["images"]) else []) + ["identify", "recall"]
    ident = state["identity"]
    if ident and not identify.can_continue(ident) and not state["files"]:
        return out
    known = state["known"]
    enough = known.get("documented", 0) >= KNOWN_ENOUGH and known.get("age_days", 999) <= FRESH_DAYS
    if state["mode"] == "full":
        if not enough or state["files"] or not (known.get("system") or {}).get("geometry"):
            out += ["research", "components", "system", "verify", "geometry"]
        if wants_repair(state):
            out.append("repair")
        elif len(state["question"].strip()) >= 5:
            out.append("answer")
    return [*out, "store"]


def agent_for(key: str, state: dict) -> str:
    return domains.DOMAINS.get(state["identity"].get("domain", ""), domains.DOMAINS["general"]).agent if key == "system" else STEPS[key].agent


def progress(state: dict) -> list[dict]:
    """Trinene til visning – også dem, der ikke er kørt endnu."""
    keys = plan_steps(state)
    keys += [k for k in state["steps"] if k not in keys and state["steps"][k]["status"] != "pending"]
    out = []
    for k in sorted(set(keys), key=list(STEPS).index):
        st = state["steps"].get(k, {"status": "pending"})
        a = agent_for(k, state)
        out.append({"key": k, "agent": a, "agent_name": A.AGENTS[a][0], "label": STEPS[k].label, **st})
    return out


def reset_from(state: dict, key: str) -> dict:
    """Nye billeder eller oplysninger: kør dette trin og alt efter det igen."""
    order = list(STEPS)
    state["steps"] = {k: v for k, v in state["steps"].items() if order.index(k) < order.index(key)}
    return state


async def run(state: dict, d: Deps, budget_s: float = 240.0) -> str:
    """Kører de trin, der mangler. Returnerer status: done | needs_input | paused | failed | cancelled."""
    t0 = time.monotonic()
    left = lambda: budget_s - (time.monotonic() - t0)  # noqa: E731
    for k, v in list(state["steps"].items()):
        if v["status"] in ("running", "failed"):          # afbrudt eller fejlet sidst → prøv igen
            del state["steps"][k]
    while True:
        todo = [k for k in plan_steps(state) if k not in state["steps"]]
        if not todo:
            break
        batch = [todo[0], *(x for x in TOGETHER.get(todo[0], ()) if x in todo)]
        k = batch[0]
        step = STEPS[k]
        if await d.cancelled():
            await d.save(state, "cancelled")
            return "cancelled"
        if left() < step.needs:
            await d.save(state, "paused")
            return "paused"
        if len(batch) > 1:
            await _together(state, d, batch, left)
            continue
        state["steps"][k] = {"status": "running"}
        await d.save(state, "running")
        s0 = time.monotonic()
        try:
            note = await asyncio.wait_for(_RUN[k](state, d, min(step.seconds, left())), timeout=max(3.0, min(step.seconds, left())))
            state["steps"][k] = {"status": "done", "note": note or ""}
        except Exception as e:  # noqa: BLE001 – ét trin må ikke vælte resten; fejlen vises på trinnet
            why = "tog for lang tid" if isinstance(e, asyncio.TimeoutError) else str(e)[:200] or type(e).__name__
            state["steps"][k] = {"status": "failed", "note": why}
            if k in ("identify", "store") or k == "vision" and not _has_words(state):
                state["steps"][k]["ms"] = int(1000 * (time.monotonic() - s0))
                await d.save(state, "failed")
                return "failed"
        state["steps"][k]["ms"] = int(1000 * (time.monotonic() - s0))
        await d.save(state, "running")
    status = "done" if identify.can_continue(state["identity"]) or state["files"] else "needs_input"
    await d.save(state, status)
    return status


async def _together(state: dict, d: Deps, keys: list[str], left) -> None:
    """Kører trin samtidig. Kun denne funktion gemmer, så to trin aldrig skriver oven i hinanden. En fejl i det ene stopper ikke det andet."""
    t = {k: min(STEPS[k].seconds, max(3.0, left())) for k in keys}
    for k in keys:
        state["steps"][k] = {"status": "running"}
    await d.save(state, "running")

    async def one(k):
        s0 = time.monotonic()
        try:
            r = {"status": "done", "note": await asyncio.wait_for(_RUN[k](state, d, t[k]), timeout=t[k]) or ""}
        except Exception as e:  # noqa: BLE001
            r = {"status": "failed", "note": "tog for lang tid" if isinstance(e, asyncio.TimeoutError) else str(e)[:200] or type(e).__name__}
        return k, {**r, "ms": int(1000 * (time.monotonic() - s0))}
    tasks = [asyncio.ensure_future(one(k)) for k in keys]
    try:
        for x in asyncio.as_completed(tasks):
            k, r = await x
            state["steps"][k] = r
            await d.save(state, "running")
    finally:
        for x in tasks:
            x.cancel()


def _has_words(state: dict) -> bool:
    return bool(state["user"].get("model") or state["user"].get("type") or state["files"])


# ---------------------------------------------------------------- trinene
async def _vision(st: dict, d: Deps, t: float) -> str:
    obs = [o for o in (identify.parse_observation(x) for x in await d.see(st["images"])) if o]
    if not obs:
        raise RuntimeError("Billederne kunne ikke aflæses")
    st["observations"] = obs
    st["plates"] = []
    risky = [r for r in safety.risks_for(obs[0]["type"], st["question"]) if r in safety.PRO]
    st["first"] = {"text": obs[0]["short"], "answer": "" if risky else obs[0]["answer"]}      # farligt område: ingen hurtige råd, før kilderne er læst
    n = sum(len(o["read"]) for o in obs)
    k = len(st["images"])
    return f"{k} {'billede' if k == 1 else 'billeder'}, {n} {'tekst' if n == 1 else 'tekster'} læst"


async def _plate(st: dict, d: Deps, t: float) -> str:
    if not d.zoom:
        return ""
    st["plates"] = [p for p in map(plate.parse, await d.zoom(plate.boxes(st["observations"], st["images"]))) if p]
    if not st["plates"]:
        raise RuntimeError("Skiltet kunne ikke læses tæt på")
    return f"{sum(len(p['lines']) for p in st['plates'])} linjer læst forstørret"


async def _identify(st: dict, d: Deps, t: float) -> str:
    obs, note = plate.merge(st["observations"], st.get("plates", []))
    st["identity"] = identify.combine(obs, {**st["user"], "question": st["question"]}, st["codes"], plate=note)
    return f"{st['identity']['name']} – {st['identity']['status_label'].lower()}"


async def _recall(st: dict, d: Deps, t: float) -> str:
    st["known"] = await d.recall(st["identity"]) or {}
    k = st["known"]
    if not k.get("object_id"):
        return "Ny for mig"
    st["parts"], st["system"], st["summary"] = k.get("parts", []), k.get("system") or {}, k.get("summary", "")
    return f"Kendt i forvejen: {k.get('documented', 0)} dokumenterede oplysninger"


async def _research(st: dict, d: Deps, t: float) -> str:
    mine = await d.documents(st["files"]) if st["files"] else []
    qs = sourcing.queries(st["identity"], st["question"], wants_repair(st))
    found, notes = [], []
    if qs:
        try:
            r = await d.research(qs, st["identity"], max(5.0, t - 5))
            found, notes, st["providers"] = r["sources"], r.get("notes", []), r.get("providers", [])
        except Exception as e:  # noqa: BLE001
            if not mine:
                raise
            notes = [f"Søgningen fejlede: {str(e)[:120]}"]
    st["sources"] = [*mine, *sourcing.order(sourcing.label(found, st["identity"]))][:16]
    st["notes"] = notes
    st["identity"] = identify.confirm_with_docs(st["identity"], st["sources"])
    maker = sum(s.get("origin") == "manufacturer" for s in st["sources"])
    return f"{len(st['sources'])} kilder, {maker} fra fabrikanten" if st["sources"] else "Ingen dokumentation fundet"


def sources_text(sources: list[dict], ident: dict, budget: int = 26000) -> str:
    """Kilderne til AI'en: pakket ind som ubetroede data. Læste originaler får mest plads."""
    from app.core.injection import wrap_untrusted
    from app.intel.plan import basic, excerpt
    if not sources:
        return ""
    plan = basic(f"{ident.get('model', '')} {ident.get('type', '')} component function fault error repair part number specification")
    w = [2.5 if s.get("content") else 1.0 for s in sources]
    out = []
    for i, (s, k) in enumerate(zip(sources, w), 1):
        body = excerpt(s.get("content") or s.get("snippet") or "", plan, max(200, int((budget - 300 * len(sources)) * k / sum(w))))
        who = {"manufacturer": "FABRIKANTEN", "user": "BRUGERENS EGET DOKUMENT"}.get(s.get("origin", ""), "uafhængig kilde")
        out.append(f"[{i}] {s.get('title', '')[:140]} | {who} | {sourcing.DOC_LABEL.get(s.get('doc_type', 'page'), 'Dokument')} | "
                   f"{'netop denne model' if s.get('exact_model') else 'måske en anden model'}\n{wrap_untrusted(body, f'kilde {i}')[0]}")
    return "\n\n".join(out)


async def _ask_twice(d: Deps, agent: str, build, parse):
    """Stort udvalg af kilder først. Er det for stort til de ledige gratis modeller, eller kan svaret ikke læses, prøves et mindre."""
    err = "svaret kunne ikke læses"
    for budget in (26000, 9000):
        try:
            got = parse(await d.ask(build(budget), agent))
            if got:
                return got
        except Exception as e:  # noqa: BLE001
            err = str(e)[:160] or type(e).__name__
    raise RuntimeError(f"AI'en kunne ikke hjælpe: {err}")


async def _components(st: dict, d: Deps, t: float) -> str:
    ident, src = st["identity"], st["sources"]
    got = await _ask_twice(d, "components", lambda b: A.component_messages(ident, sources_text(src, ident, b)), A.parse_components)
    names = {p["name"].lower() for p in got["parts"]}
    st["parts"] = got["parts"] + [{"name": p["name"], "category": "", "seen": True} for p in ident.get("parts", []) if p["name"].lower() not in names][:12]
    facts = []
    for f in got["facts"]:
        ev = knowledge.evidence_for(f, src)
        # Delnumre og specifikationer kræver en kilde om netop denne model – ellers gemmes de slet ikke
        if f["kind"] in ("part_number", "spec", "replacement") and not any(_exact(e, src) for e in ev):
            continue
        s = knowledge.status_of(ev)
        facts.append({**{k: f[k] for k in ("component", "kind", "name", "text")}, "evidence": ev, "status": s, "confidence": knowledge.confidence(s), "judged": None})
    st["facts"], st["summary"], st["unknown"] = facts, got["summary"], got["unknown"]
    return f"{len(st['parts'])} dele, {sum(f['status'] != 'hypothesis' for f in facts)} af {len(facts)} oplysninger har kilde"


def _exact(e: dict, src: list[dict]) -> bool:
    return e.get("origin") == "user" or any(s.get("url") == e.get("url") and s.get("exact_model") for s in src)


async def _system(st: dict, d: Deps, t: float) -> str:
    got = await _ask_twice(d, agent_for("system", st), lambda b: A.engineer_messages(st["identity"], st["parts"], st["facts"]), lambda x: A.parse_system(x, st["parts"]))
    st["system"] = got
    hyp = {"evidence": [], "status": "hypothesis", "confidence": knowledge.confidence("hypothesis"), "judged": None}
    have = {(f["component"].lower(), f["kind"], f["name"].lower()) for f in st["facts"]}
    st["facts"] += [{"component": x["from"], "kind": "connection", "name": x["to"], "text": x["how"] or "forbundet", **hyp} for x in got["links"]
                    if (x["from"].lower(), "connection", x["to"].lower()) not in have]
    st["facts"] += [{"component": x["component"], "kind": "effect", "name": x["if"][:100], "text": x["then"], **hyp} for x in got["effects"]]
    return f"{len(got['links'])} forbindelser"


async def _verify(st: dict, d: Deps, t: float) -> str:
    msgs, idx = A.verify_messages(st["facts"])
    if not idx:
        return "Ingen oplysninger med kilde at efterprøve"
    ans = A.parse_verdicts(await d.ask(msgs, "verification"), idx)
    if not ans:
        raise RuntimeError("Svaret kunne ikke læses – oplysningerne står som ikke efterprøvet")
    bad = 0
    for i, v in ans.items():
        f = st["facts"][i]
        f["judged"] = v
        f["status"] = knowledge.status_of(f["evidence"], v)
        if v is False:
            bad += 1
            f["evidence"] = []
        f["confidence"] = knowledge.confidence(f["status"], v)
    # Et afvist delnummer eller en afvist specifikation er værre end ingenting
    st["facts"] = [f for f in st["facts"] if not (f["status"] == "hypothesis" and f["kind"] in ("part_number", "spec", "replacement"))]
    return f"{sum(v is True for v in ans.values())} bekræftet, {bad} afvist af {len(ans)}"


async def _geometry(st: dict, d: Deps, t: float) -> str:
    ident, src = st["identity"], st["sources"]
    got = await _ask_twice(d, "cad", lambda b: G.messages(ident, st["parts"], sources_text(src, ident, b)), lambda x: G.parse(x, src, st["parts"]))
    st["geometry"] = G.keep_user((st["known"].get("system") or {}).get("geometry"), got)
    n = sum(v["status"] != "user" for v in st["geometry"]["dims"].values())
    return f"{n} mål med kilde" + ("" if st["geometry"]["complete"] else ". Der mangler mål til en tegning")


async def _repair(st: dict, d: Deps, t: float) -> str:
    ident, src = st["identity"], st["sources"] or st["known"].get("sources", [])
    symptom = " ".join(x for x in (st["question"], st["transcript"]) if x) or "Synlige skader på billederne"
    hist = st["known"].get("history", [])
    lines = [knowledge.fact_line(f, f.get("component", "")) for f in st["facts"] or st["known"].get("facts", [])]
    risks = safety.risks_for(ident.get("type", ""), ident.get("name", ""), symptom)
    got = await _ask_twice(d, "repair", lambda b: D.diagnose_messages(ident, symptom, sources_text(src, ident, b), lines, hist), lambda x: D.parse_diagnosis(x, src, hist, risks))
    st["diagnosis"] = {**got, "symptom": symptom[:1500]}
    return f"{len(got['causes'])} mulige årsager"


async def _answer(st: dict, d: Deps, t: float) -> str:
    facts = [*plate.facts(st["identity"]), *(st["facts"] or st["known"].get("facts", []))]
    order = sorted(facts, key=lambda f: -knowledge.rank(f["status"]))[:40]
    lines = [knowledge.fact_line(f, f.get("component", "")) for f in order]
    if st["summary"]:
        lines.insert(0, f"Om tingen: {st['summary']}")
    if st["system"].get("explanation"):
        lines.append(f"Virkemåde (AI-forklaring): {st['system']['explanation'][:1800]}")
    got = A.parse_answer(await d.ask(A.answer_messages(st["identity"], lines, st["question"]), "knowledge"), lines)
    if not got:
        raise RuntimeError("Svaret kunne ikke læses")
    st["answer"] = got
    return f"Bygger på {len(got['lines'])} oplysninger"


async def _store(st: dict, d: Deps, t: float) -> str:
    have = {(f["kind"], f["name"].lower()) for f in st["facts"] if not f["component"]}
    st["facts"] += [f for f in plate.facts(st["identity"]) if (f["kind"], f["name"].lower()) not in have]
    st["stored"] = await d.store(st) or {}
    s = st["stored"]
    bits = [f"{s.get(k, 0)} {w}" for k, w in (("new", "nye"), ("reinforced", "bekræftet igen"), ("superseded", "opdateret"), ("conflicts", "uenige")) if s.get(k)]
    return ", ".join(bits) or "Gemt"


_RUN = {"vision": _vision, "plate": _plate, "answer": _answer, "geometry": _geometry, "identify": _identify, "recall": _recall, "research": _research, "components": _components, "system": _system, "verify": _verify,
        "repair": _repair, "store": _store}


def public(state: dict) -> dict:
    """Tilstanden uden kildernes fulde tekst (den er lang og ligger i vidensbasen)."""
    out = {k: v for k, v in state.items() if k not in ("known", "observations", "plates")}
    out["sources"] = [{k: v for k, v in s.items() if k not in ("content", "meta", "corroborated_by", "also_found_in")} | {"fetched": bool(s.get("content"))} for s in state["sources"]]
    out["known"] = {k: state["known"].get(k) for k in ("object_id", "documented", "age_days")} | {"history": len(state["known"].get("history", []))}
    out["steps"] = progress(state)
    out["marks"] = plate.marks(state["observations"], state["images"])
    out["safety"] = safety.describe(safety.risks_for(state["identity"].get("type", ""), state["identity"].get("name", ""), state["question"]))
    return out
