// "Din dag": ét prioriteret overblik på tværs af opgaver, kalender, mail, firma, regninger, leads og mål – med næste skridt
// på hver ting. Kun rigtige data og faste regler: ingen AI, intet gættes, og hver ting kan vise, hvor den kommer fra.
// Rene funktioner + HTML. Tilstanden (skjult til i morgen, nyttigt/ikke nyttigt) ligger i settings.dag.
import { esc } from "./core.js";
import { snapshot, waitingItems } from "./waiting.js";
import { goalProgress, localDay } from "./widget-lib.js";
import { agendaDays } from "./hub.js";
import { computeKpis } from "./dash-pro.js";

const kr = (n) => `${Math.round(+n || 0).toLocaleString("da-DK")} kr.`;
const D = (s) => (/^\d{4}-\d{2}-\d{2}/.test(String(s || "")) ? String(s).slice(0, 10) : "");
/** En opgaves frist som lokal dato (frister gemmes både som "2026-12-25" og som fuldt tidspunkt). */
const dueDay = (v) => (String(v || "").length > 10 && !isNaN(new Date(v)) ? localDay(v) : D(v));
const plus = (day, n) => { const [y, m, d] = day.split("-").map(Number); return localDay(new Date(y, m - 1, d + n)); };
const gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const dato = (d) => new Date(D(d) + "T12:00").toLocaleDateString("da-DK", { day: "numeric", month: "long" });
const pæn = (t) => String(t || "").replace(/\b\d{4}-\d\d-\d\d\b/g, dato);
const naar = (n) => (n === 0 ? "i dag" : n === 1 ? "i morgen" : n > 1 ? `om ${n} dage` : n === -1 ? "i går" : `for ${-n} dage siden`);
const kl = (t) => { const m = /^(\d{1,2})[:.](\d{2})/.exec(String(t || "")); return m ? `kl. ${+m[1]}.${m[2]}` : ""; };

export const KINDS = { opgave: "Opgaver", kalender: "Kalender", mail: "Mail", besoeg: "Vagter", ejendom: "Ejendomme", faktura: "Fakturaer", regning: "Regninger", tilbud: "Tilbud", lead: "Leads", agent: "Agenter", alarm: "Kursalarmer", maal: "Mål", raad: "Stabschefen" };
KINDS.forretning = "Forretning";   // egen linje, så den ikke støder sammen med andres nye typer

const RAAD = new Set(["aftale_konflikt", "aftale_transport", "aftale_forbered", "mail_ubesvaret", "regning_dobbelt", "dokument_frist", "faerdighed_klar", "opgave_fejlet", "rejse_mangler", "ansoegning_mangler", "venter_svar", "uge_presset", "saldo_lav", "dokument_aendret"]);

/**
 * Hele dagen. s = appens tilstand, srv = { events, mails, mailItems, approvals } fra serveren (valgfri).
 * mailItems = mail-assistentens vigtige mails (mail-brief.js dayItems) – erstatter den simple "kendt afsender"-regel.
 * → { nu: [...], frem: [...], klaret: [titler], skjult: antal, mindre: [typer] }. Ren funktion.
 */
