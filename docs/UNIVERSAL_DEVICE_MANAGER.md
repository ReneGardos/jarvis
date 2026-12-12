# Universal Device Manager 2.0

Jarvis finder og styrer enhederne på dine netværk (hjem, kontor, værksted, sommerhus) fra appen, chatten og agenterne. Det virker også, når du ikke er hjemme. Alt bygger videre på den eksisterende computerstyring (`Device`/`DeviceAction`), så der ikke findes to agent-systemer side om side.

Se også: [DEVICE_CLOUDS.md](DEVICE_CLOUDS.md) (uden computer derhjemme) · [NETWORK_BRIDGE_SETUP.md](NETWORK_BRIDGE_SETUP.md) · [DEVICE_COMPATIBILITY.md](DEVICE_COMPATIBILITY.md) · [NETWORK_SECURITY.md](NETWORK_SECURITY.md)

## Arkitektur

```
 Telefon / computer (appen, chatten, agenterne)
        │  HTTPS, din login
        ▼
 JARVIS-SKYEN (backend)  ── enhedsregister, broer, tilladelser, godkendelser, kø, auditlog
        ▲  HTTPS UDAD fra broen (long-poll) – ingen åbne porte i routeren
        │
 NETVÆRKSBRO (Raspberry Pi · Linux · Windows · Mac · Docker) ── én pr. netværk
        │  kun det lokale netværk
        ▼
 TV · højttalere · printere · kameraer · lys (via Home Assistant) · computere · …
```

* Skyen scanner aldrig et privat netværk. Hvert netværk kræver en parret bro.
* Broen er den eksisterende `jarvis-mac`-hjælper. På andre systemer end macOS melder den kun det, der virker der (netværk og Home Assistant), så Mac'en er ikke længere midtpunktet.
* Flere broer pr. konto: hver bro er sit eget netværk og vises med sit navn ("Hjemme", "Kontor").

## Hvad er hvor

| Del | Fil |
|---|---|
| Opdagelse, identitet, kategorier, drivere, Home Assistant-entiteter | `mac/jarvis_mac/net.py` |
| Broens løkke: kø, overvågning, netværksskift, nedlukning, idempotens | `mac/jarvis_mac/agent.py` (`Monitor`, `handle_batch`) |
| Installation | `mac/hub.sh` (Pi/Linux), `mac/get.sh` (Mac), `mac/Dockerfile` + `mac/docker-compose.bridge.yml` |
| Datamodel | `backend/app/db/models.py`: `Device` (bro), `NetworkDevice` (register), `DeviceAction` (kommando) |
| Migration | `backend/migrations/versions/0017_network_devices.py` |
| Logik (register, niveauer, godkendelse) | `backend/app/services/network.py` |
| API | `backend/app/api/routes/network.py` |
| AI-værktøjer | `backend/app/tools/network.py` (`network_devices`, `network_scan`, `network_control`) |
| App | `lite/enheder.js` (rene funktioner), `lite/enheder-ui.js` (siden), `lite/chat-more.js` (chat-værktøjer) |

## Datamodel

**Bro = `Device`** (eksisterende): engangskode til parring (hash, 10 min.), egen nøgle (`jdv_…`, kun hash gemmes), tilbagekaldelse, `last_seen_at`, `version`, `capabilities`. Nyt i 2.0: `settings` (fx `scan_minutes`), `network` (sidst meldte `ip`/`cidr` og driverliste), `last_scan_at`, `last_scan_error`.

**Enhed = `NetworkDevice`** (ny, ejet pr. bruger): `bridge_id`, `stable_id` (unik pr. bro), `name` (dit navn), `discovered_name`, `ip`, `mac`, `hostname`, `manufacturer`, `model`, `category`, `os`, `protocols`, `capabilities`, `services`, `state`, `confidence`, `online`, `permission_level`, `hidden`, `first_seen_at`, `last_seen_at`, `meta`.

**Kommando = `DeviceAction`** (eksisterende, udvidet): `network_device_id`, `level`, `approval` (`pending`/`approved`/`rejected`), `idempotency_key`, `expires_at`. Status: `awaiting` (venter på godkendelse – broen kan ikke hente den) → `queued` → `running` → `done`/`failed`/`expired`/`cancelled`.

### Identitet uden at stole på IP-adressen

`stable_id` vælges i denne rækkefølge: UPnP-UDN → Cast-id → MAC (kun hvis den ikke er tilfældig/lokalt administreret) → mDNS-navn → værtsnavn → IP (sidste udvej). Ved hver søgning matches på `stable_id`, ellers på en fast MAC. Så får en enhed med ny IP eller bedre identitet ikke en dublet. Telefoners tilfældige MAC-adresser bruges aldrig til at slå enheder sammen.

