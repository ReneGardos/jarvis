"""Automatisk modelvalg efter opgavens kompleksitet.

Strategi: prøv altid den billigste lokale model der kan løse opgaven. Cloud bruges kun når
opgaven er kompleks, en lokal model ikke er tilgængelig, eller brugeren vælger det, og
kun så længe månedsbudgettet ikke er brugt op.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from app.llm.base import ModelSpec

_CODE = re.compile(r"```|\b(kode|code|python|typescript|javascript|react|next\.?js|sql|api|bug|fejl|stack ?trace|"
                   r"traceback|exception|funktion|function|refactor|debug|compile|build)\b", re.I)
_DEEP = re.compile(r"\b(analys|strategi|strategy|sammenlign|compare|vurder|evaluate|forretningsplan|business plan|"
                   r"juridisk|legal|kontrakt|contract|budget|investering|arkitektur|architecture|research|undersøg|"
                   r"rapport|report|bevis|prove|step by step|trin for trin)\w*", re.I)


# Tilstande som brugeren (eller en navngiven agent) kan vælge – som Atticus' "Billigst/Balanceret/Mest kapabel".
MODES = {"cheap": "Billigst", "balanced": "Balanceret", "best": "Mest kapabel", "private": "Privat (kun egen AI)"}
PRIVATE_NONE = ("Privat tilstand: ingen egen/lokal AI-model svarer lige nu. Start din egen AI-server (Indstillinger → "
                "Egen AI-server) eller skift tilstand – private opgaver sendes aldrig til cloud.")
SLOW_S = 20.0      # en model, der i snit bruger mere end dette pr. svar, prøves efter de hurtigere i samme gruppe


def by_speed(group: list[ModelSpec], latency: dict[str, float] | None) -> list[ModelSpec]:
    """Bevarer rækkefølgen (pris/styrke), men flytter de målt langsomme modeller bagerst. Ren funktion."""
    if not latency:
        return group
    slow = lambda m: latency.get(f"{m.provider}:{m.model}", 0.0) > SLOW_S  # noqa: E731
    return [m for m in group if not slow(m)] + [m for m in group if slow(m)]


def normalize_mode(mode: str | None) -> str:
    return mode if mode in MODES else "balanced"


@dataclass
class RouteDecision:
    spec: ModelSpec
    complexity: int  # 1–5
    reason: str


def estimate_complexity(text: str, *, history_len: int = 0, needs_tools: bool = False,
                        doc_tokens: int = 0) -> int:
    score = 1
    n = len(text)
    if n > 400:
        score += 1
    if n > 2000:
        score += 1
    if _DEEP.search(text):
        score += 1
    if _CODE.search(text) and n > 300:
        score += 1
    if needs_tools:
        score += 1
    if history_len > 30 or doc_tokens > 6000:
        score += 1
    return max(1, min(5, score))


def is_code_task(text: str) -> bool:
    return bool(_CODE.search(text))


def choose(models: list[ModelSpec], text: str, *, available: set[str], cloud_spent: float,
           cloud_budget: float, forced: str | None = None, prefer_cloud: bool = False,
           history_len: int = 0, needs_tools: bool = False, doc_tokens: int = 0,
           preferred_tier: str | None = None, mode: str | None = None,
           latency: dict[str, float] | None = None) -> RouteDecision:
    """available: nøgler 'provider:model' for modeller der svarer lige nu. latency: målt svartid (sek.) pr. model.
    mode="private": KUN modeller på brugerens egen maskine/server – ellers en fejl, aldrig cloud."""
    key = lambda m: f"{m.provider}:{m.model}"  # noqa: E731
    usable = by_speed([m for m in models if key(m) in available], latency)
    if mode == "private":
        local = [m for m in usable if m.is_local]
        if forced:
            m = next((x for x in local if key(x) == forced or x.model == forced), None)
            if m:
                return RouteDecision(m, 0, "valgt manuelt (privat)")
        if not local:
            raise RuntimeError(PRIVATE_NONE)
        c = estimate_complexity(text, history_len=history_len, needs_tools=needs_tools, doc_tokens=doc_tokens)
        want = "local_small" if preferred_tier == "local_small" or c <= 2 else "local_large"
        pick = next((m for m in local if m.tier == want), None) or next((m for m in local if m.tier == "local_large"), local[0])
        return RouteDecision(pick, c, "privat: kun egen AI")
    if forced:
        for m in models:
            if key(m) == forced or m.model == forced:
                if key(m) not in available:
                    raise RuntimeError(f"Modellen {forced} er ikke tilgængelig lige nu")
                if not m.is_local and not m.free and cloud_spent >= cloud_budget:
                    raise RuntimeError("Månedens cloudbudget er brugt op")
                return RouteDecision(m, 0, "valgt manuelt")
        raise RuntimeError(f"Ukendt model: {forced}")
    if not usable:
        raise RuntimeError("Ingen AI-modeller er tilgængelige. Start Ollama eller tilføj en cloudnøgle.")

    c = estimate_complexity(text, history_len=history_len, needs_tools=needs_tools, doc_tokens=doc_tokens)
    code = is_code_task(text)
    budget_ok = cloud_spent < cloud_budget
    by_tier = lambda t: [m for m in usable if m.tier == t]  # noqa: E731
    # Gratis cloudmodeller koster intet og er altid med; betalte kun så længe månedsbudgettet rækker.
    cloud = [m for m in by_tier("cloud") if m.free or budget_ok]
    # Billigste cloud først
    cloud.sort(key=lambda m: m.cost_in + m.cost_out)
    cloud = by_speed(cloud, latency)          # målt langsomme modeller prøves sidst

    # Tilstand: billigst = laveste pris (lokal først); mest kapabel = den stærkeste cloudmodel inden for budget.
    # Pris bruges som mål for styrke, fordi den er kendt for alle modeller. Intern klassifikation (local_small) røres ikke.
    mode = normalize_mode(mode)
    if mode != "balanced" and preferred_tier != "local_small":
        allowed = [m for m in usable if m.is_local or m.free or budget_ok]
        if mode == "cheap" and allowed:
            pick = min(allowed, key=lambda m: (0 if m.is_local else 1, m.cost_in + m.cost_out))
            return RouteDecision(pick, c, "tilstand: billigst")
        if mode == "best":
            strongest = sorted(cloud, key=lambda m: (m.cost_in + m.cost_out, m.context_window), reverse=True)
            group = strongest or by_tier("local_large") or allowed
            if group:
                return RouteDecision(group[0], c, "tilstand: mest kapabel")

    # Agentens foretrukne modelklasse respekteres – undtagen ved meget komplekse opgaver, hvor cloud vinder.
    # local_small bruges til intern klassifikation/udtræk og overstyres aldrig.
    if preferred_tier:
        group = cloud if preferred_tier == "cloud" else by_tier(preferred_tier)
        if group and (preferred_tier == "local_small" or not (c >= 4 and cloud)):
            return RouteDecision(group[0], c, f"agentens foretrukne klasse: {preferred_tier}")

    order: list[tuple[list[ModelSpec], str]] = []
    if prefer_cloud and cloud:
        order.append((cloud, "cloud foretrukket i indstillinger"))
    if code:
        order.append((by_tier("local_code"), "kodeopgave → lokal kodemodel"))
    if c <= 2:
        order += [(by_tier("local_small"), f"kompleksitet {c} → lille lokal model"),
                  (by_tier("local_large"), "lille model utilgængelig → stor lokal")]
    elif c == 3:
        order += [(by_tier("local_large"), f"kompleksitet {c} → stor lokal model"),
                  (by_tier("local_small"), "stor model utilgængelig → lille lokal")]
    else:
        order += [(cloud, f"kompleksitet {c} → cloudmodel"),
                  (by_tier("local_large"), "cloud utilgængelig/budget nået → stor lokal")]
    allowed = [m for m in usable if m.is_local or m.free or budget_ok]
    order += [(cloud, "fallback cloud"), (allowed, "fallback første tilgængelige")]
    for group, reason in order:
        if group:
            return RouteDecision(group[0], c, reason)
    raise RuntimeError("Ingen model kunne vælges (cloudbudget nået og ingen lokal model kører)")
