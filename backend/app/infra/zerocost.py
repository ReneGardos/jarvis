"""ZERO_COST_MODE – the global budget switch (default ON).

When on:
  * paid AI providers are refused even if AI_ALLOW_PAID_PROVIDERS=true (app/llm/registry.cost_policy),
  * E2B (the paid cloud computer) is refused – the local Computer Engine is used instead,
  * connectors that bill per use (OpenArt, Phone Harness, Bland) cannot be connected or called,
  * paid video/automation adapters stay disabled.
Nothing is deleted: stored API keys and existing connections stay where they are, they are just not used.
Nothing silently falls back to a paid service: a blocked call raises ZeroCostBlocked with an explanation.
"""
from __future__ import annotations

import os

from app.infra.runtime import ZeroCostBlocked

# Connectors in app/services/connect.CATALOG that cost money at the provider (verified from their own catalog texts).
PAID_CONNECTORS = {
    "openart": "OpenArt bills credits for video/images",
    "phoneharness": "Phone Harness cloud phones bill per minute",
    "bland": "Bland bills per call minute",
}

# Every external service an engine may use, classified. "free" = official API without charge for this use;
# "local" = runs on the Mac; "paid" = disabled in zero-cost mode; "optional" = off unless the owner turns it on.
SERVICES: dict[str, dict] = {
    "ollama": {"class": "local", "engine": "cloud", "note": "Local models"},
    "playwright": {"class": "local", "engine": "computer", "note": "Chromium via Playwright (Apache-2.0)"},
    "e2b": {"class": "paid", "engine": "computer", "note": "E2B cloud desktop – optional, disabled in zero-cost mode"},
    "ios_shortcuts": {"class": "free", "engine": "phone", "note": "Apple Shortcuts → HTTPS webhook"},
    "adb": {"class": "local", "engine": "phone", "note": "Android platform-tools on the Mac"},
    "ntfy": {"class": "free", "engine": "phone", "note": "Push via ntfy.sh (or self-hosted ntfy)"},
    "webpush": {"class": "free", "engine": "phone", "note": "Web Push to the installed PWA"},
    "search_console": {"class": "free", "engine": "google", "note": "Search Console API – no charge, quota-limited"},
    "analytics_data": {"class": "free", "engine": "google", "note": "GA4 Data API – free core quota"},
    "facebook": {"class": "free", "engine": "social", "note": "Graph API – needs Meta app review for other users"},
    "instagram": {"class": "free", "engine": "social", "note": "Instagram Graph API – business/creator account"},
    "linkedin": {"class": "free", "engine": "social", "note": "Posts API – needs w_member_social"},
    "youtube": {"class": "free", "engine": "social", "note": "Data API v3 – 10,000 units/day default"},
    "pinterest": {"class": "free", "engine": "social", "note": "API v5 – trial access until approved"},
    "tiktok": {"class": "free", "engine": "social", "note": "Content Posting API – private-only until app audit"},
    "google_business": {"class": "free", "engine": "social", "note": "Business Profile API – access must be requested"},
    "ffmpeg": {"class": "local", "engine": "media", "note": "FFmpeg (LGPL/GPL)"},
    "comfyui": {"class": "local", "engine": "media", "note": "ComfyUI on the Mac (GPL-3.0)"},
    "piper": {"class": "local", "engine": "media", "note": "Piper TTS (MIT)"},
    "whisper": {"class": "local", "engine": "media", "note": "faster-whisper (MIT)"},
    "openart": {"class": "paid", "engine": "media", "note": PAID_CONNECTORS["openart"]},
    "composio": {"class": "optional", "engine": "social", "note": "Optional, proprietary: free plan stops at its monthly cap (no overage on Free); never required"},
    "phoneharness": {"class": "paid", "engine": "phone", "note": PAID_CONNECTORS["phoneharness"]},
    "bland": {"class": "paid", "engine": "phone", "note": PAID_CONNECTORS["bland"]},
    "github_actions": {"class": "free", "engine": "cloud", "note": "Bounded scheduled jobs/CI only – no free GPU"},
    "github_pages": {"class": "free", "engine": "cloud", "note": "Static frontend hosting"},
    "tailscale": {"class": "optional", "engine": "cloud", "note": "Free Personal plan – optional private access"},
}


def enabled(env: dict | None = None) -> bool:
    """ZERO_COST_MODE env var; anything but an explicit false value means ON."""
    raw = (env if env is not None else os.environ).get("ZERO_COST_MODE", "true")
    return str(raw).strip().lower() not in ("0", "false", "no", "nej", "off")


def service_allowed(name: str, *, zero_cost: bool | None = None) -> tuple[bool, str]:
    svc = SERVICES.get(name)
    if svc is None:
        return False, f"Unknown service '{name}' – not on the verified list"
    zc = enabled() if zero_cost is None else zero_cost
    if svc["class"] == "paid" and zc:
        return False, f"{name}: {svc['note']}. Blocked because ZERO_COST_MODE=true."
    return True, ""


def require(name: str, *, zero_cost: bool | None = None) -> None:
    ok, why = service_allowed(name, zero_cost=zero_cost)
    if not ok:
        raise ZeroCostBlocked(why)


def connector_allowed(kind: str, *, zero_cost: bool | None = None) -> tuple[bool, str]:
    zc = enabled() if zero_cost is None else zero_cost
    if zc and kind in PAID_CONNECTORS:
        return False, (f"{PAID_CONNECTORS[kind]}. Jarvis kører i 0 kr.-tilstand (ZERO_COST_MODE=true), så denne forbindelse er slået fra. "
                       "Din nøgle/forbindelse er ikke slettet.")
    return True, ""


def report(zero_cost: bool | None = None) -> list[dict]:
    """Zero-cost verification table for the dashboard and docs."""
    zc = enabled() if zero_cost is None else zero_cost
    return [{"service": k, "class": v["class"], "engine": v["engine"], "note": v["note"],
             "active_allowed": service_allowed(k, zero_cost=zc)[0]} for k, v in SERVICES.items()]
