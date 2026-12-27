// Tagetagens indretning: forslag til skunkvægge, trappe, rum, gavlvinduer og tagvinduer, og kontrollen af hvert rum.
// Planen ligger i m.levels.tag og tegnes som enhver anden etage (levels.js). Rene funktioner, mål i mm.
import { bounds, floorsOf, wallGeom } from "./cad.js";
import { itemBox } from "./cad-items.js";
import { rumAf } from "./inst-grund.js";
import { harLoft, itemsOn, levelView, mergeLevel, stairDir } from "./levels.js";
import { roofPlan } from "./roof3d.js";
import { hoejdeI, MAAL, saetTagetage, tagdele, kvistRude } from "./tagetage.js";

const SKUNK = 1000, GANG = 1100, IND = 100, uid = () => Math.random().toString(36).slice(2, 9), r10 = (v) => Math.round(v / 10) * 10;
export const erSkunk = (navn) => /skunk/i.test(navn || "");

/** Kan man redde sig ud ad et tagvindue eller en kvist? Fri åbning mindst 0,5 × 0,6 m, tilsammen 1,5 m, og højst 1,2 m over gulvet. */
export function tagRedning(d) {
  if (d.fejl) return { ok: false }; const K = d.type === "kvist" ? kvistRude(d) : null; if (d.type === "kvist" && !K) return { ok: false };
  const b = K ? K.b - 160 : d.br - 120, h = K ? K.z1 - K.z0 - 160 : d.laengde - 120, bryst = K ? K.z0 : d.under; return { b, h, bryst, glas: Math.max(0, ((b - 20) * (h - 20)) / 1e6), ok: b >= 500 && h >= 600 && b + h >= 1500 && bryst <= 1200 };
}
/** Rummene i tagetagen med gulv, hvor der er 2,3 m fri højde: [{ navn, areal, staa, kind, r }]. */
export function loftRum(m) {
  if (!harLoft(m)) return []; const v = levelView(m, floorsOf(m)), H = hoejdeI(m);
  return rumAf(v).filter((r) => !erSkunk(r.name)).map((r) => { let n = 0; for (const q of r.dele) for (let x = q.x0 + 50; x < q.x1; x += 100) for (let y = q.y0 + 50; y < q.y1; y += 100) if (H(x, y) >= MAAL.staa) n++; return { navn: r.name, areal: Math.round(r.areal * 10) / 10, staa: Math.round(n) / 100, kind: r.kind, r }; });
}
/** Trappen op til tagetagen: ligger den i den øverste etage, og er der ståhøjde, hvor den ender? */
export function loftTrappe(m) { const t = itemsOn(m, floorsOf(m) - 1).find((q) => q.type === "trappe"); if (!t) return null; const D = stairDir(t), k = (t.d || 3000) / 2 - 300, H = hoejdeI(m)(t.x + D[0] * k, t.y + D[1] * k); return { t, hoejde: H, ok: H >= 1900 }; }

