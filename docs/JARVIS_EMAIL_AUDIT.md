# Global mail-gennemgang og -opgradering (afsnit 24)

*12. december 2026 · app v242 · gren `feat/global-email`*

Grundlag: afsnit 24 "Global Email Input & Integration Upgrade". Afsnit 1–23 (selve Mail Manager-specifikationen) blev ikke
sendt med; den eksisterende side **Mail** er derfor brugt som Mail Manager og bygget ud med den fælles mail-skriver.

## Resultat i korte træk

| Krav | Status |
|---|---|
| A. Fuld gennemgang | 72 filer nævner mail (75 før det gamle dashboard blev fjernet). Alle er gennemgået (tabellen nedenfor). Gennemgangen er gentaget automatisk i to tests. |
| B. Fælles komponenter | `lite/email-kit.js` (regler, rene funktioner) + `lite/email-ui.js` (felter, modtager-chips, mail-skriver). Login-felter får kun kontrol – ingen skriver, ingen forslag. |
| C. AI-integration | Agenter bruger den fælles tjeneste (alle konti, kladde + send). Kunder/medarbejdere/lejere/leads/jobsøgning/senest brugte er kontaktforslag. Opgaver med mailadresse → ✉. Kunde → ✉ og "mails med kunden". Kunders mail bruges af mail-skriveren. |
| D. Fælles mailtjeneste | `backend/app/services/email_service.py`: Gmail (API, tråd, fallback til kladde), Outlook/Microsoft 365 (Graph), IMAP/SMTP (hovedkonto + ekstra konti), flere konti, valg af afsender, kladder, bilag, fejl, leveringsstatus (`sent`/`draft`, message-id, link). |
| E. Eksisterende felter | Alle mailfelter fundet og opgraderet (tabellen). Formål bevaret. |
| F. Fælles godkendelse | Læse/analysere/kladde: tilladt. Sende/videresende/slette: kræver godkendelse. Én funktion (`check_basis`) afgør alt; den eneste vej til at sende (`deliver`) kalder den. |
| G. Automatisk verifikation | `backend/tests/test_email_service.py::test_second_scan_one_email_path` og `lite/tests/emailkit.test.js` ("anden gennemgang") fejler, hvis der dukker en ny afsendelsesvej eller et mailfelt uden fælles kontrol op. |
| H. Rapport | Denne fil. |

## Tilladelser (F)

Hvorfor en afsendelse er tilladt (`basis`) – alt andet afvises af serveren:

| basis | Hvem sætter den | Betyder |
|---|---|---|
| `user` | Appen, når du har trykket **Send** og **Ja, send** (eller Udfør + bekræft i chatten) | Direkte brugerhandling |
| `approval:<id>` | Serveren, når du godkender en agents forslag i Godkendelser | Godkendt agent-handling |
| `standing:agent_known_contacts` | Værktøjsrammen (aldrig modellen), når en agent i autonom tilstand skriver til kendte kontakter under dagsloftet – nu tjekkes også CC og BCC | Uændret regel, nu håndhævet ét sted |
| `standing:jobs` | Jobsøgningen, kun hvis du har slået "Send uden at spørge" til **på serveren** (`PUT /api/mail/permissions`) | Med dagsloft (højst 30) |

Appen kan ikke påberåbe sig `approval:` eller agent-tilladelsen; en agent-handling, der blot er "tilladt" (`policy:allow`),
kan ikke sende. Videresend og slet findes ikke som funktioner i Jarvis i dag; reglen for dem står klar i `ACTIONS`.

## Bevidste undtagelser (dokumenteret)

- **`backend/app/services/notify.py`** – Jarvis' *egen* systemafsender (serverens SMTP fra miljøet): kontobekræftelse,
  nulstilling af adgangskode og notifikationer til ejeren. Den sender ikke fra brugerens konti og er ikke en handling,
  brugeren eller en agent vælger, så den går ikke gennem godkendelse. Den bruger nu den fælles mailbygger (header-kontrol),
  og dens to dobbelte SMTP-funktioner er slået sammen.
