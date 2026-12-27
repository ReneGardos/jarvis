"""JARVIS 4.0 – personlig intelligens: laget mellem data, der allerede findes (opgaver, regninger, firma, mail, kalender,
minder, agent-opgaver), og det, brugeren skal tage stilling til.

context.py   forbinder ting på tværs (person → firma → mail → tilbud → aftale → opgave) med kilde og sikkerhed
insights.py  finder pligter, risici og muligheder og begrunder dem
attention.py afgør, hvornår der må forstyrres, og hvad der er nyt siden sidst
finance.py   abonnementer, kommende betalinger og prognose
reports.py   dags-, uge- og månedsrapport
skills.py    færdigheder: lært fremgangsmåde med versioner, prøve og tilladelser
service.py   det eneste sted, der rører databasen og nettet

Alt andet end service.py er rene funktioner uden database, net og AI.
"""
