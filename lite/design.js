import { siteCost } from "./site-elements.js";
// Arkitektonisk design med ét tryk: tagform og -dækning, facade, vinduer, døre, isoleringsmateriale og stilpakker.
// Rene funktioner og kataloger (ingen DOM) – bruges af Design-fanen, facadetegninger, 3D og priser. Mål i mm.

/** Facadematerialer. pattern styrer signaturen på facadetegningen; color er grundfarven (også i 3D). kr = pris pr. m² ekskl. moms (materialer + arbejde, vejledende). */
export const FACADES = {
  tegl_roed: { navn: "Rød tegl", group: "Tegl", color: "#b85a3e", joint: "#e9d8cc", pattern: "brick", kr: 1450 },
  tegl_gul: { navn: "Gul tegl", group: "Tegl", color: "#d9b56c", joint: "#f3ead7", pattern: "brick", kr: 1450 },
  tegl_blod: { navn: "Blødstrøgen hvid tegl", group: "Tegl", color: "#ece6da", joint: "#cfc6b5", pattern: "brick", kr: 1650 },
  tegl_sort: { navn: "Sort/antracit tegl", group: "Tegl", color: "#3b3a3a", joint: "#7c7b78", pattern: "brick", kr: 1750 },
  tegl_lang: { navn: "Langformat tegl (Kolumba)", group: "Tegl", color: "#8f7d6b", joint: "#cfc3b4", pattern: "longbrick", kr: 2300 },
  puds_hvid: { navn: "Hvid puds", group: "Puds", color: "#f1efe9", pattern: "render", kr: 950 },
  puds_graa: { navn: "Lysegrå puds", group: "Puds", color: "#c9c8c3", pattern: "render", kr: 950 },
  vandskuret: { navn: "Vandskuret, kalket", group: "Puds", color: "#efe6cf", pattern: "render", kr: 850 },
  trae_sort: { navn: "Sort træ, lodret (klink)", group: "Træ", color: "#26272a", line: "#111", pattern: "boardV", kr: 900 },
  trae_natur: { navn: "Lærk/natur, lodret", group: "Træ", color: "#b8915e", line: "#8b6a40", pattern: "boardV", kr: 950 },
  trae_vandret: { navn: "Træ vandret, gråbejdset", group: "Træ", color: "#8f9190", line: "#6c6e6d", pattern: "boardH", kr: 900 },
  trae_brændt: { navn: "Brændt træ (shou sugi ban)", group: "Træ", color: "#1d1b1a", line: "#3a3430", pattern: "boardV", kr: 1300 },
  fibercement: { navn: "Fibercementplader", group: "Plader", color: "#7d8186", line: "#5e6166", pattern: "panel", kr: 1100 },
  zink: { navn: "Zink, stående fals", group: "Plader", color: "#8c949a", line: "#6b7378", pattern: "seam", kr: 2100 },
  cortenstaal: { navn: "Cortenstål", group: "Plader", color: "#8a4b2a", line: "#6e3a1f", pattern: "panel", kr: 2400 },
  skifer: { navn: "Skiferbeklædning", group: "Plader", color: "#4a4f55", line: "#33373b", pattern: "slate", kr: 2000 },
};

/** Tagdækning. pitch = [mindste, største] taghældning i grader. kg = vægt pr. m². */
export const COVERS = {
  tegl_roed: { navn: "Røde vingetegl", color: "#9c4a36", pattern: "tile", pitch: [25, 60], kg: 45, kr: 1100 },
  tegl_sort: { navn: "Sorte glaserede tegl", color: "#2c2b2b", pattern: "tile", pitch: [25, 60], kg: 45, kr: 1350 },
  beton: { navn: "Betontagsten, grå", color: "#5a5d61", pattern: "tile", pitch: [15, 60], kg: 42, kr: 750 },
  fibercement: { navn: "Fibercement-bølgeplader", color: "#6f7377", pattern: "wave", pitch: [14, 60], kg: 17, kr: 650 },
  skifer: { navn: "Naturskifer", color: "#3e4247", pattern: "slate", pitch: [25, 90], kg: 35, kr: 1900 },
  zink: { navn: "Zink, falstag", color: "#8a9298", pattern: "seam", pitch: [5, 90], kg: 7, kr: 1500 },
  staal: { navn: "Stålplader, sort", color: "#25282c", pattern: "seam", pitch: [4, 90], kg: 6, kr: 600 },
  straa: { navn: "Stråtag", color: "#b08a4e", pattern: "thatch", pitch: [45, 60], kg: 35, kr: 1700 },
  tagpap: { navn: "Tagpap 2 lag", color: "#30343a", pattern: "flat", pitch: [0, 30], kg: 5, kr: 450 },
  sedum: { navn: "Grønt tag (sedum)", color: "#6f8f4e", pattern: "green", pitch: [0, 30], kg: 60, kr: 900 },
  solcelle: { navn: "Solcelletag (integreret)", color: "#1c2733", pattern: "pv", pitch: [10, 60], kg: 18, kr: 2600 },
};

