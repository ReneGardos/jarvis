// "Din dag": ét prioriteret overblik på tværs af opgaver, kalender, mail, firma, regninger, leads og mål – med næste skridt
// på hver ting. Kun rigtige data og faste regler: ingen AI, intet gættes, og hver ting kan vise, hvor den kommer fra.
// Rene funktioner + HTML. Tilstanden (skjult til i morgen, nyttigt/ikke nyttigt) ligger i settings.dag.
import { esc } from "./core.js";
import { snapshot, waitingItems } from "./waiting.js";
import { goalProgress, localDay } from "./widget-lib.js";
import { agendaDays } from "./hub.js";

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

export const KINDS = { opgave: "Opgaver", kalender: "Kalender", mail: "Mail", besoeg: "Vagter", faktura: "Fakturaer", regning: "Regninger", tilbud: "Tilbud", lead: "Leads", agent: "Agenter", alarm: "Kursalarmer", maal: "Mål" };
const ICON = { opgave: "check", kalender: "calendar", mail: "mail", besoeg: "users", faktura: "receipt", regning: "receipt", tilbud: "pages", lead: "users", agent: "bot", alarm: "pulse", maal: "target" };

/**
 * Hele dagen. s = appens tilstand, srv = { events, mails, approvals } fra serveren (valgfri).
 * → { nu: [...], frem: [...], klaret: [titler], skjult: antal, mindre: [typer] }. Ren funktion.
 */
