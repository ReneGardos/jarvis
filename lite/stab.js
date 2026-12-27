// Stabschefen: teksterne, kortene og de sætninger, han forstår uden AI. Rene funktioner. Siden og knapperne ligger i stab-ui.js.
// Alt indhold kommer fra serveren (/api/personal), hvor hver ting har kilde, sikkerhed og begrundelse.
import { esc } from "./core.js";
import { tolkAktivitet } from "./stab-fam.js";
import { arbejdeHtml, delOp, saldoHtml, sagHtml, venterHtml, vilNu } from "./stab-nu.js";

const PRI = { urgent: ["Haster", "hot"], important: ["Vigtigt", "warm"], low: ["Når der er tid", "cool"] };
export const NATUR = { inferred: "Jarvis har sluttet sig til det", prediction: "Forudsigelse" };
export const FANER = [["overblik", "Overblik"], ["plan", "Plan"], ["opslag", "Slå op"], ["oekonomi", "Økonomi"], ["hjem", "Hjem"], ["rapport", "Rapport"], ["laert", "Færdigheder"], ["regler", "Regler"]];
export const kr = (n) => `${Math.round(+n || 0).toLocaleString("da-DK")} kr.`;
const D = (v) => (v ? new Date(String(v).length <= 10 ? `${v}T12:00` : v) : null);
export const dato = (v) => { const d = D(v); return d && !isNaN(d) ? d.toLocaleDateString("da-DK", { day: "numeric", month: "short" }) : ""; };
export const tid = (v) => { const d = D(v); return d && !isNaN(d) ? d.toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""; };
const flere = (n, en, fl) => `${n} ${n === 1 ? en : fl}`;

// ---------------- Sætninger, der ikke behøver AI ----------------
const rens = (t) => String(t || "").toLowerCase().replace(/^\s*(?:hej\s+)?jarvis[,:]?\s+/, "").replace(/[.!?]+\s*$/g, "").replace(/\s+/g, " ").trim();
const REGLER = [
  [/^(?:organis[eé]r|planlæg|læg en plan for|lav en plan for) (?:min dag|dagen|resten af dagen|min dag i dag)$/, { tool: "stab_plan", dage: 1 }],
  [/^(?:organis[eé]r|planlæg|læg en plan for|lav en plan for) (?:min uge|ugen|resten af ugen)$/, { tool: "stab_plan", dage: 7 }],
  [/^(?:vis )?(?:min )?indkøbsliste(?:n)?$|^hvad (?:står der|er der) på indkøbslisten$/, { tool: "stab_indkoeb" }],
  [/^(?:organis[eé]r|få styr på|hold styr på|ryd op i) (?:mit liv|min hverdag|det hele)$/, { tool: "stab_overblik" }],
  [/^(?:hvad (?:har|er) (?:jeg|der) glemt|har jeg glemt noget|hvad kræver mig|hvad skal jeg tage stilling til|hvad har du fundet|hvad anbefaler du(?: mig)?(?: i dag)?|hvad synes du,? jeg skal gøre(?: i dag)?)$/, { tool: "stab_overblik" }],
  [/^(?:(?:tjek|se)(?: lige)?,? )?(?:om jeg har|har jeg) glemt at svare (?:nogen|på (?:nogle |en )?mails?)$|^hvem (?:mangler jeg at|har jeg ikke|skal jeg) svare?t?$/, { tool: "stab_overblik", kun: "mail" }],
  [/^(?:gennemgå|vis|tjek)(?: mig)? (?:min )?(?:privat)?økonomi(?:en)?$|^hvordan ser min økonomi ud$|^(?:find|vis) (?:alle )?(?:mine )?(?:abonnementer|faste (?:udgifter|betalinger))$/, { tool: "stab_oekonomi" }],
  [/^find alle regninger,? der (?:forfalder|skal betales) (?:denne|i denne) måned$|^hvilke regninger skal jeg betale(?: denne måned)?$/, { tool: "stab_oekonomi" }],
  [/^(?:hvad skal jeg (?:nå|lave|gøre) (?:i )?denne uge|(?:lav |giv mig |vis )?(?:en |min |ugens )?(?:ugerapport(?:en)?|rapport over ugen|overblik over ugen))$/, { tool: "stab_rapport", periode: "uge" }],
  [/^(?:lav |giv mig |vis )?(?:en |min |månedens )?(?:månedsrapport(?:en)?|rapport over måneden)$/, { tool: "stab_rapport", periode: "maaned" }],
];
const LAER = /^(?:lær (?:dig )?at|lær(?: dig)?(?: det her)?:|ny færdighed:?)\s+(.{8,})$|^((?:hver gang|når som helst) (?:jeg får|der kommer|jeg modtager)\b.{12,})$/i;
const KOEB = /^(?:sæt|skriv|læg|tilføj|kom)\s+(.{2,200}?)\s+(?:på|til|i)\s+(?:min\s+)?indkøbsliste(?:n)?$/i;
const HVAD = /^(?:hvad (?:ved|har) (?:du|vi) (?:om|med|liggende med)|vis alt om|find alt om)\s+(.{2,80})$/i;