/** Tagformer. */
export const ROOFS = {
  flat: { navn: "Fladt tag", pitch: 2 }, mono: { navn: "Ensidigt (pult)", pitch: 12 }, gable: { navn: "Saddeltag", pitch: 35 }, hip: { navn: "Valmtag", pitch: 30 },
};

/** Isoleringsmaterialer (λ i W/mK, CO₂ kg/m³, pris kr/m³ vejledende). */
export const INSULATION = {
  mineraluld: { navn: "Mineraluld", lambda: 0.034, co2: 30, kr: 650 },
  stenuld: { navn: "Stenuld", lambda: 0.035, co2: 45, kr: 700 },
  glasuld32: { navn: "Glasuld klasse 32", lambda: 0.032, co2: 28, kr: 780 },
  eps: { navn: "EPS (flamingo)", lambda: 0.031, co2: 75, kr: 900 },
  pir: { navn: "PIR-plader", lambda: 0.022, co2: 110, kr: 2300 },
  traefiber: { navn: "Træfiber", lambda: 0.038, co2: -60, kr: 1900 },
  papiruld: { navn: "Papiruld (indblæst)", lambda: 0.040, co2: -20, kr: 900 },
  hamp: { navn: "Hamp/hør", lambda: 0.040, co2: -40, kr: 2100 },
};

/** Vinduestyper: cols × rows felter; fixed = fast karm (ingen åbning); sill = typisk brystning. */
export const WINDOWS = {
  fag1: { navn: "1-fag", cols: 1, rows: 1, opening: "side" },
  fag2: { navn: "2-fag", cols: 2, rows: 1, opening: "side" },
  fag3: { navn: "3-fag", cols: 3, rows: 1, opening: "side" },
  dannebrog: { navn: "Dannebrogsvindue", cols: 2, rows: 2, opening: "side", topSplit: 0.38 },
  sprosser: { navn: "Sprossevindue (6 ruder)", cols: 2, rows: 3, opening: "side", bars: true },
  tophaengt: { navn: "Tophængt", cols: 1, rows: 1, opening: "top" },
  fast: { navn: "Fast/panorama", cols: 1, rows: 1, opening: "none" },
  panorama: { navn: "Gulv-til-loft glas", cols: 2, rows: 1, opening: "none", tall: true },
  baand: { navn: "Vinduesbånd (højt)", cols: 3, rows: 1, opening: "top", high: true },
};
export const FRAMES = { trae: { navn: "Træ", kr: 1.0, u: 0 }, traealu: { navn: "Træ/alu", kr: 1.25, u: -0.03 }, plast: { navn: "Plast (PVC)", kr: 0.8, u: 0.02 }, alu: { navn: "Aluminium", kr: 1.35, u: 0.08 } };
export const FRAME_COLORS = { hvid: { navn: "Hvid", color: "#f4f4f2" }, sort: { navn: "Sort", color: "#1f2124" }, antracit: { navn: "Antracit", color: "#3d4247" }, graa: { navn: "Lysegrå", color: "#b9bcbf" }, eg: { navn: "Eg/natur", color: "#a57c4f" }, groen: { navn: "Mørkegrøn", color: "#2f4a3a" } };
export const GLASS = { lag2: { navn: "2-lags energi", u: 1.1, kr: 0.85 }, lag3: { navn: "3-lags energi", u: 0.75, kr: 1.0 }, sol: { navn: "3-lags solafskærm.", u: 0.75, kr: 1.15 }, lyd: { navn: "3-lags lydglas", u: 0.8, kr: 1.2 } };
export const DOORS = {
  inder: { navn: "Inderdør", glass: 0, leaves: 1 },
  massiv: { navn: "Hoveddør, massiv", glass: 0, leaves: 1 }, glas: { navn: "Hoveddør med glas", glass: 0.35, leaves: 1 }, terrasse: { navn: "Terrassedør", glass: 0.75, leaves: 1 },
  fransk: { navn: "Fransk dør (2 fløje)", glass: 0.75, leaves: 2 }, skyde: { navn: "Skydedør", glass: 0.85, leaves: 2, slide: true }, garage: { navn: "Garageport (ledhejs)", glass: 0, leaves: 1, panels: true },
};

/** Standarddesign (svarer til det, tegningerne viste før). */
export const DEFAULT_DESIGN = { facade: "tegl_roed", cover: "beton", window: { style: "fag2", frame: "trae", color: "hvid", glass: "lag3" }, door: "glas", insMat: "mineraluld" };