- **`frontend/` (Next.js)** – det gamle dashboard er fjernet fra repoet (PR #187). Ingen mailfelter tilbage dér.
- **`lite/web-core.js`** – kontaktformularen *i de hjemmesider, Jarvis bygger til dig*. Den hører til den udgivne side, ikke
  til Jarvis, og må ikke afhænge af Jarvis' moduler. Allerede `type="email"` + `required`.
- **Composio-konti** – kan kun læses (`can_send: false`); Composio er valgfrit og fjernet fra standardopsætningen.

## Opgørelse over alle steder

Status: ✅ opgraderet og testet · ➖ gennemgået, kun visning/tekst, intet at ændre · ⚪ dokumenteret undtagelse.

### Server

| Modul | Fil | Hvad der var | Ændret | Fælles tjeneste | Kontrol | Test |
|---|---|---|---|---|---|---|
| Mailtjeneste (ny) | `backend/app/services/email_service.py` | – | Ny: adresser, konti, udbydere, tilladelser, audit | er den | `recipients`, `is_valid` | `test_email_service.py` (6), `test_mail.py`, `test_hub_api.py` |
| Mail-API | `backend/app/api/routes/mail.py` | `/send` med to egne veje (hovedkonto / hub) | `/send` og ny `/draft` via `deliver`; nye `/accounts`, `/permissions`, `/check`; CC/BCC/afsender | ✅ | ✅ | ✅ `test_mail.py` (ny test: CC/BCC, dubletter, ugyldig, kladde, begrundelser, stående tilladelse + loft, anden bruger) |
| Hub | `backend/app/services/hub.py` | `draft_or_send` (dobbelt afsendelsesvej, Gmail kun kladde) | Fjernet – erstattet af `deliver` | ✅ | ✅ | ✅ `test_hub_api.py` (Gmail sender i tråden, kladde, fallback) |
| SMTP/IMAP | `backend/app/services/mail.py` | `build_message` (Til), `send` | CC/BCC i `build_message`; ny `save_draft` (IMAP-kladdemappe) | transport for tjenesten | header-kontrol | ✅ `test_email_service.py::test_message_has_cc_and_bcc` |
| Agent-værktøjer | `backend/app/tools/builtin.py` | `mail_inbox/read/send` kun på IMAP-hovedkonto; `mail_send` sendte direkte | Alle konti via hub; `mail_send` via `deliver` med `ctx.basis`; nyt `mail_draft`; CC/BCC | ✅ | ✅ | ✅ |
| Værktøjsramme | `backend/app/tools/framework.py`, `services/assistant.py` | Ingen begrundelse til værktøjet | `ctx.basis` sættes af rammen (godkendelse / bruger / autonom / policy) | ✅ | – | ✅ `test_framework_sets_basis_that_the_model_cannot_choose` |
| Autonom vagt | `backend/app/tools/company_tools.py` | Tjekkede kun Til | Tjekker Til, CC og BCC | ✅ | ✅ | eksisterende `test_company.py` |
| Agent-definitioner | `backend/app/agents/definitions.py` | `mail_send` | + `mail_draft` (7 agenter) | ✅ | – | `test_company.py` |
| Microsoft-login | `backend/app/services/connect.py` | Mail.Read | + Mail.Send, Mail.ReadWrite (send og kladder) | ✅ | – | `test_connect_api.py` |
| Kontooprettelse | `backend/app/services/accounts.py` (`normalize_email`) | Egen regex | + den fælles `is_valid` | ✅ | ✅ | eksisterende auth-tests |
| Auth / Admin | `api/routes/auth.py`, `api/routes/admin.py` | Login, registrering, nulstilling, brugeroprettelse | Bruger `normalize_email` (nu fælles kontrol) | – | ✅ | eksisterende |
| Systemafsender | `backend/app/services/notify.py` | To kopier af SMTP-kode | Samlet; bygges af `M.build_message` | ⚪ undtagelse | ✅ | – |
| Jobsøgning (server) | `backend/app/services/ansog.py`, `routes/ansog.py` | Finder adresser på sider | Intet (læser kun; appen kontrollerer adressen) | ➖ | – | eksisterende |
| Firma (server) | `backend/app/services/company.py` | Kendte kontakter, loft | Uændret, bruges af vagten | ✅ | – | eksisterende |
| Composio | `backend/app/services/composio.py` | Læser Gmail/Outlook | Uændret; `can_send: false` | ⚪ | – | eksisterende |
| Modeller/migrationer | `db/models.py`, `migrations/0002`, `db/bootstrap.py`, `core/config.py` | `MailAccount`, `User.email`, SMTP-miljø | Ingen ny migration – stående tilladelser ligger i `User.preferences` | – | – | `test_migrations.py` uændret |
| Andet | `core/policy.py`, `intel/providers.py`, `services/seo.py`, `scout.py`, `webpush.py`, `devices.py`, `routes/phone.py`, `routes/connect.py`, `scripts/gen_secrets.py` | Tekster, `mailto:` i user-agent/VAPID, link-filter | Intet | ➖ | – | – |

### App (lite)

| Modul | Fil | Hvad der var | Ændret | Fælles tjeneste | Kontrol | Test |
|---|---|---|---|---|---|---|
| Fælles regler (ny) | `lite/email-kit.js` | – | Adresser, fejltekster, flere modtagere, dubletter, kontakter, forslag, senest brugte | – | er den | `emailkit.test.js` (9) |
| Fælles UI (ny) | `lite/email-ui.js` | – | `installEmailInputs`, `enhanceEmailInput`, `recipientField`, `openComposer`, `sendChecked` | ✅ | ✅ | `email_ui.py` (telefon + computer) |
| Klient-API | `lite/account.js` | `mail.send` | + `draft`, `accounts`, `permissions`, `setPermission`, `check` | ✅ eneste kalder af `/api/mail/send|draft` | – | scanning i `emailkit.test.js` |
| App-start | `lite/app.js` | – | Global mailfelt-kontrol; `jarvis:compose`; ✉ på opgaver; chatten får skriveren | ✅ | ✅ | `email_ui.py` |
| Mail (Mail Manager) | `lite/mail-ui.js` | Kun IMAP-hovedkonto; svar via Svar-siden | Virker med alle konti; **Ny mail**; **Svar selv** | ✅ | ✅ | `email_ui.py` |
| Indbakke | `lite/hub-ui.js` | Kun læsning; "Lav et svar" i chatten | **Ny mail**, **Svar** (rigtig tråd og afsenderkonto) | ✅ | ✅ | `email_ui.py`, `hub_ui.py` |
| Svar | `lite/reply.js` | `confirm()` + direkte afsendelse til én | Mail-skriveren (CC/BCC, ret, Ja, send) | ✅ | ✅ | – |
| Chat-handlinger | `lite/chat-actions.js` | `mail_send` (kun Til); faktura; `company_set` | CC/BCC; ny `mail_draft`; i appen åbnes skriveren; fælles kontrol for faktura og firmamail | ✅ | ✅ | `control.test.js`, `leads.test.js`, `pdf.test.js` |
| Firma | `lite/business.js` | Mailfelter uden kontrol | `type=email`, kontrol, dublet-advarsel, forslag; ✉ og "mails med kunden"; firmamail kontrolleres | ✅ | ✅ | `email_ui.py`, `studio_firma_ui.py` |
| Firma i chatten | `lite/biz-ops.js`, `lite/tools.js` | Egen/ingen regex | Fælles kontrol | – | ✅ | eksisterende |
| Ejendomme | `lite/estates-ui.js` | Lejers mail uden kontrol | `type=email` + kontrol; lejerens mail åbner skriveren | ✅ | ✅ | – |
| Agent-HQ | `lite/company-ui.js` | Betroede kontakter uden kontrol | Hver linje skal være mail eller telefon | – | ✅ | – |
| Leads | `lite/leads.js` | Sendte, hvis der var en mail | Ugyldig mail stoppes med forklaring | ✅ (via `mail.send`) | ✅ | `leads.test.js` |
| Jobsøgning | `lite/ansog-run.js`, `ansog-ui.js`, `ansog.js` | Kun hovedkonto talte som "mail klar"; sendte uden servertilladelse; "Send nu" uden bekræftelse | Alle konti; `standing:jobs` håndhævet af serveren; "Send nu" i skriveren; fundne adresser kontrolleres | ✅ | ✅ | `ansog.test.js`, `job_ui.py` |
| Jobagenten på serveren | `backend/app/services/jobagent.py`, `routes/jobagent.py` | Ny afsendelsesvej (27/12) | Går gennem `email_service.deliver`; `standing:jobs` med dagsloft, eller `user` ved Send nu; svar til virksomheder kun som kladde; hver ansøgning reserveres før afsendelse | ✅ | ✅ | `test_jobagent.py`, `test_jobagent_api.py`, `test_email_service.py` |
| Kort-søgning | `lite/osm.js` | Egen regex | Fælles kontrol | – | ✅ | eksisterende |
| Login/konto | `lite/login-gate.js`, `account-ui.js` | `type=email` | Global kontrol (kun kontrol, ingen forslag) | – | ✅ | `email_ui.py` (login-felt), `users_ui.py` |
| Brugere (ejer) | `lite/admin-users.js` | `type=email`, `mailto:`-velkomst | Global kontrol | – | ✅ | `users_ui.py` |
| Forbindelser | `lite/connections-ui.js`, `mail-ui.js` (`mailSetupForm`), `forbind-ui.js` | `type=email` | Global kontrol | – | ✅ | `hub_ui.py`, `forbind_ui.py` |
| Visning/tekst | `accounts.js`, `connections.js`, `forbind.js`, `hub.js`, `dashboard.js`, `docs.js`, `docs-ui.js`, `docs-make.js`, `pdf.js`, `firms.js`, `research.js`, `company.js`, `core.js`, `route.js`, `settings.js`, `widget-lib.js`, `chat-more.js`, `knowledge/br18.js`, `web-preview.js`, `sw.js` | Viser adresser / nævner mail | Intet | ➖ | – | – |
| Bygget hjemmeside | `lite/web-core.js` | Kontaktformular i den side, der bygges | Intet | ⚪ | allerede `type=email` | – |

### Andet

| Modul | Fil | Status |
|---|---|---|
| Gammelt dashboard | `frontend/` | fjernet i PR #187 |
| Mac-app | `mac/jarvis_mac/net.py` | ➖ ingen mailfunktion |

## Hvad er prøvet, og hvad ikke

- **Prøvet:** 6 nye servertests (kørt lokalt) + 3 HTTP-tests mod Postgres (CI); 772 app-tests; ny browsertest `email_ui.py` på telefon (390 px) og computer (1440 px) + `hub_ui`, `job_ui`, `users_ui`, `studio_firma_ui`, `forbind_ui`, `accounts_ui`, `chat_ui`, `settings_ui`, `settings_conn`, `mac_do_chat` lokalt.
- **Ikke prøvet mod rigtige servere:** Gmail-afsendelse via Googles API, Outlook via Graph og IMAP-kladdemapper. Gmail falder
  tilbage til en kladde (og siger det), hvis Google afviser. Outlook kræver, at du logger ind med Microsoft igen én gang.

## Tilføjet 12/12 aften: mailklienten (app v259)

- `lite/mail-ui.js` er nu en rigtig mailklient (indbakke fra alle konti, hele tråde, svar / svar alle / videresend, hurtigsvar,
  opsummering, opgave) og "Jarvis svarer". `lite/mail-ai.js` har logikken og prompts (rene funktioner, `tests/mailai.test.js`).
- Mail-skriveren (`email-ui.js`) har Jarvis-skrivning og omskrivning, bilag, signatur, fortryd-send og lokal kladde.
- Ny stående tilladelse **`standing:auto_reply`**: kun når brugeren har slået den til, kun som svar på en mail (`reply_to_uid`),
  kun når ALLE modtagere er kendte kontakter (`company.known_contacts`), og under dagsloftet. Alt andet bliver kladder.
  Test: `test_mail.py::test_auto_reply_only_known_contacts_only_replies`, `mailai.test.js`, `email_ui.py`.
- `hub.read` for Gmail giver nu hele tråden (`thread`) og Til/CC (`test_hub.py`).
- Grænse: "Jarvis svarer" kører, mens appen er åben (der er ingen altid-tændt server). Mails markeres ikke som læst i Gmail.