export function buildDay(s, now = new Date(), srv = {}) {
  const today = localDay(now), out = [], b = s.business || {}, mem = s.settings?.dag || {}, w = mem.vaegt || {};
  const navn = (id) => (b.customers || []).find((c) => c.id === id)?.navn || "kunden";
  const add = (kind, key, score, title, sub, why, act, extra = {}) => out.push({ kind, key: `${kind}:${key}`, score: score + 12 * Math.max(-2, Math.min(2, w[kind] || 0)), title: pæn(title), sub: pæn(sub), why, act, ...extra });

  for (const t of (s.tasks || []).filter((x) => !x.done && x.due)) {
    const n = gap(today, dueDay(t.due)); if (!dueDay(t.due) || n > 7) continue;
    add("opgave", t.id, n < 0 ? 76 + Math.min(8, -n) : n === 0 ? 74 : 40 - n, t.title || "Opgave", n < 0 ? `Skulle være færdig ${naar(n)}` : `Frist ${naar(n)}`, "Din opgaveliste", { label: "Færdig", done: true }, { task: t.id, late: n < 0 });
  }
  const jobs = (b.jobs || []).filter((j) => !["aflyst", "faktureret"].includes(j.status));
  for (const j of jobs.filter((x) => x.status !== "udført" && gap(today, D(x.dato)) >= 0 && gap(today, D(x.dato)) <= 7)) {
    const n = gap(today, D(j.dato)), hvem = (b.employees || []).find((e) => e.id === j.medarbejder)?.navn;
    if (!j.medarbejder && (b.employees || []).length) {
      // Jarvis har fundet en, der ikke har andre vagter den dag – ét tryk sætter vedkommende på (kan fortrydes)
      const fri = (b.employees || []).find((e) => e.id && !jobs.some((o) => o !== j && o.medarbejder === e.id && D(o.dato) === D(j.dato)));
      const fornavn = String(fri?.navn || "").split(" ")[0];
      add("besoeg", j.id, n === 0 ? 92 : n === 1 ? 80 : 42 - n, `Ingen på vagten hos ${navn(j.kunde)}`, `Vagt ${naar(n)}${kl(j.tid) ? ` ${kl(j.tid)}` : ""}${fornavn ? ` · ${fornavn} er fri` : ""}`, "Vagtplanen i Firma",
        fornavn ? { label: `Sæt ${fornavn} på`, assign: { job: j.id, emp: fri.id, navn: fornavn } } : { label: "Sæt en på", go: "firma" }, fornavn ? { alt: { label: "Vælg selv", go: "firma" } } : {});
    }
    else if (n <= 1) add("besoeg", j.id, n === 0 ? 70 : 38, `Vagt hos ${navn(j.kunde)}`, `${naar(n)[0].toUpperCase()}${naar(n).slice(1)}${kl(j.tid) ? ` ${kl(j.tid)}` : ""}${hvem ? ` · ${hvem}` : ""}`, "Vagtplanen i Firma", { label: "Se vagten", go: "firma" }, { rolig: true });
  }
  const klar = jobs.filter((j) => j.status === "udført");
  if (klar.length) add("faktura", "ufaktureret", 62, klar.length === 1 ? `Vagten hos ${navn(klar[0].kunde)} er ikke faktureret` : `${klar.length} udførte vagter er ikke faktureret`, "Arbejdet er lavet, men ikke sendt som faktura", "Vagtplanen i Firma", { label: "Fakturér", go: "firma" });

  for (const x of (s.bills || []).filter((y) => y.status !== "betalt" && D(y.forfald))) {
    const n = gap(today, D(x.forfald)); if (n > 14) continue;
    add("regning", x.id, n < 0 ? 90 : n === 0 ? 88 : n <= 3 ? 72 : 36 - n, `${x.kreditor || "Regning"}: ${kr(x.beloeb)}`, n < 0 ? `Forfaldt ${naar(n)}` : `Skal betales ${naar(n)}`, "Dine regninger", { label: "Se regningen", go: "bills" }, { late: n < 0 });
  }

  const SIDE = { faktura: "company", tilbud: "company", agent: "agents" }, S = { 3: 82, 2: 56, 1: 22 };
  let venter = []; try { venter = waitingItems({ ...snapshot(s), approvals: srv.approvals || [] }, now); } catch { /* uden firma */ }
  // Flere forfaldne fakturaer er ÉN ting at tage sig af
  const forf = venter.filter((i) => i.type === "faktura" && i.vigtig === 3);
  if (forf.length > 1) { venter = venter.filter((i) => !forf.includes(i)); add("faktura", "forfaldne", 82, `${forf.length} fakturaer er forfaldne`, forf.slice(0, 2).map((i) => i.titel.replace(/^Faktura (.*) er forfalden$/, "$1")).join(" · "), "Fakturaer i Firma",
    { label: "Skriv rykkere", ask: `Skriv en kort, venlig rykker til hver af de her forfaldne fakturaer. Vis mig udkastene – send ikke noget:\n${forf.map((i) => `- ${i.titel} (${i.sub})`).join("\n")}` }, { late: true, alt: { label: "Se fakturaerne", go: "company" } }); }
  // Agenternes spørgsmål kan besvares lige her: Godkend eller Afvis. Høj risiko skal ses igennem først – dér er der ikke ét tryk.
  const sag = new Map((srv.approvals || []).map((g) => [`Agenten ${g.agent || "Jarvis"} vil: ${String(g.summary || g.tool || "udføre en handling").slice(0, 90)}`, g]));
  for (const i of venter) {
    const g = i.type === "agent" ? sag.get(i.titel) : null;
    if (g && g.id != null && !(g.risk >= 3)) { add("agent", i.titel, S[i.vigtig] + 12, i.titel, g.reason ? String(g.reason).slice(0, 90) : "Sker først, når du siger ja", "Agenterne venter på dit ja", { label: "Godkend", approve: g.id }, { deny: g.id, alt: { label: "Se detaljerne", go: "agents" } }); continue; }
    const sig = /^send mailen til /.test(i.sig || "") ? i.sig.replace(/^send mailen til /, "vis lead ") : i.sig;   // et tryk her må aldrig sende noget
    add(i.type, i.titel, S[i.vigtig] + (i.type === "agent" ? 12 : 0), i.titel, i.sub || "", i.type === "agent" ? "Agenterne venter på dit ja" : `${KINDS[i.type]} i Jarvis`, sig ? { label: i.type === "lead" ? "Vis leadet" : "Vis", ask: sig } : { label: { agent: "Tag stilling", tilbud: "Se tilbuddet", faktura: "Se fakturaen" }[i.type] || "Åbn", go: SIDE[i.type] || "company" }, { late: i.type === "faktura" && i.vigtig === 3, rolig: i.type === "lead" });
  }

  for (const g of agendaDays(srv.events || [], now).slice(0, 4)) { const n = gap(today, g.key); if (n < 0 || n > 3) continue;
    for (const e of g.items) { const snart = n === 1 && !e.allDay && new Date(e.start) - now < 3 * 3600e3;   // lige efter midnat er stadig "om lidt"
      add("kalender", `${e.id || e.title}:${g.key}`, n === 0 ? (e.now ? 95 : e.allDay ? 58 : 84) : snart ? 84 : 41 - n, e.title || "Aftale", [e.now ? "Lige nu" : n === 0 ? (e.allDay ? "Hele dagen" : `I dag kl. ${e.time}`) : `${g.label}${e.allDay ? "" : ` kl. ${e.time}`}`, e.location].filter(Boolean).join(" · "), e.account ? `Kalender: ${e.account}` : "Din kalender", { label: "Se kalenderen", go: "indbakke" }, { rolig: !e.now }); } }

  const kendt = new Map([...(b.customers || []).map((c) => [c.email || c.mail, c.navn]), ...(s.settings?.leads?.list || []).map((l) => [l.email || l.mail, l.navn])].filter(([m]) => m).map(([m, v]) => [String(m).toLowerCase(), v]));
  if (Array.isArray(srv.mailItems)) {
    // Mail-assistenten har allerede gået alle konti igennem (svar, regninger, frister, sikkerhed, kunder)
    for (const x of srv.mailItems) add("mail", x.key, x.score, x.title, x.sub, x.why,
      { label: x.act === "reply" ? "Svar" : x.act === "bill" ? "Se regningen" : "Læs mailen", go: "mail", mail: x.key, do: x.act }, { rolig: x.score < 75 });
  } else for (const m of (srv.mails || []).filter((x) => x.unread)) { const k = kendt.get(String(m.from || "").toLowerCase()); if (k) add("mail", m.uid || m.subject, 83, `${k} har skrevet`, m.subject || "Uden emne", `Ulæst mail fra ${m.from}`, { label: "Læs mailen", go: "indbakke" }, { rolig: true }); }

  // Stabschefen: kun det, dagen ikke allerede viser (regninger, fakturaer og opgaver står der i forvejen)
  for (const r of (srv.raad || []).filter((x) => RAAD.has(x.kind) && x.priority !== "low").slice(0, 4)) add("raad", r.id, r.priority === "urgent" ? 89 : 66, r.title, r.advice || "", "Stabschefen", { label: "Se hvorfor", go: "stab" });

  for (const c of (s.settings?.customWidgets || []).filter((x) => x.kind === "lib" && x.type === "goal")) {
    const g = goalProgress(s, c.cfg || {}, now); if (g.value >= g.target || g.onTrack) continue;
    const f = (v) => (g.money ? kr(v) : Math.round(v).toLocaleString("da-DK"));
    add("maal", c.id, 34, `${f(g.target - g.value)} fra målet`, `${f(g.value)} af ${f(g.target)} · ${g.label}`, "Dit Mål-kort på forsiden", { label: "Hjælp mig", ask: `Jeg er bagud med mit mål: ${f(g.value)} af ${f(g.target)} (${g.label}). Giv mig de tre bedste ting, jeg kan gøre denne uge.` });
  }

  for (const x of srv.ejendom || []) add("ejendom", x.id, x.score, `${x.navn}: ${x.tekst}`, x.detalje, "Ejendomscenter", { label: "Åbn", go: "ejendomscenter", ejd: x }, { late: x.sent });

  const skjul = mem.skjul || {}, synlig = out.filter((x) => !(skjul[x.key] > today)).sort((x, y) => y.score - x.score);
  const base = (x) => x.score - 12 * Math.max(-2, Math.min(2, w[x.kind] || 0));   // tommelfingeren flytter rækkefølgen, ikke hvad der haster
  return { nu: synlig.filter((x) => base(x) >= 50), frem: synlig.filter((x) => base(x) < 50), skjult: out.length - synlig.length,
    klaret: (s.tasks || []).filter((t) => t.done && t.doneAt && localDay(t.doneAt) === today).map((t) => t.title || "Opgave"),
    mindre: Object.keys(w).filter((k) => w[k] < 0) };
}