/** Sætningen → { tool, … } eller null. Tager kun hele, tydelige sætninger; resten går til AI'en som før. */
export function vilStab(text) {
  const raw = String(text || "").trim(), t = rens(raw);
  if (!t || t.length > 600 || raw.includes("```")) return null;
  for (const [re, a] of REGLER) if (re.test(t)) return { ...a };
  const nu = vilNu(t, raw); if (nu) return nu;
  if (/^(?:læs|fortæl) (?:mig )?(?:min |dagens )?plan(?:en)?(?: for i dag)?(?: op| højt)$|^læs (?:min )?plan(?:en)? op for mig$/.test(t)) return { tool: "stab_plan", dage: 1, hoejt: true };
  if (/^(?:læs (?:min )?dag(?:en)? (?:op|højt)|(?:giv mig (?:en |min )?|min )?(?:morgen)?briefing|brief mig)$/.test(t)) return { tool: "stab_brief" };
  if (/^(?:vis )?familiens (?:uge|kalender|plan)$|^hvad skal familien(?: denne uge| i dag)?$/.test(t)) return { tool: "stab_familie" };
  const akt = tolkAktivitet(raw); if (akt) return { tool: "stab_familie", ...akt };
  const ny = /^(?:hvad er (?:der )?(?:ændret|nyt|anderledes) i|hvad har de ændret i|sammenlign (?:de to )?udgaver(?:ne)? af|find ændringerne i) (?:den nye |min |vores )?(.{3,80})$/.exec(t); if (ny && !/tegning|projekt|jarvis|appen/.test(ny[1])) return { tool: "stab_aendret", q: ny[1].trim() };
  let m = LAER.exec(raw.replace(/^\s*(?:hej\s+)?jarvis[,:]?\s+/i, ""));
  if (m) return { tool: "stab_laer", tekst: (m[1] || m[2]).trim() };
  m = KOEB.exec(rens(raw)); if (m) return { tool: "stab_indkoeb", tilfoej: m[1] };
  m = HVAD.exec(t);
  // "hvad ved du om fotosyntese" er et almindeligt spørgsmål: kun de formuleringer, der handler om ens egne sager
  if (m && !/^hvad ved du om/.test(t)) return { tool: "stab_slaaop", q: m[1].trim() };
  return null;
}
export const SIG = { stab_brief: "Her er din dag.", stab_familie: "Familiens uge:", stab_aendret: "Jeg sammenligner de to seneste udgaver.", stab_luk: "Dagen i dag:", stab_nu: "Lige nu:", stab_raad: "Jeg regner på de regninger og den saldo, jeg kender.", stab_venter: "Du venter på:", stab_plan: "Jeg ser, hvor der er plads i kalenderen.", stab_indkoeb: "Indkøbslisten:", stab_overblik: "Jeg gennemgår mail, kalender, regninger, firma og agenterne.", stab_oekonomi: "Jeg regner på det, der er registreret.", stab_rapport: "Her er rapporten.",
  stab_slaaop: "Jeg finder det, der hænger sammen.", stab_laer: "Jeg gør det til en færdighed, du kan prøve af." };

