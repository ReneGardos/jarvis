// Vægge, der mødes rigtigt: hjørner (L), T-samlinger, vægge på linje, klip, forlæng, del, rundt og skåret hjørne – og find selv det, der ikke er lukket.
// Rene funktioner. Åbninger bliver, hvor de er i verden, og vinduer på etagerne ovenpå følger med (erstat i bue-vaeg.js).
import { r3, wallGeom } from "./cad.js";
import { erstat, tegnBue } from "./bue-vaeg.js";
import { lineHit, MIN_WALL } from "./cad-edit.js";

const geo = (w) => { try { return wallGeom(w); } catch { return null; } }, T = (w) => (w.thickness || 300) / 2, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const ende = (w, e) => (e === 1 ? [w.x1, w.y1] : [w.x2, w.y2]), cm = (v) => `${String(Math.round(v / 10)).replace(".", ",")} cm`;
/** Ydervæggene er fælles for alle etager og rettes i stueplanet. Buede vægge er stykker, der hører sammen. */
export function vagt(m, ids) { for (const i of ids) { const w = m.walls?.[i]; if (!w) throw new Error("Væggen findes ikke."); if (m._level && w.type !== "int") throw new Error("Ydervæggene er fælles for alle etager. Ret dem i stueplanet."); if (w.bue) throw new Error("Det virker kun på lige vægge. Vælg buen, og tryk Gør lige først."); } }
const passer = (ops, len) => { const S = [...ops].sort((a, b) => a.pos - b.pos); return S.every((o, k) => o.pos - o.width / 2 > -1 && o.pos + o.width / 2 < len + 1 && (!k || o.pos - S[k - 1].pos >= (o.width + S[k - 1].width) / 2 - 1)); };
/** Giv væg i nye ender på samme linje. kast: åbninger, der falder udenfor, giver en fejl i stedet for at forsvinde. */
export function saetEnder(m, i, a, b, { kast = true } = {}) {
  const w = m.walls[i], g = geo(w), len = dist(a, b); if (len < MIN_WALL) throw new Error("Væggen ville blive for kort.");
  const u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], flyt = (ops) => (ops || []).map((o) => ({ ...o, pos: r3((w.x1 + g.ux * o.pos - a[0]) * u[0] + (w.y1 + g.uy * o.pos - a[1]) * u[1]) })), inde = (ops) => ops.filter((o) => o.pos - o.width / 2 > -1 && o.pos + o.width / 2 < len + 1);
  const ops = flyt(w.openings); if (kast && !passer(ops, len)) throw new Error("En dør eller et vindue er i vejen.");
  return erstat(m, i, [{ ...w, x1: r3(a[0]), y1: r3(a[1]), x2: r3(b[0]), y2: r3(b[1]), openings: kast ? ops : inde(ops) }], (o) => [inde(flyt(o))]);
}
const saetEnde = (m, i, e, p) => { const w = m.walls[i]; return e === 1 ? saetEnder(m, i, p, [w.x2, w.y2]) : saetEnder(m, i, [w.x1, w.y1], p); };
export const fjern = (m, i) => erstat(m, i, [], () => []);

/** Rører punktet væggen v? */
const paa = (v, p, luft = 3) => { const g = geo(v); if (!g) return false; const s = (p[0] - v.x1) * g.ux + (p[1] - v.y1) * g.uy, d = Math.abs((p[0] - v.x1) * g.nx + (p[1] - v.y1) * g.ny); return d <= T(v) + luft && s >= -T(v) - luft && s <= g.len + T(v) + luft; };
const paaLinje = (a, b, tol = 20) => { const g = geo(a), h = geo(b); return !!g && !!h && Math.abs(g.ux * h.uy - g.uy * h.ux) < 0.01 && Math.abs((b.x1 - a.x1) * g.nx + (b.y1 - a.y1) * g.ny) <= tol; };
const spaend = (a, b) => { const g = geo(a), s = [[b.x1, b.y1], [b.x2, b.y2]].map((p) => (p[0] - a.x1) * g.ux + (p[1] - a.y1) * g.uy); return [Math.min(...s), Math.max(...s), g.len]; };

