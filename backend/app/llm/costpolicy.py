"""Pris-firewall for AI-kald (0 kr. som standard).

Hver model klassificeres som
  • "local" – kører på egen maskine (Ollama) og koster intet pr. kald,
  • "free"  – en udbyder med et bekræftet gratis niveau (se VERIFIED_FREE_HOSTS), eller
  • "paid"  – alt andet (OpenAI, Anthropic, ukendte adresser).

Betalte modeller bruges KUN, når ejeren udtrykkeligt har slået dem til (AI_ALLOW_PAID_PROVIDERS=true) OG sat et
månedsbudget over 0 kr. Ingen skjult betalt reserve: når de gratis modeller har nået loftet, venter opgaven.

Firewallen kan ikke se, om der er slået betaling til på selve kontoen hos en udbyder (fx Groq). Den sikrer, at
Jarvis aldrig selv vælger en udbyder, der er klassificeret som betalt.

Rene funktioner – ingen database, intet netværk. Gratis-status slået op 11. december 2026
(docs/JARVIS_MODEL_ROUTING.md).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from urllib.parse import urlsplit

# Udbydere med et stående gratis niveau uden betalingskort (bekræftet 2026-12-11).
VERIFIED_FREE_HOSTS = frozenset({
    "api.groq.com",                         # Groq: gratis plan med lofter pr. model
    "generativelanguage.googleapis.com",    # Google AI Studio: gratis niveau på Flash-/Flash-Lite-modeller
    "api.mistral.ai",                       # Mistral: gratis tilstand (indhold må bruges til træning)
})
# Gratis uden betalingskort, men kun til udvikling og afprøvning ifølge vilkårene (NVIDIA API-kataloget, build.nvidia.com).
# Bruges derfor KUN af Jarvis' selvudvikling (app/services/selfdev.py) – ikke af chat, agenter eller kundeopgaver.
DEV_FREE_HOSTS = frozenset({"integrate.api.nvidia.com"})
OPENROUTER_HOST = "openrouter.ai"           # kun modeller, der ender på ":free", eller routeren "openrouter/free"


@dataclass(frozen=True)
class CostPolicy:
    allow_paid: bool = False
    budget_dkk: float = 0.0
    extra_free_hosts: frozenset[str] = field(default_factory=frozenset)

    @property
    def paid_enabled(self) -> bool:
        return self.allow_paid and self.budget_dkk > 0


def _host(url: str) -> str:
    try:
        return (urlsplit(url or "").hostname or "").lower()
    except ValueError:
        return ""


def parse_hosts(raw: str) -> frozenset[str]:
    return frozenset(h.strip().lower() for h in (raw or "").split(",") if h.strip())


def spec_class(provider: str, model: str, base_url: str = "", policy: CostPolicy | None = None) -> str:
    """'local' | 'free' | 'paid' for én model."""
    if provider in ("ollama", "own_ai"):
        return "local"
    if provider != "openai_compatible":
        return "paid"                        # openai, anthropic og alt ukendt
    host = _host(base_url)
    if host == OPENROUTER_HOST:
        return "free" if (model == "openrouter/free" or model.endswith(":free")) else "paid"
    if host in VERIFIED_FREE_HOSTS or (policy and host in policy.extra_free_hosts):
        return "free"
    return "paid"


def allowed(cls: str, policy: CostPolicy) -> tuple[bool, str]:
    """Må en model i denne klasse bruges? → (ja/nej, forklaring)."""
    if cls in ("local", "free"):
        return True, ""
    if not policy.allow_paid:
        return False, "Betalte AI-udbydere er slået fra (AI_ALLOW_PAID_PROVIDERS=false)"
    if policy.budget_dkk <= 0:
        return False, "Månedsbudgettet til betalt AI er 0 kr."
    return True, ""
