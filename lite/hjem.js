// Hjem og hverdag: indkøbsliste, faste pligter og rejser med pakkeliste. Rene funktioner. Ligger i settings.hjem og synkroniseres.
// En post: { id, type: "indkoeb" | "fast" | "rejse", navn, … }. Serveren minder om pligter og rejser (backend/app/personal/insights.py: home).
import { esc, uid } from "./core.js";
import { tilfoejVent } from "./stab-nu.js";
import { familieHtml, tilfoejAktivitet } from "./stab-fam.js";

const navn = (v, n = 80) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
const stort = (s) => s[0].toUpperCase() + s.slice(1);
const D = (s) => new Date(`${s}T12:00`);
export const PAKKE = ["Pas eller kørekort", "Sygesikringskort", "Billetter", "Oplader", "Medicin"];

/** "mælk, 2 brød og smør" → tre ting. Det, der allerede står på listen, kommer ikke på igen. Returnerer det nye. */
export function laegPaa(l, tekst) {
  const nye = [];
  for (const del of String(tekst || "").split(/\s*(?:,|;|\n|\s+og\s+)\s*/i)) {
    const n = navn(del); if (!n) continue;
    const har = l.find((x) => x.type === "indkoeb" && x.navn.toLowerCase() === n.toLowerCase());
    if (har && !har.done) continue;
    if (har) { har.done = false; har.updatedAt = Date.now(); } else l.push({ id: uid(), type: "indkoeb", navn: stort(n), done: false, createdAt: Date.now() });
    nye.push(stort(n));
  }
  return nye;
}
/** Hvornår skal den faste pligt gøres næste gang? → { dato, dage } (dage < 0 = for sent). */
export function naeste(x, now = new Date()) {
  const d = D(x.sidst); d.setDate(d.getDate() + (+x.dage || 1));
  const i = new Date(now); i.setHours(12, 0, 0, 0); return { dato: d, dage: Math.round((d - i) / 864e5) };
}
/** Formularerne på siden. Returnerer false, hvis noget mangler. */
export const HJEM_NYT = {
  aktivitet: (l, f) => !!tilfoejAktivitet(l, { hvem: f.get("hvem"), hvad: f.get("hvad"), dag: f.get("dag"), fra: f.get("fra"), til: f.get("til"), sted: f.get("sted"), koer: !!f.get("koer") }),
  venter: (l, f) => !!tilfoejVent(l, { hvem: f.get("hvem"), om: f.get("om"), dato: f.get("dato") }),
  indkoeb: (l, f) => (navn(f.get("navn")) ? (laegPaa(l, f.get("navn")), true) : false),
  fast: (l, f) => { const n = navn(f.get("navn")), d = Math.round(+f.get("antal") * +f.get("enhed")); if (!n || !(d >= 1 && d <= 3700)) return false; l.push({ id: uid(), type: "fast", navn: n, dage: d, sidst: f.get("sidst") || new Date().toLocaleDateString("sv-SE"), createdAt: Date.now() }); return true; },
  rejse: (l, f) => { const n = navn(f.get("navn")); if (!n || !/^\d{4}-\d\d-\d\d$/.test(f.get("fra") || "")) return false; l.push({ id: uid(), type: "rejse", navn: n, fra: f.get("fra"), liste: PAKKE.map((p) => ({ navn: p, done: false })), createdAt: Date.now() }); return true; },
  pak: (l, f) => { const r = l.find((x) => x.id === f.get("id")), n = navn(f.get("navn")); if (!r || !n) return false; r.liste.push({ navn: n, done: false }); r.updatedAt = Date.now(); return true; },
};
const hak = (on, tekst, attr) => `<button type="button" class="st-hak${on ? " on" : ""}" role="checkbox" aria-checked="${!!on}" ${attr}><i aria-hidden="true"></i>${esc(tekst)}</button>`;
const slet = (id, n) => `<button type="button" class="btn ghost sm" data-hj="slet" data-id="${esc(id)}" aria-label="Fjern ${esc(n)}">✕</button>`;
export function koebHtml(l) {
  const xs = l.filter((x) => x.type === "indkoeb").sort((a, b) => !!a.done - !!b.done);
  return `<h3>Indkøb</h3><form class="st-soeg" data-nyt="indkoeb"><input name="navn" maxlength="200" aria-label="Skriv på indkøbslisten" placeholder="Mælk, brød og smør"/><button class="btn sm" type="submit">Skriv på</button></form>
    ${xs.length ? `<ul class="st-h">${xs.map((x) => `<li>${hak(x.done, x.navn, `data-hj="hak" data-id="${esc(x.id)}"`)}${slet(x.id, x.navn)}</li>`).join("")}</ul>${xs.some((x) => x.done) ? `<button type="button" class="btn sub sm" data-hj="ryd">Fjern det købte</button>` : ""}` : `<p class="st-tom">Listen er tom.</p>`}`;
}
export function hjemHtml(l, now = new Date()) {
  const fast = l.filter((x) => x.type === "fast").map((x) => ({ ...x, n: naeste(x, now) })).sort((a, b) => a.n.dage - b.n.dage), rejser = l.filter((x) => x.type === "rejse").sort((a, b) => a.fra.localeCompare(b.fra)), dk = (d) => d.toLocaleDateString("da-DK", { day: "numeric", month: "short" });
  return `${koebHtml(l)}
    ${familieHtml(l, now)}
    <h3>Faste pligter</h3>${fast.length ? `<ul class="st-c st-fast">${fast.map((x) => `<li><div><b>${esc(x.navn)}</b><small${x.n.dage <= 0 ? ' class="st-nu"' : ""}>${x.n.dage < 0 ? `Skulle være gjort ${dk(x.n.dato)}` : x.n.dage === 0 ? "I dag" : `Næste gang ${dk(x.n.dato)}`}</small></div><button type="button" class="btn sub sm" data-hj="gjort" data-id="${esc(x.id)}">Gjort</button>${slet(x.id, x.navn)}</li>`).join("")}</ul>` : `<p class="st-tom">Fx filter i emhætten, tagrender eller bilsyn.</p>`}
    <details class="st-ret"><summary>Tilføj en fast pligt</summary><form class="st-laer" data-nyt="fast"><label>Hvad<input name="navn" maxlength="80" placeholder="Skift filter"/></label><div class="st-tid"><label>Hver<input type="number" name="antal" min="1" max="365" value="3"/></label><label>Enhed<select name="enhed"><option value="1">dag</option><option value="7">uge</option><option value="30" selected>måned</option><option value="365">år</option></select></label></div><label>Sidst gjort<input type="date" name="sidst"/></label><button class="btn sm" type="submit">Tilføj</button></form></details>
    <h3>Rejser</h3>${rejser.map((r) => { const m = r.liste.filter((p) => !p.done).length; return `<details class="st-r"${m && r.fra >= now.toLocaleDateString("sv-SE") ? " open" : ""}><summary><i aria-hidden="true"></i><span><b>${esc(r.navn)}</b><small>${dk(D(r.fra))} · ${m ? `${m} ting mangler` : "Alt er klar"}</small></span></summary><div class="st-b"><ul class="st-h">${r.liste.map((p, n) => `<li>${hak(p.done, p.navn, `data-hj="pak" data-id="${esc(r.id)}" data-n="${n}"`)}</li>`).join("")}</ul>
      <form class="st-soeg" data-nyt="pak"><input type="hidden" name="id" value="${esc(r.id)}"/><input name="navn" maxlength="80" aria-label="Tilføj til pakkelisten" placeholder="Badetøj"/><button class="btn sm" type="submit">Tilføj</button></form><button type="button" class="btn ghost sm" data-hj="slet" data-id="${esc(r.id)}">Slet rejsen</button></div></details>`; }).join("") || `<p class="st-tom">Ingen rejser.</p>`}
    <details class="st-ret"><summary>Tilføj en rejse</summary><form class="st-laer" data-nyt="rejse"><label>Hvorhen<input name="navn" maxlength="80" placeholder="Rom"/></label><label>Afrejse<input type="date" name="fra"/></label><button class="btn sm" type="submit">Tilføj</button></form></details>`;
}
