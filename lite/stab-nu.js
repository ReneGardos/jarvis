// Stabschefen, tredje del: lige nu, sager, saldoen fremad, og det du venter på fra andre. Rene funktioner. Knapperne ligger i stab-ui.js.
import { esc, uid } from "./core.js";

const D = (v) => new Date(String(v).length <= 10 ? `${v}T12:00` : v);
const kr = (n) => `${Math.round(+n || 0).toLocaleString("da-DK")} kr.`;
const dag = (v) => D(v).toLocaleDateString("da-DK", { day: "numeric", month: "short" }).replace(/\.$/, "");
const kl = (v) => new Date(v).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
const iso = (d) => d.toLocaleDateString("sv-SE");
export const varighed = (n) => { const h = Math.floor(n / 60), m = Math.round(n % 60); return [h ? `${h} t` : "", m || !h ? `${m} min` : ""].filter(Boolean).join(" "); };

// ---------------- Sætninger ----------------
const TAL = { "et kvarter": 15, "en halv time": 30, "halv time": 30, "tre kvarter": 45, "en time": 60, "halvanden time": 90, "to timer": 120 };
const UGE = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];
/** "fredag", "i morgen", "om 3 dage", "5/1", "2027-01-05" → "ÅÅÅÅ-MM-DD" eller "". Altid fremad. */
export function tolkDato(t, now = new Date()) {
  const s = String(t || "").toLowerCase().replace(/^(?:på|den|senest|inden|til)\s+/, "").trim(), d = new Date(now); d.setHours(12, 0, 0, 0);
  if (!s) return ""; if (/^\d{4}-\d\d-\d\d$/.test(s)) return isNaN(D(s)) ? "" : s;
  if (s === "i dag") return iso(d); if (s === "i morgen") { d.setDate(d.getDate() + 1); return iso(d); }
  let m = /^om (\d+|en|et|to|tre) (dage?|uger?)$/.exec(s); if (m) { d.setDate(d.getDate() + (({ en: 1, et: 1, to: 2, tre: 3 })[m[1]] || +m[1]) * (m[2][0] === "u" ? 7 : 1)); return iso(d); }
  const u = UGE.indexOf(s.replace(/^(?:næste|på) /, "")); if (u >= 0) { d.setDate(d.getDate() + (((u - d.getDay() + 7) % 7) || 7)); return iso(d); }
  m = /^(\d{1,2})[/.](\d{1,2})\.?(?:[/. -](\d{4}))?$/.exec(s); if (!m || +m[2] > 12 || +m[2] < 1) return "";
  const x = new Date(m[3] ? +m[3] : d.getFullYear(), +m[2] - 1, +m[1], 12); if (x.getDate() !== +m[1]) return ""; if (!m[3] && x < d && iso(x) !== iso(d)) x.setFullYear(x.getFullYear() + 1);
  return iso(x);
}
const NAAR = "(i dag|i morgen|om \\w+ (?:dage?|uger?)|(?:på |næste )?(?:man|tirs|ons|tors|fre|lør|søn)dag|(?:den )?\\d{1,2}[/.]\\d{1,2}\\.?(?:[/. -]\\d{4})?)";
const RAAD = new RegExp(`^har jeg råd til (.*?)(\\d[\\d.]*(?:,\\d{1,2})?)\\s*(kr\\.?|kroner)?(?:\\s+${NAAR})?$`, "i");
const VENT = new RegExp(`^jeg (?:venter(?: stadig)?|afventer) (?:på )?svar fra (.{2,60}?)(?:\\s+(?:om|på|vedrørende|ang\\.?)\\s+(.{2,140}?))?(?:,?\\s+(?:senest|inden|og følger op|følg op)\\s+${NAAR})?$`, "i");
/** t = sætningen med små bogstaver, uden "Jarvis" og tegn til sidst. raw = som den blev skrevet. */
export function vilNu(t, raw) {
  if (/^(?:hvad (?:skal|bør|kan) jeg (?:gøre|lave|tage fat på|gå i gang med)(?: lige)? nu|hvad er (?:det )?(?:vigtigste|næste skridt|næste)(?: lige)?(?: nu)?|hvad nu)$/.test(t)) return { tool: "stab_nu" };
  let m = /^jeg har (?:kun |lige )?(?:(\d{1,3}) ?(min(?:utter)?|timer?)|(et kvarter|en halv time|tre kvarter|en time|halvanden time|to timer))(?: (?:nu|fri|ledig|til overs|til rådighed))?(?:,? hvad (?:kan|skal) jeg (?:nå|lave|gøre))?$/.exec(t);
  if (m) return { tool: "stab_nu", minutter: m[3] ? TAL[m[3]] : +m[1] * (m[2][0] === "t" ? 60 : 1) };
  if (/^(?:jeg er bagud(?: i dag)?|jeg når det ikke(?: i dag)?|læg (?:min )?dag(?:en)? om|lav (?:min )?(?:plan|dag)(?:en)? om)$/.test(t)) return { tool: "stab_plan", dage: 1 };
  if (/^(?:luk|afslut|rund) (?:min )?(?:arbejds)?dag(?:en)?(?: af)?$|^hvad (?:nåede|fik) jeg (?:lavet |nået )?i dag$/.test(t)) return { tool: "stab_luk" };
  if (/^(?:få|hvordan får jeg) (?:min )?uge(?:n)? til at (?:gå op|hænge sammen)$/.test(t)) return { tool: "stab_nu" };
  m = RAAD.exec(t); if (m && (m[3] || m[2].replace(/\D/g, "").length >= 3)) { const b = +m[2].replace(/\./g, "").replace(",", "."); if (b > 0) return { tool: "stab_raad", beloeb: b, dato: tolkDato(m[4]) }; }
  if (/^(?:hvad|hvem) venter jeg på$/.test(t)) return { tool: "stab_venter" };
  m = VENT.exec(String(raw || t).trim().replace(/^\s*(?:hej\s+)?jarvis[,:]?\s+/i, "").replace(/[.!?]+\s*$/, "")); if (m) return { tool: "stab_venter", hvem: m[1].trim(), om: (m[2] || "").trim(), dato: tolkDato(m[3]) };
  return null;
}

