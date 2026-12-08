# Open source-projekter: hvad Jarvis kan bruge (december 2026)

Rækkefølgen af valg i alle tilfælde:
1. Kan vi tale med projektet over dets API uden at kopiere kode ind? Så kan licensen være næsten hvad som helst.
2. Kopierer vi kode ind, skal licensen være MIT eller Apache-2.0.
3. GPL/AGPL bruges kun som et separat program, man selv installerer ved siden af. Jarvis taler med det over HTTP.

## De funktioner du nævnte

| Funktion | Inspiration | Status i Jarvis | Hvordan |
|---|---|---|---|
| Stemmestyring og wake word | Atticus (MIT, Mac) | ✅ | Telefon: tale på enheden, lynkommandoer, bekræftelse. Mac: "Hey Jarvis" via openWakeWord + faster-whisper, offline. |
| Computerstyring | OpenDex/OpenClaw-mønstret (parret enhed + godkendelse) | ✅ | Jarvis til Mac (`mac/`): egen nøgle, handlingskø, risikoniveauer, log. |
| Baggrundsagenter | Atticus | ✅ | Server-agenter med tidsgrænse, retry, QA, styring undervejs, rutiner efter tidsplan. |
| Lokal hukommelse | Jarvis Local (fx isair/jarvis, Szesnasty/Jarvis) | ✅ | Hukommelse på enheden + i din database. Ingen data hos tredjepart. |
| Billedgenerering | Slopus / Open Generative AI | ✅ lokalt | ComfyUI på Mac'en via Jarvis til Mac. Open Generative AI er ikke offline: det kører via Muapi og betales pr. billede. |
| Videogenerering | Slopus / Wan2GP | ❌ | For tungt til en M1 i praksis. Kræver en betalt tjeneste eller en stor GPU. |
| Kreative workflows | Open Generative AI / ComfyUI | ✅ | ComfyUI: tekst→billede, redigér seneste billede (img2img), opskalering, presets pr. modelfamilie. |
| Billedredigering | Open Generative AI (idé: én "studio"-side) | ✅ offline | Siden Billeder i appen (`lite/imgedit.js`): egen motor, ingen kode kopieret. |
| Offline-styring | Utter Assistant | ✅ på Mac | Utter er kun til Linux (Wayland). Jarvis til Mac gør det samme på macOS: vækkeord, tale og kommandoer uden internet. |
| Skærmforståelse | Atticus / OpenDex | ✅ | Aktiv app, vinduer, skærmbillede og skærmens tekst via Apples Vision (OCR) på Mac'en. |
| Godkendelse af handlinger | OpenDex/OpenClaw | ✅ | To lag: godkendelse i appen + Mac'ens egen liste. Terminal kræver også "Tillad" på Mac'en. |

"OpenDex" og "Slopus" kunne jeg ikke finde som projekter med de navne. Jeg har brugt mønstrene fra de nærmeste: OpenClaw (computer use på parret Mac), OpenDesk (MIT, computer use) og Open Generative AI.

## Projekterne i din liste

