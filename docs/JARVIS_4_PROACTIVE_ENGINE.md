# Den proaktive motor

## Hvad den finder (`insights.py`)

| Slags | Regel | Art |
|---|---|---|
| Ubesvaret mail | 2 til 21 dage gammel, fra en, du kender, eller med et spørgsmål | Fakta i Gmail, ellers sluttet |
| Aftaler på samme tid | Overlap i de næste 14 dage | Fakta |
| Kort transport | Under 30 minutter mellem to forskellige steder | Forudsigelse |
| Forbered et møde | Aftale inden for 48 timer med en, der ligger noget åbent på | Sluttet |
| Regninger | Forfaldne, mulige dubletter, faste, der er steget mindst 10 %, faste, der plejer at komme nu | Blandet |
| Firma | Forfaldne fakturaer, tilbud uden svar i 7 dage, kunder uden besøg i 45 dage | Blandet |
| Ansøgninger, opgaver, agenter | Venter på dig, mere end tre dage over tiden, fejlet, uden svar i et døgn | Fakta |
| Færdigheder | Noget passer til en færdighed, eller den fejler tit | Fakta |

Hver anbefaling har fund, grund, forslag, gevinst, kilder, og om noget kræver et ekstra ja.

## Det samme meldes ikke to gange (`attention.py`)

En sag har en fast nøgle og et aftryk af situationen. Uændret aftryk betyder ingen ny besked, også efter "nej tak". Ændrer sagen sig, kommer den igen. En kilde, der ikke svarer, lukker aldrig en sag, og den nævnes ved navn.

## Beskeder

- **Med det samme:** aftaler på samme tid, dobbelte regninger, møder, der skal forberedes, fejlede opgaver og gamle godkendelser. Højst fire om dagen.
- **I morgenbriefen:** én sætning om resten.
- **Stilletid:** kl. 22 til 6 som standard. Opgaver og aftaler med klokkeslæt ringer stadig.

## Hjerteslaget

`tick()` gennemgår hver bruger højst en gang i timen. Det kræver, at noget kalder `/api/cron/tick`. GitHubs ur springer mange slag over. En gratis løsning er cron-job.org hvert 5. til 15. minut med `Authorization: Bearer <CRON_SECRET>`. Uden den gennemgår Jarvis stadig, når siden åbnes.
