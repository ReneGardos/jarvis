// Jarvis-chatten i Tegning – logikken: del en besked op i ændringer, forstå "den her væg" ud fra det valgte, skeln mellem ordre og spørgsmål, og gem samtalen.
// Rene funktioner (ingen DOM). Selve panelet ligger i tegning-chat-ui.js.
import { roomAt, wallRooms } from "./holo-info.js";
import { namedRooms } from "./cad-ops.js";
import { CATALOG } from "./cad-items.js";
import * as D from "./cad-drop.js";
import { drej90, kopier } from "./cad-dyn.js";
import { addOpening } from "./cad-edit.js";

const klon = (m) => JSON.parse(JSON.stringify(m));
const cm = (mm) => (mm >= 1000 ? `${(mm / 1000).toFixed(2).replace(".", ",").replace(/,?0+$/, "")} m` : `${Math.round(mm / 10)} cm`);
const B = "(?<![\\p{L}\\d])", E = "(?![\\p{L}\\d])";   // ordgrænser, der også kan æ, ø og å
const ord = (re) => new RegExp(B + "(?:" + re + ")" + E, "iu");

// ---------------- Beskeden ----------------
const NAVNEMAADE = { flytte: "flyt", rykke: "ryk", sætte: "sæt", indsætte: "indsæt", fjerne: "fjern", slette: "slet", gøre: "gør", lave: "lav", tilføje: "tilføj", ændre: "ændr", skifte: "skift", dreje: "drej", vende: "vend", male: "mal", lægge: "læg", indrette: "indret", møblere: "møblér", udvide: "udvid", dele: "del", rydde: "ryd", bygge: "byg", åbne: "åbn", lukke: "luk", spejlvende: "spejlvend", tegne: "tegn", vælge: "vælg", omdøbe: "omdøb" };
/** "Kan du ikke lige flytte væggen, tak?" → "flyt væggen" */
export function ordre(text) {
  let t = String(text || "").trim().replace(/^(?:hej|okay|ok|jarvis|hey)[\s,!.]+/i, "").replace(/^jarvis[\s,!.]+/i, "");
  const m = /^(?:kan|vil|kunne|ville|må) (?:du|jeg|vi)(?: bede dig om at| få dig til at| godt| gerne| ikke| lige| venligst)*\s+(\p{L}+)(.*)$/isu.exec(t) || /^(?:jeg|vi) (?:vil|ville|kunne)(?: gerne| godt)* (?:have (?:dig til at |at du )?)(\p{L}+)(.*)$/isu.exec(t);
  const v = m && (NAVNEMAADE[m[1].toLowerCase()] || (Object.values(NAVNEMAADE).includes(m[1].toLowerCase()) ? m[1].toLowerCase() : /^(?:gør|sæt|flyt)ter?$/i.test(m[1]) ? m[1].replace(/(?:t)?er$/i, "") : null));
  if (v) t = v + m[2];
  return t.replace(/[\s,]*(?:tak|please)?[\s.?!]*$/i, "").trim();
}
const VERBUM = "flyt|ryk|sæt|indsæt|fjern|slet|gør|lav|tilføj|ændr|skift|drej|vend|mal|læg|indret|møblér|udvid|forstør|formindsk|del|ryd|byg|åbn|luk|spejlvend|vælg|omdøb|kald|tegn|vis|skær";
/** Flere ændringer i samme besked: "Flyt væggen 50 cm og sæt et vindue i stuen. Mal badet hvidt" → tre ordrer. Tvivl = ét stykke. */
export function delOp(text) {
  const linjer = String(text || "").split(/\n+|;\s*|(?<=\p{L}{2,}|\d(?:\s?(?:cm|mm|m))?)[.!]\s+(?=\p{Lu})/u).map((s) => s.replace(/^\s*(?:[-–•*]|\d+[.)])\s+/, "").trim()).filter(Boolean), ud = [];
  const re = new RegExp(`(?:\\s*,\\s*(?:og\\s+)?|\\s+og\\s+)(?:så\\s+|derefter\\s+|også\\s+)*(?=(?:${VERBUM})${E})`, "iu"), start = new RegExp(`^(?:${VERBUM})${E}`, "iu");
  for (const l of linjer) { const o = ordre(l), dele = o.split(re).map((s) => s.trim()).filter(Boolean); if (dele.length > 1 && start.test(dele[0])) ud.push(...dele); else ud.push(o); }
  return ud.slice(0, 12);
}
/** Et spørgsmål, der skal svares på – ikke en ændring. */
export function erSpoergsmaal(text) {
  const raa = String(text || "").trim(), t = ordre(raa);
  if (new RegExp(`^(?:${VERBUM})${E}`, "iu").test(t)) return false;
  return /^(?:hvad|hvor|hvorfor|hvordan|hvem|hvilke[nt]?|hvornår|er|har|kan|må|skal|bør|burde|synes|mener|fortæl|forklar|giv mig (?:råd|ideer|idéer)|har du)(?!\p{L})/iu.test(t) || /\?\s*$/.test(raa);
}

