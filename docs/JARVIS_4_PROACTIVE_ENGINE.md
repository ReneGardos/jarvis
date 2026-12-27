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

## Kapacitet, saldo og det, man venter på

- `uge_presset`: arbejdet med frist holdes op mod den ledige tid dag for dag i to uger (`planner.capacity`). Der regnes uden pauser, så advarslen er forsigtig.
- `saldo_lav`: kun ud fra en saldo, brugeren selv har skrevet for højst 14 dage siden. Bankens saldo hentes ikke i baggrunden, fordi bankerne tillader få opslag.
- `venter_svar`: brugeren har skrevet, at han venter på nogen. Kommer der en mail fra et navn, der passer, siges det (sluttet). Ellers foreslås en opfølgning på dagen.

## Lige nu og sager

`focus.py` vælger én ting ud fra frist, vigtighed, om nogen venter, penge og tiden til næste aftale. Uden for arbejdstiden vises kun det, der ikke kan vente. `cases.py` samler fund om samme kunde, lead eller ansøgning, men kun over sikre forbindelser. Et navn i en tekst er et gæt og samler ikke.

## Når ugen ikke går op, og når dagen slutter

`planner.rebalance` prøver flytninger af, det mindst vigtige først, og regner kapaciteten igennem efter hver. Kun en flytning, der hjælper, foreslås. Intet flyttes uden et tryk. `planner.closing` finder en dag med plads til det, der ikke blev nået.

`planner.peak_of` finder de tre timer, hvor de lange opgaver plejer at blive lavet. Det kræver mindst otte målte, og at halvdelen ligger der. Ellers foretrækkes formiddagen.

## Familiens uge og nye udgaver af dokumenter

`family.py` gør en fast ugentlig aktivitet til aftaler. Kun når brugeren selv kører, er tiden optaget i planen, i advarslerne og når planen lægges i kalenderen. Der skrives ikke noget i den rigtige kalender.

`versions.py` finder to udgaver på navnet og på, at mindst 40 % af linjerne i den korteste er ens. En ny udgave fra den seneste måned giver en anbefaling med beløb og datoer først. Scannede sider uden tekst kan ikke sammenlignes.

## Køretid

Slået fra, til brugeren skriver, hvor han kører fra. Først da slås adresser fra kalenderen op hos den korttjeneste, Jarvis i forvejen bruger (`property.geocode`). Hvert sted slås op én gang, højst fire pr. gang. Tiden er et skøn fra luftlinjen (`places.py`), ikke en rute med trafik.

## Den lærer af svarene (`learning.py`)

Tre gange nej tak til samme slags, og mindst tre gange så mange nej som ja, flytter den ned. Seks nej uden et eneste ja skjuler den. Det, der haster, bliver aldrig skjult, og det gør pligter med penge eller frister heller ikke. Kun rækkefølgen kan læres, aldrig rettigheder. "Glem mine svar" under Regler begynder forfra.

## Planlæggeren (`planner.py`)

Mest presserende opgave først, i det første hul, der er stort nok. Aftaler flyttes aldrig. Der holdes tid til transport, frokost og pause efter halvanden time. Opgaver over to timer kan deles. Har mindst to lignende opgaver en målt eller valgt tid, bruges den. Ellers bruges 45 minutter, og det bliver sagt. Skriv fx "30 min" i titlen. Det, der ikke er plads til, vises, og kan en frist ikke nås, står det på opgaven. Det, der allerede står i kalenderen, planlægges ikke igen. Ting uden frist fylder højst tre fjerdedele af dagens ledige tid. Før noget skrives i kalenderen, læses den igen, og passer planen ikke længere, skrives der ikke noget.

## Beskeder

- **Med det samme:** aftaler på samme tid, dobbelte regninger, møder, der skal forberedes, fejlede opgaver og gamle godkendelser. Højst fire om dagen.
- **I morgenbriefen:** én sætning om resten.
- **Stilletid:** kl. 22 til 6 som standard. Opgaver og aftaler med klokkeslæt ringer stadig.

## Hjerteslaget

`tick()` gennemgår hver bruger højst en gang i timen. Det kræver, at noget kalder `/api/cron/tick`. GitHubs ur springer mange slag over. En gratis løsning er cron-job.org hvert 5. til 15. minut med `Authorization: Bearer <CRON_SECRET>`. Uden den gennemgår Jarvis stadig, når siden åbnes.
