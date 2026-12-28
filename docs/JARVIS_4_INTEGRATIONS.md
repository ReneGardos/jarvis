# Forbindelser

Der er ikke tilføjet nye udbydere. Alle forbindelser går gennem den fælles arkitektur (`services/connect.py`, `hub.py`).

| Område | Status | Hvad der skal til |
|---|---|---|
| Gmail, Google Kalender, Drive, Kontakter | Bygget | Login under Forbindelser |
| Outlook | Bygget | Login under Forbindelser |
| IMAP/SMTP | Bygget | Adgangskode til app hos udbyderen |
| Apple Kalender | Bygget gennem CalDAV | App-specifik adgangskode fra Apple. I dag gælder den for ejeren |
| Bank | Bygget med Enable Banking, kun læsning | `enablebanking_app_id` og `enablebanking_private_key` under Konto, Nøgler. Derefter godkendes kontoen med MitID |
| Home Assistant | Gennem Jarvis til Mac | Adresse og adgangsnøgle på Mac'en |
| e-Boks | Læses på Mac'en, hvor du selv er logget ind | Mac'en skal være tændt |
| Digital Post direkte | Ikke muligt for en privat app i dag | Se nedenfor |
| iCloud Drive | Ikke bygget | |
| Regnskabsprogram | Ikke bygget | Afklar hvilket |

**Bank.** Enable Banking kan bruges gratis til egne konti i "restricted" tilstand ([vejledning](https://enablebanking.com/docs/api/linked-accounts/), [vilkår](https://enablebanking.com/terms)). GoCardless Bank Account Data er fravalgt, fordi der meldes om lukket for nye brugere ([omtale](https://dev.to/johnfrandsen/gocardless-bank-account-data-alternatives-what-to-use-when-signups-are-disabled-326d)). Bankdata hentes kun, når du åbner din økonomi, fordi banker begrænser opslag uden brugeren.

**Digital Post.** Adgang til API'et kræver en tilslutningsaftale som kommerciel visningsklient, godkendt af Digitaliseringsstyrelsen ([aftalen](https://digst.dk/media/sdledycq/tilslutningsaftale-for-kommercielle-visningsklienter.pdf)). Jarvis gemmer aldrig MitID-oplysninger.
