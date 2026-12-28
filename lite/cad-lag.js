// Lagvisninger: gemte sæt af lag, som i de store tegneprogrammers "layer states". Ét tryk viser tegningen, som den skal bruges:
// til kommunen, til håndværkeren, til indretning eller helt ren. Egne visninger kan gemmes. Ren logik uden skærm.

/** De lag, en visning styrer (luftfoto og "tegn på grunden" hører til adressen og røres ikke). */
export const LAG = ["dims", "rooms", "items", "axes", "tags", "vt", "build", "grid", "text"];
export const LAGNAVN = { dims: "Målkæder", rooms: "Rum og areal", items: "Møbler", axes: "Akser", tags: "Mærker", vt: "Vægtyper", build: "Lag og isolering", grid: "Gitter", text: "Rumnavne" };
const saet = (til) => Object.fromEntries(LAG.map((k) => [k, til.includes(k)]));

/** Faste visninger. `vis` er detaljegraden i planen (enkel / maal / teknisk), som følger med. */
export const VISNINGER = [
  { id: "alt", navn: "Alt", hvad: "Alle lag", vis: "teknisk", lag: saet(LAG) },
  { id: "myndighed", navn: "Myndighed", hvad: "Mål, rum og arealer – uden møbler", vis: "maal", lag: saet(["dims", "rooms", "text"]) },
  { id: "arbejde", navn: "Arbejde", hvad: "Mål, akser, mærker, vægtyper og lag", vis: "teknisk", lag: saet(["dims", "rooms", "text", "axes", "tags", "vt", "build"]) },
  { id: "indretning", navn: "Indretning", hvad: "Møbler og rum – uden mål", vis: "enkel", lag: saet(["rooms", "items", "text"]) },
  { id: "rent", navn: "Rent", hvad: "Kun vægge, døre og vinduer", vis: "enkel", lag: saet([]) },
];

const ens = (a, b) => LAG.every((k) => !!a?.[k] === !!b?.[k]);
/** Alle visninger: de faste først, så brugerens egne. */
export const alle = (egne = []) => [...VISNINGER, ...(Array.isArray(egne) ? egne : []).filter((v) => v && v.id && v.navn && v.lag)];
/** Hvilken visning svarer lagene til lige nu? null, hvis man selv har slået noget til eller fra. */
export function aktiv(layers, egne = [], vis = null) { const A = alle(egne); return (A.find((v) => ens(v.lag, layers) && (!vis || !v.vis || v.vis === vis)) || A.find((v) => ens(v.lag, layers)))?.id || null; }
/** Lagene efter en visning (de andre lag er urørte). Kaster en fejl, hvis visningen ikke findes. */
export function brug(layers, id, egne = []) { const v = alle(egne).find((q) => q.id === id); if (!v) throw new Error("Den visning findes ikke."); return { lag: { ...layers, ...saet(LAG.filter((k) => v.lag[k])) }, vis: v.vis || null, navn: v.navn }; }
/** Gem de nuværende lag som egen visning. Samme navn overskriver. Højst 8 egne. */
export function gem(egne, navn, layers, vis = null) {
  navn = String(navn || "").trim().slice(0, 24); if (!navn) throw new Error("Visningen skal have et navn.");
  if (VISNINGER.some((v) => v.navn.toLowerCase() === navn.toLowerCase())) throw new Error(`"${navn}" er en fast visning – vælg et andet navn.`);
  const liste = (Array.isArray(egne) ? egne : []).filter((v) => v.navn.toLowerCase() !== navn.toLowerCase());
  if (liste.length >= 8) throw new Error("Der er plads til 8 egne visninger. Slet en først.");
  const id = "egen-" + navn.toLowerCase().replace(/[^a-z0-9æøå]+/g, "-");
  return [...liste, { id, navn, hvad: LAG.filter((k) => layers[k]).map((k) => LAGNAVN[k]).join(", ") || "Kun vægge", vis, lag: saet(LAG.filter((k) => layers[k])) }];
}
export const slet = (egne, id) => (Array.isArray(egne) ? egne : []).filter((v) => v.id !== id);
