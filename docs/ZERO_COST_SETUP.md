# Zero-cost setup (0 DKK per month)

`ZERO_COST_MODE=true` is the default. With it on, JARVIS will not use anything that charges money, and it never
falls back to a paid service silently – a blocked call fails with an explanation instead.

## What zero-cost mode blocks

| Blocked | How | Your data |
|---|---|---|
| Paid AI providers (OpenAI, Anthropic, unknown hosts, OpenRouter non-`:free`) | `cost_policy()` forces `allow_paid=false`, even if `AI_ALLOW_PAID_PROVIDERS=true` | keys stay stored |
| Paid cloud TTS fallback | same cost policy | – |
| E2B cloud computer | `cloudpc` refuses `run`/`arkiv` (409, explains the local Computer Engine); `stop` still works | E2B key kept |
| Per-use connectors: OpenArt, Phone Harness, Bland | `/api/connect/start` → 403, `connect.call` refuses, catalog shows them blocked | connections kept |
| Any engine service classed `paid` | `zerocost.require()` before enqueue and before run | – |

Not blocked: local tools (Ollama, Playwright/Chromium, FFmpeg, Piper, Whisper, ComfyUI, ADB), official free APIs
(Search Console, GA4, social platform APIs, Apple Shortcuts, ntfy, Web Push), free-tier AI hosts already verified in
`app/llm/costpolicy.py` (Groq, Google AI Studio, Mistral free mode), and Composio (optional; its free plan stops at
its cap instead of billing). The full table with every service is at `GET /api/infra/zero-cost` and in the app under
Infrastruktur → Mac-server og cloud → 0 kr.-politik.

## Turning it off (only if you decide to pay for something)

```
ZERO_COST_MODE=false
AI_ALLOW_PAID_PROVIDERS=true      # paid AI additionally needs both of these
AI_MONTHLY_BUDGET_DKK=100
```
Paid adapters stay isolated: each one still needs its own key and, where it acts, your approval.

## Minimum free setup checklist

1. Mac server – [MAC_SERVER.md](MAC_SERVER.md) (Docker, Ollama, FFmpeg; all free).
2. Local models: `ollama pull qwen2.5:7b-instruct && ollama pull nomic-embed-text` (fits 16 GB; 14B models do not fit next to the stack).
3. Voice: `scripts/download_voices.sh` (Piper Danish voice, Whisper `small`).
4. Notifications: install the free ntfy app, set `NTFY_TOPIC` to a long random name.
5. iPhone: Infrastruktur → Telefoner → Tilføj iPhone ([PHONE_BRIDGE.md](PHONE_BRIDGE.md)).
6. Android: `./mac/install.sh --android` on the Mac.
7. Google data: your own Google Cloud project + OAuth client ([GOOGLE_ENGINE.md](GOOGLE_ENGINE.md)).
8. Social: platform developer apps as described in [SOCIAL_ENGINE.md](SOCIAL_ENGINE.md) – all free, some need review.
