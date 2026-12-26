// Nabohuse i 3D ud fra åbne kortdata (OpenStreetMap). Omridset er kortets; højde og tagform er et skøn, når kortet ikke kender dem.
// Data: © OpenStreetMap-bidragydere (ODbL). Rene funktioner + ét opslag (hentNaboer), der tager fetch som parameter, så det kan testes uden net.
import { orthogonalize } from "./footprint.js";
import { mesh3d } from "./cad.js";
import { fotoMatrix } from "./luft-model.js";
import { fotoTilTegning, grundOf, iFlade, iHus } from "./omgivelser.js";

export const KILDE = "© OpenStreetMap-bidragydere";
const rad = Math.PI / 180, A = 6378137, FL = 1 / 298.257222101, N3 = FL / (2 - FL), RA = (A / (1 + N3)) * (1 + N3 ** 2 / 4 + N3 ** 4 / 64), K0 = 0.9996;
const AL = [N3 / 2 - (2 * N3 ** 2) / 3 + (5 * N3 ** 3) / 16, (13 * N3 ** 2) / 48 - (3 * N3 ** 3) / 5, (61 * N3 ** 3) / 240];
/** Bredde/længde → UTM zone 32 (meter), nøjagtigt på centimeter (Krügers rækker). */
export function utm32(lat, lon) {
  const f = lat * rad, l = (lon - 9) * rad, e = (2 * Math.sqrt(N3)) / (1 + N3), t = Math.sinh(Math.atanh(Math.sin(f)) - e * Math.atanh(e * Math.sin(f))), xi = Math.atan2(t, Math.cos(l)), et = Math.atanh(Math.sin(l) / Math.hypot(1, t));
  let x = et, y = xi; AL.forEach((a, i) => { const k = 2 * (i + 1); x += a * Math.cos(k * xi) * Math.sinh(k * et); y += a * Math.sin(k * xi) * Math.cosh(k * et); });
  return [500000 + K0 * RA * x, K0 * RA * y];
}
/** UTM zone 32 → bredde/længde (gentagen tilnærmelse med utm32). */
export function latLon32(x, y) { let lat = y / 111200, lon = 9 + (x - 500000) / (111320 * Math.cos(lat * rad)); for (let i = 0; i < 6; i++) { const [X, Y] = utm32(lat, lon); lat += (y - Y) / 111200; lon += (x - X) / (111320 * Math.cos(lat * rad)); } return [lat, lon]; }

