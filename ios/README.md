# Jarvis til iPhone og iPad (rigtig app)

En rigtig iOS-app, der bygges og installeres med **xtool** fra din Mac (M1). Hele Jarvis kører indeni, præcis som på hjemmesiden, og alle dine data følger med. Appen tilføjer det, en web-app ikke må på iPhone:

| Funktion | Hvad den gør |
|---|---|
| **Tale på telefonen** | Talegenkendelse direkte på iPhonen. Lyden forlader ikke telefonen, og det koster ingenting. |
| **Dansk oplæsning** | Bruger iPhonens bedste danske stemme. Hent "Forbedret" eller "Premium" under Indstillinger → Tilgængelighed → Talt indhold → Stemmer → Dansk. |
| **Påmindelser** | Opgaver med frist bliver til rigtige iPhone-notifikationer. De virker uden internet og uden server. |
| **Widgets** | Hjemmeskærm: Tal, Svar, Opgaver, Møde. Låseskærm: rund knap der starter tale med det samme. |
| **Siri** | "Spørg Jarvis", "Ny opgave i Jarvis", "Svar med Jarvis", "Tal med Jarvis" (kræver `./install.sh`, se trin 6). |
| **Svar på beskeder** | Del en besked fra SMS, Messenger eller Mail til Jarvis og få tre svarforslag i din stil (se "Del-menuen" nedenfor). |
| **jarvis://-links** | Fx `jarvis://ask?q=Hvad skal jeg i dag`, `jarvis://reply?q=…` eller `jarvis://open/meeting`. Kan bruges fra Genveje-appen. |

Nye funktioner i Jarvis kommer automatisk ind i appen. Du skal kun geninstallere, når selve iOS-delen (denne mappe) ændres, og hver 7. dag, hvis du bruger et gratis Apple-ID (se nederst).

---

## Engangsopsætning (ca. 45 min, mest ventetid)

### 1. Installér Xcode
Xcode leverer iOS-værktøjerne. Du skal ikke bruge selve Xcode-programmet bagefter.
1. Åbn **App Store** på din Mac, søg på **Xcode**, og tryk **Hent**. Det fylder ca. 15 GB.
2. Åbn Xcode én gang, og tryk **Install**, når den spørger om ekstra komponenter. Kryds **iOS** af, og luk Xcode bagefter.
3. Åbn **Terminal** (Cmd+mellemrum → skriv "Terminal") og tjek, at det virker:
   ```bash
   xcrun -sdk iphoneos -show-sdk-path
   ```
   Den skal skrive en sti, der ender på `iPhoneOS….sdk`.

