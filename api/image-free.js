// Gratis AI-billeder via Cloudflare Workers AI (10.000 gratis "neurons" pr. døgn ≈ 50–170 billeder).
//
//  * Kræver to miljøvariabler på Vercel-projektet jarvis-ai: CF_ACCOUNT_ID og CF_AI_TOKEN (API-token med
//    "Workers AI – Read"). Uden dem svarer den 501 "not_configured", og appen springer den over.
//  * På Cloudflares GRATIS plan stopper kvoten ved 10.000 neurons – der kan ikke komme en regning. (På den betalte
//    Workers-plan koster forbrug over kvoten penge; derfor står det i vejledningen, at kontoen skal blive på gratis.)
//  * Klienten vælger niveau, aldrig model: "hurtig" = FLUX.1 schnell, "kvalitet" = Leonardo Lucid Origin (færre pr. døgn).
//  * Samme beskyttelse som chat.js: kun Jarvis' egne adresser, rate limiting pr. IP og validering.
import { clamp, clientIp, gate, hit, json, rateLimited } from "./_guard.js";

export const config = { runtime: "edge" };

export const MODELS = {
  hurtig: [{ id: "@cf/black-forest-labs/flux-1-schnell", body: (p) => ({ prompt: p.prompt, steps: 6, seed: p.seed }) }],
  kvalitet: [
    { id: "@cf/leonardo/lucid-origin", body: (p) => ({ prompt: p.prompt, width: p.w, height: p.h, num_steps: 30, guidance: 4.5, seed: p.seed }) },
    { id: "@cf/black-forest-labs/flux-1-schnell", body: (p) => ({ prompt: p.prompt, steps: 8, seed: p.seed }) },
  ],
};
const ASPECTS = { "1:1": 1, "4:5": 4 / 5, "3:4": 3 / 4, "2:3": 2 / 3, "9:16": 9 / 16, "5:4": 5 / 4, "4:3": 4 / 3, "3:2": 3 / 2, "16:9": 16 / 9 };

/** Størrelse i ca. 1 MP, delelig med 16. Ren funktion. */
export function sizeFor(aspect) {
  const r = ASPECTS[aspect] || 1, s16 = (v) => Math.max(512, Math.min(1536, Math.round(v / 16) * 16));
  return { w: s16(Math.sqrt(1024 * 1024 * r)), h: s16(Math.sqrt(1024 * 1024 / r)) };
}

/** Cloudflare svarer enten JSON { result: { image: base64 } } eller rå billedbytes. → data-URL. */
export async function readImage(r) {
  const type = r.headers.get("content-type") || "";
  if (type.startsWith("image/")) {
    const buf = new Uint8Array(await r.arrayBuffer());
    let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return `data:${type.split(";")[0]};base64,${btoa(bin)}`;
  }
  const j = await r.json().catch(() => ({}));
  const b64 = j?.result?.image || j?.image;
  if (!b64) return null;
  const mime = b64.startsWith("iVBOR") ? "image/png" : b64.startsWith("UklGR") ? "image/webp" : "image/jpeg";
  return `data:${mime};base64,${b64}`;
}

export default async function handler(req) {
  const g = gate(req);
  if (g.res) return g.res;
  const { cors } = g;
  const acct = process.env.CF_ACCOUNT_ID, token = process.env.CF_AI_TOKEN;
  if (!acct || !token) return json({ error: "not_configured" }, 501, cors);
  const rl = hit("imgfree:" + clientIp(req), [{ n: 20, ms: 3_600_000 }, { n: 80, ms: 86_400_000 }]);
  if (!rl.ok) return rateLimited(rl.retryAfter, cors);

  let body; try { body = await req.json(); } catch { return json({ error: "Ugyldig JSON" }, 400, cors); }
  const prompt = String(body?.prompt || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 1800);
  if (prompt.length < 3) return json({ error: "Beskriv billedet" }, 400, cors);
  const tier = body.tier === "kvalitet" ? "kvalitet" : "hurtig";
  const { w, h } = sizeFor(body.aspect);
  const seed = Math.round(clamp(body.seed, 0, 2_000_000_000, Math.floor(Math.random() * 2_000_000_000)));
  const errors = [];
  for (const m of MODELS[tier]) {
    try {
      const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(acct)}/ai/run/${m.id}`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(m.body({ prompt, w, h, seed })),
      });
      if (r.status === 401 || r.status === 403) return json({ error: "Cloudflare afviste nøglen (tjek CF_AI_TOKEN)" }, 502, cors);
      if (r.status === 429 || (!r.ok && /neuron|quota|limit|capacity/i.test(await r.clone().text()))) {
        return json({ error: "Dagens gratis Cloudflare-kvote er brugt – den nulstilles kl. 01 dansk tid" }, 429, cors);
      }
      if (!r.ok) { errors.push(`${m.id}: HTTP ${r.status}`); continue; }
      const image = await readImage(r);
      if (!image) { errors.push(`${m.id}: intet billede`); continue; }
      return json({ images: [image], model: m.id.split("/").pop() }, 200, { ...cors, "Cache-Control": "no-store" });
    } catch (e) { errors.push(`${m.id}: ${String(e?.message || e).slice(0, 120)}`); }
  }
  return json({ error: "Cloudflare kunne ikke lave billedet lige nu", detail: errors }, 502, cors);
}
