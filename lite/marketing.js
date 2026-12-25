// SUCCESS MARKETING: rene funktioner (testes i tests/marketing.test.js) – ingen DOM, intet netværk.
// Data kommer fra /api/marketing (backend/app/api/routes/marketing.py). Mangler et tal, står der "Ingen data" – aldrig 0.
import { esc } from "./core.js";

/** De 17 sektioner: [id, navn, forklaring, gruppe]. */
export const SECTIONS = [
  ["overview", "Overview", "Overblik over virksomheden", "Ledelse"],
  ["director", "Marketing Director", "Giv én opgave, og følg planen", "Ledelse"],
  ["employees", "AI Employees", "De 15 medarbejdere og deres arbejde", "Ledelse"],
  ["social", "Social Media", "Facebook, Instagram og LinkedIn", "Indhold"],
  ["calendar", "Content Calendar", "Hvad kommer ud hvornår", "Indhold"],
  ["creative", "Creative Studio", "Billeder, video og mediebibliotek", "Indhold"],
  ["seo", "SEO Center", "Gennemgang, søgeord og rettelser", "Synlighed"],
  ["ads", "Advertising", "Meta, Google og LinkedIn Ads", "Synlighed"],
  ["leads", "Lead Generation", "Find og kvalificér virksomheder", "Salg"],
  ["crm", "CRM", "Kunder, tilbud og opfølgning", "Salg"],
  ["email", "Email Marketing", "Nyhedsbreve og flows med samtykke", "Salg"],
  ["campaigns", "Campaign Manager", "Kampagner i ti faser", "Ledelse"],
  ["analytics", "Analytics", "Nøgletal og sammenligning", "Indsigt"],
  ["competitors", "Competitor Intelligence", "Konkurrenter med kilder", "Indsigt"],
  ["automation", "Automation Center", "Dagsplanen fra 05 til 21", "Drift"],
  ["business", "Business Management", "Profil, brand og viden", "Drift"],
  ["settings", "Settings", "Autonomi, lofter, konti og log", "Drift"],
].map(([id, name, about, group]) => ({ id, name, about, group }));
export const GROUPS = ["Ledelse", "Indhold", "Synlighed", "Salg", "Indsigt", "Drift"];

const isNum = (v) => typeof v === "number" && isFinite(v);
const nf = (v, d = 0) => v.toLocaleString("da-DK", { minimumFractionDigits: 0, maximumFractionDigits: d });

export function fmt(v, unit = "") {
  if (!isNum(v)) return "Ingen data";
  if (unit === "kr") return `${nf(v, Math.abs(v) < 100 ? 2 : 0)} kr.`;
  if (unit === "%") return `${nf(v, 1)} %`;
  if (unit === "x") return `${nf(v, 2)}x`;
  return nf(v, unit === "plads" ? 1 : 0);
}

/** Ændring i procent → {text, good: true|false|null}. Lavere er bedre for fx pris pr. lead. */
export function delta(k = {}) {
  const c = k.change_pct;
  if (!isNum(c)) return { text: "", good: null };
  if (Math.abs(c) < 0.5) return { text: "uændret", good: null };
  return { text: `${c > 0 ? "▲" : "▼"} ${nf(Math.abs(c), 0)} %`, good: k.lower_is_better ? c < 0 : c > 0 };
}

/** De vigtigste nøgletal først; tal uden kilde kommer sidst, så man ikke møder en væg af "Ingen data". */
export function orderKpis(kpis = [], n = 0) {
  const s = [...kpis.filter((k) => isNum(k.value)), ...kpis.filter((k) => !isNum(k.value))];
  return n ? s.slice(0, n) : s;
}

const PLAN_TONE = { queued: "idle", planning: "live", running: "live", waiting_steps: "live", waiting_approval: "warn", paused: "idle", succeeded: "ok", failed: "bad", timed_out: "bad",
  review_failed: "bad", cancelled: "idle", qa: "live", reviewing: "live", retrying: "warn", testing: "live" };
