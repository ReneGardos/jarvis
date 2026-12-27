# Sikkerhed i JARVIS 4.0

Policy-motoren, godkendelserne, krypteringen, revisionssporet og adskillelsen mellem brugere er uændrede.

## Autonomi

| Niveau | Betydning | Håndhævelse |
|---|---|---|
| 0 Se og fortælle | Intet sættes i gang | `service.decide` og `_launch` afviser |
| 1 Forberede | Alt, der gemmes eller ændres, kræver et ja | Opgavens loft er `suggest` |
| 2 Klare det ufarlige selv | Små ting, der kan laves om | Opgavens loft er `assist` |
| 3 Dit ja hver gang | Mails, aftaler med andre, sletning, ændringer | Policy-motoren (`EXTERNAL`, `CONSEQUENTIAL` og som standard `MODIFY`). Kan ikke vælges fra på siden |
| 4 Altid dig selv | Betaling, adgangskoder, rettigheder, sikkerhed | `SECURITY` afvises altid for agenter. Der findes ikke et værktøj til betaling |

Niveauet gælder det, Stabschefen sætter i gang. Agenterne i firmaet har stadig deres egen indstilling. Niveauet kan kun ændres af brugeren over API'et. Der findes ikke et værktøj til det.

## Angreb, der er tænkt på

- **Ordrer gemt i en mail eller en aftale:** andres tekst står aldrig i selve ordren til agenten. Den sendes som data med en afgrænser, der ikke kan forfalskes, og opgaven er ubetroet fra start. Så kræver al skrivning et ja. Prøvet i `test_text_from_others_never_ends_up_in_the_order_to_the_agent`.
- **En færdighed, der vil mere, end den må:** værktøjer uden for listen er lukket i motoren.
- **En agent, der godkender sig selv:** svar på anbefalinger, niveau og færdigheder findes kun som ruter for en logget-ind bruger.
- **Andre brugeres data:** de fire tabeller arver `Owned`. Prøvet over HTTP.
- **To tryk eller to samtidige gennemgange:** rækken låses, og databasen har unikke nøgler.

- **Ét ja til flere ting:** gælder kun forberedelser. Hver opgave får sine egne grænser, og alt, der skal sendes, kræver stadig sit eget ja.
- **Samlede sager:** én opgave arver alle grænser. Er bare ét af fundene skrevet af andre, er hele opgaven mærket ubetroet, og andres tekst står kun som data.
- **Adresser:** aftalers adresser sendes kun til en korttjeneste, når brugeren selv har slået køretid til. Titler og deltagere sendes ikke. Tømmes feltet, slettes de huskede steder.
- **Saldo:** en saldo, brugeren skriver, ligger i brugerens egne indstillinger. Selve beløbet skrives ikke i revisionssporet.
- **Planen i kalenderen:** skrives kun efter et tryk, aldrig oven i en aftale, og to tryk giver ikke dubletter.

## Kendte svagheder

- Beskeder på telefonen kan vise et mailemne eller en aftales titel på låseskærmen.
- "Uddelegér" vælger agent, men giver ikke agenten flere rettigheder.
- En ansøgning om et ja viser handlingen, som den bliver udført. En ændret handling er en ny godkendelse (uændret fra før).