| Projekt | Licens | Hvad det er | Brug i Jarvis |
|---|---|---|---|
| openclaw/openclaw | se repo | Personlig agent-gateway med Mac-app, vækkeord, computer use bag parring og godkendelse | **Mønster brugt**: parret enhed, nøgle pr. enhed, godkendelse. Ingen kode kopieret. |
| agent0ai/agent-zero | MIT | Generel agent, der skriver og kører egen kode i Docker | ✅ **Mønster brugt (3.10)**: agenterne husker hvordan de løste en opgave ("løsningshukommelse") og får de bedste tidligere løsninger med næste gang. Kodekørsel i Docker er bevidst fravalgt. |
| paperclipai/paperclip | MIT | "Firma" af agenter: org-diagram, budgetter, godkendelser | ✅ **Mønster brugt (3.10)**: Agenter → Team: roller, mål, leder (træk og slip), månedsbudget der stopper agenten, fast tjek-ind og uddelegering (`team_delegate`). |
| aflowai/aflow | se repo | Automatisk optimering af agent-workflows (forskning) | ✅ **Mønster brugt (3.10)**: plan → udfør → kvalitetskontrol → reparationsrunde. Planen vises som missionsliste. Selve den automatiske workflow-søgning er stadig forskning. |
| khoj-ai/khoj | AGPL-3.0 | "Second brain": søgning i dokumenter, agenter, automatiseringer | Kun som separat program. AGPL må ikke blandes ind i Jarvis' kode. Jarvis har selv det vigtigste. |
| browser-use/browser-use | MIT | AI styrer en browser | ✅ **Bygget ind (3.10)** i Jarvis til Mac som `browser_task` (version 1.0.8, lokal model via Ollama). Slået fra som standard, spørger altid på Mac'en, afviser køb og adgangskoder. `mac/install.sh --browser`. Ikke testet på en rigtig Mac endnu. |
| OpenHands/OpenHands | MIT | Kode-agent i sandkasse | Ikke nu. Kræver Docker og er til udvikling, ikke hverdag. |
| home-assistant/core | Apache-2.0 | Smart home | ✅ Bygget ind (3.4): `ha_states`/`ha_service` via Jarvis til Mac. |
| rhasspy/wyoming-satellite | MIT | Stemme-satellit (Raspberry Pi) til Home Assistant | Kun hvis du vil have Jarvis i flere rum. |
| Comfy-Org/ComfyUI | GPL-3.0 | Billed- og video-workflows | ✅ **Brugt som separat program** via dets lokale API (`mac/jarvis_mac/comfy.py`). |
| n8n-io/n8n | Sustainable Use (fair-code) | Visuelle automatiseringer | ✅ **Bygget ind (3.10)**: Rutiner → n8n-workflows. Jarvis starter dine workflows via deres webhook (gemt krypteret), fra chatten eller agenterne (kræver godkendelse). |
| leon-ai/leon | MIT | Open source personlig assistent | Inspiration til moduler. Intet at hente direkte. |
| runmira/mira | se repo | Assistent | Ingen fordel frem for det Jarvis har. |
| open-octo/octo-agent | se repo | Agent | Ingen fordel frem for det Jarvis har. |
| AFK-surf/Comma | se repo | Agent | Ingen fordel frem for det Jarvis har. |

## Lignende projekter fundet
| Projekt | Licens | Hvorfor interessant |
|---|---|---|
| SaarthurR/atticus-mac | MIT | Mac-stemmeassistent: hold-to-talk, baggrundsagenter, mødenoter, rutiner. Jarvis' Mac-del er bygget i samme ånd. |
| dscripka/openWakeWord | Apache-2.0 (kode) | Vækkeord inkl. "hey jarvis". Den færdige model er CC BY-NC-SA 4.0 (kun privat brug). |
| vitalops/opendesk | MIT | Computer use som MCP-server (macOS/Windows/Linux). Alternativ motor til klik og tastatur. |
| iFurySt/open-codex-computer-use | se repo | Computer use via tilgængeligheds-API'er i Swift. Mere præcis klik-styring end tastaturgenveje. |
| isair/jarvis | se repo | Lokal stemmeassistent med MCP. God reference for offline-stemme. |

## Dashboard-design
- **Brugt:** idéen om en "levende kerne" (orb/neural network) og statusringe fra HUD- og voice-orb-projekterne. Den er bygget selv på canvas (`lite/hud.js`) uden tunge biblioteker, så forsiden stadig åbner hurtigt på mobil og offline.
- **Ikke brugt:** react-three-fiber/drei (kræver React og en byggeproces, som appen ikke har), Iron Man-grafik (beskyttet), LiveKit/OpenAI realtime-konsoller (kræver betalte realtime-API'er), vercel/ai-chatbot og assistant-ui (React-komponenter; chatten findes allerede).