// ---------------- Lige nu ----------------
/** Serverens svar minus det, der lige er klaret eller lagt til side på telefonen. */
export function friskNu(v, tasks = [], fra = new Set()) {
  const klar = new Set(tasks.filter((t) => t.done).map((t) => String(t.id))), xs = [v.best, ...(v.others || [])].filter((x) => x && !(x.type === "opgave" && klar.has(String(x.id))) && !fra.has(`${x.type}:${x.id}`));
  return { ...v, best: xs[0] || null, others: xs.slice(1), text: v.best && !xs.length ? "Der er ikke mere lige nu." : v.text };
}
/** Uret på den opgave, der er i gang: "12 min af 45", og når tiden er gået, hvor meget den er over. */
export function ur(startet, minutter, nu = Date.now()) { const g = Math.max(0, Math.floor((nu - startet) / 60000)); return !minutter ? varighed(g) : g <= minutter ? `${varighed(g)} af ${varighed(minutter)}` : `${varighed(g - minutter)} over tiden`; }
const tidsnote = (x) => `${varighed(x.minutes)}${x.basis === "skoen" ? ", et skøn" : x.basis === "lignende" ? ", som lignende opgaver plejer" : ""}`;
export function nuHtml(v, tasks = []) {
  const b = v.best, t = b?.type === "opgave" ? tasks.find((x) => String(x.id) === String(b.id)) : null, i = t?.startet;
  const til = v.until ? `Du har ${varighed(v.window)}, til ${v.until.travel ? "du skal af sted til " : ""}“${esc(v.until.title)}” kl. ${kl(v.until.start)}.` : "";
  return `<div class="st-nuk" data-nu><p class="st-hl">${esc(v.headline || "")}${til ? ` ${til}` : ""}</p>
    ${b ? `<div class="st-best" data-type="${esc(b.type)}" data-id="${esc(b.id)}"><p class="st-k">${i ? `I gang: <span data-ur="${+i}" data-af="${+b.minutes}">${ur(i, b.minutes)}</span>` : "Bedste næste skridt"}</p><h3>${esc(b.title)}</h3><p class="st-n">${tidsnote(b)}. ${esc((b.why || []).join(". "))}${b.why?.length ? "." : ""}</p>
      <div class="st-a">${b.type === "opgave" ? (i ? `<button class="btn" type="button" data-stab="nuklar">Klaret</button><button class="btn sub" type="button" data-stab="nustop">Stop</button>` : `<button class="btn" type="button" data-stab="nustart">Start</button><button class="btn sub" type="button" data-stab="nuklar">Klaret</button>`) : `<button class="btn" type="button" data-stab="nuvis">Se den</button>`}${i ? "" : `<button class="btn ghost" type="button" data-stab="nuandet">Noget andet</button>`}</div></div>`
      : `<p class="st-rolig">${esc(v.text)}</p>`}
    <div class="st-tidv" role="group" aria-label="Hvor lang tid har du?"><span>Har du tid?</span>${[10, 30, 60].map((n) => `<button type="button" class="btn sub sm" data-stab="nutid" data-min="${n}">${n} min</button>`).join("")}<button type="button" class="btn ghost sm" data-stab="laes" data-hvad="dag">Læs op</button></div>
    ${v.fix?.moves?.length ? `<div class="st-fix"><p>${v.fix.solved ? "Så går ugen op:" : "Det her hjælper på ugen:"}</p><ul class="st-e">${v.fix.moves.map((m) => `<li>Flyt ${esc(m.title)} til ${dagnavn(m.to)}</li>`).join("")}</ul><button class="btn sub sm" type="button" data-stab="nufix">Flyt ${v.fix.moves.length === 1 ? "den" : `de ${v.fix.moves.length}`}</button></div>` : ""}
    ${v.load?.length ? ugeHtml(v) : ""}${v.evening ? `<button class="btn sub sm" type="button" data-stab="nuluk">Luk dagen</button>` : ""}</div>`;
}
export const nuTekst = (v) => [v.headline, v.best ? `${v.best.title}. ${(v.best.why || [])[0] || ""}`.trim().replace(/([^.])$/, "$1.") : v.text].filter(Boolean).join(" ");
/** Ugen: arbejdet med frist mod den ledige tid, dag for dag. Tallene står ved siden af, så farven ikke bærer det alene. */
export function ugeHtml(v) {
  const max = Math.max(60, ...v.load.map((d) => Math.max(d.free, d.due))), s = v.short;
  return `<details class="st-ret st-uge"><summary>${s ? `Det går ikke op: ${varighed(s.minutes)} for lidt inden ${dag(s.date)}. Se ugen` : "Ugen går op. Se den"}</summary><ul>${v.load.map((d) => `<li class="${d.due > d.free ? "for" : ""}"><span>${UGE[D(d.date).getDay()].slice(0, 3)} ${D(d.date).getDate()}.</span><i style="--l:${(d.free / max * 100).toFixed(1)}%;--b:${(d.due / max * 100).toFixed(1)}%" aria-hidden="true"></i><small>${d.due ? `${varighed(d.due)} med frist` : "Ingen frister"}, ${varighed(d.free)} ledig</small></li>`).join("")}</ul></details>`;
}

