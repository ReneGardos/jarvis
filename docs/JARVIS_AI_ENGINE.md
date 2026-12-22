# JARVIS AI-motor (gateway, pris-firewall, automatisk skift)

*Gælder fra grenen `feature/jarvis-3.0-upgrade`, 11. december 2026.*

## Hvad den gør

Appen sender en samtale og et **niveau** (`reasoning`, `fast`, `code` – eller billeder) til `POST /api/chat`. Den vælger aldrig selv en
model. Gatewayen gør resten:

1. **Kandidater.** `api/_providers.js` laver en prioriteret liste af (udbyder, model). Kun udbydere, der har en nøgle og slipper gennem
   pris-firewallen, og kun modeller, der kan det, opgaven kræver (billeder → vision-modeller; JSON → udbydere med JSON-svar).
2. **Helbred.** Modeller, der har nået et loft, og udbydere med gentagne fejl flyttes bagest, til de er klar igen.
3. **Kald.** Første kandidat kaldes. Loft (429), for stor forespørgsel (413), serverfejl (5xx), manglende model eller en udbyder, der ikke
   svarer inden 20 sekunder → næste kandidat. Ugyldig nøgle (401/403) → hele udbyderen springes over.
4. **Svar.** Teksten streames til appen. Dør svaret, før der er kommet tekst, fortsætter gatewayen stille hos næste kandidat. Er der
   allerede sendt tekst, får appen en fejl (ellers ville teksten blive dobbelt) – svaret markeres aldrig som færdigt.
5. **Sammenhæng.** Hver kandidat får præcis de samme beskeder (systemtekst, historik, værktøjssvar). Der er ingen tilstand hos udbyderen,
   så et skift kan ikke miste samtalen.

Brugeren ser én assistent. Hvilken model der svarede, står i `done.model` (og `done.switched`, hvis der blev skiftet undervejs) og vises
kun i modelcentret og i beskedens detaljer.

## Udbydere

| Udbyder | Miljøvariabel | Klasse | Bemærkning |
|---|---|---|---|
| Mistral | `MISTRAL_KEY` | gratis | **Første valg, når nøglen er sat.** Kun open source-modeller (Apache 2.0): Mistral Large 3 og Small 3.2, også billeder. Gratisplanen: ca. 500.000 tokens/min. Indhold må bruges til træning |
| Groq | `GROQ_KEY` | gratis | Første valg uden Mistral-nøgle, ellers reserve. Tre modeller i kæden, hver med egen kvote (8.000 tokens/min) |
| Google Gemini | `GEMINI_KEY` | gratis | Flash og Flash-Lite. Også billeder. Indhold må bruges til træning på gratisniveauet |
| OpenRouter | `OPENROUTER_KEY` | gratis | **Kun** `openrouter/free` og modeller, der ender på `:free`. Ikke til JSON-svar |
| NVIDIA | `NVIDIA_KEY` | ubekræftet | Open source-modeller fra build.nvidia.com, ca. 40 forespørgsler/min. Prøvetjeneste – slået fra, indtil `AI_ALLOW_UNVERIFIED_FREE_PROVIDERS=true` |
| Cerebras | `CEREBRAS_KEY` | ubekræftet | Slået fra, indtil `AI_ALLOW_UNVERIFIED_FREE_PROVIDERS=true` |
| Egen server | `AI_CUSTOM_URL` + `AI_CUSTOM_KEY` | egen | OpenAI-kompatibel, kun https (fx `selfhost/`) |

Groq er sat op på den kørende server i dag (muligvis også Gemini – det viser modelcentret, når serveren er opdateret). De andre virker, så snart deres nøgle ligger som miljøvariabel på Vercel-projektet
`jarvis-ai`. Rækkefølgen kan ændres med `AI_PROVIDER_ORDER`. `AI_PRIVATE_ONLY=true` springer udbydere over, der må træne på indholdet.

Ny udbyder = én post i `PROVIDERS` (adresse, nøglens navn, modeller pr. niveau, klasse). Ingen anden kode skal ændres.

## Pris-firewall (0 kr.)

```
AI_MONTHLY_BUDGET_DKK=0
AI_ALLOW_PAID_PROVIDERS=false
AI_ALLOW_UNVERIFIED_FREE_PROVIDERS=false
```

- **Gatewayen (`api/`):** `eligible()` afviser enhver udbyder i klassen `paid`, medmindre der både er tilladelse og et budget over 0.
  Der ligger ingen betalt udbyder i registret. Bemærk: gatewayen kan ikke tælle forbrug i kroner (den har ingen database), så betalt AI
  bør ikke slås til her.
