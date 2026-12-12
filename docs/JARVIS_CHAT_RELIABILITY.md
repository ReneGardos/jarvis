# Chat-pålidelighed

*11. december 2026.*

## Årsagen til de gentagne chat-fejl

Fundet ved gennemgang af `api/chat.js`, `lite/core.js` (`hostedGenerate`) og statusnoterne – ikke ved gæt:

1. **Lofter hos én udbyder.** Chatten havde kun Groq, plus Gemini som eneste reserve og kun for tekst (om `GEMINI_KEY` er sat på serveren, kan ikke ses herfra). Groqs gratis plan
   giver 8.000 tokens i minuttet og 200.000 i døgnet pr. model. Når alle fem modeller i kæden var brugt, kom "AI'en er travl".
   PR #80 sænkede forbruget; årsagen blev stående.
2. **Afbrudte svar blev kaldt færdige.** Røg forbindelsen til udbyderen midt i et svar, sendte serveren både en fejl *og* `done`.
3. **Ingen ny chance for et svar, der døde før første ord.** Serveren gav op, og appen måtte starte forfra efter sin egen pause.
4. **Ingen tidsgrænse mod udbyderen.** En udbyder, der ikke svarede, holdt forespørgslen i 45 sekunder.

## Hvad der er ændret

| Fejl | Rettelse | Test |
|---|---|---|
| Lofter hos én udbyder | Flere gratis udbydere bag samme gateway; loft hos én → næste, hele samtalen følger med | `skift: Groq har nået loftet …` |
| Dagsloft | Lange ventetider (timer) forstås og huskes; næste besked går direkte til en ledig udbyder | `skift: dagsloft …` |
| Afbrudt før første ord | Stille skift til næste model; teksten kommer én gang | `stream: svaret dør FØR …` |
| Afbrudt efter tekst | Fejl til appen, aldrig `done`, strømmen lukkes altid | `stream: svaret dør EFTER …` |
| Tomt svar uden afslutning | Regnes som afbrudt | `stream: tomt svar …` |
| Udbyder svarer ikke | 20 sek. loft, derefter næste | (tidsgrænsen selv er ikke testet med et rigtigt hæng) |
| Ugyldig nøgle | Hele udbyderen springes over | `skift: ugyldig nøgle …` |
| Samtidige brugere | 25 samtidige kald, hver får præcis ét svar | `helbred: mange brugere …` |

Det, der fandtes i forvejen og er bevaret: appen prøver selv igen op til to gange ved netværksfejl, travl server og 5xx (kun hvis intet
er nået frem), vagthund på 45 sekunder, Stop-knap, Prøv igen på fejlede beskeder, egen AI-server som første valg eller reserve.

## Genindlæsning midt i et svar (app v206)

Før: blev appen lukket eller genindlæst, mens Jarvis svarede, stod der bagefter en tom svarboble uden forklaring og uden knap, og
alt, der var skrevet indtil da, var væk (teksten blev først gemt, når svaret var færdigt).

Nu (`lite/chat-recover.js`):

- Ved afsendelse sættes et mærke på enheden. Ved næste start får det afbrudte svar en tydelig tilstand: **"Svaret blev afbrudt, før det
  nåede frem. Din besked er gemt."** med Prøv igen.
- Mens svaret streames, gemmes det skrevne lokalt hvert 2. sekund. Efter en genindlæsning står teksten der stadig med **Fortsæt**,
  som forlænger samme svar.
- Uafsluttede svar i andre samtaler røres først, når de er over 10 minutter gamle – en anden enhed kan stadig være ved at skrive.
- Mellemresultater gemmes kun på enheden og sendes ikke til de andre enheder, før svaret er færdigt.

Tests: `lite/tests/chatrecover.test.js` (8) og browsertesten `lite/tests/chatreload_ui.py` (telefon + computer: genindlæs → Prøv igen
virker uden dobbelt besked; genindlæs med delvist svar → Fortsæt forlænger samme svar).

## Chat på serveren – "server først" (12/12, app v236)

- **Request-id:** hver besked får et id (`lite/chat-turns.js` `newRid`), som gemmes på brugerens besked (`rid`).
- **Gemt før modelkald:** appen sender `POST /api/chat/turns {request_id, conv_id, text}`, før gatewayen kaldes. Det sker i
  baggrunden, så chatten ikke venter på serveren (René bad om hurtig chat); kaldet afsendes dog før modelkaldet.
- **Idempotens på serveren:** samme request-id to gange giver samme række (`duplicate: true`), også ved to samtidige kald
  (unik nøgle pr. bruger, `uq_chat_turn_request`). Tabellen `chat_turns` (migration 0016, kun tilføjende).
- **Mellemtilstand:** mens svaret skrives, sendes teksten højst hvert 4. sekund (`PATCH`, status `streaming`); den må kun
  vokse, og et afsluttet svar åbnes ikke igen af en forsinket melding. Til sidst `done` / `error` / `stopped` med model og fejl.
- **Genoptagelse:** ved start henter appen `GET /api/chat/turns/open`. Har serveren mere af et svar end enheden (fx skrevet på
  en anden enhed, der blev lukket), og har serveren ikke hørt fra det i 2 minutter, overtages teksten og markeres afkortet →
  **Fortsæt** (`applyServerTurns`).
- **Serveren nede:** alt fejler stille; chatten virker som før (testet).

Tests: `lite/tests/chatturns.test.js` (4), `backend/tests/test_chat_turns_api.py` (Postgres), browsertesten
`lite/tests/chatturns_ui.py` (rækkefølgen server → AI, færdigt svar meldt, genoptag fra anden enhed, server nede).

## Hvad der stadig ikke er lavet

- Selve modelkaldet går stadig fra appen til gatewayen (`api/`). Lukkes appen midt i et svar, skriver serveren ikke svaret
  færdigt af sig selv – det kræver, at gatewayen eller backenden kører modelkaldet og gemmer det (en altid-tændt arbejder
  eller lange Vercel-kald). Brugeren trykker Fortsæt.
- Gamle rækker i `chat_turns` ryddes endnu ikke op automatisk.
- "Hundredvis af forespørgsler i træk" er kun testet mod en efterlignet udbyder, ikke mod de rigtige.
