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
| 6.2 Kalender | Samlet kalender, ledige tider | Konflikter, mødeforberedelse og en planlægger, der lægger opgaver i hullerne og advarer, når to uger ikke går op (`planner.py`) |
| 6.3 Økonomi | Regninger, bankforbindelse (Enable Banking) | Faste betalinger, dubletter, prisstigninger, forventede regninger, prognose, saldo efter regninger, usædvanlige udgifter, kategorier og budget (`budget.py`), saldo 60 dage frem og "har jeg råd" (`finance.cashflow`, `afford`) |
| 6.4 Karriere | Findes: `ansog-run.js`, siden Jobsøgning | Ansøgninger, der venter, bliver til anbefalinger |
| 6.5 Forretning | Findes: Firma, SUCCESS MARKETING, forretningsmotoren | Rykkere, opfølgning på tilbud, kunder, der er blevet stille |
| 6.6 Hjem | Opgaver, Home Assistant via Mac'en | Indkøbsliste, faste pligter, rejser med pakkeliste og familiens faste uge (`lite/hjem.js`, `stab-fam.js`, `family.py`) |
| 6.7 Dokumenter | Findes | Frister fra dokumenter, også beregnet ud fra opsigelsesvarsel (`deadlines.py`), og forskellen på to udgaver (`versions.py`) |
| 6.8 Research | Findes: Intelligence Engine | Uændret |
| 7 Proaktiv | Faste påmindelser, agent-signaler | Anbefalinger, der gemmes, begrundes, kan afvises, ikke gentages og lærer af svarene (`learning.py`), samles til sager (`cases.py`) og giver ét næste skridt (`focus.py`) |
| 8 Udførelse | Findes: `orchestration/` | Bruges uændret. Nye grænser pr. opgave: `tools` i loggen. Et større mål startes fra siden, og flere forberedelser med ét ja |
| 9 Færdigheder | Kun hukommelse om tidligere løsninger | `personal/skills.py`: versioner, prøve, kontrol, hændelser, statistik |
| 11 Dashboard | "Din dag" på forsiden | Siden **Stabschef**, kort i chatten, tidslinje, og de vigtigste anbefalinger i Din dag |
| 12 Beskeder | Web Push | Stilletid, prioritering, højst fire nye om dagen |
| 16 Autonomi | Foreslår, assisteret, autonom pr. agent | Tre niveauer for hele Jarvis. Niveau 3 og 4 er faste |

## Ikke lavet

- **6.6:** egentlig rejseplanlægning (fly, hotel). Familiens uge deles ikke med andre brugere endnu.
- **6.7:** frister og ændringer læses kun i dokumenter, der ligger på serveren, og kun fra tekst (ikke scannede billeder).
- **13 Flere enheder og 14 Tale:** ingen ændringer. Anbefalinger, svar og færdigheder ligger på serveren og er derfor ens på alle enheder. Vækkeord findes ikke.
- **Løbende hændelser:** nye mails findes ved gennemgangen (højst en gang i timen i baggrunden), ikke i det øjeblik de kommer.
- **Køretid** er et skøn fra luftlinjen og kræver, at brugeren skriver sin adresse. Trafik er ikke med. Uden adresse regnes med en halv time.
- **Økonomi:** brugeren kan ikke selv flytte en butik til en anden kategori i appen endnu.

## Prøvet, og ikke prøvet

| Hvad | Hvordan |
|---|---|
| Regler, graf, økonomi, stilletid, rapporter, færdigheder | `tests/test_personal.py`, uden database |
| HTTP, isolation mellem brugere, opgaver, godkendelser, færdigheder, hjerteslag | `tests/test_personal_api.py` mod Postgres i GitHub Actions. **Mail, kalender, bank og AI er falske i testene** |
| Migration 0028 | `tests/test_migrations.py` i GitHub Actions |
| App og kort | `lite/tests/stab.test.js`, `lite/tests/stab_ui.py` (telefon og computer, falsk server) |
| Rigtig Gmail, kalender, bank, AI-model, iPhone | **Ikke prøvet** |

## Næste skridt

1. Flet #513. Mailene kommer så fra mail-assistenten, og "venter på svar" bør bygge på samme sortering.
2. Hyppigere hjerteslag. Se `JARVIS_4_PROACTIVE_ENGINE.md`.
3. Prøv en uge med rigtige data, og ret de regler, der rammer ved siden af.
4. Del familiens uge med en anden bruger, og flere enheder i samme samtale.
