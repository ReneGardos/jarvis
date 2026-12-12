# Enheder uden en computer derhjemme (producenternes skyer)

Har et apparat wifi, er det allerede forbundet til producentens sky, og det er den vej, Google Home og Alexa styrer det. Jarvis gør det samme: **Jarvis-serveren taler med producentens sky** gennem de officielle API'er. Der skal ikke stå en computer eller en bro derhjemme, og det virker også, når du er ude.

Det er en del af [Universal Device Manager](UNIVERSAL_DEVICE_MANAGER.md). Hver forbindelse vises som en "skybro" under **Enheder → Broer**, og enhederne kommer i det samme register med de samme tilladelser, godkendelser og samme log.

| Udbyder | Dækker | Sådan forbindes | Kræver ejeren én gang? |
|---|---|---|---|
| **LG ThinQ** | LG-hvidevarer: ovn, komfur, emhætte, vaskemaskine, tørretumbler, opvasker, køleskab, aircondition, luftrenser, robotstøvsuger | Personlig nøgle (varig) | **Nej** |
| **Home Connect** | Bosch, Siemens, Neff, Gaggenau, Constructa, Balay: ovn, opvasker, vaskemaskine, tørretumbler, kaffemaskine, emhætte | Kode på Home Connects side (device flow) | Ja: `homeconnect_client_id` |
| **Samsung SmartThings** | Samsung TV, Samsung-hvidevarer og alt i SmartThings-appen | Login (OAuth) – eller personlig nøgle, som Samsung kun lader virke i 24 timer | Ja, for varig forbindelse: `smartthings_client_id` + `_secret` |
| **Sonos** | Sonos-højttalere | Login (OAuth) | Ja: `sonos_client_id` + `_secret` |

## Du som bruger

**Mere → Enheder → Broer → Uden computer derhjemme.**