// ---------------- Det valgte ----------------
const SIDE = (w) => { const lod = Math.abs(w.x1 - w.x2) <= Math.abs(w.y1 - w.y2); return lod ? ["øst", "vest"] : ["nord", "syd"]; };
/** Hvilken side af rummet ligger væggen på? */
const sideAf = (w, r) => { const lod = Math.abs(w.x1 - w.x2) <= Math.abs(w.y1 - w.y2), c = [(r.bbox.x0 + r.bbox.x1) / 2, (r.bbox.y0 + r.bbox.y1) / 2], [p, n] = SIDE(w); return (lod ? (w.x1 + w.x2) / 2 > c[0] : (w.y1 + w.y2) / 2 > c[1]) ? p : n; };
const rumVedVaeg = (m, i, pos = null) => { const w = m.walls[i], L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); for (const p of pos != null ? [pos] : [L / 2, L / 4, (3 * L) / 4]) { try { const R = (wallRooms(m, i, p) || []).filter((r) => r?.navn && r.bbox); if (R.length) return R; } catch {} } return []; };
/** Det valgte i almindelige ord. valg: { vaeg: i } | { aabning: [i, j] } | { moebel: id } | { rum: navn } | { tag: true } → { navn, kort, sted } eller null, hvis det ikke findes mere. */
export function beskrivValg(m, valg) {
  if (!m || !valg) return null;
  if (valg.tag) { const T = { gable: "saddeltag", hip: "valmtag", flat: "fladt tag", mono: "ensidigt tag" }, r = m.roof || {}; return { navn: "Taget", sted: `taget (${T[r.type] || "saddeltag"}${r.type === "flat" ? "" : `, ${Math.round(r.pitch ?? 25)}°`})` }; }
  if (valg.rum) return { navn: valg.rum, sted: `rummet ${valg.rum}` };
  if (valg.moebel) { const t = (m.items || []).find((x) => x.id === valg.moebel); if (!t) return null; const r = roomAt(m, t.x, t.y), n = t.navn || CATALOG[t.type]?.navn || t.type; return { navn: n, sted: `${n.toLowerCase()}${r?.navn ? ` i ${r.navn}` : ""}` }; }
  const i = valg.aabning ? valg.aabning[0] : valg.vaeg, w = m.walls?.[i]; if (!w) return null;
  const o = valg.aabning ? w.openings?.[valg.aabning[1]] : null; if (valg.aabning && !o) return null;
  const R = rumVedVaeg(m, i, o ? o.pos : null), L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
  const hvor = w.type === "int" ? (R.length > 1 ? `mellem ${R[0].navn} og ${R[1].navn}` : R[0] ? `i ${R[0].navn}` : "") : R[0] ? `i ${R[0].navn} mod ${sideAf(w, R[0])}` : "";
  const n = o ? (o.type === "door" ? "Dør" : "Vindue") : w.type === "int" ? "Væg" : "Ydervæg", b = o ? "" : ` ${cm(L)}`;
  return { navn: n + (o ? ` ${Math.round(o.width / 10)} cm` : b), sted: `${o ? (o.type === "door" ? "døren" : "vinduet") : w.type === "int" ? "væggen" : "ydervæggen"} ${hvor}`.trim(), hvor };
}