/** Skjul en ting til i morgen (gamle spor ryddes). Ren: ændrer kun `mem`. */
export function hideTill(mem, key, now = new Date()) {
  const today = localDay(now), keep = Object.entries(mem.skjul || {}).filter(([, d]) => d > today);
  mem.skjul = Object.fromEntries([...keep, [key, plus(today, 1)]]); return mem;
}
/** Nyttigt (+1) / ikke nyttigt (−1) for en type, altid mellem −2 og 2. */
export function rate(mem, kind, v) { mem.vaegt = { ...(mem.vaegt || {}), [kind]: Math.max(-2, Math.min(2, (mem.vaegt?.[kind] || 0) + v)) }; return mem; }
/** Flyt en opgave til i morgen – en frist med klokkeslæt beholder sin form. */
export function moveTask(t, now = new Date()) { const d = plus(localDay(now), 1); t.due = String(t.due || "").length > 10 ? new Date(`${d}T12:00`).toISOString() : d; t.updatedAt = Date.now(); return t; }

/** Det, der siges højt. Samme ting i samme rækkefølge som på skærmen. */
export function daySpeech(day, navn = "", now = new Date()) {
  const h = now.getHours(), hej = `${h < 5 ? "Hej" : h < 10 ? "Godmorgen" : h < 18 ? "Goddag" : "Godaften"}${navn ? ` ${navn}` : ""}.`;
  if (!day.nu.length) return `${hej} Intet haster lige nu.${day.frem.length ? ` Det næste er: ${day.frem[0].title}. ${day.frem[0].sub}.` : ""}`;
  const top = day.nu.slice(0, 4), rest = day.nu.length - top.length;
  return `${hej} ${day.nu.length === 1 ? "Der er én ting" : `Der er ${day.nu.length} ting`} at tage dig af. ${top.map((x) => `${x.title}. ${x.sub}.`).join(" ")}${rest > 0 ? ` Og ${rest} til.` : ""}`.replace(/\.\./g, ".");
}
/** Bed Jarvis lægge dagen: kun det, der faktisk står i overblikket. */
export const planPrompt = (day) => `Lav en realistisk plan for resten af min dag ud fra det her, vigtigst først, med tidspunkter og korte pauser. Find ikke på nye opgaver:\n${[...day.nu, ...day.frem].slice(0, 12).map((x) => `- ${x.title} (${x.sub})`).join("\n")}`;

