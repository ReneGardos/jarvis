# Styring – dine computere fra alle dine enheder

Én side i appen (**Styring**) bruger samme konto, opgaver, hukommelse og agenter overalt. Start på telefonen, følg med på tabletten, og tag over på computeren.

## Forbind en computer
1. Åbn **Styring → Forbind en computer**, vælg system, og tryk **Lav kode**. Koden gælder i 10 minutter og kun én gang.
2. Kør linjen, appen viser, på computeren:
   - **Mac** (Terminal): `curl -fsSL …/mac/get.sh | bash -s -- KODE`. Slå *python* til under Skærmoptagelse og Tilgængelighed. Glemmer du det, siger appen præcis hvad der mangler, og den rigtige side åbner på Mac'en.
   - **Windows** (PowerShell, ikke administrator): `& ([scriptblock]::Create((irm …/mac/get.ps1))) KODE`
   - **Linux** (X11): samme linje som Mac. Wayland tillader ikke skærmstyring – vælg "… på Xorg" ved login.
   - **Server i skyen** (Ubuntu/Debian): samme linje med `--virtuel-skaerm`. Serveren får en virtuel skærm med en browser.
3. Computeren dukker op af sig selv. Tryk **Vis skærmen**.

Telefon og tablet kræver ingen installation: åbn appen, log ind, og føj den til hjemmeskærmen. De styrer; de bliver ikke selv styret.

Fjern igen: **Fjern adgang** i appen (nøglen dør straks) og kør linjen med `--fjern` (Windows: `-Fjern`).

## Hvad er afprøvet
Testene kører i GitHub Actions (`mac.yml`, `enheder.yml`, `tests.yml`, jobbet *styring*). Det er rigtige systemer og browsere, men i simulator, emulator eller på GitHubs maskiner – ikke Renés egne enheder.

| Enhed | Afprøvet hvordan | Ikke afprøvet |
|---|---|---|
| iPhone og iPad (styrer) | Rigtig Safari 18.6 i Apples simulator med rigtige tryk: live skærm, præcise tryk, tastatur, rul, fuld skærm, nødstop | Fysisk enhed, stemme, knib-zoom |
| Android-telefon og -tablet (styrer) | Rigtig Chrome på Android 14 i emulator, samme forløb | Fysisk enhed, Samsung Internet, stemme |
| Mac (bliver styret) | macOS 15: skærm, mus, dobbeltklik, tastatur med æøå, installation, forklaring når tilladelser mangler, live session | Flere skærme, at tilladelserne slås til undervejs |
| Windows (bliver styret) | Windows 11 og Windows Server: skærm, mus, tastatur, installation, live session | UAC-vinduer (kan ikke styres), Tesseract via winget |
| Linux og server med virtuel skærm | Ubuntu: hele kæden mod rigtig server, installation | Andre distributioner, Wayland (understøttes ikke) |
| Den rigtige server | WebSocket åbner, falsk nøgle afvises | En hel session med Renés egen konto |
| Hele opgaver ("find … og gem det") | Autopilotens logik, pause og stop | Den rigtige AI på Windows og Linux |

## Sådan hænger det sammen
Computeren ringer altid selv **ud** til Jarvis-serveren; ingen porte åbnes. App og computer bruger WebSocket og falder tilbage på HTTPS, hvis netværket ikke tillader det. Havner de på hver sin server-instans, går billede og input gennem databasen (kun det seneste billede, i en UNLOGGED-tabel).

- Server: `backend/app/services/remote.py`, `backend/app/api/routes/remote.py`, migration `0021`.
- Hjælper: `mac/jarvis_mac/` – `desk.py` (skærm, mus, tastatur), `live.py` (session), `ws.py`, `pc.py` (Windows/Linux-handlinger).
- App: `lite/styring-ui.js`, `styring-live.js`, `styring-core.js`, `styring.css`. Telefon = faner, tablet = to spalter, computer = tre.

Appen er stadig den eksisterende vanilla-JS-app og ikke React/Next.js. En ny frontend ville være en ombygning, og kravet var at bevare alt.

## Sikkerhed
- Hver computer har sin egen nøgle, der gemmes hashet på serveren og kan trækkes tilbage.
- Én enhed styrer ad gangen; andre ser med. Personen ved computeren får en besked, når skærmen vises.
- Rettigheder pr. computer: se skærm, styre, hele opgaver, filer, terminal.
- Farlige kommandoer kræver et ja på computerens egen skærm. På en server uden nogen foran skærmen bliver de derfor afvist.
- **Nødstop** lukker sessioner, stopper computer- og agentopgaver og låser computerne, til du ophæver det. Et skridt, der allerede er i gang på computeren, kan nå at blive færdigt. Lamper, TV og andet på hjemmenetværket er ikke omfattet.
- Sessioner uden seere lukkes efter 45 sekunder. Filer: kun delte mapper, højst 1 MB; slettede filer flyttes til `~/.jarvis-mac/papirkurv`.
