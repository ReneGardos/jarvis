// Jarvis' egen firmasøger: finder virksomheder i et område ud fra åbne kortdata (OpenStreetMap) – ingen konto, ingen betaling.
// Erstatter en betalt "Google Maps-skraber". Data: © OpenStreetMap-bidragydere (ODbL). Dækningen er ujævn – nogle firmaer mangler.
// Rene funktioner + ét opslag (findPlaces), der tager fetch som parameter, så det kan testes uden net.
import { isValidEmail, normalizeEmail } from "./email-kit.js";

export const KILDE = "© OpenStreetMap-bidragydere";

// Dansk branche-ord → kortets mærker. Rækkefølgen betyder noget: første match vinder.
const MAP = [
  [/tømrer|snedker/, [["craft", "carpenter"], ["craft", "joiner"]]], [/murer/, [["craft", "bricklayer"], ["craft", "mason"]]], [/maler/, [["craft", "painter"]]],
  [/elektriker|el-?install/, [["craft", "electrician"]]], [/vvs|blikkenslager/, [["craft", "plumber"], ["craft", "hvac"]]], [/tagdækker|tag\b/, [["craft", "roofer"]]],
  [/glarmester/, [["craft", "glaziery"]]], [/anlægsgartner|gartner/, [["craft", "gardener"], ["shop", "garden_centre"]]], [/smed/, [["craft", "blacksmith"], ["craft", "metal_construction"]]],
  [/kloak|entreprenør|byg/, [["craft", "builder"], ["office", "construction_company"]]], [/rengøring/, [["craft", "cleaning"], ["office", "cleaning"]]],
  [/frisør/, [["shop", "hairdresser"]]], [/tandlæge/, [["amenity", "dentist"], ["healthcare", "dentist"]]], [/læge\b|lægehus/, [["amenity", "doctors"]]], [/fysio/, [["healthcare", "physiotherapist"]]],
  [/dyrlæge/, [["amenity", "veterinary"]]], [/advokat/, [["office", "lawyer"]]], [/revisor|bogholder/, [["office", "accountant"]]], [/ejendomsmægler|mægler/, [["office", "estate_agent"]]],
  [/arkitekt/, [["office", "architect"]]], [/ingeniør/, [["office", "engineer"]]], [/restaurant|spisested/, [["amenity", "restaurant"]]], [/caf[eé]/, [["amenity", "cafe"]]],
  [/bager/, [["shop", "bakery"]]], [/slagter/, [["shop", "butcher"]]], [/blomster/, [["shop", "florist"]]], [/autoværksted|mekaniker|værksted/, [["shop", "car_repair"]]],
  [/bilforhandler/, [["shop", "car"]]], [/cykel/, [["shop", "bicycle"]]], [/hotel/, [["tourism", "hotel"]]], [/fitness|træningscenter/, [["leisure", "fitness_centre"]]],
  [/optiker/, [["shop", "optician"]]], [/apotek/, [["amenity", "pharmacy"]]], [/forsikring/, [["office", "insurance"]]], [/it-?firma|software|webbureau|reklamebureau/, [["office", "it"], ["office", "advertising_agency"]]],
  [/børnehave|vuggestue/, [["amenity", "kindergarten"]]], [/køreskole/, [["amenity", "driving_school"]]], [/skønhed|kosmetolog/, [["shop", "beauty"]]], [/tøj|butik/, [["shop", "clothes"]]],
];

/** Hvilke kort-mærker svarer til branchen? Tom liste = Jarvis kender ikke branchen på kortet. */
export function osmTags(branche) {
  const b = String(branche || "").toLowerCase();
  return (MAP.find(([re]) => re.test(b)) || [null, []])[1];
}

/** Overpass-forespørgsel for en firkant (syd, vest, nord, øst). Kun tal og kendte mærker kommer med. */
export function overpassQuery(tags, bbox, max = 40) {
  const box = bbox.map((n) => Number(n).toFixed(5)).join(",");
  if (!tags.length || bbox.length !== 4 || bbox.some((n) => !Number.isFinite(Number(n)))) return "";
  const safe = (s) => String(s).replace(/[^a-z_]/g, "");
  return `[out:json][timeout:20];(${tags.map(([k, v]) => `nwr["${safe(k)}"="${safe(v)}"]["name"](${box});`).join("")});out center tags ${Math.max(1, Math.min(60, max))};`;
}

const web = (u) => { const s = String(u || "").trim(); if (!s) return ""; const full = /^https?:\/\//i.test(s) ? s : `https://${s}`; try { const x = new URL(full); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch { return ""; } };

/** Kortets svar → firmaer med de kontaktoplysninger, der står åbent på kortet. Ren funktion, ingen dubletter. */
export function parseOsm(json) {
  const seen = new Set(), out = [];
  for (const e of json?.elements || []) {
    const t = e.tags || {}, navn = String(t.name || "").trim();
    if (!navn || seen.has(navn.toLowerCase())) continue;
    seen.add(navn.toLowerCase());
    const adr = [[t["addr:street"], t["addr:housenumber"]].filter(Boolean).join(" "), [t["addr:postcode"], t["addr:city"]].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    const email = normalizeEmail(String(t.email || t["contact:email"] || "").split(/[;,\s]+/)[0]);
    out.push({ navn: navn.slice(0, 80), telefon: String(t.phone || t["contact:phone"] || "").trim().slice(0, 30), email: isValidEmail(email) ? email : "",
      web: web(t.website || t["contact:website"]), adresse: adr, lat: e.lat ?? e.center?.lat ?? null, lon: e.lon ?? e.center?.lon ?? null });
  }
  // dem med kontaktoplysninger først
  return out.sort((a, b) => (!!b.email + !!b.telefon + !!b.web) - (!!a.email + !!a.telefon + !!a.web));
}

/** Slå området op (by/postnr.) og hent firmaerne. Returnerer { places, omraade, grund? }. Kaster ikke. */
export async function findPlaces(branche, omraade, fetchFn = globalThis.fetch) {
  const tags = osmTags(branche);
  if (!tags.length) return { places: [], grund: "ukendt branche" };
  if (!String(omraade || "").trim()) return { places: [], grund: "mangler område" };
  try {
    const g = await fetchFn(`https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: `${omraade}, Danmark`, format: "json", limit: "1", countrycodes: "dk" })}`, { headers: { Accept: "application/json" } });
    const hit = (await g.json())?.[0];
    if (!hit?.boundingbox) return { places: [], grund: "ukendt område" };
    const [s, n, w, e] = hit.boundingbox.map(Number);
    const q = overpassQuery(tags, [s, w, n, e]);
    if (!q) return { places: [], grund: "ukendt område" };
    const r = await fetchFn("https://overpass-api.de/api/interpreter", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(q) });
    if (!r.ok) return { places: [], grund: "kortet svarer ikke" };
    return { places: parseOsm(await r.json()), omraade: String(hit.display_name || omraade).split(",")[0] };
  } catch { return { places: [], grund: "kortet svarer ikke" }; }
}
