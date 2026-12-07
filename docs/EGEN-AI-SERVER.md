# Egen AI-server til Jarvis

Jarvis bruger som standard en gratis AI (Groq). Den har et loft over, hvor meget du kan bruge pr. minut og pr. døgn. Med din egen AI-server kører sprogmodellen på din egen maskine. Så er der intet loft – kun hvad maskinen kan klare.

- **Din egen model:** Gemma 4 (Google, åben model). Den kan dansk, kan se billeder og kan tænke grundigt.
- **Gratis i drift:** du betaler kun strøm (eller lejen, hvis du lejer en server).
- **Reserve:** er maskinen slukket eller optaget, bruger Jarvis automatisk gratis-AI'en, så chatten altid svarer.
- **Nem at flytte:** samme kommando på en ny maskine, ny kode i Jarvis – færdig.

## Hvad kræver det?

| Maskine | Model der vælges | Hastighed (cirka) |
|---|---|---|
| Mac med M-chip, 16 GB | `gemma4:e4b` | hurtig nok til chat |
| Mac med M-chip, 32 GB+ | `gemma4:26b` | god kvalitet, fin fart |
| Server med NVIDIA-kort 24 GB+ | `gemma4:26b` / `gemma4:31b` | hurtigst |
| Server kun med processor (ingen grafikkort) | `gemma4:e4b` | langsom – svar kan tage 20-60 sek. |

Install-scriptet vælger selv modellen ud fra maskinens hukommelse. Du kan vælge en anden med `--model`.

Den gratis AI (gpt-oss-120b) er en større model end dem, de fleste kan køre selv. Din egen model er derfor ikke altid lige så klog. Til gengæld har den intet loft og sender intet ud af huset.

## Opsætning på din Mac (anbefalet start)

1. **Installér** (én gang):
   - [Ollama](https://ollama.com/download) – selve modellen.
   - [Docker Desktop](https://www.docker.com/products/docker-desktop/) – kører adgangsvagten.
   - [Tailscale](https://tailscale.com/download) – giver en fast, sikker HTTPS-adresse. Log ind, og slå **Funnel** til under *Access controls* i Tailscale-kontrolpanelet.
2. **Hent Jarvis-mappen** i Terminal:
   ```
   git clone https://github.com/ReneGardos/jarvis.git ~/jarvis
   cd ~/jarvis/selfhost
   ./install.sh --tailscale
   ```
3. Første gang henter den modellen (5-30 minutter). Til sidst får du en **forbindelseskode**, der starter med `jarvis-ai:`.
4. **Åbn Jarvis** → Mere → Indstillinger → **Egen AI-server** → indsæt koden → **Forbind og test**.
5. Gør det samme på telefonen (koden gemmes kun på den enhed, du indsætter den på). Vis koden igen med `./install.sh --show`.

Sæt Mac'en til ikke at gå i dvale, når den er tilsluttet strøm (Systemindstillinger → Energi), ellers kan Jarvis ikke nå den.

**Uden Tailscale:** `./install.sh --tunnel` giver en gratis Cloudflare-adresse med det samme. Den skifter dog, hver gang maskinen genstarter – så skal du køre `./install.sh` igen og indsætte den nye kode.

## Flyt til din egen server

En lejet server (fx Hetzner, med eller uden NVIDIA-grafikkort) eller en server derhjemme med Linux:

```
curl -fsSL https://get.docker.com | sh          # hvis Docker mangler
git clone https://github.com/ReneGardos/jarvis.git && cd jarvis/selfhost
./install.sh --domain ai.ditdomæne.dk           # eller --tailscale / --tunnel
```

- Med `--domain`: lad domænets DNS (A-post) pege på serverens IP, og åbn port 80 og 443. Caddy henter selv et gratis HTTPS-certifikat.
- Med NVIDIA-kort: installér først [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html). Scriptet bruger kortet automatisk.
- Indsæt den nye forbindelseskode i Jarvis. Den gamle maskine kan slukkes (`./install.sh --stop`).

## I Jarvis

- **Brug først:** din model svarer, gratis-AI'en er reserve (standard).
- **Kun reserve:** gratis-AI'en svarer, din model tager over, når den er travl eller løbet tør.
- **Fra:** din server bruges ikke.

Kan serveren ikke nås, prøver Jarvis ikke igen de næste 3 minutter. Imens bruges gratis-AI'en, så du ikke skal vente. Billeder sendes kun til din model, hvis den kan se billeder (det kan Gemma 4).

## Sikkerhed

- Modellen kan kun bruges med **nøglen** (64 tilfældige tegn, laves af `install.sh`, gemmes i `selfhost/.env`).
- Browsere kan kun kalde fra Jarvis' egne adresser. Andre hjemmesider afvises, også selvom de har nøglen.
- Ollama er aldrig åben direkte mod internettet. Al trafik går gennem adgangsvagten, og kun chat og modelliste er åbne.
- Hastighedsgrænse: 120 forespørgsler i minuttet pr. adresse.
- Nøglen ligger kun på dine enheder. Den gemmes ikke på Jarvis' server og synkroniseres ikke.
- Er nøglen lækket: slet linjen `JARVIS_AI_KEY` i `selfhost/.env`, kør `./install.sh` igen, og indsæt den nye kode.

## Fejlfinding

| Problem | Løsning |
|---|---|
| "Adressen svarer ikke" | Er maskinen tændt og vågen? Kør `./install.sh` igen. |
| "Nøglen passer ikke" | Indsæt koden igen (`./install.sh --show`). |
| "Kan ikke nå Ollama" | Start Ollama-appen (Mac) eller `docker compose --profile ollama up -d` (Linux). |
| Langsomme svar | Vælg en mindre model: `./install.sh --model gemma4:e4b` |
| Se hvad der sker | `docker compose --profile gate logs -f gate` |

## Hvad med Jarvis' agenter og baggrundsjob?

Denne opsætning dækker chatten i appen (og alt, der bruger den: tale, dokumenter, billedhjælp). Agenterne på Jarvis' server (Vercel) bruger stadig deres egne AI-nøgler. Serveren kan godt bruge din model gennem `OLLAMA_URL`, men det kræver en ændring i backend (nøgle-understøttelse), som ikke er lavet endnu.
