# SUCCESS MARKETING – implementeringsplan og arkitektur

## Princip

SUCCESS MARKETING er et modul i JARVIS, ikke et system ved siden af. Agenter, planer, modeller, godkendelser, rutiner, notifikationer
og audit er JARVIS' egne. Nyt er: virksomheden som begreb, marketingdata og de regler, der gælder for dem.

```
Du → JARVIS (chat/tale) ─┐
Du → SUCCESS MARKETING ──┴→ /api/marketing → Marketing Director (JARVIS-plan)
                                               ├→ specialister (JARVIS-opgaver, bundet til én virksomhed)
                                               ├→ kvalitetskontrol → rettelser
                                               └→ kladder → godkendelse → udgivelse via officielle API'er
Automation Center → dagsplan pr. virksomhed ───┘
```

## Tekniske beslutninger

| Nr. | Beslutning | Hvorfor |
|---|---|---|
| SM-1 | Virksomhedsisolation i databaselaget (`marketing/scope.py`), som brugerisolationen | En glemt betingelse kan ikke lække data mellem virksomheder |
| SM-2 | En opgave er bundet til én virksomhed af serveren (`mk_tasks`). Modellen kan ikke vælge en anden | Et forkert eller manipuleret svar kan ikke krydse grænsen |
| SM-3 | De 15 medarbejdere er almindelige JARVIS-agenter med `mk_`-værktøjer | Ingen parallel agentmotor |
| SM-4 | Direktøren er JARVIS' planmotor med marketingagenter og op til 10 trin | Genbruger kvalitetskontrol, nyt forsøg og genoptagelse |
| SM-5 | Personlig hukommelse kommer ikke med i marketingopgaver; hver virksomhed har sin egen viden | Hukommelsen er fælles for brugeren og kunne blande virksomheder |
| SM-6 | Konti pr. virksomhed uden reserveløsning til brugerens fælles konto | Hellere en tydelig fejl end et opslag på forkert side |
| SM-7 | Penge kræver altid godkendelse, også på niveau 3. Lofter tjekkes igen ved udførelsen | Oplæggets krav |
| SM-8 | Tal uden kilde vises som "ingen data", aldrig som 0 | Ingen pyntede nøgletal |
| SM-9 | E-mail kun til kontakter med dokumenteret samtykke, én ad gangen og med afmeldingslink | Markedsføringsloven § 10 |
| SM-10 | Kun tilføjende databaseændringer (migration 0020) | Kan rulles tilbage ved at udgive den gamle kode |

## Autonominiveauer

| | Kladder og analyser | Opslag | Nyhedsbrev | Annoncer og budget |
|---|---|---|---|---|
| 1 Manuel | Når du beder om det | Godkendes | Godkendes | Godkendes |
| 2 Semi-autonom | Selv, også efter dagsplanen | Godkendes, medmindre kanalen er frigivet | Godkendes | Godkendes |
| 3 Autonom | Selv | Selv, når kvalitetskontrollen er bestået og kanalen er frigivet | Selv, hvis frigivet | Godkendes altid |

Nødstoppet gælder øjeblikkeligt for én virksomhed eller for alle, og det tjekkes igen lige før noget sendes ud.

## Faser

| Fase | Indhold | Færdig når |
|---|---|---|
| 2 Kerne | Tabeller, isolation, ruter | Test viser, at hverken brugere eller virksomheder kan se hinandens data |
| 3 Direktør | Planer med specialister og kvalitetskontrol | En opgave deles, køres og samles med en testmodel |
| 4 Medarbejdere | 15 agenter med værktøjer og rettigheder | En agent afvises uden for sine rettigheder |
| 5 Virksomheder | Profiler, genkendelse i tekst, oprettelse via chat | Uklar virksomhed giver et spørgsmål, ikke et gæt |
| 6 Sociale medier | Konti pr. virksomhed, kalender, udgivelse, kommentarer | Ingen dubletter; forkert konto er umulig |
| 7 SEO/Google | Gennemgang af flere sider, søgeord, schema, plan | Prioriteret plan ud fra rigtige fund |
| 8 Kreativt | Mediebibliotek med metadata og versioner | Hvert aktiv har virksomhed, model, prompt og status |
| 9 Leads/CRM | Virksomheder, kontakter, pipeline, aktiviteter; e-mail med samtykke | Uden samtykke kan intet sendes |
| 10 Annoncer | Meta, Google og LinkedIn; lofter | Et beløb over loftet kan ikke startes |
| 11 Kampagner | De ti trin | Flere kampagner kan køre samtidig |
| 12 Analyse | Nøgletal, sammenligning, forklaring | Manglende data vises som manglende |
| 13 Dagsplan | Ni tider i Automation Center | Samme tid køres aldrig to gange samme dag |
| 14 Sikkerhed | Niveauer, nødstop, audit, gennemgang | Alle grænser har en test |
| 15 Samling | Brugerflade, chat, dokumentation, pull request | Hele testpakken består |

## Udgifter

Selve AI-driften bygger på de gratis modeller, JARVIS allerede bruger: 0 kr. om måneden inden for deres daglige grænser.
Annoncekroner, eventuel betalt hosting og betalte API'er er adskilt og bruges aldrig uden din godkendelse.

## Udgivelse

Alt udvikles på en gren og lægges i en pull request. Når den flettes ind i `main`, udgives appen og backend automatisk. Det sker kun efter dit ja.