const TAL = { en: 1, et: 1, én: 1, ét: 1, halv: 0.5, halvanden: 1.5, to: 2, tre: 3 };
/** "50 cm", "en halv meter", "1,2 m", "300 mm" → mm, eller null. */
export function maalI(t) {
  const s = String(t).toLowerCase(), a = /(\d+(?:[.,]\d+)?)\s*(mm|millimeter|cm|centimeter|m|meter)(?!\p{L})/u.exec(s); if (a) return Math.round(+a[1].replace(",", ".") * (/^mm|^mil/.test(a[2]) ? 1 : /^c/.test(a[2]) ? 10 : 1000));
  if (/en halv meter/.test(s)) return 500; const b = /(?<!\p{L})(en|et|én|halvanden|to|tre) meter/u.exec(s); return b ? TAL[b[1]] * 1000 : null;
}
const RET = { nord: [0, 1], syd: [0, -1], øst: [1, 0], vest: [-1, 0] };
const PEGER = ord("den|det|denne|dette|her|valgte|markerede"), KORT = /^(?:slet|fjern|drej|kopi[ée]r|\d)/iu;
const NAVNEORD = { vaeg: ord("væg|væggen"), aabning: ord("dør|døren|vindue|vinduet|åbning|åbningen"), moebel: null, rum: ord("rum|rummet|værelset"), tag: ord("tag|taget") };
/** Handler sætningen om det valgte? Nævnes et andet rum, eller en anden slags ting, gør den ikke. */
export function gaelderValget(text, m, valg) {
  const t = String(text || "").toLowerCase(); if (!valg || !beskrivValg(m, valg)) return false;
  const slags = valg.tag ? "tag" : valg.rum ? "rum" : valg.moebel ? "moebel" : valg.aabning ? "aabning" : "vaeg";
  if (slags !== "rum" && namedRooms(m).some((r) => r.navn.length > 2 && ord(r.navn.toLowerCase().replace(/[.*+?^${}()|[\]\\/]/g, "\\$&") + "(?:en|et|n|t|ts|ns|ens|ets)?").test(t))) return false;
  if (!PEGER.test(t) && !KORT.test(t) && !/bredere|smallere|højere|lavere|større|mindre|længere/.test(t)) return false;
  // "sæt et vindue i den her væg": det, der peges på, står efter "den/denne/her"
  const pegetPaa = /(?:den|denne|det|dette)(?: her| der| valgte| markerede)?\s+(\p{L}+)/u.exec(t)?.[1];
  for (const [k, re] of Object.entries(NAVNEORD)) if (re && k !== slags && pegetPaa && re.test(pegetPaa)) return false;
  if (slags === "moebel") { const alle = Object.values(CATALOG).map((c) => c.navn?.toLowerCase()).filter((n) => n && n.length > 3), mit = beskrivValg(m, valg).navn.toLowerCase(); if (alle.some((n) => ord(n + "(?:en|et|n|t)?").test(t) && !mit.includes(n)) ) return false; }
  return true;
}
/**
 * Udfør en ændring direkte på det valgte. → { m, tekst, valg } | { fejl } | null (så er det en almindelig sætning).
 * Store og små ord er ligegyldige; mål må stå i mm, cm eller m.
 */