/** Stilpakker: sætter alt på én gang. */
export const STYLES = {
  murermester: { navn: "Klassisk murermestervilla", tekst: "Rød tegl, valmtag med tegl, hvide dannebrogsvinduer", roof: { type: "hip", pitch: 35, overhang: 450 },
    build: { ext: "hulmur", roof: "koldtloft", floor: "terraen" }, design: { facade: "tegl_roed", cover: "tegl_roed", window: { style: "dannebrog", frame: "trae", color: "hvid", glass: "lag3" }, door: "massiv", insMat: "mineraluld" } },
  funkis: { navn: "Moderne funkis", tekst: "Hvid puds, fladt tag, store sorte alu-vinduer", roof: { type: "flat", pitch: 2, overhang: 200 },
    build: { ext: "letbeton", roof: "fladt", floor: "terraen" }, design: { facade: "puds_hvid", cover: "tagpap", window: { style: "panorama", frame: "alu", color: "sort", glass: "lag3" }, door: "skyde", insMat: "eps" } },
  nordisk: { navn: "Nordisk træhus", tekst: "Sort lodret træ, saddeltag med stål, træ/alu-vinduer", roof: { type: "gable", pitch: 40, overhang: 300 },
    build: { ext: "traeskelet", roof: "varmtag", floor: "terraen" }, design: { facade: "trae_sort", cover: "staal", window: { style: "fag1", frame: "traealu", color: "sort", glass: "lag3" }, door: "terrasse", insMat: "mineraluld" } },
  baeredygtig: { navn: "Bæredygtigt (lavt CO₂)", tekst: "Lærketræ, træfiber, grønt tag og 3-lags glas", roof: { type: "mono", pitch: 8, overhang: 400 },
    build: { ext: "traeskelet", roof: "fladt", floor: "terraen" }, design: { facade: "trae_natur", cover: "sedum", window: { style: "fag2", frame: "trae", color: "eg", glass: "lag3" }, door: "terrasse", insMat: "traefiber" } },
  sommerhus: { navn: "Sommerhus", tekst: "Gråbejdset træ, ensidigt tag med bølgeplader, terrassedøre", roof: { type: "mono", pitch: 15, overhang: 500 },
    build: { ext: "traeskelet", roof: "varmtag", floor: "traebjaelke" }, design: { facade: "trae_vandret", cover: "fibercement", window: { style: "fag2", frame: "trae", color: "hvid", glass: "lag2" }, door: "fransk", insMat: "papiruld" } },
  moderne_tegl: { navn: "Moderne tegl", tekst: "Sort langformat tegl, saddeltag uden udhæng, vinduesbånd", roof: { type: "gable", pitch: 45, overhang: 50 },
    build: { ext: "hulmur", roof: "varmtag", floor: "terraen" }, design: { facade: "tegl_sort", cover: "tegl_sort", window: { style: "baand", frame: "traealu", color: "antracit", glass: "lag3" }, door: "glas", insMat: "glasuld32" } },
  landhus: { navn: "Landhus med stråtag", tekst: "Kalket mur, stråtag, sprossevinduer", roof: { type: "gable", pitch: 50, overhang: 500 },
    build: { ext: "letbeton", roof: "koldtloft", floor: "terraen" }, design: { facade: "vandskuret", cover: "straa", window: { style: "sprosser", frame: "trae", color: "groen", glass: "lag2" }, door: "massiv", insMat: "hamp" } },
};

export const designOf = (m) => {
  const fk = Object.keys(FACADES).find((k) => FACADES[k] === facadeRaa(m)), ck = Object.keys(COVERS).find((k) => COVERS[k] === coverRaa(m));
  return { ...DEFAULT_DESIGN, facade: fk, cover: ck, ...(m?.design || {}), window: { ...DEFAULT_DESIGN.window, ...(m?.design?.window || {}) } };
};