/** Farven på lyset: hot = for sent eller akut, warm = skal ske nu, cool = ro. Ren funktion. */
export const toneOf = (x) => (!x || x.rolig ? "cool" : x.late || x.score >= 88 ? "hot" : x.score >= 50 ? "warm" : "cool");

// ---------------- HTML ----------------
const pt = (r, a) => { const t = ((a - 90) * Math.PI) / 180; return `${(150 + r * Math.cos(t)).toFixed(2)} ${(150 + r * Math.sin(t)).toFixed(2)}`; };
const arc = (r, a, b) => `M ${pt(r, a)} A ${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${pt(r, b)}`;
/** Reaktorens segmenter: ét pr. ting i dag. Klaret = tændt, valgt = størst. → [{ key, state, tone, d, hit }]. Ren funktion. */
export function segments(day, cur) {
  const xs = [...day.klaret.slice(0, 12).map(() => ({ state: "done", tone: "cool" })), ...day.nu.slice(0, 14).map((x) => ({ key: x.key, state: x.key === cur ? "on" : "off", tone: toneOf(x) }))];
  const n = xs.length; if (!n) return [{ state: "calm", tone: "cool", d: arc(132, 0, 179.9) + arc(132, 180, 359.9) }];
  const step = 360 / n, gap = n === 1 ? 14 : Math.min(9, step * 0.22);
  return xs.map((x, i) => { const a = i * step + gap / 2, b = (i + 1) * step - gap / 2; return { ...x, d: arc(132, a, b) }; });
}
export function ringHtml(day, cur) {
  const g = segments(day, cur), all = day.nu.length + day.klaret.length;
  return `<svg viewBox="0 0 300 300" role="img" aria-label="${all ? `${day.klaret.length} af ${all} klaret i dag` : "Intet haster"}"><circle class="rx-in" cx="150" cy="150" r="116"/>
    ${g.map((x) => `<path class="rx-seg ${x.state} t-${x.tone}" d="${x.d}"/>${x.key ? `<path class="rx-hit" data-pick="${esc(x.key)}" d="${x.d}"/>` : ""}`).join("")}</svg>`;
}

