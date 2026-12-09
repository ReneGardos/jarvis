# Jarvis i hjemmet – kameraer, alarm, TV, højttalere og lys (alle mærker)

Jarvis taler ikke med hvert mærke for sig. Det ville kræve én forbindelse pr. producent, og mange (fx billige kameraer) har slet ikke et åbent API. I stedet bruger Jarvis **Home Assistant** som fælles hub:

```
Denver · Ring · Verisure · Samsung · LG · Sonos · Hue · Google/Chromecast · Apple TV · ONVIF/RTSP-kameraer …
                                   │
                           Home Assistant  (finder selv mange enheder på netværket)
                                   │
                           Jarvis til Mac  (på dit hjemmenetværk – intet åbnes mod internettet)
                                   │
                         Jarvis-appen / chatten
```

## 1. Home Assistant
- **Nemmest:** en færdig Home Assistant-boks (fx *Home Assistant Green*) eller en Raspberry Pi, sat i routeren med kabel.
- Home Assistant i Docker på en Mac virker dårligt til at finde enheder på netværket – brug en boks, hvis du kan.

## 2. Læg dine enheder ind (én gang)
Home Assistant → **Indstillinger → Enheder og tjenester**. Mange enheder står allerede under **Opdaget** – tryk **Tilføj**.

| Udstyr | Sådan |
|---|---|
| **Denver** og andre billige Wi-Fi-mærker | Se på æsken eller i appen: står der *Smart Life* eller *Tuya*, så tilføj integrationen **Tuya** og scan QR-koden med Smart Life-appen. Kameraer med *ONVIF* eller *RTSP* kan også tilføjes med **ONVIF**-integrationen. |
| Ring, Verisure, Arlo, Reolink, Hikvision … | Søg på mærket under **Tilføj integration**. |
| TV (Samsung, LG, Sony, Philips), Chromecast, Apple TV | Findes som regel under **Opdaget**. TV'et viser en kode første gang. |
| Højttalere (Sonos, Google, Apple HomePod via HomeKit) | Findes som regel under **Opdaget**. |

Findes et mærke ikke, så skriv det til Jarvis – så ser vi på det.

## 3. Forbind Jarvis
Følg afsnittet **Home Assistant** i `mac/README.md` (adresse + langtidsgyldigt adgangstoken i `~/.jarvis-mac/config.json`).

## 4. Prøv i chatten
- "Giv mig et overblik over huset" – kameraer, alarm, døre, bevægelse, TV, højttalere, lys og temperatur samlet pr. type.
- "Er der nogen ved hoveddøren?" – Jarvis henter et billede fra kameraet nu og beskriver det.
- "Skru ned for højttaleren i stuen", "Sluk TV'et", "Pause musikken".
- "Slå alarmen til" – du trykker **Udfør** først.

## Sikkerhed
- **Jarvis slår aldrig alarmen fra og låser aldrig op.** Det afvises både på serveren og på Mac'en. En AI kan narres af tekst i en mail eller på en hjemmeside; den må aldrig kunne åbne huset. Det gør du selv i alarmens eller låsens app.
- Alt, der ændrer noget, kræver **Udfør**. At kigge (overblik, kamerabillede) sker af sig selv.
- Kamerabilleder vises i chatten, men gemmes ikke i samtalen.
- Mac'en skal være tændt og på hjemmenetværket.

## Senere
- Besked til telefonen, når et kamera ser bevægelse (Home Assistant-automatisering → Jarvis).
- Meta-brillerne: se `docs/META-BRILLER.md`.
