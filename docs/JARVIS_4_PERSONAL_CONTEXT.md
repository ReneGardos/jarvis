# Kontekstgrafen

`context.py` bygger grafen, hver gang der spørges, og gemmer den ikke. Så kan den ikke blive forældet, og noget, du sletter, er også væk her.

- **Ting:** kunder, medarbejdere, leads, fakturaer, tilbud, vagter, regninger, kreditorer, opgaver, projekter, mails, aftaler, ansøgninger og minder.
- **Sikre forbindelser:** id'er i dine egne data, og en mailadresse, der passer præcist.
- **Sluttede forbindelser:** et navn i en overskrift, eller samme mail-domæne. De er mærket, og du kan trykke "Hører ikke til". Det gælder så alle steder.
- **Korte enkeltnavne** ("Mia", "Holm") og fælles domæner (gmail.com) giver aldrig en forbindelse.
- **Et gæt** erstatter aldrig noget sikkert. En antagelse i hukommelsen er stadig en antagelse her.

Minder har i forvejen søgning på betydning, udløb, dubletkontrol og rettelser (`JARVIS_MEMORY.md`). Qdrant er ikke taget i brug til det her, fordi grafen er lille nok til at blive regnet i hukommelsen.
