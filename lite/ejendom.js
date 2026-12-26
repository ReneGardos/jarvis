// Ejendom → CAD: byg det eksisterende hus ud fra BBR (areal, etager, tag, ydervæg, opførelsesår), tegn en tilbygning
// på en valgt facade og lav en opførelsesplan med faser, timer, materialer og pris. Rene funktioner (testes i node).
import { completeInterior } from "./interior.js";
import { normalizeProgram, programToModel, ROOM_TYPES, roomType } from "./plan.js";
import { applyBuild, layersOf, thicknessOf, DEFAULT_BUILD } from "./cad-build.js";
import { fitModel, frameOf, insetRect, orthogonalize, rectangles, rectWalls, wallsFromPolygon } from "./footprint.js";
import { bounds, wallGeom } from "./cad.js";
import { sewerProposal } from "./kloak.js";
import { classifyParts, splitWings, unionRings } from "./aerial-measure.js";

const r100 = (v) => Math.round(v / 100) * 100;

/** Typisk isolering i mm efter opførelsesår (BR61, BR77, BR95, BR08, BR10/BR15/BR18) – et kvalificeret gæt. */
/** Returnerer true, hvis ejendommen har advarsler, fejl eller miljøforhold der kræver handling. Ren funktion. */
export function requiresAction(d) {
  if (!d) return false;
  const vurdering = d.vurdering || [];
  if (vurdering.some((v) => v.type === "advarsel")) return true;
  if (Object.keys(d.fejl || {}).length > 0) return true;
  if (d.geo?.stoej_db >= 58) return true;
  if ((d.geo?.forurening || []).length > 0) return true;
  return false;
}

export function insulationByYear(year) {
  const y = +year || 1975;
  if (y < 1961) return { ext: 50, roof: 50, floor: 50, note: "Huse fra før 1961 har ofte uisoleret hulmur og meget lidt loftisolering – tjek med et hul i muren og på loftet." };
  if (y < 1979) return { ext: 75, roof: 100, floor: 75, note: "BR61/BR77-niveau: typisk 75 mm i hulmuren og 100 mm på loftet." };
  if (y < 1998) return { ext: 100, roof: 150, floor: 100, note: "BR77/BR82-niveau: typisk 100 mm i væggen og 150 mm på loftet." };
  if (y < 2008) return { ext: 125, roof: 200, floor: 150, note: "BR95-niveau: typisk 125 mm i væggen og 200 mm på loftet." };
  if (y < 2015) return { ext: 150, roof: 250, floor: 250, note: "BR08/BR10-niveau." };
  return { ext: 190, roof: 300, floor: 300, note: "BR15/BR18-niveau." };
}

const ROOF = (tag = "", year = 1975) => {
  const t = String(tag).toLowerCase();
  if (/fladt|built/.test(t)) return { type: "flat" };
  if (/tagpap/.test(t)) return { type: "mono", pitch: 12 };
  if (/tegl/.test(t)) return { type: "gable", pitch: 40 };
  if (/beton/.test(t)) return { type: "gable", pitch: 30 };
  if (/strå/.test(t)) return { type: "gable", pitch: 50 };
  if (/fibercement|eternit/.test(t)) return { type: "gable", pitch: year < 1985 ? 20 : 25 };
  return { type: "gable", pitch: 25 };
};
const WALL = (v = "") => (/træ|bindingsværk/i.test(v) ? "traeskelet" : /letbeton|beton|pudset/i.test(v) ? "letbeton" : "hulmur");

/**
 * Det eksisterende hus som CAD-model ud fra ejendomsmappen. Grundplanen er et kvalificeret gæt (BBR har areal, ikke
 * omrids): et rektangel i forholdet ca. 1,7:1 og et rumprogram ud fra boligareal og antal værelser.
 */
/** Spejl en (rektangulær) planmodel på langs (flipX) og/eller på tværs (flipY). Åbningernes placering langs væggen følger med. Ren funktion. */
export function flipModel(m0, { flipX = false, flipY = false } = {}) {
  const b = bounds(m0), X = (x) => (flipX ? b.minX + b.maxX - x : x), Y = (y) => (flipY ? b.minY + b.maxY - y : y);
  return { ...m0,
    walls: m0.walls.map((w) => ({ ...w, x1: X(w.x1), y1: Y(w.y1), x2: X(w.x2), y2: Y(w.y2), openings: (w.openings || []).map((o) => ({ ...o })) })),
    labels: (m0.labels || []).map((l) => ({ ...l, x: X(l.x), y: Y(l.y) })), items: (m0.items || []).map((t) => ({ ...t, x: X(t.x), y: Y(t.y) })),
    rooms: (m0.rooms || []).map((r) => (r.w != null ? { ...r, x: flipX ? b.minX + b.maxX - r.x - r.w : r.x, y: flipY ? b.minY + b.maxY - r.y - r.d : r.y } : r)) };
}

