# Serverbrowseren (Obscura)

Jarvis læser nu sider, der kræver JavaScript, og tager skærmbilleder direkte på serveren, uden E2B og uden Chromium.
Motoren er [Obscura](https://github.com/h4ckf0r0day/obscura) (Rust + V8, Apache-2.0).

## Hvor den bruges
- **`fetch_url` (alle agenter):** sider med næsten ingen tekst, der beder om JavaScript, eller som afviser en almindelig hentning (403/429/503), vises automatisk i serverbrowseren. Med `vis: altid` bruges den hver gang. Det gælder også jobannoncer (`ansog`), overvågning (`watch`) og research.
- **`browser_read` / `browser_screenshot`:** bruger Obscura, når der ikke findes Chromium (på Vercel). `browser_act` (klik/udfyld) kører stadig kun på skycomputeren eller Mac'en og siger det ærligt.
- **Boliganalysen:** "find de bedste cases i 8800 Viborg" henter selv søgesiden (Boligsiden, så Boliga) via `GET /api/property/annoncer`. Appen læser boligerne med `parseListings` (AI som reserve). Det sker første gang pr. område. Opfølgninger genbruger listen. Fejler det, siger Jarvis hvorfor og beder om bogmærket.
- **System-siden:** rækken "Serverbrowser".

## Sådan kører den på Vercel
- Version 0.2.9 hentes fra GitHub første gang, den skal bruges (ca. 72 MB, 4–5 sek.). SHA-256 kontrolleres, før filen pakkes ud, og den genbruges fra `/tmp`, så længe serveren er varm (0,3 sek. pr. side lokalt).
- Obscura kræver glibc 2.35, og Vercel har 2.34. Kan den ikke starte direkte, startes den gennem `backend/vendor/glibc` (se NOTICE.md).
- `JARVIS_OBSCURA_PATH` peger på en færdig fil (lokalt/tests). `JARVIS_OBSCURA=0` slår den fra.

## Grænser (bevidste)
- Kun læsning: ingen klik, formularer, login eller konto-oprettelse.
- Ingen stealth og ingen omgåelse af bot-beskyttelse. robots.txt respekteres (`--obey-robots`), og Jarvis præsenterer sig ærligt (User-Agent).
- Interne adresser afvises (netsafe før start, og Obscura blokerer dem selv, også efter redirects).
- Det er en selvstændig motor, ikke Chromium, så nogle sider kan se anderledes ud eller mangle indhold. Boligsiden og Boliga kan stadig afvise automatisk adgang fra skyen. Er det tilfældet, siger Jarvis det.
- Ikke prøvet mod de rigtige sider fra Vercel ved udgivelsen. Kun lokalt mod JavaScript-testsider og i CI.
