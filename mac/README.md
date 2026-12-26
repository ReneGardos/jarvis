# Jarvis til Mac

Et lille program til din Mac, der lader Jarvis se og styre den, fra appen, fra iPhonen eller med stemmen. Alt, der ændrer noget, skal du godkende.

| Hvad | Eksempel | Godkendelse |
|---|---|---|
| Se skærmen | "Hvad har jeg åbent?" → app, vinduer, skærmens tekst og et skærmbillede | Nej (kun læsning) |
| Åbne og afspille | Åbn Spotify, åbn dr.dk, lyd 40, næste sang, læs op, notifikation | Nej |
| Filer og udklipsholder | Læs en tekstfil i Dokumenter, læg tekst i udklipsholderen | Ja, når en agent beder om det |
| Skrive og taster | Skriv et svar, tryk cmd+s, kør en genvej fra Genveje-appen | Ja, i appen |
| Terminal | Kør en kommando | **Slået fra som standard.** Når den er slået til: godkendelse i appen **og** et "Tillad" på Mac'en |
| Billeder | Lav et billede lokalt med ComfyUI | Ja |
| Smart home | "Giv mig et overblik over huset", "Er der nogen ved hoveddøren?" (kamerabillede), "Skru ned for Sonos", "Tænd lyset i køkkenet" – alle mærker via Home Assistant (se `docs/SMARTHJEM.md`). Jarvis slår aldrig alarmen fra og låser aldrig op | Læse: nej · Styre: ja |
| "Hey Jarvis" | Håndfri tale på Mac'en, også offline | – |
| **Røst – naturlig stemme** | Jarvis taler med en menneskelig dansk stemme (også på iPhonen) | – |

## Installation – én kommando (ca. 5 minutter)

