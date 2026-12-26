// Grundens terræn, skellenes art og lokalplanens grænser. Uden oplysninger regnes terrænet plant, 150 mm under gulvet i stuen, og byggeretten er BR18's.
//  m.site.terraen    = fire punkter [x, y, z] ved husets hjørner (z i mm i forhold til gulvet i stuen) – mellem dem hælder terrænet jævnt
//  m.site.gulvkote   = gulvets kote i DVR90 (m)
//  m.site.skeltyper  = { kantnr: "nabo" | "vej" | "sti" } – det, brugeren selv har valgt
//  m.site.graenser   = { navn, pct, etager, hoejde, skel, byggelinje } – lokalplanens grænser, hvor de afviger
// Rene funktioner uden importer, fordi filen bruges af både snit, facader og kloak.
export const TERRAEN = -150;                                     // terræn ved huset, mm under gulv i stueplan, når intet er målt op
/** Byggeretten for fritliggende enfamiliehuse (BR18 §§ 170, 176 og 177): gælder, når lokalplanen ikke siger andet. */
export const BYGGERET = { pct: 30, etager: 2, hoejde: 8.5, skel: 2.5, skraa: 1.4 };
export const HJOERNER = ["sydvest", "sydøst", "nordøst", "nordvest"];
const kl = (v, a, b) => Math.max(a, Math.min(b, v)), tal = (v) => { if (v == null || v === "") return null; const n = typeof v === "number" ? v : parseFloat(String(v).replace(/\s/g, "").replace("−", "-").replace(",", ".")); return Number.isFinite(n) ? n : null; };
export { tal };
export const hjoerner = (b) => [[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]];

/** Terrænet: { maalt, z(x, y), min, maks, forskel } i mm i forhold til gulvet i stuen. */
export function terraen(m) {
  const P = m?.site?.terraen; if (!(P?.length === 4) || P.some((p) => !p || p.some((v) => !Number.isFinite(v)))) return { maalt: false, z: () => TERRAEN, min: TERRAEN, maks: TERRAEN, forskel: 0 };
  const x0 = Math.min(...P.map((p) => p[0])), x1 = Math.max(...P.map((p) => p[0])), y0 = Math.min(...P.map((p) => p[1])), y1 = Math.max(...P.map((p) => p[1])), [a, b, c, d] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => P.reduce((q, p) => (Math.hypot(p[0] - x, p[1] - y) < Math.hypot(q[0] - x, q[1] - y) ? p : q))[2]);
  // Uden for målepunkterne fortsætter hældningen højst et halvt hus videre; derefter regnes der plant
  const z = (x, y) => { const u = kl((x - x0) / Math.max(1, x1 - x0), -0.5, 1.5), v = kl((y - y0) / Math.max(1, y1 - y0), -0.5, 1.5); return (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v; };
  const min = Math.min(a, b, c, d), maks = Math.max(a, b, c, d); return { maalt: true, z, min, maks, forskel: maks - min };
}
/** Sæt terrænet i husets fire hjørner (sydvest, sydøst, nordøst, nordvest) i mm. null = plant som standard. */
export function saetTerraen(m, box, z) {
  const site = { ...(m.site || {}) }; if (!z || z.some((v) => !Number.isFinite(v)) || z.every((v) => Math.abs(v - TERRAEN) < 0.5)) delete site.terraen; else site.terraen = hjoerner(box).map(([x, y], i) => [Math.round(x), Math.round(y), Math.round(z[i])]);
  return { ...m, site };
}
/** Terrænet i facadens venstre og højre ende, set udefra. */
export function facadeTerraen(m, side, box) {
  const T = terraen(m), H = hjoerner(box), [a, b] = { south: [0, 1], east: [1, 2], north: [2, 3], west: [3, 0] }[side]; return [T.z(...H[a]), T.z(...H[b])];
}
/** Kote som tekst: DVR90, når gulvets kote kendes, ellers i forhold til gulvet. */
export function koteTekst(m, mm) { const g = m?.site?.gulvkote; if (Number.isFinite(g)) return (g + mm / 1000).toFixed(2).replace(".", ","); const v = Math.round(mm / 10) / 100; return `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toFixed(2).replace(".", ",")}`; }