/** Hvor mødes væggene ikke, som de skal? → [{ id, slags: "hul"|"stikker"|"hjoerne"|"dobbelt", i, k, p, q, afst, tekst }] */
export function fejl(m, { tol = 300 } = {}) {
  const W = m.walls || [], ud = [], loes = [];
  W.forEach((w, i) => { const g = geo(w); if (!g || w.bue || (m._level && w.type !== "int")) return;
    W.forEach((v, k) => { if (k <= i || v.bue || !paaLinje(w, v)) return; const [lo, hi, L] = spaend(w, v), fl = Math.min(hi, L) - Math.max(lo, 0); if (fl > Math.max(T(w), T(v)) + 60) ud.push({ id: `dobbelt-${i}-${k}`, slags: "dobbelt", i, k, p: [w.x1 + g.ux * Math.max(lo, 0), w.y1 + g.uy * Math.max(lo, 0)], q: [w.x1 + g.ux * Math.min(hi, L), w.y1 + g.uy * Math.min(hi, L)], afst: fl, tekst: `To vægge ligger oven i hinanden (${cm(fl)})` }); });
    for (const e of [1, 2]) { const p = ende(w, e), ud1 = e === 2 ? 1 : -1; let hul = null, stik = null, fri = true;
      W.forEach((v, k) => { if (k === i) return; if (paa(v, p)) fri = false; const h = lineHit(w, v), gv = geo(v); if (!h || !gv || h.u < -T(w) / gv.len - 0.001 || h.u > 1 + T(w) / gv.len + 0.001) return; const s = (h.t * g.len - (e === 2 ? g.len : 0)) * ud1;   // s > 0: væggen mangler s i at nå midten af v; s < 0: den går forbi
        if (s > T(v) + 3 && s - T(v) <= tol && (!hul || s < hul.s)) hul = { s, k, h, a: s - T(v) }; if (s < -T(v) - 3 && -s - T(v) <= tol && -s < g.len / 2 && (!stik || -s < stik.s)) stik = { s: -s, k, h, a: -s - T(v) }; });
      if (!fri) continue; if (stik) ud.push({ id: `stik-${i}-${e}`, slags: "stikker", i, e, k: stik.k, p, q: [stik.h.x, stik.h.y], afst: stik.a, tekst: `Væggen stikker ${cm(stik.a)} forbi` });
      else if (hul) ud.push({ id: `hul-${i}-${e}`, slags: "hul", i, e, k: hul.k, p, q: [hul.h.x, hul.h.y], afst: hul.a, tekst: `Væggen mangler ${cm(hul.a)}` }); else loes.push({ i, e, p }); } });
  // To løse ender, hvis linjer mødes i nærheden af dem begge, eller som ligger på samme linje
  for (let a = 0; a < loes.length; a++) for (let b = a + 1; b < loes.length; b++) { const A = loes[a], B = loes[b]; if (A.i === B.i || A.brugt || B.brugt) continue; const w = W[A.i], v = W[B.i], d = dist(A.p, B.p); if (d > tol * 1.5) continue;
    if (paaLinje(w, v)) { ud.push({ id: `hjoerne-${A.i}-${B.i}`, slags: "hjoerne", i: A.i, k: B.i, p: A.p, q: B.p, afst: d, tekst: `Hul på ${cm(d)} mellem to vægge` }); A.brugt = B.brugt = true; continue; }
    const h = lineHit(w, v); if (h && dist([h.x, h.y], A.p) <= tol && dist([h.x, h.y], B.p) <= tol && d > 2) { ud.push({ id: `hjoerne-${A.i}-${B.i}`, slags: "hjoerne", i: A.i, k: B.i, ei: A.e, ek: B.e, p: A.p, q: B.p, afst: d, tekst: `Hjørnet er åbent (${cm(d)})` }); A.brugt = B.brugt = true; } }
  return ud;
}
/** Ret én af fejlene. */
export function retFejl(m, f) {
  if (f.slags === "dobbelt" || (f.slags === "hjoerne" && !f.ei)) return paaEnLinje(m, f.i, f.k); if (f.slags === "hjoerne") { const h = lineHit(m.walls[f.i], m.walls[f.k]); return saetEnde(saetEnde(m, f.i, f.ei, [h.x, h.y]), f.k, f.ek, [h.x, h.y]); } return saetEnde(m, f.i, f.e, f.q);
}
/** Ret alle samlinger på én gang. kun = Set af vægnumre. → { m, antal, tilbage, tekst } */
export function retAlle(m, { tol = 300, kun = null } = {}) {
  let n = m, antal = 0; const opgivet = new Set(), noegle = (f) => `${f.slags}|${f.p.map(Math.round)}`;
  if (!kun) for (let q = 0; q < 300; q++) { const f = fejl(n, { tol }).find((x) => !opgivet.has(noegle(x))); if (!f) break; try { n = retFejl(n, f); antal++; } catch { opgivet.add(noegle(f)); } }
  else for (let q = 0; q < 60; q++) { const f = fejl(n, { tol }).find((x) => x.slags !== "dobbelt" && (kun.has(x.i) || (x.slags === "hjoerne" && kun.has(x.k))) && !opgivet.has(noegle(x))); if (!f) break; const foer = n.walls.length; try { n = retFejl(n, f); antal++; } catch { opgivet.add(noegle(f)); } if (n.walls.length !== foer) break; }
  return { m: n, antal, tilbage: opgivet.size, tekst: antal ? `${antal} ${antal === 1 ? "samling" : "samlinger"} rettet${opgivet.size ? `, ${opgivet.size} skal rettes i hånden` : ""}` : opgivet.size ? "En dør eller et vindue er i vejen" : "Alle vægge mødes, som de skal" };
}

