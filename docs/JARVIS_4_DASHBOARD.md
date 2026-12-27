# Siden Stabschef

`lite/stab.js` (rene funktioner og HTML), `lite/stab-ui.js` (side og knapper), `lite/stab.css`. Menu: Dig, Stabschef. Adresse: `#stab`.

| Fane | Indhold |
|---|---|
| Overblik | Lige nu (ét skridt, start og klaret med målt tid, ugens kapacitet), samlede sager, én ad gangen, det du venter på, et felt til større mål, "gør det klar på én gang", anbefalinger, vigtigst først og den første foldet ud. Hvad Jarvis arbejder på, og hvad der er klaret |
| Plan | Dagen eller ugen, vælg fra, læg i kalenderen, og en tidslinje for to uger |
| Slå op | Alt, der hænger sammen med et navn |
| Økonomi | Saldo, forfaldne, kommende og faste betalinger, prognose, saldoen 60 dage frem, "har jeg råd", forbrug og budget, firma |
| Hjem | Indkøb, faste pligter, rejser. Virker også uden login |
| Rapport | I dag, ugen, måneden |
| Færdigheder | Lær, prøv, slå til, ret |
| Regler | Autonomi og stilletid |

- Samme toner som "Din dag": rød haster, gul er vigtig, blå kan vente.
- "Arbejder på" viser rigtige opgaver fra opgavemotoren. Der er ingen pynt, der ligner aktivitet.
- Kortene i chatten bruger de samme knapper, og de virker også i gamle samtaler.
- Alt, der kommer fra mails og kalendere, bliver vist som tekst og aldrig som HTML (prøvet i `stab.test.js`).
- Mens siden er åben, opdateres uret hvert tiende sekund, agenternes arbejde hvert tiende sekund (kun når de arbejder) og "lige nu" hvert tredje minut. Er siden skjult, sker der ikke noget. Åbnes siden igen, vises det sidste med det samme.
- Forsiden: op til fire af de vigtigste anbefalinger er med i Din dag. Det, den viser i forvejen (regninger, fakturaer, opgaver), gentages ikke.