/** Kontrol af tagetagens plan: [{ id, level, title, text }]. */
export function loftTjek(m) {
  if (!harLoft(m)) return []; const R = loftRum(m), ud = [], add = (id, level, title, text) => ud.push({ id, level, title, text }), k = (v, d = 1) => v.toFixed(d).replace(".", ",");
  const T = loftTrappe(m); add("loft-trappe", T ? (T.ok ? "ok" : "bad") : "warn", "Trappe til tagetagen", T ? (T.ok ? `Trappen ender, hvor der er ${k(Math.min(T.hoejde, 9999) / 1000, 2)} m til skråvæggen.` : `Der er kun ${k(Math.max(0, T.hoejde) / 1000, 2)} m til skråvæggen, hvor trappen ender. Flyt den ind mod tagryggen.`) : "Der er ingen trappe op. Sæt en trappe på etagen under, eller lad Jarvis lave et forslag.");
  if (!R.length || R.every((r) => /^Rum( \d+)?$/.test(r.navn))) { add("tagetage-rum", "warn", "Rum i tagetagen", "Rummene i tagetagen er ikke tegnet. Åbn planen for tagetagen, eller tryk Lav forslag til rum."); return ud; }
  const lave = R.filter((r) => ["vaer", "sove", "stue", "alrum", "koekken"].includes(r.kind) && r.staa < MAAL.staaAreal); add("tagetage-rum", lave.length ? "bad" : "ok", "Rum i tagetagen", lave.length ? `${lave.map((r) => `${r.navn} (${k(r.staa)} m²)`).join(", ")} har under 3,5 m² med 2,3 m fri højde. Gør rummet bredere, eller sæt en kvist.` : `${R.map((r) => `${r.navn} ${k(r.areal)} m²`).join(", ")}. Alle opholdsrum har mindst 3,5 m² med 2,3 m fri højde.`);
  const fejl = tagdele(m).filter((d) => d.fejl); if (fejl.length) add("loft-tag", "bad", "Tagvinduer og kviste", [...new Set(fejl.map((d) => d.fejl))].join(". ") + ".");
  return ud;
}

const over = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
/** Find plads til en lige trappe på den øverste etage: langs rygningen, ved en væg, uden for døre og møbler, og med ståhøjde foroven. */
function findTrappe(m, akse) {
  const k = floorsOf(m) - 1, v = levelView(m, k), H = hoejdeI(m), X = akse === "x", spaer = (v.items || []).map(itemBox); let best = null;
  for (const w of v.walls) for (const o of w.openings || []) if (o.type === "door" || (o.sill || 0) < 600) { let g; try { g = wallGeom(w); } catch { continue; } const c = [w.x1 + g.ux * o.pos, w.y1 + g.uy * o.pos], a = o.width / 2 + 50, q = [[a, 900], [-a, 900], [-a, -900], [a, -900]].map(([p, n]) => [c[0] + g.ux * p + g.nx * n, c[1] + g.uy * p + g.ny * n]); spaer.push({ x0: Math.min(...q.map((p) => p[0])), x1: Math.max(...q.map((p) => p[0])), y0: Math.min(...q.map((p) => p[1])), y1: Math.max(...q.map((p) => p[1])) }); }
  // Oven over trappen fra etagen under er der allerede en skakt
  const ned = k ? itemsOn(m, k - 1).find((q) => q.type === "trappe") : null; if (ned) { const e = [0, 180].map((d) => ({ ...ned, id: "trappe-loft", rot: ((ned.rot || 0) + d) % 360 })).map((t) => { const D = stairDir(t), q = (t.d || 3000) / 2 - 300; return { t, h: H(t.x + D[0] * q, t.y + D[1] * q) }; }).sort((p, q) => q.h - p.h)[0]; if (e.h >= 2000) return e.t; }
  const pris = { gang: 0, entre: 0, alrum: 2, stue: 2, bryggers: 3 };
  for (const loeb of [3500, 3200, 3000]) { for (const r of rumAf(v)) { const p0 = pris[r.kind] ?? (/entr/i.test(r.name) ? 0 : /gang|trappe/i.test(r.name) ? 0 : null); if (p0 == null) continue;
      for (const q of r.dele.length ? r.dele : [r.bbox]) { const l = X ? q.x1 - q.x0 : q.y1 - q.y0, b = X ? q.y1 - q.y0 : q.x1 - q.x0; if (l < loeb + 850 || b < 900 + 850) continue;
        for (const ved of [0, 1]) for (const op of [1, -1]) for (let a = 0; a <= l - loeb; a += 100) { const u0 = (X ? q.x0 : q.y0) + a, t0 = ved ? (X ? q.y1 : q.x1) - 900 : X ? q.y0 : q.x0, B = X ? { x0: u0, x1: u0 + loeb, y0: t0, y1: t0 + 900 } : { x0: t0, x1: t0 + 900, y0: u0, y1: u0 + loeb }; if (spaer.some((s) => over(s, B))) continue;
          const fri = op > 0 ? a : l - loeb - a; if (fri < 800) continue; // plads til at gå ind på trappen forneden
          const top = X ? [op > 0 ? B.x1 - 300 : B.x0 + 300, t0 + 450] : [t0 + 450, op > 0 ? B.y1 - 300 : B.y0 + 300], h = Math.min(H(...top), H(X ? top[0] : t0 + 100, X ? t0 + 100 : top[1]), H(X ? top[0] : t0 + 800, X ? t0 + 800 : top[1])); if (h < 2000) continue;
          const pris2 = p0 * 1000 + Math.max(0, 2300 - h) + Math.min(a, l - loeb - a); if (!best || pris2 < best.p) best = { p: pris2, t: { id: "trappe-loft", type: "trappe", x: r10(X ? u0 + loeb / 2 : t0 + 450), y: r10(X ? t0 + 450 : u0 + loeb / 2), w: 900, d: loeb, rot: X ? (op > 0 ? 270 : 90) : op > 0 ? 0 : 180 } }; } } } if (best) return best.t; }
  return null;
}