// ---------------- Anbefalinger ----------------
const beviser = (r) => (r.evidence || []).map((e) => `<li>${esc(e.label)} <small>${esc(e.source)}${e.certainty === "inferred" ? ", sluttet af Jarvis" : e.certainty === "external" ? ", kommer udefra" : ""}</small></li>`).join("");
const knap = (r) => (r.action?.type === "open" ? `<button class="btn sm" type="button" data-stab="aabn" data-go="${esc(r.action.go)}">${esc(r.action.label)}</button>` : `<button class="btn sm" type="button" data-stab="accept">${esc(r.action?.label || "Gør det")}</button>`);

/** Én anbefaling: overskriften altid, resten når den er foldet ud. */
export function anbefalingHtml(r, { aaben = false } = {}) {
  const [pri, tone] = PRI[r.priority] || PRI.low, job = r.action?.type === "job";
  return `<details class="st-r t-${tone}" data-rid="${+r.id}"${aaben ? " open" : ""}><summary><i aria-hidden="true"></i><span><b>${esc(r.title)}</b><small>${pri}${NATUR[r.nature] ? `. ${NATUR[r.nature]}` : ""}</small></span></summary>
    <div class="st-b"><p>${esc(r.found)}</p>${r.learned ? `<p class="st-n">${esc(r.learned)}</p>` : ""}<dl><dt>Hvorfor</dt><dd>${esc(r.why)}</dd><dt>Forslag</dt><dd>${esc(r.advice)}</dd><dt>Gevinst</dt><dd>${esc(r.benefit)}</dd></dl>
      ${r.evidence?.length ? `<p class="st-k">Bygger på</p><ul class="st-e">${beviser(r)}</ul>` : ""}
      ${job ? `<details class="st-ret"><summary>Tilføj en besked, eller vælg hvem</summary><textarea rows="2" maxlength="1000" data-note aria-label="Besked til agenten" placeholder="Fx: Skriv, at vi kan komme torsdag"></textarea>
        <label>Hvem gør det<select data-agent><option value="">Jarvis vælger</option><option value="secretary">Sekretæren</option><option value="planning">Planlæggeren</option><option value="research">Research</option><option value="sales">Salg</option><option value="bookkeeping">Bogholderen</option></select></label></details>` : ""}
      <div class="st-a">${knap(r)}<button class="btn sub sm" type="button" data-stab="snooze">Senere</button><button class="btn sub sm" type="button" data-stab="done">Klaret</button><button class="btn ghost sm" type="button" data-stab="reject">Nej tak</button></div>
      ${r.approval ? `<p class="st-n">Der bliver ikke sendt noget uden dit ja.</p>` : ""}</div></details>`;
}
/** Listen. kun = "mail" viser kun ubesvarede mails. */
export function anbefalingerHtml(list, { kun = "", max = 30 } = {}) {
  const xs = list.filter((r) => !kun || r.source === kun);
  if (!xs.length) return `<p class="st-tom">${kun === "mail" ? "Jeg kan ikke finde nogen, der venter på svar fra dig." : "Der er ikke noget, du skal tage stilling til."}</p>`;
  return `<div class="st-l">${xs.slice(0, max).map((r, i) => anbefalingHtml(r, { aaben: i === 0 })).join("")}</div>${xs.length > max ? `<p class="st-n">Og ${xs.length - max} til på siden Stabschef.</p>` : ""}`;
}
export const mangler = (m) => (m?.length ? `<p class="st-n">Ikke med lige nu: ${esc(m.join(" og "))}. <button type="button" class="st-link" data-stab="aabn" data-go="forbindelser">Se forbindelser</button></p>` : "");
/** hjem = appens egen samling (det, du venter på). */
export function overblikHtml(o, hjem = []) {
  const klarbar = (o.recommendations || []).filter((r) => r.action?.type === "job").slice(0, 8);
  const { sager, loese } = delOp(o);
  return `<div class="st" data-stab-side><div id="stNu"></div>
    ${(o.recommendations || []).length > 1 ? `<h3>Kræver dig</h3><p class="st-alt"><button class="btn sub sm" type="button" data-stab="en">Tag dem én ad gangen</button>${klarbar.length > 1 ? `<button class="btn sub sm" type="button" data-stab="alt" data-ids="${klarbar.map((r) => +r.id).join(",")}">Gør ${klarbar.length} klar på én gang</button><small>Udkast og undersøgelser. Der bliver ikke sendt noget.</small>` : ""}</p>` : ""}${sager.map((c) => sagHtml(c, anbefalingHtml)).join("")}<section>${sager.length && !loese.length ? "" : `${sager.length ? "<h3>Resten</h3>" : ""}${anbefalingerHtml(loese)}`}${mangler(o.missing)}${o.snoozed ? `<p class="st-n">${flere(o.snoozed, "ting er", "ting er")} lagt til senere.</p>` : ""}</section>
    <div class="st" data-hjem="venter">${venterHtml(hjem)}</div>
    <section><h3>Et større mål</h3><p class="st-n">Skriv, hvad du vil opnå. Jarvis deler det op i trin og går i gang.</p><form id="stMaal" class="st-soeg"><input name="maal" maxlength="2000" aria-label="Et større mål" placeholder="Hvad vil du gerne opnå?"/><button class="btn sm" type="submit">Gå i gang</button></form></section>
    <div id="stArb">${arbejdeHtml(o)}</div></div>`;
}
/** Teksten til samtalen (og det, der læses op). */
export function overblikTekst(o, kun = "") {
  const xs = (o.recommendations || []).filter((r) => !kun || r.source === kun);
  if (!xs.length) return kun === "mail" ? "Jeg kan ikke finde nogen, der venter på svar fra dig." : "Der er ikke noget, du skal tage stilling til lige nu.";
  return `${xs.length === 1 ? "Der er én ting" : `Der er ${xs.length} ting`}, du bør se på. ${xs.slice(0, 3).map((r) => `${r.title}.`).join(" ")}`;
}