const dagnavn = (d) => D(d).toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" });
/** Luk dagen: det klarede, og resten med en dag, hvor der er plads. Hver ting kan vælges fra. */
export function lukHtml(c, tasks = []) {
  const klar = new Set(tasks.filter((t) => t.done).map((t) => String(t.id))), left = c.left.filter((x) => !klar.has(String(x.id)));
  return `<div class="st-nuk" data-luk><h3>Luk dagen</h3><p class="st-hl">${c.done.length ? `Du klarede ${c.done.length} ${c.done.length === 1 ? "ting" : "ting"}${c.minutes ? ` og brugte ${varighed(c.minutes)} på det, du tog tid på` : ""}.` : "Der er ikke sat hak ved noget i dag."}</p>
    ${c.done.length ? `<ul class="st-e">${c.done.slice(0, 12).map((x) => `<li>${esc(x.title)}${x.minutes ? ` <small>${varighed(x.minutes)}</small>` : ""}</li>`).join("")}</ul>` : ""}
    ${left.length ? `<h4>Det, der ikke blev nået</h4><ul class="st-luk">${left.map((x) => `<li><label><input type="checkbox" checked data-flyt="${esc(x.id)}"/><span><b>${esc(x.title)}</b><small>${x.room ? `Der er plads ${dagnavn(x.to)}` : "Ugen er fuld. Flyttes til i morgen"}</small></span></label><input type="date" value="${esc(x.to)}" aria-label="Ny dato til ${esc(x.title)}"/></li>`).join("")}</ul><div class="st-a"><button class="btn sm" type="button" data-stab="nuflyt">Flyt det valgte</button></div>` : `<p class="st-n">Intet med frist ligger tilbage.</p>`}
    ${c.first ? `<p class="st-n">I morgen begynder med ${esc(c.first.title)} kl. ${kl(c.first.start)}.</p>` : ""}${c.missing?.length ? `<p class="st-n">Kalenderen svarede ikke, så datoerne er uden dine aftaler.</p>` : ""}</div>`;
}
export const lukTekst = (c) => `Du klarede ${c.done.length} ting i dag. ${c.left.length ? `${c.left.length} blev ikke nået, og jeg har fundet en dag til ${c.left.length === 1 ? "den" : "dem"}.` : "Intet med frist ligger tilbage."}${c.first ? ` I morgen begynder med ${c.first.title}.` : ""}`;
/** Giv opgaver nye datoer. En frist med klokkeslæt beholder sin form. → det gamle, så det kan fortrydes. */
export function flytTil(tasks, moves, now = Date.now()) {
  const foer = [];
  for (const m of moves) { const t = tasks.find((x) => String(x.id) === String(m.id)); if (!t || !/^\d{4}-\d\d-\d\d$/.test(m.to || "")) continue;
    foer.push([t, t.due]); t.due = String(t.due || "").length > 10 ? new Date(`${m.to}T${new Date(t.due).toTimeString().slice(0, 5)}`).toISOString() : m.to; t.updatedAt = now; }
  return foer;
}
/** Det, agenterne arbejder på og har klaret. Tegnes for sig, så det kan følge med, mens resten står stille. */
const JOB = { queued: "I kø", running: "Arbejder", reviewing: "Kontrollerer", retrying: "Prøver igen", waiting_steps: "Arbejder", waiting_approval: "Venter på dit ja", paused: "På pause" };
export function arbejdeHtml(o) {
  const arb = o.working || [], klar = o.done || [];
  return `${arb.length ? `<section><h3>Jarvis arbejder på</h3><ul class="st-j">${arb.map((j) => `<li><button type="button" data-stab="aabn" data-go="${j.status === "waiting_approval" ? "agents" : "live"}"><b>${esc(j.goal)}</b><small>${JOB[j.status] || esc(j.status)}${j.steps ? `. ${+j.steps_done} af ${+j.steps} trin` : ""}</small>${j.steps ? `<progress max="${+j.steps}" value="${+j.steps_done}"></progress>` : ""}</button></li>`).join("")}</ul></section>` : ""}
    ${klar.length ? `<section><h3>Klaret det seneste døgn</h3>${klar.map((j) => `<details class="st-r t-off" data-job="${+j.id}"><summary><i aria-hidden="true"></i><span><b>${esc(j.goal)}</b><small>${new Date(j.finished_at).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</small></span></summary><div class="st-b"><p>${j.answer ? `${esc(j.answer)}${j.answer.length >= 400 ? " …" : ""}` : "Der er ikke skrevet et svar."}</p><div class="st-a"><button class="btn sub sm" type="button" data-stab="aabn" data-go="live">Se det hele</button></div></div></details>`).join("")}</section>` : ""}`;
}