/** Facadens farve: designvalg, ellers ud fra vægtypen (bagudkompatibelt). */
const egenFarve = (m, k) => (/^#[0-9a-f]{6}$/i.test(m?.design?.pro?.farver?.[k] || "") ? m.design.pro.farver[k] : null);
/** Vinduesrammernes farve: egen farve, ellers den valgte standardfarve. */
export const rammeFarve = (m) => egenFarve(m, "ramme") || FRAME_COLORS[designOf(m).window.color]?.color || "#f4f4f2";
export const facadeOf = (m) => { const F = facadeRaa(m), c = egenFarve(m, "facade"); return c ? { ...F, color: c, ...(F.line ? { line: hexTo(c, 0.72) } : {}) } : F; };
export const coverOf = (m) => { const C = coverRaa(m), c = egenFarve(m, "tag"); return c ? { ...C, color: c } : C; };
function facadeRaa(m) {
  if (m?.design?.facade && FACADES[m.design.facade]) return FACADES[m.design.facade];
  const ext = m?.build?.ext;
  return ext === "traeskelet" ? FACADES.trae_natur : ext === "letbeton" ? FACADES.puds_hvid : FACADES.tegl_roed;
}
function coverRaa(m) {
  if (m?.design?.cover && COVERS[m.design.cover]) return COVERS[m.design.cover];
  return !m?.roof || m.roof.type === "flat" ? COVERS.tagpap : COVERS.beton;
}

/**
 * Tilpas en model med et designvalg. patch kan indeholde: style (nøgle i STYLES), roof ({type,pitch,overhang}),
 * facade, cover, window ({style,frame,color,glass}), door, insMat. applyWin: "all" (standard) sætter vinduestypen på alle vinduer.
 * buildFn = applyBuild fra cad-build.js (sendes ind for at undgå cirkulær import).
 */
export function applyDesign(m, patch = {}, { buildFn = null } = {}) {
  let out = { ...m, design: designOf(m) };
  if (patch.style && STYLES[patch.style]) {
    const s = STYLES[patch.style];
    out = { ...out, roof: { ...(out.roof || {}), ...s.roof }, design: { ...out.design, ...s.design, window: { ...s.design.window } } };
    delete out.design.pro;   // en stil sætter alt – egne farver og detaljer hører til det gamle design
    if (buildFn) out = buildFn({ ...out, build: { ...(out.build || {}), ins: {} } }, { ...s.build, insMat: s.design.insMat });
    out.design.style = patch.style;
  }
  if (patch.roof) {
    const was = out.roof?.type || "flat";
    out = { ...out, roof: { ...(out.roof || {}), ...patch.roof } };
    const now = out.roof.type;
    if (patch.roof.type && patch.roof.pitch == null) out.roof.pitch = ROOFS[now]?.pitch ?? out.roof.pitch;
    // tag-opbygning og dækning følger tagformen
    if (buildFn && (now === "flat") !== (was === "flat")) out = buildFn(out, { roof: now === "flat" ? "fladt" : "koldtloft" });
    const cov = COVERS[out.design.cover];
    if (cov && (out.roof.pitch < cov.pitch[0] || out.roof.pitch > cov.pitch[1])) out.design = { ...out.design, cover: now === "flat" || out.roof.pitch < 4 ? "tagpap" : out.roof.pitch < 15 ? "staal" : out.roof.pitch < 25 ? "beton" : out.design.cover };
  }
  const udenFarve = (k) => { if (out.design.pro?.farver?.[k]) { const farver = { ...out.design.pro.farver }; delete farver[k]; out.design = { ...out.design, pro: { ...out.design.pro, farver } }; } };
  if (patch.facade && out.design.pro?.hjoerner && FACADES[patch.facade]?.group !== "Træ") { const pro = { ...out.design.pro }; delete pro.hjoerner; out.design = { ...out.design, pro }; }   // hjørnebrædder hører til træ
  if (patch.facade) udenFarve("facade"); if (patch.cover) udenFarve("tag"); if (patch.window?.color) udenFarve("ramme");
  for (const k of ["facade", "cover", "door", "insMat"]) if (patch[k] != null) out.design = { ...out.design, [k]: patch[k] };
  if (patch.insMat && buildFn) out = buildFn(out, { insMat: patch.insMat });
  if (patch.window) out.design = { ...out.design, window: { ...out.design.window, ...patch.window } };
  if (patch.style == null && (patch.facade || patch.cover || patch.window || patch.door || patch.roof)) delete out.design.style;
  // Vinduer og døre: typen sættes på åbningerne (enkeltvis kan de rettes i planen)
  if (patch.window?.style || patch.style || patch.door) {
    const ws = out.design.window.style, wdef = WINDOWS[ws] || WINDOWS.fag2;
    out.walls = (out.walls || []).map((w) => ({ ...w, openings: (w.openings || []).map((o) => {
      if (o.type === "door") return patch.door || patch.style ? { ...o, style: out.design.door } : o;
      if (!(patch.window?.style || patch.style)) return o;
      const n = { ...o, style: ws };
      if (wdef.tall && w.type !== "int") { n.sill = 100; n.height = Math.max(o.height, (out.wallHeight || 2600) - 350); }
      else if (wdef.high && w.type !== "int") { n.sill = 1500; n.height = 700; }
      else if (o.style && (WINDOWS[o.style]?.tall || WINDOWS[o.style]?.high)) { n.sill = 900; n.height = 1300; }
      return n;
    }) }));
  }
  return out;
}

/** Advarsler for designvalgene (taghældning mod tagdækning, stråtag og afstand, fladt tag med tegl …). */
export function designChecks(m) {
  const d = designOf(m), out = [], roof = m.roof || { type: "flat", pitch: 2 }, p = roof.type === "flat" ? (roof.pitch ?? 2) : roof.pitch ?? 30, cov = COVERS[d.cover];
  if (cov && (p < cov.pitch[0] || p > cov.pitch[1])) out.push({ level: "bad", text: `${cov.navn} kræver ${cov.pitch[0]}–${cov.pitch[1]}° – taget er ${p}°.` });
  if (d.cover === "straa") out.push({ level: "warn", text: "Stråtag: brandkrav – normalt mindst 10 m til skel og andre bygninger (BR18 brand)." });
  if (d.cover === "sedum") out.push({ level: "info", text: "Grønt tag vejer ca. 60 kg/m² vådt – spær/bjælker skal dimensioneres til det." });
  if (d.cover === "solcelle") out.push({ level: "info", text: "Solcelletag: vend den største tagflade mod syd for bedst ydelse." });
  if (d.window.glass === "lag2") out.push({ level: "warn", text: "2-lags glas klarer sjældent energikravene i nybyggeri – vælg 3-lags." });
  if (roof.type !== "flat" && (roof.overhang ?? 400) < 150 && /trae/.test(d.facade)) out.push({ level: "warn", text: "Træfacade uden udhæng ældes hurtigt – overvej mindst 30 cm udhæng." });
  return out;
}

/** Vinduets U-værdi (glas + ramme, forenklet). */
export const windowU = (m) => { const d = designOf(m); return Math.round(((GLASS[d.window.glass]?.u ?? 0.75) + 0.12 + (FRAMES[d.window.frame]?.u ?? 0)) * 100) / 100; };

/**
 * Pris for designvalgene (vejledende, ekskl. moms): facade, tagdækning og vinduer/døre. q = estimate(m).
 * Returnerer { rows: [{ post, mængde, enhed, beløb }], total }.
 */
export function designCost(m, q) {
  const d = designOf(m), fac = facadeOf(m), cov = coverOf(m);
  const w = WINDOWS[d.window.style] || WINDOWS.fag2, fr = FRAMES[d.window.frame] || FRAMES.trae, gl = GLASS[d.window.glass] || GLASS.lag3;
  const winKr = Math.round((q.windowArea || 0) * 4200 * fr.kr * gl.kr * (1 + (w.cols * w.rows - 1) * 0.06));
  // Kun døre i ydervæggene: de indvendige døre hører ikke til facaden
  const yder = m?.walls?.length ? m.walls.filter((x) => x.type !== "int").reduce((n, x) => n + (x.openings || []).filter((o) => o.type === "door").length, 0) : q.doors || 0;
  const doorKr = Math.round(yder * ({ massiv: 14000, glas: 16000, terrasse: 15000, fransk: 24000, skyde: 38000, garage: 22000 }[d.door] || 16000) * fr.kr);
  const rows = [
    ...addonCost(m), ...siteCost(m),
    { post: `Facade: ${fac.navn}`, mængde: q.extWallArea, enhed: "m²", beløb: Math.round(q.extWallArea * fac.kr) },
    { post: `Tag: ${cov.navn}`, mængde: q.roofArea, enhed: "m²", beløb: Math.round(q.roofArea * cov.kr) },
    { post: `Vinduer: ${w.navn}, ${fr.navn}, ${gl.navn}`, mængde: q.windowArea, enhed: "m²", beløb: winKr },
    { post: `Yderdøre: ${DOORS[d.door]?.navn || "Dør"}`, mængde: yder, enhed: "stk", beløb: doorKr },
  ];
  return { rows, total: rows.reduce((s, r) => s + r.beløb, 0) };
}

const hexTo = (h, k) => { const n = parseInt(h.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * k)))); return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join(""); };

