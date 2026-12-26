"""Modelregister: indlæser modeller fra databasen, holder styr på forbrug og vælger model."""
from __future__ import annotations

import asyncio
import time
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.security import SecretVault
from app.db.models import ModelConfig, Secret, UsageRecord
from app.llm import costpolicy, router
from app.llm.base import ChatResult, LLMProvider, ModelSpec
from app.llm.providers import AnthropicProvider, OllamaProvider, OpenAIProvider, OwnAIProvider

_settings = get_settings()
ollama = OllamaProvider(_settings.ollama_url)
PROVIDERS: dict[str, LLMProvider] = {
    "ollama": ollama,
    "openai": OpenAIProvider(),
    "openai_compatible": OpenAIProvider(),
    "anthropic": AnthropicProvider(),
    "own_ai": OwnAIProvider(),
}

# Standardmodeller der oprettes ved første opstart. Priser i DKK pr. 1M tokens (ca., opdatér i UI).
DEFAULT_MODELS = [
    # Renés egen AI-server (selfhost/). Adressen lægges i nøglen own_ai_url, adgangsnøglen i own_ai_key. Privat og gratis:
    # bruges til private opgaver og som reserve, når de gratis cloudmodeller har nået deres loft.
    dict(provider="own_ai", model="auto", label="Egen AI-server", tier="local_large", context_window=32768,
         secret_name="own_ai_key", capabilities=["chat", "tools", "reasoning", "code"], enabled=False),
    dict(provider="ollama", model=_settings.ollama_default_model, label="Lokal – hurtig", tier="local_small",
         context_window=16384, capabilities=["chat", "tools"]),
    dict(provider="ollama", model=_settings.ollama_large_model, label="Lokal – stor", tier="local_large",
         context_window=16384, capabilities=["chat", "tools", "reasoning"]),
    dict(provider="ollama", model=_settings.ollama_code_model, label="Lokal – kode", tier="local_code",
         context_window=16384, capabilities=["chat", "code"]),
    dict(provider="anthropic", model="claude-sonnet-5-5", label="Claude Sonnet", tier="cloud", context_window=200000,
         cost_in_dkk_per_mtok=21.0, cost_out_dkk_per_mtok=105.0, secret_name="anthropic_api_key",
         capabilities=["chat", "tools", "reasoning", "code", "vision"], enabled=False),
    dict(provider="openai", model="gpt-4.1-mini", label="GPT-4.1 mini", tier="cloud", context_window=128000,
         cost_in_dkk_per_mtok=2.8, cost_out_dkk_per_mtok=11.2, secret_name="openai_api_key",
         capabilities=["chat", "tools", "code"], enabled=False),
    # Groq (OpenAI-kompatibel). Samme modeller som Lite-appens AI-server. Priser er forsigtige skøn – opdatér i UI.
    dict(provider="openai_compatible", model="openai/gpt-oss-120b", label="Groq – GPT-OSS 120B", tier="cloud",
         context_window=131072, cost_in_dkk_per_mtok=1.2, cost_out_dkk_per_mtok=4.8, base_url="https://api.groq.com/openai/v1",
         secret_name="groq_api_key", capabilities=["chat", "tools", "reasoning", "code"], enabled=False),
    dict(provider="openai_compatible", model="openai/gpt-oss-20b", label="Groq – GPT-OSS 20B (hurtig)", tier="cloud",
         context_window=131072, cost_in_dkk_per_mtok=0.8, cost_out_dkk_per_mtok=3.2, base_url="https://api.groq.com/openai/v1",
         secret_name="groq_api_key", capabilities=["chat", "tools"], enabled=False),
    # Eget loft på Groqs gratisniveau (8K tokens/min pr. model) → reserve når de andre har travlt
    dict(provider="openai_compatible", model="qwen/qwen3.8-27b", label="Groq – Qwen 3.8 27B", tier="cloud",
         context_window=131072, cost_in_dkk_per_mtok=0.8, cost_out_dkk_per_mtok=3.2, base_url="https://api.groq.com/openai/v1",
         secret_name="groq_api_key", capabilities=["chat", "tools", "code"], enabled=False),
    # Flere gratis udbydere, så agenterne ikke står stille, når Groqs lofter er nået. Slås til, når nøglen lægges ind
    # (Konto → Nøgler). "Prisen" er kun en rækkefølge/styrke for modelvalget – gratis modeller bogføres til 0 kr.
    # Modelnavnene er udbydernes "seneste"-aliasser; findes en model ikke, hviler den, og den næste prøves.
    dict(provider="openai_compatible", model="gemini-flash-lite-latest", label="Gemini Flash-Lite (gratis)", tier="cloud",
         context_window=1000000, cost_in_dkk_per_mtok=0.9, cost_out_dkk_per_mtok=3.3,
         base_url="https://generativelanguage.googleapis.com/v1beta/openai", secret_name="gemini_api_key",
         capabilities=["chat", "tools", "vision"], enabled=False),
    dict(provider="openai_compatible", model="mistral-small-latest", label="Mistral Small (gratis)", tier="cloud",
         context_window=128000, cost_in_dkk_per_mtok=0.9, cost_out_dkk_per_mtok=3.4, base_url="https://api.mistral.ai/v1",
         secret_name="mistral_api_key", capabilities=["chat", "tools"], enabled=False),
    dict(provider="openai_compatible", model="gemini-flash-latest", label="Gemini Flash (gratis)", tier="cloud",
         context_window=1000000, cost_in_dkk_per_mtok=1.1, cost_out_dkk_per_mtok=4.5,
         base_url="https://generativelanguage.googleapis.com/v1beta/openai", secret_name="gemini_api_key",
         capabilities=["chat", "tools", "reasoning", "code", "vision"], enabled=False),
    dict(provider="openai_compatible", model="mistral-medium-latest", label="Mistral Medium (gratis)", tier="cloud",
         context_window=128000, cost_in_dkk_per_mtok=1.1, cost_out_dkk_per_mtok=4.6, base_url="https://api.mistral.ai/v1",
         secret_name="mistral_api_key", capabilities=["chat", "tools", "reasoning", "code"], enabled=False),
]


