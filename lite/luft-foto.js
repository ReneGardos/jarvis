// Luftfotoet under tegningen. Tegningen husker kun HVOR fotoet er ({ x, y, r }), ikke selve billedet: det ville gøre hver gemning og
// synkronisering tung. Billedet ligger i browserens lager på enheden og hentes igen fra serveren, hvis det mangler.
const LAGER = "jarvis-foto", nu = new Map(), igang = new Map();
const noegle = (f) => `${Math.round(f.x * 10)}_${Math.round(f.y * 10)}_${f.r}`, sti = (f) => new URL(`__foto__/${noegle(f)}`, location.href).href;
const klar = (f, air) => { let url = air.data; try { const [h, b] = air.data.split(","), bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); url = URL.createObjectURL(new Blob([u], { type: h.match(/data:([^;]+)/)?.[1] || "image/jpeg" })); } catch {} const v = { url, bbox: air.bbox, size: air.size || 768, kilde: air.kilde || "" }; nu.set(noegle(f), v); return v; };
/** Fotoet, hvis det allerede er i hukommelsen. */
export const fotoNu = (f) => (f ? nu.get(noegle(f)) || null : null);
/** Glem alle gemte fotos, så de hentes igen (når der er kommet nøgle til statens skarpe foto). igang skal med: ellers
 *  svarer en færdig hentning med et foto, der ikke findes mere, og tegningen spørger i ring, til siden fryser. */
export async function glemFotos() { nu.clear(); igang.clear(); try { await caches.delete(LAGER); } catch {} }
/** Billedets størrelse: cirka 7 cm pr. punkt. Statens foto har 10-12,5 cm, så mere giver kun et tungere billede. */
export const pixels = (r) => Math.max(1152, Math.min(1600, Math.round((2 * r) / 0.07)));
/** Er fotoet kun reserven (satellit)? Ældre server uden feltet "skarp" kendes på kilden. */
export const uskarpt = (air) => !!air && (air.skarp === false || (air.skarp == null && /esri/i.test(air.kilde || "")));
export async function gemFoto(f, air) { klar(f, air); try { await (await caches.open(LAGER)).put(sti(f), new Response(JSON.stringify(air), { headers: { "content-type": "application/json" } })); } catch {} }
/** Hent fotoet (lager på enheden → serveren). null, hvis det ikke kan hentes. */
export function hentFoto(f) {
  const k = noegle(f); if (nu.has(k)) return Promise.resolve(nu.get(k)); if (igang.has(k)) return igang.get(k);
  const p = (async () => {
    try { const r = await (await caches.open(LAGER)).match(sti(f)); if (r) return klar(f, await r.json()); } catch {}
    try { const { api } = await import("./account.js"), air = await api(`/api/property/luftfoto?x=${f.x}&y=${f.y}&r=${f.r}&size=${pixels(f.r)}`, { timeoutMs: 40000 }); if (!air?.bbox) return null; await gemFoto(f, air); return nu.get(k); } catch { return null; }
  })(); igang.set(k, p); p.finally(() => setTimeout(() => { if (igang.get(k) === p) igang.delete(k); }, 4000)); return p;
}
