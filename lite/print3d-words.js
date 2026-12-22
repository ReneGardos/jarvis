// 3D-print med ord: beskriv tingen ("en knage til badeværelset, 6 cm høj"), og ret den med flere sætninger
// ("gør den 1 cm bredere", "tilføj to skruehuller"). AI'en svarer med hele den nye liste af primitiver i mm.
// Rene funktioner (tests/print3d-words.test.js). Geometrien laves af print3d-geo.js (fromPrimitives).

const TYPES = new Set(["box", "cylinder", "cone", "tube", "sphere"]);
const n = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
const v3 = (a, lo, hi, d) => (Array.isArray(a) ? [0, 1, 2].map((i) => n(a[i], lo, hi, d[i])) : d);

/** Gør AI'ens dele sikre: kendte typer, mål i mm inden for 0,2–400, højst 60 dele. Ren funktion. */
export function cleanParts(list) {
  return (Array.isArray(list) ? list : []).slice(0, 60).map((p) => {
    const type = String(p?.type || "").toLowerCase();
    if (!TYPES.has(type)) return null;
    const o = { type, at: v3(p.at || p.pos, -400, 400, [0, 0, 0]), rot: v3(p.rot, -360, 360, [0, 0, 0]) };
    if (p.label) o.label = String(p.label).slice(0, 30);
    if (type === "box") o.size = v3(p.size, 0.2, 400, [10, 10, 10]);
    else { o.r = n(p.r, 0.2, 200, 5); if (type !== "sphere") o.h = n(p.h, 0.2, 400, 10); }
    if (type === "cone") o.r2 = n(p.r2, 0, 200, 0);
    if (type === "tube") o.hole = Math.min(n(p.hole, 0.1, 199, 3), o.r - 0.6);
    return o;
  }).filter(Boolean);
}

/** Delene kort beskrevet, så AI'en kan rette i dem i stedet for at starte forfra. Ren funktion. */
export function describeParts(parts) {
  const r = (x) => Math.round(x * 10) / 10;
  return parts.map((p, i) => `${i + 1}. ${p.type}${p.label ? ` (${p.label})` : ""} ${p.type === "box" ? `size ${p.size.map(r).join("×")}` : `r ${r(p.r)}${p.h != null ? ` h ${r(p.h)}` : ""}${p.r2 != null ? ` r2 ${r(p.r2)}` : ""}${p.hole != null ? ` hole ${r(p.hole)}` : ""}`} at ${p.at.map(r).join(",")}${p.rot.some(Boolean) ? ` rot ${p.rot.map(r).join(",")}` : ""}`).join("\n");
}

/** Beskeder til AI'en. Ren funktion. */
export function wordsPrompt(parts, name, said) {
  const sys = `Du er 3D-modellør til FDM-print. Brugeren beskriver en ting på dansk, én sætning ad gangen, og retter den løbende.
Svar KUN med JSON: {"navn":"kort navn","parts":[…ALLE dele…],"svar":"én kort sætning om hvad du gjorde"}
Dele i millimeter, z op, bunden på z=0:
{"type":"box","size":[b,d,h],"at":[x,y,z],"rot":[0,0,grader],"label":"…"} (centreret i x/y, starter i z)
{"type":"cylinder","r":5,"h":20,"at":[x,y,z]} · {"type":"cone","r":5,"r2":0,"h":10,"at":[…]} · {"type":"tube","r":10,"hole":7,"h":20,"at":[…]} · {"type":"sphere","r":5,"at":[…]}
Regler: byg VIDERE på de dele, der findes (ret mål, tilføj, fjern) – start kun forfra, hvis brugeren beder om en ny ting.
Realistiske mål, ingen svævende dele, 2-40 dele, alt skal kunne printes uden for meget support.`;
  const now = parts.length ? `Modellen nu${name ? ` ("${name}")` : ""}:\n${describeParts(parts)}` : "Der er ingen model endnu.";
  return [{ role: "system", content: sys }, { role: "user", content: `${now}\n\nBrugeren siger: "${String(said || "").slice(0, 500)}"` }];
}

/** Læs svaret. Returnerer { name, parts, reply } eller null. Ren funktion. */
export function parseWords(raw) {
  const s = String(raw || ""), a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  let j; try { j = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
  const parts = cleanParts(j.parts);
  if (!parts.length) return null;
  return { name: String(j.navn || "").slice(0, 40), parts, reply: String(j.svar || "").slice(0, 200) };
}
