# JARVIS 4.0: status

*Sidst opdateret 27. december 2026. Gren `feature/jarvis-4-ultimate-personal-assistant`, backup `backup/pre-jarvis-4`.*

Grundlag: "JARVIS 4.0 – Ultimate Personal Assistant" (25 afsnit). Koden er gennemgået før bygningen. Det meste af specifikationen fandtes. Første del bygger laget, der manglede: at samle det hele, finde det vigtige og begrunde det.

## Arkitektur (audit)

| Lag | Hvor | Vurdering |
|---|---|---|
| App (PWA, iOS-skal) | `lite/`, `ios/` | Moden: chat, "Din dag", tale, 86 browsertests |
| Chat-gateway | `api/` | Gratis udbydere med automatisk skift og pris-firewall |
| Server | `backend/` (FastAPI, Postgres) | Agenter, risikoniveauer, godkendelser, holdbar opgavemotor, planer |
| Baggrund | `services/automation.py: tick()` | Virker, men er afhængig af, hvor tit hjerteslaget kommer |
| Computer, telefon, enheder | `mac/`, `selfhost/`, `services/devices.py` | Findes |

## Huller, og hvad der er sket med dem

| Afsnit | Før | Nu |
|---|---|---|
| 4 Kontekst og graf | Minder, men intet, der forbandt mail, kunde, tilbud og opgave | `personal/context.py`: beregnes ved opslag, kilde og sikkerhed på hver forbindelse, brugeren kan skille ad |
| 5 Stabschef | "Jarvis-agent" uden overblik | Agenten `assistant` er stabschefen med fire nye læseværktøjer |
| 6.1 Sekretær | Indbakke, kladder | Ubesvarede mails. **Sortering af mails ligger i PR #513** |
| 6.2 Kalender | Samlet kalender, ledige tider | Konflikter, kort tid mellem to steder, mødeforberedelse |
| 6.3 Økonomi | Regninger, bankforbindelse (Enable Banking) | Faste betalinger, dubletter, prisstigninger, forventede regninger, prognose, saldo efter regninger, usædvanlige udgifter |
| 6.4 Karriere | Findes: `ansog-run.js`, siden Jobsøgning | Ansøgninger, der venter, bliver til anbefalinger |
| 6.5 Forretning | Findes: Firma, SUCCESS MARKETING, forretningsmotoren | Rykkere, opfølgning på tilbud, kunder, der er blevet stille |
| 6.7 Dokumenter | Findes | Uændret |
| 6.8 Research | Findes: Intelligence Engine | Uændret |
| 7 Proaktiv | Faste påmindelser, agent-signaler | Anbefalinger, der gemmes, begrundes, kan afvises og ikke gentages |
| 8 Udførelse | Findes: `orchestration/` | Bruges uændret. Nye grænser pr. opgave: `tools` i loggen |
| 9 Færdigheder | Kun hukommelse om tidligere løsninger | `personal/skills.py`: versioner, prøve, kontrol, hændelser, statistik |
| 11 Dashboard | "Din dag" på forsiden | Egen side **Stabschef** og kort i chatten. Forsiden er ikke rørt, fordi #513 ændrer den lige nu |
| 12 Beskeder | Web Push | Stilletid, prioritering, højst fire nye om dagen |
| 16 Autonomi | Foreslår, assisteret, autonom pr. agent | Tre niveauer for hele Jarvis. Niveau 3 og 4 er faste |

## Ikke lavet

- **6.6 Hjem og hverdag:** ingen indkøbsliste, rejseplan eller familiekalender som egne funktioner. Opgaver, Teknik (vedligehold) og Home Assistant via Mac'en dækker en del.
- **6.7:** sammenligning af dokumentversioner og frister i dokumenter bliver ikke til anbefalinger endnu.
- **13 Flere enheder og 14 Tale:** ingen ændringer. Anbefalinger, svar og færdigheder ligger på serveren og er derfor ens på alle enheder. Vækkeord findes ikke.
- **11 Forsiden:** anbefalingerne vises ikke på forsiden endnu. Det bør ske, når #513 er flettet.
- **Løbende hændelser:** nye mails findes ved gennemgangen (højst en gang i timen i baggrunden), ikke i det øjeblik de kommer.
- **Økonomi:** kategorier for forbrug og et egentligt budget.

## Prøvet, og ikke prøvet

| Hvad | Hvordan |
|---|---|
| Regler, graf, økonomi, stilletid, rapporter, færdigheder | `tests/test_personal.py`, uden database |
| HTTP, isolation mellem brugere, opgaver, godkendelser, færdigheder, hjerteslag | `tests/test_personal_api.py` mod Postgres i GitHub Actions. **Mail, kalender, bank og AI er falske i testene** |
| Migration 0028 | `tests/test_migrations.py` i GitHub Actions |
| App og kort | `lite/tests/stab.test.js`, `lite/tests/stab_ui.py` (telefon og computer, falsk server) |
| Rigtig Gmail, kalender, bank, AI-model, iPhone | **Ikke prøvet** |

## Næste skridt

1. Flet #513, og vis de vigtigste anbefalinger på forsiden ved siden af mail-assistenten.
2. Hyppigere hjerteslag. Se `JARVIS_4_PROACTIVE_ENGINE.md`.
3. Prøv en uge med rigtige data, og ret de regler, der rammer ved siden af.
4. Frister fra dokumenter og kontrakter. Derefter hjem og hverdag.
