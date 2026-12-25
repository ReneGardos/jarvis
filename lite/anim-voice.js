// Animationer med stemmen: hver sætning bliver til en lille ændring – skift skabelon, ny titel, tilføj et punkt, andre tal.
// Rene funktioner (testes i tests/anim-voice.test.js). Siden selv (anim-ui.js) spørger AI'en og tegner.
import { ANIMS, byId, pick } from "./anim.js";

const norm = (s) => String(s || "").toLowerCase().replace(/[.!?,;:"'“”]+/g, " ").replace(/\s+/g, " ").trim();

/**
 * Kan sætningen klares uden AI? Fx "gem video", "afspil igen", "skift til klaptavle". Ren funktion.
 * → { kind: "save" | "png" | "play" | "template", id? } eller null
 */
export function quickAnim(text) {
  const t = norm(text);
  if (/^(?:jarvis )?(?:gem|gem (?:den|det|videoen|animationen)|optag|optag (?:den|det)|lav videoen)$/.test(t)) return { kind: "save" };
  if (/^(?:jarvis )?gem (?:et )?billede(?:t)?$/.test(t)) return { kind: "png" };
  if (/^(?:jarvis )?(?:afspil|afspil igen|spil igen|igen|vis den igen|start forfra)$/.test(t)) return { kind: "play" };
  const m = t.match(/^(?:jarvis )?(?:skift til|brug|vælg|tag|prøv)(?: skabelonen| en| et)? (.+)$/);
  if (m) { const id = pick(m[1]) || ANIMS.find((a) => norm(a.navn) === m[1])?.id; if (id) return { kind: "template", id }; }
  return null;
}

/** Beskeder til AI'en: nuværende skabelon og tekst + sætningen → JSON med kun det, der skal ændres. Ren funktion. */
export function animVoicePrompt(id, data, said) {
  const a = byId(id) || ANIMS[0], d = data || {};
  const list = ANIMS.map((x) => `${x.id}: ${x.navn}`).join("\n");
  const sys = `Du styrer en animation med korte tekster. Brugeren taler dansk, én sætning ad gangen.
Svar KUN med JSON med de felter, der skal ÆNDRES: {"id":"skabelon-id","titel":"…","under":"…","punkter":["…"],"tal":[1,2]}
- Behold alt, brugeren ikke nævner. "punkter" er den HELE nye liste (højst 6, korte). "tal" er den hele nye liste af tal.
- Skift kun skabelon ("id"), hvis brugeren beder om en anden slags animation.
Skabeloner:\n${list}`;
  const now = `Skabelon: ${a.id} (${a.navn})\nTitel: ${d.titel || "(tom)"}\nUndertekst: ${d.under || "(tom)"}\nPunkter: ${[].concat(d.punkter || []).join(" | ") || "(ingen)"}\nTal: ${[].concat(d.tal || []).join(" ") || "(ingen)"}`;
  return [{ role: "system", content: sys }, { role: "user", content: `${now}\n\nBrugeren siger: "${String(said || "").slice(0, 400)}"` }];
}

/** Læg AI'ens ændringer oven på animationen. Returnerer { id, data, changed: [felter] }. Ren funktion. */
export function applyAnimVoice(id, data, ops) {
  const d = { titel: "", under: "", punkter: [], tal: "", ...(data || {}) }, changed = [];
  let nid = id;
  if (!ops || typeof ops !== "object") return { id, data: d, changed };
  if (ops.id && byId(String(ops.id)) && ops.id !== id) { nid = String(ops.id); changed.push("skabelon"); }
  if (typeof ops.titel === "string") { d.titel = ops.titel.trim().slice(0, 60); changed.push("titel"); }
  if (typeof ops.under === "string") { d.under = ops.under.trim().slice(0, 80); changed.push("undertekst"); }
  if (Array.isArray(ops.punkter)) { d.punkter = ops.punkter.map((x) => String(x).trim().slice(0, 40)).filter(Boolean).slice(0, 6); changed.push("punkter"); }
  if (ops.tal != null) {
    const nums = (Array.isArray(ops.tal) ? ops.tal : String(ops.tal).split(/[\s;|]+/)).map((x) => Number(String(x).replace(",", "."))).filter(Number.isFinite).slice(0, 8);
    d.tal = nums.join(" "); changed.push("tal");
  }
  return { id: nid, data: d, changed };
}