export function buildDay(s, now = new Date(), srv = {}) {
  const today = localDay(now), out = [], b = s.business || {}, mem = s.settings?.dag || {}, w = mem.vaegt || {};
  const navn = (id) => (b.customers || []).find((c) => c.id === id)?.navn || "kunden";
  const add = (kind, key, score, title, sub, why, act, extra = {}) => out.push({ kind, key: `${kind}:${key}`, score: score + 12 * Math.max(-2, Math.min(2, w[kind] || 0)), title: pæn(title), sub: pæn(sub), why, act, ...extra });

  for (const t of (s.tasks || []).filter((x) => !x.done && x.due)) {
    const n = gap(today, dueDay(t.due)); if (!dueDay(t.due) || n > 7) continue;
    add("opgave", t.id, n < 0 ? 76 + Math.min(8, -n) : n === 0 ? 74 : 40 - n, t.title || "Opgave", n < 0 ? `Skulle være færdig ${naar(n)}` : `Frist ${naar(n)}`, "Din opgaveliste", { label: "Åbn", go: "tasks" }, { task: t.id });
  }
  const jobs = (b.jobs || []).filter((j) => !["aflyst", "faktureret"].includes(j.status));
  for (const j of jobs.filter((x) => x.status !== "udført" && gap(today, D(x.dato)) >= 0 && gap(today, D(x.dato)) <= 7)) {
    const n = gap(today, D(j.dato)), hvem = (b.employees || []).find((e) => e.id === j.medarbejder)?.navn;
    if (!j.medarbejder && (b.employees || []).length) add("besoeg", j.id, n === 0 ? 92 : n === 1 ? 80 : 42 - n, `Ingen på vagten hos ${navn(j.kunde)}`, `Vagt ${naar(n)}${kl(j.tid) ? ` ${kl(j.tid)}` : ""}`, "Vagtplanen i Firma", { label: "Sæt på", go: "firma" });
    else if (n <= 1) add("besoeg", j.id, n === 0 ? 70 : 38, `Vagt hos ${navn(j.kunde)}`, `${naar(n)[0].toUpperCase()}${naar(n).slice(1)}${kl(j.tid) ? ` ${kl(j.tid)}` : ""}${hvem ? ` · ${hvem}` : ""}`, "Vagtplanen i Firma", { label: "Åbn", go: "firma" });
  }
  const klar = jobs.filter((j) => j.status === "udført");
  if (klar.length) add("faktura", "ufaktureret", 62, klar.length === 1 ? `Vagten hos ${navn(klar[0].kunde)} er ikke faktureret` : `${klar.length} udførte vagter er ikke faktureret`, "Arbejdet er lavet, men ikke sendt som faktura", "Vagtplanen i Firma", { label: "Fakturér", go: "firma" });

  for (const x of (s.bills || []).filter((y) => y.status !== "betalt" && D(y.forfald))) {
    const n = gap(today, D(x.forfald)); if (n > 14) continue;
    add("regning", x.id, n < 0 ? 90 : n === 0 ? 88 : n <= 3 ? 72 : 36 - n, `${x.kreditor || "Regning"}: ${kr(x.beloeb)}`, n < 0 ? `Forfaldt ${naar(n)}` : `Skal betales ${naar(n)}`, "Dine regninger", { label: "Se", go: "bills" });
  }

  const SIDE = { faktura: "company", tilbud: "company", agent: "agents" }, S = { 3: 82, 2: 56, 1: 22 };
  let venter = []; try { venter = waitingItems({ ...snapshot(s), approvals: srv.approvals || [] }, now); } catch { /* uden firma */ }
  // Flere forfaldne fakturaer er ÉN ting at tage sig af
  const forf = venter.filter((i) => i.type === "faktura" && i.vigtig === 3);
  if (forf.length > 1) { venter = venter.filter((i) => !forf.includes(i)); add("faktura", "forfaldne", 82, `${forf.length} fakturaer er forfaldne`, forf.slice(0, 2).map((i) => i.titel.replace(/^Faktura (.*) er forfalden$/, "$1")).join(" · "), "Fakturaer i Firma", { label: "Se", go: "company" }); }
  for (const i of venter) {
    const sig = /^send mailen til /.test(i.sig || "") ? i.sig.replace(/^send mailen til /, "vis lead ") : i.sig;   // et tryk her må aldrig sende noget
    add(i.type, i.titel, S[i.vigtig] + (i.type === "agent" ? 12 : 0), i.titel, i.sub || "", i.type === "agent" ? "Agenterne venter på dit ja" : `${KINDS[i.type]} i Jarvis`, sig ? { label: "Vis", ask: sig } : { label: i.type === "agent" ? "Se" : "Åbn", go: SIDE[i.type] || "company" });
  }

  for (const g of agendaDays(srv.events || [], now).slice(0, 4)) { const n = gap(today, g.key); if (n < 0 || n > 3) continue;
    for (const e of g.items) add("kalender", `${e.id || e.title}:${g.key}`, n === 0 ? (e.now ? 95 : e.allDay ? 58 : 84) : 41 - n, e.title || "Aftale", [e.now ? "Lige nu" : n === 0 ? (e.allDay ? "Hele dagen" : `I dag kl. ${e.time}`) : `${g.label}${e.allDay ? "" : ` kl. ${e.time}`}`, e.location].filter(Boolean).join(" · "), e.account ? `Kalender: ${e.account}` : "Din kalender", { label: "Åbn", go: "indbakke" }); }

  const kendt = new Map([...(b.customers || []).map((c) => [c.email || c.mail, c.navn]), ...(s.settings?.leads?.list || []).map((l) => [l.email || l.mail, l.navn])].filter(([m]) => m).map(([m, v]) => [String(m).toLowerCase(), v]));
  for (const m of (srv.mails || []).filter((x) => x.unread)) { const k = kendt.get(String(m.from || "").toLowerCase()); if (k) add("mail", m.uid || m.subject, 83, `${k} har skrevet`, m.subject || "Uden emne", `Ulæst mail fra ${m.from}`, { label: "Læs", go: "indbakke" }); }

  for (const c of (s.settings?.customWidgets || []).filter((x) => x.kind === "lib" && x.type === "goal")) {
    const g = goalProgress(s, c.cfg || {}, now); if (g.value >= g.target || g.onTrack) continue;
    const f = (v) => (g.money ? kr(v) : Math.round(v).toLocaleString("da-DK"));
    add("maal", c.id, 34, `${f(g.target - g.value)} fra målet`, `${f(g.value)} af ${f(g.target)} · ${g.label}`, "Dit Mål-kort på forsiden", { label: "Hjælp mig", ask: `Jeg er bagud med mit mål: ${f(g.value)} af ${f(g.target)} (${g.label}). Giv mig de tre bedste ting, jeg kan gøre denne uge.` });
  }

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

// ---------------- HTML ----------------
export function rowHtml(x, icon) {
  return `<li class="dy-row" data-dk="${esc(x.key)}">
    <div class="dy-line"><details><summary><span class="dy-ic k-${x.kind}">${icon(ICON[x.kind] || "check")}</span><span class="dy-t"><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span><svg class="dy-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary></details>
      <button type="button" class="dy-act" data-do="act">${esc(x.act.label)}</button></div>
    <div class="dy-more" hidden><p>Kommer fra: ${esc(x.why)}</p>
      ${x.task ? `<button type="button" data-do="done">Færdig</button><button type="button" data-do="move">Flyt til i morgen</button>` : `<button type="button" data-do="hide">Skjul til i morgen</button>`}
      <button type="button" data-do="up">Nyttigt</button><button type="button" data-do="down">Vis mindre af det her</button></div></li>`;
}
const list = (xs, icon) => `<ul class="dy-list">${xs.map((x) => rowHtml(x, icon)).join("")}</ul>`;

/** Kortet øverst på forsiden: højst tre ting, resten på siden. Tomt, når der intet er at vise. */
export function dayCardHtml(day, icon, max = 3) {
  const n = day.nu.length; if (!n && !day.frem.length) return "";
  const xs = n ? day.nu.slice(0, max) : day.frem.slice(0, 1), total = n + day.frem.length;
  return `<header><h2>Din dag</h2><button type="button" class="dy-say" data-do="say" aria-label="Læs dagen op"><span>Læs op</span></button></header>
    ${n ? "" : `<p class="dy-calm">Intet haster. Det næste er:</p>`}${list(xs, icon)}
    ${total > xs.length ? `<button type="button" class="dy-all" data-do="all">Se hele dagen (${total})</button>` : ""}`;
}

/** Hele siden. src = { navn: true|false|null } – hvad overblikket er bygget af. */
export function dayPageHtml(day, icon, { date = "", sources = [], loading = false } = {}) {
  const sec = (t, sub, xs, tom) => `<section class="dy-sec"><h2>${t}</h2><p class="dy-hint">${sub}</p>${xs.length ? list(xs, icon) : `<p class="dy-calm">${tom}</p>`}</section>`;
  const off = sources.filter((x) => x.ok === false);
  return `<div class="dy-page"><header class="dy-top"><div><small>${esc(date)}</small><h1>Din dag</h1></div>
      <div class="dy-btns"><button type="button" class="btn sub" data-do="say">Læs op</button>${day.nu.length + day.frem.length ? `<button type="button" class="btn" data-do="plan">Læg min dag</button>` : ""}</div></header>
    ${sec("Vigtigst nu", "Det, der haster eller venter på dig", day.nu, "Intet haster lige nu.")}
    ${sec("Længere fremme", "De næste dage og dine mål", day.frem, "Der ligger ikke noget de næste dage.")}
    ${day.klaret.length ? `<section class="dy-sec"><h2>Klaret i dag</h2><ul class="dy-done">${day.klaret.slice(0, 12).map((t) => `<li>${icon("check")}<span>${esc(t)}</span></li>`).join("")}</ul></section>` : ""}
    <footer class="dy-foot"><p>${loading ? "Henter kalender, mail og agenter …" : `Bygget af: ${esc(sources.filter((x) => x.ok).map((x) => x.navn).join(", "))}.`}</p>
      ${!loading && off.length ? `<p>Ikke med: ${esc(off.map((x) => x.navn).join(", "))}. <button type="button" data-do="connect">Se forbindelser</button></p>` : ""}
      ${day.skjult ? `<p>${day.skjult} skjult til i morgen. <button type="button" data-do="unhide">Vis igen</button></p>` : ""}
      ${day.mindre.length ? `<p>Viser mindre af: ${esc(day.mindre.map((k) => KINDS[k] || k).join(", "))}. <button type="button" data-do="reset">Nulstil</button></p>` : ""}</footer></div>`;
}
