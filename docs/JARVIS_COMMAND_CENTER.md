# Kontrolcenter (◈) – "Master Prompt Jarvis 3.0: Holographic Command Center"

Grundlag: René sendte master-prompten (22 afsnit) og seks referencebilleder (12/12-2026).
Gennemgangen af det eksisterende (fase 1) findes allerede i `JARVIS_ARCHITECTURE_AUDIT.md`,
`JARVIS_EXISTING_FEATURES.md` og `JARVIS_MASTER_IMPLEMENTATION_ROADMAP.md`. Langt de fleste af promptens
centre findes som egne sider. Det, der manglede, var **ét samlet kontrolcenter** som på referencebillede 1,
hvor alt kan ses på én skærm, og hvor hvert felt fører videre til siden, der styrer det.
Der er ikke bygget et nyt system ved siden af det gamle.

## Hvad der er lavet

- Siden **Kontrolcenter** (`#command`). Den åbnes fra ◈ på forsiden, fra menuen (Agenter og Jarvis),
  fra kommandopaletten og ved at skrive "kontrolcenter".
- Filer: `lite/command.js` (rene funktioner) og `lite/command-ui.js` (siden). CSS-blokken "Kontrolcenter (◈)" i `lite/style.css`.
- Ingen nye afhængigheder, ingen ændringer i databasen og ingen nye API'er. Siden bruger de endepunkter, der findes i forvejen.

| Felt | Kilde (rigtige data) | Fører til |
|---|---|---|
| AI-kerne (6 linjer) | pulsen (`pulse.js`), `/api/memory/stats`, AI-motoren (`/api/models` på gatewayen), `/api/jobs/live`, System-tjekket | Live, Viden, Tale, Agenter, AI-modeller, System |
| Kernen i midten | 3D-orben (`orb.js`) styret af pulsen: Klar, Tænker, Svarer, Lytter, Taler, Udfører, Venter på dig, **Fejl** (når serveren eller AI-motoren er nede) | – |
| Opgavefelt | sender opgaven gennem `jarvis-ask` → fordeler → agenter/plan | Chat |
| Live-strøm | systemadvarsler, opgaver der venter på dit ja, fejlede opgaver, `/api/notifications` | System, Live, notifikationens link |
| Agenter | `/api/agents` + `/api/jobs/live` → Arbejder, Venter på dig, I kø, Klar, Slået fra; aktuel opgave | Live, Agenter |
| Dagens tidslinje | Google Kalender (`/api/hub/agenda`) + appens opgaver med frist i dag eller forsinkede | Opgaver |
| Hurtige kommandoer | 6 knapper, der alle gør noget: ny opgave, stemmechat, analysér projekt (sendes til Jarvis), System, rutiner, opret agent | – |
| Systemmonitor | målt svartid til serveren, lager på enheden (`storage.estimate`), appens hukommelse (hvor browseren oplyser den), netværk, CPU-kerner | System |
| Hukommelse | `/api/memory/stats` (i alt, pr. type, venter på godkendelse); ellers minderne på enheden | Viden |
| AI-modeller | gatewayens udbydere: Klar, loft nået, slået fra, ikke sat op + egen AI-server | AI-modeller |

Opdatering: uret hvert sekund, agenter og opgaver hvert 10. sekund, resten hvert minut. Siden opdateres kun, mens den er synlig.

**Ingen opdigtede tal:** en måling, der ikke kan foretages, vises som "—" og "ikke tilgængelig". Det gælder fx CPU-belastning,
GPU og temperatur, som en browser ikke kan læse. Tests i `lite/tests/command.test.js` sikrer, at det forbliver sådan.

## Promptens centre – hvor de findes

| § | Center | Status | Hvor |
|---|---|---|---|
| 2 | Holografisk design | ✅ | Holo-tema, Skarp Nexus, kontrolcentret |
| 3 | Command Center | ✅ | Kontrolcenter (denne side), forsiden |
| 4 | Agent Control Center | ✅ / 🟡 | Agenter, Live (graf, Stop/Pause/Prøv igen), egne agenter. Se `JARVIS_AGENT_ARCHITECTURE.md` |
| 5 | AI Model Manager | ✅ | AI-modeller: gratis udbydere, automatisk skift, pris-firewall (0 kr.), egen AI-server |
| 6 | System Monitoring | 🟡 | System-siden og kontrolcentret. Hardware (CPU/GPU/temperatur) kræver Jarvis til Mac eller egen server; serveren kører på Vercel (serverless – ingen maskine at måle) |
| 7 | Task Management | ✅ | Opgaver, planer og afhængigheder i Live |
| 8 | Memory Center | ✅ / 🟡 | Viden/Hukommelse. Semantisk søgning i produktion mangler (se `jarvis-multiagent-audit`) |
| 9 | Knowledge Center | ✅ | Dokumenter, Viden, research |
| 10 | Automation Center | ✅ | Rutiner med betingelser, webhooks |
| 11 | Security Center | ✅ | Roller, godkendelser, audit-log, krypterede nøgler |
| 12 | Activity Center | ✅ / 🟡 | Audit-log og Live; filtrering pr. agent og type findes på serveren |
| 13 | Integration Center | ✅ | Forbindelser (Google, GitHub, Mac, MCP) |
| 14 | Self-Improvement | 🟡 / 🔒 | Forbedringer (gren → PR); ingen automatiske ændringer i produktion |
| 15 | Notifications | ✅ | Notifikationer + live-strømmen i kontrolcentret |
| 16 | Tilpasning | ✅ | Forsiden: hold og træk, størrelser, skjul/vis, én forside pr. bruger |

🔒 = kræver noget fra René eller udefra (se `JARVIS_IMPLEMENTATION_STATUS.md`). Betalte tjenester bruges ikke (budget 0 kr.).

## Test

- `lite/tests/command.test.js`: kernens tilstande (også Fejl), systemmonitoren uden opdigtede tal, agentstatus ud fra kørende opgaver,
  dagens tidslinje, live-strømmen, hukommelsestal, og at alle hurtige kommandoer gør noget.
- Browsertest (Playwright, falske servere): computer (1500 px), iPad (834 px) og iPhone (390 px). Der var ingen JS-fejl,
  og "Analysér mit projekt" lander som opgave i chatten.
