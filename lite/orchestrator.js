// Projekt-orkestrering: én kompleks opgave → flere trin/agenter → ét samlet projekt.
// Trin: 1) Arkitektur (planlæg modellen) 2) CAD (tegnes af kalderen) 3) Mængder (deterministisk)
//       4) Budget (vejledende, AI) 5) Kvalitetstjek (deterministisk). Returnerer alt samlet.
import { estimate, SCHEMA, validateModel } from "./cad.js";
import { generate } from "./core.js";
import { parseProgram, planFromText } from "./floorplan.js";

/** Boliger med rum tegnes af den deterministiske plan-motor; andre bygninger (garage, skur, carport) af AI-skemaet. */
export function isDwelling(text) {
  const t = String(text || "").toLowerCase();
  return parseProgram(t).rooms.length > 0 || /\b(hus|bolig|villa|parcelhus|sommerhus|anneks|lejlighed|plantegning|rækkehus)\b/.test(t) && !/\b(garage|carport|skur|udhus)\b/.test(t);
}

function parseJSON(raw) { try { return JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}"); } catch { return null; } }

export async function buildProject(request, onStep = () => {}) {
  // 1) Arkitektur → parametrisk model
  onStep("arkitektur", "Planlægger konstruktionen…");
  let model;
  if (isDwelling(request)) model = planFromText(request);
  else {
  const sys = `${SCHEMA}\n\nDu er bygningskonstruktør. Lav en komplet, realistisk og lukket bygning ud fra beskrivelsen – med rigtige mål, døre, vinduer og tag. Returnér KUN modellen som JSON.`;
  model = parseJSON(await generate([{ role: "system", content: sys }, { role: "user", content: request }], { json: true, temperature: 0.2, max_tokens: 2500 }));
  }
  if (!model || !model.walls?.length) throw new Error("Kunne ikke planlægge en bygning ud fra beskrivelsen – prøv at være mere konkret (fx 'garage 6×6 m, saddeltag, port og en dør').");
  model.wallHeight ||= 2600; model.slab ??= true;

  // 2) Mængder (deterministisk) + 3) kvalitetstjek (deterministisk)
  onStep("mængder", "Beregner mængder…");
  const q = estimate(model);
  const v = validateModel(model);

  // 4) Budget (vejledende) – AI ud fra de beregnede mængder
  onStep("budget", "Beregner vejledende budget…");
  const bsys = `Du er en erfaren dansk bygningskonstruktør/tømrer. Ud fra disse MÆNGDER laver du et KORT, vejledende byggebudget i DKK (materialer + arbejdstimer) med danske priser (2026).
Returnér KUN JSON: {"items":[{"post":"...","mængde":0,"enhed":"m2|m3|stk|m","enhedspris":0,"beløb":0}],"materialerTotal":0,"timer":0,"timepris":0,"arbejdTotal":0,"total":0,"note":"kort forbehold"}.
Vær konservativ, afrund pænt, og medtag mindst: fundament/slab, ydervægge, tag, vinduer, døre. Priser er vejledende.`;
  const budget = parseJSON(await generate([{ role: "system", content: bsys }, { role: "user", content: JSON.stringify(q) }], { json: true, temperature: 0.3, max_tokens: 1400 }));

  onStep("færdig", "✓ Projekt samlet");
  return { request, model, quantities: q, validation: v, budget };
}
