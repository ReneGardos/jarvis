# SUCCESS MARKETING – teknisk audit af JARVIS (fase 1)

Dato: 25. december 2026 · Udgangspunkt: `main` på 92d5e5d (app v389) · Backup: `backup/pre-success-marketing`

Auditten bygger på læsning af koden og på de eksisterende tests kørt før første ændring:
appen 1338, gatewayen 83 og backend 580 mod rigtig Postgres. Alle bestod.
Browsertestene (`lite/tests/*_ui.py`), `mac/tests` og `selfhost` blev ikke kørt som en del af udgangspunktet.

## 1. Sådan er JARVIS bygget

| Del | Teknik | Kører hvor |
|---|---|---|
| `lite/` | Appen: almindelige JavaScript-moduler, installerbar webapp | GitHub Pages (udgives automatisk fra `main`) |
| `api/` | Chat-gateway: Groq → Gemini → Mistral, med en spærre mod betalte modeller | Vercel |
| `backend/` | FastAPI, SQLAlchemy, Alembic | Vercel + Neon Postgres, eller egen server med Docker |
| `mac/` | Hjælper til computer, medier og apparater | Din Mac |
| Hjerteslag | `/api/cron/tick`, kaldt af GitHub Actions hvert 15. minut og af appen, når den er åben | GitHub/Vercel |

## 2. Navnene i oplægget – og hvad der findes i koden

| Oplægget | Findes? | I koden |
|---|---|---|
| JARVIS Core, AI Orchestrator | Ja | `agents/runtime.py`, `orchestration/plan.py`, `orchestration/plans.py` |
| Multi-Agent System, Agent Registry | Ja | `agents/definitions.py`, `custom_agents`, `services/teamwork.py` |
| Model Manager | Ja | `llm/registry.py`, `router.py`, `failover.py`, `costpolicy.py` |
| Long-Term Memory | Ja, men kun pr. bruger | `memory/service.py` (Postgres; Qdrant kun på egen server) |
| Knowledge Engine | Ja, under navnet Intelligence | `intel/*`, inkl. CVR-opslag |
| Automation Center | Ja | `services/automation.py` |
| Notification Center | Ja | `services/notify.py` |
| Image and Video Studio | Delvist: flere værktøjer i appen, ikke ét studio | `lite/imagegen.js`, `grafik*.js`, `infra/engines/media.py` |
| Business Command Center | **Nej, ikke under det navn** | Nærmest: `lite/company-ui.js` og `lite/firms.js` |
| API Gateway | Delvist: kun til chatmodeller | `api/` |
| Central media storage | **Nej** | Billeder ligger i browseren, video på Mac'ens disk |
| Event-driven communication | Delvist: opgaver vækker planer, ingen fælles hændelsesbus | `plans.on_child_finished`, `company.signals` |
| Background workers | Delvist: hjerteslag i skyen, rigtig arbejder kun på egen server/Mac | `infra/`, `docker-compose.yml` |

## 3. Det, der kan genbruges direkte

* **Opgaver og planer.** Trin med afhængigheder, uafhængig kvalitetskontrol, én rettelsesrunde, nyt forsøg, pause, annullering
  og genoptagelse efter nedbrud. Et trin kan aldrig startes to gange.
* **Isolation mellem brugere.** Håndhæves i databaselaget (`db/tenant.py`), ikke kun i ruterne.
* **Policy, godkendelser og audit.** `core/policy.py`, `approvals`, `services/audit.py`.
* **Publicering uden dubletter.** `social_publications` er unik pr. opslag og platform. Uvisse svar gentages aldrig automatisk.
* **Google.** Search Console og GA4 hentes ind i `google_properties`.
* **Mail.** `services/email_service.py` er den eneste vej ud, og den kræver en godkendelse.
* **Krypterede nøgler.** Forbindelser gemmes krypteret pr. bruger.

## 4. Mangler, der skulle løses

1. **Virksomheder blandes.** Der kunne kun være én Facebook-, Instagram- og LinkedIn-konto pr. bruger, og et opslags virksomhed
   var fri tekst. Et opslag for Nordical Media ville ramme Success Cleanings side.
2. **Ingen virksomhed på serveren.** Firmaer fandtes kun i appen. Hukommelse og tavle er fælles for hele brugeren.
3. **Ingen kampagner, CRM, leads, samtykkelister, annoncer eller nøgletal** i databasen.
4. **Planer er for små.** Højst 6 trin og 12 faste agenter; en marketingkampagne kræver flere.
5. **Ingen annonce-API'er.** `lite/ads.js` hjælper med tekster, men taler ikke med Meta, Google eller LinkedIn Ads.
6. **SEO-audit dækker én side ad gangen.** Ingen gennemgang af et helt site.
7. **Ingen kommentar- eller følgerovervågning.**
8. **Intet nødstop** for det udadrettede arbejde.

## 5. Begrænsninger udefra, som kode ikke kan fjerne

* **Meta:** kræver side-token og for andre end dig selv App Review.
* **LinkedIn:** API'et kan udgive opslag, men ikke LinkedIn-artikler. Artikler leveres færdige til indsættelse. Annoncer kræver
  adgang til LinkedIns Marketing-program.
* **Google Business Profile** og **Google Ads** kræver Googles godkendelse (henholdsvis Cloud-projekt og developer token).
* **Klokkeslæt:** i skyen slår hjertet ca. hvert 15. minut og nogle gange sjældnere. "08:00" betyder "første hjerteslag efter 08:00".
* **Video:** rendering kræver Mac'en eller egen server.
* **Leads:** kontaktpersoner hentes ikke automatisk i mængder. Reklamebeskyttelse og markedsføringsloven § 10 sætter grænsen.