// ---------------- Sager ----------------
/** Fordel anbefalingerne på sager og løse. Hver anbefaling vises kun ét sted. */
export function delOp(o) {
  const recs = o.recommendations || [], by = new Map(recs.map((r) => [r.id, r])), brugt = new Set();
  const sager = (o.cases || []).map((c) => ({ ...c, recs: c.ids.map((i) => by.get(i)).filter(Boolean) })).filter((c) => c.recs.length > 1); sager.forEach((c) => c.recs.forEach((r) => brugt.add(r.id)));
  return { sager, loese: recs.filter((r) => !brugt.has(r.id)) };
}
export function sagHtml(c, kort) {
  const job = c.recs.filter((r) => r.action?.type === "job");
  return `<section class="st-sag" data-sag><h3>${esc(c.label)} <small>${c.recs.length} ting hører sammen</small></h3>${job.length > 1 ? `<p class="st-alt"><button class="btn sm" type="button" data-stab="sag" data-ids="${job.map((r) => +r.id).join(",")}">Løs det samlet</button><small>Ét udkast, der dækker ${job.length} af dem. Der bliver ikke sendt noget.</small></p>` : ""}<div class="st-l">${c.recs.map((r) => kort(r)).join("")}</div></section>`;
}

// ---------------- Saldoen fremad ----------------
const W = 640, H = 260, V = 8, T = 18, N = 26;
/** Kurven: én linje, nul-linjen hvis den er i spil, og det laveste punkt med tal. Tallene for hver dag kan læses med finger, mus og piletaster, og posterne står i en liste under. */
export function saldoHtml(o) {
  const f = o.flow, form = `<form id="stSaldo" class="st-soeg"><input name="saldo" type="number" step="1" inputmode="decimal" aria-label="Saldo i dag" placeholder="Saldo i dag, kr." required/><button class="btn sm" type="submit">Gem</button></form>`;
  if (!f) return `<h3>Pengene fremad</h3><p class="st-n">Skriv din saldo, så viser jeg, om der er penge til de regninger, jeg kender. Eller forbind banken, så sker det af sig selv.</p>${form}`;
  const ys = f.dage.map((d) => d.saldo), lo = Math.min(0, ...ys), hi = Math.max(0, ...ys), sp = hi - lo || 1, x = (n) => V + n / Math.max(1, ys.length - 1) * (W - 2 * V), y = (v) => T + (hi - v) / sp * (H - T - N);
  const p = ys.map((v, n) => (n ? `H${x(n).toFixed(1)}V${y(v).toFixed(1)}` : `M${x(0).toFixed(1)} ${y(v).toFixed(1)}`)).join(""), li = f.dage.findIndex((d) => d.dato === f.lavest.dato), lx = x(li), minus = f.lavest.saldo < 0;
  const anker = lx < 90 ? "start" : lx > W - 90 ? "end" : "middle", ly = y(f.lavest.saldo) > H - N - 22 ? y(f.lavest.saldo) - 10 : y(f.lavest.saldo) + 20;
  return `<h3>Pengene fremad</h3><p class="st-hl${minus ? " st-minus" : ""}">${minus ? `Du kommer til at mangle ${kr(-f.lavest.saldo)} omkring ${dag(f.lavest.dato)}.` : `Det laveste, saldoen kommer ned på, er ${kr(f.lavest.saldo)} omkring ${dag(f.lavest.dato)}.`}</p>
    <figure class="st-kurve" tabindex="0" role="img" aria-label="Saldo de næste ${f.dage.length - 1} dage. Lavest ${kr(f.lavest.saldo)} den ${dag(f.lavest.dato)}. Brug piletasterne for at se hver dag." data-kurve="${esc(JSON.stringify(f.dage.map((d) => [d.dato, d.saldo])))}"><svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><line class="nul" x1="${V}" x2="${W - V}" y1="${y(0)}" y2="${y(0)}"/><path d="${p}"/><line class="sigte" y1="${T}" y2="${H - N}" hidden/><circle cx="${lx}" cy="${y(f.lavest.saldo)}" r="5"/><text x="${lx}" y="${ly}" text-anchor="${anker}">${esc(kr(f.lavest.saldo))}</text><text class="ak" x="${V}" y="${H - 6}">${dag(f.dage[0].dato)}</text><text class="ak" x="${W - V}" y="${H - 6}" text-anchor="end">${dag(f.dage[f.dage.length - 1].dato)}</text></svg><figcaption aria-live="polite">Træk hen over kurven for at se en dag.</figcaption></figure>
    <p class="st-n">En forudsigelse. ${f.kilde === "bank" ? "Saldoen kommer fra banken." : `Du skrev saldoen ${dag(f.fra)}.`}${f.dagligt ? ` Regnet med ${kr(f.dagligt)} om dagen til småting.` : ""} ${esc((f.usikkert || []).join(" "))}</p>
    <details class="st-ret"><summary>Se, hvad der er regnet med</summary><ul class="st-p">${f.poster.slice(0, 40).map((q) => `<li><span>${esc(q.hvem)}<small>${dag(q.dato)}${q.slags === "forventet" ? ", forventet" : ""}</small></span><b>${q.beloeb > 0 ? "+" : "−"}${kr(Math.abs(q.beloeb))}</b></li>`).join("") || `<li><span>Ingen kendte regninger</span></li>`}</ul></details>
    ${f.kilde === "bank" ? "" : `<details class="st-ret"><summary>Ret saldoen</summary>${form}</details>`}
    <h3>Har jeg råd?</h3><form id="stRaad" class="st-soeg st-raad"><input name="beloeb" type="number" min="1" step="1" inputmode="numeric" aria-label="Beløb i kroner" placeholder="Beløb, kr." required/><input name="dato" type="date" aria-label="Hvornår" min="${f.dage[0].dato}" max="${f.dage[f.dage.length - 1].dato}"/><button class="btn sm" type="submit">Regn</button></form><div id="stRaadSvar" aria-live="polite"></div>`;
}
/** Flyt sigtet til en plads mellem 0 og 1 på kurven, og skriv dagen. */
export function sigt(fig, del) {
  const d = JSON.parse(fig.dataset.kurve), n = Math.round(Math.max(0, Math.min(1, del)) * (d.length - 1)), l = fig.querySelector(".sigte"), x = V + n / Math.max(1, d.length - 1) * (W - 2 * V);
  l.removeAttribute("hidden"); l.setAttribute("x1", x); l.setAttribute("x2", x); fig.dataset.n = n; fig.querySelector("figcaption").textContent = `${dag(d[n][0])}: ${kr(d[n][1])}`;
}
export const raadHtml = (r) => `<div class="st"><p class="st-svar ${r.svar === "ikke" ? "hot" : r.svar === "stramt" ? "warm" : ""}">${esc(r.tekst)}</p>${r.usikkert?.length ? `<p class="st-n">${esc(r.usikkert.join(" "))}</p>` : ""}<p class="st-n">Et regnestykke på det, jeg kender. Du bestemmer selv.</p></div>`;

