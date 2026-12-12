# Hvilke enheder kan Jarvis finde og styre?

Når Jarvis **finder** en enhed, betyder det ikke, at Jarvis kan **styre** den. Hver enhed viser i appen præcis, hvad den kan. Resten står som "kun set". Alt herunder er testet mod efterlignede enheder i automatiske tests, **ikke mod rigtige apparater**. Skriv, hvis noget ikke virker på dit udstyr (mærke og model).

## Sådan findes enheder

| Metode | Finder | Bemærkning |
|---|---|---|
| SSDP/UPnP | TV, radioer, forstærkere, Sonos, routere, NAS, printere | Læser enhedens beskrivelse (navn, mærke, model, tjenester) |
| mDNS/Bonjour | Chromecast, AirPlay/Apple TV/HomePod, HomeKit, Matter, printere, Mac'er, NAS (SMB/AFP), SSH-maskiner, Fire TV, kameraer (RTSP) | Cast-id bruges som fast identitet |
| ARP | Alt, broen har talt med på netværket | Kun "der er noget på denne adresse" – lav sikkerhed |
| Omvendt DNS | Routerens navne på enhederne | Tidsgrænse 2 sek. |
| nmap (valgfrit) | Værter, der svarer på ping, i broens eget /24-netværk | Kun ping (`-sn`): ingen port-, tjeneste- eller login-forsøg |
| Home Assistant | Lys, stik, termostater, sensorer, kameraer, låse, alarmer, porte, medieafspillere | Kræver `ha_url` + `ha_token` på broen |

Kategorier: TV, højttaler/radio, lys, stik/kontakt, termostat, port/gardin, hvidevare, kamera, sensor, lås, alarm, smarthjem-central, printer, computer (macOS/Windows/Linux, når det tydeligt fremgår), NAS, router, spillekonsol, telefon, tablet og ukendt. Hver enhed får en **sikkerhed for identifikation** (0–100 %).

## Sådan styres de (drivere)

| Driver | Enheder | Kan | Godkendelse |
|---|---|---|---|
| Google Cast | Chromecast, Google TV, Nest-højttalere | Afspil adresse/radio, afspil, pause, stop, lydstyrke, lydløs, status | Ingen (åben på netværket) |
| DLNA/UPnP | De fleste smart-TV, netradioer, forstærkere, Sonos | Afspil adresse/radio, afspil, pause, stop, næste/forrige, lydstyrke, lydløs, status | Ingen |
| Samsung TV | Tizen-TV fra 2016 og nyere | Sluk, lyd op/ned, lydløs, afspil/pause, fjernbetjeningsknapper | TV'et spørger én gang – du trykker Tillad |
| LG webOS | webOS-TV | Sluk, lydstyrke, lydløs, afspil/pause, knapper, åbn adresse i TV'ets browser | TV'et spørger én gang – du trykker Ja |
| Wake-on-LAN | TV, computere, NAS, konsoller med "tænd via netværk" | Tænd | Ingen; virker først, når broen har set enheden tændt én gang |
| AirPlay-skærmdeling | Apple TV, TV med AirPlay | Del Mac'ens skærm (niveau 4) | Kræver at broen er en Mac |
| Home Assistant | Alt i din HA | Tænd/sluk, lysstyrke, temperatur (5–30 °C), åbn/luk porte (niveau 4), kamerabillede (niveau 4), medieknapper, status | HA-nøglen på broen |

Radiokanaler slås op i det åbne register radio-browser.info.

## Uden computer derhjemme (producenternes skyer)

| Udbyder | Enheder | Kan |
|---|---|---|
| LG ThinQ | LG-hvidevarer, aircondition, luftrensere | Det, apparatets profil tillader: tænd/sluk, start/stop, temperatur, status |
| Home Connect | Bosch, Siemens, Neff, Gaggenau m.fl. | Tænd/sluk, stop program, ovn: varmluft ved valgt temperatur, status |
| SmartThings | Samsung TV, Samsung-hvidevarer, SmartThings-enheder | Tænd/sluk, lydstyrke, lydløs, afspil/pause, lysstyrke/temperatur, status (låse/alarmer/kameraer: kun status) |
| Sonos | Sonos-højttalere | Afspil, pause, næste/forrige, lydstyrke, lydløs, status |

Se [DEVICE_CLOUDS.md](DEVICE_CLOUDS.md).

## Det kan Jarvis ikke

* **Ovne og hvidevarer uden producent-sky** (eller hvor fjernstart ikke er slået til på apparatet). LG-, Bosch/Siemens- og Samsung-apparater med wifi styres gennem producentens sky (se ovenfor). Andre mærker kun via Home Assistant.
* **Låse op eller slå en alarm fra**. Det er spærret på alle niveauer, også for dig.
* **Apple TV fjernbetjening** (Apple kræver parring med kode). Kun skærmdeling fra en Mac.
* **Netflix, DR TV, Viaplay m.fl.** kan ikke startes med en adresse. "Afspil" virker for åbne lyd- og videostrømme.
* **Telefoner, tablets, computere, routere og NAS** kan findes, men ikke styres. Der er ingen SSH-, Windows- eller router-driver endnu. Computere kan tændes med Wake-on-LAN.
* **Netværkskameraer direkte (ONVIF), MQTT, SmartThings**: ikke bygget. Kameraer virker gennem Home Assistant.
* **DHCP-oplysninger** (lejer, navne fra routeren) kræver adgang til routeren og bruges ikke.
* **Bluetooth og Zigbee/Z-Wave uden en central**: broen ser kun wifi/kabel-netværket.
* **Enheder på et andet netværk** (gæste-wifi, VLAN) ses ikke. Sæt en bro dér også.

## Byg en ny driver

1. Skriv `_xxx_do(device, kommando, værdi, store)` i `mac/jarvis_mac/net.py`.
2. Tilføj en `Driver(...)` i `DRIVERS` (protokoller, kategorier, handlinger, godkendelseskrav).
3. Lad opdagelsen sætte protokollen (`merge`/`classify`/`abilities`).
4. Skriv tests i `mac/tests/test_net.py` (rene funktioner) og evt. `test_net_wire.py` (falsk enhed på rigtige sockets).

Skyen og appen behøver ingen ændring. De viser det, broen melder.