/** Rumvalget for huset: dit eget valg (d.rumValg) oven på et gæt ud fra BBR/salgsannonce. Ren funktion. */
export function roomChoice(d) {
  const b = (d.bygninger || []).find((x) => (x.bolig_m2 || 0) > 0) || d.bygninger?.[0] || {}, bs = { ...(d.salg?.adresse || {}), ...(d.salgFakta || {}) };
  const etager = Math.max(1, Math.round(b.etager || 1)), bolig = b.bolig_m2 || bs.boligareal || 130, year = b.opfoert || bs.byggeaar || 1975, per = bolig / etager;
  const rooms = Math.max(2, Math.round(bs.vaerelser || bolig / 26));
  const gaet = { sov: Math.max(1, rooms - 1), bad: Math.max(1, Math.round(bs.bad || 1)), toilet: per > 125 || (bs.toiletter || 0) > (bs.bad || 1), bryggers: per > 100, kontor: false, alrum: year >= 2000 };
  return { ...gaet, ...(d.rumValg || {}), gaet: !d.rumValg };
}
/** Rumvalg → rumliste til planmotoren. Ren funktion. */
export function roomList(c) {
  const rum = [{ navn: "Entré" }, { navn: c.alrum ? "Køkken-alrum" : "Køkken" }, { navn: "Stue" }, { navn: "Bad" }, { navn: "Soveværelse" }];
  for (let i = 1; i < Math.max(1, Math.min(8, c.sov)); i++) rum.push({ navn: "Værelse" });
  for (let i = 1; i < Math.max(1, Math.min(4, c.bad)); i++) rum.push({ navn: "Bad" });
  if (c.kontor) rum.push({ navn: "Kontor" });
  if (c.bryggers) rum.push({ navn: "Bryggers" });
  if (c.toilet) rum.push({ navn: "Toilet" });
  return rum;
}

