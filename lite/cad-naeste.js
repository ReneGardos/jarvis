// Næste skridt: Jarvis ser på tegningen og på det, du lige har gjort, og foreslår det næste. Ét tryk udfører det.
// Reglerne her er faste (ingen AI, virker uden net og med det samme). naesteMedAI spørger sprogmodellen om flere forslag,
// men ændringerne udføres stadig af koden i cad-ops.js – modellen finder aldrig selv på mål.
import { wallGeom } from "./cad.js";
import * as E from "./cad-edit.js";
import { applyOp, applyOps, namedRooms, roomGlass, outerSides, doorBetween, outerDoor, describeModel, OPS_PROMPT } from "./cad-ops.js";

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const dk = (v, n = 1) => v.toFixed(n).replace(".", ",");
const OPHOLD = /stue|alrum|værelse|vaerelse|køkken|koekken|kontor|spise|sove|opholds/i;
const UNAVNGIVET = /^Rum( \d+)?$/;
const UDEN_DOER_OK = /terrasse|carport|overdæk|altan|skunk/i;

/** Hvad skete der lige? Sammenlign tegningen før og efter. { slags: "vaeg", i } | { slags: "aabning", i, j } | null */
export function aendring(fra, til) {
  const a = fra?.walls || [], b = til?.walls || [];
  if (b.length === a.length + 1) return { slags: "vaeg", i: b.length - 1 };
  if (b.length !== a.length) return null;
  for (let i = 0; i < b.length; i++) { const x = a[i].openings || [], y = b[i].openings || []; if (y.length === x.length + 1) { const j = y.findIndex((o, k) => !x[k] || x[k].pos !== o.pos || x[k].width !== o.width); return { slags: "aabning", i, j: j < 0 ? y.length - 1 : j }; } }
  return null;
}

// Åbninger, der vender ind mod rummet – virker også i skrå vægge (et punkt lige inden for åbningen ligger i rummet)
function aabningerVed(m, r) {
  const R = r.rects?.length ? r.rects : [r.bbox], i = (x, y) => R.some((q) => x > q.x0 - 60 && x < q.x1 + 60 && y > q.y0 - 60 && y < q.y1 + 60), ud = [];
  for (const w of m.walls || []) { let g; try { g = wallGeom(w); } catch { continue; } const t = (w.thickness || 300) / 2 + 250;
    for (const o of w.openings || []) { const x = w.x1 + g.ux * o.pos, y = w.y1 + g.uy * o.pos; if (i(x + g.nx * t, y + g.ny * t) || i(x - g.nx * t, y - g.ny * t)) ud.push({ ...o, ydre: w.type !== "int" }); } }
  return ud;
}
const glasVed = (m, r) => Math.round(aabningerVed(m, r).filter((o) => o.ydre).reduce((a, o) => a + (o.width * (o.type === "door" ? (o.glas ? o.height * 0.7 : 0) : o.height)) / 1e6, 0) * 100) / 100;

// Vægender, der ikke rører en anden væg
function loeseEnder(m) {
  const W = m.walls || [], ud = [];
  W.forEach((w, i) => [[w.x1, w.y1], [w.x2, w.y2]].forEach((p, e) => {
    const fast = W.some((v, k) => { if (k === i) return false; let g; try { g = wallGeom(v); } catch { return false; } const t = (p[0] - v.x1) * g.ux + (p[1] - v.y1) * g.uy, d = Math.abs((p[0] - v.x1) * g.nx + (p[1] - v.y1) * g.ny); return t >= -60 && t <= g.len + 60 && d <= Math.max(60, (v.thickness || 300) / 2 + 10); });
    if (!fast) ud.push({ i, ende: e + 1, p });
  }));
  return ud;
}

/**
 * De næste skridt, bedst først. k: { tool, start, chainStart, sidste (fra aendring), vaeg(m, a, b, type), maks }.
 * Hvert forslag: { id, tekst, hvorfor, linjer: [[a, b]], boks, brug(m) → ny model }.
 */
