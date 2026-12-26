# Billeder i Jarvis – gratis

Jarvis prøver den bedste gratis vej, der er sat op, og falder tilbage til den næste:

| # | Vej | Kvalitet | Kræver | Gratis kvote |
|---|-----|----------|--------|--------------|
| 1 | **Nano Banana 2** via Puter | Bedst (Googles model) – laver og redigerer | Tryk **Forbind Puter** under Billeder og log ind (gratis konto) | Puters månedlige gratis kvote på din egen konto |
| 2 | **FLUX.1 schnell / Leonardo Lucid Origin** via Cloudflare | God, hurtig | `CF_ACCOUNT_ID` + `CF_AI_TOKEN` på Vercel-projektet `jarvis-ai` (se nedenfor) | 10.000 neurons/døgn (ca. 50–170 billeder) |
| 3 | **Juggernaut XL m.fl.** via AI Horde | God, fotorealistisk – også redigering | Intet | Ubegrænset, men 1–5 min. kø |
| 4 | **Pollinations** (gammel gratis adresse) | Svag: 768 px, logo i billedet | Intet | ca. 1 billede pr. 45 sek. |

## Sæt Cloudflare op (ca. 5 minutter, én gang)

1. Opret en gratis konto på dash.cloudflare.com. Bliv på **Free**-planen (så kan der aldrig komme en regning – kvoten stopper bare).
2. Kopiér dit **Account ID** (står i højre side på oversigten, eller under *Workers & Pages*).
3. *My Profile → API Tokens → Create Token → Custom token*: tilladelse **Account → Workers AI → Read**. Kopiér tokenet.
4. Vercel → projektet **jarvis-ai** → *Settings → Environment Variables*: tilføj `CF_ACCOUNT_ID` og `CF_AI_TOKEN` (Production). Indsæt aldrig tokenet i chatten.
5. *Deployments → … → Redeploy* (eller vent til næste udgivelse af `api/`).

Uden de to variabler svarer `/api/image-free` 501, og appen springer Cloudflare over i 6 timer ad gangen.

## Filer
`lite/imagegen.js` (motor og rækkefølge), `lite/gallery.js` (billeder kun på enheden), `lite/imgedit-ui.js` (Billeder-siden),
`lite/chat-more.js` (`image_make`), `api/image-free.js` (Cloudflare). Tests: `lite/tests/imagegen.test.js`, `tests/image-free.test.mjs`,
browsertest `lite/tests/imagegen_ui.py`.