* **LG:** log ind på [connect-pat.lgthinq.com](https://connect-pat.lgthinq.com) med din LG-konto (samme som i ThinQ-appen; login med Google/Facebook virker ikke i LG's API). Tryk **ADD NEW TOKEN**, giv den et navn, sæt flueben i alle rettigheder og tryk **CREATE TOKEN**. Indsæt nøglen i Jarvis, vælg land og tryk **Forbind**.
* **Home Connect:** tryk **Forbind**, log ind på siden, der åbner, og godkend. Jarvis venter selv.
* **SmartThings / Sonos:** tryk **Log ind**, godkend hos Samsung eller Sonos, og du er tilbage i Jarvis.

Jarvis henter selv listen igen hver time (du kan vælge interval under broen), så nye apparater dukker op, og apparater uden forbindelse markeres offline. **Hent enheder igen** gør det med det samme. **Afbryd forbindelsen** sletter nøglen.

## Jarvis gør det selv

Har du Jarvis til Mac kørende, står der **Lad Jarvis gøre det** ved hver udbyder. Autopiloten arbejder i din egen browser:

| Udbyder | Hvad Jarvis gør |
|---|---|
| LG ThinQ | Åbner connect-pat.lgthinq.com, laver en personlig nøgle med adgang til apparaterne og melder den tilbage. Serveren tjekker nøglen og forbinder. |
| SmartThings | Laver en personlig nøgle (24 t) på account.smartthings.com/tokens, eller trykker Godkend på Samsungs login-side, når ejeren har slået OAuth til. |
| Home Connect | Ejer: registrerer appen (Device Flow) og melder CLIENT_ID tilbage. Derefter åbner Jarvis godkendelsessiden og trykker Godkend. Serveren henter adgangen selv. |
| Sonos | Ejer: registrerer integrationen med Jarvis' callback-adresse og melder nøgle og hemmelighed. Derefter godkendes kontoen. |

**Uden nogen computer tændt:** er Mac'en slukket, kører Jarvis den samme opgave på **skycomputeren** (`services/cloudpc.py`, Chrome i skyen hos E2B). Appen viser skærmbilledet med knappen **Åbn skærmen** (live-visning). Beder Jarvis om login, logger du selv ind dér og trykker **Fortsæt**. Klik, der kan godkende, sende eller registrere noget, kræver dit **Ja**. Når nøglen er læst, forbinder serveren, og nøglen fjernes fra skycomputerens historik. Det kræver ejerens `e2b_api_key` (gratis start med kredit, derefter ca. 0,10 $ pr. time). Kun ejeren kan bruge den. Maskinen slukker selv efter højst 1 time. Routes: `POST /api/network/clouds/{p}/auto` (`via`: `mac` | `sky`, standard Mac først) og `POST /api/network/clouds/auto/next` (`godkend`).

Grænser: Jarvis skriver aldrig adgangskoder, godkender aldrig login (MitID, 2-trin) og opretter ikke konti. Den beder dig logge ind og venter. Nøglen står på skærmen et øjeblik, så den passerer autopilotens trin-model. Bagefter gemmes den krypteret, og den fjernes fra resultatet, loggen og notifikationerne. Det er ikke afprøvet mod de rigtige producentsider, så siderne kan se anderledes ud. Melder Jarvis "fandt ikke nøglen", så brug felterne nedenfor.

## Ejeren (én gang pr. udbyder)

Du kan gøre det **direkte på Enheder → Broer**: som ejer ser du trinene, redirect-adressen og felterne til nøglerne under hver udbyder ("Slå … til"). Tryk **Gem og slå til**, så kan alle brugere forbinde. (Nøglerne kan også lægges under **Konto → Nøgler**.) Omdirigerings-adressen er:

```
https://jarvis-backend-gilt-seven.vercel.app/api/network/clouds/callback
```

### Home Connect (gratis)
1. Opret en konto på [developer.home-connect.com](https://developer.home-connect.com). Brug samme e-mail som din Home Connect/SingleKey ID-konto.
2. **Applications → Register Application**: OAuth Flow = **Device Flow**, Home Connect User Account for Testing = din Home Connect-e-mail.
3. Kopiér **Client ID** til nøglen `homeconnect_client_id`.

Før appen er "publiceret" hos Home Connect, kan kun de konti, du har skrevet ind som testbrugere (op til 5), bruge den. Det er nok til dig og din husstand.

### Samsung SmartThings
1. Installér SmartThings CLI og kør `smartthings apps:create`. Vælg **OAuth-In App**, redirect = adressen ovenfor, scopes `r:devices:*`, `x:devices:*`, `r:locations:*`.
2. Læg **OAuth Client Id** og **Secret** ind som `smartthings_client_id` og `smartthings_client_secret`.

Samsung er ved at ændre, hvordan personlige konti opretter API-apps. Lykkes det ikke, kan brugerne stadig bruge en personlig nøgle (24 timer).

### Sonos
1. Opret en konto på [integration.sonos.com](https://integration.sonos.com). Opret en **Control Integration** og en **API key**, og tilføj redirect-adressen ovenfor.
2. Læg **Key** og **Secret** ind som `sonos_client_id` og `sonos_client_secret`.

## Hvad kan Jarvis – og ikke

* **Det, Jarvis kan, styres af apparatet selv:** LG's profil siger, hvad der kan skrives (tænd/sluk, start/stop, temperatur). Kan apparatet kun læses, kan Jarvis kun se det.
* **At tænde eller starte en ovn eller maskine på afstand er niveau 4.** Det kræver, at du har hævet enhedens tilladelse til 4, **og** at du godkender hver gang under Godkendelser. At slukke eller stoppe er niveau 3.
* **Fjernstart skal være slået til på selve apparatet** (producentens sikkerhedsregel). Ellers afviser producenten, og Jarvis siger det.
* **Låse og alarmer** i SmartThings kan kun ses. Kameraer styres ikke herfra.
* **Ikke dækket uden en bro derhjemme:** Chromecast, AirPlay og DLNA-TV'er uden producent-sky, almindelige netradioer og alt uden wifi. Til dem skal der stadig bruges en [bro](NETWORK_BRIDGE_SETUP.md) eller Home Assistant.
* Producentens sky kan være langsom eller nede, og så fejler kommandoen ærligt.

## Sikkerhed

* Nøgler og tokens gemmes krypteret pr. bruger på serveren (`devcloud:{bruger}:{udbyder}`). De sendes aldrig til appen eller AI'en.
* OAuth-tokens fornyes automatisk. Udløber de, beder Jarvis dig forbinde igen.
* Login-forløb bruger en engangs-`state` (15 min.). Home Connect bruger device flow, så din adgangskode aldrig går gennem Jarvis.
* Alt logges (`network.cloud.connect`, `network.command`, `network.approval`).
