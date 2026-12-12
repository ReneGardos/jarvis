# Jarvis – test

*12. december 2026. Den fulde liste står i `.github/workflows/tests.yml`; her er overblikket og hvordan man kører dem.*

## Fire lag

| Lag | Hvor | Kør lokalt | Antal |
|---|---|---|---|
| Rene funktioner (JS) | `lite/tests/*.test.js`, `api/test/` | `cd lite && npm test` | ca. 745 |
| Browsertests (Playwright) | `lite/tests/*_ui.py` | `python lite/tests/<navn>_ui.py` | 30+ skærme og forløb |
| Server (pytest) | `backend/tests/` | `pytest` med `TEST_DATABASE_URL` sat til en Postgres | multi-bruger mod rigtig Postgres |
| Frontend (Next.js) | `frontend/` | `npm run build` | typetjek + build |

## Regler

- Ingen funktion meldes som "virker", før den er testet. Nye funktioner får mindst én test af det rene lag og,
  når der er en skærm, en browsertest.
- Browsertests kører uden net: alle kald til serveren og AI'en fanges og besvares af testen.
- Backend-tests kalder aldrig rigtige tjenester (Composio-tjek, MCP og mail er erstattet i testene).
- `lite/tests/look_shots.py` tager skærmbilleder af hovedskærmene (telefon og iPad) og fejler ved vandret scroll eller
  JavaScript-fejl. `layout_audit.py` gør det samme for 14 skærme.

## Kendte ustabile tests

- `web_ui.py` henter React fra unpkg.com og fejler, når den side er langsom – kør jobbet igen.
- `jura_ui.py` kan af og til vente for længe på fristerne.
- `security`-tjekket kan fejle på timeout mod PyPI.

## Nyeste tilføjelser (12/12)

- `dxfimport.test.js` + `dxf_ui.py`: DXF fra andre CAD-programmer → tegning.
- `when.test.js`, `test_conditions.py`, `when_ui.py`, `test_webhooks_api.py`: betingede rutiner.
- `test_hub_api.py`: mail via Google-forbindelsen (indbakke, læs, svar som kladde).