const PLAN_TEXT = { queued: "I kø", planning: "Planlægger", running: "Arbejder", waiting_steps: "Arbejder", waiting_approval: "Venter på dig", paused: "På pause", succeeded: "Færdig",
  failed: "Fejlede", timed_out: "Nåede ikke at blive færdig", review_failed: "Bestod ikke kontrollen", cancelled: "Stoppet", retrying: "Prøver igen" };
export const jobTone = (s) => PLAN_TONE[s] || "live";
export const jobText = (s) => PLAN_TEXT[s] || "Arbejder";
export const TERMINAL = ["succeeded", "failed", "timed_out", "review_failed", "cancelled"];

export const CONTENT_TONE = { draft: "idle", changes: "warn", reviewed: "ok", awaiting: "warn", scheduled: "live", published: "ok", failed: "bad", uncertain: "bad" };
export const PHASE_TONE = { waiting: "idle", working: "live", done: "ok", failed: "bad", skipped: "idle" };
export const PLATFORM = { facebook: "Facebook", instagram: "Instagram", linkedin: "LinkedIn", wordpress: "Hjemmeside", "": "Uden platform", email: "E-mail", website: "Hjemmeside", meta_ads: "Meta Ads",
  google_ads: "Google Ads", linkedin_ads: "LinkedIn Ads", google_search: "Google-søgning", ads_meta: "Meta Ads", ads_google: "Google Ads", ads_linkedin: "LinkedIn Ads" };
export const plat = (p) => PLATFORM[p ?? ""] || String(p);

/** De planer, appen skal skubbe til (højst tre ad gangen, så flere kampagner kører samtidig). */
export function plansToPush(active = [], max = 3) {
  return active.filter((t) => t.agent === "plan" && ["queued", "running", "waiting_steps"].includes(t.status)).slice(0, max).map((t) => t.job_id);
}

/** Månedens uger med dage; content lægges på planlagt eller udgivet dato i brugerens tid. */
export function monthGrid(year, month, content = []) {
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const by = {};
  for (const c of content) {
    const t = c.published_at || c.scheduled_at;
    if (t) (by[key(new Date(t))] ||= []).push(c);
  }
  const first = new Date(year, month, 1), start = new Date(year, month, 1 - ((first.getDay() + 6) % 7)), weeks = [];
  for (let w = 0; w < 6; w++) {
    const days = [];
    for (let i = 0; i < 7; i++) { const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i); days.push({ key: key(d), day: d.getDate(), inMonth: d.getMonth() === month, items: by[key(d)] || [] }); }
    if (days.some((d) => d.inMonth)) weeks.push(days);
  }
  return weeks;
}

/** Pæne aksetal: 0, trin, … ≥ max. */
export function ticks(max) {
  if (!(max > 0)) return [0, 1];
  const p = 10 ** Math.floor(Math.log10(max)), step = [1, 2, 2.5, 5, 10].map((m) => (m * p) / 2).find((s) => max / s <= 4) || p * 5;
  const out = []; for (let v = 0; v < max + step * 0.999; v += step) out.push(+v.toFixed(6));
  return out;
}

