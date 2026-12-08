# Jarvis' stemme – naturlig menneskestemme

Jarvis kan tale med tre slags stemmer:

| Stemme | Lyder som | Kræver |
|---|---|---|
| **Naturlig stemme – ElevenLabs** | Det mest menneskelige: vejrtrækning, tonefald, betoning | `ELEVENLABS_API_KEY` (gratis: ca. 10.000 tegn/md, betalt fra ca. 5 $/md) |
| **Naturlig stemme – Microsoft Azure** | Rigtige danske neurale stemmer (Jeppe, Christel) + flersprogede (Andrew, Ava) | `AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION` (gratis F0: 500.000 tegn/md) |
| **Din egen stemme – VoiceStudio på din sky-server (gratis, open source)** | Din egen stemme, klonet ud fra 20 sekunders oplæsning. OmniVoice-modellen, trænet på bl.a. ca. 1.700 timers dansk | Egen AI-server (Indstillinger → Egen AI-server) med mindst 16 GB RAM. Stemmen slås automatisk til på nye servere |
| **Røst på din Mac (gratis, open source)** | Dansk menneskestemme fra Alexandra Instituttet; kan lyde som en stemme, du vælger | Jarvis til Mac + `./install.sh --roest` (se `mac/README.md`) |
| Google Gemini | Naturlig, men kræver betaling slået til | `GEMINI_KEY` med betaling |
| Jarvis' egen stemme | Piper "talesyntese" på enheden – tydelig, men syntetisk | Intet (virker uden net) |

Har serveren en nøgle til ElevenLabs eller Azure, bruger Jarvis **automatisk** den naturlige stemme. Uden net (eller hvis kvoten er brugt) skifter den selv til sin egen stemme på enheden.

Den naturlige stemme taler **mens svaret skrives**: første sætning hentes med det samme, og næste sætning hentes, mens den forrige spilles.

## Sådan slås den til (anbefalet: Microsoft Azure – gratis og rigtigt dansk)

1. Gå til <https://portal.azure.com> → **Opret en ressource** → søg "Speech" → **Speech service** → Opret.
2. Region: **North Europe** (eller West Europe). Prisniveau: **Free F0**.
3. Når den er oprettet: **Nøgler og slutpunkt** → kopiér **Nøgle 1** og **Placering/område** (fx `northeurope`).
4. Vercel → projektet **jarvis-ai** → Settings → Environment Variables:
   - `AZURE_SPEECH_KEY` = nøglen
   - `AZURE_SPEECH_REGION` = fx `northeurope`
5. Deploy `jarvis-ai` igen (api-mappen deployes med hånden).
6. I appen: Tale → Indstillinger og test → **Jarvis' stemme** → vælg "Naturlig stemme" eller en bestemt stemme → **Hør stemmen**.

## ElevenLabs (mest menneskelig)

1. Opret konto på <https://elevenlabs.io> → Profil → **API Keys** → opret en nøgle (rettighed: Text to Speech).
2. Vercel `jarvis-ai`: `ELEVENLABS_API_KEY` = nøglen.
3. Valgfrit:
   - `ELEVENLABS_VOICE_ID` = id på en stemme fra **Voice Library** (søg "Danish" – fx en dansk fortællerstemme) eller din egen klonede stemme. Den bliver så standard.
   - `ELEVENLABS_MODEL` = `eleven_flash_v2_5` for hurtigere svar og halvt tegnforbrug (standard er `eleven_multilingual_v2`, som lyder bedst på dansk).

Har begge nøgler, bruges ElevenLabs først og Azure som reserve, når ElevenLabs-kvoten er brugt.

## Tjek at det virker

- `GET https://<jarvis-ai>/api/tts` → viser hvilke stemmer serveren har (ingen nøgler, ingen lyd).
- `GET https://<jarvis-ai>/api/tts?probe` → laver "Hej" én gang og svarer med status (højst 4 gange i timen).

## Din egen stemme (VoiceStudio)

[VoiceStudio](https://github.com/debpalash/VoiceStudio) (AGPL-3.0) kører som en ekstra tjeneste på din egen AI-server (`selfhost/`, profil `voice`).
Kun adgangsvagten (`selfhost/gate`) kan nå den – med din nøgle og kun fra Jarvis' adresser.

1. Har du ikke en egen AI-server: Jarvis → Indstillinger → Egen AI-server → **Opret sky-server** (fx Hetzner, mindst 16 GB RAM).
   Stemmen slås til af sig selv. Første gang hentes ca. 2,4 GB.
2. Har du allerede en server: kør `cd /opt/jarvis && git pull && cd selfhost && ./install.sh --domain <din-adresse> --voice`.
3. I appen: Tale → Indstillinger og test → **Klon min stemme** → læs teksten højt (ca. 20 sek.) → stop. Stemmen bruges straks.

Stemmen kaldes direkte fra appen til din server (`/v1/voice/speech`), ikke gennem Vercel. Uden grafikkort (CPU) tager
en sætning nogle sekunder – Jarvis henter næste sætning, mens den forrige spilles. Med et NVIDIA-kort er den langt hurtigere.
Klon kun din egen stemme eller en, du har lov til at bruge.

## Alt samlet: Indstillinger → Stemme og telefon

Øverst i Indstillinger (og via "Stemmer, kloning og opkald" på tale-siden, eller Mere → Tale og stemme):

1. **Når Jarvis taler med dig** – Jarvis' egen stemme. Den bliver aldrig din klon af sig selv; vil du høre Jarvis med en klonet stemme, vælger du den her.
2. **Stemmer** – dit bibliotek. "Klon en stemme" optager ca. 20 sekunders dansk tekst og gemmer stemmen de steder, der kan bruge den:
   din egen server (VoiceStudio – Jarvis kan tale med den) og Bland (opkald).
3. **Når Jarvis ringer op for dig** – opkaldsstemme (fx din klon) og dit eget nummer.

## Opkald (Bland)

- Forbind Bland under Forbindelser (API-nøgle fra app.bland.ai). Opkald koster pr. minut hos Bland.
- Dit eget nummer: køb et hos Bland eller læg dit eget ind via Twilio hos Bland, og skriv det under "Dit nummer". Tomt = Blands nummer.
- I chatten: "ring til Restaurant X på 33 44 55 66 og bestil bord til 4 fredag kl. 19". Jarvis viser nummer, opgave, stemme og
  første sætning – intet ringes op uden dit ja. Når opkaldet er slut, får du besked med et kort resumé.
- Faste rammer: Jarvis siger altid først, at det er din AI-assistent, der ringer (EU's AI-forordning art. 50 – folk skal vide, at de taler
  med en AI). Højst 20 opkald om dagen og 10 minutter pr. opkald. Ingen masseopkald. Ingen CPR-, kort- eller MitID-oplysninger.
- Server: `backend/app/api/routes/phone.py` (`/api/phone/status|settings|clone|call|calls/{id}`), `backend/app/services/phone.py`.