/** Murværk i kvartstens-, kryds- eller stablet forbandt (L = stenlængde, h = skiftehøjde inkl. fuge). */
function murForbandt(id, c, j, slags, L, h, sw) {
  const n = slags === "kryds" ? 4 : slags === "stablet" ? 1 : 2, P = [];
  for (let r = 0; r < n; r++) { const y = r * h, xs = slags === "stablet" ? [0] : slags === "kvart" ? [(r % 2) * L * 0.25] : r % 2 ? [L * 0.25, L * 0.75] : [r === 2 ? L * 0.5 : 0]; P.push(`M0 ${y + h - sw / 2}H${L}`, ...xs.map((x) => `M${x} ${y}V${y + h}`)); }
  return `<pattern id="${id}" width="${L}" height="${n * h}" patternUnits="userSpaceOnUse"><rect width="${L}" height="${n * h}" fill="${c}"/><path d="${P.join("")}" stroke="${j}" stroke-width="${sw}"/></pattern>`;
}

/** SVG-mønster for en facade (id unik). Mål i mm (1 enhed = 1 mm). */
export function facadePattern(id, f) {
  const c = f.color, j = f.joint || hexTo(c, 1.35), l = f.line || hexTo(c, 0.75);
  switch (f.pattern) {
    case "brick": if (f.forbandt && f.forbandt !== "loeber") return murForbandt(id, c, j, f.forbandt, 230, 66.5, 7); return `<pattern id="${id}" width="230" height="67" patternUnits="userSpaceOnUse"><rect width="230" height="67" fill="${c}"/><path d="M0 66.5H230M115 0V33.5M0 33.5H230M0 33.5V67M230 33.5V67" stroke="${j}" stroke-width="7"/></pattern>`;
    case "longbrick": if (f.forbandt && f.forbandt !== "loeber") return murForbandt(id, c, j, f.forbandt, 528, 50, 5); return `<pattern id="${id}" width="528" height="50" patternUnits="userSpaceOnUse"><rect width="528" height="50" fill="${c}"/><path d="M0 49.5H528M264 0V25M0 25H528M0 25V50M528 25V50" stroke="${j}" stroke-width="5"/></pattern>`;
    case "render": return `<pattern id="${id}" width="400" height="400" patternUnits="userSpaceOnUse"><rect width="400" height="400" fill="${c}"/><circle cx="90" cy="120" r="6" fill="${hexTo(c, 0.93)}"/><circle cx="300" cy="260" r="5" fill="${hexTo(c, 0.92)}"/><circle cx="210" cy="40" r="4" fill="${hexTo(c, 0.94)}"/></pattern>`;
    case "boardV": return `<pattern id="${id}" width="150" height="400" patternUnits="userSpaceOnUse"><rect width="150" height="400" fill="${c}"/><path d="M0 0V400M110 0V400" stroke="${l}" stroke-width="10"/></pattern>`;
    case "boardH": return `<pattern id="${id}" width="400" height="140" patternUnits="userSpaceOnUse"><rect width="400" height="140" fill="${c}"/><path d="M0 0H400" stroke="${l}" stroke-width="10"/></pattern>`;
    case "panel": return `<pattern id="${id}" width="1200" height="2400" patternUnits="userSpaceOnUse"><rect width="1200" height="2400" fill="${c}"/><path d="M0 0V2400M0 0H1200" stroke="${l}" stroke-width="16"/><circle cx="60" cy="60" r="10" fill="${l}"/><circle cx="1140" cy="60" r="10" fill="${l}"/></pattern>`;
    case "seam": return `<pattern id="${id}" width="480" height="400" patternUnits="userSpaceOnUse"><rect width="480" height="400" fill="${c}"/><path d="M0 0V400" stroke="${l}" stroke-width="22"/></pattern>`;
    case "slate": return `<pattern id="${id}" width="300" height="200" patternUnits="userSpaceOnUse"><rect width="300" height="200" fill="${c}"/><path d="M0 199H300M150 0V100M0 100H300M0 100V200M300 100V200" stroke="${l}" stroke-width="8"/></pattern>`;
    default: return `<pattern id="${id}" width="100" height="100" patternUnits="userSpaceOnUse"><rect width="100" height="100" fill="${c}"/></pattern>`;
  }
}

