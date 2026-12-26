// Tegninger fra kommunens byggesagsarkiv (Weblager, Filarkiv …) → Jarvis. PDF eller foto af en plantegning bliver til
// huset "som det er" (vægge, døre, vinduer, rum) skaleret efter det rigtige omrids, og en kloaktegning bliver til
// ledninger og brønde på situationsplanen. AI'en aflæser billedet; tilpasningen er rene funktioner (testes i node).
import { bounds, SCHEMA, validateModel } from "./cad.js";
import { TRACE_PROMPT, MISSING_PROMPT, parseTrace, traceToModel, traceSummary, refineTrace, mergeTrace, foundList } from "./plan-trace.js";
import { roomsFromPixels, labelRegions, LABEL_PROMPT, retOp, drejNavne } from "./plan-pixels.js";

const PDFJS = "https://esm.sh/pdfjs-dist@4.0.379/build/pdf.mjs";
const PDFJS_WORKER = "https://esm.sh/pdfjs-dist@4.0.379/build/pdf.worker.mjs";

// ---------------- filer → billeder ----------------
/** PDF → op til maxPages billeder (data-URL). Kræver net første gang (pdf.js hentes). */
export async function pdfToImages(file, { maxPages = 6, width = 1600 } = {}) {
  const pdfjs = await import(/* @vite-ignore */ PDFJS);
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise, out = [];
  for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
    const page = await doc.getPage(i), vp0 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: width / vp0.width });
    const c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    out.push({ page: i, of: doc.numPages, url: c.toDataURL("image/jpeg", 0.85), w: c.width, h: c.height });
  }
  return out;
}
export function imageToDataURL(file, max = 1600) {
  return new Promise((resolve, reject) => {
    const im = new Image(), u = URL.createObjectURL(file);
    im.onload = () => { const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); resolve({ page: 1, of: 1, url: c.toDataURL("image/jpeg", 0.88), w: c.width, h: c.height }); };
    im.onerror = () => reject(new Error("Kunne ikke læse billedet"));
    im.src = u;
  });
}
export async function fileToPages(file) {
  if (/pdf/i.test(file.type) || /\.pdf$/i.test(file.name)) return pdfToImages(file);
  return [await imageToDataURL(file)];
}

// ---------------- AI-prompts ----------------
export const CLASSIFY_PROMPT = `Du ser én side fra en dansk byggesag. Svar KUN med JSON: {"type":"plantegning|kloaktegning|situationsplan|snit|facade|tekst|andet","aar":årstal eller null,"note":"kort"}.`;
export const PLAN_PROMPT = `${SCHEMA}

Du er bygningskonstruktør og aflæser en SCANNET plantegning fra et kommunalt byggesagsarkiv (ofte gammel, håndtegnet, med mål i mm eller cm).
Lav modellen af BYGNINGEN SOM DEN ER: alle ydervægge og indervægge, døre og vinduer med placering, rum med navne (fx "Stue", "Køkken", "Bad", "Vær.").
- Brug målene på tegningen. Står der ingen mål, så brug målestokken (fx 1:100) eller skøn ud fra en dør (~900 mm).
- Origo nederst til venstre, x mod højre, y opad, alt i mm. Ydervægge ~350–400 mm, indervægge ~100–150 mm.
- Ignorér møbler, tekstfelter, skraveringer og målelinjer som vægge.
Svar KUN med modellen som JSON.`;
export const SEWER_PROMPT = `Du aflæser en dansk KLOAKTEGNING (afløbsplan) fra et byggesagsarkiv. Koordinater i PIXELS på billedet (0,0 øverst til venstre).
Svar KUN med JSON:
{"hus_px":[[x,y],[x,y],[x,y],[x,y]],   // husets fire yderhjørner på tegningen (til at lægge kloakken rigtigt)
 "ledninger":[{"type":"spildevand|regnvand|faelles|draen","punkter":[[x,y],…],"dim_mm":110,"fald_promille":20}],
 "broende":[{"type":"rensebroend|tagbroend|sandfang|skelbroend|faskine|gulvafloeb","x":0,"y":0}],
 "stik":{"x":0,"y":0},"note":"kort – fx 'fællessystem til hovedledning i vejen'"}
Spildevand er typisk fuldt optrukket, regnvand stiplet. Tag kun det med, du kan se.`;

// ---------------- tilpasning (rene funktioner) ----------------
const extB = (m) => bounds({ walls: (m.walls || []).filter((w) => w.type !== "int" && w.phase !== "ny") });