// ---------------- Du venter på ----------------
export function tilfoejVent(l, a, now = new Date()) {
  const hvem = String(a.hvem || "").replace(/\s+/g, " ").trim().slice(0, 80); if (hvem.length < 2) return null;
  const om = String(a.om || "").trim().slice(0, 160), d = new Date(now); d.setDate(d.getDate() + 5);
  const x = { id: uid(), type: "venter", navn: hvem[0].toUpperCase() + hvem.slice(1), om, dato: /^\d{4}-\d\d-\d\d$/.test(a.dato || "") ? a.dato : iso(d), createdAt: +now }; l.push(x); return x;
}
export function venterHtml(l, now = new Date()) {
  const xs = l.filter((x) => x.type === "venter" && !x.done).sort((a, b) => a.dato.localeCompare(b.dato)), i = iso(now);
  return `<h3>Du venter på</h3>${xs.length ? `<ul class="st-c st-fast">${xs.map((x) => `<li><div><b>${esc(x.navn)}</b><small${x.dato <= i ? ' class="st-nu"' : ""}>${x.om ? `${esc(x.om)}. ` : ""}${x.dato <= i ? "Tid til at følge op" : `Følg op ${dag(x.dato)}`}</small></div><button type="button" class="btn sub sm" data-hj="svaret" data-id="${esc(x.id)}">Svaret</button></li>`).join("")}</ul>` : `<p class="st-n">Skriv, hvem du venter på. Så holder jeg øje med deres mail og minder dig om at følge op.</p>`}
    <details class="st-ret"><summary>Tilføj en, du venter på</summary><form class="st-laer" data-nyt="venter"><label>Hvem<input name="hvem" maxlength="80" placeholder="Anna fra Holm"/></label><label>Om hvad<input name="om" maxlength="160" placeholder="Prisen på vinduer"/></label><label>Følg op<input type="date" name="dato"/></label><button class="btn sm" type="submit">Tilføj</button></form></details>`;
}