// ---------------- Slå op ----------------
export function opslagHtml(c) {
  if (!c.node) return `<p class="st-tom">Jeg har intet om det. Prøv med hele navnet.</p>${mangler(c.missing)}`;
  const T = c.types || {}, S = c.certainty || {};
  return `<div class="st"><h3>${esc(c.node.label)} <small>${esc(T[c.node.type] || "")}</small></h3>
    ${c.items.length ? `<ul class="st-c">${c.items.map((i) => { const p = i.path[i.path.length - 1]; return `<li><span class="st-t">${esc(T[i.type] || i.type)}</span><div><b>${esc(i.label)}</b>${i.at ? ` <time>${dato(i.at)}</time>` : ""}
      <small>${esc(p.why)}${i.distance > 1 ? ` (via ${esc(p.via)})` : ""}. Kilde: ${esc(i.source)}.${i.certainty === "inferred" ? " Antagelse, ikke bekræftet." : ""}</small></div>${p.certainty === "inferred" ? `<button type="button" class="btn ghost sm" data-stab="skil" data-link="${esc(p.link)}" title="${esc(S.inferred || "")}">Hører ikke til</button>` : ""}</li>`; }).join("")}</ul>` : `<p class="st-tom">Der er ikke noget, der hænger sammen med det.</p>`}
    ${c.others?.length ? `<p class="st-n">Mente du ${c.others.map((o) => `<button type="button" class="st-link" data-stab="node" data-node="${esc(o.id)}">${esc(o.label)}</button>`).join(", ")}?</p>` : ""}${mangler(c.missing)}</div>`;
}