/** Forespørgsel: alle bygninger inden for r meter. Kun tal kommer med. */
export const foresp = (lat, lon, r) => `[out:json][timeout:20];(way["building"](around:${Math.round(r)},${lat.toFixed(6)},${lon.toFixed(6)});relation["building"]["type"="multipolygon"](around:${Math.round(r)},${lat.toFixed(6)},${lon.toFixed(6)}););out geom tags 400;`;
const tal = (v) => { const n = parseFloat(String(v ?? "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : null; };
/** Kortets svar → [{ id, ring (UTM), type, etager, h (m), tag }]. */
export function laesNaboer(j) {
  const ud = [];
  for (const e of j?.elements || []) {
    const t = e.tags || {}, geo = e.type === "way" ? [e.geometry] : (e.members || []).filter((q) => q.role === "outer" && q.geometry?.length > 3).map((q) => q.geometry);
    geo.forEach((g, i) => { if (!(g?.length > 3) || g.some((p) => !p)) return; const ring = g.map((p) => utm32(p.lat, p.lon).map((v) => Math.round(v * 100) / 100)); if (Math.hypot(ring[0][0] - ring.at(-1)[0], ring[0][1] - ring.at(-1)[1]) > 0.05) return; ring.pop(); if (ring.length < 3) return;
      ud.push({ id: `${e.id}${i ? "-" + i : ""}`, ring, type: String(t.building || "yes"), etager: tal(t["building:levels"]), h: tal(t.height), tag: String(t["roof:shape"] || "") }); });
  }
  return ud;
}

const SERVERE = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"];
const LAGER = "jarvis-naboer", nu = new Map();
/** Hent bygningerne omkring et punkt (UTM). Gemmes på enheden i 90 dage. null = kortet svarede ikke (så prøves der igen næste gang). */
export async function hentNaboer(x, y, r = 125, fetchFn = globalThis.fetch) {
  const k = `${Math.round(x / 5)}_${Math.round(y / 5)}_${r}`, sti = (() => { try { return new URL(`__naboer__/${k}`, location.href).href; } catch { return ""; } })(); if (nu.has(k)) return nu.get(k);
  try { const q = await (await caches.open(LAGER)).match(sti); if (q) { const j = await q.json(); if (Date.now() - j.t < 90 * 864e5) { nu.set(k, j.L); return j.L; } } } catch {}
  const q = foresp(...latLon32(x, y), r);
  for (const s of SERVERE) try {
    const c = new AbortController(), ur = setTimeout(() => c.abort(), 12000), a = await fetchFn(s, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(q), signal: c.signal }); if (!a.ok) { clearTimeout(ur); continue; }
    const j = await a.json(); clearTimeout(ur); if (j.remark && !j.elements?.length) continue; const L = laesNaboer(j); nu.set(k, L);
    try { await (await caches.open(LAGER)).put(sti, new Response(JSON.stringify({ t: Date.now(), L }), { headers: { "content-type": "application/json" } })); } catch {} return L;
  } catch {}
  return null;
}

const areal = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2, midt = (r) => { const x = r.map((p) => p[0]), y = r.map((p) => p[1]); return [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...y) + Math.max(...y)) / 2]; };
const SMAA = /garage|carport|shed|hut|greenhouse|roof|kiosk|service|transformer/, HOEJ = /apartments|residential_block|dormitory|hotel|office/, HAL = /industrial|warehouse|retail|supermarket|commercial|school|sports|hangar|farm_auxiliary|barn/;
/** Skøn over en bygning: hvor høj er den, og hvilket tag har den? m2 = grundareal. */
export function skoen({ type = "yes", etager, h, tag = "" }, m2, smal) {
  const lille = SMAA.test(type) || (!etager && !h && m2 < 48), hal = HAL.test(type) || (!HOEJ.test(type) && m2 > 550), n = Math.max(1, Math.round(etager || (HOEJ.test(type) ? 3 : 1)));
  const flad = /flat/.test(tag) || (!tag && (hal || type === "carport" || smal > 16)), form = flad ? "flat" : /hip|pyramid/.test(tag) ? "hip" : "gable", haeld = lille ? 20 : hal ? 18 : 38, kip = flad ? 0.3 : (Math.min(smal, 16) / 2) * Math.tan(haeld * rad);
  const mur = Math.max(2, h ? h - kip : lille ? 2.3 : hal ? Math.max(4.8, n * 3.2) : n * 2.8);
  return { mur: Math.round(mur * 1000), form, haeld, etager: n, lille, vinduer: !lille && type !== "greenhouse", skoen: !(h || etager) };
}

/** Naboerne i tegningens mål (mm), uden husets egen grund: [{ id, ring, m2, midt, ...skøn }]. egne = bygningen, der tegnes, og alt på samme grund springes over. */
export function naboerITegning(m, L, max = 90) {
  const f = m?.site?.frame; if (!f?.cx) return []; const M = fotoMatrix(f, [f.cx, f.cy, f.cx + 1, f.cy + 1], 1), P = m.site.grundPts?.length > 2 ? grundOf(m) : null, ud = [];
  for (const b of L || []) {
    const ring = b.ring.map(([x, y]) => fotoTilTegning(M, x - f.cx, f.cy + 1 - y)), c = midt(ring), m2 = areal(ring) / 1e6; if (m2 < 6) continue;
    if ((P && iFlade(c, P)) || iHus(m, c, 1500) || ring.some((p) => iHus(m, p, -300))) continue;
    ud.push({ id: b.id, ring, midt: c, m2, b });
  }
  const o = midt(grundOf(m)); return ud.sort((p, q) => Math.hypot(p.midt[0] - o[0], p.midt[1] - o[1]) - Math.hypot(q.midt[0] - o[0], q.midt[1] - o[1])).slice(0, max);
}