def cost_policy(budget_dkk: float | None = None) -> costpolicy.CostPolicy:
    """Pris-politikken fra miljøet (0 kr. og ingen betalte udbydere som standard)."""
    # ZERO_COST_MODE vinder altid: betalte udbydere er slået fra, uanset AI_ALLOW_PAID_PROVIDERS (nøgler slettes ikke).
    return costpolicy.CostPolicy(allow_paid=_settings.ai_allow_paid_providers and not _settings.zero_cost_mode,
                                 budget_dkk=_settings.cloud_budget_dkk_month if budget_dkk is None else budget_dkk,
                                 extra_free_hosts=costpolicy.parse_hosts(_settings.ai_free_hosts))


def _stored(vault, ciphertext: str) -> str:
    try:
        return vault.decrypt(ciphertext)
    except Exception:   # kan ikke læses (fx skiftet hovednøgle) → behandles som en anden nøgle
        return ""


class Registry:
    def __init__(self):
        self._health: dict[str, tuple[float, bool]] = {}
        self._cool: dict[str, float] = {}          # model → tidspunkt hvor "rate limit" er overstået
        self._lat: dict[str, float] = {}           # model → glidende gennemsnit af svartid i sekunder (kun vellykkede kald)

    def observe(self, spec: ModelSpec, seconds: float) -> None:
        k = f"{spec.provider}:{spec.model}"
        old = self._lat.get(k)
        self._lat[k] = round(seconds if old is None else old * 0.7 + seconds * 0.3, 2)

    def latency(self) -> dict[str, float]:
        return dict(self._lat)

    def cool(self, spec: ModelSpec, seconds: float) -> None:
        # Op til et døgn: et dagsloft hos en gratis udbyder skal huskes, så der ikke spildes kald på en model, der er lukket
        self._cool[f"{spec.provider}:{spec.model}"] = time.time() + max(1.0, min(seconds, 86400.0))

    def soonest(self) -> float | None:
        """Sekunder, til den første model, der hviler, er klar igen – None, hvis ingen hviler."""
        now = time.time()
        left = [t - now for t in self._cool.values() if t > now]
        return min(left) if left else None

    async def seed(self, db: AsyncSession) -> None:
        # Tilføj standardmodeller der mangler (også i eksisterende installationer), uden at røre brugerens ændringer
        have = {(p, m) for p, m in (await db.execute(select(ModelConfig.provider, ModelConfig.model))).all()}
        have_secrets = set((await db.scalars(select(Secret.name))).all())
        for m in DEFAULT_MODELS:
            if (m["provider"], m["model"]) not in have:
                # nye standardmodeller slås til med det samme, hvis nøglen allerede findes
                db.add(ModelConfig(**{**m, "enabled": m.get("enabled", True) or m.get("secret_name") in have_secrets}))
        await db.commit()
        # Nøgler fra .env flyttes krypteret ind i databasen
        vault = SecretVault(_settings.master_key)
        for name, val in (("openai_api_key", _settings.openai_api_key), ("anthropic_api_key", _settings.anthropic_api_key),
                          ("groq_api_key", _settings.groq_api_key), ("gemini_api_key", _settings.gemini_api_key),
                          ("mistral_api_key", _settings.mistral_api_key), ("nvidia_api_key", _settings.nvidia_api_key),
                          ("own_ai_key", _settings.own_ai_key),
                          ("own_ai_url", _settings.own_ai_url)):
            if not val:
                continue
            row = await db.scalar(select(Secret).where(Secret.name == name))
            if row is None:
                db.add(Secret(name=name, ciphertext=vault.encrypt(val)))
                await db.execute(ModelConfig.__table__.update().where(ModelConfig.secret_name == name).values(enabled=True))
            elif _stored(vault, row.ciphertext) != val:
                # Nøglen er skiftet i Vercel (fx en ny Gemini-nøgle): den nye vinder, så en gammel nøgle ikke bliver hængende
                row.ciphertext = vault.encrypt(val)
                self._health.clear()
        await db.commit()

    async def specs(self, db: AsyncSession) -> list[ModelSpec]:
        vault = SecretVault(_settings.master_key)
        rows = (await db.scalars(select(ModelConfig).where(ModelConfig.enabled.is_(True)))).all()
        secrets = {s.name: s.ciphertext for s in (await db.scalars(select(Secret))).all()}
        pol = cost_policy()
        out = []
        for r in rows:
            key = vault.decrypt(secrets[r.secret_name]) if r.secret_name in secrets else ""
            base_url = r.base_url
            if r.provider == "own_ai" and not base_url and "own_ai_url" in secrets:
                base_url = _stored(vault, secrets["own_ai_url"])
            out.append(ModelSpec(provider=r.provider, model=r.model, tier=r.tier, context_window=r.context_window,
                                 cost_in=r.cost_in_dkk_per_mtok, cost_out=r.cost_out_dkk_per_mtok,
                                 capabilities=r.capabilities or [], base_url=base_url, api_key=key, id=r.id,
                                 free=costpolicy.spec_class(r.provider, r.model, base_url, pol) == "free"))
        return out

    async def available(self, specs: list[ModelSpec]) -> set[str]:
        async def check(s: ModelSpec) -> tuple[str, bool]:
            k = f"{s.provider}:{s.model}"
            cached = self._health.get(k)
            if cached and time.time() - cached[0] < 60:
                return k, cached[1]
            ok = bool(s.api_key) if not s.is_local else await PROVIDERS[s.provider].health(s)
            self._health[k] = (time.time(), ok)
            return k, ok
        # PRIS-FIREWALL: betalte modeller findes slet ikke for resten af systemet, medmindre ejeren har slået dem til.
        # Alle veje til en model (chat, agenter, baggrundsjob, research) går gennem denne funktion.
        pol = cost_policy()
        specs = [s for s in specs
                 if costpolicy.allowed(costpolicy.spec_class(s.provider, s.model, s.base_url, pol), pol)[0]]
        results = await asyncio.gather(*(check(s) for s in specs))
        now = time.time()
        return {k for k, ok in results if ok and self._cool.get(k, 0) <= now}

    async def cloud_spent_this_month(self, db: AsyncSession) -> float:
        start = datetime.now(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        return float(await db.scalar(select(func.coalesce(func.sum(UsageRecord.cost_dkk), 0.0))
                                     .where(UsageRecord.ts >= start)) or 0.0)

    async def route(self, db: AsyncSession, text: str, *, forced: str | None = None, history_len: int = 0,
                    needs_tools: bool = False, tier: str | None = None) -> router.RouteDecision:
        specs = await self.specs(db)
        avail = await self.available(specs)
        prefs = await _get_pref(db)
        mode = await current_mode(db)
        return router.choose(specs, text, available=avail, cloud_spent=await self.cloud_spent_this_month(db),
                             # miljøets budget er det hårde loft; brugerens indstilling kan kun sænke det
                             cloud_budget=min(float(prefs.get("cloud_budget_dkk", _settings.cloud_budget_dkk_month)),
                                              _settings.cloud_budget_dkk_month),
                             forced=forced, prefer_cloud=prefs.get("prefer_cloud", False),
                             history_len=history_len, needs_tools=needs_tools, preferred_tier=tier,
                             mode=mode, latency=self._lat)

    async def record_usage(self, db: AsyncSession, spec: ModelSpec, tin: int, tout: int, agent: str = "") -> None:
        db.add(UsageRecord(provider=spec.provider, model=spec.model, tokens_in=tin, tokens_out=tout,
                           cost_dkk=0.0 if spec.free else spec.cost(tin, tout),   # gratis niveau = 0 kr. (prisen er kun et styrkemål)
                           agent=agent, job_id=db.info.get("job_id")))
        await db.commit()

    async def chat(self, db: AsyncSession, spec: ModelSpec, messages: list[dict], agent: str = "",
                   **kw) -> ChatResult:
        t0 = time.monotonic()
        res = await PROVIDERS[spec.provider].chat(spec, messages, **kw)
        self.observe(spec, time.monotonic() - t0)
        await self.record_usage(db, spec, res.tokens_in, res.tokens_out, agent)
        return res


async def current_mode(db: AsyncSession) -> str:
    """Tilstand for dette kald: en navngiven agents tilstand (sat på sessionen) vinder over brugerens standard."""
    if db.info.get("mode") in router.MODES:
        return db.info["mode"]
    from app.db.tenant import tenant_of
    if tenant_of(db) is None:
        return "balanced"
    from app.db.models import Assistant
    a = await db.scalar(select(Assistant).limit(1))
    return router.normalize_mode((a.model_prefs or {}).get("mode") if a else None)


async def _get_pref(db: AsyncSession) -> dict:
    from app.db.models import Setting
    s = await db.get(Setting, "models")
    return s.value if s else {}


registry = Registry()
