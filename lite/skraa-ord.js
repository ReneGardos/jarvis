// Skrå vægge med ét greb eller med ord: karnap på en væg ("sæt en karnap på stuen mod syd, 3 m bred") og afskåret hjørne ("skær hjørnet mod sydøst af med 2 m").
import { wallGeom } from "./cad.js";
import { outwardSign } from "./cad-build.js";
import { detectRooms } from "./cad-plan.js";
import { erSkraa, friLoop } from "./fri-form.js";

const r1 = (v) => Math.round(v * 10) / 10, kopi = (m) => JSON.parse(JSON.stringify(m)), taet = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 8, m1 = (v) => (v / 1000).toLocaleString("da-DK", { maximumFractionDigits: 2 }) + " m";
/** Stykket [fra, til] af en væg med de åbninger, der er plads til. */
function stykke(w, g, fra, til) { const p = (d) => [r1(w.x1 + g.ux * d), r1(w.y1 + g.uy * d)], a = p(fra), b = p(til); return { ...w, x1: a[0], y1: a[1], x2: b[0], y2: b[1], openings: (w.openings || []).filter((o) => o.pos - o.width / 2 >= fra - 1 && o.pos + o.width / 2 <= til + 1).map((o) => ({ ...o, pos: r1(o.pos - fra) })) }; }
const tjek = (n) => { if (!friLoop(n)) throw new Error("Ydervæggene danner ikke et lukket omrids, så jeg kan ikke lægge gulv og tag på. Luk hjørnerne først."); return n; };

/** Hvor på væg i støder skillevægge til? (mm fra væggens start) */
const stoed = (m, w, g) => (m.walls || []).filter((q) => q.type === "int").flatMap((q) => [[q.x1, q.y1], [q.x2, q.y2]]).filter(([x, y]) => Math.abs((x - w.x1) * g.nx + (y - w.y1) * g.ny) < (w.thickness || 300) / 2 + 120).map(([x, y]) => (x - w.x1) * g.ux + (y - w.y1) * g.uy).filter((d) => d > 0 && d < g.len);
/** Karnap: tre vægge skudt ud fra væg i. bredde langs væggen, dybde ud, siderne 45° (eller stejlere, når den er smal). Vinduer i alle tre. */
export function karnap(m, i, { pos = null, bredde = 3000, dybde = 900 } = {}) {
  const w = m.walls?.[i]; if (!w || w.type === "int") throw new Error("En karnap skal sidde på en ydervæg."); if ((m.floors || 1) > 1 || m.annex) throw new Error("Karnap kan kun sættes på et hus i ét plan uden tilbygning endnu.");
  const g = wallGeom(w), t = w.thickness || 300, B = Math.min(bredde, g.len - 2 * t - 200); if (B < 1500) throw new Error(`Væggen er for kort til en karnap – der skal være mindst ${m1(1500 + 2 * t + 200)}.`); if (dybde < 400 || dybde > 2500) throw new Error("En karnap skal være mellem 0,4 og 2,5 m dyb.");
  const c = Math.max(t + 100 + B / 2, Math.min(g.len - t - 100 - B / 2, pos ?? g.len / 2)), a = c - B / 2, b = c + B / 2, s = outwardSign(w, m), ind = Math.min(dybde, B * 0.3), P = (d, o) => [r1(w.x1 + g.ux * d + g.nx * s * o), r1(w.y1 + g.uy * d + g.ny * s * o)], Q = [P(a, 0), P(a + ind, dybde), P(b - ind, dybde), P(b, 0)];
  if (stoed(m, w, g).some((d) => d > a - 60 && d < b + 60)) throw new Error("En skillevæg støder til væggen dér. Gør karnappen smallere, eller vælg et andet sted.");
  const h = (m.wallHeight || 2500), vin = (l) => { const br = Math.floor((l - t - 300) / 100) * 100; return br >= 500 ? [{ type: "window", pos: r1(l / 2), width: Math.min(br, 2400), height: Math.min(1500, h - 900), sill: 600 }] : []; };
  const nye = [0, 1, 2].map((k) => ({ ...w, x1: Q[k][0], y1: Q[k][1], x2: Q[k + 1][0], y2: Q[k + 1][1], openings: vin(Math.hypot(Q[k + 1][0] - Q[k][0], Q[k + 1][1] - Q[k][1])) }));
  const n = kopi(m); n.walls.splice(i, 1, stykke(w, g, 0, a), ...nye, stykke(w, g, b, g.len)); const vaek = (w.openings || []).length - n.walls[i].openings.length - n.walls[i + 4].openings.length; if (n.roof) delete n.roofParts; return { m: tjek(n), vaek, bredde: B };
}
/** Skær et hjørne af: de to vægge forkortes d mm, og en skrå væg lukker. */
export function skaerHjoerne(m, p, d = 1500) {
  const W = (m.walls || []).map((w, i) => ({ w, i })).filter(({ w }) => w.type !== "int" && (taet([w.x1, w.y1], p) || taet([w.x2, w.y2], p))); if (W.length !== 2) throw new Error("Der skal mødes netop to ydervægge i hjørnet."); if ((m.floors || 1) > 1 || m.annex) throw new Error("Hjørner kan kun skæres af på et hus i ét plan uden tilbygning endnu.");
  const n = kopi(m), E = []; for (const { w, i } of W) { const g = wallGeom(w), start = taet([w.x1, w.y1], p); if (g.len < d + 800) throw new Error(`Væggen er for kort til at skære ${m1(d)} af.`); if ((w.openings || []).some((o) => (start ? o.pos - o.width / 2 < d + 100 : o.pos + o.width / 2 > g.len - d - 100))) throw new Error("Der sidder en dør eller et vindue for tæt på hjørnet. Flyt det først, eller skær mindre af."); n.walls[i] = start ? stykke(w, g, d, g.len) : stykke(w, g, 0, g.len - d); E.push(start ? [n.walls[i].x1, n.walls[i].y1] : [n.walls[i].x2, n.walls[i].y2]); }
  n.walls.push({ ...W[0].w, x1: E[0][0], y1: E[0][1], x2: E[1][0], y2: E[1][1], openings: [] }); delete n.roofParts; return { m: tjek(n) };
}

