"""JARVIS Intelligence Engine: søgning på tværs af mange lovlige kilder, kildekontrol, research-agent og vidensbase.

Moduler:
- sources.py      fælles kildeformat, normalisering, dubletter og pålidelighed (rene funktioner)
- providers.py    de enkelte datakilder (web, viden, arkiver, forskning, OSINT, GitHub, Ahmia)
- safety.py       filtre, sikker hentning af originalkilder, blok-/tilladelseslister
- orchestrator.py vælger kilder, søger parallelt, fjerner dubletter
- verify.py       verifikationsstatus og tillid pr. kilde og pr. påstand
- research.py     JARVIS DEEP RESEARCH AGENT (fire dybder, grænser for tid/kald/kilder)
- graph.py        udtræk af entiteter og relationer (bekræftet vs. udledt)
- store.py        vidensbase i Postgres: rapporter, dokumenter, graf, opbevaringstid
"""
