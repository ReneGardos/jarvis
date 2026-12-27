# Stabschefen

Stabschefen er den agent, der hedder `assistant` i koden. Den har fået et overblik og nye instrukser, så der ikke er to generelle agenter.

- **Værktøjer:** `personal_overview`, `context_lookup`, `finance_overview`, `personal_report`. De læser kun. Sekretæren og Direktøren har fået dem, de har brug for.
- **Uddelegering:** siger brugeren ja til en anbefaling, oprettes en opgave i den eksisterende opgavemotor hos den agent, der passer. Brugeren kan vælge en anden og skrive en besked med.
- **Lukkes appen,** starter hjerteslaget opgaven (`service.run_pending`).
- **To tryk giver én opgave.** En agent kan ikke svare på en anbefaling. Det kan kun brugeren.

## Sætninger, der ikke venter på AI (`lite/stab.js: vilStab`)

"Planlæg min dag" eller "min uge", "sæt mælk på indkøbslisten", "organisér mit liv", "hvad har jeg glemt", "hvem mangler jeg at svare", "gennemgå min økonomi", "find alle regninger, der forfalder denne måned", "hvad skal jeg nå denne uge", "vis alt om Nordic Kontor", "hver gang jeg får en regning fra Norlys, så …". Alt andet går til chatten som før, og AI'en kan selv vælge værktøjerne `stab_*`.
