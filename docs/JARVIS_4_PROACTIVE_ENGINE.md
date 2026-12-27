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
| Dokumenter | Udløb, opsigelse, fornyelse, betaling eller svarfrist inden for 45 dage, med citat | Fakta, beregnet opsigelse er sluttet |
| Hjem | En fast pligt er moden, eller en rejse inden for 7 dage mangler noget | Fakta |
| Færdigheder | Noget passer til en færdighed, eller den fejler tit | Fakta |

Hver anbefaling har fund, grund, forslag, gevinst, kilder, og om noget kræver et ekstra ja.

## Det samme meldes ikke to gange (`attention.py`)

En sag har en fast nøgle og et aftryk af situationen. Uændret aftryk betyder ingen ny besked, også efter "nej tak". Ændrer sagen sig, kommer den igen. En kilde, der ikke svarer, lukker aldrig en sag, og den nævnes ved navn.

## Den lærer af svarene (`learning.py`)

Tre gange nej tak til samme slags, og mindst tre gange så mange nej som ja, flytter den ned. Seks nej uden et eneste ja skjuler den. Det, der haster, bliver aldrig skjult, og det gør pligter med penge eller frister heller ikke. Kun rækkefølgen kan læres, aldrig rettigheder. "Glem mine svar" under Regler begynder forfra.

## Planlæggeren (`planner.py`)

Mest presserende opgave først, i det første hul, der er stort nok. Aftaler flyttes aldrig. Der holdes tid til transport, frokost og pause efter halvanden time. Opgaver over to timer kan deles. Mangler varigheden, bruges 45 minutter, og det bliver sagt. Skriv fx "30 min" i titlen. Det, der ikke er plads til, vises. Før noget skrives i kalenderen, læses den igen, og passer planen ikke længere, skrives der ikke noget.

## Beskeder

- **Med det samme:** aftaler på samme tid, dobbelte regninger, møder, der skal forberedes, fejlede opgaver og gamle godkendelser. Højst fire om dagen.
- **I morgenbriefen:** én sætning om resten.
- **Stilletid:** kl. 22 til 6 som standard. Opgaver og aftaler med klokkeslæt ringer stadig.

## Hjerteslaget

`tick()` gennemgår hver bruger højst en gang i timen. Det kræver, at noget kalder `/api/cron/tick`. GitHubs ur springer mange slag over. En gratis løsning er cron-job.org hvert 5. til 15. minut med `Authorization: Bearer <CRON_SECRET>`. Uden den gennemgår Jarvis stadig, når siden åbnes.