- **Serveren (`backend/app/llm/costpolicy.py`):** modeller klassificeres som `local`, `free` eller `paid`. Betalte modeller fjernes i
  `Registry.available()`, som alle veje til en model går igennem (chat, agenter, baggrundsjob, research). Gratis modeller tæller ikke i
  budgettet og bogføres til 0 kr. Den betalte stemme-reserve (OpenAI TTS) er lukket på samme måde.
- **Når alt gratis er brugt:** opgaven fejler ikke stille. Chatten svarer "travl – prøv igen om N sekunder" med en Prøv igen-knap, og
  beskeden bliver stående.

**Hvad firewallen ikke kan:** se, om der er slået betaling til på selve kontoen hos fx Groq. Så længe der ikke er knyttet et betalingskort
til en udbyder-konto, kan den ikke opkræve noget. Ingen kontorotation og ingen omgåelse af lofter: ét sæt nøgler, og et nået loft
respekteres, til det udløber.

## Agenterne på serveren

Server-agenterne (opgaver, rutiner, agent-firmaet) kalder modeller gennem `backend/app/llm/` og følger nu samme regler som chatten:

- **Skift ved fejl** (`backend/app/llm/failover.py`): loft (429), serverfejl (5xx), netværksfejl, ugyldig nøgle (401/403) eller en
  model, der ikke findes (404) → modellen hviler, og næste tilladte model får præcis de samme beskeder. Op til 6 forsøg pr. kald.
  Før blev der kun skiftet ved 429, højst 3 gange, og et dagsloft blev glemt efter 2 minutter.
- **Fejl i selve forespørgslen** (400, 422) giver ikke skift – en anden model ville fejle på samme måde.
- **Flere gratis udbydere:** Gemini Flash/Flash-Lite og Mistral Small/Medium ligger som standardmodeller, slået fra. De slås til,
  når nøglen lægges ind i appen under **Konto → Nøgler** (`gemini_api_key`, `mistral_api_key`). Groq står stadig forrest.
- **En model, brugeren selv har valgt,** skiftes aldrig ud – fejlen vises, som den er.

Tests: `backend/tests/test_failover.py` (9), tilføjelser i `test_llm_body.py` og `test_ratelimit.py`.

Chat (`api/`) og agenter (`backend/`) har altså samme udbydere, samme pris-regler og samme skifte-regler, men nøglerne ligger to
steder: chat-serverens som miljøvariabler på Vercel-projektet `jarvis-ai`, agenternes krypteret i databasen via appen.

## Helbred

- **Cooldown pr. model:** ventetiden læses fra udbyderens svar (`Retry-After` eller "try again in 2h3m4s") og huskes i op til 24 timer.
- **Afbryder pr. udbyder:** tre fejl i træk (netværk, 5xx, afbrudt svar, ugyldig nøgle) → udbyderen prøves sidst i 60 sekunder.
- Begge lever i edge-instansens hukommelse. Flere instanser lærer derfor hver for sig – det koster højst et ekstra kald pr. instans.

## AI-modelcenter

`GET /api/models` viser udbydere, klasse, om nøglen er sat (aldrig selve nøglen), modeller pr. niveau, hvilende modeller og politikken.
Appen viser det under **Indstillinger → AI-hjerne → AI-modeller**. Manuelt modelvalg findes ikke i chatten; niveauet vælges af appen ud
fra opgaven.

## Tests

`tests/gateway.test.mjs` (23), `tests/api.test.mjs` (46, uændret adfærd), `backend/tests/test_costpolicy.py` (9),
`lite/tests/aicenter.test.js` (6) og browsertesten `lite/tests/aicenter_ui.py` (telefon, computer, gammel server).

## Kendte begrænsninger

- Ikke prøvet mod de rigtige udbydere – kun mod efterligninger. Modelnavnene hos Gemini og Mistral er aliasser (`…-latest`); skulle et
  navn være udgået, giver udbyderen "model not found", og gatewayen går videre til næste.
- Chat (`api/`) og server-agenter (`backend/app/llm/`) er to stykker kode med samme regler, og nøglerne skal lægges ind begge steder.
- Gemini og Mistral får de klassiske OpenAI-felter (`max_tokens`, ingen `stream_options`). Det er valgt ud fra deres dokumenterede
  kompatibilitet, ikke afprøvet mod de rigtige tjenester.
- Skift midt i et svar er bevidst fravalgt (dobbelt tekst). Appen viser i stedet det halve svar med Prøv igen.