/** To vægge på samme linje bliver til én – også hen over et hul. Åbningerne beholder deres plads. */
export function paaEnLinje(m, i, k) {
  vagt(m, [i, k]); const a = m.walls[i], b = m.walls[k]; if ((a.type === "int") !== (b.type === "int")) throw new Error("En ydervæg og en indervæg kan ikke blive til én væg."); if (!paaLinje(a, b, 60)) throw new Error("Væggene ligger ikke på samme linje.");
  const g = geo(a), [lo, hi, L] = spaend(a, b), s0 = Math.min(0, lo), s1 = Math.max(L, hi), pkt = (s) => [r3(a.x1 + g.ux * s), r3(a.y1 + g.uy * s)], h = geo(b), til = (w, gw, o) => ({ ...o, pos: r3((w.x1 + gw.ux * o.pos - pkt(s0)[0]) * g.ux + (w.y1 + gw.uy * o.pos - pkt(s0)[1]) * g.uy) }), vendt = g.ux * h.ux + g.uy * h.uy < 0, fraB = (o) => { const q = til(b, h, o); if (vendt && o.type === "door") { q.vend = !o.vend; q.hs = !o.hs; } return q; };
  const flet = (A, B) => { const ud = [...A.map((o) => til(a, g, o))]; for (const o of B.map(fraB)) if (!ud.some((q) => Math.abs(q.pos - o.pos) < (q.width + o.width) / 2)) ud.push(o); return ud.sort((p, q) => p.pos - q.pos); };
  const xb = m.walls.slice(0, k).filter((q) => q.type !== "int").length, lvB = new Map(Object.entries(m.levels || {}).map(([l, lv]) => [l, b.type !== "int" ? lv?.ext?.[xb] || [] : []])); const L2 = [...lvB.values()]; let nr = 0;
  const [p, q] = [pkt(s0), pkt(s1)], ny = { ...a, x1: p[0], y1: p[1], x2: q[0], y2: q[1], openings: flet(a.openings || [], b.openings || []) };
  const levMedExt = Object.values(m.levels || {}).map((lv, x) => (lv?.ext ? x : -1)).filter((x) => x >= 0); const n = erstat(m, i, [ny], (o) => [flet(o, L2[levMedExt[nr++]] || [])]); return fjern(n, k);
}