### 2. Installér Homebrew og xtool
Hvis du ikke har Homebrew, så installér den først (kopiér linjen fra https://brew.sh ind i Terminal). Derefter:
```bash
brew install xtool-org/tap/xtool
xtool --help
```

### 3. Log ind hos Apple (kun første gang)
```bash
xtool setup
```
- Vælg **1: Password**, hvis du ikke betaler for Apple Developer Program. Det virker med et almindeligt Apple-ID.
- Skriv dit Apple-ID, din adgangskode og koden fra 2-trins-bekræftelsen.
- Adgangskoden sendes kun til Apple. Skriv den aldrig i Jarvis eller i en chat.
- xtool bruger Apples interne login. Vil du være ekstra sikker, så opret et separat gratis Apple-ID til udvikling.

### 4. Hent Jarvis-koden
```bash
cd ~
git clone https://github.com/ReneGardos/jarvis.git
cd jarvis/ios
```

### 5. Gør iPhonen klar
1. Tilslut iPhonen til Mac'en med kabel, lås den op, og tryk **Har tillid til**.
2. Slå **Udviklertilstand** til på iPhonen: Indstillinger → Anonymitet og sikkerhed → Udviklertilstand → Til. Telefonen genstarter.

### 6. Byg og installér
```bash
./install.sh
```
Første gang tager det et par minutter. Scriptet bygger appen, lægger Siri-data i den (det springer `xtool dev` over) og installerer den. Du kan følge med på skærmen: `Signing`, `Installing`, `Verifying`.

`xtool dev` virker også, men så mangler Siri-fraserne.

### 7. Stol på appen på iPhonen
Første gang skal du godkende dit Apple-ID på telefonen: Indstillinger → Generelt → VPN og enhedsadministration → (dit Apple-ID) → **Har tillid til**.

Åbn så **Jarvis** fra hjemmeskærmen og log ind under Mere → Konto, ligesom før.

### 8. Tilføj widgets
- **Hjemmeskærm:** hold en finger på hjemmeskærmen → **Rediger** → **Tilføj widget** → søg "Jarvis" → vælg lille eller mellem.
- **Låseskærm:** hold en finger på låseskærmen → **Tilpas** → **Låseskærm** → tryk på widget-feltet → vælg Jarvis.

---

## Brug Jarvis mere fra mobilen

### Svar på beskeder fra Del-menuen (anbefalet)
Apple lader ingen app læse dine SMS eller Messenger-beskeder. Derfor deler du beskeden ind til Jarvis. Lav én genvej:
1. Åbn **Genveje** → **+** → tryk på **ⓘ** nederst → slå **Vis i Del-ark** til → vælg **Tekst** som input.
2. Tilføj handlingen **URL** med teksten `jarvis://reply?q=` og sæt **Genvejsinput** ind lige efter `=`.
3. Tilføj **Åbn URL'er**. Kald genvejen **Svar med Jarvis**.

Nu kan du markere en besked → **Del** (eller **Kopiér**) → **Svar med Jarvis**. Du får tre forslag; tryk **Åbn i Beskeder** eller **Kopiér**.

### Action-knappen (iPhone 15 Pro og nyere)
Indstillinger → **Action-knap** → **Genvej** → vælg en genvej der åbner `jarvis://open/voice`. Så starter et langt tryk en samtale med Jarvis.

### Tryk på bagsiden (alle iPhones)
Indstillinger → Tilgængelighed → Berør → **Tryk på bagside** → **Dobbelttryk** → vælg samme genvej.

### Kontrolcenter
Kontrolcenter-knapper (iOS 18) er ikke med endnu, fordi de kræver det samme som Siri og ikke er afprøvet. Brug Action-knappen eller låseskærmen i stedet.

---

## Opdatering senere
```bash
cd ~/jarvis && git pull && cd ios && ./install.sh
```

## Vigtigt om gratis Apple-ID: 7 dage
Med et gratis Apple-ID udløber appen efter **7 dage**. Den åbner så ikke, men dine data er ikke væk. Sæt telefonen i Mac'en og kør `./install.sh` igen, så kører den 7 dage mere.

Med **Apple Developer Program** (99 USD/år) holder den i et år, og du kan vælge **0: API Key** i `xtool setup`.

## Siri: status
`./install.sh` lægger Siri-data i appen. Det er bygget og tjekket i CI, men **ikke afprøvet på en rigtig iPhone endnu**.

Virker "Hey Siri, spørg Jarvis" ikke efter installation, så lav en genvej i Genveje-appen der åbner `jarvis://ask?q=` + input. Den kan Siri altid køre.

## Hvis noget går galt
| Problem | Løsning |
|---|---|
| `xcrun: error` | Xcode er ikke installeret eller ikke åbnet én gang. Se trin 1. |
| "Waiting for device" | Kablet er ikke tilsluttet, telefonen er låst, eller du har ikke trykket "Har tillid til". |
| "Bundle ID unavailable" | Skift `bundleID` i `xtool.yml` til noget unikt, fx `dk.rene.jarvis`, og kør igen. |
| "Untrusted developer" | Se trin 7. |
| Appen åbner ikke efter en uge | Gratis Apple-ID er udløbet. Kør `./install.sh` igen. |
| `permission denied: ./install.sh` | Kør `chmod +x install.sh` én gang. |
| Mikrofon eller tale virker ikke | Indstillinger → Jarvis → slå **Mikrofon** og **Talegenkendelse** til. |

## Teknik (til udviklere)
- `Sources/Jarvis/JarvisApp.swift`: app, jarvis://-links og indbakke til Siri/widget.
- `Sources/Jarvis/JarvisWebView.swift`: WKWebView. Kun `renegardos.github.io` vises i appen, eksterne links åbnes i Safari, og mikrofonen tillades kun for Jarvis' egen side.
- `Sources/Jarvis/NativeBridge.swift`: `window.jarvisNative.call(cmd,args)` med kommandoerne `info`, `listen`, `stopListening`, `speak`, `stopSpeaking` og `reminders`. Beskeder accepteres kun fra Jarvis' egen side.
- `Sources/Jarvis/Intents.swift`: App Intents og Siri-fraser.
- `Sources/JarvisWidget/`: WidgetKit-udvidelse.
- Web-delen ligger i `lite/native.js`. Den er en no-op i almindelig browser.
- `install.sh`: xtool-build + Siri-metadata fra Xcode (`Metadata.appintents`) + `xtool install`.
- CI: `.github/workflows/ios.yml` kører `install.sh --build` på macOS og tjekker at widget og Siri-data er med.
