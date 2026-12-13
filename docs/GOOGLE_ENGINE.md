# Google Search & Analytics Engine

Code: `backend/app/infra/engines/google.py`. Official, free APIs only: **Search Console API** and **Google Analytics
Data API (GA4)**. No paid SEO platform. Results are never invented – no connection or no data → the task says so.

## One-time setup (your own Google Cloud project, free)

1. console.cloud.google.com → create a project (or reuse the one JARVIS already uses for Gmail/Calendar).
2. **APIs & Services → Enable APIs**: *Google Search Console API*, *Google Analytics Data API*,
   and *Google Analytics Admin API* (only used to list your GA4 properties).
3. **OAuth consent screen**: External, add yourself as test user (or publish for personal use).
4. **Credentials → OAuth client ID → Web application**. Authorised redirect URI = the one shown in
   JARVIS under Forbindelser (`https://<your-server>/api/connect/callback`).
5. In JARVIS: Konto → Nøgler → `google_oauth_client_id` and `google_oauth_client_secret` (stored encrypted).
6. Forbindelser → **Google Search Console** and **Google Analytics** → log in. Scopes: `webmasters.readonly`,
   `analytics.readonly` (read only). Tokens are refreshed automatically and stored encrypted per user.
7. Infrastruktur → Google → **Tilføj website**: name, Search Console property (`sc-domain:example.dk` or
   `https://example.dk/`), GA4 property id, and which connection to use. `GET /api/infra/google/discover` lists what
   your accounts can see. Any number of websites/business profiles; *Success Cleaning* is only an example.

Revoke: delete the connection under Forbindelser (and optionally at myaccount.google.com → Security → Third-party access).

## What is fetched (`google.sync`, weekly automatically, or "Hent data")

* Search Console (28 days vs. previous 28, ending 3 days ago because recent data is not final): queries, pages,
  countries, devices, search appearance → clicks, impressions, CTR, average position.
* GA4: active users, sessions, page views, engagement rate, average session duration, key events (GA4's name for
  conversions – only if the property has them), daily sessions (trend), source/medium, landing pages, events.

## Analysis (pure functions, tested)

* **Declining queries:** ≥ 10 clicks before and ≥ 30 % drop.
* **High impressions, low CTR:** ≥ 200 impressions and CTR below half of a generic position-based benchmark
  (a heuristic, labelled as such – used only to point at pages worth a look).
* **Improvement potential:** queries ranking 4–15 with ≥ 100 impressions.
* **Period comparison** and **trend** (least-squares slope, % per week).
* **Recommendations** with stable ids → tracked over time (`open` / `implemented` / `dismissed`); marking one
  implemented keeps its baseline, and later syncs report the real value next to it (**results over time**).
* **Weekly report** (Danish markdown) from the stored snapshot.

## Quotas and errors

Both APIs are free with quotas. `429` or `403` with a quota reason → transient (retry with backoff). Other `401/403`
→ permanent auth error (reconnect), never retried in a loop. `4xx` → permanent with Google's message.
