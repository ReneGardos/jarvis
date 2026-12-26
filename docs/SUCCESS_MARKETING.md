# SUCCESS MARKETING – brug, arkitektur og status

Audit: `SUCCESS_MARKETING_AUDIT.md`. Beslutninger og faser: `SUCCESS_MARKETING_PLAN.md`.

## Kom i gang

1. Åbn **SUCCESS MARKETING** i menuen, eller sig "Tilføj denne virksomhed til SUCCESS MARKETING". Udfyld profilen (hjemmeside, ydelser, målgruppe, tone).
2. Vælg niveau og lofter under **Settings**. Nye virksomheder starter på niveau 1: alt, der går ud, godkendes. Annonceloftet er 0, til du sætter det.
3. Tryk **Forbind** ved Facebook, LinkedIn eller WordPress under **Settings**, og log ind. Du vælger side eller konto bagefter. Første gang hos Meta og LinkedIn skal ejeren registrere en app; guiden i appen viser trinene og adressen, der skal kopieres. Hver konto testes med et rigtigt kald, gemmes krypteret og vises aldrig igen.
4. Giv en opgave øverst på siden, i chatten eller med tale. Godkendelser ligger på **Overview** og i JARVIS' almindelige godkendelser.
5. I **Content Calendar** trækker du opslag til en ny dag og opretter nye ved at trykke på en dag. En flytning ændrer kun tidspunktet: teksten, kontrollen og godkendelsen følger med.
6. Slå dagsplanen til under **Automation Center**, når du er tryg ved indholdet.

## Arkitektur

| Del | Sted |
|---|---|
| Motorer (15 medarbejdere, kampagner, indhold, CRM, mail, annoncer, SEO, analyse, dagsplan) | `backend/app/marketing/` |
| API | `backend/app/api/routes/marketing.py` (`/api/marketing/…`) |
| Tabeller | `backend/migrations/versions/0020_success_marketing.py` og `0022_marketing_inbox.py` |
| Skærme | `lite/marketing.js` (rene funktioner), `marketing-views.js` (HTML), `marketing-calendar.js`, `marketing-connect.js`, `marketing-inbox.js` (HTML), `marketing-ui.js` (hentning og handlinger), `marketing-live.js` (opdaterer kun det ændrede, tæl-op og træk og slip), `marketing.css` |
| Login hos Facebook, LinkedIn og WordPress | `backend/app/marketing/login.py` |
| Logo | `lite/marketing-logo.js`. Efter en ændring: `node lite/success-marketing/build-logo.mjs` |
| Chat og tale | `isMarketing` og `askMarketing` i `lite/app.js`, brugt af `voice.js` |
| Hjemmeside | `lite/success-marketing/` |

Der er ingen ny AI-motor, kø eller planlægger. Medarbejderne kører som planer på JARVIS' eksisterende server, med samme modelvalg, godkendelser og tidsplan.

Adskillelsen mellem virksomheder ligger i datalaget (`scope.py`): en forespørgsel uden valgt virksomhed fejler, og rækker kan ikke skrives til eller pege på en anden virksomhed.

Al tekst fra modellen og nettet vises som tekst. Indhold, der bygger på materiale fra nettet, udgives ikke automatisk, medmindre du selv slår det til for virksomheden.

## Status

**Testet** betyder automatiske test med rigtig database og browser, hvor tjenesten udefra er efterlignet. Ingen integration er endnu prøvet mod en rigtig konto, fordi der ikke var nøgler til rådighed.