/**
 * Forslag til hele tagetagen: skunkvægge ved 1,0 m, trappe, gang, bad og et værelse i hver gavl, gavlvinduer og tagvinduer nok til 10 % dagslys.
 * → { m, tekst, noter } eller { fejl }. Virker på rektangulære huse med sadel- eller valmtag; ellers sættes kun etagen i brug.
 */
export function foreslaaLoft(m0) {
  let m = harLoft(m0) ? m0 : saetTagetage(m0, "ny"); const noter = [], P = (() => { try { return roofPlan(m); } catch { return null; } })(); if (!harLoft(m)) return { fejl: "Taget er fladt. Vælg sadeltag med stejl hældning først." };
  if (!P || P.fri || P.parts.length !== 1 || m.annex || (m.roofParts || []).length > 1) return { fejl: "Jeg kan kun lave et forslag til huse med ét rektangulært tag. Tegn selv rummene på planen for tagetagen." };
  const p = P.parts[0], X = p.axis === "x", H = hoejdeI({ ...m, levels: { ...(m.levels || {}), tag: undefined } }), ext = m.walls.filter((w) => w.type !== "int"), b = bounds({ walls: ext }), t = (ext[0]?.thickness || 300) / 2, midt = X ? (b.minY + b.minY + b.d) / 2 : (b.minX + b.minX + b.w) / 2, U0 = (X ? b.minX : b.minY) + t, U1 = (X ? b.minX + b.w : b.minY + b.d) - t, um = (U0 + U1) / 2, pt = (u, v) => (X ? [u, v] : [v, u]), h = (u, v) => H(...pt(u, v));
  if (h(um, midt) < MAAL.staa + 50) return { fejl: `Der er kun ${(Math.max(0, h(um, midt)) / 1000).toFixed(2).replace(".", ",")} m under tagryggen indvendigt. Vælg en stejlere taghældning, fx 45°.` };
  const halv = (X ? b.d : b.w) / 2 - t; let S = halv; while (S > 0 && h(um, midt + S) < SKUNK) S -= 10; const st = (() => { let q = halv; while (q > 0 && h(um, midt + q) < MAAL.staa) q -= 10; return q; })(); if (S < 1300) return { fejl: "Tagetagen er for smal til et rum. Vælg en stejlere taghældning." };
  // Valmtag: rummet stopper også for enderne, dér hvor der er 1,0 m
  let A = U0, B = U1; while (A < um && h(A + 1, midt) < SKUNK) A += 10; while (B > um && h(B - 1, midt) < SKUNK) B -= 10; const W = [], L = [], I = [], vaeg = (u0, v0, u1, v1, ops = []) => { const [x1, y1] = pt(u0, v0), [x2, y2] = pt(u1, v1); W.push({ type: "int", thickness: IND, x1: r10(x1), y1: r10(y1), x2: r10(x2), y2: r10(y2), openings: ops }); }, navn = (u, v, text) => { const [x, y] = pt(u, v); L.push({ x: r10(x), y: r10(y), text }); }, dor = (pos, w = 900) => ({ type: "door", pos: r10(pos), width: w, height: 2100, sill: 0 });
  const s0 = midt - S - IND / 2, s1 = midt + S + IND / 2; vaeg(U0, s0, U1, s0); vaeg(U0, s1, U1, s1); if (A > U0 + 200) { vaeg(A - IND / 2, s0, A - IND / 2, s1); navn((U0 + A) / 2, midt, "Skunk"); } if (B < U1 - 200) { vaeg(B + IND / 2, s0, B + IND / 2, s1); navn((U1 + B) / 2, midt, "Skunk"); } if (halv - S > 300) { navn(um, midt - S - (halv - S) / 2 - IND / 2, "Skunk"); navn(um, midt + S + (halv - S) / 2 + IND / 2, "Skunk"); }
  // Trappen: den, der er, eller en ny
  const top = floorsOf(m) - 1; let tr = itemsOn(m, top).find((q) => q.type === "trappe"); if (!tr) { tr = findTrappe(m, p.axis); if (tr) { const v = levelView(m, top), v2 = { ...v, items: [...(v.items || []), tr] }; m = top ? mergeLevel(m, top, v2) : { ...m, items: v2.items }; noter.push("Trappen er sat ind på etagen under"); } else noter.push("Der var ikke plads til en trappe. Sæt den selv på etagen under"); }
  const rum = []; let sat = false;
  if (tr) { const Q = itemBox({ w: 900, d: 3000, ...tr }), [t0, t1, v0, v1] = X ? [Q.x0, Q.x1, Q.y0, Q.y1] : [Q.y0, Q.y1, Q.x0, Q.x1], D = stairDir(tr), opU = X ? D[0] : D[1];
    if (opU && v1 > midt - S && v0 < midt + S) {
      // Trappen løber langs rygningen. Gangen ligger ved siden af den, ind mod midten; på hver side af gang og trappe er der bad og værelser, og et værelse i hver gavl
      const side = (v0 + v1) / 2 > midt ? -1 : 1, c0 = side > 0 ? v1 : v0 - GANG, c1 = c0 + GANG, dv = (c0 + c1) / 2, kant = side > 0 ? c1 : c0, ydre = side > 0 ? v0 : v1, br1 = side > 0 ? midt + S - c1 - IND : c0 - IND - (midt - S), br2 = side > 0 ? v0 - IND - (midt - S) : midt + S - v1 - IND;
      let h0 = Math.max(A, (opU > 0 ? t0 : t0 - GANG) - 50), h1 = Math.min(B, (opU > 0 ? t1 + GANG : t1) + 50); if (h0 - A < 2500) h0 = A; if (B - h1 < 2500) h1 = B;
      if (br1 >= 2300) { if (h0 - A > 5400) h0 = A + (h0 - A) / 2; if (B - h1 > 5400) h1 = B - (B - h1) / 2; }   // lange gavlværelser deles, og gangen føres med
      if (dv + 450 < midt + S && dv - 450 > midt - S) { sat = true; const a = h0 - (h0 > A ? IND / 2 : 0), e = h1 + (h1 < B ? IND / 2 : 0), bo = (s) => h(um, midt + s) >= 2000;
        if (h0 > A) { vaeg(h0 - IND / 2, s0, h0 - IND / 2, s1, [dor(dv - s0)]); rum.push({ a: A, b: h0 - IND, br: 2 * S, sider: [1, -1] }); }
        // Den brede side: bad og værelser
        if (br1 >= 1700 && bo((kant + side * (IND + 600)) - midt)) { const Lh = h1 - h0, vb = kant + (side * IND) / 2, c = kant + side * (IND + br1 / 2), rest = Lh - 2600 - IND, nR = br1 >= 2300 && rest >= 2400 ? Math.max(1, Math.round(rest / 3800)) : 0, bl = nR ? 2600 : Lh, bade0 = h0 > A || h1 >= B, C = [], w = nR ? (Lh - bl - nR * IND) / nR : 0; let u = h0; const til = (l, bad) => { C.push({ a: u, b: u + l, bad }); u += l + IND; }; if (bade0) til(bl, true); for (let q = 0; q < nR; q++) til(w, false); if (!bade0) til(bl, true);
          vaeg(a, vb, e, vb, C.map((q) => dor((q.a + q.b) / 2 - a, q.bad ? 800 : 900))); C.slice(0, -1).forEach((q) => vaeg(q.b + IND / 2, kant, q.b + IND / 2, side > 0 ? s1 : s0)); for (const q of C) rum.push({ ...q, br: br1, sider: [side], c }); } else noter.push("Der er ikke plads til et bad ved trappen");
        // Den anden side af trappen: døren skal være ud for den del af gangen, hvor trappen ikke er
        const fri = [[h0, t0], [t1, h1]].filter(([p, q]) => q - p >= 1000); if (br2 >= 2300 && fri.length) { const vb = ydre - (side * IND) / 2, c = ydre - side * (IND + br2 / 2), to = fri.length > 1 && h1 - h0 > 6500, m1 = (h0 + h1) / 2, C = to ? [{ a: h0, b: m1 - IND / 2, d: fri[0] }, { a: m1 + IND / 2, b: h1, d: fri[1] }] : [{ a: h0, b: h1, d: fri.at(-1) }];
          vaeg(a, vb, e, vb, C.map((q) => dor((Math.max(q.d[0], q.a) + Math.min(q.d[1], q.b)) / 2 - a))); if (to) vaeg(m1, side > 0 ? s0 : ydre, m1, side > 0 ? ydre : s1); for (const q of C) rum.push({ a: q.a, b: q.b, br: br2, sider: [-side], c }); }
        if (h1 < B) { vaeg(h1 + IND / 2, s0, h1 + IND / 2, s1, [dor(dv - s0)]); rum.push({ a: h1 + IND, b: B, br: 2 * S, sider: [1, -1] }); }
        navn((h0 + h1) / 2, dv, "Gang"); } }
    if (!sat) noter.push("Trappen ligger, så jeg ikke kan dele tagetagen op. Tegn selv skillevæggene"); }
  if (!sat) rum.push({ a: A, b: B, br: 2 * S, sider: [1, -1], navn: "Loftsrum" }); let nr = 0; for (const r of rum) navn((r.a + r.b) / 2, r.c ?? midt, r.navn || (r.bad ? "Bad" : `Værelse ${++nr}`));
  // Gavlvinduer: midt i gavlen, så højt som skråvæggen tillader
  const E = ext.map(() => []); let gavl = 0; for (const [u, ende] of [[U0, "a"], [U1, "b"]]) { const r = rum.find((q) => !q.bad && q.sider.length > 1 && Math.abs(q[ende] - u) < 5); if (!r) continue; const uw = ende === "a" ? U0 - t : U1 + t, i = ext.findIndex((w) => (X ? Math.abs(w.x1 - uw) < 5 && Math.abs(w.x2 - uw) < 5 && Math.min(w.y1, w.y2) < midt - 700 && Math.max(w.y1, w.y2) > midt + 700 : Math.abs(w.y1 - uw) < 5 && Math.abs(w.y2 - uw) < 5 && Math.min(w.x1, w.x2) < midt - 700 && Math.max(w.x1, w.x2) > midt + 700)); if (i < 0) continue; const w = ext[i], g = wallGeom(w), c = pt(uw, midt), pos = (c[0] - w.x1) * g.ux + (c[1] - w.y1) * g.uy;
    for (const [bw, bh] of [[1500, 1300], [1200, 1200], [1000, 1100]]) if (h(ende === "a" ? U0 + 200 : U1 - 200, midt + bw / 2) >= 800 + bh + 120) { E[i].push({ type: "window", pos: r10(pos), width: bw, height: bh, sill: 800 }); r.glas = (r.glas || 0) + ((bw - 160) * (bh - 160)) / 1e6; gavl++; break; } }
  // Tagvinduer: underkanten 1,1 m over gulvet, så de også er redningsåbninger; så mange, at glasset er 10 % af gulvet
  const cos = Math.cos(((m.roof.pitch ?? 30) * Math.PI) / 180), dyb = r10(1180 * cos); let vk = halv; while (vk > 0 && h(um, midt + vk) < 1100) vk -= 10; const vv = vk - dyb / 2; let tagv = 0;
  const plan = (u, v) => Math.abs(h(u, v) - h(um, v)) < 4;   // på en valm hælder taget en anden vej ude ved enderne
  if (vv - dyb / 2 > 100) for (const r of rum) { const n = r.bad ? 1 : Math.min(8, Math.max(r.glas ? 0 : 1, Math.ceil((((r.b - r.a) * r.br) / 1e6 * 0.105 - (r.glas || 0)) / 0.66))), v = midt + r.sider[0] * (vv - dyb / 2); let a = r.a + 100, b = r.b - 100; while (a < b && !plan(a, v)) a += 50; while (b > a && !plan(b, v)) b -= 50; const pr = r.sider.map((_, i) => Math.min(Math.floor((n + r.sider.length - 1 - i) / r.sider.length), Math.floor((b - a) / 900)));
    r.sider.forEach((side, i) => { for (let k = 0; k < pr[i]; k++) { const [x, y] = pt(a + ((b - a) * (k + 0.5)) / pr[i], midt + side * vv); I.push({ id: uid(), type: "tagvindue", x: r10(x), y: r10(y), w: 780, d: dyb, rot: X ? 0 : 90 }); tagv++; } }); }
  m = { ...m, levels: { ...(m.levels || {}), tag: { ext: E, walls: W, labels: L, items: I } } };
  const R = loftRum(m); return { m, noter, kort: `Tagetagen har nu ${R.length} rum og ${gavl + tagv} vinduer.${noter.length ? " " + noter[0] + "." : ""}`, tekst: `Tagetagen er indrettet: ${R.map((r) => `${r.navn} ${r.areal.toFixed(1).replace(".", ",")} m²`).join(", ")}. ${gavl} gavlvindue${gavl === 1 ? "" : "r"} og ${tagv} tagvindue${tagv === 1 ? "" : "r"}.${noter.length ? " " + noter.join(". ") + "." : ""}` };
}