export function naesteSkridt(m, k = {}) {
  const ud = [], vaeg = k.vaeg || ((mm, a, b, type, fri) => E.addWall(mm, a, b, type, undefined, !!fri)), maks = k.maks || 4, W = m?.walls || [];
  const add = (f) => { if (!ud.some((q) => q.id === f.id)) ud.push(f); };

  // Midt i en række vægge: luk rummet
  if ((k.tool === "ext" || k.tool === "int") && k.start && k.chainStart && dist(k.start, k.chainStart) > 100) {
    const s = k.start, c = k.chainStart, type = k.tool, lige = Math.abs(s[0] - c[0]) < 1 || Math.abs(s[1] - c[1]) < 1;
    // Den væg, der ender her, fortæller hvilken vej hjørnet skal gå (ikke tilbage hen over den selv)
    const sidste = W.find((w) => dist([w.x2, w.y2], s) < 1 || dist([w.x1, w.y1], s) < 1), vandret = sidste ? Math.abs(sidste.y1 - sidste.y2) < 1 : true;
    const hj = vandret ? [s[0], c[1]] : [c[0], s[1]], pkt = lige || k.skraa ? [s, c] : [s, hj, c];   // med skrå vægge slået til lukkes der med én væg lige hjem
    // Går vejen tilbage hen over en væg, der allerede står der (kun én væg tegnet), er der intet rum at lukke
    const daekket = (p, q) => W.some((w) => { let g; try { g = wallGeom(w); } catch { return false; } const af = (z) => Math.abs((z[0] - w.x1) * g.nx + (z[1] - w.y1) * g.ny), t = (z) => (z[0] - w.x1) * g.ux + (z[1] - w.y1) * g.uy; return af(p) < 5 && af(q) < 5 && Math.min(t(p), t(q)) < g.len - 5 && Math.max(t(p), t(q)) > 5; });
    if (pkt.every((p, i) => i === 0 || (dist(p, pkt[i - 1]) >= E.MIN_WALL && !daekket(pkt[i - 1], p)))) {
      add({ id: "luk", tekst: "Luk rummet", hvorfor: lige ? `En væg på ${dk(dist(s, c) / 1000, 2)} m tilbage til start` : "To vægge tilbage til start", linjer: pkt.slice(1).map((p, i) => [pkt[i], p]), luk: true,
        brug: (mm) => { let n = mm; for (let i = 1; i < pkt.length; i++) n = vaeg(n, pkt[i - 1], pkt[i], type, !!k.skraa && !lige); return n; } });
    }
    return ud;
  }
  if (k.start) return ud;

  // Tom tegning: en god begyndelse
  if (!W.length) {
    add({ id: "start-hus", tekst: "Start med et hus 12 × 8 m", hvorfor: "Fire ydervægge, som du bagefter trækker i", linjer: [[[0, 0], [12000, 0]], [[12000, 0], [12000, 8000]], [[12000, 8000], [0, 8000]], [[0, 8000], [0, 0]]],
      brug: (mm) => { let n = mm; for (const [a, b] of [[[0, 0], [12000, 0]], [[12000, 0], [12000, 8000]], [[12000, 8000], [0, 8000]], [[0, 8000], [0, 0]]]) n = vaeg(n, a, b, "ext"); return n; } });
    return ud;
  }

  // Lige sat en dør eller et vindue: midt i væggen, jævnt fordelt, ét mere magen til
  const s = k.sidste;
  if (s?.slags === "aabning" && W[s.i]?.openings?.[s.j]) {
    const w = W[s.i], o = w.openings[s.j], len = wallGeom(w).len, ens = w.openings.filter((q) => q.type === o.type), navn = o.type === "door" ? "døren" : "vinduet";
    const saet = (pos) => (mm) => { const n = structuredClone(mm), L = n.walls[s.i].openings; pos.forEach((p, i) => { L[i].pos = Math.round(p); }); L.sort((a, b) => a.pos - b.pos); return n; };
    const fri = (pos) => pos.every((p, i) => p - w.openings[i].width / 2 >= 100 && p + w.openings[i].width / 2 <= len - 100 && (i === 0 || p - pos[i - 1] >= (w.openings[i].width + w.openings[i - 1].width) / 2 + 50));
    if (o.type !== "door" && w.openings.length === 1 && Math.abs(o.pos - len / 2) > 50) add({ id: `midt-${s.i}`, tekst: `Sæt ${navn} midt i væggen`, hvorfor: `${dk((len - o.width) / 2000, 2)} m til hver side`, brug: saet([len / 2]) });
    if (w.openings.length >= 2) { const n = w.openings.length, pos = w.openings.map((_, i) => (len * (i + 1)) / (n + 1)); if (fri(pos) && pos.some((p, i) => Math.abs(p - w.openings[i].pos) > 50)) add({ id: `jaevnt-${s.i}`, tekst: "Fordel dem jævnt på væggen", hvorfor: `${n} åbninger med samme afstand`, brug: saet(pos) }); }
    const spejl = len - o.pos;
    if (ens.length === 1 && Math.abs(spejl - o.pos) > o.width + 300) add({ id: `magen-${s.i}`, tekst: `Ét mere magen til`, hvorfor: "Samme størrelse, spejlet om væggens midte", brug: (mm) => E.addOpening(mm, s.i, spejl, o.type, { width: o.width, height: o.height, sill: o.sill }) });
  }

  // Huller: to løse vægender på linje, eller en løs ende, der kan nå en væg
  const loese = loeseEnder(m);
  for (let a = 0; a < loese.length && ud.length < maks; a++) for (let b = a + 1; b < loese.length; b++) {
    const p = loese[a].p, q = loese[b].p, d = dist(p, q);
    if (loese[a].i !== loese[b].i && d >= E.MIN_WALL && d <= 8000 && (Math.abs(p[0] - q[0]) < 1 || Math.abs(p[1] - q[1]) < 1)) { const type = W[loese[a].i].type === "int" ? "int" : "ext"; add({ id: `hul-${loese[a].i}-${loese[b].i}`, tekst: `Luk hullet på ${dk(d / 1000, 2)} m`, hvorfor: "To vægender står over for hinanden", linjer: [[p, q]], brug: (mm) => vaeg(mm, p, q, type) }); break; }
  }
  if (!ud.some((f) => f.id.startsWith("hul-"))) for (const l of loese) {
    if (ud.length >= maks) break;
    try { const n = E.extendWall(m, l.i, l.ende, 4000), w = n.walls[l.i], q = l.ende === 2 ? [w.x2, w.y2] : [w.x1, w.y1]; add({ id: `forl-${l.i}-${l.ende}`, tekst: `Forlæng væggen ${dk(dist(l.p, q) / 1000, 2)} m`, hvorfor: "Så rammer den næste væg, og rummet lukker", linjer: [[l.p, q]], brug: (mm) => E.extendWall(mm, l.i, l.ende, 4000) }); } catch { /* ingen væg at nå */ }
  }

  // Rum uden dør, og opholdsrum uden nok dagslys (10 % af gulvarealet som tommelfingerregel, BR18 § 379)
  let rum = []; try { rum = namedRooms(m); } catch { rum = []; }
  const taet = (r) => { const c = s?.slags === "vaeg" && W[s.i] ? [(W[s.i].x1 + W[s.i].x2) / 2, (W[s.i].y1 + W[s.i].y2) / 2] : null; return c ? dist(c, [(r.bbox.x0 + r.bbox.x1) / 2, (r.bbox.y0 + r.bbox.y1) / 2]) : 0; };
  for (const r of [...rum].sort((a, b) => taet(a) - taet(b))) {
    if (ud.length >= maks) break;
    if (UDEN_DOER_OK.test(r.navn)) continue;
    const naboer = rum.filter((o) => o !== r), harDoer = outerDoor(m, r) || naboer.some((o) => doorBetween(m, r, o) || doorBetween(m, o, r)) || aabningerVed(m, r).some((o) => o.type === "door");
    if (!harDoer) {
      // Helst en dør til gang/entré, ellers til det største naborum, ellers ud til det fri
      const valg = [...naboer].sort((a, b) => (/gang|entr|forstue|fordeling/i.test(b.navn) - /gang|entr|forstue|fordeling/i.test(a.navn)) || b.area - a.area);
      let fundet = null;
      for (const o of valg.slice(0, 6)) { const t = applyOp(m, { op: "doer", mellem: [r.navn, o.navn], bredde: 900 }); if (!t.fejl) { fundet = { op: { op: "doer", mellem: [r.navn, o.navn], bredde: 900 }, tekst: rum.length === 2 || r.navn === o.navn ? "Sæt en dør mellem rummene" : `Dør mellem ${r.navn} og ${o.navn}` }; break; } }
      if (!fundet && rum.length === 1) { const t = applyOp(m, { op: "doer", rum: r.navn, bredde: 1000 }); if (!t.fejl) fundet = { op: { op: "doer", rum: r.navn, bredde: 1000 }, tekst: "Sæt en yderdør" }; }
      if (fundet) { const op = fundet.op; add({ id: `doer-${r.navn}`, tekst: fundet.tekst, hvorfor: `${UNAVNGIVET.test(r.navn) ? "Rummet" : r.navn} har ingen dør`, boks: r.bbox, brug: (mm) => { const t = applyOp(mm, op); if (t.fejl) throw new Error(t.fejl); return t.m; } }); continue; }
    }
    // Et rum uden navn: gæt ud fra størrelsen og det, huset allerede har
    if (UNAVNGIVET.test(r.navn) && r.area >= 1.2) {
      const har = (re) => rum.some((o) => re.test(o.navn)), a = r.area;
      const navn = a < 2.5 ? "Depot" : a < 5.5 ? (har(/^bad/i) ? "Wc" : "Bad") : a < 8 ? (har(/bryggers/i) ? "Kontor" : "Bryggers") : a < 17 ? "Værelse" : har(/^stue/i) ? "Alrum" : "Stue";
      const c = r.rects?.length ? [(r.rects[0].x0 + r.rects[0].x1) / 2, (r.rects[0].y0 + r.rects[0].y1) / 2] : [(r.bbox.x0 + r.bbox.x1) / 2, (r.bbox.y0 + r.bbox.y1) / 2];
      add({ id: `navn-${Math.round(c[0])}-${Math.round(c[1])}`, tekst: `Kald rummet ${navn}`, hvorfor: `${dk(a)} m² uden navn – du kan altid ændre det`, boks: r.bbox, brug: (mm) => E.addLabel(mm, c, navn) });
    }
    const ude = outerSides(m, r), ophold = OPHOLD.test(r.navn) || (UNAVNGIVET.test(r.navn) && r.area >= 7);
    if (ophold && ude.length) {
      if (m._loft) continue;   // i tagetagen kommer lyset fra tagvinduer og kviste
      const glas = Math.max(roomGlass(m, r), glasVed(m, r)), krav = r.area * 0.1;
      if (glas < krav - 0.05) {
        const bredde = Math.max(600, Math.min(2400, Math.ceil(((krav - glas) / 1.2) * 10) * 100)), sider = [...ude].sort((x, y) => (y === "syd") - (x === "syd")), side = sider.find((sd) => !applyOp(m, { op: "vindue", rum: r.navn, side: sd, bredde }).fejl), op = { op: "vindue", rum: r.navn, side, bredde };   // helst mod syd, ellers den første side med plads
        if (side) add({ id: `lys-${r.navn}`, tekst: `Vindue på ${Math.round(bredde / 10)} cm i ${UNAVNGIVET.test(r.navn) ? "rummet" : r.navn} mod ${side}`, hvorfor: `${dk(glas)} m² glas til ${dk(r.area)} m² gulv – der skal ca. ${dk(krav)} m² til`, boks: r.bbox, brug: (mm) => { const t = applyOp(mm, op); if (t.fejl) throw new Error(t.fejl); return t.m; } });
      }
    }
  }
  // Sidst: et navngivet rum helt uden møbler kan indrettes efter sin type
  for (const r of rum) {
    if (ud.length >= maks) break;
    if (UNAVNGIVET.test(r.navn) || UDEN_DOER_OK.test(r.navn) || /gang|entr|trappe|depot|skunk/i.test(r.navn) || r.area < 4) continue;
    const tomt = !(m.items || []).some((t) => t.x > r.bbox.x0 && t.x < r.bbox.x1 && t.y > r.bbox.y0 && t.y < r.bbox.y1);
    if (!tomt) continue;
    const op = { op: "indret", rum: r.navn }; let t; try { t = applyOp(m, op); } catch { continue; }
    if (t.fejl || (t.m.items || []).length <= (m.items || []).length) continue;
    add({ id: `indret-${r.navn}`, tekst: `Indret ${r.navn}`, hvorfor: `${(t.m.items || []).length - (m.items || []).length} møbler efter rummets type`, boks: r.bbox, rolig: true, brug: (mm) => { const q = applyOp(mm, op); if (q.fejl) throw new Error(q.fejl); return q.m; } });
  }
  return ud.slice(0, maks);
}