/** Den ene ting, der står stort: hvad, hvornår, ét tydeligt svar – og resten bag ⋯. */
export function focusHtml(x, dir = "") {
  return `<article class="rx-focus t-${toneOf(x)} ${dir}" data-dk="${esc(x.key)}" aria-live="polite"><h2>${esc(x.title)}</h2><p>${esc(x.sub)}</p>
    <div class="rx-acts"><button type="button" class="rx-do" data-do="${x.act.done ? "done" : x.act.assign ? "assign" : x.act.approve != null ? "approve" : "act"}">${esc(x.act.label)}</button>
      <button type="button" class="rx-alt" data-do="${x.deny != null ? "deny" : x.task ? "move" : "hide"}">${x.deny != null ? "Afvis" : x.task ? "I morgen" : "Ikke i dag"}</button>
      <button type="button" class="rx-dots" data-do="more" aria-label="Flere valg" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button></div>
    <div class="rx-more" hidden><p>Kommer fra: ${esc(x.why)}</p>${x.alt ? `<button type="button" data-do="alt">${esc(x.alt.label)}</button>` : ""}${x.task ? `<button type="button" data-do="tasks">Åbn opgaver</button>` : ""}<button type="button" data-do="up">Nyttigt</button><button type="button" data-do="down">Vis mindre af det her</button></div></article>`;
}
const rows = (xs, cur) => `<ul class="rx-list">${xs.map((x) => `<li><button type="button" class="rx-row t-${toneOf(x)}" data-pick="${esc(x.key)}" ${x.key === cur ? 'aria-current="true"' : ""}><i></i><span><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span></button></li>`).join("")}</ul>`;

/** Teksten ved reaktoren på forsiden: det valgte, de næste tre og vejen til hele dagen. */
export function homeBodyHtml(day, cur, dir = "") {
  const all = [...day.nu, ...day.frem], x = all.find((i) => i.key === cur) || day.nu[0];
  if (!x || (!day.nu.length && !cur)) { const nx = day.frem[0];
    return `<article class="rx-focus t-cool"><h2>${day.klaret.length ? "Alt er klaret" : "Intet haster"}</h2><p>${nx ? `Det næste er ${esc(nx.title)} – ${esc(nx.sub[0].toLowerCase() + nx.sub.slice(1))}.` : "Du har ingen frister eller aftaler lige nu."}</p></article>${nx ? `<div class="rx-links"><button type="button" data-do="all">Hele dagen</button></div>` : ""}`; }
  const next = day.nu.filter((i) => i.key !== x.key).slice(0, 3);
  return `${focusHtml(x, dir)}${next.length ? rows(next) : ""}<div class="rx-links"><button type="button" data-do="say">Læs op</button><button type="button" data-do="all">Hele dagen (${all.length})</button></div>`;
}