/** Linjediagram for ét nøgletal (én serie, derfor ingen signaturforklaring). Huller i data bliver huller, ikke nul. */
export function lineChart({ points = [], label = "", unit = "", from, to, width = 720, height = 220 }) {
  if (!points.length) return `<p class="mk-empty">Ingen data for ${esc(label.toLowerCase())} i perioden. Forbind kilden under Settings.</p>`;
  const L = 52, R = 14, T = 14, B = 26, day = 864e5, D = (s) => Date.parse(s + "T12:00:00Z");
  const a = D(from || points[0].day), b = Math.max(D(to || points.at(-1).day), a + day);
  const tk = ticks(Math.max(...points.map((p) => p.value))), top = tk.at(-1);
  const x = (s) => L + ((D(s) - a) / (b - a)) * (width - L - R), y = (v) => T + (1 - v / top) * (height - T - B);
  const segs = []; let cur = [];
  points.forEach((p, i) => { if (i && D(p.day) - D(points[i - 1].day) > day * 1.5) { segs.push(cur); cur = []; } cur.push(p); }); segs.push(cur);
  const f = (n) => n.toFixed(1), dd = (s) => `${+s.slice(8, 10)}/${+s.slice(5, 7)}`, last = points.at(-1);
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  return `<div class="mk-chart" data-chart data-unit="${esc(unit)}"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}, udvikling dag for dag">
    ${tk.map((v) => `<line class="grid" x1="${L}" x2="${width - R}" y1="${f(y(v))}" y2="${f(y(v))}"/><text x="${L - 8}" y="${f(y(v) + 4)}" text-anchor="end">${esc(nf(v, 1))}</text>`).join("")}
    ${[a, (a + b) / 2, b].map((t, i) => `<text x="${f(x(iso(t)))}" y="${height - 6}" text-anchor="${["start", "middle", "end"][i]}">${dd(iso(t))}</text>`).join("")}
    ${segs.map((s) => `${s.length > 1 ? `<path class="area" d="M${s.map((p) => `${f(x(p.day))},${f(y(p.value))}`).join("L")}L${f(x(s.at(-1).day))},${f(y(0))}L${f(x(s[0].day))},${f(y(0))}Z"/>
      <path class="line" d="M${s.map((p) => `${f(x(p.day))},${f(y(p.value))}`).join("L")}"/>` : `<circle class="dot" cx="${f(x(s[0].day))}" cy="${f(y(s[0].value))}" r="4"/>`}`).join("")}
    <circle class="dot" cx="${f(x(last.day))}" cy="${f(y(last.value))}" r="4.5"/>
    <line class="cross" y1="${T}" y2="${height - B}" x1="0" x2="0"/>
    ${points.map((p) => `<rect class="hit" data-x="${f(x(p.day))}" data-tip="${esc(`${dd(p.day)}: ${fmt(p.value, unit)}`)}" x="${f(x(p.day) - Math.max(4, ((width - L - R) * day) / (b - a) / 2))}" y="${T}" width="${f(Math.max(8, ((width - L - R) * day) / (b - a)))}" height="${height - T - B}"/>`).join("")}
  </svg><div class="mk-tip" hidden></div></div>
  <details class="mk-table"><summary>Vis som tabel</summary><div class="mk-scroll"><table><thead><tr><th>Dag</th><th>${esc(label)}</th></tr></thead><tbody>${points.map((p) => `<tr><td>${esc(p.day)}</td><td>${esc(fmt(p.value, unit))}</td></tr>`).join("")}</tbody></table></div></details>`;
}

/** Søjle i en tabelcelle: værdien i forhold til den største. */
export function bar(v, max, unit = "") {
  if (!isNum(v)) return `<span class="mk-none">Ingen data</span>`;
  return `<span class="mk-bar"><i style="width:${max > 0 ? Math.max(2, Math.min(100, (v / max) * 100)).toFixed(1) : 0}%"></i></span><span class="mk-barv">${esc(fmt(v, unit))}</span>`;
}

