# JARVIS – eksisterende funktioner (opgørelse 11. december 2026)

Opgjort fra koden på `main` (`f7c11fc`). "Bekræftet" betyder, at der findes automatiske tests, som består. "Ikke prøvet mod rigtig
tjeneste" betyder, at koden er testet mod en efterligning, men ikke mod den rigtige udbyder eller enhed.

| Modul i specifikationen | Findes som | Stand |
|---|---|---|
| Chat | `lite/app.js`, `lite/core.js`, `api/chat.js` | Bekræftet (enheds- og browsertests). Samtaler gemmes på enheden og synkroniseres |
| AI-motor / modelvalg | `api/_providers.js` (ny), `backend/app/llm/` | Bekræftet. Se `JARVIS_AI_ENGINE.md` |
| Agenter | 23 definitioner i `backend/app/agents/definitions.py`; manager med 8 specialister i appen | Bekræftet med falsk model |
| Live agent-oversigt | Appens side Agenter (seks faner) | Bekræftet i browsertest; opdateres ved forespørgsel, ikke i realtid |
| Opgave-motor | `backend/app/orchestration/` (10 tilstande, genforsøg, QA, godkendelse, genoptagelse) | Bekræftet. Kører i ryk på højst ca. 3½ min. |
| Flere brugere og isolation | `backend/app/db/tenant.py`, `routes/auth.py`, `services/accounts.py` | Bekræftet (Postgres i CI) |
| Assistent-identiteter | Tabellen `Assistant` (navn, model-præferencer) + `CustomAgent` | Delvist: findes i data; personlighed/stemme pr. assistent er ikke samlet i ét skærmbillede |
| Hukommelse | `backend/app/memory/`, appens vidensbank | Bekræftet. Tekstsøgning; vektorsøgning kun ved lokal drift (Qdrant) |
| Research | `backend/app/intel/` (33 kilder), `lite/intel.js`, `/api/search` | Bekræftet med efterlignede kilder; ikke prøvet mod alle rigtige kilder |
| Dokumenter | `lite/docread.js`, `docwrite.js`, `docs*.js`, `backend/app/documents/` | Bekræftet (PDF, Word, Excel, PowerPoint, CSV, tekst, billeder via billed-AI) |
| CAD og beregnere | `lite/cad*.js` (DXF R12, IFC4, glTF, plan-editor, BR18-beregnere) | Bekræftet med validatorer i testsuiten |
| Udvikling | `lite/dev-*.js`, `routes/github.py`, `selfdev.py`, skycomputer (E2B) | Bekræftet med efterligninger; **ikke prøvet mod rigtig GitHub/E2B** |
| Selvforbedring | `backend/app/services/selfdev.py` (gren → PR → preview → godkendelse) | Samme: kræver at René forbinder GitHub én gang |
| Forretningsmotor | `lite/biz-*.js` (idéer, startup, budget, krigsrum, portefølje) i chatten | Testet med falsk AI. Se `FORRETNINGSMOTOR.md` |
| Firma | `routes/company.py`, `business.py`, appens Firma og Studio | Bekræftet |
| Sociale medier / SEO | SEO-tjek (`services/seo.py`), indholdsplaner | SEO bekræftet. Udgivelse til sociale medier findes ikke (kræver kontiernes OAuth) |
| Billeder / video | `api/image.js`, `lite/media.js` | Billeder: ja. Video-generering: nej (kun via OpenArt-forbindelsen, som koster credits) |
| Stemme | `lite/voice.js`, `api/stt.js`, `api/tts.js` | Bekræftet af René (Tale 7.0). Tale-til-tekst bruger Groq Whisper |
| Browser/computer | `backend/app/tools/browser.py`, `computer.py`, skycomputer | Bekræftet i rigtig Chromium i CI; i skyen kun via E2B-nøgle |
| Telefon | `/api/phone` + Bland (opkald), iOS-app | Bevaret uændret. Phone Harness tilføjet som forbindelse – se `JARVIS_PHONE_HARNESS.md` |
| Enheder | `routes/devices.py`, `services/devices.py`, `mac/` | Bekræftet (parring, heartbeat, handlinger, godkendelse). Se `ENHEDER.md` |
| Automatik | Tabellerne `Automation`/`AutomationRun`, cron-tick, rutiner | Bekræftet. Tikker 1×/døgn eller hvert 15. min. med `CRON_SECRET` |
| Kalender | CalDAV (én fælles konto), Google Kalender via MCP | Delvist – se audit pkt. 10 |
| Notifikationer | Web Push, i appen, ntfy/e-mail | Bekræftet |
| Sikkerhed | Politik-motor, godkendelser, audit-log, krypteret nøgleboks | Bekræftet. Se `SECURITY.md` |
| System-overvågning | `/api/system/*`, appens statusside | Delvist: helbred for AI-gatewayen er nyt; samlet systemcenter mangler |

Ud over specifikationen findes der allerede: bolig og ejendomme, byggesag, jura, jobsøgning, markeder, forretningsplaner, mødenoter,
hjemmet (Home Assistant) og egen AI-server. Alle er bevaret uændret.