/**
 * Skalér (og evt. drej 90°) en aflæst plantegning, så ydermålene passer med det rigtige omrids (kort/BBR).
 * Returnerer { model, k, rotated, afvigelse } – afvigelse er forskellen i form (0 = samme format).
 */
export function fitPlanToFootprint(plan, ref) {
  const b = extB(plan), r = extB(ref);
  if (!b.w || !b.d || !r.w || !r.d) return { model: plan, k: 1, rotated: false, afvigelse: null };
  const err = (w, d) => Math.abs(Math.log((w / d) / (r.w / r.d)));
  const rot = err(b.d, b.w) + 0.05 < err(b.w, b.d);
  let m = plan;
  if (rot) m = rotate90(plan);
  const bb = extB(m), sx = r.w / bb.w, sy = r.d / bb.d, k = Math.sqrt(sx * sy);
  const X = (x) => Math.round(r.minX + (x - bb.minX) * sx), Y = (y) => Math.round(r.minY + (y - bb.minY) * sy);
  const walls = m.walls.map((w) => {
    const horiz = Math.abs(w.y2 - w.y1) < Math.abs(w.x2 - w.x1), f = horiz ? sx : sy;
    return { ...w, x1: X(w.x1), y1: Y(w.y1), x2: X(w.x2), y2: Y(w.y2), openings: (w.openings || []).map((o) => ({ ...o, pos: Math.round(o.pos * f) })) };
  });
  return { model: { ...m, walls, labels: (m.labels || []).map((l) => ({ ...l, x: X(l.x), y: Y(l.y) })) }, k, rotated: rot, afvigelse: Math.round(Math.abs(Math.log(sx / sy)) * 100) / 100 };
}
function rotate90(m) {
  const R = ([x, y]) => [-y, x];
  return { ...m, walls: m.walls.map((w) => { const [x1, y1] = R([w.x1, w.y1]), [x2, y2] = R([w.x2, w.y2]); return { ...w, x1, y1, x2, y2 }; }), labels: (m.labels || []).map((l) => { const [x, y] = R([l.x, l.y]); return { ...l, x, y }; }) };
}

/** Behold husets egenskaber (konstruktion, tag, grund, udhuse, projekt) og læg den aflæste planløsning ind. */
export function mergePlan(cur, plan) {
  const { model } = fitPlanToFootprint(plan, cur);
  return { ...cur, walls: model.walls, labels: model.labels || [], items: [], program: undefined, roofParts: cur.roofParts?.length === 1 ? cur.roofParts : undefined, meta: { ...(cur.meta || {}), kilde: "Plantegning fra byggesagsarkivet" } };
}

/**
 * Kloak fra pixels → mm i modellen: husets hjørner på tegningen lægges oven på husets ydermål.
 * Y vendes (billede: ned; model: op). Returnerer { ledninger:[{type, pts, dim_mm, fald}], broende:[{type,x,y}], stik }.
 */
export function alignSewer(ai, m) {
  const hp = (ai?.hus_px || []).filter((p) => Array.isArray(p) && p.length >= 2);
  if (hp.length < 2) throw new Error("Kunne ikke se huset på kloaktegningen – prøv en tydeligere side");
  const px0 = Math.min(...hp.map((p) => p[0])), px1 = Math.max(...hp.map((p) => p[0])), py0 = Math.min(...hp.map((p) => p[1])), py1 = Math.max(...hp.map((p) => p[1]));
  const r = extB(m), t = ((m.walls || []).find((w) => w.type !== "int")?.thickness || 400) / 2;
  const ox = r.minX - t, oy = r.minY - t, W = r.w + 2 * t, D = r.d + 2 * t;
  // Samme orientering: dræj 90° hvis husets format på tegningen er "på højkant" i forhold til modellen
  const rot = (px1 - px0 > py1 - py0) !== (W >= D);
  const sx = W / ((rot ? py1 - py0 : px1 - px0) || 1), sy = D / ((rot ? px1 - px0 : py1 - py0) || 1);
  const T = ([x, y]) => (rot ? [Math.round(ox + (y - py0) * sx), Math.round(oy + (x - px0) * sy)] : [Math.round(ox + (x - px0) * sx), Math.round(oy + (py1 - y) * sy)]);
  const TYPES = ["spildevand", "regnvand", "faelles", "draen"];
  return {
    ledninger: (ai.ledninger || []).filter((l) => (l.punkter || []).length >= 2).map((l) => ({ type: TYPES.includes(l.type) ? l.type : "spildevand", pts: l.punkter.map(T), dim_mm: +l.dim_mm || null, fald: +l.fald_promille || null })),
    broende: (ai.broende || []).filter((b) => Number.isFinite(+b.x) && Number.isFinite(+b.y)).map((b) => { const [x, y] = T([+b.x, +b.y]); return { type: b.type || "broend", x, y }; }),
    stik: ai.stik && Number.isFinite(+ai.stik.x) ? (([x, y]) => ({ x, y }))(T([+ai.stik.x, +ai.stik.y])) : null,
    note: ai.note || "", rotated: rot,
  };
}
export const SEWER_STYLE = { spildevand: { c: "#8a5a2b", dash: "", navn: "Spildevand" }, regnvand: { c: "#1f6fb2", dash: "8 5", navn: "Regnvand" }, faelles: { c: "#6b3fa0", dash: "", navn: "Fællesledning" }, draen: { c: "#2e8b57", dash: "2 4", navn: "Dræn" } };
export const WELL_NAME = { rensebroend: "Rensebrønd", tagbroend: "Tagbrønd", sandfang: "Sandfang", skelbroend: "Skelbrønd", faskine: "Faskine", gulvafloeb: "Gulvafløb", broend: "Brønd" };