// ---------------- Økonomi og rapport ----------------
export function oekonomiHtml(o) {
  const p = o.privat, sum = (xs) => xs.reduce((s, b) => s + b.beloeb, 0);
  const li = (xs) => `<ul class="st-p">${xs.map((b) => `<li><span>${esc(b.kreditor)}<small>${dato(b.forfald)}</small></span><b>${kr(b.beloeb)}</b></li>`).join("")}</ul>`;
  const b = o.bank;
  return `<div class="st">${b ? `<dl class="st-tal"><div><dt>Saldo</dt><dd>${kr(b.saldo)}</dd></div><div${b.efter_regninger < 0 ? ' class="hot"' : ""}><dt>Efter regninger</dt><dd>${kr(b.efter_regninger)}</dd></div><div><dt>Ud denne måned</dt><dd>${kr(b.ud)}</dd></div></dl><p class="st-n">Ind denne måned: ${kr(b.ind)}. “Efter regninger” er saldoen minus de regninger, Jarvis kender de næste 30 dage.</p>
      ${b.usaedvanlige.length ? `<h3>Usædvanligt</h3><ul class="st-p">${b.usaedvanlige.map((x) => `<li><span>${esc(x.hvem)}<small>${dato(x.dato)}. Større end normalt, og et nyt sted</small></span><b>${kr(x.beloeb)}</b></li>`).join("")}</ul>` : ""}
      ${b.faste.length ? `<h3>Faste betalinger i banken</h3><ul class="st-p">${b.faste.map((s) => `<li><span>${esc(s.kreditor)}<small>Hver ${esc(s.hver)}</small></span><b>${kr(s.beloeb)}</b></li>`).join("")}</ul>` : ""}<h3>Regninger</h3>` : ""}<dl class="st-tal"><div${p.forfaldne.length ? ' class="hot"' : ""}><dt>Forfaldne</dt><dd>${kr(sum(p.forfaldne))}</dd></div><div><dt>Næste 30 dage</dt><dd>${kr(sum(p.naeste_30_dage))}</dd></div><div><dt>Fast om måneden</dt><dd>${kr(p.faste_pr_maaned)}</dd></div></dl>
    ${saldoHtml(o)}
    ${p.forfaldne.length ? `<h3>Forfaldne</h3>${li(p.forfaldne)}` : ""}${p.naeste_30_dage.length ? `<h3>Næste 30 dage</h3>${li(p.naeste_30_dage)}` : ""}
    ${p.faste.length ? `<h3>Faste betalinger</h3><ul class="st-p">${p.faste.map((s) => `<li><span>${esc(s.kreditor)}<small>Hver ${esc(s.hver)}. Næste cirka ${dato(s.naeste)}, en forudsigelse</small></span><b>${kr(s.beloeb)}</b></li>`).join("")}</ul>` : ""}
    ${o.budget_navne ? `<h3>Forbrug denne måned</h3>${o.kategorier?.length ? `<ul class="st-p st-bud">${o.kategorier.map((c) => `<li class="${c.tone === "over" ? "hot" : c.tone === "taet" ? "warm" : ""}"><span>${esc(c.navn)}<small>${c.graense ? `Grænse ${kr(c.graense)}${c.tone === "over" ? ", overskredet" : ""}` : "Ingen grænse"}${c.takt ? `<br>Ender på cirka ${kr(c.takt)}, en forudsigelse` : ""}</small></span><b>${kr(c.brugt)}</b>${c.graense ? `<progress max="${+c.graense}" value="${Math.min(+c.brugt, +c.graense)}"></progress>` : ""}</li>`).join("")}</ul>` : `<p class="st-n">Intet forbrug registreret endnu.</p>`}
      <p class="st-n">${o.budget_kilde === "bank" ? "Fra bankens posteringer." : "Kun betalte regninger. Forbind banken for at få alt med."}</p><details class="st-ret"><summary>Ret budgettet</summary><form id="stBud" class="st-budf">${o.budget_navne.map((n) => `<label>${esc(n)}<input type="number" inputmode="numeric" min="0" step="50" name="${esc(n)}" value="${o.budget?.[n] || ""}" placeholder="kr. om måneden"/></label>`).join("")}<button class="btn sm" type="submit">Gem</button></form></details>` : ""}
    <h3>De næste måneder</h3><table class="st-m"><thead><tr><th>Måned</th><th>Registreret</th><th>Forventet</th></tr></thead><tbody>${o.prognose.map((f) => `<tr><td>${esc(new Date(f.maaned + "-15T12:00").toLocaleDateString("da-DK", { month: "long" }))}</td><td>${kr(f.registreret)}</td><td>${kr(f.forventet)}</td></tr>`).join("")}</tbody></table>
    ${o.firma ? `<h3>Firma denne måned</h3><ul class="st-p"><li><span>Faktureret, inkl. moms</span><b>${kr(o.firma.faktureret)}</b></li><li><span>Til gode i alt, inkl. moms</span><b>${kr(o.firma.tilgode)}</b></li><li><span>Udgifter</span><b>${kr(o.firma.udgifter)}</b></li></ul>` : ""}
    ${o.mangler.map((m) => `<p class="st-n">${esc(m)}${/ingen bank/.test(m) ? ` <button type="button" class="st-link" data-stab="aabn" data-go="forbind">Forbind banken</button>` : ""}</p>`).join("")}<p class="st-n">Jarvis betaler aldrig noget.</p></div>`;
}
export const oekonomiTekst = (o) => `${o.bank ? `Saldo: ${kr(o.bank.saldo)}. ` : ""}Forfaldne regninger: ${kr(o.privat.forfaldne.reduce((s, b) => s + b.beloeb, 0))}. Næste 30 dage: ${kr(o.privat.naeste_30_dage.reduce((s, b) => s + b.beloeb, 0))}. Faste betalinger: cirka ${kr(o.privat.faste_pr_maaned)} om måneden.`;
export function rapportHtml(r) {
  return `<div class="st"><h3>${esc(r.title)}</h3>${r.top.length ? `<ol class="st-top">${r.top.map((t) => `<li><b>${esc(t.title)}</b><small>${esc(t.advice)}</small></li>`).join("")}</ol>` : ""}
    ${r.sections.map((s) => `<h4>${esc(s.title)}</h4><ul class="st-e">${s.items.map((i) => `<li>${esc(i)}</li>`).join("")}${s.more ? `<li>og ${s.more} til</li>` : ""}</ul>`).join("") || `<p class="st-tom">Der er ikke noget at melde.</p>`}${mangler(r.missing)}</div>`;
}