/** Skellet delt i sider: kanter i forlængelse af hinanden hører sammen. [{ kanter, type, valgt, laengde, retning, a, b }] */
export function skelSider(m) {
  const g = m?.site?.grundPts; if (!(g?.length > 2)) return [];
  const n = g.length, K = g.map((a, i) => { const b = g[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1]; return { i, a, b, l: Math.hypot(dx, dy), v: Math.atan2(dy, dx) }; }), dv = (p, q) => Math.abs(Math.atan2(Math.sin(p - q), Math.cos(p - q))), S = [];
  for (const k of K) { const s = S.at(-1); if (s && (k.l < 300 || dv(k.v, s.v) < 0.45)) { s.K.push(k); if (k.l > s.laengst) { s.laengst = k.l; } } else S.push({ K: [k], v: k.v, laengst: k.l }); }
  if (S.length > 3 && dv(S[0].v, S.at(-1).v) < 0.45) { const s = S.pop(); S[0].K.unshift(...s.K); }
  const areal = g.reduce((s, a, i) => { const b = g[(i + 1) % n]; return s + a[0] * b[1] - b[0] * a[1]; }, 0), valg = m.site.skeltyper || {}, auto = vejkant(m);
  return S.map(({ K: k }) => { const laengde = k.reduce((s, q) => s + q.l, 0), [dx, dy] = k.reduce((s, q) => [s[0] + q.b[0] - q.a[0], s[1] + q.b[1] - q.a[1]], [0, 0]), sg = areal > 0 ? 1 : -1, ang = (Math.atan2(-dx * sg, dy * sg) * 180) / Math.PI, retning = ["øst", "nordøst", "nord", "nordvest", "vest", "sydvest", "syd", "sydøst"][((Math.round(ang / 45) % 8) + 8) % 8];
    const v = k.map((q) => valg[q.i]).find(Boolean); return { kanter: k.map((q) => q.i), laengde, retning, valgt: !!v, type: v || (k.some((q) => q.i === auto) ? "vej" : "nabo"), a: k[0].a, b: k.at(-1).b }; });
}
/** Den kant af skellet, adressepunktet ligger ved – et gæt på, hvor vejen er. -1 = ukendt. */
export function vejkant(m) {
  const g = m?.site?.grundPts, a = m?.site?.addrPt; if (!(g?.length > 2) || !a) return -1;
  const X = (m.walls || []).filter((w) => w.type !== "int").flatMap((w) => [[w.x1, w.y1], [w.x2, w.y2]]); if (X.length) { const c = [0, 1].map((k) => (Math.min(...X.map((p) => p[k])) + Math.max(...X.map((p) => p[k]))) / 2); if (Math.hypot(a[0] - c[0], a[1] - c[1]) <= 500) return -1; }
  let bd = Infinity, vi = -1; g.forEach((p, i) => { const q = g[(i + 1) % g.length], dx = q[0] - p[0], dy = q[1] - p[1], t = kl(((a[0] - p[0]) * dx + (a[1] - p[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = Math.hypot(a[0] - p[0] - dx * t, a[1] - p[1] - dy * t); if (d < bd) { bd = d; vi = i; } }); return vi;
}
/** Art pr. kant: [{ type, valgt }] i samme rækkefølge som skellets punkter. */
export function kantTyper(m) { const ud = []; for (const s of skelSider(m)) for (const i of s.kanter) ud[i] = { type: s.type, valgt: s.valgt }; return ud; }
export function saetSkeltype(m, side, type) { const s = skelSider(m)[side]; if (!s) return m; const t = { ...(m.site.skeltyper || {}) }; for (const i of s.kanter) t[i] = type; return { ...m, site: { ...m.site, skeltyper: t } }; }

/** De grænser, der gælder for grunden: lokalplanens, hvor de er skrevet ind, ellers BR18's. */
export function byggeret(m) {
  const g = m?.site?.graenser || {}, br = m?.site?.byggeret || {}, F = ["pct", "etager", "hoejde", "skel", "byggelinje"].filter((k) => Number.isFinite(g[k])), navn = g.navn || "lokalplanen";
  const v = (k, std) => (Number.isFinite(g[k]) ? g[k] : std); return { pct: v("pct", br.bebygpct ?? BYGGERET.pct), etager: v("etager", BYGGERET.etager), hoejde: v("hoejde", BYGGERET.hoejde), skel: v("skel", BYGGERET.skel), skraa: BYGGERET.skraa, byggelinje: v("byggelinje", null), egne: F, navn, pctKilde: F.includes("pct") ? navn : br.kilde || "BR18's byggeret", kilde: (k) => (F.includes(k) ? navn : "BR18") };
}
export function saetGraense(m, felt, v) { const g = { ...(m.site?.graenser || {}) }; if (felt === "navn") g.navn = String(v || "").trim().slice(0, 60); else g[felt] = tal(v); if (g[felt] == null || g[felt] === "" || (felt !== "navn" && !(g[felt] > 0))) delete g[felt]; const site = { ...(m.site || {}), graenser: g }; if (!Object.keys(g).length) delete site.graenser; return { ...m, site }; }
