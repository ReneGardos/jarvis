// Navigatorens hukommelse: de steder, man har været, og hvor man står nu. Rene funktioner uden DOM, så reglerne kan testes alene.
// Et sted er { k: "side", t } · { k: "lab", sek, pid?, del? } · { k: "univ", id, win? }. nav-ui.js viser knapperne og taler med browseren.
export const MAKS = 80;
/** Stedet som tekst. To besøg samme sted har samme nøgle. */
export const noegle = (s) => (!s ? "" : s.k === "lab" ? `lab:${s.sek}:${s.pid || ""}${s.del ? `#${s.del}` : ""}` : s.k === "sundhed" ? `sundhed:${s.side}` : s.k === "univ" ? `univ:${s.id}${s.win ? `#${s.win}` : ""}` : `side:${s.t}`);
/** Siden uden det, der er åbnet oven på den (en valgt del, et vindue). */
export const grund = (s) => noegle(s).split("#")[0];
const lag = (s) => noegle(s).includes("#");

export const ny = () => ({ l: [], pos: -1, n: 1 });
export const nu = (H) => H.l[H.pos] || null;
export const kanTilbage = (H) => H.pos > 0, kanFrem = (H) => H.pos < H.l.length - 1;

/**
 * Man står nu på s. → { H, hvad }: "samme" (intet nyt sted), "skift" (det nuværende er opdateret) eller "nyt" (ét skridt frem).
 * Valg af en ny del, mens en anden er valgt, er ikke et nyt skridt – ellers skulle man trykke tilbage gennem hver eneste del.
 */
export function her(H, s, { stille = false, tid = Date.now() } = {}) {
  const c = nu(H);
  if (c && noegle(c.s) === noegle(s)) { const navn = s.navn || c.s.navn; const l = [...H.l]; l[H.pos] = { ...c, s: { ...c.s, ...s, navn } }; return { H: { ...H, l }, hvad: "samme" }; }
  const samme = c && grund(c.s) === grund(s);
  if (c && (stille || (samme && lag(c.s)))) { const l = [...H.l]; l[H.pos] = { ...c, s: { ...s }, y: samme ? c.y : 0, tid }; return { H: { ...H, l }, hvad: "skift" }; }
  const l = [...H.l.slice(0, H.pos + 1), { id: H.n, s: { ...s }, y: 0, tid }].slice(-MAKS);
  return { H: { l, pos: l.length - 1, n: H.n + 1 }, hvad: "nyt" };
}
/** Browseren er gået til trinnet med dette id. → { H, sted, igen } – igen er retningen, hvis stedet er det samme som før og skal springes over. */
export function til(H, id) {
  const i = H.l.findIndex((x) => x.id === id); if (i < 0 || i === H.pos) return null;
  const foer = nu(H), n = { ...H, pos: i }, ens = foer && noegle(foer.s) === noegle(n.l[i].s);
  const igen = !ens ? 0 : i < H.pos ? (i > 0 ? -1 : 0) : i < H.l.length - 1 ? 1 : 0;
  return { H: n, sted: n.l[i], igen };
}
/** Hvor langt rullet ned på det nuværende sted. */
export const rul = (H, y) => { const c = nu(H); if (!c || c.y === y) return H; const l = [...H.l]; l[H.pos] = { ...c, y }; return { ...H, l }; };
/** De seneste forskellige steder, nyeste først, uden det man står på. */
export function seneste(H, antal = 6) {
  const c = nu(H), set = new Set(c ? [grund(c.s)] : []), ud = [];
  for (const x of [...H.l].sort((a, b) => b.tid - a.tid || b.id - a.id)) { const g = grund(x.s); if (set.has(g)) continue; set.add(g); ud.push(x.s); if (ud.length >= antal) break; }
  return ud;
}
/** Hukommelsen fra før en genindlæsning. Alt, der ikke ligner et sted, smides væk. */
export function hent(tekst, id) {
  try {
    const o = JSON.parse(tekst), l = (Array.isArray(o?.l) ? o.l : []).filter((x) => Number.isInteger(x?.id) && ["side", "lab", "univ"].includes(x.s?.k)).slice(-MAKS), pos = l.findIndex((x) => x.id === id);
    return pos < 0 ? ny() : { l, pos, n: Math.max(...l.map((x) => x.id)) + 1 };
  } catch { return ny(); }
}

const flad = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ø/g, "o").replace(/æ/g, "ae");
/**
 * Søg i "Gå til". grupper: [{ navn, punkter: [{ t, u?, ord? }], vis? }]. Uden tekst vises de første `vis` i hver gruppe (0 = kun ved søgning).
 * Med tekst skal alle ord passe, og det, der begynder med teksten, står først.
 */
export function soeg(grupper, q, maks = 8) {
  const O = flad(q).split(/\s+/).filter(Boolean);
  if (!O.length) return grupper.map((g) => ({ ...g, punkter: g.punkter.slice(0, g.vis ?? 6) })).filter((g) => g.punkter.length);
  const point = (p) => { const t = flad(p.t), a = `${t} ${flad(p.u)} ${flad(p.ord)}`; if (!O.every((o) => a.includes(o))) return 0; return t.startsWith(O[0]) ? 3 : O.every((o) => t.includes(o)) ? 2 : 1; };
  return grupper.map((g) => { const p = g.punkter.map((x, i) => [point(x), i, x]).filter((x) => x[0]).sort((a, b) => b[0] - a[0] || a[1] - b[1]); return { ...g, top: p[0]?.[0] || 0, punkter: p.slice(0, maks).map((x) => x[2]) }; }).filter((g) => g.punkter.length).sort((a, b) => b.top - a.top);
}