/** Skæringen og hvilken ende af w, der skal derhen. p = der, hvor fingeren trykkede: den side bliver stående. */
const endeTil = (w, h, p) => { const g = geo(w), s = p ? (p[0] - w.x1) * g.ux + (p[1] - w.y1) * g.uy : null, hs = h.t * g.len; if (s !== null && hs > 0 && hs < g.len) return s < hs ? 2 : 1; return hs > g.len / 2 ? 2 : 1; };
/** Saml to vægge. Jarvis vælger selv: på linje → én væg, ellers T-samling eller hjørne. → { m, art, tekst } */
export function samlTo(m, i, k, { pi = null, pk = null } = {}) {
  if (i === k) throw new Error("Tryk på en anden væg."); vagt(m, [k].filter((q) => !(m._level && m.walls[q]?.type !== "int"))); vagt(m, [i].filter((q) => !(m._level && m.walls[q]?.type !== "int")));
  const a = m.walls[i], b = m.walls[k]; if (paaLinje(a, b, 60)) return { m: paaEnLinje(m, i, k), art: "linje", tekst: "Samlet til én væg" };
  const h = lineHit(a, b); if (!h) throw new Error("Væggene løber ved siden af hinanden og mødes aldrig. Tegn en væg imellem dem."); const X = [h.x, h.y], ga = geo(a), gb = geo(b), midtI = (t, g, v) => t * g.len > T(v) + 100 && t * g.len < g.len - T(v) - 100, iA = midtI(h.t, ga, b), iB = midtI(h.u, gb, a);
  const faelles = (q) => m._level && m.walls[q].type !== "int", ret = (n, q, w, t, p) => { if (faelles(q)) throw new Error("Ydervæggene er fælles for alle etager. Ret dem i stueplanet."); return saetEnde(n, q, endeTil(w, { t }, p), X); };
  if (iA && iB) throw new Error("Væggene krydser allerede hinanden. Brug Trim til at fjerne et stykke.");
  const aab = (w, t) => ((w.openings || []).some((o) => Math.abs(o.pos - t * geo(w).len) < o.width / 2) ? ". Der sidder en dør eller et vindue på stedet" : "");
  if (iB) return { m: ret(m, i, a, h.t, pi), art: "T", tekst: "T-samling: den første væg går nu helt ud til den anden" + aab(b, h.u) }; if (iA) return { m: ret(m, k, b, h.u, pk), art: "T", tekst: "T-samling: den anden væg går nu helt ud til den første" + aab(a, h.t) };
  return { m: ret(ret(m, i, a, h.t, pi), k, b, h.u, pk), art: "L", tekst: "Hjørnet er lukket" };
}
/** Hjørne mellem to vægge: skarpt (r = 0), rundt (radius) eller skåret (r = hvor meget af hver væg). */
export function hjoerne(m, i, k, { pi = null, pk = null, r = 0, slags = "rund" } = {}) {
  if (i === k) throw new Error("Tryk på to forskellige vægge."); vagt(m, [i, k]); const a = m.walls[i], b = m.walls[k], h = lineHit(a, b); if (!h) throw new Error("Væggene er parallelle og har intet hjørne.");
  const X = [h.x, h.y], ea = endeTil(a, h, pi), eb = endeTil(b, { t: h.u }, pk), fra = (w, e) => ende(w, 3 - e), uA = (() => { const f = fra(a, ea), l = dist(f, X) || 1; return [(f[0] - X[0]) / l, (f[1] - X[1]) / l]; })(), uB = (() => { const f = fra(b, eb), l = dist(f, X) || 1; return [(f[0] - X[0]) / l, (f[1] - X[1]) / l]; })();
  if (!(r > 0)) return { m: saetEnde(saetEnde(m, i, ea, X), k, eb, X), tekst: "Hjørnet er lukket" };
  const v = Math.acos(Math.max(-1, Math.min(1, uA[0] * uB[0] + uA[1] * uB[1]))), d = slags === "rund" ? r / Math.tan(v / 2) : r, A = [X[0] + uA[0] * d, X[1] + uA[1] * d], B = [X[0] + uB[0] * d, X[1] + uB[1] * d];
  if (d > dist(fra(a, ea), X) - MIN_WALL || d > dist(fra(b, eb), X) - MIN_WALL) throw new Error("Væggene er for korte til det mål."); let n = saetEnde(saetEnde(m, i, ea, A), k, eb, B); const { openings: _o, bid: _b, ...stil } = a; void _o; void _b;
  if (slags === "rund") { const z = [uA[0] + uB[0], uA[1] + uB[1]], l = Math.hypot(...z), c = r / Math.sin(v / 2), p = [X[0] + (z[0] / l) * (c - r), X[1] + (z[1] / l) * (c - r)]; n = tegnBue(n, A, B, p, stil).m; } else n = { ...n, walls: [...n.walls, { ...stil, x1: r3(A[0]), y1: r3(A[1]), x2: r3(B[0]), y2: r3(B[1]), openings: [] }] };
  if (a.type !== "int" && n.levels) { const antal = n.walls.filter((w) => w.type !== "int").length; n = JSON.parse(JSON.stringify(n)); for (const lv of Object.values(n.levels)) if (lv?.ext) while (lv.ext.length < antal) lv.ext.push([]); } delete n.roofParts;
  return { m: n, tekst: slags === "rund" ? `Rundt hjørne, radius ${cm(r)}` : `Hjørnet er skåret ${cm(r)}` };
}