/** Hele siden under reaktoren. sources = [{ navn, ok }] – hvad overblikket er bygget af. */
export function pageBodyHtml(day, cur, { sources = [], loading = false, dir = "" } = {}) {
  const all = [...day.nu, ...day.frem], x = all.find((i) => i.key === cur) || day.nu[0], off = sources.filter((i) => i.ok === false);
  return `${x ? focusHtml(x, dir) : `<article class="rx-focus t-cool"><h2>${day.klaret.length ? "Alt er klaret" : "Intet haster"}</h2><p>Du har ingen frister eller aftaler lige nu.</p></article>`}
    ${all.length ? `<div class="rx-links"><button type="button" data-do="say">Læs op</button><button type="button" data-do="plan">Læg min dag</button></div>` : ""}
    ${day.nu.length ? `<section class="rx-sec"><h3>Vigtigst nu</h3>${rows(day.nu, x?.key)}</section>` : ""}
    ${day.frem.length ? `<section class="rx-sec"><h3>Længere fremme</h3>${rows(day.frem, x?.key)}</section>` : ""}
    ${day.klaret.length ? `<section class="rx-sec"><h3>Klaret i dag</h3><ul class="rx-done">${day.klaret.slice(0, 12).map((t) => `<li>${esc(t)}</li>`).join("")}</ul></section>` : ""}
    <footer class="rx-foot"><p>${loading ? "Henter kalender, mail og agenter …" : `Bygget af ${esc(sources.filter((i) => i.ok).map((i) => i.navn).join(", "))}.`}</p>
      ${!loading && off.length ? `<p>Ikke med: ${esc(off.map((i) => i.navn).join(", "))}. <button type="button" data-do="connect">Se forbindelser</button></p>` : ""}
      ${day.skjult ? `<p>${day.skjult} skjult til i morgen. <button type="button" data-do="unhide">Vis igen</button></p>` : ""}
      ${day.mindre.length ? `<p>Viser mindre af: ${esc(day.mindre.map((k) => KINDS[k] || k).join(", "))}. <button type="button" data-do="reset">Nulstil</button></p>` : ""}</footer>`;
}

// ---------------- Cockpit: de fire målere ved kernen og samtalen med Jarvis på forsiden ----------------
// Kun rigtige tal fra appens tilstand og serveren. Mangler et tal, vises måleren ikke – der gættes aldrig.
const kort = (n) => { const v = Math.round(+n || 0), a = Math.abs(v);
  return a >= 1e6 ? `${(v / 1e6).toLocaleString("da-DK", { maximumFractionDigits: 1 })} mio.` : a >= 10000 ? `${Math.round(v / 1000)}k` : a >= 1000 ? `${(v / 1000).toLocaleString("da-DK", { maximumFractionDigits: 1 })}k` : String(v); };

/**
 * Op til fire målere. srv = { mails, approvals } fra serveren (null = ikke hentet), online = er serveren forbundet,
 * working = agenter der arbejder lige nu. → [{ key, label, value, unit, sub, tone, go, say }]. Ren funktion.
 */