/** Sæt tagvinduer eller en kvist på taget over et rum. m = hele huset eller planen for tagetagen. → { m, tekst } eller { fejl }. */
export function saetPaaTag(m, { type = "tagvindue", rum = "", antal = 1, side = "" } = {}) {
  const hel = !m._loft, v = hel ? (harLoft(m) ? levelView(m, floorsOf(m)) : null) : m; if (!v) return { fejl: "Tagetagen er ikke i brug. Sig: indret tagetagen." };
  const R = rumAf(v).filter((r) => !erSkunk(r.name)), sm = (t) => String(t).toLowerCase().replace(/[^a-zæøå0-9]/g, ""), r = rum ? R.find((q) => sm(q.name) === sm(rum)) || R.find((q) => sm(q.name).startsWith(sm(rum).slice(0, 4))) : [...R].sort((a, b) => b.areal - a.areal)[0]; if (!r) return { fejl: rum ? `Der er ikke noget rum i tagetagen, der hedder "${rum}".` : "Der er ingen rum i tagetagen endnu." };
  const H = hoejdeI({ ...v, items: [] }), B = r.bbox, KOMP = { nord: [0, 1], syd: [0, -1], øst: [1, 0], vest: [-1, 0] }, cand = Object.entries(KOMP).filter(([n]) => !side || n === side), kv = type === "kvist", n = kv ? 1 : Math.max(1, Math.min(6, Math.round(+antal || 1))), pitch = ((v.roof?.pitch ?? 30) * Math.PI) / 180, w = kv ? 1600 : 780, d = kv ? 1600 : r10(1180 * Math.cos(pitch)), maal = kv ? 300 : 1100, ud = [];
  for (const [navn, D] of cand) { const X = D[0] !== 0, l = X ? B.y1 - B.y0 : B.x1 - B.x0, c = [(B.x0 + B.x1) / 2, (B.y0 + B.y1) / 2]; if (l < w + 200) continue; let k = 0; const f = (q) => H(X ? c[0] + D[0] * q : c[0], X ? c[1] : c[1] + D[1] * q), max = 9000; while (k < max && f(k) > maal) k += 10; if (k >= max || f(k) < maal - 60) continue;
    const ting = Array.from({ length: n }, (_, i) => { const u = (X ? B.y0 : B.x0) + (l * (i + 0.5)) / n, q = k - d / 2; return { id: uid(), type, w, d, rot: X ? 90 : 0, ...(kv ? { h: 2300 } : {}), x: r10(X ? c[0] + D[0] * q : u), y: r10(X ? u : c[1] + D[1] * q) }; }), prv = tagdele({ ...v, items: ting }), opt = (v.items || []).filter((t) => t.type === "kvist" || (!kv && t.type === "tagvindue")).map(itemBox); if (prv.some((p) => p.fejl)) { ud.push({ fejl: prv.find((p) => p.fejl).fejl }); continue; } if (l / n < w + 80 || prv.some((p) => opt.some((o) => over(o, p)))) { ud.push({ fejl: "Der sidder allerede et vindue eller en kvist dér" }); continue; }
    ud.push({ navn, ting, k, dele: prv }); }
  const g = ud.filter((q) => q.ting).sort((a, b) => a.k - b.k)[0]; if (!g) return { fejl: `${ud[0]?.fejl || "Der er ingen skrå tagflade over rummet på den side"}.` };
  const v2 = { ...v, items: [...(v.items || []).filter((t) => !(kv && t.type === "tagvindue" && g.dele.some((p) => over(itemBox(t), p)))), ...g.ting] };   // en kvist erstatter de tagvinduer, den dækker
  return { m: hel ? mergeLevel(m, floorsOf(m), v2) : v2, tekst: `${kv ? "Kvisten" : n > 1 ? `${n} tagvinduer` : "Tagvinduet"} er sat på taget mod ${g.navn} i ${r.name}.` };
}
/** "indret tagetagen" · "sæt to tagvinduer i badet mod syd" · "lav en kvist på værelse 1" → op eller null. Uden AI. */
export function loftFraTekst(t) {
  const s = String(t).toLowerCase().trim(); if (/^(?:kan du |vil du )?(?:indret|lav (?:et )?forslag til|lav rum i|udnyt|brug)\b.*\b(?:tagetagen?|loftet|loftsetagen?)\b/.test(s)) return { op: "indret_tagetage" };
  const q = /\b(tagvindue(?:r|t)?|ovenlysvindue(?:r|t)?|kvist(?:en)?)\b/.exec(s); if (!q || !/^(?:kan du |vil du )?(?:sæt|lav|tilføj|giv|byg|placer)\b/.test(s)) return null;
  const TAL = { en: 1, et: 1, to: 2, tre: 3, fire: 4, fem: 5, seks: 6 }, a = /\b(\d|en|et|to|tre|fire|fem|seks)\s+(?:nye? )?(?:tagvindue|ovenlys|kvist)/.exec(s), r = /\b(?:i|på|til|over)\s+(?!taget\b|tagetagen\b|loftet\b)((?:det |den )?[a-zæøå-]+(?: \d+)?)/.exec(s.slice(q.index)), sd = /mod (nord|syd|øst|vest)/.exec(s);
  return { op: "paa_tag", type: q[1].startsWith("kvist") ? "kvist" : "tagvindue", antal: a ? TAL[a[1]] || +a[1] : 1, rum: r ? r[1].replace(/^(?:det|den) /, "").replace(/^(bad|værelse|gang|stue)(?:et|en|n)$/, "$1") : "", side: sd ? sd[1] : "" };
}