/** Steder på væg i, hvor andre vægge møder eller krydser den (mm fra start). */
export function moeder(m, i) { const w = m.walls[i], g = geo(w), ud = []; (m.walls || []).forEach((v, k) => { if (k === i) return; const h = lineHit(w, v), gv = geo(v); if (!h || !gv) return; const o = T(w) + 5; if (h.u * gv.len < -o || h.u * gv.len > gv.len + o) return; const s = h.t * g.len; if (s > 1 && s < g.len - 1) ud.push(s); }); return ud.sort((a, b) => a - b); }
/** Trim som i AutoCAD: fjern netop det stykke af væggen, fingeren ramte – også midt i den. Døre og vinduer i stykket forsvinder med. */
export function klip(m, i, p) {
  vagt(m, [i]); const w = m.walls[i], g = geo(w), s = (p[0] - w.x1) * g.ux + (p[1] - w.y1) * g.uy, C = moeder(m, i).filter((c) => c > T(w) / 2 && c < g.len - T(w) / 2), lo = [...C].reverse().find((c) => c < s) ?? null, hi = C.find((c) => c >= s) ?? null;
  if (lo === null && hi === null) throw new Error("Ingen vægge krydser her. Brug Slet for at fjerne hele væggen."); const dele = [lo !== null ? [0, lo] : null, hi !== null ? [hi, g.len] : null].filter((d) => d && d[1] - d[0] >= MIN_WALL), pkt = (q) => [r3(w.x1 + g.ux * q), r3(w.y1 + g.uy * q)];
  const til = (ops) => dele.map(([a, b]) => (ops || []).filter((o) => o.pos - o.width / 2 >= a - 1 && o.pos + o.width / 2 <= b + 1).map((o) => ({ ...o, pos: r3(o.pos - a) }))), O = til(w.openings), tabt = (w.openings || []).length - O.flat().length;
  return { m: erstat(m, i, dele.map(([a, b], q) => { const [A, B] = [pkt(a), pkt(b)], { bid, ...rest } = w; return { ...rest, ...(bid && !q ? { bid } : {}), x1: A[0], y1: A[1], x2: B[0], y2: B[1], openings: O[q] }; }), til), tabt, tekst: `Stykket er fjernet${tabt ? ` sammen med ${tabt} ${tabt === 1 ? "åbning" : "åbninger"}` : ""}` };
}
/** Forlæng den ende, der er tættest på fingeren, til den næste væg. */
export function forlaeng(m, i, p, maks = 20000) {
  vagt(m, [i]); const w = m.walls[i], g = geo(w), e = dist(p, [w.x1, w.y1]) < dist(p, [w.x2, w.y2]) ? 1 : 2; let bedst = null;
  (m.walls || []).forEach((v, k) => { if (k === i) return; const h = lineHit(w, v), gv = geo(v); if (!h || !gv || h.u * gv.len < -T(v) - 1 || h.u * gv.len > gv.len + T(v) + 1) return; const s = e === 2 ? h.t * g.len - g.len : -h.t * g.len; if (s > T(v) + 1 && s <= maks && (!bedst || s < bedst.s)) bedst = { s, h }; });
  if (!bedst) throw new Error("Der er ingen væg at forlænge hen til i den retning."); return { m: saetEnde(m, i, e, [bedst.h.x, bedst.h.y]), tekst: `Forlænget ${cm(bedst.s)}` };
}
/** Del væggen, hvor fingeren trykkede. Er der en væg eller midten tæt på, deles der præcis dér. */
export function del(m, i, p, fang = 200) {
  vagt(m, [i]); const w = m.walls[i], g = geo(w); let s = (p[0] - w.x1) * g.ux + (p[1] - w.y1) * g.uy; const F = [...moeder(m, i), g.len / 2].sort((a, b) => Math.abs(a - s) - Math.abs(b - s))[0]; s = Math.abs(F - s) <= fang ? F : Math.round(s / 10) * 10; if (s < MIN_WALL || s > g.len - MIN_WALL) throw new Error("Tryk længere inde på væggen.");
  const rammer = (o) => Math.abs(o.pos - s) < o.width / 2; if ((w.openings || []).some(rammer)) throw new Error("Der sidder en dør eller et vindue, hvor væggen skal deles."); const til = (ops) => [ops.filter((o) => o.pos <= s && !rammer(o)), ops.filter((o) => o.pos > s && !rammer(o)).map((o) => ({ ...o, pos: r3(o.pos - s) }))], O = til(w.openings || []), q = [r3(w.x1 + g.ux * s), r3(w.y1 + g.uy * s)], { bid: _b, ...rest } = w; void _b;
  return { m: erstat(m, i, [{ ...w, x2: q[0], y2: q[1], openings: O[0] }, { ...rest, x1: q[0], y1: q[1], openings: O[1] }], til), p: q, tekst: `Delt i ${cm(s)} og ${cm(g.len - s)}` };
}
/** En nytegnet væg (den sidste i listen) går selv det sidste stykke ud til den væg, den næsten rammer. */
export function samlNy(m, luft = 120) { const i = m.walls.length - 1; if (i < 1) return m; try { return retAlle(m, { tol: luft, kun: new Set([i]) }).m; } catch { return m; } }
