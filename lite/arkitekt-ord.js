// Arkitekten forstår ord – dansk og engelsk, uden AI: nyt hus ud fra en beskrivelse, og ændringer på den tegning, der er åben.
// Hver ændring bliver til en handling på modellen. Store ændringer vises med før/efter, før de udføres (se arkitekt-ui.js).
import { bounds, estimate, floorsOf, validateModel } from "./cad.js";
import { levelView } from "./levels.js";
import { applyBuild } from "./cad-build.js";
import { applyOp, namedRooms } from "./cad-ops.js";
import { outerBox } from "./cad-plan.js";
import { applyDesign, COVERS, FACADES, STYLES } from "./design.js";
import { addExtension } from "./ejendom.js";
import { finishOps } from "./finishes.js";
import { bebygget } from "./konstruktion.js";
import { garageLav, garageVaek } from "./etageplan.js";
import { komponer } from "./vinduer.js";
import { foelgHuset, lavUdearealer, yderdoere } from "./udeareal.js";
import { drejHus, iSkabelon, retningAf } from "./drej-hus.js";
import { siteParts, udematAf } from "./site-elements.js";
import { clean, husFromWords, husOps, parseMaal, runHus } from "./maal.js";

const dk = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toLocaleString("da-DK");
// ---------------- Engelsk → dansk (kun byggeord) ----------------
const TAL = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const EN = [
  [/\bsquare[- ]met(?:er|re)s?\b|\bsqm\b|\bsq\.? ?m\b/g, "m2"], [/\bcentimet(?:er|re)s?\b/g, "cm"], [/\bmillimet(?:er|re)s?\b/g, "mm"], [/\bmet(?:er|re)s?\b/g, "meter"], [/\bdegrees?\b/g, "grader"], [/(\d) by (\d)/g, "$1 gange $2"],
  [/\bopen[- ]plan kitchen\b|\bopen kitchen\b|\bkitchen[- ](?:living|dining)(?: room| area)?\b/g, "køkken-alrum"], [/\bkitchen island\b/g, "køkkenø"], [/\bliving[- ]rooms?\b|\blounge\b/g, "stue"], [/\bdining[- ]room\b/g, "spisestue"], [/\bmaster bedroom\b/g, "soveværelse"], [/\bbedrooms?\b/g, "værelser"], [/\bbathrooms?\b/g, "badeværelser"], [/\b(?:guest )?toilets?\b/g, "toilet"], [/\butility[- ]room\b|\blaundry(?: room)?\b/g, "bryggers"], [/\b(?:home )?office\b|\bstudy\b/g, "kontor"], [/\bhall(?:way)?\b|\bentrance\b/g, "entré"], [/\bstor(?:age|eroom)\b/g, "depot"], [/\bkitchen\b/g, "køkken"],
  [/\bflat roof\b/g, "fladt tag"], [/\bhip(?:ped)? roof\b/g, "valmtag"], [/\b(?:gable[d]?|pitched) roof\b/g, "sadeltag"], [/\b(?:shed|mono[- ]?pitch(?:ed)?) roof\b/g, "ensidigt tag"], [/\broof pitch\b|\bpitch of the roof\b/g, "taghældning"], [/\broof\b/g, "tag"], [/\bceiling height\b|\bwall height\b/g, "loftshøjde"],
  [/\bextension\b/g, "tilbygning"], [/\bfacade\b|\bcladding\b/g, "facade"], [/\bbricks?\b/g, "tegl"], [/\b(?:wood(?:en)?|timber)\b/g, "træ"], [/\b(?:render|plaster|stucco)\b/g, "puds"], [/\bslate\b/g, "skifer"], [/\bdark\b/g, "mørk"], [/\bblack\b/g, "sort"], [/\bwhite\b/g, "hvid"], [/\bred\b/g, "rød"], [/\byellow\b/g, "gul"], [/\bgr[ae]y\b/g, "grå"],
  [/\bto the left\b/g, "til venstre"], [/\bto the right\b/g, "til højre"], [/\bnorth\b/g, "nord"], [/\bsouth\b/g, "syd"], [/\beast\b/g, "øst"], [/\bwest\b/g, "vest"], [/\bwider\b/g, "bredere"], [/\bnarrower\b/g, "smallere"], [/\bdeeper\b|\blonger\b/g, "dybere"], [/\bwide\b/g, "bred"], [/\bdeep\b|\blong\b/g, "dyb"],
  [/\b(?:second|upper|upstairs|another|extra|new) (?:floor|storey|story|level)\b/g, "etage ovenpå"], [/\bone floor\b|\ba single floor\b/g, "1 plan"],
  [/\bwindows?\b/g, "vindue"], [/\bdoors?\b/g, "dør"], [/\bwalls?\b/g, "væg"], [/\bstor(?:e?ys?|ies)\b|\bfloors\b/g, "etager"], [/\bbetween\b/g, "mellem"], [/\bfloor plan\b/g, "plantegning"], [/\bsummer ?house\b/g, "sommerhus"], [/\bhouse\b|\bhome\b/g, "hus"], [/\bliving space\b|\bliving area\b/g, ""],
  [/^(?:please )?(?:design|draw|create|build|make)(?: me)? an? /g, "tegn et "], [/^(?:please )?(?:make|set)\b/g, "gør"], [/\b(?:replace|change)\b/g, "ændr"], [/\bmove\b/g, "flyt"], [/\b(?:add|insert|put)\b/g, "tilføj"], [/\b(?:remove|delete)\b/g, "fjern"], [/\bwith\b/g, "med"], [/\band\b/g, "og"], [/\bto\b/g, "til"], [/\bthe\b/g, ""], [/\bof\b/g, "på"], [/\bin\b/g, "i"], [/\bintegrated\b/g, "integreret"],
];
// "to" er også et dansk tal ("to bade i to plan"), så det tæller kun, når sætningen ikke er dansk
export const erEngelsk = (t) => (String(t).toLowerCase().replace(/[æøå]|(?<!\p{L})(?:og|med|på|et|en|hus|huset|tegn)(?!\p{L})/u.test(String(t).toLowerCase()) ? /\bto\b/g : /$^/g, " ").match(/\b(?:the|make|move|change|add|replace|design|with|house|room|wall|roof|please|kitchen|bedrooms?|draw|remove|build|between|extension|square|wider|bricks?|flat|storeys?|garage by|wooden|window|to)\b/g) || []).length >= 2;
/** Byggesætninger på engelsk → dansk. Dansk tekst kommer uændret tilbage. */
export function tilDansk(text) {
  let t = String(text || ""); if (!erEngelsk(t)) return t; t = t.toLowerCase().replace(/[“”"!?]/g, " ").replace(/\.(?=\s|$)/g, " ").replace(new RegExp(`\\b(${Object.keys(TAL).join("|")})\\b`, "g"), (w) => TAL[w]);
  for (const [re, da] of EN) t = t.replace(re, da); return t.replace(/\s+/g, " ").replace(/ ,/g, ",").trim();
}

// ---------------- Nye handlinger ----------------
/** Fjern en garage, Jarvis har bygget på huset (væggene er mærket gar). Den fælles væg bliver ydervæg igen med sine vinduer. */
export const removeGarage = (m) => iSkabelon(m, (x) => ({ m: fjernGarage(x) })).m;
function fjernGarage(m) {
  const F = m.walls.find((w) => w.gar === "faelles"); if (!F) return null; const O = m.walls.find((w) => w.gar === "rest"), y0 = Math.min(F.y1, F.y2), top = O ? Math.max(O.y1, O.y2) : Math.max(F.y1, F.y2), orig = F.orig, ok = orig && Math.abs(orig.x1 - F.x1) < 5 && Math.abs(Math.min(orig.y1, orig.y2) - y0) < 5 && Math.abs(Math.max(orig.y1, orig.y2) - top) < 5;
  const w = ok ? { ...orig, thickness: m.walls.find((q) => q.type !== "int").thickness } : { x1: F.x1, y1: y0, x2: F.x1, y2: top, type: "ext", thickness: m.walls.find((q) => q.type !== "int").thickness, openings: (O?.openings || []).map((o) => ({ ...o, pos: o.pos + (Math.min(O.y1, O.y2) - y0) })) };
  const i = m.walls.indexOf(F); return garageVaek(m, { ...m, walls: m.walls.flatMap((q, k) => (k === i ? [w] : q.gar ? [] : [q])), labels: (m.labels || []).filter((l) => l.text !== "Garage") });
}
const lod = (w) => Math.abs(w.x1 - w.x2) < 5;
/** Garage bygget sammen med huset: fælles væg med dør, egen port, samme tag. side: "E" eller "W". */
export const addGarage = (m, valg) => iSkabelon(m, (x, vend) => nyGarage(x, valg?.side ? { ...valg, side: vend(valg.side) } : valg));
function nyGarage(m, valg) { const g = garageNy(m, valg); return { ...g, m: garageLav(m, g.m) }; }
function garageNy(m, { bredde = 4000, dybde = 0, side = "" } = {}) {   // udvendige mål
  if (namedRooms(m).some((r) => /garage/i.test(r.navn))) throw new Error("Huset har allerede en garage – sig hvor stor den skal være.");
  const ext = m.walls.filter((w) => w.type !== "int"), b = bounds({ walls: ext }), t = ext[0]?.thickness || 398, y0 = b.minY, frit = !dybde, B = Math.max(2600, Math.min(12000, bredde)), DY = Math.max(4500, Math.min(14000, dybde || 6500)); bredde = B - t / 2; dybde = DY - t;
  for (const s of side ? [side] : ["E", "W"]) {
    const x = s === "E" ? b.maxX : b.minX, ud = s === "E" ? 1 : -1, iv = m.walls.findIndex((w) => w.type !== "int" && lod(w) && Math.abs(w.x1 - x) < 5 && Math.min(w.y1, w.y2) < y0 + 5); if (iv < 0) continue;
    const w = m.walls[iv], top = Math.max(w.y1, w.y2), D = Math.abs(top - y0 - dybde) < (frit ? 600 : 60) ? top - y0 : dybde, y1 = y0 + D, X = x + ud * bredde, mk = (x1, yy1, x2, yy2, openings = []) => ({ x1, y1: yy1, x2, y2: yy2, thickness: t, type: "ext", gar: "ny", openings }), op = w.y2 > w.y1, pos = (y) => (op ? y - w.y1 : w.y1 - y);
    const faelles = Math.min(top, y1), F = { x1: x, y1: y0, x2: x, y2: faelles, thickness: t, type: "int", openings: [], gar: "faelles", orig: { ...w } }, ny = [F];
    // dør til huset, hvor den ikke rammer en skillevæg
    const kryds = m.walls.filter((q) => q.type === "int" && !lod(q) && [q.x1, q.x2].some((v) => Math.abs(v - x) < t)).map((q) => q.y1), plads = [...namedRooms(m)].filter((r) => Math.abs((s === "E" ? r.bbox.x1 : r.bbox.x0) - x) < 600).sort((p, q) => (/bryggers|gang|entr/i.test(q.navn) ? 1 : 0) - (/bryggers|gang|entr/i.test(p.navn) ? 1 : 0));
    for (const r of plads) { const c = (r.bbox.y0 + r.bbox.y1) / 2; if (c > y0 + 800 && c < faelles - 800 && kryds.every((k) => Math.abs(k - c) > 560)) { F.openings.push({ pos: Math.round(c - y0), width: 900, height: 2100, sill: 0, type: "door" }); break; } }
    if (top - faelles > 50) ny.push({ ...w, gar: "rest", x1: x, y1: faelles, x2: x, y2: top, openings: (w.openings || []).map((o) => ({ ...o, y: op ? w.y1 + o.pos : w.y1 - o.pos })).filter((o) => o.y - o.width / 2 > faelles + 200).map(({ y, ...o }) => ({ ...o, pos: Math.round(y - faelles) })) });
    void pos; const tabt = (w.openings || []).length - (ny[1]?.openings.length || 0);
    ny.push(mk(x, y0, X, y0, [{ pos: Math.round(bredde / 2), width: Math.min(bredde > 5600 ? 5000 : 2500, bredde - 900), height: 2125, sill: 0, type: "door", style: "garage" }]), mk(X, y0, X, y1), mk(X, y1, x, y1)); if (y1 > top + 50) ny.push(mk(x, y1, x, top));
    const n = { ...m, walls: [...m.walls.slice(0, iv), ...ny, ...m.walls.slice(iv + 1)], labels: [...(m.labels || []), { x: (x + X) / 2, y: (y0 + y1) / 2, text: "Garage" }] }; delete n.program; delete n.plan; delete n.rooms;
    if (validateModel(n).errors.length) continue; return { m: n, tekst: `Garage på ${dk(B / 1000)} × ${dk((D + t) / 1000)} m bygget sammen med huset mod ${s === "E" ? "øst" : "vest"}.${tabt ? ` ${tabt} vindue(r) i den fælles væg er fjernet.` : ""}` };
  }
  throw new Error("Der er ikke en lige ydervæg i gavlen, som garagen kan bygges på.");
}
const FAC = [[/(?:mørk|sort|antracit)\p{L}*[ -]*(?:tegl|mursten)/u, "tegl_sort"], [/gul\p{L}*[ -]*(?:tegl|mursten)/u, "tegl_gul"], [/hvid\p{L}*[ -]*(?:tegl|mursten)/u, "tegl_blod"], [/(?:rød\p{L}*[ -]*)?(?:tegl|mursten)/u, "tegl_roed"], [/grå\p{L}*[ -]*puds/u, "puds_graa"], [/puds|pudset/, "puds_hvid"], [/vandskur|kalket/, "vandskuret"], [/(?:sort|mørk)\p{L}*[ -]*træ/u, "trae_sort"], [/brændt/, "trae_brændt"], [/grå\p{L}*[ -]*træ|vandret/u, "trae_vandret"], [/træ|lærk/, "trae_natur"], [/fibercement|plader/, "fibercement"], [/zink/, "zink"], [/corten/, "cortenstaal"], [/skifer/, "skifer"]];
const STIL = [[/skandinav|scandinav|nordisk|nordic/i, "nordisk"], [/minimal|funkis/i, "funkis"], [/klassisk|classic|traditional danish|traditionel|murermester/i, "murermester"], [/farmhouse|landhus|landlig/i, "land"], [/moderne|modern|contemporary/i, "moderne"], [/sommerhus|summer ?house/i, "sommerhus"]];
const stilNoegle = (k) => Object.keys(STYLES).find((s) => s.startsWith(k.slice(0, 5)) || STYLES[s].navn?.toLowerCase().includes(k)) || null;

/** Sætning → handlinger, eller null når reglerne ikke forstår den (så prøver AI'en). */
export function forstaa(text, m) {
  const da = tilDansk(text), t = clean(da), x = parseMaal(da, { hus: true });
  const side = { nord: "N", syd: "S", øst: "E", vest: "W" }[/(?<!\p{L})(nord|syd|øst|vest)/u.exec(t)?.[1]] || "", bygger = /(?<!\p{L})(?:tilføj|byg|lav|sæt|læg|opfør|ny|en|et)(?!\p{L})/u.test(t);
  if (/tilbygning|bygge? (?:til|ud)|udvid huset/.test(t) && !/fjern|slet/.test(t)) { const m2 = x.m2 || (x.list.length ? 0 : 20), B = x.list[0] || x.w || 0, D = x.list[1] || x.d || 0; return [{ op: "tilbyg", side: side || "S", bredde: B, dybde: D, m2 }]; }
  if (/garage|carport/.test(t) && !/fjern|slet|vis/.test(t)) { const har = namedRooms(m).find((r) => /garage|carport/i.test(r.navn)), [a, b] = x.list.length ? x.list : [x.w || 0, x.d || 0]; if (har && (a || b)) return [{ op: "stoerrelse", rum: har.navn, ...(a ? { bredde: a - 0 } : {}), ...(b ? { dybde: b } : {}), udvendig: true }]; if (!har && bygger) return [{ op: "garage", side: /[EW]/.test(side) ? side : "", ...(a ? { bredde: a } : {}), ...(b ? { dybde: b } : {}) }]; }
  if (/køkkenø/.test(t) && /flyt|ryk|skub/.test(t)) { const mm = x.one || x.w || x.d || 500, r = /venstre/.test(t) ? "vest" : /højre/.test(t) ? "øst" : /(?:^| )(?:op|bagud)(?: |$)/.test(t) ? "nord" : /(?:^| )(?:ned|frem)(?: |$)/.test(t) ? "syd" : { N: "nord", S: "syd", E: "øst", W: "vest" }[side]; const it = (m.items || []).find((q) => q.type === "koekkenoe"), rum = it && namedRooms(m).find((q) => it.x >= q.bbox.x0 && it.x <= q.bbox.x1 && it.y >= q.bbox.y0 && it.y <= q.bbox.y1); return [{ op: "flyt_moebel", rum: rum?.navn || "", type: "koekkenoe", retning: r || "", mm, mangler: !it }]; }
  // Udearealer: hele haven, eller materialet på det, der ligger der
  { const hvad = /indkørs(?:el|l)/.test(t) ? "indkoersel" : /terrasse/.test(t) ? "terrasse" : /(?<!\p{L})(?:have)?sti(?:en)?(?!\p{L})/u.test(t) ? "sti" : null, mat = hvad && udematAf(t.replace(/indkørs\p{L}*|terrasse\p{L}*/gu, "")), findes = hvad && siteParts(m).some((e) => e.type === hvad);
    if (/udeareal|omgivelser|haveplan|(?:tegn|lav|anlæg|indret) (?:hele )?(?:en )?haven?(?!\p{L})/u.test(t)) return [{ op: /fjern|slet/.test(t) ? "fjern_udearealer" : "udearealer" }];
    if (mat && findes && !x.list.length && !/fjern|slet|flyt/.test(t)) return [{ op: "udemateriale", hvad, materiale: mat }];
    if (mat && !findes && hvad !== "sti" && !/fjern|slet|flyt/.test(t)) return [{ op: hvad, materiale: mat, ...(side ? { side: { N: "nord", S: "syd", E: "øst", W: "vest" }[side] } : {}), ...(x.list.length >= 2 ? { bredde: x.list[0], dybde: x.list[1] } : {}) }]; }
  if ((/(?:facade|vinduer|hus)/.test(t) && /arkitekt|flottere|pænere|smukkere|harmoni|på linje|komponer/.test(t)) || /(?:større|flere) (?:glaspartier|glas)|mere (?:dagslys|glas)/.test(t)) return [{ op: "facade_arkitekt" }];
  if (/facade|ydervæg|(?:udskift|erstat|ændr)/.test(t) && !/vindue|dør|tag|gulv/.test(t)) { const til = /(?: til | med | i )(?!.*(?: til | med ))(.+)$/.exec(t)?.[1] || t, h = FAC.find(([re]) => re.test(til)); if (h) return [{ op: "facade", facade: h[1] }]; }
  if (/tag(?:et|dækning)?(?!\p{L})/u.test(t) && /tegltag|teglsten|skifer|tagpap|ståltag|stål|zink|sedum|grønt tag|strå/.test(t)) { const K = Object.keys(COVERS), k = K.find((q) => (/skifer/.test(t) && /skifer/i.test(q)) || (/tagpap/.test(t) && /tagpap/i.test(q)) || (/stål|zink/.test(t) && /staal|zink/i.test(q)) || (/sedum|grønt/.test(t) && /sedum|groen/i.test(q)) || (/strå/.test(t) && /straa/i.test(q)) || (/tegl/.test(t) && /tegl/i.test(q))); if (k) return [{ op: "tagdaekning", cover: k }]; }
  return husOps(da, m) || (finishOps(da, m).length ? finishOps(da, m) : null);
}

/** Udfør handlinger. → { m, gjort, fejl, changed }. Alt, der ikke er nævnt, bliver stående. */
export function udfoer(m, ops) {
  const foer = m;
  const gjort = [], fejl = [];
  for (const op of ops || []) try {
    let r;
    if (op.op === "tilbyg") { let w = op.bredde, d = op.dybde; if (!w || !d) { const A = (op.m2 || 20) * 1e6, s = Math.sqrt(A * 1.25); w = w || Math.round(s / 100) * 100; d = d || Math.round(A / w / 100) * 100; } const e = addExtension(m, { side: op.side || "S", width: w, depth: d }); r = { m: e.model, tekst: `Tilbygning på ${dk(e.model.annex.width / 1000)} × ${dk(e.model.annex.depth / 1000)} m (${dk((e.model.annex.width * e.model.annex.depth) / 1e6)} m²) mod ${{ S: "syd", N: "nord", E: "øst", W: "vest" }[op.side || "S"]}. ${e.notes.join(" ")}`.trim() }; }
    else if (op.op === "nyt_rum") { const q = runHus(m, [op]); if (q.fejl.length) throw new Error(q.fejl[0]); r = { m: { ...m, ...q.m }, tekst: q.gjort[0] }; }
    else if (op.op === "garage") r = addGarage(m, op);
    else if (op.op === "stoerrelse" && op.udvendig && m.walls.some((w) => w.gar === "faelles")) r = iSkabelon(m, (m) => { const g = m.walls.filter((w) => w.gar === "ny"), xs = g.flatMap((w) => [w.x1, w.x2]), ys = g.flatMap((w) => [w.y1, w.y2]), F = m.walls.find((w) => w.gar === "faelles"); return nyGarage(fjernGarage(m), { bredde: op.bredde || Math.max(...xs) - Math.min(...xs) + F.thickness / 2, dybde: op.dybde || Math.max(...ys) - Math.min(...ys) + F.thickness, side: Math.max(...xs) > F.x1 + 50 ? "E" : "W" }); });
    else if (op.op === "facade") { const f = FACADES[op.facade]; if (!f) throw new Error("Den facade kender jeg ikke."); const vil = f.group === "Tegl" ? "hulmur" : f.group === "Træ" ? "traeskelet" : null, nu = m.build?.ext || "hulmur", skift = vil && ((vil === "hulmur" && /traeskelet|clt/.test(nu)) || (vil === "traeskelet" && nu === "hulmur")); let n = applyDesign(m, { facade: op.facade }); if (skift) n = applyBuild(n, { ext: vil }); r = { m: n, tekst: `Facaden er nu ${f.navn.toLowerCase()}.${skift ? ` Ydervæggen er skiftet til ${vil === "hulmur" ? "hulmur" : "træskelet"} (${n.walls.find((w) => w.type !== "int").thickness} mm), så opbygningen passer.` : ""}` }; }
    else if (op.op === "tagdaekning") r = { m: applyDesign(m, { cover: op.cover }), tekst: `Taget har fået ${COVERS[op.cover].navn.toLowerCase()}.` };
    else if (op.op === "flyt_moebel" && op.mangler) throw new Error("Der står ingen køkkenø på tegningen. Sig “sæt en køkkenø i køkkenet” først.");
    else { // indvendige mål for rum; en garage nævnes med ydre mål
      let o = op; if (op.udvendig) { const T = m.walls.find((w) => w.type !== "int")?.thickness || 300; o = { ...op, ...(op.bredde ? { bredde: op.bredde - (namedRooms(m).length > 1 ? 1.5 : 2) * T } : {}), ...(op.dybde ? { dybde: op.dybde - 2 * T } : {}) }; delete o.udvendig; } r = applyOp(m, o); }
    if (r.fejl) throw new Error(r.fejl); const v = validateModel(r.m); if (v.errors.length) throw new Error(`Det giver en ugyldig tegning: ${v.errors[0]}`);
    m = r.m; gjort.push(r.tekst);
  } catch (e) { fejl.push(e.message); }
  if (gjort.length) m = foelgHuset(foer, m);
  return { m, gjort, fejl, changed: gjort.length > 0 };
}

/** Hvad ændrede sig? Bruges i forhåndsvisningen. stor = spørg, før det udføres. */
export function forskel(a, b) {
  const f = (m) => { const o = outerBox(m), q = estimate(m), r = Array.from({ length: m.levels ? floorsOf(m) : 1 }, (_, k) => namedRooms(levelView(m, k))).flat(); return { "Bebygget areal": `${dk(bebygget(m))} m²`, Ydermål: `${dk(o.w / 1000, 2)} × ${dk(o.d / 1000, 2)} m`, Rum: String(r.length), "Vinduer og døre": `${q.windows} / ${q.doors}`, Vinduesareal: `${dk(q.windowArea || 0)} m²`, Etager: String(floorsOf(m)), Tag: `${{ gable: "Sadeltag", hip: "Valmtag", mono: "Ensidigt", flat: "Fladt" }[m.roof?.type] || "–"}${m.roof?.type === "flat" ? "" : ` ${m.roof?.pitch ?? 30}°`}` }; };
  const A = f(a), B = f(b), linjer = Object.keys(A).filter((k) => A[k] !== B[k]).map((k) => ({ navn: k, foer: A[k], efter: B[k] })), r0 = +A.Rum, r1 = +B.Rum, da = Math.abs(bebygget(b) - bebygget(a)) / Math.max(1, bebygget(a)), tabt = estimate(b).windows + estimate(b).doors < estimate(a).windows + estimate(a).doors;
  return { linjer, stor: da > 0.08 || Math.abs(estimate(b).windowArea - estimate(a).windowArea) > 3 || r1 < r0 || floorsOf(a) !== floorsOf(b) || (tabt && a.walls.length !== b.walls.length) };
}
export { bebygget };

/** Et nyt hus ud fra en beskrivelse på dansk eller engelsk – uden AI. → { m, tekst, antagelser } eller null. */
export function husFraTekst(text) {
  let da = tilDansk(text); if (!/^(?:tegn|lav|design|byg|konstru|opret|skits|vis)/i.test(da.trim())) da = `Tegn ${da.trim()}`; const gar = /garage/i.test(da), uden = da.replace(/,?\s*(?:og\s+|med\s+)?(?:en\s+)?(?:integreret\s+)?(?:garage|carport)\p{L}*(?:\s+på\s+[\d.,]+\s*(?:m2|m²|kvm))?/giu, "").replace(/\b(?:moderne|modern|skandinavisk|scandinavian|nordisk|klassisk|minimalistisk|minimalist|contemporary)\w*\s*/gi, "");
  const h = husFromWords(uden); if (!h) return null; let m = h.m; const x = parseMaal(uden, { hus: true }), antagelser = [], tekst = [h.tekst]; if (!x.m2 && !x.list.length) antagelser.push("Størrelsen er ikke nævnt – areal er valgt ud fra antal værelser"); if (!/etage|plan/.test(da)) antagelser.push("Ét plan"); antagelser.push(...(h.note || [])); antagelser.push("Rumhøjde 2,60 m og standardopbygning – ret dem under Design");
  const s = STIL.find(([re]) => re.test(text)), k = s && stilNoegle(s[1]); if (k) { m = applyDesign(m, { style: k }, { buildFn: applyBuild }); tekst.push(`Stil: ${STYLES[k].navn}`); }
  if (!/tag/i.test(uden)) antagelser.push(m.roof.type === "flat" ? "Fladt tag" : `${{ gable: "Sadeltag", hip: "Valmtag", mono: "Ensidigt tag" }[m.roof.type]} på ${m.roof.pitch}°`);
  try { const f = komponer(m); if (f.antal && !validateModel(f.m).errors.length) m = f.m; } catch {}   // vinduerne som en arkitekt ville sætte dem
  if (gar) try { const g = addGarage(m); m = g.m; tekst.push(g.tekst); antagelser.push("Garagen er lagt oven i boligarealet"); } catch (e) { antagelser.push(`Garage: ${e.message}`); }
  // Stue og have skal ligge mod syd, så terrassen får sol. Uden adresse er nord opad på tegningen
  try { const S = yderdoere(m).filter((d) => d.slags === "have").sort((a, b) => b.bredde - a.bredde)[0]?.side, y = (re) => m.labels?.find((l) => re.test(l.text || ""))?.y; if (!retningAf(m).s && (S === "n" || (m.floors > 1 && y(/stue/i) > y(/entré/i)))) { const r = drejHus(m, 0, { spejl: true }); if (r.m && !validateModel(r.m).errors.length) { m = r.m; antagelser.push("Stue og have vender mod syd"); } } } catch { /* huset bliver, som det er */ }
  { const u = lavUdearealer(m); if (u.m) { m = u.m; antagelser.push("Haven er et forslag: terrasse, indkørsel, sti, bede og træer. Skellet kendes ikke, før adressen er sat på"); } }
  return { m, tekst: tekst.join(". "), antagelser };
}