// ---------------- vaner: forslagene retter sig efter, hvad du bruger og afviser ----------------
/** Reglen bag et forslag ("doer", "lys", "navn", "hul" …). */
export const regel = (id) => String(id || "").split("-")[0];
/** Husk, at et forslag blev brugt eller afvist. vaner: { regel: [brugt, afvist] }. Ren funktion. */
export function laer(vaner, id, brugt) { const k = regel(id), [b, a] = vaner?.[k] || [0, 0]; return { ...(vaner || {}), [k]: brugt ? [Math.min(999, b + 1), a] : [b, Math.min(999, a + 1)] }; }
/**
 * Sortér efter vaner: det, du plejer at bruge, kommer først. En regel, du har afvist mindst tre gange uden nogensinde at bruge den,
 * vises ikke mere (den kommer igen, hvis forslagene nulstilles under Lag). "Luk rummet" og huller røres ikke – de er altid rigtige.
 */
export function ranger(forslag, vaner = {}) {
  const fast = (f) => f.luk || /^(hul|forl|start)$/.test(regel(f.id)), tal = (f) => { const [b, a] = vaner[regel(f.id)] || [0, 0]; return (b + 1) / (b + a + 2); };
  return forslag.filter((f) => { const [b, a] = vaner[regel(f.id)] || [0, 0]; return fast(f) || !(a >= 3 && b === 0); })
    .map((f, i) => ({ f, i })).sort((x, y) => (fast(y.f) - fast(x.f)) || (tal(y.f) - tal(x.f)) || x.i - y.i).map((q) => q.f);
}