export function gauges(s, now = new Date(), { mails = null, approvals = null, online = false, working = 0 } = {}) {
  const k = computeKpis(s, now), out = [], tal = (n) => Math.round(n).toLocaleString("da-DK");
  if ((s.business?.invoices || []).length) {   // uden fakturaer er der ingen omsætning at vise
    const d = k.revenue.delta, ok = d != null && isFinite(d);
    out.push({ key: "oms", label: "Omsætning", value: kort(k.revenue.value), unit: "kr.", sub: ok ? `${d >= 0 ? "▲" : "▼"} ${Math.abs(Math.round(d))} %` : "denne måned", tone: ok && d < 0 ? "warm" : "cool", go: "firma",
      say: `Omsætning denne måned: ${tal(k.revenue.value)} kr.${ok ? ` ${d >= 0 ? "Op" : "Ned"} ${Math.abs(Math.round(d))} % mod sidste måned` : ""}` });
    out.push({ key: "ude", label: "Udestår", value: kort(k.unpaid.value), unit: "kr.", sub: k.unpaid.overdue ? `${k.unpaid.overdue} over frist` : k.unpaid.count ? `${k.unpaid.count} ${k.unpaid.count === 1 ? "faktura" : "fakturaer"}` : "alt betalt", tone: k.unpaid.overdue ? "hot" : "cool", go: "firma",
      say: `Udestående: ${tal(k.unpaid.value)} kr. ${k.unpaid.overdue ? `${k.unpaid.overdue} over frist` : ""}` });
  }
  out.push({ key: "opg", label: "Opgaver", value: String(k.tasks.open), unit: "", sub: k.tasks.late ? `${k.tasks.late} over frist` : "til tiden", tone: k.tasks.late ? "hot" : "cool", go: "tasks", say: `${k.tasks.open === 1 ? "1 åben opgave" : `${k.tasks.open} åbne opgaver`}. ${k.tasks.late ? `${k.tasks.late} over frist` : "Ingen over frist"}` });
  const venter = Array.isArray(approvals) ? approvals.length : null;
  if (venter || working) out.push({ key: "agt", label: "Agenter", value: String(venter || working), unit: "", sub: venter ? "venter på dig" : "arbejder nu", tone: venter ? "warm" : "cool", go: "agents", say: venter ? `${venter} venter på dit ja fra agenterne` : `${working} agenter arbejder` });
  if (Array.isArray(mails)) { const u = mails.filter((m) => m.unread).length;
    out.push({ key: "mail", label: "Mail", value: String(u), unit: "", sub: "ulæste", tone: "cool", go: "indbakke", say: `${u} ulæste mails` }); }
  if (out.length < 4 && k.week.count) out.push({ key: "uge", label: "Vagter", value: String(k.week.count), unit: "", sub: "denne uge", tone: "cool", go: "firma", say: `${k.week.count} vagter de næste 7 dage` });
  if (out.length < 4 && !online) out.push({ key: "srv", label: "Server", value: "–", unit: "", sub: "ikke forbundet", tone: "warm", go: "forbindelser", say: "Serveren er ikke forbundet" });
  if (out.length < 4 && k.tasks.done14) out.push({ key: "lost", label: "Løst", value: String(k.tasks.done14), unit: "", sub: "på 14 dage", tone: "cool", go: "tasks", say: `${k.tasks.done14} opgaver løst på 14 dage` });
  return out.slice(0, 4);
}

/** Målerne som HTML: to til venstre for kernen, to til højre. Hver er en knap, der åbner siden bag tallet. */
export function gaugesHtml(list) {
  const one = (g, side) => `<button type="button" class="ck-g t-${g.tone} ${side}" data-go="${esc(g.go)}" aria-label="${esc(`${g.say}. ${g.sub}`)}"><b>${esc(g.value)}${g.unit ? `<i>${esc(g.unit)}</i>` : ""}</b><span>${esc(g.label)}</span><small>${esc(g.sub)}</small></button>`;
  const l = list.filter((_, i) => i % 2 === 0), r = list.filter((_, i) => i % 2 === 1);
  return { left: l.map((g) => one(g, "l")).join(""), right: r.map((g) => one(g, "r")).join("") };
}

export const TALK_LABEL = { off: "Tryk på kernen, og tal med Jarvis", ready: "Tryk på kernen, når du vil sige noget", listening: "Jeg lytter – tal bare", hearing: "Jeg hører dig … tryk for at sende nu", thinking: "Tænker …", speaking: "Jarvis taler – tryk for at afbryde" };

/**
 * Samtalen på forsiden. live = { on, phase, du, jarvis } fra stemmen; typed = { du, jarvis, busy, pending } fra skrivefeltet.
 * Stemmen vinder, mens den er i gang. → { label, html }. Ren funktion.
 */
export function talkHtml(live = {}, typed = null) {
  const on = !!live.on, t = on ? { du: live.du, jarvis: live.jarvis, busy: live.phase === "thinking" } : typed;
  const label = on ? TALK_LABEL[live.phase] || TALK_LABEL.listening : typed?.busy ? TALK_LABEL.thinking : TALK_LABEL.off;
  if (!t || (!t.du && !t.jarvis)) return { label, html: "" };
  return { label, html: `<div class="ck-talk" aria-live="polite">${t.du ? `<p class="du"><small>Du</small>${esc(t.du)}</p>` : ""}
    <p class="ja"><small>Jarvis</small>${t.jarvis ? esc(t.jarvis) : `<span class="ck-dots" aria-label="Tænker"><i></i><i></i><i></i></span>`}</p>
    ${t.pending ? `<p class="ck-note">Noget i svaret kræver dit ja. Det gør du i chatten.</p>` : ""}
    <div class="ck-talk-acts">${on ? `<button type="button" data-talk="stop">Afslut samtalen</button>` : `<button type="button" data-talk="clear">Luk</button>`}<button type="button" data-talk="chat">Åbn i chatten</button></div></div>` };
}
