# Modelvalg og gratis-niveauer

*Slået op 11. december 2026. Lofter ændrer sig ofte – tjek igen før større beslutninger. Tallene er fra tredjeparts-oversigter, der
henviser til udbydernes egne sider; udbydernes sider er ikke læst direkte herfra.*

## Rækkefølge

Niveau → modeller hos første udbyder → næste udbyder. Standard: Groq → Gemini → Mistral → OpenRouter → (Cerebras) → egen server.
Billeder går kun til modeller i `vision`-listen. JSON-svar går ikke til OpenRouter.

| Niveau | Bruges til | Første valg (Groq) |
|---|---|---|
| `reasoning` | Chat, planlægning, QA | `openai/gpt-oss-120b`, derefter `qwen/qwen3.8-27b`, `llama-3.3-70b-versatile`, `openai/gpt-oss-20b`, `llama-3.1-8b-instant` |
| `fast` | Korte svar, klassifikation | `openai/gpt-oss-20b` … |
| `code` | Kode | `openai/gpt-oss-120b` … |
| vision | Billeder | `meta-llama/llama-4-scout-17b-16e-instruct` … |

På serveren vælger `backend/app/llm/router.py` efter opgavens sværhedsgrad (1–5), om det er kode, og agentens foretrukne klasse.
Gratis cloud-modeller er altid med; betalte kun med tilladelse og budget.

## Gratis-niveauer (det, firewallen bygger på)

| Udbyder | Gratis? | Lofter som oplyst | Kilder |
|---|---|---|---|
| Groq | Ja, uden kort | Indtil nu: 30 kald/min., 1.000 kald/døgn, 8.000 tokens/min., 200.000 tokens/døgn pr. model. **Fra 14. dec. 2026 angiveligt 10 kald/min. og 100 kald/døgn pr. model** | aiforgeguide.com, freeaitier.com (2. dec.), klymentiev.com og activepieces.com (ændringen 14. dec.) |
| Google Gemini | Ja, på Flash, Flash-Lite og Gemini 4 Hydrogen | Flash ca. 5 kald/min. og 20 kald/døgn; Flash-Lite ca. 15 kald/min. og 500 kald/døgn (varierer pr. projekt) | scriptbyai.com, aifreeapi.com, toolfolio.com |
| Mistral | Ja, "gratis tilstand" uden kort | 1 kald/sek., 500.000 tokens/min. | help.mistral.ai, developersdigest.tech |
| OpenRouter | Ja, kun `:free`-modeller | 20 kald/min., 50 kald/døgn (1.000 efter køb af credits for mindst 10 USD) | OpenRouters hjælpeside, requesty.ai |
| Cerebras | **Uklart** | Nogle kilder: 1 mio. tokens/døgn gratis. Andre: det stående gratis niveau blev fjernet 16. juli 2026, nu kun prøvekredit | freellms.org mod agentdeals.dev |

Derfor er Cerebras klassificeret som ubekræftet og slået fra som standard.

**Praktisk betydning:** med kun Groq og de nye lofter er der ca. 500 chat-svar i døgnet til alle brugere. Gemini Flash-Lite lægger ca. 500
til, Mistral er i praksis kun begrænset af hastighed. Den billigste vej til en chat, der ikke løber tør, er at lægge en gratis Gemini- og
en gratis Mistral-nøgle på `jarvis-ai`.

## Fremtidig lokal drift (MacBook M1, 16 GB)

Ikke afprøvet. En M1 med 16 GB fælles hukommelse kan realistisk køre modeller på 4–9 GB i 4-bit kvantisering (klassen 4–12 mia.
parametre) med brugbar hastighed; 14 mia. parametre og derover bliver trangt sammen med resten af systemet. `selfhost/install.sh` vælger
allerede model efter hukommelse. Konkrete modelnavne og hastigheder skal måles på maskinen, før de skrives ned som anbefaling.

## Egen AI-server for agenterne, privat tilstand og svartid (12. dec. 2026)

- **Egen AI-server** (`own_ai`, `OwnAIProvider` i `llm/providers.py`): server-agenterne kan nu bruge Renés egen AI-server
  (`selfhost/`, Ollama bag adgangsvagten) – OpenAI-format på `/v1/chat/completions` med Bearer-nøgle, modellen `auto`,
  helbred via `/health`. Adresse og nøgle: `OWN_AI_URL`/`OWN_AI_KEY` på Vercel eller Konto → Nøgler (`own_ai_url`,
  `own_ai_key`). Modellen slås til, når nøglen lægges ind. Regnes som lokal (gratis, privat) af pris-firewallen og routeren:
  enkle opgaver går til den først, svære til gratis cloud, og den er reserve, når cloud-lofterne er nået.
- **Privat tilstand** (`mode = "private"`, "Privat (kun egen AI)"): kun modeller på egen maskine/server. Svarer ingen, fejler
  opgaven med en forklaring – den sendes aldrig til cloud, heller ikke ved manuelt valg.
- **Svartid:** registret måler hver vellykket models svartid (glidende gennemsnit). Modeller, der i snit bruger over 20 sek.,
  prøves efter de hurtigere i samme gruppe. Vises som `latency_s` i `/api/models`.
- Test: `backend/tests/test_router_private.py`.
