# Opsæt en netværksbro

En bro er en computer på det netværk, du vil styre. Den skal være tændt, når du vil bruge enhederne. Den forbinder sig selv **udad** til Jarvis, så du skal ikke ændre noget i routeren. Brug én bro pr. netværk (hjem, kontor, sommerhus).

**Bedst:** en lille computer, der altid er tændt, fx Raspberry Pi 4/5 (ca. 400–800 kr. + strømforsyning), en NAS med Docker eller en gammel bærbar. En Mac kan også være bro, men den kan ikke nå enhederne, når den sover.

## 1. Lav en kode i appen

**Mere → Enheder → Broer → Lav kode.** Koden gælder i 10 minutter og kan kun bruges én gang. Appen viser færdige kommandoer til Raspberry Pi/Linux, Mac og Windows.

## 2a. Raspberry Pi / Linux (anbefalet)

Raspberry Pi OS eller Ubuntu. Åbn Terminal på Pi'en og kør:

```bash
curl -fsSL https://raw.githubusercontent.com/ReneGardos/jarvis/main/mac/hub.sh | bash -s -- KODE
```

Mangler `git` eller Python: `sudo apt install -y git python3 python3-venv` og kør linjen igen. Broen kører som brugertjeneste (systemd) og starter selv. Kør også `sudo loginctl enable-linger $USER`, så den kommer tilbage efter en strømafbrydelse.

* Status: `systemctl --user status jarvis-hub` · log: `journalctl --user -u jarvis-hub -f`
* Prøv en søgning lokalt: `~/.jarvis-mac/venv/bin/jarvis-mac test net_scan`

## 2b. Docker (NAS, server, Pi med Docker)

```bash
git clone --depth 1 https://github.com/ReneGardos/jarvis.git && cd jarvis
JARVIS_PAIR_CODE=KODE JARVIS_BRIDGE_NAME="Kontor" docker compose -f mac/docker-compose.bridge.yml up -d
```

`network_mode: host` er påkrævet, ellers kan broen ikke høre enhederne (mDNS/SSDP er multicast). Nøglen gemmes i volumen `jarvis-bridge`. Opdatér med `git pull && docker compose -f mac/docker-compose.bridge.yml up -d --build`. Docker Desktop på Mac/Windows understøtter ikke host-netværk ordentligt – brug 2a, 2c eller 2d dér.

## 2c. Windows

1. Installér **Python 3.10+** fra python.org (sæt flueben i "Add python.exe to PATH") og **Git for Windows**.
2. Åbn PowerShell og kør (linjen står også i appen):

```powershell
py -m pip install "git+https://github.com/ReneGardos/jarvis.git#subdirectory=mac"
jarvis-mac pair KODE --name "Kontor-pc"
jarvis-mac run
```

3. Windows Firewall spørger første gang. Vælg **Privat netværk** og Tillad, ellers kommer svarene fra enhederne ikke ind.
4. Start automatisk: Opgavestyring → Opret opgave → Udløser "Ved logon" → Handling `jarvis-mac` med argumentet `run`. Under Indstillinger: "Genstart, hvis opgaven mislykkes".

Opdatér: kør `pip install`-linjen igen med `--upgrade`.

## 2d. Mac

```bash
curl -fsSL https://raw.githubusercontent.com/ReneGardos/jarvis/main/mac/get.sh | bash -s -- KODE
```

Det er den samme Jarvis til Mac, som også styrer skærmen. Den er bro, så længe Mac'en er vågen.

## 3. Færdig

Gå tilbage til **Enheder** i appen. Broen dukker op under **Broer**, og den første søgning kører af sig selv inden for et halvt minut. Under hver bro kan du:

* **omdøbe** den (fx "Hjemme", "Kontor"). Navnet bruges også i chatten: "søg på kontornetværket".
* **vælge, hvor tit den selv søger** (5 min. – døgn, eller aldrig). Broen henter indstillingen ved næste søgning.
* **søge nu** eller **fjerne broen**. Når du fjerner den, holder nøglen op med at virke, og ventende kommandoer annulleres.

## Home Assistant (valgfrit)

Har du Home Assistant, kan broen tage dens lys, stik, termostater, sensorer, kameraer, låse og alarmer med i registret. Låse og alarmer kan kun ses. I `~/.jarvis-mac/config.json` på broen:

```json
{ "ha_url": "http://homeassistant.local:8123", "ha_token": "langtidsgyldig nøgle fra din HA-profil" }
```

Nøglen bliver på broen. Den sendes aldrig til skyen, appen eller AI'en. Genstart broen bagefter.

## Indstillinger på broen

`~/.jarvis-mac/config.json` (kun læsbar for dig):

| Nøgle | Standard | Betydning |
|---|---|---|
| `network` | `true` | Slå hele netværksdelen fra med `false` |
| `network_scan_minutes` | `15` | Start-interval (appen kan ændre det) |
| `nmap` | `false` | Valgfri ping-søgning af dette /24-netværk (kræver `sudo apt install nmap`) |
| `ha_url`, `ha_token` | – | Home Assistant |

## Opdatering

Kør installationskommandoen igen. Den henter nyeste version og bevarer nøgle og godkendelser. Siger appen "Broen kører en ældre version", er det det, der mangler.

## Fejlfinding

| Problem | Løsning |
|---|---|
| Broen er "offline" i appen | Computeren skal være tændt og på nettet. Pi: `systemctl --user status jarvis-hub` |
| Ingen enheder fundet | Broen skal være på samme netværk som enhederne (ikke gæste-wifi, ikke VLAN uden mDNS-reflektor). Enhederne skal være tændt. Prøv `jarvis-mac test net_scan` |
| Kun IP-adresser, ingen navne | Normalt for enheder, der kun svarer på ARP. Slå `nmap` til eller giv dem et navn i appen |
| TV'et reagerer ikke | Slå netværksstyring til på TV'et (Samsung: Generelt → Ekstern enhedsstyring. LG: Tilslut mobil). Tryk Tillad/Ja på TV'et første gang |
| Windows finder intet | Firewall: tillad Python på **private** netværk. Netværket skal være sat til "Privat" |
| "Ukendt handling: net_scan" | Broen er gammel – kør installationskommandoen igen |