// ---------------- Plan ----------------
const kl = (v) => new Date(v).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
const ugedag = (v) => { const s = D(v).toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" }); return s[0].toUpperCase() + s.slice(1); };
/** Planen: opgaver, der kan vælges fra, mellem de aftaler, der står fast. */
export function planHtml(p, { kort = false } = {}) {
  const alt = [...p.blocks.map((b) => ({ ...b, ny: true })), ...p.events].sort((a, b) => Date.parse(a.start) - Date.parse(b.start)), dage = [...new Set(alt.map((x) => new Date(x.start).toDateString()))];
  return `<div class="st" data-plan>${alt.length ? dage.map((d) => `<h3>${esc(ugedag(new Date(d)))}</h3><ul class="st-pl">${alt.filter((x) => new Date(x.start).toDateString() === d).map((x) => (x.ny
    ? `<li class="ny"><label><input type="checkbox" checked data-blok data-id="${esc(x.id)}" data-titel="${esc(x.title)}" data-fra="${esc(x.start)}" data-til="${esc(x.end)}"/><time>${kl(x.start)}–${kl(x.end)}</time><span><b>${esc(x.title)}${x.parts > 1 ? ` (${x.part} af ${x.parts})` : ""}</b><small${x.late ? ' class="st-nu"' : ""}>${esc(x.why)}${x.late ? ". Kan først nås efter fristen" : ""}${x.guess ? (x.basis === "lignende" ? ". Tiden er, som lignende opgaver plejer" : ". Varigheden er et skøn") : ""}</small></span></label>${x.minutes && x.part === 1 && !kort ? `<select data-min data-id="${esc(x.id)}" aria-label="Hvor lang tid tager ${esc(x.title)}?">${[...new Set([15, 30, 45, 60, 90, 120, 180, 240, 360, 480, +x.minutes])].sort((a, b) => a - b).map((n) => `<option value="${n}"${n === +x.minutes ? " selected" : ""}>${n < 60 ? `${n} min` : `${String(n / 60 % 1 ? (n / 60).toFixed(1) : n / 60).replace(".", ",")} t`}</option>`).join("")}</select>` : ""}</li>`
    : `<li><i aria-hidden="true"></i><time>${kl(x.start)}–${kl(x.end)}</time><span><b>${esc(x.title)}</b><small>Aftale${x.location ? `, ${esc(x.location)}` : ""}</small></span></li>`)).join("")}</ul>`).join("") : `<p class="st-tom">Der er ingen opgaver at lægge ind.</p>`}
    ${p.unplaced.length ? `<h3>Ikke plads til</h3><ul class="st-e">${p.unplaced.slice(0, 8).map((u) => `<li>${esc(u.title)}<small>${esc(u.why)}. Mangler ${+u.minutes} min.${u.late ? " Fristen ryger, hvis intet andet flyttes." : ""}</small></li>`).join("")}</ul>` : ""}
    ${p.booked?.length ? `<p class="st-n">Står allerede i kalenderen: ${esc(p.booked.map((b) => b.title).join(", "))}.</p>` : ""}${p.blocks.length ? `<div class="st-a"><button class="btn sm" type="button" data-stab="kalender">Læg i kalenderen</button><button class="btn sub sm" type="button" data-stab="laes" data-hvad="plan">Læs op</button>${kort ? "" : `<button class="btn sub sm" type="button" data-stab="omlaeg">Lav den om uden det fravalgte</button>`}</div><p class="st-n">Aftaler, der allerede står der, bliver ikke rørt.</p>` : ""}${mangler(p.missing)}
    ${!kort && p.timeline?.length ? `<h3>De næste to uger</h3><ul class="st-j">${p.timeline.map((t) => `<li><button type="button" data-stab="aabn" data-go="${esc(t.go)}"><b>${esc(t.title)}</b><small>${esc(t.kind)}, ${dato(t.date)}${t.time ? ` kl. ${esc(t.time)}` : ""}${t.sub ? `, ${esc(t.sub)}` : ""}</small></button></li>`).join("")}</ul>` : ""}</div>`;
}
export const planTekst = (p) => (p.blocks.length ? `${p.blocks.slice(0, 5).map((b) => `Klokken ${kl(b.start)}: ${b.title}.`).join(" ")}${p.unplaced.length ? ` Der er ikke plads til ${flere(p.unplaced.length, "ting", "ting")}.` : ""}` : "Der er ingen opgaver at lægge ind.");

// ---------------- Færdigheder ----------------
const STATUS = { draft: "Kladde", tested: "Prøvet", active: "Slået til", paused: "På pause" };
const RUN = { running: "I gang", ok: "Lykkedes", failed: "Mislykkedes", offered: "Venter på dit svar", skipped: "Sprunget over" };
export function definitionHtml(d, starter = "") {
  return `${starter ? `<p>${esc(starter)}</p>` : ""}<ol class="st-e">${d.trin.map((t) => `<li>${esc(t)}</li>`).join("")}</ol><p class="st-n">${d.vaerktoejer.length ? `Må kun bruge: ${esc(d.vaerktoejer.join(", "))}.` : "Bruger ingen værktøjer."}${d.fortryd ? ` Fortryd: ${esc(d.fortryd)}` : ""}</p>`;
}
export function udkastHtml(u) {
  return `<div class="st" data-udkast="${esc(JSON.stringify(u))}"><h3>${esc(u.navn)}</h3><p>${esc(u.beskrivelse)}</p>${definitionHtml(u.definition)}${u.mangler ? `<p class="st-ask">${esc(u.mangler)}</p>` : ""}
    <div class="st-a"><button class="btn sm" type="button" data-stab="gem">Gem færdigheden</button></div><p class="st-n">Den gør ikke noget, før du har prøvet den og slået den til.</p></div>`;
}
export function faerdighedHtml(s) {
  const t = s.tal || {}, on = s.status === "active";
  return `<details class="st-r t-${on ? "cool" : "off"}" data-sid="${+s.id}"><summary><i aria-hidden="true"></i><span><b>${esc(s.navn)}</b><small>${STATUS[s.status]}. Version ${+s.version}${t.antal ? `. ${t.lykkedes} af ${t.antal} lykkedes` : ""}</small></span></summary><div class="st-b">
    <p>${esc(s.beskrivelse)}</p>${definitionHtml(s.definition, s.starter + ".")}
    ${s.koersler?.length ? `<p class="st-k">Seneste kørsler</p><ul class="st-e">${s.koersler.slice(0, 5).map((r) => `<li>${tid(r.created_at)}: ${r.test ? "prøve, " : ""}${(RUN[r.status] || r.status).toLowerCase()}${r.reasons?.length ? ` <small>${esc(r.reasons.join(". "))}</small>` : ""}</li>`).join("")}</ul>` : ""}
    <div class="st-a">${on ? `<button class="btn sm" type="button" data-stab="koer">Kør nu</button><button class="btn sub sm" type="button" data-stab="pause">Pause</button>` : s.proevet ? `<button class="btn sm" type="button" data-stab="til">Slå til</button><button class="btn sub sm" type="button" data-stab="proev">Prøv igen</button>` : `<button class="btn sm" type="button" data-stab="proev">Prøv</button>`}
      <button class="btn sub sm" type="button" data-stab="ret">Ret</button><button class="btn ghost sm" type="button" data-stab="slet">Slet</button></div>
    ${on && s.definition.naar?.haendelse !== "manuel" ? `<label class="st-check"><input type="checkbox" data-stab-auto${s.auto ? " checked" : ""}${s.kan_auto ? "" : " disabled"}/> Kør selv, når det sker${s.kan_auto ? "" : `<small>${esc(s.hvorfor_ikke_auto)}</small>`}</label>` : ""}
    ${!s.proevet ? `<p class="st-n">I en prøve venter alt, der gemmes eller sendes, på dit ja.</p>` : ""}</div></details>`;
}

// ---------------- Regler ----------------
export function reglerHtml(o) {
  const q = o.quiet || {};
  return `<div class="st"><fieldset><legend>Hvor meget må Jarvis selv</legend>${o.levels.map((l) => `<label class="st-lv"><input type="radio" name="stLv" value="${+l.id}"${l.id === o.level ? " checked" : ""}/><span><b>${esc(l.navn)}</b><small>${esc(l.tekst)}</small></span></label>`).join("")}</fieldset>
    <h3>Det her ligger fast</h3><ul class="st-e">${o.fixed.map((f) => `<li><b>${esc(f.navn)}</b><small>${esc(f.tekst)}</small></li>`).join("")}</ul>
    ${o.hours ? `<fieldset><legend>Din dag</legend><div class="st-tid"><label>Fra<input type="time" id="stDagFra" value="${esc(o.hours.from)}"/></label><label>Til<input type="time" id="stDagTil" value="${esc(o.hours.to)}"/></label></div><label class="st-check"><input type="checkbox" id="stWe"${o.hours.weekend ? " checked" : ""}/> Læg også opgaver i weekenden</label></fieldset>
    <fieldset><legend>Køretid</legend><form id="stBase" class="st-soeg"><input name="base" maxlength="160" autocomplete="street-address" aria-label="Hvor kører du fra?" placeholder="Vej, nummer og by" value="${esc(o.base || "")}"/><button class="btn sm" type="submit">Gem</button></form><p class="st-n">Skriv, hvor du kører fra, så regner planen med den rigtige tid til dine aftaler. Så bliver adresserne fra din kalender slået op hos en korttjeneste. Lad feltet stå tomt for at slå det fra. Uden adresse regnes med en halv time.</p></fieldset>` : ""}
    <h3>Det, Jarvis har lært</h3><p class="st-n">${o.hidden?.length ? `${flere(o.hidden.length, "slags anbefaling er", "slags anbefalinger er")} skjult, fordi du har sagt nej tak igen og igen.` : "Siger du nej tak til den samme slags mange gange, kommer den længere ned. Det, der haster, bliver ikke skjult."}</p><button class="btn sub sm" type="button" data-stab="glem">Glem mine svar, og begynd forfra</button>
    <fieldset><legend>Stilletid</legend><label class="st-check"><input type="checkbox" id="stQ"${q.on ? " checked" : ""}/> Vent med beskeder om natten</label>
      <div class="st-tid"><label>Fra<input type="time" id="stFra" value="${esc(q.from)}"/></label><label>Til<input type="time" id="stTil" value="${esc(q.to)}"/></label></div>
      <p class="st-n">Opgaver og aftaler med klokkeslæt ringer stadig. Det andet kommer, når stilletiden er slut.</p></fieldset></div>`;
}