export function retValgt(text, m, valg) {
  const t = ordre(text).toLowerCase(); if (!gaelderValget(t, m, valg)) return null;
  if (/(?<!\p{L})(?:fra (?!nord|syd|øst|vest)\p{L}+|afstand\p{L}*|mellem|midt|hold|lås\p{L}*|centr\p{L}*)/u.test(t)) return null;   // afstande og låse har deres egne ord (afstand-ord.js)
  const mm = maalI(t), slet = /^(?:slet|fjern|tag .* væk|væk med)/.test(t), retning = Object.keys(RET).find((k) => new RegExp(`(?:mod |til |mod det )?${k}(?!\\p{L})`, "u").test(t)), min = /smallere|mindre|lavere|kortere/.test(t), mer = /bredere|større|højere|længere/.test(t), til = /(?<!\p{L})(?:til|på|skal være|gør .* \d)/u.test(t) && !min && !mer;
  if (valg.moebel) {
    const id = valg.moebel, it = m.items.find((x) => x.id === id), navn = beskrivValg(m, valg).navn;
    if (slet) return { ...D.slet(m, id), tekst: `${navn} er fjernet.`, valg: null };
    if (/^(?:drej|vend|roter)/.test(t)) { const r = drej90(m, id); return r.m ? { ...r, tekst: `${navn} er drejet.`, valg } : r; }
    if (/kopi/.test(t)) { const r = kopier(m, id); return r.fejl ? r : { ...r, valg: { moebel: r.id } }; }
    if (retning && /flyt|ryk|skub/.test(t)) { const d = mm ?? 500, r = D.flyt(m, id, [it.x + RET[retning][0] * d, it.y + RET[retning][1] * d], { snap: false }); return r.fejl ? r : { m: r.m, tekst: `${navn} er flyttet ${cm(d)} mod ${retning}.`, valg }; }
    return null;
  }
  if (valg.aabning) {
    const [i, j] = valg.aabning, w = m.walls[i], o = w.openings[j], navn = o.type === "door" ? "Døren" : "Vinduet", L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    if (slet) { const r = D.sletAabning(m, i, j); return r.fejl ? r : { m: r.m, tekst: `${navn} er fjernet.`, valg: { vaeg: i } }; }
    if (retning && /flyt|ryk|skub/.test(t)) { const d = mm ?? 500, u = [(w.x2 - w.x1) / L, (w.y2 - w.y1) / L], langs = u[0] * RET[retning][0] + u[1] * RET[retning][1]; if (Math.abs(langs) < 0.5) return { fejl: `${navn} kan kun flyttes langs væggen (mod ${SIDE({ ...w, x1: w.y1, x2: w.y2, y1: w.x1, y2: w.x2 }).join(" eller ")}).` }; const p = o.pos + Math.sign(langs) * d; return saet(m, valg, { pos: p }, `${navn} er flyttet ${cm(d)} mod ${retning}.`); }
    const hoej = /høj|lavere/.test(t), K = hoej ? "height" : "width"; if (mm != null || min || mer) { const v = min || mer ? o[K] + (min ? -1 : 1) * (mm ?? 200) : mm; return saet(m, valg, { [K]: v }, `${navn} er nu ${cm(v)} ${hoej ? (o.type === "door" ? "høj" : "højt") : o.type === "door" ? "bred" : "bredt"}.`); }
    return null;
  }
  if (valg.vaeg != null) {
    const i = valg.vaeg, w = m.walls[i], L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), midt = [(w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2];
    const ny = /(?:sæt|lav|tilføj|indsæt|giv).*(?<!\p{L})(terrassedør|glasparti|dobbeltdør|vindue|dør)/u.exec(t); if (ny) return iVaeg(m, i, { terrassedør: "terrassedoer", glasparti: "glasparti", dobbeltdør: "dobbeltdoer", vindue: "vindue", dør: "doer" }[ny[1]], null, mm);
    if (slet) { const r = D.sletVaeg(m, i); return r.fejl ? r : { m: r.m, tekst: r.tekst || "Væggen er fjernet.", valg: null }; }
    if (retning && /flyt|ryk|skub/.test(t)) { const d = mm ?? 500, r = D.flytVaeg(m, i, [midt[0] + RET[retning][0] * d, midt[1] + RET[retning][1] * d]); if (r.fejl) return r; if (!r.d) return { fejl: `Væggen kan flyttes mod ${SIDE(w).join(" eller ")}.` }; return { m: r.m, tekst: r.tekst, valg: { vaeg: r.i } }; }
    return null;
  }
  return null;
}
/** Ret et mål på en åbning, så den stadig kan være i væggen og ikke rammer naboen. */
export function saet(m, { aabning: [i, j] }, patch, tekst) {
  const w = m.walls[i], o = { ...w.openings[j], ...patch }, L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), H = m.wallHeight || 2600;
  if (o.width < 300 || o.height < 300) return { fejl: "Så bliver den for lille – mindst 30 cm." };
  if (o.width > L - 200) return { fejl: `Væggen er ${cm(L)} lang, så der er ikke plads til ${cm(o.width)}.` };
  if ((o.sill || 0) + o.height > H - 50) { if (o.type !== "door" && o.height <= H - 150) o.sill = Math.max(0, H - 100 - o.height); else return { fejl: `Der er kun ${cm(H)} til loftet.` }; }
  o.pos = Math.round(Math.max(o.width / 2 + 100, Math.min(L - o.width / 2 - 100, o.pos)));
  if (w.openings.some((e, k) => k !== j && Math.abs(e.pos - o.pos) < (e.width + o.width) / 2 + 50)) return { fejl: "Så rammer den døren eller vinduet ved siden af." };
  const n = klon(m); n.walls[i].openings[j] = o; return { m: n, tekst, valg: { aabning: [i, j] } };
}
/** Sæt en dør eller et vindue i en bestemt væg: der, hvor der er bedst plads tættest på `pos` (mm fra væggens start). */
export function iVaeg(m, i, type, pos = null, bredde = null) {
  const w = m.walls?.[i], a = D.AABNINGER[type]; if (!w || !a) return { fejl: "Væggen findes ikke længere." }; if (a.kun === "ext" && w.type === "int") return { fejl: `${a.navn} hører til i en ydervæg.` };
  const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), size = { ...a.o, ...(bredde ? { width: bredde } : {}) }, b = size.width, oensk = pos ?? L / 2, fri = (p) => p >= b / 2 + 100 && p <= L - b / 2 - 100 && (w.openings || []).every((e) => Math.abs(e.pos - p) >= (e.width + b) / 2 + 60);
  let p = null; for (let d = 0; d <= L && p == null; d += 50) p = fri(oensk + d) ? oensk + d : fri(oensk - d) ? oensk - d : null; if (p == null) return { fejl: "Der er ikke plads i væggen." };
  try { const { type: slags, ...rest } = size, n = addOpening(m, i, p, slags, rest), j = n.walls[i].openings.findIndex((o) => Math.abs(o.pos - p) < 2); return { m: n, tekst: `${a.navn.replace(/ \d.*/, "")} er sat i ${beskrivValg(m, { vaeg: i })?.sted || "væggen"}.`, valg: { aabning: [i, j] } }; } catch (e) { return { fejl: e.message + "." }; }
}
/** Skriv "den her væg" om til rummets ord, så resten af Tegning (og AI'en) ved, hvad der menes. */
export function medValg(text, m, valg) {
  const b = beskrivValg(m, valg); if (!b || !gaelderValget(text, m, valg)) return text;
  const s = valg.tag ? "taget" : valg.rum || b.sted, ny = text.replace(/(?<!\p{L})(?:den|det|denne|dette)(?: her| der| valgte| markerede)?(?:\s+(?:væg|dør|vindue|tag|rum|møbel))?(?!\p{L})/iu, s);
  return ny === text ? `${text} (${s})` : ny;
}

