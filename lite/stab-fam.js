// Stabschefen, femte del: familiens faste uge, forskellen på to dokumentudgaver, og det, der læses op. Rene funktioner.
// En aktivitet ligger i settings.hjem: { id, type: "aktivitet", navn, hvad, dag: 1-7, fra, til, koer, sted, aflyst: [datoer] }. Serveren udvider den (backend/app/personal/family.py).
import { esc, uid } from "./core.js";
import { nuTekst } from "./stab-nu.js";

export const DAGE = ["mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"];
const stort = (s) => s[0].toUpperCase() + s.slice(1), ren = (v, n) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
const iso = (d) => d.toLocaleDateString("sv-SE");
const ur = (t, m) => (t == null || +t > 23 || +(m || 0) > 59 ? "" : `${String(+t).padStart(2, "0")}:${String(+(m || 0)).padStart(2, "0")}`);

/** "Emma har fodbold hver tirsdag kl. 17-18, og jeg kører" → en aktivitet eller null. Klokkeslæt og fast ugedag skal være med. */
export function tolkAktivitet(raw) {
  const m = /^(jeg|vi|[\p{L}][\p{L} .'-]{1,38}?) (?:har|går til|skal til) (.{2,60}?) hver (mandag|tirsdag|onsdag|torsdag|fredag|lørdag|søndag)(?: eftermiddag| aften| morgen)? (?:fra )?(?:kl\.? ?)?(\d{1,2})(?:[.:](\d\d))?(?: ?(?:til|-|–) ?(?:kl\.? ?)?(\d{1,2})(?:[.:](\d\d))?)?(?:,? (?:og )?(jeg (?:kører|henter|følger|skal køre|skal hente)[\p{L} ]{0,30}))?$/iu.exec(String(raw || "").trim().replace(/^\s*(?:hej\s+)?jarvis[,:]?\s+/i, "").replace(/[.!?]+\s*$/, ""));
  if (!m) return null;
  const fra = ur(m[4], m[5]), til = ur(m[6], m[7]), mig = /^(jeg|vi)$/i.test(m[1]); if (!fra || (m[6] && !til)) return null;
  return { hvem: mig ? stort(m[1].toLowerCase() === "jeg" ? "mig" : "os") : m[1].trim(), hvad: m[2].trim(), dag: DAGE.indexOf(m[3].toLowerCase()) + 1, fra, til: til > fra ? til : "", koer: mig || !!m[8] };
}
export function tilfoejAktivitet(l, a) {
  const navn = ren(a.hvem, 40), hvad = ren(a.hvad, 80), dag = +a.dag, tid = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!navn || !hvad || !(dag >= 1 && dag <= 7) || !tid.test(a.fra || "")) return null;
  const til = tid.test(a.til || "") && a.til > a.fra ? a.til : "";
  const ens = l.find((x) => x.type === "aktivitet" && x.navn.toLowerCase() === navn.toLowerCase() && x.hvad.toLowerCase() === hvad.toLowerCase() && x.dag === dag);
  if (ens) { Object.assign(ens, { fra: a.fra, til, koer: !!a.koer, updatedAt: Date.now() }); return ens; }
  const x = { id: uid(), type: "aktivitet", navn: stort(navn), hvad: stort(hvad), dag, fra: a.fra, til, koer: !!a.koer, sted: ren(a.sted, 120), createdAt: Date.now() }; l.push(x); return x;
}
/** Næste gang aktiviteten er, regnet fra i dag. */
export function naesteGang(x, now = new Date()) { const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + ((x.dag - (d.getDay() || 7) + 7) % 7)); return iso(d); }
export function skiftAflyst(x, dato, now = new Date()) { const i = iso(now), s = new Set((x.aflyst || []).filter((d) => d >= i)); if (s.has(dato)) s.delete(dato); else s.add(dato); x.aflyst = [...s]; x.updatedAt = Date.now(); return s.has(dato); }
export function familieHtml(l, now = new Date()) {
  const xs = l.filter((x) => x.type === "aktivitet").sort((a, b) => a.dag - b.dag || a.fra.localeCompare(b.fra)), dage = [...new Set(xs.map((x) => x.dag))];
  const raekke = (x) => { const d = naesteGang(x, now), v = (x.aflyst || []).includes(d), dk = new Date(`${d}T12:00`).toLocaleDateString("da-DK", { day: "numeric", month: "short" });
    return `<li class="${v ? "vaek" : ""}"><time>${esc(x.fra.replace(":", "."))}${x.til ? `–${esc(x.til.replace(":", "."))}` : ""}</time><div><b>${esc(x.navn)}: ${esc(x.hvad)}</b><small>${v ? `Aflyst ${dk}` : x.koer ? (/^(Mig|Os)$/.test(x.navn) ? "Tiden er optaget i planen" : "Du kører. Tiden er optaget i planen") : "Du kører ikke"}</small><p class="st-famk"><button type="button" class="btn sub sm" data-hj="aflys" data-id="${esc(x.id)}" data-dato="${d}">${v ? "Alligevel" : `Ikke ${dk}`}</button><button type="button" class="btn sub sm" data-hj="koer" data-id="${esc(x.id)}" aria-pressed="${!!x.koer}">${x.koer ? "Jeg kører ikke" : "Jeg kører"}</button><button type="button" class="btn ghost sm" data-hj="slet" data-id="${esc(x.id)}" aria-label="Fjern ${esc(x.navn)}: ${esc(x.hvad)}">Fjern</button></p></div></li>`; };
  return `<h3>Familiens uge</h3>${xs.length ? dage.map((d) => `<h4>${stort(DAGE[d - 1])}</h4><ul class="st-fam">${xs.filter((x) => x.dag === d).map(raekke).join("")}</ul>`).join("") : `<p class="st-tom">Faste ting som fodbold, svømning og spejder. Når du kører, holder planen tiden fri.</p>`}
    <details class="st-ret"><summary>Tilføj en fast aktivitet</summary><form class="st-laer" data-nyt="aktivitet"><label>Hvem<input name="hvem" maxlength="40" placeholder="Emma"/></label><label>Hvad<input name="hvad" maxlength="80" placeholder="Fodbold"/></label><label>Ugedag<select name="dag">${DAGE.map((d, n) => `<option value="${n + 1}">${stort(d)}</option>`).join("")}</select></label>
      <div class="st-tid"><label>Fra<input type="time" name="fra"/></label><label>Til<input type="time" name="til"/></label></div><label>Sted<input name="sted" maxlength="120" placeholder="Valgfrit"/></label><label class="st-check"><input type="checkbox" name="koer"/> Jeg kører</label><button class="btn sm" type="submit">Tilføj</button></form></details>`;
}

