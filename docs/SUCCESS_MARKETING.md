# SUCCESS MARKETING – brug, arkitektur og status

Audit: `SUCCESS_MARKETING_AUDIT.md`. Beslutninger og faser: `SUCCESS_MARKETING_PLAN.md`.

## Kom i gang

1. Åbn **SUCCESS MARKETING** i menuen, eller sig "Tilføj denne virksomhed til SUCCESS MARKETING". Udfyld profilen (hjemmeside, ydelser, målgruppe, tone).
2. Vælg niveau og lofter under **Settings**. Nye virksomheder starter på niveau 1: alt, der går ud, godkendes. Annonceloftet er 0, til du sætter det.
3. Forbind virksomhedens egne konti samme sted. Hver nøgle testes med et rigtigt kald, gemmes krypteret og vises aldrig igen.
4. Giv en opgave øverst på siden, i chatten eller med tale. Godkendelser ligger på **Overview** og i JARVIS' almindelige godkendelser.
5. Slå dagsplanen til under **Automation Center**, når du er tryg ved indholdet.

## Arkitektur

| Del | Sted |
|---|---|
| Motorer (15 medarbejdere, kampagner, indhold, CRM, mail, annoncer, SEO, analyse, dagsplan) | `backend/app/marketing/` |
| API | `backend/app/api/routes/marketing.py` (`/api/marketing/…`) |
| Tabeller | `backend/migrations/versions/0020_success_marketing.py` |
| Skærme | `lite/marketing.js` (rene funktioner), `marketing-views.js` (HTML), `marketing-ui.js` (hentning og handlinger), `marketing.css` |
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
| Facebook og Instagram | Testet med efterlignet Meta | Sidens token og Metas godkendelse af appen |
| LinkedIn-side | Bygget, ikke prøvet mod LinkedIn | LinkedIn-app med ret til at skrive for siden |
| Artikler på hjemmesiden | Bygget, ikke prøvet mod et rigtigt site | WordPress med Application Password |
| Search Console og Analytics | Bruger JARVIS' eksisterende Google-forbindelse | Google-login |
| E-mail | Bruger JARVIS' eksisterende mailkonto | Mailkonto med ret til at sende og `PUBLIC_API_URL` på serveren til afmeldingslinket |
| Meta Ads | Opretter kampagnen på pause | Annoncekonto. Annoncesæt og annonce færdiggøres i Ads Manager |
| Google Ads og LinkedIn Ads | Henter tal og starter eller pauser en kampagne, der allerede findes | Udviklertoken eller API-adgang og kampagnens id |
| Billeder | JARVIS' eksisterende billedmotor | |
| Video | Manuskript på serveren, film på din egen Mac | Mac-programmet |

**Ikke bygget:** svar på kommentarer, LinkedIn-artikler via API (teksten kopieres selv ind), oprettelse af kampagner hos Google og LinkedIn, annoncesæt hos Meta, metabeskrivelser i WordPress (rettelsen skrives, men sættes ind i dit SEO-plugin).

## Udgifter

AI-infrastruktur: 0 kr. om måneden med JARVIS' nuværende gratis udbydere og deres kvoter. Annoncekroner, domæne, hosting og eventuelle betalte API'er betales direkte til leverandøren og indgår ikke i det tal.

## Test

```
cd backend && pytest tests/test_marketing.py tests/test_marketing_api.py
cd lite && node --test tests/marketing.test.js
python lite/tests/marketing_ui.py
```
