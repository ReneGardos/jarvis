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