/** Modtagere fra tekst: én pr. linje, "navn; mail", "mail,navn" eller bare mail. */
export function parseRecipients(text = "") {
  const out = [], seen = new Set();
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/[^\s<>,;"]+@[^\s<>,;"]+\.[^\s<>,;"]+/);
    if (!m || seen.has(m[0].toLowerCase())) continue;
    seen.add(m[0].toLowerCase());
    out.push({ email: m[0], name: line.replace(m[0], "").replace(/[<>,;"\t]+/g, " ").trim().slice(0, 160) });
  }
  return out;
}

/** Beskeden i chatten: hører den til i SUCCESS MARKETING? "sure" = nævnt direkte, "maybe" = kun hvis der findes en virksomhed dér. */
export function marketingIntent(text = "") {
  const t = String(text);
  if (/\bsuccess\s+marketing\b/i.test(t) || /\bmarketing\s?-?\s?(director|direktør(en)?)\b/i.test(t)) return "sure";
  if (/\b(start|lav|opret|kør|byg|planlæg|sæt)\b[^.?!]{0,40}\b\p{L}*kampagne\b/iu.test(t)) return "maybe";
  if (/\bmarketing\s?-?(resultat|strategi|rapport|plan|tal|analyse)\p{L}*/iu.test(t)) return "maybe";
  if (/\bfind\b[^.?!]{0,30}\bb2b\b/i.test(t)) return "maybe";
  return "";
}

/** "åbn SUCCESS MARKETING" → siden åbnes i stedet for at blive til en opgave. */
export const opensMarketing = (t = "") => /^\s*(jarvis\s*[,:]?\s*)?((åbn|vis|gå til|start)\s+)?success\s+marketing\s*[.!]?\s*$/i.test(t);
/** Svarer beskeden på "Hvilken virksomhed gælder det?" (ask = {text, names})? Ellers behandles den som en ny besked. */
export function answersChoice(text = "", ask = null) {
  const w = (x) => String(x).toLowerCase().replace(/\b(aps|a\/s|as|i\/s|ivs)\b/g, "").match(/[\p{L}\d]{3,}/gu) || [], t = w(text);
  return !!ask?.names?.length && t.length > 0 && t.length <= 8 && ask.names.some((n) => { const k = w(n); return k.length > 0 && k.every((x) => t.includes(x)) || t.every((x) => k.includes(x)); });
}

/** Skal en opgave sendes afsted herfra? Kort og ærlig opsummering af, hvad der venter på brugeren. */
export function waitingLine(o = {}) {
  const parts = [];
  if (o.waiting) parts.push(`${o.waiting} ting venter på din godkendelse`);
  const c = o.content || {}, n = (k, one, many) => (k === 1 ? `1 ${one}` : `${k} ${many}`);
  if (c.reviewed) parts.push(`${n(c.reviewed, "kontrolleret tekst", "kontrollerede tekster")} er klar til at blive planlagt`);
  if (c.failed) parts.push(`${n(c.failed, "udgivelse", "udgivelser")} fejlede`);
  if (c.uncertain) parts.push(`${n(c.uncertain, "udgivelse", "udgivelser")} skal du selv tjekke på platformen`);
  if (o.pipeline?.due) parts.push(`${n(o.pipeline.due, "lead", "leads")} skal følges op i dag`);
  return parts;
}

export const dt = (s) => (s ? new Date(s).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
export const day = (s) => (s ? new Date(String(s).length === 10 ? s + "T12:00:00" : s).toLocaleDateString("da-DK", { day: "numeric", month: "short", year: "numeric" }) : "");
/** Dato → værdien i et datetime-local-felt, i brugerens egen tid. */
export function localInput(s) { if (!s) return ""; const d = new Date(s); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }

/** Logo: et stiliseret S af to opadgående buer i en ring – eget mærke, ikke JARVIS' orb. */
export function logo(size = 40, id = "mk") {
  return `<svg class="mk-logo" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="SUCCESS MARKETING"><defs><linearGradient id="${id}G" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#B8962E"/><stop offset=".55" stop-color="#D4AF37"/><stop offset="1" stop-color="#F2D57E"/></linearGradient></defs>
    <rect x="2" y="2" width="60" height="60" rx="16" fill="#0A0A0A" stroke="url(#${id}G)" stroke-width="2"/>
    <path d="M44 21.5C41 17.5 36.7 15.5 32 15.5c-6.3 0-11 3.2-11 8.2 0 11 22.5 5.6 22.5 16.6 0 5-4.9 8.2-11.5 8.2-5.2 0-9.7-2.1-12.7-6.2" fill="none" stroke="url(#${id}G)" stroke-width="5" stroke-linecap="round"/>
    <path d="M38.5 12.5 47.5 11.5 48.5 20.5" fill="none" stroke="url(#${id}G)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