// ---------------- Svar uden AI ----------------
const tal = (v, d = 1) => Number(v).toFixed(d).replace(".", ",").replace(/,0$/, "");
/** De spørgsmål, tegningen selv kan svare på – med det samme og uden net. */
export function svarSelv(text, m) {
  const t = String(text || "").toLowerCase(), R = namedRooms(m); if (!R.length) return null; const rum = R.filter((r) => ord(r.navn.toLowerCase().replace(/[.*+?^${}()|[\]\\/]/g, "\\$&") + "(?:en|et|n|t|ts|ns|s)?").test(t));
  if (/hvor (?:stor|stort|mange m)|areal|kvadratmeter|m²|m2/.test(t)) { if (rum.length) return rum.map((r) => `${r.navn} er ${tal(r.area)} m² (${tal((r.bbox.x1 - r.bbox.x0) / 1000, 2)} × ${tal((r.bbox.y1 - r.bbox.y0) / 1000, 2)} m).`).join(" "); if (/hus|bolig|samlet|i alt|det hele/.test(t)) return `Rummene er ${tal(R.reduce((a, r) => a + r.area, 0))} m² tilsammen, målt indvendigt.`; }
  if (/hvor mange/.test(t)) { const O = m.walls.flatMap((w) => w.openings || []); if (/vindue/.test(t)) return `Der er ${O.filter((o) => o.type !== "door").length} vinduer.`; if (/dør/.test(t)) return `Der er ${O.filter((o) => o.type === "door").length} døre.`; if (/værelse/.test(t)) return `Der er ${R.filter((r) => /værelse/i.test(r.navn)).length} værelser.`; if (/rum/.test(t)) return `Der er ${R.length} rum: ${R.map((r) => r.navn).join(", ")}.`; }
  return null;
}
export const SPOERG_PROMPT = `Du er Jarvis i tegneprogrammet Tegning og hjælper med ét bestemt hus. Svar på dansk, kort og konkret (højst 5 korte sætninger), ud fra tallene om huset. Gæt ikke på mål, der ikke står der. Er noget et myndighedskrav, så sig, at det skal tjekkes hos kommunen eller en rådgiver.
Du kan ikke selv ændre noget i dette svar, og du må ikke påstå, at noget er ændret. Foreslå i stedet op til 3 ændringer, der hjælper, hver på sin egen linje til sidst og skrevet som en ordre: "FORSLAG: sæt et vindue på 150 cm i stuen mod syd". Brug rummenes navne. Udelad forslag, når de ikke passer til spørgsmålet.`;
/** AI'ens svar → { tekst, forslag: [ordre] } */
export function laesSvar(raw) {
  const forslag = [], tekst = String(raw || "").split("\n").filter((l) => { const f = /^\s*[-*•]*\s*\**FORSLAG\**\s*\d*\s*:\**\s*(.+)$/i.exec(l); if (f) forslag.push(f[1].replace(/^["“”»«]|["“”»«.]+$/g, "").trim()); return !f; }).join("\n").trim();
  return { tekst, forslag: forslag.filter((f) => f.length > 5 && f.length < 160).slice(0, 3) };
}
/** Ting at trykke på, når samtalen er tom – de passer til det, man ser på. */
export function ideer(m, valg, pane = "plan") {
  if (!m?.walls?.length) return ["Tegn et hus på 130 m² med tre værelser", "Tegn en garage på 6 × 6 m"];
  if (valg?.tag) return ["Gør taghældningen 35 grader", "Skift til valmtag", "Skift til fladt tag"];
  if (valg?.aabning) return ["Gør den 30 cm bredere", "Gør den 20 cm højere", "Fjern den"];
  if (valg?.moebel) return ["Drej den", "Kopiér den", "Fjern den"];
  if (valg?.vaeg != null) { const w = m.walls[valg.vaeg]; return w?.type === "int" ? [`Flyt den 50 cm mod ${SIDE(w)[0]}`, "Sæt en dør i den", "Fjern den"] : ["Sæt et vindue i den", "Sæt en terrassedør i den", "Sæt et glasparti i den"]; }
  const R = namedRooms(m).filter((r) => !/gang|entr|bryg/i.test(r.navn)), stue = R.find((r) => /stue|alrum/i.test(r.navn)) || R[0], n = stue?.navn || "Stue";
  return pane === "3d" || pane === "build" ? ["Skift facaden til gule mursten", "Gør taghældningen 35 grader", `Sæt et stort vindue i ${n} mod syd`, "Hvad kan gøre huset lysere?"] : [`Gør ${n} 50 cm bredere`, `Sæt et vindue i ${n} mod syd`, "Indret hele huset", "Hvad kan gøres bedre i planen?"];
}