/**
 * Spørg sprogmodellen om flere næste skridt. Den svarer med ændringer i samme sprog som "ret med ord" (cad-ops.js);
 * hvert forslag prøves på tegningen først, og kun dem, der faktisk kan udføres, kommer med.
 */
export async function naesteMedAI(generate, m, { maks = 3 } = {}) {
  const raw = await generate([
    { role: "system", content: OPS_PROMPT + `\n\nHUSET LIGE NU:\n${describeModel(m)}\n\nDenne gang har brugeren ikke bedt om noget bestemt. Foreslå de ${maks} mest oplagte næste skridt for en arkitekt, der tegner dette hus (manglende døre, dagslys, indretning, tag, terrasse, opdeling af store rum). Svar KUN med JSON: {"forslag":[{"tekst":"kort sætning på dansk, højst 8 ord","aendringer":[...]}]}` },
    { role: "user", content: "Hvad er de næste skridt?" }], { temperature: 0.3, max_tokens: 700, json: true });
  let j = {}; try { j = JSON.parse(String(raw || "").match(/\{[\s\S]*\}/)?.[0] || "{}"); } catch { j = {}; }
  const ud = [];
  for (const [n, f] of (Array.isArray(j.forslag) ? j.forslag : []).entries()) {
    const ops = (Array.isArray(f?.aendringer) ? f.aendringer : []).filter((o) => o && typeof o === "object" && o.op).slice(0, 4), tekst = String(f?.tekst || "").trim().slice(0, 70);
    if (!ops.length || !tekst) continue;
    const t = applyOps(m, ops); if (!t.changed) continue;
    ud.push({ id: `ai-${n}`, tekst, hvorfor: t.gjort.join(" "), ai: true, brug: (mm) => { const r = applyOps(mm, ops); if (!r.changed) throw new Error(r.fejl[0] || "Det kunne ikke udføres."); return r.m; } });
    if (ud.length >= maks) break;
  }
  return ud;
}
