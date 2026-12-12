# Jarvis – hukommelse

*12. december 2026. Teknikken bag (Postgres som sandhed, vektorindeks, forfremmelse og udløb) står i
`ARCHITECTURE.md` under "Hukommelse" og i `INTELLIGENCE.md`.*

## To lag

| Lag | Hvor | Hvad |
|---|---|---|
| Appens hukommelse | `lite/memkind.js`, synkroniseret med serveren | Det, du fortæller Jarvis i chatten; virker også uden server |
| Serverens hukommelse | `backend/app/memory/` (Postgres + vektorer) | Bruges af agenterne og rutinerne, også når appen er lukket |

## Hvert minde har

- **Type**: præference, fakta, projekt, beslutning, plan, person, opgave.
- **Sikkerhed**: *bekræftet* (du har sagt ja), *sagt* (du har nævnt det), *antaget* (Jarvis har sluttet det).
  Antagelser bruges forsigtigt og kan rettes eller slettes.
- **Kilde**: samtale, dokument, mail, rutine.
- **Udløb**: korttidsminder udløber efter 14 dage, medmindre de bruges ofte eller er vigtige.

## Regler

- Et nyt minde, der modsiger et gammelt, erstatter det (`superseded_by`) i stedet for at hobe sig op.
- Indhold fra nettet, mails og dokumenter bliver aldrig til *bekræftede* minder af sig selv.
- Hver bruger har sin egen hukommelse; agenter ser kun ejerens.
- Du kan se, rette og slette dine minder under Mere → Hukommelse.
