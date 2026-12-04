# Roadmap – JARVIS 3.0

Rækkefølgen følger afhængighederne: fundamentet (konti og isolation) skal være på plads, før moduler der gemmer brugerdata bygges ovenpå. Hvert trin er først færdigt, når verifikationskriteriet er opfyldt i CI eller i den kørende app.

| # | Trin | Afhænger af | Risiko | Verifikation |
|---|---|---|---|---|
| 1 | **Audit, backup, docs** | — | — | `backup/pre-jarvis-3.0` findes på GitHub; AUDIT/ROADMAP/STATUS/ARCHITECTURE/TECHNOLOGY-DECISIONS skrevet ✅ |
| 2a | **Multi-tenant datalag**: `Owned`-mixin, `user_id` på alle brugerdata, automatisk scoping, roller, organisationer, assistent-identitet, idempotent migrering | 1 | Høj (rører alle tabeller) | Cross-tenant-tests i CI mod rigtig Postgres: bruger A kan aldrig læse, ændre eller slette B's data – heller ikke via id-gæt |
| 2b | **Konti**: registrering, e-mailbekræftelse (eller admin-godkendelse uden SMTP), login, nulstilling, sessioner, sletning af konto, admin-roller | 2a | Høj | API-tests af hele flowet; brute force begrænset; tokens engangsbrug og med udløb |
| 2c | **Cloud-drift**: Neon-database, Vercel-projekt for backend, migrering, miljøvariabler | 2a, 2b | Mellem (kolde starter, pooling) | `/api/health` grøn i produktion; registrering og login virker fra appen |
| 3 | **Dashboard + design**: separat kommandocentral med widgets fra rigtige data, tomme tilstande, tilpasning gemt pr. bruger | 2c, reference-billede fra René | Mellem | Browser-E2E: widgets viser kun rigtige tal; layout gemmes og genindlæses |
| 4 | **Core-orkestrering i backend**: persistent tilstandsmaskine, agent-registry i DB med grænser og metrikker, uafhængig QA-review | 2a | Høj | Tests: tilstandsovergange, timeout, retry, annullering, genoptagelse efter genstart |
| 5 | **Hukommelse og viden**: kategorier, dedup, udløb, godkendelse, Memory Manager, dokumenter pr. bruger | 2a, 4 | Mellem | Tests af udtræk/dedup/isolation; E2E i Memory Manager |
| 6 | **Udvikling og computerstyring**: sandkasse-workspace pr. bruger, browser-agent i drift, QA-agent | 4 | Høj (sikkerhed) | Browsertests, sandkasse-udbrudstests, godkendelse før handlinger |
| 7 | **CAD**: redigerbar 2D-editor (lag, snap, mål, fortryd), GLTF/STEP/PDF, flere beregnere, BR18-kilder med revisionsdato | — | Mellem | Eksport-validatorer + round-trip-tests |
| 8 | **Business, sociale medier, SEO, medie-studie** | 2c, 4 | Høj (eksterne API'er, OAuth) | Kun rigtige data fra forbundne konti; publicering kræver godkendelse |
| 9 | **Stemme, kalender, notifikationer, automationer** | 2c, 4 | Mellem | Automationer overlever genstart; påmindelser leveres |
| 10 | **Sikkerhed og produktion**: fuld testkørsel, afhængighedsscanning, backup/gendannelse, ydelse | alle | — | Produktionsklar-tjekliste i STATUS.md |

## Kræver Renés handling
- Reference-billede til dashboardet (upload direkte; delingslinket kan ikke hentes).
- Rotér Groq-nøglen og læg den nye i både `jarvis-ai` og backend-projektet.
- Til e-mailbekræftelse: SMTP-oplysninger eller en mailtjeneste. Uden den godkender en admin nye konti manuelt.
- Til trin 8: OAuth-apps hos Meta, LinkedIn, Google m.fl.