| Funktion | Status | Kræver af dig |
|---|---|---|
| Virksomheder, adskillelse, niveauer, lofter, nødstop, log | Testet | |
| Kampagner i ti faser, 15 medarbejdere, kvalitetskontrol | Testet med efterlignet model | |
| CRM og leads | Testet | |
| Facebook og Instagram, login og udgivelse | Testet med efterlignet Meta | En Meta-app (id og hemmelighed). Metas godkendelse, hvis andre end appens egne brugere skal logge ind |
| Kalender med træk og slip | Testet med mus og touch | |
| LinkedIn-side og egen profil: tekst, links og ét billede | Testet med efterlignet LinkedIn | LinkedIn-app med Share on LinkedIn og Sign In. Virksomhedssider og annoncer kræver også Advertising API, som LinkedIn godkender. Login skal fornyes hver 60. dag |
| Artikler på hjemmesiden | Bygget, ikke prøvet mod et rigtigt site | WordPress, hvor Application Passwords er slået til |
| Search Console og Analytics | Bruger JARVIS' eksisterende Google-forbindelse | Google-login |
| E-mail | Bruger JARVIS' eksisterende mailkonto | Mailkonto med ret til at sende og `PUBLIC_API_URL` på serveren til afmeldingslinket |
| Indbakke med kommentarer og svar | Testet med efterlignet Meta og LinkedIn. LinkedIn oplyser ikke navne og kan ikke skjule kommentarer | Meta: login fra v412 eller nyere. LinkedIn: en app for sig selv med kun Community Management API, som LinkedIn godkender for registrerede virksomheder |
| Titel og beskrivelse til Google i WordPress | Bygget, testet med efterlignet WordPress | Beskrivelsen kræver SEOPress eller Rank Math på siden. Yoast tillader det normalt ikke, og så siger JARVIS det |
| Meta Ads | Opretter kampagne, annoncesæt og én annonce pr. variant på pause. Testet med efterlignet Meta | Annoncekonto, Facebook-side, godkendt billede og landingsside. Leads og Salg kræver også jeres Meta-pixel. Målet Engagement færdiggøres i Ads Manager |
| Google Ads | Opretter en hel søgekampagne på pause. Opbygningen er testet, men intet er sendt til Google | Udviklertoken, søgeord, tre overskrifter og to tekster |
| LinkedIn Ads | Opretter kampagnegruppe, kampagne og én annonce pr. variant på pause. Testet med efterlignet LinkedIn | Annoncekonto i DKK, virksomhedsside, godkendt billede og landingsside. Kun Trafik og Kendskab. Jobtitler og brancher vælges i Campaign Manager |
| Billeder | JARVIS' eksisterende billedmotor | |
| Video | Manuskript på serveren, film på din egen Mac | Mac-programmet |

**Kan ikke lade sig gøre:** LinkedIn lader ikke andre programmer udgive LinkedIn-artikler. I stedet deles artiklen fra hjemmesiden som opslag med knappen "Del på LinkedIn".

## Eget domæne

`lite/success-marketing/` kan udgives som sin egen side, for eksempel et Vercel-projekt med den mappe som rod. `vercel.json` i mappen viser hele appen under `/app/`, så besøgende bliver på domænet. Når domænet kendes:

1. Opret projektet, og tilføj domænet. Sæt de DNS-poster, Vercel viser, hos den, der har domænet.
2. Tilføj `https://domænet` til `EXTRA_ORIGINS` på backenden (kommasepareret), og udgiv den igen. Ellers afviser serveren appen derfra.
3. Log ind én gang på det nye domæne. Login gemmes pr. domæne.

Ikke prøvet endnu, fordi domænet ikke er valgt.

## Udgifter

AI-infrastruktur: 0 kr. om måneden med JARVIS' nuværende gratis udbydere og deres kvoter. Annoncekroner, domæne, hosting og eventuelle betalte API'er betales direkte til leverandøren og indgår ikke i det tal.

## Test

```
cd backend && pytest tests/test_marketing.py tests/test_marketing_api.py tests/test_marketing_login.py tests/test_marketing_inbox.py
cd lite && node --test tests/marketing.test.js
python lite/tests/marketing_ui.py
```

## Design

- Farver, skrift og runding står som variabler øverst i `lite/marketing.css` (`--gold`, `--title`, `--text`, `--r`). Skrifterne Unbounded og Hanken Grotesk ligger i `lite/fonts/` (SIL Open Font License, se `OFL.txt`).
- Logoet, megafonen og vækstsøjlerne er tegnet i Blender med `docs/marketing-logo/scene.py`. Færdige billeder: `lite/marketing-img/` og `lite/success-marketing/`. Ikonet `logo.svg` laves med `node lite/success-marketing/build-logo.mjs`.
- Bureauet står altid forrest med navn og logo. Kunden vælges i feltet "Kunde". Tekst og knapper ligger aldrig oven på et billede; opslag vises, som de kommer til at se ud.
- Under 1040 px skjules JARVIS' topbar og menu, og bureauet viser sin egen (`tabs()` og `.mk-menu` i `marketing-views.js`).
