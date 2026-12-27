# Færdigheder

**Forløb:** beskriv → udkast (AI'en foreslår, koden kontrollerer) → gem som kladde → prøv → slå til → kør på spørgsmål, som forslag eller af sig selv.

En færdighed har navn, version, trin, hændelse med betingelser, værktøjer, ind- og udfelter, kontrol og en note om, hvordan den fortrydes. En rettelse giver en ny version, som skal prøves igen. Gamle versioner kan hentes frem.

## Grænser, der håndhæves af koden

- Kun værktøjerne på listen kan bruges. Grænsen står i opgavens log og bruges i `orchestration/service.py: allowed_tools`. Den overlever genstart og nye forsøg.
- Værktøjer, der kan give arbejdet videre (`team_delegate`, `n8n_run`, `infra_run` og flere), kan ikke komme på listen.
- Den kan kun køre selv på niveau 2, og kun hvis alle dens værktøjer er ufarlige.
- Data fra en mail er pakket ind som andres tekst, og opgaven er mærket som ubetroet. **Derfor beder også en færdighed, der "kører selv", om dit ja, før den gemmer noget, når den er startet af en hændelse.** Det er den eksisterende regel for ubetroet indhold, og den er ikke lempet.
- Den samme mail starter aldrig en færdighed to gange. Mails fra før den blev slået til, tæller ikke.

En kørsel er først lykkedes, når kontrollen er bestået. Fejler mindst hver tredje kørsel, foreslår Jarvis, at du retter den. Den retter aldrig sig selv.
