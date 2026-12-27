// Et lille hus i 3D-perspektiv, tegnet ud fra tallene: størrelsen følger boligarealet, og tilbygningen vokser med m². Ren funktion.
const SKRIN = (x, y, z) => [(x - y) * 0.866, (x + y) * 0.5 - z];
const pl = (k, P) => `<polygon class="${k}" points="${P.map(([x, y, z]) => SKRIN(x, y, z).map((v) => v.toFixed(2)).join(",")).join(" ")}"/>`;
/** { m2, tilbyg, type, bygges } → SVG. bygges = tilbygningen er i gang (stiplet). Uden mål tegnes et almindeligt hus. */
export function husSVG({ m2 = 0, tilbyg = 0, type = "bolig", bygges = false, titel = "" } = {}) {
  const areal = Math.max(40, Math.min(320, Number(m2) || 120)), t = Math.max(0, Math.min(160, Number(tilbyg) || 0)), erhverv = type === "erhverv", B = Math.sqrt(areal / 1.65), L = areal / B, h = erhverv ? 5.4 : 2.7, k = h + B * 0.36, bb = B * 0.78, tl = t / bb, th = 2.5, y0 = B - bb, u = [];
  const jord = [[-2.2, -2.2, 0], [L + Math.max(tl, 0) + 2.6, -2.2, 0], [L + Math.max(tl, 0) + 2.6, B + 3, 0], [-2.2, B + 3, 0]];
  u.push(pl("jord", jord));
  if (type !== "grund") {
    const vin = (x, br, z0 = 0.9, z1 = 2.1) => pl("rude", [[x, B, z0], [x + br, B, z0], [x + br, B, z1], [x, B, z1]]), n = Math.max(2, Math.round(L / 3.4)), felt = L / n;
    u.push(pl("skygge", [[0, B, 0], [L + tl, B, 0], [L + tl + 1.2, B + 1.6, 0], [1.2, B + 1.6, 0]]));
    u.push(pl("mur a", [[0, B, 0], [L, B, 0], [L, B, h], [0, B, h]]));
    u.push(erhverv ? pl("mur b", [[L, 0, 0], [L, B, 0], [L, B, h], [L, 0, h]]) : pl("mur b", [[L, 0, 0], [L, B, 0], [L, B, h], [L, B / 2, k], [L, 0, h]]));
    for (let i = 0; i < n; i++) if (i === Math.floor(n / 2)) u.push(pl("doer", [[i * felt + felt * 0.3, B, 0], [i * felt + felt * 0.3 + 1, B, 0], [i * felt + felt * 0.3 + 1, B, 2.1], [i * felt + felt * 0.3, B, 2.1]])); else { u.push(vin(i * felt + felt * 0.24, felt * 0.52)); if (erhverv) u.push(vin(i * felt + felt * 0.24, felt * 0.52, 3.4, 4.6)); }
    if (erhverv) u.push(pl("tag a", [[0, 0, h], [L, 0, h], [L, B, h], [0, B, h]]));
    else { const o = 0.35; u.push(pl("tag b", [[-o, -o, h - 0.2], [L + o, -o, h - 0.2], [L + o, B / 2, k], [-o, B / 2, k]]), pl("tag a", [[-o, B + o, h - 0.2], [L + o, B + o, h - 0.2], [L + o, B / 2, k], [-o, B / 2, k]])); }
    if (t) { const X = L + tl, g = bygges ? " bygges" : ""; u.push(`<g class="til${g}">`, pl("ny a", [[L, B, 0], [X, B, 0], [X, B, th], [L, B, th]]), pl("ny b", [[X, y0, 0], [X, B, 0], [X, B, th], [X, y0, th]]), pl("ny c", [[L, y0, th], [X, y0, th], [X, B, th], [L, B, th]]), tl > 1.6 ? pl("rude", [[L + tl * 0.18, B, 0.15], [X - tl * 0.18, B, 0.15], [X - tl * 0.18, B, 2.1], [L + tl * 0.18, B, 2.1]]) : "", "</g>"); }
  }
  const P = [...jord, [L / 2, B / 2, k], [0, 0, k]].map((p) => SKRIN(...p)), xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), x0 = Math.min(...xs) - 0.4, yy = Math.min(...ys) - 0.4;
  return `<svg class="ejd-hus" viewBox="${x0.toFixed(1)} ${yy.toFixed(1)} ${(Math.max(...xs) - x0 + 0.4).toFixed(1)} ${(Math.max(...ys) - yy + 0.4).toFixed(1)}" ${titel ? `role="img" aria-label="${titel.replace(/[<>&"]/g, "")}"` : 'aria-hidden="true"'}>${u.join("")}</svg>`;
}
/** Huset til en ejendom på tværs af siderne. */
export function husFor(p, titel = "") {
  const c = p.bolig?.case || {}, e = p.ejendom, s = p.sager?.find((x) => !x.afsluttet), n = (v) => Number(String(v ?? "").replace(",", ".")) || 0;
  return husSVG({ m2: n(e?.boligareal) || n(c.boligareal), tilbyg: s ? (["tilbyg", "smaabyg"].includes(s.arbejde) ? n(s.m2) : 0) : e ? 0 : n(c.tilbyg_m2), type: e?.type || "bolig", bygges: !!s, titel });
}