export function houseFromDossier(d) {
  const b = (d.bygninger || []).find((x) => (x.bolig_m2 || 0) > 0) || d.bygninger?.[0] || {};
  const bs = d.salg?.adresse || {};
  const etager = Math.max(1, Math.round(b.etager || 1));
  const bolig = b.bolig_m2 || bs.boligareal || 130;
  const foot = b.bebygget_m2 || bolig / etager;
  const year = b.opfoert || bs.byggeaar || 1975;
  const W = Math.max(6, Math.round(Math.sqrt(foot * 1.7) * 10) / 10), D = Math.max(5, Math.round((foot / W) * 10) / 10);
  const rooms = Math.max(2, Math.round(bs.vaerelser || bolig / 26));
  const rum = roomList(roomChoice(d));
  const roof = ROOF(b.tag, year);
  const build = { ext: WALL(b.ydervaeg), roof: roof.type === "flat" ? "fladt" : "koldtloft", floor: "terraen", ins: {} };
  const ins = insulationByYear(year); build.ins = { ext: ins.ext, roof: ins.roof, floor: ins.floor };
  // Omrids fra kortet (eller tegnet på luftfotoet) giver husets rigtige form
  // Bygninger på grunden: målt type (eller brugerens valg). "Del af huset" lægges sammen med husets omrids.
  const dele = partsOf(d), heleHus = (d.fodaftryk?.udhuse || []).filter((_, i) => dele[i]?.type === "Del af huset").map((u) => u.ring);
  let ring = d.omrids_manuelt?.length >= 3 ? d.omrids_manuelt : d.fodaftryk?.hus?.ring;
  // Kortets omrids kan have skure og garager med, når de er bygget sammen med huset. Kender vi husets eget areal, skilles de fra og tegnes som udhuse.
  const kendt = b.bebygget_m2 || (b.bolig_m2 || bs.boligareal ? bolig / etager : 0); let udskilt = [];
  let floeje = [];
  if (ring && d.husHelt !== true && !(d.omrids_manuelt?.length >= 3)) { try { const sp = splitWings(ring, kendt, d.floeje || {}); ring = sp.ring; udskilt = sp.skure; floeje = sp.floeje; } catch {} }
  if (ring && heleHus.length && !(d.omrids_manuelt?.length >= 3)) { try { ring = unionRings([ring, ...heleHus]); } catch {} }
  const fp = ring ? footprintPlan(ring, thicknessOf(layersOf({ ...DEFAULT_BUILD, ...build, ins: { ...DEFAULT_BUILD.ins, ...build.ins } }, "ext"))) : null;
  const share = fp ? fp.mainArea / fp.totalArea : 1;
  // Skalér rummene, så summen passer med BBR-arealet pr. etage (ca. 88 % netto – resten er vægge og gang)
  const def = rum.map((r) => ROOM_TYPES[roomType(r.navn)]?.m2 || 12), k = (bolig / etager) * 0.88 * share / def.reduce((a, z) => a + z, 0);
  rum.forEach((r, i) => { r.m2 = Math.max(3, Math.round(def[i] * k * 10) / 10); });
  let m = programToModel(normalizeProgram({ navn: d.adresse?.adresse || "Eksisterende hus", rum, bredde: W, dybde: D, tag: roof.type, haeldning: roof.pitch || 25, indgang: d.planValg?.indgang || "" }));
  if (d.planValg && (d.planValg.flipX || d.planValg.flipY)) m = flipModel(m, d.planValg);   // valgt planforslag: spejlet på langs og/eller på tværs
  m = applyBuild(m, build);
  m.roof = { ...(m.roof || {}), ...roof, overhang: roof.type === "flat" ? 300 : 500 };
  if (etager > 1) m.floors = Math.min(3, etager);
  if (fp) m = applyFootprint(m, fp);
  // en åbning, der ikke kan være på sin væg i den rigtige husform, tages væk (ellers er tegningen ugyldig)
  if (fp) for (const w of m.walls) { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (w.openings?.length) w.openings = w.openings.filter((o) => o.pos - o.width / 2 >= 50 && o.pos + o.width / 2 <= L - 50); }
  const notes = [
    fp ? `Husets form er taget fra ${d.omrids_manuelt ? (d.omrids_kilde === "Højdemodel (målt)" ? "Danmarks Højdemodel (laserscanning)" : d.omrids_kilde === "Luftfoto (målt)" ? "en måling af taget på luftfotoet" : d.omrids_kilde === "AI-luftfoto" ? "AI-tegning på luftfotoet" : "dit omrids på luftfotoet") : (d.fodaftryk_kilde === "GeoDanmark" ? "GeoDanmarks officielle bygningsomrids" : "kortets bygningsomrids")} (${dk(fp.totalArea / 1e6)} m² bebygget${fp.rects.length > 1 ? `, ${fp.rects.length} bygningsdele` : ""}). Rummene er et kvalificeret gæt – ret dem til.`
      : `Grundplanen er et kvalificeret gæt ud fra BBR (bebygget ${Math.round(foot)} m², bolig ${Math.round(bolig)} m², ${rooms} værelser) – ret væggene, så de passer med virkeligheden.`,
    ins.note,
    ...(etager > 1 ? [`BBR siger ${etager} etager – huset er tegnet i ${Math.min(3, etager)} etager med stueplanets indretning gentaget ovenpå. Ret antallet under ⋯ → Etager.`] : []),
  ];
  m.meta = { ...(m.meta || {}), kilde: "Ejendomsmappe (BBR, Plandata)", adresse: d.adresse?.adresse, opfoert: year, eksisterende: true, varme: b.varme || "" };
  m.site = { grund: d.matrikel?.grundareal || bs.grundareal || null, byggeret: d.byggeret || null, adresse: d.adresse?.adresse || "" };
  if (fp) {
    m.site.frame = { cx: fp.frame.cx, cy: fp.frame.cy, theta: fp.frame.theta, sx: fp.shift[0], sy: fp.shift[1] };
    m.site.udhuse = (d.fodaftryk?.udhuse || []).map((u, i) => ({ u, t: dele[i]?.type || u.type })).filter(({ t }) => t !== "Del af huset" && t !== "Naboens / ignorér").map(({ u, t }) => ({ type: t, areal: u.areal, pts: orthogonalize(u.ring.map(fp.frame.fwd), 400).map(([x, y]) => [x - fp.shift[0], y - fp.shift[1]]) }));
    for (const u of udskilt) m.site.udhuse.push({ type: u.areal >= 25 ? "Garage/udhus" : "Udhus/skur", areal: u.areal, udskilt: true, pts: orthogonalize(u.ring.map(fp.frame.fwd), 400).map(([x, y]) => [Math.round(x - fp.shift[0]), Math.round(y - fp.shift[1])]) });
    m.site.floeje = floeje;
    try { m.site.husPts = orthogonalize(ring.map(fp.frame.fwd), 400).map(([x, y]) => [Math.round(x - fp.shift[0]), Math.round(y - fp.shift[1])]); } catch {}   // husets eget omrids – bruges, når en carport eller et skur stilles ved huset
    if (!udskilt.length && floeje.length && !Object.keys(d.floeje || {}).length) notes.push(`Kortets omrids har ${floeje.length === 1 ? "en fløj" : floeje.length + " fløje"} (${floeje.map((w) => `${w.areal} m² mod ${w.retning}`).join(", ")}). Er ${floeje.length === 1 ? "den" : "en af dem"} et skur eller en garage, så vælg det under Ejendom → Bygninger på grunden – eller sig i Tegning fx "depotet er et skur".`);
    if (udskilt.length) notes.push(`${kendt ? `Kortets omrids var ${Math.round(udskilt.reduce((s, u) => s + u.areal, 0) + fp.totalArea / 1e6)} m², men huset er ${Math.round(kendt)} m² (${b.bebygget_m2 ? "BBR" : "boligareal"}). ` : ""}${udskilt.length === 1 ? `En sammenbygget bygning på ${udskilt[0].areal} m² er` : `${udskilt.length} sammenbyggede bygninger (${udskilt.map((u) => u.areal + " m²").join(", ")}) er`} derfor tegnet som udhus og ikke som en del af boligen.`);
    if (d.matrikel?.omrids?.length) m.site.grundPts = d.matrikel.omrids.map(fp.frame.fwd).map(([x, y]) => [Math.round(x - fp.shift[0]), Math.round(y - fp.shift[1])]);
    if (m.site.udhuse.length) notes.push(`${m.site.udhuse.length} udhus/garage på grunden er tegnet med (${m.site.udhuse.map((u) => u.type).join(", ")}).`);
  }
  // Adressepunktet (vejsiden) og – uden bygningsomrids – skellet fra matriklen, så grund og afstande stadig kommer med
  const addr = d.adresse?.x ? [d.adresse.x, d.adresse.y] : null;
  if (fp && addr) { const q = fp.frame.fwd(addr); m.site.addrPt = [Math.round(q[0] - fp.shift[0]), Math.round(q[1] - fp.shift[1])]; }
  if (!fp && d.matrikel?.omrids?.length >= 3) {
    const ring2 = d.matrikel.omrids, fr = frameOf(ring2), b0 = bounds(m);
    const ctr = ring2.reduce((a, p) => [a[0] + p[0] / ring2.length, a[1] + p[1] / ring2.length], [0, 0]), c = fr.fwd(addr || ctr);
    const shift = [c[0] - (b0.minX + b0.w / 2), c[1] - (b0.minY + b0.d / 2)];
    m.site.frame = { cx: fr.cx, cy: fr.cy, theta: fr.theta, sx: shift[0], sy: shift[1] };
    m.site.grundPts = ring2.map(fr.fwd).map(([x, y]) => [Math.round(x - shift[0]), Math.round(y - shift[1])]);
    if (addr) { const q = fr.fwd(addr); m.site.addrPt = [Math.round(q[0] - shift[0]), Math.round(q[1] - shift[1])]; }
    notes.push("Husets placering på grunden er sat ved adressepunktet – bygningsomridset blev ikke fundet.");
  }
  if (d.luftfotoAI) { const r = applyAerialAI(m, d.luftfotoAI); m = r.model; notes.push(...r.notes); }
  // Taget målt på luftfotoet (rygningens retning pr. bygningsdel og tagform) – og brugerens egne rettelser
  if (fp) { const r = applyRoofMeasure(m, d); m = r.model; notes.push(...r.notes); }
  // Gør huset færdigt indeni: vinduer i alle opholdsrum, terrassedør, bagdør, køkken, bad, senge, radiatorer og teknik
  try { const it = completeInterior(m, { varme: b.varme || "", year }); m = it.model; m.meta = { ...(m.meta || {}), rumtjek: it.checks }; notes.push(...it.notes); } catch (e) { console.warn("indretning:", e); }
  for (const w of m.walls) if (w.type !== "int") adskilAabninger(w);
  // Kloak: kommunens tegning, hvis den er aflæst – ellers et forslag (separatsystem), så kloakplanen altid findes
  if (d.kloak?.ledninger?.length) m.site.kloak = d.kloak;
  else { try { m.site.kloak = sewerProposal(m); if (m.site.kloak) notes.push("Kloakken er et forslag (separatsystem) – hent kommunens kloaktegning for den rigtige."); } catch {} }
  return { model: m, notes };
}