/**
 * Formen af én nabo i sit eget lige koordinatsystem: { a (vinkel), c (midte), vaeg, tag (trekanter [x, y, z …], z op), vinduer: [{ x, y, z, a, w, h, doer }], ...skøn }.
 * Kan taget ikke beregnes på omridset, bliver det fladt.
 */
export function naboForm(n) {
  const c = n.midt; let a = 0, best = 0; n.ring.forEach((p, i) => { const q = n.ring[(i + 1) % n.ring.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L > best) { best = L; a = Math.atan2(q[1] - p[1], q[0] - p[0]); } });
  const co = Math.cos(-a), si = Math.sin(-a); let r = n.ring.map(([x, y]) => [(x - c[0]) * co - (y - c[1]) * si, (x - c[0]) * si + (y - c[1]) * co]);
  try { const q = orthogonalize(r, n.m2 < 48 ? 400 : 900); if (q?.length >= 4 && Math.abs(areal(q) - areal(r)) < areal(r) * 0.15) r = q; } catch {}
  if (r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) < 0) r = [...r].reverse();
  const X = r.map((p) => p[0]), Y = r.map((p) => p[1]), smal = Math.min(Math.max(...X) - Math.min(...X), Math.max(...Y) - Math.min(...Y)) / 1000, S = skoen(n.b, n.m2, smal);
  const lav = (type) => mesh3d({ units: "mm", wallHeight: S.mur, slab: false, roof: { type, pitch: S.haeld, overhang: S.lille ? 200 : 450 }, items: [], walls: r.map((p, i) => { const q = r[(i + 1) % r.length]; return { x1: p[0], y1: p[1], x2: q[0], y2: q[1], thickness: 300, type: "ext", openings: [] }; }) });
  let M; try { M = lav(S.form); if (S.form !== "flat" && !(M.faces || []).some((f) => (f.g || f.group) === "roof")) throw 0; } catch { S.form = "flat"; M = lav("flat"); }
  const V = M.verts || M.vertices, ud = { wall: [], roof: [] }; for (const f of M.faces) { const g = ud[(f.g || f.group) === "roof" ? "roof" : "wall"], v = f.v || f.verts || f; for (let i = 1; i + 1 < v.length; i++) for (const k of [v[0], v[i], v[i + 1]]) g.push(...V[k]); }
  const vinduer = []; if (S.vinduer) { let doer = false; r.forEach((p, i) => { const q = r[(i + 1) % r.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 2600) return; const k = Math.max(1, Math.floor(L / 3100)), ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L, an = Math.atan2(uy, ux), et = Math.min(S.etager, Math.max(1, Math.floor(S.mur / 2600))), eh = S.mur / et;
    for (let e = 0; e < et; e++) for (let j = 0; j < k; j++) { const s = (L * (j + 0.5)) / k, d = !doer && !e && L === Math.max(...r.map((z, y) => Math.hypot(r[(y + 1) % r.length][0] - z[0], r[(y + 1) % r.length][1] - z[1]))) && j === Math.floor(k / 2); if (d) doer = true; vinduer.push({ x: p[0] + ux * s + uy * 165, y: p[1] + uy * s - ux * 165, z: d ? 1050 : e * eh + 1500, a: an, w: d ? 950 : 1250, h: d ? 2100 : 1150, doer: d }); } }); }
  return { ...S, a, c, vaeg: ud.wall, tag: ud.roof, vinduer };
}