// ---------------- To udgaver af et dokument ----------------
export function aendretHtml(r) {
  if (!r.changes?.length) return `<div class="st"><p>${esc(r.text)}</p></div>`;
  return `<div class="st"><p class="st-hl">${esc(r.text)}</p><ul class="st-diff">${r.changes.map((c) => `<li><b>${esc(c.before && c.after ? `${r.names?.[c.kind] || "Tekst"} ændret` : c.after ? "Tilføjet" : "Fjernet")}</b>${c.before ? `<p><small>Før</small><del>${esc(c.before)}</del></p>` : ""}${c.after ? `<p><small>Nu</small><ins>${esc(c.after)}</ins></p>` : ""}</li>`).join("")}</ul>${r.more ? `<p class="st-n">Og ${+r.more} til.</p>` : ""}<p class="st-n">Sammenlignet ord for ord. Jeg er ikke advokat.</p></div>`;
}

// ---------------- Læses op ----------------
/** Dagen på højst et minut: overskriften, næste skridt, det der haster, og hvad ugen mangler. */
export function briefTekst(v, o = {}) {
  const xs = (o.recommendations || []).filter((r) => r.priority !== "low" && r.title !== v.best?.title).slice(0, 3);
  return [v.best ? `${v.headline || ""} Det bedste næste skridt er: ${nuTekst({ ...v, headline: "" })}` : nuTekst(v), xs.length ? `Du bør også se på: ${xs.map((r) => r.title).join(". ")}.` : "", v.fix?.solved && v.fix.moves.length ? `Ugen er for fuld. Den går op, hvis du flytter ${v.fix.moves.map((m) => m.title).join(" og ")}.` : "", o.missing?.length ? `Jeg kunne ikke læse ${o.missing.join(" og ")}.` : ""].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}