/** SVG-mønster for tagdækning set forfra. */
export function coverPattern(id, cv) {
  const c = cv.color, l = hexTo(c, 0.7), hi = hexTo(c, 1.2);
  switch (cv.pattern) {
    case "tile": return `<pattern id="${id}" width="300" height="340" patternUnits="userSpaceOnUse"><rect width="300" height="340" fill="${c}"/><path d="M0 338H300" stroke="${l}" stroke-width="14"/><path d="M150 0V340" stroke="${l}" stroke-width="6"/><path d="M20 40Q75 10 130 40" stroke="${hi}" stroke-width="10" fill="none" opacity=".5"/></pattern>`;
    case "wave": return `<pattern id="${id}" width="180" height="1000" patternUnits="userSpaceOnUse"><rect width="180" height="1000" fill="${c}"/><path d="M45 0V1000" stroke="${hi}" stroke-width="30" opacity=".35"/><path d="M135 0V1000" stroke="${l}" stroke-width="30" opacity=".5"/></pattern>`;
    case "slate": return `<pattern id="${id}" width="300" height="220" patternUnits="userSpaceOnUse"><rect width="300" height="220" fill="${c}"/><path d="M0 218H300M150 0V110M0 110H300M0 110V220M300 110V220" stroke="${l}" stroke-width="10"/></pattern>`;
    case "seam": return `<pattern id="${id}" width="520" height="400" patternUnits="userSpaceOnUse"><rect width="520" height="400" fill="${c}"/><path d="M0 0V400" stroke="${hi}" stroke-width="24" opacity=".6"/></pattern>`;
    case "thatch": return `<pattern id="${id}" width="120" height="220" patternUnits="userSpaceOnUse"><rect width="120" height="220" fill="${c}"/><path d="M10 0L30 220M50 0L65 220M90 0L100 220" stroke="${l}" stroke-width="7" opacity=".7"/><path d="M0 218H120" stroke="${l}" stroke-width="16"/></pattern>`;
    case "green": return `<pattern id="${id}" width="200" height="200" patternUnits="userSpaceOnUse"><rect width="200" height="200" fill="${c}"/><circle cx="40" cy="60" r="22" fill="${hi}" opacity=".6"/><circle cx="140" cy="140" r="28" fill="${l}" opacity=".5"/><circle cx="150" cy="40" r="14" fill="#c9b04a" opacity=".6"/></pattern>`;
    case "pv": return `<pattern id="${id}" width="1000" height="1700" patternUnits="userSpaceOnUse"><rect width="1000" height="1700" fill="${c}"/><path d="M0 0H1000M0 0V1700" stroke="#9aa6b2" stroke-width="20"/><path d="M0 425H1000M0 850H1000M0 1275H1000M250 0V1700M500 0V1700M750 0V1700" stroke="#33414f" stroke-width="6"/></pattern>`;
    default: return `<pattern id="${id}" width="400" height="400" patternUnits="userSpaceOnUse"><rect width="400" height="400" fill="${c}"/><path d="M0 399H400" stroke="${l}" stroke-width="8"/></pattern>`;
  }
}

