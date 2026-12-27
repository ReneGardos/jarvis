# JARVIS 3.0 Ultimate – køreplan

> Næste trin for JARVIS 4.0 står i `JARVIS_4_IMPLEMENTATION_STATUS.md`.

*11. december 2026. Rækkefølgen følger specifikationens prioritetsliste (afsnit 45). Status er sat ud fra kode og tests – ikke ud fra
hensigter. Løbende fremdrift står i `JARVIS_IMPLEMENTATION_STATUS.md`.*

Forklaring: ✅ findes og er testet · 🟡 findes delvist · ⬜ mangler · 🔒 kræver noget udefra (konto, nøgle, enhed, Renés ja)

| # | Modul | Status | Hvad der mangler |
|---|---|---|---|
| 1 | Bevar projektet, stabil kerne | ✅ | Backup-gren, alle tests grønne. De gamle PR'er #25, #26 og #34 er lukket (12/12) |
| 2 | Flere brugere og sikkerhed | ✅ / 🟡 | Assistent-identitet samlet under Din assistent (lavet). Global rate limiting er lavet og slår til, når en gratis Upstash-store sættes på `jarvis-ai` |
| 3 | Chat-pålidelighed | ✅ / 🟡 | Rettet: lofter, afbrudte svar, hæng. Server først (12/12): request-id, besked gemt på serveren før modelkald, idempotens, mellemtilstand, genoptagelse fra en anden enhed. Mangler: at serveren selv skriver et svar færdigt, når appen lukkes |
| 4 | Én AI-motor, automatisk skift | ✅ / 🟡 | Gateway, firewall og modelcenter. Agenterne bruger samme regler (Groq → Gemini → Mistral) med Gemini-nøgle på serveren (12/12). Modelcentret viser agenternes nøglestatus og forbrug pr. udbyder. Mangler: nøglerne ligger stadig to steder (chat og server) |
| 5 | Jarvis-kernen (plan → delegér → kontrol) | ✅ / 🟡 | Chatten fordeler selv flertrinsopgaver; planer kører på serveren og overlever, at appen lukkes; blandede planer: trin i appens egne data (kunder, fakturaer …) udføres af appen. App-trin, der ændrer/sletter, spørger om dit ja på plankortet |
| 6 | Agenter | ✅ / 🟡 | 23 definitioner, delegering, QA, løkkeværn, de 24 roller kortlagt (`JARVIS_AGENT_ARCHITECTURE.md`), gennemgang mellem agenter i planer. Tegninger laves af Byggeteknik-agenten på serveren (også med appen lukket); billeder som app-trin |
| 7 | Dashboard og design | ✅ / 🟡 | Skarp Nexus (3 runder, 11.–12/12): forside, chat, menu, Firma, tegning og plankort på telefon og iPad. Klassisk kan stadig vælges |
| 8 | Live agent-oversigt | ✅ / 🟡 | Siden Live: realtid, opgavegraf, Stop/Prøv igen. Forbrug pr. opgave og pr. model, Pause/Fortsæt. Resterende kvote vises på AI-modeller, når udbyderen selv melder den (Groq) |
| 8b | System-overblik | ✅ | Siden System: app, server, database, hjerteslag, agenter, computere, AI-udbydere og egen AI-server |
| 9 | Vedvarende opgaver | ✅ / 🔒 | Motoren findes. Lange opgaver kræver en altid-tændt arbejder (lejet server) – Vercel stopper efter ca. 5 min. |
| 10 | Hukommelse | ✅ | Type, sikkerhed (bekræftet/sagt/antagelse), kilde og udløb – i appen og i serverens hukommelse |
| 11 | Udvikling og computer | 🟡 / 🔒 | Kræver at GitHub forbindes én gang, og en E2B-nøgle til skycomputeren |
| 12 | Firma | ✅ | Tilbud, fakturakladder, kunder findes. Betalinger er bevidst udeladt |
| 13 | CAD | ✅ / 🟡 | DXF (2D og 3D), IFC4, glTF, OBJ, STL, STEP (AP214, plane flader), SVG og PDF-tegningssæt findes. Import (12/12): DXF fra andre programmer læses præcist; PDF og fotos via billed-AI. STEP med vægge, gulv og tag som massive legemer (12/12). Mangler: DWG (kræver licenseret konverter) |
| 14 | Selvforbedring | 🟡 / 🔒 | Gren → PR → preview → godkendelse findes; ikke prøvet mod rigtig GitHub. Oversigt over åbne forslag på siden Forbedringer |
| 15 | Phone Harness | 🟡 / 🔒 | Forbindelse via MCP er lagt ind; ikke bekræftet. Egen iPhone/Android via Mac/adb mangler |
| 16 | Enheder | ✅ / 🟡 | Parring, hjemmebase, godkendelser findes under `/api/devices`. Specifikationens `/api/network/*`-navne er ikke indført (ville være en dublet) |
| 17 | Automatik | ✅ | Tidsstyring, rutiner og webhooks udefra (Zapier, Make, n8n, Shopify …). Betingelser ("kør kun, hvis …") med editor (12/12) |
| 18 | Research | ✅ | Kilder, kildekontrol, vidensgraf |
| 19 | Dokumenter | ✅ | OCR sker via billed-AI (højst 4 sider pr. fil) |
| 20 | Stemme | ✅ | Vækkeord og afbrydelse findes; tale-til-tekst bruger Groq |
| 21 | Hjemmeside og SEO | 🟡 | SEO-tjek findes. Google er forbundet (12/12), men Googles personlige opsætning dækker Gmail, Kalender, Drive og Kontakter – Search Console/Analytics kræver at de API'er slås til |
| 22 | Sociale medier | ⬜ / 🔒 | Indholdsplaner findes; udgivelse kræver hver platforms godkendelse og Renés konti |
| 23 | Billeder og video | 🟡 | Billeder ja. Video kun via betalt forbindelse |