1. Jarvis-appen → **Mere → Computer → Forbind en Mac → Lav kode → Kopiér kommando**.
2. Åbn **Terminal** på Mac'en (⌘ + mellemrum, skriv "Terminal"), indsæt og tryk Enter:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/ReneGardos/jarvis/main/mac/get.sh | bash -s -- KODE
   ```
   Den henter koden, installerer alt (skærm, mus/tastatur, autopilot, Terminal, SMS), forbinder Mac'en og starter den.
   Mangler Mac'en Apples udviklerværktøjer, åbner et vindue: tryk **Installer**, og kør kommandoen igen bagefter.
3. Når macOS spørger: slå **python** til under **Skærmoptagelse** og **Tilgængelighed**
   (Systemindstillinger → Anonymitet og sikkerhed). Genstart derefter Jarvis med kommandoen, installationen viser.

Samme kommando opdaterer til nyeste version. `jarvis-mac status` viser forbindelse og tilladelser.

## Fuld styring (7.0)
Skriv i chatten, hvad Mac'en skal gøre, fx *"log ind på e-Boks og hent min post"*, *"find åbningstiderne for
genbrugspladsen og læg dem i Noter"* eller *"åbn Terminal og vis hvad der fylder i Overførsler"* → tryk **Udfør**.
- **Autopiloten** tager et skærmbillede, læser al tekst og dens placering (Apples Vision, lokalt), spørger AI'en om ét
  skridt ad gangen (klik, skriv, tast, rul, åbn side/app, vent, Terminal) og udfører det – indtil opgaven er løst.
- Den bruger **din egen browser med dine logins**.
- **e-Boks:** Jarvis åbner e-Boks og starter MitID-login. Du får en besked på telefonen og Mac'en: *"Godkend i
  MitID-appen"* – ét tryk, så henter Jarvis resten. Sæt evt. `"mitid_user"` (dit bruger-ID, ikke en kode) i config.
- **Terminal** kører uden dialog med fuld styring. Farlige kommandoer (sudo, `rm -rf`, sletning af diske, `curl | sh`)
  kræver altid dit **Tillad** på skærmen.
- **Aldrig:** betalinger, overførsler, MitID-godkendelser og adgangskoder. Dem klarer du selv.
- Når opgaven er færdig, får du besked (push kræver, at notifikationer er slået til i appen). Resultatet og alle
  skridt står under **Computer**.

## Røst – naturlig dansk stemme (gratis)

Røst er en åben dansk tale-model fra Alexandra Instituttet (CoRal-projektet). Den kører her på Mac'en og lyder som et menneske – uden nøgle og uden abonnement.

```bash
brew install python@3.12        # kun hvis du ikke har Python 3.10–3.12
cd ~/jarvis && git pull && cd mac && ./install.sh --roest
```
Første gang hentes stemmen (ca. 1–2 GB), og du hører en prøve. Vælg derefter **Tale → Jarvis' stemme → Røst** i appen.

- Mac'en skal være tændt med Jarvis til Mac kørende. Ellers taler Jarvis med sin reservestemme.
- Hurtigst på Apple Silicon (M1 eller nyere). `roest_model`: `"350m"` (hurtig, standard) eller `"500m"` (lidt bedre klang).
- **Din egen stemme (eller en anden):** optag 10–20 sekunders tydelig tale som WAV og sæt `"roest_voice": "~/Documents/min-stemme.wav"` i `~/.jarvis-mac/config.json`. Brug kun stemmer, du har lov til at bruge.

## Brug
- **I appen:** Mere → Computer har knapper til skærmbillede, åbn app, åbn side, læs op, skriv tekst og kør genvej, og viser loggen over alt, der er sket.
- **Med agenten:** vælg **Computer Agent** under Agenter og skriv fx "Åbn min tilbudsskabelon i Dokumenter og fortæl mig hvad der mangler". Skrivning og taster godkender du i appen.
- **Med stemmen** (`--voice`): sig "Hey Jarvis", vent på "Ja?", og sig fx "åbn Spotify", "lyd 30", "hvad er klokken" eller et spørgsmål.
  - Kommandoer udføres med det samme og offline.
  - Spørgsmål besvares af Ollama på Mac'en, hvis den kører (offline). Ellers besvares de af serveren, hvilket kræver AI-nøglen i ejerpanelet.

## Indstillinger (`~/.jarvis-mac/config.json`)
| Nøgle | Betydning |
|---|---|
| `folders` | Mapper Jarvis må læse i. Standard: Dokumenter, Skrivebord, Overførsler. |
| `enabled` | Hvilke handlinger der er slået til på denne Mac. |
| `allow_shell` | Terminal. Standard `false`. |
| `confirm_input` | `true` = spørg også på Mac'en før Jarvis skriver eller trykker taster. |
| `voice` | Stemme til oplæsning. Standard `Sara` (dansk). |
| `ollama_model` | Lokal model til stemmesvar, fx `llama3.2`. |
| `comfy_url`, `comfy_checkpoint`, `comfy_upscale_model` | Lokal billedgenerering med ComfyUI. Opskaleringsmodel er valgfri (fx `4x-UltraSharp.pth`). |

Genstart efter ændringer: `launchctl unload ~/Library/LaunchAgents/dk.jarvis.mac.plist && launchctl load ~/Library/LaunchAgents/dk.jarvis.mac.plist`

## Home Assistant (valgfrit)
Mac'en er på dit hjemmenetværk, så Jarvis kan styre Home Assistant uden at åbne noget mod internettet.
1. I Home Assistant: klik på dit navn → **Sikkerhed** → **Langtidsgyldige adgangstokens** → **Opret token**.
2. Tilføj i `~/.jarvis-mac/config.json`:
   ```json
   "ha_url": "http://homeassistant.local:8123",
   "ha_token": "dit-token"
   ```
3. Genstart Jarvis til Mac (se ovenfor). Spørg så Computer Agent: "Hvad er temperaturen i stuen?" eller "Sluk lyset i køkkenet".

Handlinger som terminal-kommandoer, add-ons og genstart af Home Assistant er blokeret.

## Billeder med ComfyUI (valgfrit)
Installér [ComfyUI Desktop](https://www.comfy.org/download) til Mac (Apple Silicon), og hent en model, fx SDXL. Lad ComfyUI køre, og bed så Jarvis: "lav et billede af …". Billederne gemmes i `~/Pictures/Jarvis`.

- **Redigér:** vælg "Redigér seneste billede" under Computer, og skriv hvad der skal ændres. Styrke 0,5 som standard (lavere = tættere på originalen).
- **Opskalér:** "Opskalér seneste billede 2×". Læg en opskaleringsmodel (fx `4x-UltraSharp.pth`) i `ComfyUI/models/upscale_models` for skarpest resultat.
- **Format:** skriv fx "16:9" i beskrivelsen. Jarvis vælger trin, cfg og sampler efter modellen (SDXL, Flux, SD3 …).

Video-generering er ikke med. Det er for tungt til en M1 i praksis.

## Fejlfinding
| Problem | Løsning |
|---|---|
| Appen viser Mac'en som offline | Kør `jarvis-mac status`. Se loggen i `~/.jarvis-mac/run.log`. |
| "Skærmoptagelse"-fejl | Giv Python/Terminal adgang under Skærmoptagelse, og genstart. |
| Skriver ikke | Giv adgang under Tilgængelighed. |
| "Nøglen er ugyldig" | Mac'en er fjernet i appen. Lav en ny kode, og kør `pair` igen. |
| Fjern Jarvis til Mac | `./install.sh --uninstall` |

## Sikkerhed
- Mac'en logger ind med sin egen nøgle, ikke din adgangskode. Fjerner du Mac'en i appen, holder nøglen op med at virke med det samme.
- Mac'en kontrollerer selv, hvilke handlinger og mapper der er tilladt. Den gør det uanset hvad serveren beder om.
- Alt logges i appen under Computer.
- Licenser: "Hey Jarvis"-modellen fra openWakeWord er CC BY-NC-SA 4.0. Den må bruges privat, men ikke sælges videre.


## SMS/iMessage og e-Boks (4.4)

- `./install.sh --messages` slår SMS til. Jarvis læser Beskeder-databasen skrivebeskyttet og sender gennem Beskeder-appen. Giv Python **Fuld diskadgang** under Systemindstillinger → Anonymitet og sikkerhed.
- Hver SMS bekræftes i en dialog på Mac'en. Numre i `"sms_auto_contacts"` i `~/.jarvis-mac/config.json` må få simple svar uden bekræftelse.
- e-Boks: installér [Postboks](https://github.com/olegam/Postboks) eller [Net-Eboks](https://github.com/dk/Net-Eboks), så dine breve ligger i en mappe (fx `~/Documents/e-Boks`). Sæt evt. `"eboks_folder"`. Jarvis læser kun mappen og betaler aldrig regninger.

