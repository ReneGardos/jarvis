# Sikkerhed i Universal Device Manager

## Ingen åbning af dit netværk

* Broen forbinder sig **udad** til Jarvis over HTTPS (long-poll). Ingen porte i routeren, ingen tunnel ind til netværket.
* Skyen kan ikke selv nå noget på dit netværk. Den kan kun lægge en godkendt kommando i broens kø.
* Broen taler **kun** med private adresser på sit eget netværk (`is_lan`), og kun med enheder fra den seneste søgning. Ingen proxy, ingen omdirigeringer.
* nmap (valgfrit) bruges kun som ping-søgning på broens eget /24. Den kører aldrig mod internettet eller større net, og den laver ingen port-, tjeneste- eller login-forsøg.
* Jarvis gætter aldrig koder og omgår ingen godkendelse. Kræver en enhed tilladelse (Samsung/LG), er det dig, der giver den på selve enheden.

## Broens identitet

* **Parring:** engangskode (8 tegn uden forvekslelige tegn) gemt som SHA-256, gyldig i 10 minutter og kun én gang. Forsøg begrænses til 10 pr. 10 min. pr. IP.
* **Nøgle:** hver bro får sin egen `jdv_…`-nøgle. Skyen gemmer kun dens SHA-256.
* **Tilbagekaldelse:** *Fjern broen* i appen gør nøglen ugyldig med det samme og annullerer ventende kommandoer, også dem der venter på godkendelse.
* **Lokale filer:** `~/.jarvis-mac/config.json` og `net.json` har rettighederne 600 og mappen 700. Home Assistant-nøglen og TV-godkendelserne forlader aldrig broen.

## Adgang og isolation

* Alle tabeller med brugerdata (`devices`, `device_actions`, `network_devices`) arver `Owned`. Datalaget tilføjer automatisk `user_id = <dig>` til hver forespørgsel og afviser skrivning til andres rækker. Uden en aktuel bruger fejler forespørgslen.
* Funktionen kræver adgangen "computer" (ejeren giver den under Konto → Brugere).
* Testet: en anden bruger ser ingen broer, enheder, kommandoer eller godkendelser og kan hverken styre, omdøbe eller godkende (`backend/tests/test_network.py`).

## Tilladelsesniveauer og godkendelse

| Niveau | Eksempler | Regel |
|---|---|---|
| 1 Søgning | Søg på netværket | Altid |
| 2 Læse | Status | Enhedens loft ≥ 2 |
| 3 Styre | Lydstyrke, afspil, lys, tænd/sluk | Enhedens loft ≥ 3 |
| 4 Følsom | Kamerabillede, skærmdeling, computere, porte | Loft = 4 **og** din godkendelse hver gang (udløber efter 15 min.) |
| 5 Kritisk | Låse op, slå alarm fra | **Altid spærret** – både i skyen (`level_for`), på broen (`ha_command`, `HA_NEVER`) og i den gamle `ha_service`-validering |

* En følsom kommando oprettes direkte med status `awaiting`, så broen ikke kan nå at hente den før godkendelsen.
* Kun den indloggede bruger kan godkende (`/api/network/commands/{id}/approve`). AI'en har intet værktøj til at godkende, hæve lofter eller ændre indstillinger.
* AI'ens værktøjer går gennem policy-motoren som alle andre værktøjer. `network_control` har risiko `WRITE_LOCAL`, og agenter i "suggest"-tilstand skal derfor altid spørge.

## Misbrug og gentagelser

* **Rate limit:** 30 kommandoer/min. og 600/time pr. bruger. 6 syncs/min. pr. bro.
* **Idempotens:** appen og chatten sender en engangsnøgle med hver kommando. Samme nøgle inden for 24 timer giver den samme kommando tilbage i stedet for en ny. Broen husker også de sidste 500 udførte kommando-id'er og udfører aldrig den samme to gange.
* **Udløb:** kommandoer, broen ikke henter inden for 3 minutter, udløber. Godkendelser udløber efter 15 minutter.
* **Inputvalidering:** kun kendte kommandoer, kun det enheden faktisk kan, kun http(s)-adresser til afspilning, tal inden for grænser (lydstyrke 0–100, temperatur 5–30 °C). Fund fra broen renses i skyen: ukendte id-former og adresser uden for private net afvises, og alle felter afkortes.

## Revision

Hver kommando (`network.command`: queued / awaiting_approval / denied / blocked), godkendelse (`network.approval`), ændring af bro eller enhed og hver sync med ændringer skrives i auditloggen (Indstillinger → Log). Hemmeligheder skjules automatisk.

## Det, du selv skal passe på

* Broen kan alt, dens bruger kan på netværket. Kør den som en almindelig bruger (Docker-billedet kører som uid 1000).
* Hold broen opdateret (kør installationskommandoen igen).
* Fjern broer, du ikke bruger mere.
