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

## Hvad der IKKE er lavet endnu

Specifikationens fulde beskedforløb (request-id, brugerens besked gemt på serveren før modellen kaldes, mellemtilstand, idempotens på
serveren) kræver, at chatten flyttes fra "enhed + synkronisering" til "server først". Det er et større skridt og står som næste punkt i
køreplanen. I dag:

- Samtaler gemmes på enheden (IndexedDB) med det samme og synkroniseres til serveren. En genindlæsning sletter ikke beskeder.
- Der er intet request-id; dobbelt afsendelse forhindres i appen (én forespørgsel ad gangen), ikke på serveren.
- Et svar, der blev afbrudt efter første tekst, genoptages ikke automatisk – brugeren trykker Prøv igen.
- "Hundredvis af forespørgsler i træk" er kun testet mod en efterlignet udbyder, ikke mod de rigtige.