const dk = (n) => (Math.round(n * 10) / 10).toString().replace(".", ",");

/** Omrids (UTM) → retvinklet plan: ydermål, vægmidte, rektangler (hovedhus + fløje), transformation. Ren funktion. */
export function footprintPlan(ring, t = 400) {
  const frame = frameOf(ring), outer0 = orthogonalize(ring.map(frame.fwd));
  const minX = Math.min(...outer0.map((p) => p[0])), minY = Math.min(...outer0.map((p) => p[1]));
  const outer = outer0.map(([x, y]) => [x - minX, y - minY]), center = insetRect(outer, t / 2);
  const rects = rectangles(center), A = (r) => (r.x1 - r.x0) * (r.y1 - r.y0);
  const polyA = Math.abs(outer.reduce((s, a, i) => { const b = outer[(i + 1) % outer.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
  return { frame, shift: [minX, minY], outer, center, rects, mainArea: A(rects[0]), totalArea: polyA };
}

/** Åbninger i samme væg må ikke gå ind over hinanden: den sidste rykkes, og er der ikke plads, udelades vinduet (døre bliver). */
export function adskilAabninger(w, luft = 250) {
  if ((w.openings || []).length < 2) return w; const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), ud = [], fri = (o, pos, A) => pos - o.width / 2 >= 100 && pos + o.width / 2 <= L - 100 && A.every((q) => Math.abs(q.pos - pos) >= (q.width + o.width) / 2 + luft);
  if (w.openings.every((o, i) => w.openings.every((q, j) => j <= i || Math.abs(q.pos - o.pos) >= (q.width + o.width) / 2))) return w;
  for (const o of [...w.openings].sort((a, b) => (a.type === "door" ? 0 : 1) - (b.type === "door" ? 0 : 1) || a.pos - b.pos)) {
    if (o.type === "door" || fri(o, o.pos, ud)) { ud.push(o); continue; }
    for (let d = 50; d <= 1500; d += 50) { const p = [o.pos + d, o.pos - d].find((v) => fri(o, v, ud)); if (p != null) { ud.push({ ...o, pos: p }); break; } }
  }
  w.openings = ud.sort((a, b) => a.pos - b.pos); return w;
}
const onSeg = (w, x, y, tol = 60) => {
  const g = wallGeom(w), d = (x - w.x1) * g.ux + (y - w.y1) * g.uy, off = Math.abs((x - w.x1) * g.nx + (y - w.y1) * g.ny);
  return off < tol && d > -tol && d < g.len + tol ? d : null;
};

/** Læg en programmodel (rektangel) ind i husets rigtige form: ydervægge fra omridset, rum i hovedhuset, fløje som ekstra rum. */
export function applyFootprint(m0, fp) {
  const t = m0.walls.find((w) => w.type !== "int")?.thickness || 400, tInt = m0.walls.find((w) => w.type === "int")?.thickness || 100;
  const main = fp.rects[0], fitted = fitModel(m0, main, bounds(m0));
  const ext = wallsFromPolygon(fp.center, t);
  // Flyt programmets vinduer og døre over på de rigtige ydervægge (hvor facaden stadig er ydervæg)
  for (const w of fitted.walls.filter((x) => x.type !== "int")) {
    const g = wallGeom(w);
    for (const o of w.openings || []) {
      const x = w.x1 + g.ux * o.pos, y = w.y1 + g.uy * o.pos;
      const host = ext.find((e) => onSeg(e, x, y) != null);
      if (host) host.openings.push({ ...o, pos: Math.round(onSeg(host, x, y)) });
    }
  }
  // Indervægge må ikke stikke ud over ydervæggens midte (så bliver huset bredere på facaderne, end det er)
  const kx = (v) => Math.max(main.x0, Math.min(main.x1, v)), ky = (v) => Math.max(main.y0, Math.min(main.y1, v)), klem = (w) => { const g0 = wallGeom(w), q = { ...w, x1: kx(w.x1), x2: kx(w.x2), y1: ky(w.y1), y2: ky(w.y2) }, d = (q.x1 - w.x1) * g0.ux + (q.y1 - w.y1) * g0.uy; return Math.abs(d) > 0.5 && q.openings?.length ? { ...q, openings: q.openings.map((o) => ({ ...o, pos: Math.round(o.pos - d) })) } : q; };
  const walls = [...ext, ...fitted.walls.filter((w) => w.type === "int").map(klem)], labels = [...(fitted.labels || [])];
  // Fløje: skillevæg med dør mod hovedhuset/de andre dele, vinduer i de nye facader og et rum-navn
  fp.rects.slice(1).forEach((r, k) => {
    for (const q of fp.rects.slice(0, k + 1)) {
      const shared = (a0, a1, b0, b1) => [Math.max(a0, b0), Math.min(a1, b1)];
      let seg = null;
      if (r.x0 === q.x1 || r.x1 === q.x0) { const x = r.x0 === q.x1 ? r.x0 : r.x1, [y0, y1] = shared(r.y0, r.y1, q.y0, q.y1); if (y1 - y0 > 900) seg = { x1: x, y1: y0, x2: x, y2: y1 }; }
      if (r.y0 === q.y1 || r.y1 === q.y0) { const y = r.y0 === q.y1 ? r.y0 : r.y1, [x0, x1] = shared(r.x0, r.x1, q.x0, q.x1); if (x1 - x0 > 900) seg = { x1: x0, y1: y, x2: x1, y2: y }; }
      if (seg) { const L = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1); walls.push({ ...seg, thickness: tInt, type: "int", openings: [{ pos: Math.round(L / 2), width: L > 2600 ? 1600 : 900, height: 2100, sill: 0, type: "door", open: L > 2600 }] }); }
    }
    const a = ((r.x1 - r.x0) * (r.y1 - r.y0)) / 1e6;
    labels.push({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, text: a > 30 ? "Stue/alrum" : a > 14 ? "Værelse" : a > 6 ? "Bryggers" : "Depot" });
  });
  for (const w of ext) {
    const L = wallGeom(w).len;
    if (!w.openings.length && L > 2400) w.openings.push({ pos: Math.round(L / 2), width: L > 5000 ? 1800 : 1200, height: 1200, sill: 900, type: "window" });
    w.openings.sort((a, b) => a.pos - b.pos);
  }
  const roofParts = fp.rects.map((r) => ({ ...r, ridgeAxis: r.x1 - r.x0 >= r.y1 - r.y0 ? "x" : "y" }));
  return { ...fitted, walls, labels, roofParts: roofParts.length > 1 ? roofParts : undefined, roof: { ...m0.roof, ridgeAxis: roofParts[0].ridgeAxis } };
}

/** Bygningerne på grunden med målt type – brugerens valg (d.deleTyper) vinder. */
export function partsOf(d) {
  let p = []; try { p = classifyParts(d, d.tagMaal?.look || []); } catch {}
  return p.map((x) => (d.deleTyper?.[x.i] ? { ...x, type: d.deleTyper[x.i], valgt: true } : x));
}

/** Læg tag-målingen (d.tagMaal) og brugerens rettelser (d.tagValg) ind i modellen. */
export function applyRoofMeasure(m0, d) {
  const tm = d.tagMaal?.tag || [], valg = d.tagValg || {}, notes = [];
  if (!tm.length && !Object.keys(valg).length) return { model: m0, notes };
  const m = { ...m0, roof: { ...(m0.roof || {}) } }, parts = m.roofParts?.map((r) => ({ ...r })) || null, n = parts ? parts.length : 1;
  const TYP = { gable: "saddeltag", hip: "valmtag", flat: "fladt tag" };
  for (let i = 0; i < n; i++) {
    const t = tm.length === n ? tm[i] : null, ridge = valg[i] || (t && t.conf >= 0.45 ? t.ridge : null);
    if (!ridge) continue;
    if (parts) { parts[i].ridgeAxis = ridge; parts[i].maalt = true; } else m.roof.ridgeAxis = ridge;
  }
  if (parts) { m.roofParts = parts; m.roof.ridgeAxis = parts[0].ridgeAxis; }
  const main = tm.length === n ? tm[0] : null;
  if (valg.type) m.roof.type = valg.type;
  else if (main && main.conf >= 0.6 && !d.luftfotoAI?.tag?.type) {
    m.roof.type = main.type;
    if (main.type === "flat") m.roof.pitch = 2; else if ((m.roof.pitch || 0) < 15) m.roof.pitch = 25;
    if (m.build) m.build = { ...m.build, roof: main.type === "flat" ? "fladt" : m.build.roof === "fladt" ? "koldtloft" : m.build.roof };
  }
  const dhm = d.tagMaal?.kilde === "Danmarks Højdemodel";
  if (dhm && main && !valg.type) {
    m.roof.type = main.type; if (main.pitch) m.roof.pitch = main.type === "flat" ? 2 : main.pitch;
    if (m.build) m.build = { ...m.build, roof: main.type === "flat" ? "fladt" : m.build.roof === "fladt" ? "koldtloft" : m.build.roof };
    const et = (d.bygninger || [])[0]?.etager || 1, eave = d.tagMaal.eave;
    if (eave && et <= 1 && eave >= 2.1 && eave <= 3.6) m.wallHeight = Math.round(eave * 10) * 100;
    notes.push(`Taget er målt i Danmarks Højdemodel (laserscanning): ${TYP[m.roof.type] || (m.roof.type === "mono" ? "ensidigt tag" : m.roof.type)}${main.type !== "flat" ? `, hældning ${main.pitch}°` : ""}, tagfod ${String(eave).replace(".", ",")} m og højeste punkt ${String(d.tagMaal.top).replace(".", ",")} m over terræn.`);
  } else
  if (main) notes.push(`Taget målt på luftfotoet: ${TYP[m.roof.type] || m.roof.type}, rygning ${m.roof.ridgeAxis === "x" ? "langs" : "på tværs af"} huset (sikkerhed ${Math.round(main.conf * 100)} %).`);
  return { model: m, notes };
}

/** Taggrupper til 3D og print: én pr. bygningsdel (L-/T-huse) + evt. tilbygning. */
export function roofGroups(m) {
  const t = (m.walls || []).find((w) => w.type !== "int")?.thickness || 400;
  const base = { units: "mm", wallHeight: m.wallHeight || 2600, slab: false, build: m.build };
  // Hele huset som ét sammenhængende tag (hovedhus + fløje med skotrender) – målte rygninger ligger i m.roofParts og bruges af roof3d
  const parts = [{ ...mainModel(m), roofParts: m.roofParts }];
  void t; void base; void rectWalls;
  const a = annexModel(m);
  return a ? [...parts, a] : parts;
}

/** Resultatet af AI'ens luftfoto-analyse → tag, rygning og noter på modellen. */
export function applyAerialAI(m0, ai = {}) {
  const m = { ...m0 }, notes = [], tag = ai.tag || {};
  const TYPES = { saddeltag: "gable", gable: "gable", valm: "hip", hip: "hip", valmtag: "hip", fladt: "flat", flat: "flat", ensidigt: "mono", mono: "mono", pulttag: "mono" };
  const type = TYPES[String(tag.type || "").toLowerCase()];
  if (type) {
    const pitch = Math.max(type === "flat" ? 1 : 10, Math.min(60, +tag.haeldning || (type === "flat" ? 2 : 30)));
    const b = bounds({ walls: (m.walls || []).filter((w) => w.type !== "int") }), longX = b.w >= b.d;
    const ridgeAxis = tag.ryg === "tværs" ? (longX ? "y" : "x") : (longX ? "x" : "y");
    m.roof = { ...(m.roof || {}), type, pitch, ridgeAxis: m.roofParts ? m.roof?.ridgeAxis : ridgeAxis, overhang: type === "flat" ? 300 : (m.roof?.overhang ?? 500) };
    if (m.build) m.build = { ...m.build, roof: type === "flat" ? "fladt" : m.build.roof === "fladt" ? "koldtloft" : m.build.roof };
    notes.push(`Taget ud fra luftfotoet: ${{ gable: "saddeltag", hip: "valmtag", flat: "fladt tag", mono: "ensidigt tag" }[type]}, ca. ${pitch}°${tag.materiale ? ", " + tag.materiale : ""}.`);
  }
  if (ai.tilbygning?.bedste_side) { const k = String(ai.tilbygning.bedste_side).toLowerCase(); const side = { syd: "S", nord: "N", øst: "E", vest: "W", s: "S", n: "N", e: "E", w: "W" }[k] || { s: "S", n: "N", ø: "E", v: "W" }[k[0]]; if (side) m.site = { ...(m.site || {}), annexSide: side }; }
  m.site = { ...(m.site || {}), luftfoto: { grund: ai.grund || null, noter: ai.noter || [], tilbygning: ai.tilbygning || null } };
  return { model: m, notes };
}

// ---------------- Tilbygning ----------------
const isNew = (w) => w.phase === "ny";
const extWalls = (m) => (m.walls || []).filter((w) => w.type !== "int" && !isNew(w));

/**
 * Tilbygning på en facade. side: "N"|"S"|"E"|"W" (syd = laveste y, som i facader og 3D). width/depth i mm, offset 0..1 langs facaden.
 * Laver tre nye ydervægge (phase "ny"), en åbning i den eksisterende væg, vinduer efter 10 %-reglen og m.annex med tag.
 */
export function addExtension(m0, { side = "S", width = 4000, depth = 3500, offset = 0.5, roof = "flat", pitch = 15, opening = 1200, name = "Tilbygning", windows = 0, gardenDoor = false } = {}) {
  let m = removeExtension(m0);
  const ext = extWalls(m);
  if (!ext.length) throw new Error("Tegn eller hent huset først");
  const b = bounds({ walls: ext }), t = ext[0].thickness || 400, vert = side === "E" || side === "W";
  const facadeLen = vert ? b.d : b.w;
  width = Math.min(Math.max(1500, r100(width)), facadeLen); depth = Math.max(1500, r100(depth));
  const start = (vert ? b.minY : b.minX) + Math.round(((facadeLen - width) * Math.min(1, Math.max(0, offset))) / 100) * 100, end = start + width;
  const at = side === "S" ? b.minY : side === "N" ? b.maxY : side === "W" ? b.minX : b.maxX, out = side === "S" || side === "W" ? -1 : 1;
  const far = at + out * depth;
  const P = (u, v) => (vert ? [v, u] : [u, v]);                  // u langs facaden, v vinkelret
  const mk = (p0, p1) => ({ x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], thickness: t, type: "ext", phase: "ny", openings: [] });
  const wA = mk(P(start, at), P(start, far)), wB = mk(P(start, far), P(end, far)), wC = mk(P(end, far), P(end, at));
  m = { ...m, walls: [...m.walls, wA, wB, wC] };
  const notes = []; let fjernet = [];
  // Gennembrydning i den eksisterende facade (dør/åbning)
  const host = m.walls.findIndex((w) => !isNew(w) && w.type !== "int" && (vert ? Math.abs(w.x1 - at) < 1 && Math.abs(w.x2 - at) < 1 : Math.abs(w.y1 - at) < 1 && Math.abs(w.y2 - at) < 1)
    && Math.min(vert ? w.y1 : w.x1, vert ? w.y2 : w.x2) <= (start + end) / 2 && Math.max(vert ? w.y1 : w.x1, vert ? w.y2 : w.x2) >= (start + end) / 2);
  if (host >= 0) {
    const w = m.walls[host], g = wallGeom(w), c = (start + end) / 2, pos = vert ? (c - w.y1) * g.uy : (c - w.x1) * g.ux;
    const ow = Math.min(opening, width - 600);
    const q0 = pos - width / 2 - t / 2, q1 = pos + width / 2 + t / 2;   // tilbygningens ydersider langs facaden
    let clash = (w.openings || []).filter((o) => Math.abs(o.pos - pos) < (o.width + ow) / 2 + 50);
    // Et vindue, der kommer til at sidde bag tilbygningens væg eller inde i den, kan ikke blive: det rykkes ud ved siden af, hvis der er plads – ellers mures det til
    const flyt = new Map(); for (const o of w.openings || []) { if (clash.includes(o) || o.type !== "window" || o.pos + o.width / 2 <= q0 || o.pos - o.width / 2 >= q1) continue; const nyP = o.pos > pos ? q1 + 150 + o.width / 2 : q0 - 150 - o.width / 2, delvis = o.pos + o.width / 2 > q1 - t || o.pos - o.width / 2 < q0 + t; if (delvis && nyP - o.width / 2 > 150 && nyP + o.width / 2 < g.len - 150 && !(w.openings || []).some((z) => z !== o && Math.abs(z.pos - nyP) < (z.width + o.width) / 2 + 150)) flyt.set(o, Math.round(nyP)); else clash = [...clash, o]; }
    fjernet = [{ i: host, openings: w.openings || [] }];
    const walls = m.walls.map((x, i) => (i === host ? { ...x, openings: [...(x.openings || []).filter((o) => !clash.includes(o)).map((o) => (flyt.has(o) ? { ...o, pos: flyt.get(o) } : o)), { pos: Math.round(pos), width: ow, height: 2100, sill: 0, type: "door", phase: "ny", open: ow > 1000 }].sort((a, z) => a.pos - z.pos) } : x));
    m = { ...m, walls };
    if (clash.length) notes.push(`${clash.length} eksisterende vindue/dør i facaden er taget ud: de sad, hvor tilbygningen eller åbningen til den kommer.`); if (flyt.size) notes.push(`${flyt.size} eksisterende vindue${flyt.size > 1 ? "r" : ""} er rykket fri af tilbygningens væg – kontrollér, at det kan lade sig gøre.`);
  } else notes.push("Fandt ikke den eksisterende facadevæg – tilføj selv en dør/åbning.");
  // Vinduer i den nye ydervæg (glas ≥ 10 % af gulvarealet)
  const area = (width * depth) / 1e6, need = (area * 0.1) / 0.75 * 1e6, wl = Math.hypot(wB.x2 - wB.x1, wB.y2 - wB.y1);
  const n = windows > 0 ? Math.min(windows, Math.max(1, Math.floor(wl / 1300))) : need > 2.2e6 && wl > 4200 ? 2 : 1, ww = Math.min(2400, Math.max(900, r100(need / 1300 / n)));
  const newB = m.walls.length - 2;
  m.walls[newB] = { ...m.walls[newB], openings: Array.from({ length: n }, (_, k) => ({ pos: Math.round((wl * (k + 1)) / (n + 1)), width: Math.min(ww, wl / n - 400), height: roof === "flat" ? 1300 : 1500, sill: roof === "flat" ? 900 : 700, type: "window", phase: "ny" })) };
  if (gardenDoor) { // terrassedør i den ene gavl (siden af tilbygningen)
    const iA = m.walls.length - 3, la = Math.hypot(wA.x2 - wA.x1, wA.y2 - wA.y1);
    if (la >= 1800) m.walls[iA] = { ...m.walls[iA], openings: [{ pos: Math.round(la * 0.55), width: Math.min(1000, la - 800), height: 2100, sill: 0, type: "door", phase: "ny" }] };
    else notes.push("Gavlen er for kort til en terrassedør.");
  }
  const x0 = Math.min(wA.x1, wA.x2, wC.x1, wC.x2), x1 = Math.max(wA.x1, wA.x2, wC.x1, wC.x2), y0 = Math.min(wA.y1, wA.y2, wC.y1, wC.y2), y1 = Math.max(wA.y1, wA.y2, wC.y1, wC.y2);
  m.annex = { name, side, facade: fjernet, x0, y0, x1, y1, width, depth, windows, gardenDoor, opening, roof: { type: roof, pitch: roof === "flat" ? 2 : pitch, overhang: roof === "flat" ? 200 : 400, ridgeAxis: roof === "gable" ? (vert ? "x" : "y") : (vert ? "y" : "x") } };
  m.labels = [...(m.labels || []), { x: (x0 + x1) / 2, y: (y0 + y1) / 2, text: name, phase: "ny" }];
  if (roof === "mono" && side === "N") notes.push("Ensidigt tag hælder mod huset på denne side – overvej fladt tag eller saddeltag.");
  return { model: m, notes };
}

export function removeExtension(m) {
  if (!m.annex && !(m.walls || []).some(isNew)) return m;
  const foer = new Map((m.annex?.facade || []).map((q) => [q.i, q.openings]));   // facaden får sine vinduer igen
  return { ...m, annex: undefined, walls: m.walls.map((w, i) => (foer.has(i) && (w.openings || []).some((o) => o.phase === "ny") ? { ...w, openings: foer.get(i) } : w)).filter((w) => !isNew(w)).map((w) => ({ ...w, openings: (w.openings || []).filter((o) => o.phase !== "ny") })), labels: (m.labels || []).filter((l) => l.phase !== "ny") };
}

/** Tilbygningen som selvstændig model (til tag i 3D, mængder og pris). Den fælles væg er ikke med. */
export function annexModel(m) {
  if (!m.annex) return null;
  return { units: "mm", wallHeight: m.wallHeight || 2600, slab: true, build: m.build, prices: m.prices, roof: m.annex.roof, walls: m.walls.filter(isNew) };
}
export const mainModel = (m) => ({ ...m, walls: (m.walls || []).filter((w) => !isNew(w)), labels: (m.labels || []).filter((l) => l.phase !== "ny") });

// ---------------- Opførelse ----------------
/** Arbejdsnormer (timer pr. enhed) – grove erfaringstal for håndværkere i Danmark. */
export const NORMS = { mursten: 0.0125, fundament_lbm: 2.2, beton_m3: 3.5, eps_m3: 1.2, kapillar_m3: 1.0, traeskelet_lbm: 0.25, gips_m2: 0.45, mineraluld_m3: 1.6,
  tagsten_stk: 0.02, laegte_lbm: 0.06, undertag_m2: 0.15, spaer_stk: 1.5, tagpap_m2: 0.5, vindue_m2: 2.5, doer_stk: 4, traegulv_m2: 0.7, letbeton_m2: 0.9,
  dampspaerre_m2: 0.08, traebeklaedning_m2: 0.9, vindspaer_m2: 0.25, puds_m2: 1.2, moertel_m2: 0 };

const PHASES = [
  { key: "myndighed", navn: "Forberedelse og byggetilladelse", keys: [], fast: 16, tjek: ["Søg byggetilladelse på bygogmiljoe.dk (tegninger, situationsplan, snit, energiramme)", "Tjek lokalplan, bebyggelsesprocent, 2,5 m til skel og højdegrænseplan (BR18 §§ 170–180)", "LER-graveforespørgsel før der graves (kloak, el, vand, fiber)", "Orientér naboerne; bestil container og byggestrøm"] },
  { key: "fundament", navn: "Udgravning og fundament", keys: ["fundament_lbm"], fast: 8, tjek: ["Udgrav til frostfri dybde (min. 0,9 m) og bæredygtig bund", "Støb stribefundament, sokkelblokke og kantisolering", "Afsæt vinkel og højde efter eksisterende sokkel"] },
  { key: "gulv", navn: "Terrændæk", keys: ["kapillar_m3", "eps_m3", "beton_m3"], fast: 4, tjek: ["Kapillarbrydende lag komprimeret", "EPS i to lag med forskudte samlinger; radonsikring", "Gulvniveau = eksisterende gulv (niveaufrit)"] },
  { key: "vaegge", navn: "Vægge (råhus)", keys: ["mursten", "moertel_m2", "letbeton_m2", "mineraluld_m3", "traeskelet_lbm", "vindspaer_m2", "traebeklaedning_m2", "puds_m2"], fast: 6, tjek: ["Mur/rejs vægge i lod; bindere i hulmur", "Isolering uden huller; murpap/fugtspærre over sokkel", "Forbind til eksisterende hus med glidende forbindelse"] },
  { key: "tag", navn: "Tag og tagdækning", keys: ["spaer_stk", "undertag_m2", "laegte_lbm", "tagsten_stk", "tagpap_m2"], fast: 8, tjek: ["Spær/bjælker efter statik; vindafstivning", "Inddækning mod eksisterende hus (zink/bly)", "Tagrender og nedløb til regnvandsafløb"] },
  { key: "lukning", navn: "Vinduer, døre og gennembrydning", keys: ["vindue_m2", "doer_stk"], fast: 10, tjek: ["Gennembrydning af eksisterende ydervæg: overligger/stålbjælke efter ingeniørens beregning", "Montér vinduer med fugebånd; lufttæthed", "Midlertidig afdækning mod vejr"] },
  { key: "installationer", navn: "El, vand, varme og ventilation", keys: [], fast: 24, tjek: ["Autoriseret elinstallatør og VVS'er", "Gulvvarme/radiator tilkobles eksisterende anlæg", "Ventilation i vådrum"] },
  { key: "indvendig", navn: "Indvendig færdiggørelse", keys: ["dampspaerre_m2", "gips_m2", "traegulv_m2"], fast: 12, tjek: ["Dampspærre tæt (tapede samlinger)", "Gips 2 lag, spartel og maling", "Gulv og lister"] },
  { key: "aflevering", navn: "Aflevering og færdigmelding", keys: [], fast: 4, tjek: ["Færdigmeld til kommunen (bygogmiljoe.dk) – BBR opdateres", "Mangelgennemgang og oprydning"] },
];

/**
 * Opførelsesplan: faser med materialer (fra mængdeudtrækket), timer, dage og pris. take = takeoff(...) fra cad-build.
 * timepris i kr. ekskl. moms; mand = antal håndværkere på pladsen.
 */
export function buildGuide(take, { timepris = 480, mand = 2 } = {}) {
  const rows = take?.rows || [];
  const phases = PHASES.map((p) => {
    const mats = rows.filter((r) => p.keys.includes(r.key));
    const timer = Math.round(p.fast + mats.reduce((s, r) => s + (NORMS[r.key] || 0) * r.mængde, 0));
    const mat = mats.reduce((s, r) => s + r.beløb, 0);
    return { ...p, materialer: mats, timer, dage: Math.max(1, Math.ceil(timer / (mand * 7.4))), arbejde: timer * timepris, materialepris: mat };
  });
  const sum = (k) => phases.reduce((s, p) => s + p[k], 0);
  const andet = rows.filter((r) => !PHASES.some((p) => p.keys.includes(r.key))).reduce((s, r) => s + r.beløb, 0);
  const total = sum("arbejde") + sum("materialepris") + andet;
  return { phases, timer: sum("timer"), dage: sum("dage"), arbejde: sum("arbejde"), materialer: sum("materialepris") + andet, total, inklMoms: Math.round(total * 1.25), timepris, mand };
}