const TAL = "(\\d+(?:[.,]\\d+)?) ?(mm|cm|meter|m)(?![\\p{L}²2])", mm = (v, u) => Math.round(+v.replace(",", ".") * (u === "mm" ? 1 : u === "cm" ? 10 : 1000)), RET = { nord: [0, 1], syd: [0, -1], øst: [1, 0], vest: [-1, 0] };
/** "sæt en karnap på stuen mod syd" / "skær hjørnet mod sydøst af med 2 m" → { m, changed, tekst } eller null. */
export function skraaFraTekst(text, m) {
  const t = ` ${String(text || "").toLowerCase().replace(/[.!?]+(\s|$)/g, " ")} `, fejl = (e) => ({ m, changed: false, tekst: "⚠️ " + e }); if (!m?.walls?.length || t.length > 200 || /\?|hvad|hvor meget|hvorfor/.test(t)) return null;
  if (/\bkarnap/.test(t)) {
    if (!/(?:sæt|lav|byg|tilføj|tegn|giv|indsæt|vil (?:gerne )?have|skal have)/.test(t) || /fjern|slet/.test(t)) return null; const side = /(nord|syd|øst|vest)/.exec(t)?.[1], rooms = (() => { try { return detectRooms(m); } catch { return []; } })(), rum = [...rooms].sort((a, b) => b.name.length - a.name.length).find((r) => t.includes(r.name.toLowerCase())) || (/spise|stue|alrum|køkken/.test(t) ? rooms.find((r) => /stue|alrum/i.test(r.name)) : null) || (!/ på | i /.test(t) || side ? rooms.find((r) => /stue|alrum/i.test(r.name)) || rooms[0] : null);
    if (!rum) return fejl(`Jeg kan ikke finde rummet. Rummene er: ${[...new Set(rooms.map((r) => r.name))].join(", ") || "ingen endnu"}.`);
    const br = new RegExp(`${TAL} (?:bred|lang)`, "u").exec(t), dy = new RegExp(`${TAL} (?:dyb|ud)`, "u").exec(t), en = !br && !dy && new RegExp(TAL, "u").exec(t), bredde = br ? mm(br[1], br[2]) : en ? mm(en[1], en[2]) : 3000, dybde = dy ? mm(dy[1], dy[2]) : 900, B = rum.bbox;
    const K = m.walls.map((w, i) => { if (w.type === "int" || erSkraa(w)) return null; const g = wallGeom(w), s = outwardSign(w, m), n = [g.nx * s, g.ny * s], T = (w.thickness || 300) / 2 + 260, v = Math.abs(g.uy) > 0.5; if (side && n[0] * RET[side][0] + n[1] * RET[side][1] < 0.9) return null; const kant = v ? (n[0] > 0 ? B.x1 : B.x0) : n[1] > 0 ? B.y1 : B.y0; if (Math.abs((v ? w.x1 : w.y1) - kant) > T) return null; const p0 = v ? w.y1 : w.x1, sg = v ? g.uy : g.ux, d = [((v ? B.y0 : B.x0) - p0) * sg, ((v ? B.y1 : B.x1) - p0) * sg].sort((a, b) => a - b), a = Math.max(0, d[0]), b = Math.min(g.len, d[1]); if (b - a < 1500) return null; const s2 = [a, ...stoed(m, w, g).filter((d) => d > a + 60 && d < b - 60).flatMap((d) => [d - 120, d + 120]).sort((x, y) => x - y), b], ud = []; for (let q = 0; q < s2.length; q += 2) { const c = (s2[q] + s2[q + 1]) / 2, x = w.x1 + g.ux * c - n[0] * T, y = w.y1 + g.uy * c - n[1] * T; if (s2[q + 1] - s2[q] > 1700 && (rum.rects?.length ? rum.rects : [B]).some((r) => x > r.x0 - 5 && x < r.x1 + 5 && y > r.y0 - 5 && y < r.y1 + 5)) ud.push({ i, a: s2[q], b: s2[q + 1], doer: (w.openings || []).some((o) => o.type === "door" && o.pos > s2[q] && o.pos < s2[q + 1]) }); } return ud; }).flat().filter(Boolean).sort((x, y) => x.doer - y.doer || y.b - y.a - (x.b - x.a));
    if (!K.length) return fejl(`${rum.name} har ingen ydervæg${side ? ` mod ${side}` : ""}, der er lang nok til en karnap.`); try { const k = K[0], r = karnap(m, k.i, { pos: (k.a + k.b) / 2, bredde: Math.min(bredde, k.b - k.a - 200), dybde }); return { m: r.m, changed: true, tekst: `✓ Karnap på ${rum.name}, ${m1(r.bredde)} bred og ${m1(dybde)} dyb, med vinduer på alle tre sider.${r.vaek ? ` ${r.vaek} ${r.vaek === 1 ? "åbning" : "åbninger"} i væggen er taget ud.` : ""}` }; } catch (e) { return fejl(e.message); }
  }
  const h = /hjørnet?/.test(t) && /(?:skær|kap|affas|skrå)/.test(t) && !/karnap/.test(t) ? /(nord|syd)[ -]?(øst|vest)/.exec(t) : null; if (!h) return null;
  const q = new RegExp(TAL, "u").exec(t), d = q ? mm(q[1], q[2]) : 1500, dir = [h[2] === "øst" ? 1 : -1, h[1] === "nord" ? 1 : -1], P = m.walls.filter((w) => w.type !== "int").flatMap((w) => [[w.x1, w.y1], [w.x2, w.y2]]).sort((a, b) => b[0] * dir[0] + b[1] * dir[1] - a[0] * dir[0] - a[1] * dir[1])[0];
  try { return { m: skaerHjoerne(m, P, d).m, changed: true, tekst: `✓ Hjørnet mod ${h[1]}${h[2]} er skåret ${m1(d)} af på hver side. Den nye væg er ${m1(d * Math.SQRT2)} lang.` }; } catch (e) { return fejl(e.message); }
}