## Næste trin, i rækkefølge

1. ~~Udgiv gatewayen og læg en gratis Gemini-nøgle ind~~ – lavet (gateway udgivet 11/12, Gemini på serveren 12/12). Mistral er valgfri.
2. ~~Chat på serveren~~ – lavet 12/12 (`chat_turns`, `lite/chat-turns.js`). Næste skridt her: serveren skriver selv svaret færdigt.
3. ~~Agenterne med samme regler som chatten~~ – lavet (skift ved loft/fejl, Gemini og Mistral som gratis reserve). Nøglerne ligger stadig to steder.
4. ~~Live agent-overblik med opgavegraf~~ – lavet (siden Live; forespørgsler med version i stedet for SSE, fordi serveren kører på Vercel).
5. ~~Rollekort~~ – lavet: `JARVIS_AGENT_ARCHITECTURE.md`.
6. ~~Design~~ – Skarp Nexus på hovedskærmene (telefon og iPad).
7a. **Forbindelser** – lavet 12/12: Google med egen klient (personlig opsætning), mail via Google-forbindelsen (læs, svar som kladde), Composio fjernet.
7. Derefter modul for modul efter tabellen ovenfor.

## Dokumenter

Specifikationen beder om 17 dokumenter. Alle findes nu (12/12):

| Dokument | Indhold |
|---|---|
| `JARVIS_ARCHITECTURE_AUDIT.md`, `JARVIS_EXISTING_FEATURES.md` | Gennemgang af det eksisterende |
| `JARVIS_MASTER_IMPLEMENTATION_ROADMAP.md`, `JARVIS_IMPLEMENTATION_STATUS.md` | Køreplan og løbende status |
| `JARVIS_AI_ENGINE.md`, `JARVIS_MODEL_ROUTING.md` | AI-motor og modelvalg |
| `JARVIS_CHAT_RELIABILITY.md` | Chat-pålidelighed |
| `JARVIS_AGENT_ARCHITECTURE.md` | Agenter og rollekort |
| `JARVIS_TASK_ENGINE.md` | Opgaver, planer, rutiner og betingelser |
| `JARVIS_MEMORY.md` | Hukommelse |
| `JARVIS_SECURITY.md` (+ `SECURITY.md`) | Sikkerhed, flere brugere, nøgler |
| `JARVIS_UNIVERSAL_DEVICE_MANAGER.md` (+ `ENHEDER.md`) | Enheder |
| `JARVIS_PHONE_HARNESS.md` | Telefonstyring |
| `JARVIS_LOCAL_MIGRATION.md` | Lokal drift senere |
| `JARVIS_DEPLOYMENT.md` | Udgivelse og drift |
| `JARVIS_TESTING.md` | Test |
| `CHANGELOG.md` | Ændringslog (i roden) |