/** Vinduesrammens felter i et vindue (u0..u1 × z0..z1, mm) ud fra typen. Returnerer [{x,z,w,h}] for glasfelterne. */
export function windowPanes(style, x, z0, w, h, fr = 70, bar = 50) {
  const s = WINDOWS[style] || WINDOWS.fag2;
  const cols = style === "fag2" && w < 900 ? 1 : style === "fag3" && w < 1500 ? 2 : s.cols, out = [];
  const iw = w - 2 * fr, ih = h - 2 * fr, cw = (iw - (cols - 1) * bar) / cols;
  const rowsH = s.topSplit ? [ih * s.topSplit - bar / 2, ih * (1 - s.topSplit) - bar / 2] : Array.from({ length: s.rows }, () => (ih - (s.rows - 1) * bar) / s.rows);
  for (let c = 0; c < cols; c++) {
    let zt = z0 + h - fr;
    for (const rh of rowsH) { out.push({ x: x + fr + c * (cw + bar), z: zt - rh, w: cw, h: rh }); zt -= rh + bar; }
  }
  return out;
}

// ---------------- Tilvalg: det man kan sætte på huset ----------------
/** Katalog. kr = vejledende pris (ekskl. moms) pr. enhed; unit beskriver enheden. */
export const ADDONS = {
  solceller: { navn: "Solceller", ikon: "☀", unit: "kWp", def: 6, min: 2, max: 15, kr: 11000, tekst: "Paneler på den sydvendte tagflade (ca. 5 m² pr. kWp)" },
  ovenlys: { navn: "Ovenlysvinduer", ikon: "◫", unit: "stk", def: 2, min: 1, max: 8, kr: 14000, tekst: "Tagvinduer 78×118 cm i tagfladen" },
  skorsten: { navn: "Skorsten / brændeovn", ikon: "▮", unit: "stk", def: 1, min: 1, max: 1, kr: 38000, tekst: "Stålskorsten gennem taget + brændeovn" },
  terrasse: { navn: "Terrasse (træ)", ikon: "▭", unit: "m²", def: 24, min: 6, max: 80, kr: 1600, tekst: "Hævet trædæk langs sydfacaden" },
  overdaekning: { navn: "Overdækket terrasse", ikon: "⌂", unit: "m²", def: 15, min: 6, max: 40, kr: 4500, tekst: "Glastag på stolper over terrassen" },
  carport: { navn: "Carport", ikon: "🚗", unit: "stk", def: 1, min: 1, max: 2, kr: 65000, tekst: "Enkelt carport 3,3 × 6 m med fladt tag" },
  varmepumpe: { navn: "Luft/vand-varmepumpe", ikon: "❄", unit: "stk", def: 1, min: 1, max: 1, kr: 95000, tekst: "Udedel ved gavlen" },
  ladestander: { navn: "Ladestander", ikon: "⚡", unit: "stk", def: 1, min: 1, max: 2, kr: 12000, tekst: "11 kW ved carport/indkørsel" },
};
export const addonsOf = (m) => (m?.addons || []).filter((a) => ADDONS[a.type]);
export function toggleAddon(m, type) {
  const has = addonsOf(m).some((a) => a.type === type);
  return { ...m, addons: has ? addonsOf(m).filter((a) => a.type !== type) : [...addonsOf(m), { type, n: ADDONS[type].def }] };
}
export function setAddon(m, type, n) {
  const c = ADDONS[type]; n = Math.max(c.min, Math.min(c.max, Math.round(n)));
  return { ...m, addons: addonsOf(m).map((a) => (a.type === type ? { ...a, n } : a)) };
}
export function addonCost(m) {
  return addonsOf(m).map((a) => ({ post: `${ADDONS[a.type].navn}`, mængde: a.n, enhed: ADDONS[a.type].unit, beløb: Math.round(a.n * ADDONS[a.type].kr) }));
}

