# JARVIS 3.0 Ultimate – køreplan

*11. december 2026. Rækkefølgen følger specifikationens prioritetsliste (afsnit 45). Status er sat ud fra kode og tests – ikke ud fra
hensigter. Løbende fremdrift står i `JARVIS_IMPLEMENTATION_STATUS.md`.*

Forklaring: ✅ findes og er testet · 🟡 findes delvist · ⬜ mangler · 🔒 kræver noget udefra (konto, nøgle, enhed, Renés ja)

| # | Modul | Status | Hvad der mangler |
|---|---|---|---|
| 1 | Bevar projektet, stabil kerne | ✅ | Backup-gren, alle tests grønne. Tre gamle PR'er (#25, #26, #34) bør lukkes |
| 2 | Flere brugere og sikkerhed | ✅ / 🟡 | Assistent-identitet samlet under Din assistent (lavet). Global rate limiting er lavet og slår til, når en gratis Upstash-store sættes på `jarvis-ai` |
| 3 | Chat-pålidelighed | 🟡 | Rettet: lofter, afbrudte svar, hæng. Mangler: besked gemt på serveren med request-id, genoptagelse af halve svar |
| 4 | Én AI-motor, automatisk skift | 🟡 | Gateway, firewall og modelcenter er lavet. Mangler: agenterne på serveren gennem samme gateway; forbrug pr. udbyder i modelcentret |
| 5 | Jarvis-kernen (plan → delegér → kontrol) | ✅ / 🟡 | Chatten fordeler selv flertrinsopgaver; planer kører på serveren og overlever, at appen lukkes; blandede planer: trin i appens egne data (kunder, fakturaer …) udføres af appen. App-trin, der ændrer/sletter, spørger om dit ja på plankortet |
| 6 | Agenter | ✅ / 🟡 | 23 definitioner, delegering, QA, løkkeværn, de 24 roller kortlagt (`JARVIS_AGENT_ARCHITECTURE.md`), gennemgang mellem agenter i planer. Tegning og billeder indgår i planer på serveren som app-trin (selve tegningen kræver, at appen er åben) |
| 7 | Dashboard og design | 🟡 | Appen har tema, mobil- og computerlayout. Et samlet redesign efter specifikationens palette er ikke lavet |
| 8 | Live agent-oversigt | ✅ / 🟡 | Siden Live: realtid, opgavegraf, Stop/Prøv igen. Forbrug pr. opgave og pr. model, Pause/Fortsæt. Resterende kvote vises på AI-modeller, når udbyderen selv melder den (Groq) |
| 8b | System-overblik | ✅ | Siden System: app, server, database, hjerteslag, agenter, computere, AI-udbydere og egen AI-server |
| 9 | Vedvarende opgaver | ✅ / 🔒 | Motoren findes. Lange opgaver kræver en altid-tændt arbejder (lejet server) – Vercel stopper efter ca. 5 min. |
| 10 | Hukommelse | ✅ | Type, sikkerhed (bekræftet/sagt/antagelse), kilde og udløb – i appen og i serverens hukommelse |
| 11 | Udvikling og computer | 🟡 / 🔒 | Kræver at GitHub forbindes én gang, og en E2B-nøgle til skycomputeren |
| 12 | Firma | ✅ | Tilbud, fakturakladder, kunder findes. Betalinger er bevidst udeladt |
| 13 | CAD | ✅ / 🟡 | DXF (2D og 3D), IFC4, glTF, OBJ, STL, STEP (AP214, plane flader), SVG og PDF-tegningssæt findes. Mangler: STEP som massive legemer, DWG (kræver licenseret konverter), tolkning af uploadede tegninger |
| 14 | Selvforbedring | 🟡 / 🔒 | Gren → PR → preview → godkendelse findes; ikke prøvet mod rigtig GitHub. Oversigt over åbne forslag på siden Forbedringer |
| 15 | Phone Harness | 🟡 / 🔒 | Forbindelse via MCP er lagt ind; ikke bekræftet. Egen iPhone/Android via Mac/adb mangler |
| 16 | Enheder | ✅ / 🟡 | Parring, hjemmebase, godkendelser findes under `/api/devices`. Specifikationens `/api/network/*`-navne er ikke indført (ville være en dublet) |
| 17 | Automatik | ✅ | Tidsstyring, rutiner og webhooks udefra (Zapier, Make, n8n, Shopify …). Mangler: betingede forløb i en editor |
| 18 | Research | ✅ | Kilder, kildekontrol, vidensgraf |
| 19 | Dokumenter | ✅ | OCR sker via billed-AI (højst 4 sider pr. fil) |
| 20 | Stemme | ✅ | Vækkeord og afbrydelse findes; tale-til-tekst bruger Groq |
| 21 | Hjemmeside og SEO | 🟡 | SEO-tjek findes. Search Console/Analytics kræver Renés Google-login |
| 22 | Sociale medier | ⬜ / 🔒 | Indholdsplaner findes; udgivelse kræver hver platforms godkendelse og Renés konti |
| 23 | Billeder og video | 🟡 | Billeder ja. Video kun via betalt forbindelse |

## Næste trin, i rækkefølge

1. **Udgiv gatewayen** (`api/` → Vercel-projektet `jarvis-ai`) og læg en gratis Gemini- og Mistral-nøgle ind. Uden dette ændrer intet
   sig for den kørende chat. *Kræver René.*
2. **Chat på serveren:** request-id, besked gemt før modelkald, idempotens, genoptagelse. Flytter chatten bag samme opgave-motor som agenterne.
3. ~~Agenterne med samme regler som chatten~~ – lavet (skift ved loft/fejl, Gemini og Mistral som gratis reserve). Nøglerne ligger stadig to steder.
4. ~~Live agent-overblik med opgavegraf~~ – lavet (siden Live; forespørgsler med version i stedet for SSE, fordi serveren kører på Vercel).
5. ~~Rollekort~~ – lavet: `JARVIS_AGENT_ARCHITECTURE.md`.
6. **Design:** fælles designsystem og gennemgang af hovedskærmene på telefon, iPad og computer.
7. Derefter modul for modul efter tabellen ovenfor.

## Dokumenter

Specifikationen beder om 17 dokumenter. Skrevet nu: audit, eksisterende funktioner, køreplan, status, AI-motor, modelvalg,
chat-pålidelighed, Phone Harness og lokal drift. De øvrige emner er dækket af eksisterende dokumenter, indtil de bliver skrevet om:

| Ønsket | Findes i dag som |
|---|---|
| `JARVIS_TASK_ENGINE.md` | `ARCHITECTURE.md` (agenter og rollekort står nu i `JARVIS_AGENT_ARCHITECTURE.md`) |
| `JARVIS_UNIVERSAL_DEVICE_MANAGER.md` | `ENHEDER.md` |
| `JARVIS_SECURITY.md` | `SECURITY.md` |
| `JARVIS_MEMORY.md` | `ARCHITECTURE.md`, `INTELLIGENCE.md` |
| `JARVIS_DEPLOYMENT.md` | `INSTALL.md`, `EGEN-AI-SERVER.md` |
| `JARVIS_TESTING.md` | `.github/workflows/tests.yml` (listen over alle testsuiter) |
| `JARVIS_CHANGELOG.md` | `CHANGELOG.md` i roden |