## Tilladelsesniveauer

| Niveau | Hvad | Hvordan |
|---|---|---|
| 1 Søgning | Søg på netværket, find enheder | Altid |
| 2 Læse | Status, entiteter, oplysninger | Hvis enhedens loft ≥ 2 |
| 3 Styre | Afspil/pause, lydstyrke, tænd/sluk, lys | Hvis enhedens loft ≥ 3 (standard for medie/lys/stik) |
| 4 Følsom | Kamerabillede, skærmdeling, computere/router/NAS, porte | Loftet skal være 4 **og** du godkender hver gang under Enheder → Godkendelser (udløber efter 15 min.) |
| 5 Kritisk | Låse op, slå alarm fra | Altid spærret – også for dig. Gøres i låsens/alarmens egen app |

Standardloft: 2 for kameraer, låse, alarmer, computere, telefoner, tablets, routere og NAS, ellers 3. Du ændrer det pr. enhed. AI'en kan ikke ændre lofter og kan ikke godkende. Godkendelses-endpoints findes kun for den indloggede bruger.

## API

Parring og fjernelse af broer genbruger `POST /api/devices/pair` og `DELETE /api/devices/{id}` (ingen dubletter).

| Metode | Sti | Formål |
|---|---|---|
| GET | `/api/network/overview` | Broer, enheder, online/offline/ukendte, sidste søgning, helbred, ventende godkendelser |
| GET | `/api/network/bridges` | Broer med helbred, netværk, antal enheder |
| PATCH | `/api/network/bridges/{id}` | Navn, `scan_minutes` (0–1440) – broen henter det ved næste sync |
| POST | `/api/network/scan` | `{bridge_id?, wait}` – søg nu på én eller alle broer |
| GET | `/api/network/devices` | Filtre: `bridge_id`, `category`, `q`, `online`, `controllable`, `hidden` |
| GET | `/api/network/devices/{id}` | Detaljer, handlinger med niveau, drivere, seneste aktivitet |
| PATCH | `/api/network/devices/{id}` | Navn, `permission_level` (1–4), `hidden` |
| DELETE | `/api/network/devices/{id}` | Glem enheden |
| POST | `/api/network/devices/{id}/actions` | `{command, value?, url?, radio?, idempotency_key?, wait}` |
| GET | `/api/network/commands/{id}` | Resultat |
| GET | `/api/network/approvals` | Ventende og tidligere godkendelser |
| POST | `/api/network/commands/{id}/approve` · `/reject` | Kun brugeren |
| GET | `/api/network/drivers` | Driverne, broerne har meldt |
| POST | `/api/device/network/sync` | **Broen** (X-Device-Token): melder en søgning, får `scan_minutes` tilbage |

Kommandoer: `on, off, play, pause, stop, next, previous, volume, volume_up, volume_down, mute, unmute, key, set, open, close, snapshot, status, play_url, mirror` – kun dem, enheden faktisk har i `capabilities`.

## AI

* **Chatten i appen:** `devices_find` (søg nu), `devices_list` (vis registret, fx "hvad er offline?", "find printere") og `device_do` (styr). Søgning og visning kører straks; styring viser **Udfør** først.
* **Agenterne:** `network_devices`, `network_scan`, `network_control` (Computer-agenten). Policy-motoren gælder som for alle andre værktøjer.
* Begge veje: et resultat meldes først som udført, når broen har svaret `done`. En følsom handling svarer "venter på din godkendelse – intet er gjort endnu". Enheder og evner kommer kun fra registret.

## Overvågning

Broen søger selv med det interval, du vælger (standard 15 min., 0 = fra), og straks hvis den skifter netværk. Skyen markerer nye enheder, enheder der går offline eller kommer online igen, og IP-skift (`events` i svaret, auditlog `network.sync`). Mislykkes en sync, venter broen eksponentielt længere (op til 1 time). En fejlet eller delvis søgning markerer aldrig noget som offline.

## Kendte begrænsninger

Se [DEVICE_COMPATIBILITY.md](DEVICE_COMPATIBILITY.md#det-kan-jarvis-ikke). Kort sagt: ingen DHCP-data (kræver adgang til routeren), nmap bruges kun som valgfri ping-søgning (ingen port- eller tjenestescanning), ingen ONVIF/MQTT/SSH/Windows-styring endnu, og der er ikke testet mod rigtige enheder. Det er kun testet mod efterlignede.