/**
 * Placering af tilvalg i 3D (mm, z op): roof-objekter ligger på den tagflade, der vender mest mod syd.
 * b = bounds(m) (ydervæggenes centerlinjer), t = halv vægtykkelse. Returnerer liste af { kind, x, y, z, w, d, h, tilt, axis }.
 */
export function addonPlacements(m, b, t = 200) {
  const out = [], H = m.wallHeight || 2600, r = m.roof || { type: "flat" }, flat = !r.type || r.type === "flat";
  const tan = Math.tan(((flat ? 0 : r.pitch ?? 30) * Math.PI) / 180), ridgeX = r.ridgeAxis === "x" || (!r.ridgeAxis && b.w >= b.d);
  const roofT = flat ? 420 : 320 / Math.cos(Math.atan(tan)) + 120;
  // punkt på tagfladen: s = 0..1 langs tagfoden, f = 0..1 fra tagfod mod kip
  const on = (s, f) => {
    if (flat) return { x: b.minX + b.w * s, y: b.minY + b.d * (0.15 + 0.7 * f), z: H + roofT, tilt: 0, axis: "x" };
    if (ridgeX) { const run = (r.type === "mono" ? b.d : b.d / 2) + t; return { x: b.minX + b.w * s, y: b.minY - t + run * f, z: H + tan * run * f + roofT, tilt: Math.atan(tan), axis: "x" }; }
    const run = (r.type === "mono" ? b.w : b.w / 2) + t; return { x: b.minX - t + run * f, y: b.minY + b.d * s, z: H + tan * run * f + roofT, tilt: Math.atan(tan), axis: "y" };
  };
  const sky = addonsOf(m).some((a) => a.type === "ovenlys");
  for (const a of addonsOf(m)) {
    if (a.type === "solceller") {
      const area = a.n * 5, pw = 1050, ph = 1750, nPan = Math.ceil(area / ((pw * ph) / 1e6)), along = ridgeX ? b.w : b.d, per = Math.max(1, Math.floor((along * 0.85) / (pw + 20)));
      for (let k = 0; k < nPan; k++) { const c = k % per, row = Math.floor(k / per); if (row > (sky ? 1 : 2)) break; const p = on(0.075 + ((c + 0.5) * (pw + 20)) / along, sky ? 0.56 + row * 0.27 : 0.18 + row * 0.27); out.push({ kind: "pv", ...p, w: pw, d: ph, h: 40 }); }
    }
    if (a.type === "ovenlys") for (let k = 0; k < a.n; k++) { const p = on((k + 1) / (a.n + 1), 0.27); out.push({ kind: "skylight", ...p, w: 780, d: 1180, h: 90 }); }
    if (a.type === "skorsten") { const p = on(0.7, 0.85); out.push({ kind: "chimney", x: p.x, y: p.y, z: 0, w: 320, d: 320, h: p.z + 1200, tilt: 0, axis: "x" }); }
    if (a.type === "terrasse") { const w = Math.min(b.w + 2 * t, Math.max(3000, Math.sqrt(a.n) * 1600)), d = (a.n * 1e6) / w; out.push({ kind: "deck", x: b.minX - t + w / 2, y: b.minY - t - d / 2, z: 0, w, d, h: 160, tilt: 0, axis: "x" }); }
    if (a.type === "overdaekning") { const w = Math.min(b.w + 2 * t, Math.max(3000, Math.sqrt(a.n) * 1700)), d = (a.n * 1e6) / w; out.push({ kind: "canopy", x: b.maxX + t - w / 2, y: b.minY - t - d / 2, z: H - 150, w, d, h: 120, tilt: 0, axis: "x" }); }
    if (a.type === "carport") for (let k = 0; k < a.n; k++) out.push({ kind: "carport", x: b.maxX + t + 2400 + 1650 + k * 3300, y: b.minY + 3000, z: 0, w: 3300, d: 6000, h: 2400, tilt: 0, axis: "x" });
    if (a.type === "varmepumpe") out.push({ kind: "box", x: b.minX - t - 450, y: b.minY + b.d * 0.3, z: 0, w: 450, d: 1000, h: 900, color: "#dfe3e6", tilt: 0, axis: "x" });
    if (a.type === "ladestander") out.push({ kind: "box", x: b.maxX + t + 400, y: b.minY + 600, z: 0, w: 200, d: 200, h: 1300, color: "#2d3238", tilt: 0, axis: "x" });
  }
  return out;
}
