// Baggrunde til Lærredet: "sæt himmel og græs", "gør det til nat", "baggrunden skal være en strand" – uden AI.
// Jorden begynder ved GROUND, så ting, der står på jorden (bund ca. 0,88–0,9 × H), står på græsset. Rene funktioner undtagen paintBack.
import { W, H } from "./sketch.js";
import { colorWord } from "./sketch-lib.js";

export const GROUND = Math.round(H * 0.74);
/** sky: himlens farver oppefra og ned. ground: jordens farver. words: det, René kan sige. */
export const BACKS = {
  dag: { name: "himmel og græs", sky: ["#4fa8e8", "#cfeaff"], ground: ["#6bbf59", "#3f8f3a"], words: ["himmel og græs", "græs og himmel", "himmel", "græs", "dag", "eng", "mark", "sommer", "natur"] },
  nat: { name: "nat", sky: ["#060b26", "#27356b"], ground: ["#1f4030", "#122a20"], stars: true, words: ["nat", "nattehimmel", "stjernehimmel", "aften og stjerner"] },
  solnedgang: { name: "solnedgang", sky: ["#4a2a6b", "#f2784b", "#ffd27a"], ground: ["#5b4636", "#33261d"], words: ["solnedgang", "solopgang", "aften", "aftenhimmel"] },
  strand: { name: "strand", sky: ["#4fb3e8", "#d8f3ff"], sea: ["#1f8fc4", "#5cc6dd"], ground: ["#f3dca4", "#ddbd7a"], words: ["strand", "strand og hav", "hav og strand", "sommerstrand"] },
  hav: { name: "hav", sky: ["#5fb4ea", "#dcf3ff"], ground: ["#2089c2", "#0b4f7d"], waves: true, words: ["hav", "havet", "vand", "sø"] },
  sne: { name: "sne", sky: ["#8fb8d8", "#e8f2fa"], ground: ["#ffffff", "#d5e4f0"], flakes: true, words: ["sne", "vinter", "snelandskab", "snevejr", "jul"] },
  rum: { name: "rummet", sky: ["#02030d", "#141034"], stars: true, words: ["rum", "rummet", "verdensrum", "verdensrummet", "galakse"] },
  ørken: { name: "ørken", sky: ["#6cbbe6", "#fbe6bd"], ground: ["#e6b566", "#bf8a42"], words: ["ørken", "ørkenen", "sand"] },
  by: { name: "by", sky: ["#8fb9dd", "#e4eef7"], city: true, ground: ["#6b7076", "#4b4f54"], words: ["by", "byen", "storby", "gade", "vej"] },
};
export const BACK_NAMES = Object.keys(BACKS);
const say = (text) => String(text || "").toLowerCase().replace(/[.!?,;:"'“”]+/g, " ").replace(/\s+/g, " ").trim().replace(/^(?:jarvis )?(?:kan du |vil du |og |så )?(?:lige )?/, "");
/** Hvilken baggrund menes? Ren funktion. */
export function backFind(word) {
  const w = String(word || "").trim().toLowerCase().replace(/^(?:en|et|noget|noget med|med) /, "");
  return BACKS[w] ? w : BACK_NAMES.find((k) => BACKS[k].words.includes(w)) || "";
}
/**
 * "sæt himmel og græs", "gør det til nat", "skift baggrunden til en strand", "baggrunden skal være blå",
 * "fjern baggrunden" → { ops, say }. Kun hele sætninger, så "tegn en by med en park" går til AI'en. Ren funktion.
 */
export function quickBack(text) {
  const t = say(text);
  if (/^(?:fjern|slet|ryd) baggrunden(?: igen)?$|^ingen baggrund$/.test(t)) return { ops: { back: "", bg: "#0b1220" }, say: "Baggrunden er fjernet" };
  let w = "", explicit = true, m;
  if ((m = /^(?:skift|ændr|lav|gør|sæt|farv) (?:baggrunden|baggrund|baggrundsfarven)(?: om)?(?: til)? (.+)$/.exec(t)) || (m = /^baggrunden? (?:skal være|som|er)? ?(.+)$/.exec(t))
    || (m = /^(?:sæt|lav|tilføj|tegn|brug|giv den) (?:en |et )?(.+?) (?:som baggrund|i baggrunden|bagved|baggrund)$/.exec(t))) w = m[1];
  else if ((m = /^(?:gør|lav) det(?: om)? til (.+)$/.exec(t)) || (m = /^(?:sæt|tilføj|tegn|lav) (himmel og græs|græs og himmel|himmel|græs|en himmel|noget græs|en strand|en ørken|en nattehimmel|en stjernehimmel|en solnedgang)$/.exec(t))) { w = m[1]; explicit = false; }
  if (!w) return null;
  const k = backFind(w);
  if (k) return { ops: { back: k }, say: `Baggrund: ${BACKS[k].name}` };
  const c = explicit ? colorWord(w.replace(/^helt /, "")) : "";
  return c ? { ops: { back: "", bg: c }, say: `Baggrunden er nu ${w}` } : null;
}

const grad = (c, y0, y1, cols) => { const g = c.createLinearGradient(0, y0, 0, y1); cols.forEach((x, i) => g.addColorStop(cols.length > 1 ? i / (cols.length - 1) : 0, x)); return g; };
const rnd = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };   // fast "tilfældighed": samme billede hver gang
/** Mal baggrunden på et canvas (W × H). Returnerer false, hvis der ikke er valgt en. */
export function paintBack(c, kind) {
  const b = BACKS[kind]; if (!b) return false;
  c.save();
  const horizon = b.ground ? GROUND : H;
  c.fillStyle = grad(c, 0, horizon, b.sky); c.fillRect(0, 0, W, horizon + 1);
  if (b.stars) for (let i = 0; i < 90; i++) { c.globalAlpha = 0.35 + rnd(i, 3) * 0.65; c.fillStyle = "#ffffff"; c.beginPath(); c.arc(rnd(i, 1) * W, rnd(i, 2) * horizon * 0.95, 0.8 + rnd(i, 4) * 1.6, 0, Math.PI * 2); c.fill(); }
  c.globalAlpha = 1;
  if (b.city) for (let i = 0; i < 14; i++) {
    const w = 60 + rnd(i, 1) * 40, h = 90 + rnd(i, 2) * 190, x = i * 74 - 10; c.fillStyle = i % 2 ? "#9fb0c2" : "#8c9fb3"; c.fillRect(x, horizon - h, w, h);
    c.fillStyle = "#f7edc0"; for (let yy = horizon - h + 14; yy < horizon - 16; yy += 24) for (let xx = x + 10; xx < x + w - 12; xx += 18) if (rnd(i * 50 + xx, yy) > 0.45) c.fillRect(xx, yy, 8, 11);
  }
  if (b.sea) { c.fillStyle = grad(c, horizon - 90, horizon + 6, b.sea); c.fillRect(0, horizon - 90, W, 96); }
  if (b.ground) { c.fillStyle = grad(c, horizon, H, b.ground); c.fillRect(0, horizon, W, H - horizon); }
  if (b.waves) { c.strokeStyle = "rgba(255,255,255,.28)"; c.lineWidth = 3; for (let i = 0; i < 16; i++) { const x = rnd(i, 1) * W, y = horizon + 14 + rnd(i, 2) * (H - horizon - 24); c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 14, y - 8, x + 28, y); c.quadraticCurveTo(x + 42, y + 8, x + 56, y); c.stroke(); } }
  if (b.flakes) for (let i = 0; i < 70; i++) { c.globalAlpha = 0.85; c.fillStyle = "#ffffff"; c.beginPath(); c.arc(rnd(i, 1) * W, rnd(i, 2) * horizon, 1.5 + rnd(i, 3) * 2.5, 0, Math.PI * 2); c.fill(); }
  c.restore();
  return true;
}
/** Hvor himlen møder jorden eller havet (solen står op og går ned bag den linje). Ren funktion. */
export const horizonOf = (scene) => { const b = BACKS[scene?.back]; return b?.sea ? GROUND - 90 : b?.ground ? GROUND : H; };
/** Farven bag 3D-visningen: himlen nederst, så den passer til tegningen. Ren funktion. */
export const backColor = (scene) => { const b = BACKS[scene?.back]; return b ? b.sky[b.stars ? 0 : b.sky.length - 1] : scene?.bg || "#0b1220"; };