/** Samlet længde pr. type (m) – til mængder og tilbud. Ren funktion. */
export function sewerLengths(k) {
  const out = {};
  for (const l of k?.ledninger || []) { let s = 0; for (let i = 1; i < l.pts.length; i++) s += Math.hypot(l.pts[i][0] - l.pts[i - 1][0], l.pts[i][1] - l.pts[i - 1][1]); out[l.type] = Math.round(((out[l.type] || 0) + s / 1000) * 10) / 10; }
  return out;
}

// ---------------- AI-kald (browser) ----------------
const parseJSON = (raw) => JSON.parse(String(raw).match(/\{[\s\S]*\}/)?.[0] || "{}");
export async function classifyPage(generate, url) {
  try { return parseJSON(await generate([{ role: "system", content: CLASSIFY_PROMPT }, { role: "user", content: [{ type: "text", text: "Hvad er det for en side?" }, { type: "image_url", image_url: { url } }] }], { temperature: 0, max_tokens: 120 })); }
  catch { return { type: "andet" }; }
}
// Billedets bredde/højde (kun i browseren; ellers 1)
function aspectOf(url) {
  return new Promise((res) => { try { if (typeof Image === "undefined") return res(1); const im = new Image(); im.onload = () => res(im.width && im.height ? im.width / im.height : 1); im.onerror = () => res(1); im.src = url; } catch { res(1); } });
}
// Billedet som gråtoner (kun i browseren), nedskaleret så det går hurtigt – bruges til at måle væggene
function grayOf(url, max = 1100) {
  return new Promise((res) => { try { if (typeof Image === "undefined" || typeof document === "undefined") return res(null); const im = new Image();
    im.onload = () => { try { const k = Math.min(1, max / Math.max(im.width, im.height)), w = Math.max(1, Math.round(im.width * k)), h = Math.max(1, Math.round(im.height * k)), c = document.createElement("canvas"); c.width = w; c.height = h;
      const g = c.getContext("2d", { willReadFrequently: true }); g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.drawImage(im, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h);
      for (let p = 0, q = 0; p < d.length; p += 4, q++) out[q] = (d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8; res({ gray: out, w, h, aspect: im.width / im.height }); } catch { res(null); } };
    im.onerror = () => res(null); im.src = url; } catch { res(null); } });
}
/** Ligner billedet en plantegning? Målt på billedets pixels (ingen AI): "sikker", "maaske" eller false. */
export async function looksLikePlan(url) {
  const px = await grayOf(url); if (!px) return false;   // samme størrelse som når den tegnes op – formindsket mere flyder tynde vægge sammen
  try { const { planLikeness } = await import("./plan-pixels.js"); const l = planLikeness(px.gray, px.w, px.h); return l.sikker ? "sikker" : l.plan ? "maaske" : false; } catch { return false; }
}
let lastTrace = null;
const nu = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
// Huset tegnet ud fra væggene alene: rummene får numre, og er der ingen mål, sættes målestokken efter dørenes bredde.
function udenNavne(tr, reg, px0) {
  const grp = new Map(); for (const r of tr.rum) if (r.navn === "Rum") { if (!grp.has(r.gruppe)) grp.set(r.gruppe, grp.size + 1); r.navn = `Rum ${grp.get(r.gruppe)}`; }
  const nm = traceToModel(tr, { aspect: px0.aspect, furnish: false }), ok = nm && validateModel(nm);
  return ok?.ok ? { model: nm, check: ok, summary: traceSummary(nm, tr), udenNavne: true, skoennet: !nm.meta.maalFundet } : null;
}
/** Seneste aflæsning af et billede (til fejlsøgning). */
export function lastTraceReport() { if (lastTrace) return lastTrace; try { return JSON.parse(localStorage.getItem("jarvis-last-trace") || "null"); } catch { return null; } }
/** Plantegning fra billede: AI'en peger rummene ud, væggene måles på billedet, og modellen regnes ud (plan-trace.js). null hvis der ikke kunne findes rum. */
export async function traceFromImage(generate, url, hint = "", { onUdkast } = {}) {
  // A) Rummene findes direkte på billedets vægge (plan-pixels.js); AI'en sætter kun navne og læser mål. Det er langt mere præcist end AI-tegnede firkanter.
  // Billedet læses i fuld størrelse (op til 1600 px): jo flere pixels pr. væg, jo tættere kommer målene.
  const t0 = nu(), px0 = await grayOf(url, 1600);
  if (px0) { let navneP = null; try {
    // AI'en spørges med det samme, så den arbejder, mens væggene måles (det er den, der tager tiden)
    navneP = Promise.resolve().then(() => generate([{ role: "system", content: LABEL_PROMPT }, { role: "user", content: [{ type: "text", text: `Find alle rumnavne på denne plantegning og peg på hvert af dem.${hint ? " " + hint : ""}` }, { type: "image_url", image_url: { url } }] }], { temperature: 0, max_tokens: 2500 })).then((r) => ({ r }), (e) => ({ e }));
    const ret = retOp(px0.gray, px0.w, px0.h), reg = roomsFromPixels(ret.gray, px0.w, px0.h), tPix = nu() - t0;
    if (reg && reg.regions.length >= 3) {
      // Væggene er fundet: vis huset med det samme (rummene har numre), mens navne og mål læses
      if (onUdkast && reg.regions.length >= 4) { try { const u = udenNavne(labelRegions(reg, {}), reg, px0); if (u) onUdkast({ ...u, ms: Math.round(tPix) }); } catch { /* udkastet er en ekstra */ } }
      const svar = await navneP; if (svar.e?.code === "stopped") throw svar.e; const rawL = svar.r || "";   // AI'en er travl: væggene er stadig fundet, så tegningen laves uden navne
      let lab = {}; try { lab = JSON.parse(String(rawL).match(/\{[\s\S]*\}/)?.[0] || "{}"); } catch {}
      lab = drejNavne(lab, ret, px0.w, px0.h);
      const tr = labelRegions(reg, lab), navngivne = tr.rum.filter((r) => r.navn !== "Rum").length, tm = navngivne >= 2 ? traceToModel(tr, { aspect: px0.aspect }) : null, check = tm && validateModel(tm);
      lastTrace = { tid: new Date().toISOString(), metode: "vægge fra billedet + navne fra AI", billede: `${px0.w}×${px0.h}`, rettet_op_grader: ret.vinkel, ms_vaegge: Math.round(tPix), ms_i_alt: Math.round(nu() - t0), vaegtykkelse_px: reg.T, tynd_vaeg_px: reg.Tint, flader: reg.regions.map((r) => ({ id: r.id, bbox: [r.bbox.x0, r.bbox.y0, r.bbox.x1, r.bbox.y1], firkanter: r.rects.length })), aabninger: (reg.openings || []).map((o) => ({ slags: o.kind, x: Math.round(o.x), y: Math.round(o.y), laengde: Math.round(o.len), blad: !!o.leaf })), ai_navne: (lab.rum || []).map((r) => ({ navn: r.navn, x: Math.round(r.x), y: Math.round(r.y), maal: r.maal, m2: r.m2 })), ai_inventar: (lab.inventar || []).length, uden_for_rum: tr.tabt, rum_efter: tr.rum.map((r) => ({ navn: r.navn, gruppe: r.gruppe, x0: Math.round(r.x0), y0: Math.round(r.y0), x1: Math.round(r.x1), y1: Math.round(r.y1) })), resultat: tm ? tm.meta : null, fejl: tm ? (check.ok ? null : check.errors) : "for få navngivne rum – bruger AI-firkanter i stedet" };
      try { localStorage.setItem("jarvis-last-trace", JSON.stringify(lastTrace)); } catch {}
      if (tm && check.ok) return { model: tm, check, summary: traceSummary(tm, tr), ms: Math.round(nu() - t0), skoennet: tm.meta.maalFra === "dørenes bredde" || tm.meta.maalFra === "skøn" };
      // Kunne AI'en ikke læse navnene, tegnes huset alligevel ud fra væggene. Rummene får numre, og målestokken sættes efter dørene.
      if (navngivne < 2 && reg.regions.length >= 4) { const u = udenNavne(tr, reg, px0); if (u) return { ...u, ms: Math.round(nu() - t0) }; }
    }
  } catch (e) { if (e?.code === "stopped") throw e; } }
  // B) Reserve (lys skitse, skråt foto): AI'en tegner firkanter om rummene, og de rettes ind efter væggene
  let tr = parseTrace(await generate([{ role: "system", content: TRACE_PROMPT }, { role: "user", content: [{ type: "text", text: `Aflæs alle rum på denne plantegning. Tæl navnene på tegningen og tag hvert eneste rum med.${hint ? " " + hint : ""}` }, { type: "image_url", image_url: { url } }] }], { temperature: 0, max_tokens: 3500 }));
  const raw1 = tr;
  // Anden gennemgang: mangler der rum? (gang, wc, bryggers og det tredje værelse er dem, der oftest bliver overset)
  if (tr.rum.length >= 2) { try {
    const more = await generate([{ role: "system", content: MISSING_PROMPT }, { role: "user", content: [{ type: "text", text: `Allerede fundet: ${foundList(tr)}. Hvilke rum på tegningen mangler?` }, { type: "image_url", image_url: { url } }] }], { temperature: 0, max_tokens: 1200 });
    tr = mergeTrace(tr, more);
  } catch (e) { if (e?.code === "stopped") throw e; } }
  const px = px0; let aspect = px?.aspect || (await aspectOf(url));
  if (px) { try { const fine = refineTrace(tr, px.gray, px.w, px.h); if (traceToModel(fine, { aspect, furnish: false })) tr = fine; } catch { /* målingen er en forbedring – aflæsningen bruges, som den er */ } }
  const tm = traceToModel(tr, { aspect }), check = tm && validateModel(tm);
  // Gem aflæsningen, så den kan kopieres til fejlsøgning (⋯ → Kopiér aflæsning) – uden selve billedet
  lastTrace = { tid: new Date().toISOString(), billede: px ? `${px.w}×${px.h}` : "ukendt", aspect: Math.round(aspect * 1000) / 1000, ai: raw1.rum, anden_runde: tr.tilfoejet || [], maalt: tr.rettet || 0, rum_efter: tr.rum.map((r) => ({ navn: r.navn, x0: Math.round(r.x0), y0: Math.round(r.y0), x1: Math.round(r.x1), y1: Math.round(r.y1) })), doere: tr.doere?.length || 0, vinduer: tr.vinduer?.length || 0, inventar: tr.inventar?.length || 0, resultat: tm ? tm.meta : null, fejl: tm ? (check.ok ? null : check.errors) : "ingen model" };
  try { localStorage.setItem("jarvis-last-trace", JSON.stringify(lastTrace)); } catch {}
  return tm && check.ok ? { model: tm, check, summary: traceSummary(tm, tr) } : null;
}
export async function readPlan(generate, url, hint = "", opts = {}) {
  try { const out = await traceFromImage(generate, url, hint, opts); if (out) return out; } catch (e) { if (e?.code === "stopped") throw e; }
  // 2) Reserve: AI'en skriver modellen direkte
  const m = parseJSON(await generate([{ role: "system", content: PLAN_PROMPT }, { role: "user", content: [{ type: "text", text: `Aflæs plantegningen.${hint ? " " + hint : ""}` }, { type: "image_url", image_url: { url } }] }], { temperature: 0.1, max_tokens: 3500 }));
  if (!m.walls?.length) throw new Error("Kunne ikke aflæse vægge på tegningen – prøv en tydeligere side");
  m.wallHeight ||= 2600; m.slab ??= true;
  return { model: m, check: validateModel(m) };
}
export async function readSewer(generate, page, m) {
  const ai = parseJSON(await generate([{ role: "system", content: SEWER_PROMPT }, { role: "user", content: [{ type: "text", text: `Billedet er ${page.w}×${page.h} pixels. Aflæs kloakken.` }, { type: "image_url", image_url: { url: page.url } }] }], { temperature: 0.1, max_tokens: 2000 }));
  return alignSewer(ai, m);
}