// ---------------- Samtalen, gemt pr. projekt ----------------
export const KEY = "jarvis_tegning_chat", MAX = 60, PROJEKTER = 12;
const lager = () => { try { return globalThis.localStorage; } catch { return null; } };
const alt = () => { try { const j = JSON.parse(lager()?.getItem(KEY) || "{}"); return j && typeof j === "object" && !Array.isArray(j) ? j : {}; } catch { return {}; } };
export const hent = (id) => { const s = alt()[id || "aktuel"]?.b; return Array.isArray(s) ? s : []; };
export function gem(id, beskeder, nu = Date.now()) {
  const a = alt(); if (beskeder.length) a[id || "aktuel"] = { t: nu, b: beskeder.slice(-MAX) }; else delete a[id || "aktuel"];
  for (const k of Object.keys(a).sort((p, q) => (a[q].t || 0) - (a[p].t || 0)).slice(PROJEKTER)) delete a[k];
  try { lager()?.setItem(KEY, JSON.stringify(a)); } catch {}
}
/** De seneste replikker som sammenhæng til AI'en: "gør det lidt større" skal kunne forstås. */
export const historik = (beskeder, n = 6) => beskeder.slice(-n).map((b) => `${b.r === "u" ? "Bruger" : "Jarvis"}: ${String(b.t).slice(0, 220)}`).join("\n");
export const IKON = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/><path d="M12 8l.9 2.100 2.100.9-2.100.9L12 14l-.9-2.100L9 11l2.100-.9z"/></svg>`;
