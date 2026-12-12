# Enheder derhjemme – TV, radio, højttalere og resten

> **2.0:** Se [UNIVERSAL_DEVICE_MANAGER.md](UNIVERSAL_DEVICE_MANAGER.md) (register, flere netværk, tilladelser), [NETWORK_BRIDGE_SETUP.md](NETWORK_BRIDGE_SETUP.md) (Raspberry Pi, Linux, Windows, Docker), [DEVICE_COMPATIBILITY.md](DEVICE_COMPATIBILITY.md) og [NETWORK_SECURITY.md](NETWORK_SECURITY.md). Siden hedder stadig **Mere → Enheder**; "hjemmebase" hedder nu **bro**.

Jarvis kan selv finde enhederne på dit hjemmenetværk og styre dem – fra appen, chatten eller med stemmen, også når du ikke er hjemme.

## Sådan hænger det sammen

Telefonen (og en webapp i det hele taget) kan ikke se, hvad der er på dit netværk. Derfor er én computer derhjemme **hjemmebase**:

```
Telefon (hvor som helst) → Jarvis-serveren → hjemmebasen derhjemme → TV, radio, højttalere …
```

Hjemmebasen henter selv sine opgaver hos serveren, så du skal ikke åbne porte i routeren. Den skal bare være tændt og på nettet.

## Kom i gang (2 minutter)

1. Åbn **Mere → Enheder** og tryk **Lav kode**.
2. På computeren derhjemme: åbn Terminal, indsæt linjen, tryk Enter.
   - **Mac:** `curl -fsSL https://raw.githubusercontent.com/ReneGardos/jarvis/main/mac/get.sh | bash -s -- KODE`
   - **Raspberry Pi / Linux:** `curl -fsSL https://raw.githubusercontent.com/ReneGardos/jarvis/main/mac/hub.sh | bash -s -- KODE`
   - **Windows:** installér Python, hent mappen `mac/` og kør `pip install .` og derefter `jarvis-mac pair KODE` og `jarvis-mac run`.
3. Gå tilbage til **Enheder** – Jarvis søger selv. Tryk **Find enheder** for at søge igen.

Har du allerede Jarvis til Mac, så kør Mac-linjen igen: den opdaterer til version 1.3.0, som kan finde enheder.

En Mac, der sover eller er lukket, kan ikke nå enhederne. Vil du styre dem, når som helst, så brug en lille boks, der altid er tændt.

## Hvad kan styres?

| Enhed | Hvordan | Det kan Jarvis |
|---|---|---|
| Chromecast, Google TV, Nest-højttalere | Google Cast | Afspil adresse/radio, afspil, pause, stop, lydstyrke, lydløs |
| De fleste TV, netradioer, forstærkere, Sonos | DLNA/UPnP | Afspil adresse/radio, afspil, pause, stop, lydstyrke, lydløs |
| Samsung-TV (2016 og nyere) | TV'ets netværks-fjernbetjening | Sluk, lyd op/ned, lydløs, afspil/pause, pile/OK/hjem/tilbage |
| LG-TV (webOS) | TV'ets netværks-fjernbetjening | Sluk, lydstyrke, lydløs, afspil/pause, knapper, åbn adresse i TV'ets browser |
| Apple TV og TV med AirPlay | macOS' Skærmdublering | Del Mac'ens skærm (kræver, at hjemmebasen er en Mac) |
| TV og computere med "tænd via netværk" | Wake-on-LAN | Tænd (når Jarvis har set enheden tændt én gang) |
| Ovn, opvaskemaskine, vaskemaskine, HomeKit/Matter-ting | – | Bliver fundet og vist. Styres gennem Home Assistant (se `SMARTHJEM.md`) |

Første gang Jarvis vil styre et Samsung- eller LG-TV, viser TV'et en besked. Vælg **Tillad/Ja** med fjernbetjeningen – derefter husker hjemmebasen godkendelsen.

## I chatten

- "Hvilke enheder er der derhjemme?"
- "Sluk tv'et" · "Skru ned i køkkenet" · "Sæt lydstyrken på stue-tv'et til 20"
- "Sæt P3 på i køkkenet" (radiokanaler slås op i det åbne register radio-browser.info)
- "Vis https://… på tv'et" · "Del min skærm på Apple TV"

Søgning sker straks. Alt, der ændrer noget, viser en **Udfør**-knap først.

## Grænser – ærligt

- **Ovne og hvidevarer** har ingen åben styring på netværket. Producenterne (Bosch/Siemens Home Connect, Miele, Electrolux/AEG) kræver deres egen konto og tillader ofte kun fjernstart, når du har slået det til på selve ovnen. Det går gennem Home Assistant, og Jarvis tænder aldrig varme uden dit tryk.
- **Apple TV** kan ikke fjernstyres direkte (Apple kræver parring med kode); Jarvis kan dele Mac'ens skærm til det.
- **Telefonens skærm** kan en app ikke dele for dig – på iPhone gør du det selv fra Kontrolcenter → Skærmdublering.
- **Netflix, Viaplay, DR TV m.fl.** kan ikke startes med en adresse; "afspil" virker for åbne lyd- og videostrømme.
- **Enheder på et andet netværk** (gæste-wifi, et sommerhus) ses ikke – sæt en hjemmebase op dér også.
- Bluetooth-enheder uden wifi kan ikke nås.

## Sikkerhed

- Hjemmebasen taler **kun** med private adresser på dit eget netværk, og **kun** med enheder fra den seneste søgning.
- Den gætter aldrig koder og omgår ingen godkendelse: kræver en enhed tilladelse, er det dig, der giver den på enheden.
- Godkendelser fra TV gemmes i `~/.jarvis-mac/net.json` (kun læsbar for dig). Slå det hele fra med `"network": false` i `~/.jarvis-mac/config.json`.
- Alt, der bliver gjort, står i loggen under **Mere → Computer**.

## Fejlfinding

- **Ingen enheder fundet:** hjemmebasen skal være på samme netværk som enhederne (ikke gæste-wifi), og enhederne skal være tændt. Prøv på computeren: `jarvis-mac test net_scan`.
- **"Hjemmebasen kører en ældre version":** kør kommandoen fra "Tilføj hjemmebase" igen.
- **TV'et svarer ikke:** slå "styring via netværk"/"IP-fjernbetjening" til i TV'ets indstillinger; på Samsung under Generelt → Ekstern enhedsstyring.
- **Tænd virker ikke:** slå "tænd via netværk/wifi" til på TV'et, og søg efter enheder én gang, mens det er tændt.
