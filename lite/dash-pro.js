// Overblik 2.0: nøgletal med små grafer, rigtige grafer (område, donut) og indbakke på forsiden.
// Alt beregnes af appens egne data (rene funktioner, testes i node). Ingen tal opfindes: mangler data, vises "–".
import { esc } from "./md.js";

const kr = (n) => (Number.isFinite(+n) ? Math.round(+n).toLocaleString("da-DK") : "–");
const krShort = (n) => {
  const v = Math.abs(+n || 0);
  if (v >= 1e6) return (n / 1e6).toLocaleString("da-DK", { maximumFractionDigits: 1 }) + " mio.";
  if (v >= 1e4) return Math.round(n / 1e3).toLocaleString("da-DK") + "k";
  return kr(n);
};
const dayKey = (d) => new Date(d).toISOString().slice(0, 10);
const invTotal = (i) => (i.linjer || []).reduce((a, l) => a + (+l.antal || 0) * (+l.pris || 0), 0) * 1.25;
const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

/** Omsætning (faktureret inkl. moms, uden kladder) og betalt pr. måned. Ren funktion. */
export function monthly(business, now = new Date(), n = 6) {
  const out = [];
  for (let k = n - 1; k >= 0; k--) {
    const d = new Date(now.getFullYear(), now.getMonth() - k, 1);
    out.push({ key: monthKey(d), label: d.toLocaleDateString("da-DK", { month: "short" }).replace(".", ""), sum: 0, paid: 0 });
  }
  for (const i of business?.invoices || []) {
    const m = out.find((o) => (i.dato || "").startsWith(o.key));
    if (!m || i.status === "kladde") continue;
    const t = invTotal(i); m.sum += t; if (i.status === "betalt") m.paid += t;
  }
  return out;
}

/** Ændring i procent (null hvis der ikke er noget at sammenligne med). Ren funktion. */
export const delta = (cur, prev) => (prev > 0 ? ((cur - prev) / prev) * 100 : null);

/** Nøgletallene øverst på forsiden. Ren funktion. */
export function computeKpis(st = {}, now = new Date(), { frist = 8 } = {}) {
  const b = st.business || {};
  const m = monthly(b, now, 6);
  const cur = m[m.length - 1], prev = m[m.length - 2];
  const unpaid = (b.invoices || []).filter((i) => i.status === "sendt");
  const today = dayKey(now);
  const overdueInv = unpaid.filter((i) => i.dato && (now - new Date(i.dato)) / 864e5 > (st.settings?.company?.frist || frist));
  const tasks = st.tasks || [];
  const open = tasks.filter((t) => !t.done);
  const late = open.filter((t) => t.due && t.due.slice(0, 10) < today);
  const doneDays = [];
  for (let k = 13; k >= 0; k--) {
    const key = dayKey(new Date(now.getTime() - k * 864e5));
    doneDays.push(tasks.filter((t) => t.done && t.doneAt && dayKey(t.doneAt) === key).length);
  }
  const weekEnd = dayKey(new Date(now.getTime() + 6 * 864e5));
  const week = (b.jobs || []).filter((j) => j.dato >= today && j.dato <= weekEnd && j.status !== "faktureret");
  const weekDays = [];
  for (let k = 0; k < 7; k++) { const key = dayKey(new Date(now.getTime() + k * 864e5)); weekDays.push(week.filter((j) => j.dato === key).length); }
  return {
    revenue: { value: cur.sum, delta: delta(cur.sum, prev?.sum || 0), series: m.map((x) => x.sum), labels: m.map((x) => x.label) },
    unpaid: { value: unpaid.reduce((a, i) => a + invTotal(i), 0), count: unpaid.length, overdue: overdueInv.length },
    tasks: { open: open.length, late: late.length, done14: doneDays.reduce((a, x) => a + x, 0), series: doneDays },
    week: { count: week.length, hours: week.reduce((a, j) => a + (+j.timer || 0), 0), series: weekDays },
    hasBusiness: !!((b.invoices || []).length || (b.jobs || []).length || (b.customers || []).length),
  };
}

// ---------------- grafer (SVG, skalerer, tilgængelige) ----------------

/** Pæne aksetrin (0, 25k, 50k …). Ren funktion. */
export function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

/** Lille linje til nøgletal. Ren funktion. */
export function sparkline(values, { w = 100, h = 28, cls = "" } = {}) {
  const v = (values || []).map((x) => +x || 0);
  if (v.length < 2) return "";
  const max = Math.max(...v), min = Math.min(...v), span = max - min || 1;
  const pts = v.map((x, i) => [(i / (v.length - 1)) * w, h - 2 - ((x - min) / span) * (h - 4)]);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return `<svg class="kpi-spark ${cls}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <polygon points="0,${h} ${line} ${w},${h}" class="fill"/><polyline points="${line}"/></svg>`;
}

/** Områdegraf med akser, gitter og op til to serier. series: [{ name, values, cls }]. Ren funktion. */
export function areaChart(series, labels, { h = 150, fmt = krShort, unit = "kr.", W = 320 } = {}) {
  W = Math.max(240, Math.round(W));
  const P = { l: 40, r: 12, t: 12, b: 22 };
  const all = series.flatMap((s) => s.values.map((x) => +x || 0));
  const max = niceMax(Math.max(0, ...all)), n = labels.length;
  const x = (i) => P.l + (n === 1 ? 0 : (i / (n - 1)) * (W - P.l - P.r));
  const y = (v) => P.t + (1 - v / max) * (h - P.t - P.b);
  const grid = [0, 0.5, 1].map((f) => `<g class="ax"><line x1="${P.l}" x2="${W - P.r}" y1="${y(max * f)}" y2="${y(max * f)}"/><text x="${P.l - 6}" y="${y(max * f) + 3.5}" text-anchor="end">${esc(fmt(max * f))}</text></g>`).join("");
  const xl = labels.map((l, i) => `<text class="xl" x="${x(i)}" y="${h - 6}" text-anchor="middle">${esc(l)}</text>`).join("");
  const paths = series.map((s, si) => {
    const pts = s.values.map((v, i) => `${x(i).toFixed(1)},${y(+v || 0).toFixed(1)}`).join(" ");
    const last = s.values.length - 1;
    return `<g class="ser ${esc(s.cls || "s" + si)}">${si === 0 ? `<polygon class="area" fill-opacity="0.14" points="${x(0)},${y(0)} ${pts} ${x(last)},${y(0)}"/>` : ""}
      <polyline points="${pts}"/>${s.values.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(+v || 0).toFixed(1)}" r="${i === last ? 3.5 : 2.2}"><title>${esc(s.name)} ${esc(labels[i])}: ${esc(kr(v))} ${unit}</title></circle>`).join("")}</g>`;
  }).join("");
  const desc = series.map((s) => `${s.name}: ${s.values.map((v, i) => `${labels[i]} ${kr(v)}`).join(", ")}`).join(". ");
  return `<figure class="chart" data-chart='${esc(JSON.stringify({ series, labels, h, unit }))}'><svg viewBox="0 0 ${W} ${h}" width="${W}" height="${h}" role="img" aria-label="${esc(desc)}">${grid}${paths}${xl}</svg>
    ${series.length > 1 ? `<figcaption class="legend">${series.map((s, si) => `<span class="${esc(s.cls || "s" + si)}"><i></i>${esc(s.name)}</span>`).join("")}</figcaption>` : ""}</figure>`;
}

/** Donut med forklaring. segs: [{ label, value, cls }]. Ren funktion. */
export function donut(segs, { center = "", sub = "" } = {}) {
  const total = segs.reduce((a, s) => a + (+s.value || 0), 0);
  const R = 42, C = 2 * Math.PI * R;
  let off = 0;
  const rings = total ? segs.filter((s) => s.value > 0).map((s) => {
    const len = (s.value / total) * C;
    const el = `<circle class="seg ${esc(s.cls)}" r="${R}" cx="60" cy="60" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"><title>${esc(s.label)}: ${esc(kr(s.value))} kr.</title></circle>`;
    off += len; return el;
  }).join("") : "";
  return `<div class="donut-wrap"><svg class="donut" viewBox="0 0 120 120" role="img" aria-label="${esc(segs.map((s) => `${s.label} ${kr(s.value)} kr.`).join(", "))}">
    <circle class="track" r="${R}" cx="60" cy="60"/>${rings}<text x="60" y="58" text-anchor="middle" class="c1">${esc(center)}</text><text x="60" y="74" text-anchor="middle" class="c2">${esc(sub)}</text></svg>
    <ul class="legend col">${segs.map((s) => `<li class="${esc(s.cls)}"><i></i><span>${esc(s.label)}</span><b>${esc(kr(s.value))} kr.</b></li>`).join("")}</ul></div>`;
}

// ---------------- visning: nøgletal ----------------
const arrow = (d) => (d == null ? "" : `<span class="kpi-delta ${d >= 0 ? "up" : "down"}">${d >= 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(0)} %</span>`);

/** De fire nøgletal. mailUnread: tal, null (henter) eller "off" (ikke forbundet). Ren funktion. */
export function kpiStrip(k, { mailUnread = "off" } = {}) {
  const tile = (go, label, value, sub, extra = "", cls = "") => `<button type="button" class="kpi ${cls}" data-go="${go}">
    <span class="kpi-label">${label}</span><span class="kpi-value">${value}</span><span class="kpi-sub">${sub}</span>${extra}</button>`;
  const mail = mailUnread === "off"
    ? tile("firma", "Ugens vagter", String(k.week.count), k.week.count ? `${kr(k.week.hours)} timer planlagt` : "Ingen planlagt", sparkline(k.week.series, { cls: "alt" }))
    : tile("mail", "Ulæst mail", mailUnread == null ? `<span class="kpi-skel"></span>` : String(mailUnread), mailUnread ? "i indbakken" : mailUnread === 0 ? "Indbakken er tom" : "Henter…", "", "kpi-mail");
  return `<section class="kpis" aria-label="Nøgletal">
    ${tile("firma", "Omsætning", k.hasBusiness ? `${krShort(k.revenue.value)}<small> kr.</small>` : "–", `denne måned ${arrow(k.revenue.delta)}`, sparkline(k.revenue.series))}
    ${tile("firma", "Udestående", k.unpaid.count ? `${krShort(k.unpaid.value)}<small> kr.</small>` : "0", k.unpaid.count ? `${k.unpaid.count} faktura${k.unpaid.count === 1 ? "" : "er"}${k.unpaid.overdue ? ` · <b class="bad">${k.unpaid.overdue} over frist</b>` : ""}` : "Alt er betalt", "", k.unpaid.overdue ? "warn" : "")}
    ${tile("tasks", "Åbne opgaver", String(k.tasks.open), k.tasks.late ? `<b class="bad">${k.tasks.late} overskredet</b>` : `${k.tasks.done14} løst på 14 dage`, sparkline(k.tasks.series, { cls: "alt2" }))}
    ${mail}
  </section>`;
}

// ---------------- visning: indbakke ----------------
const AV = ["#5b8def", "#d4af37", "#4caf7a", "#e0795a", "#a77be0", "#3fb6c9"];
const initials = (s) => String(s || "?").replace(/["<>]/g, "").split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join("") || "?";
const color = (s) => AV[[...String(s || "")].reduce((a, c) => a + c.charCodeAt(0), 0) % AV.length];

/** Kort tid: "14.02", "i går", "3. dec.". Ren funktion. */
export function mailTime(d, now = new Date()) {
  const t = new Date(d);
  if (isNaN(t)) return "";
  if (dayKey(t) === dayKey(now)) return t.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
  if (dayKey(t) === dayKey(new Date(now.getTime() - 864e5))) return "i går";
  return t.toLocaleDateString("da-DK", { day: "numeric", month: "short" });
}

/** Indbakke-liste. Ren funktion. */
export function inboxList(list, now = new Date(), max = 5) {
  const rows = (Array.isArray(list) ? list : list?.messages || []).slice(0, max);
  if (!rows.length) return `<div class="dash-empty compact"><p>Indbakken er tom. 🎉</p></div>`;
  return `<ul class="inbox">${rows.map((m) => {
    const who = m.from_name || m.from || "Ukendt";
    return `<li><button type="button" class="inbox-row ${m.unread ? "unread" : ""}" data-go="mail">
      <span class="av" style="--c:${color(who)}">${esc(initials(who))}</span>
      <span class="ib-main"><span class="ib-top"><b>${esc(who)}</b><time>${esc(mailTime(m.date, now))}</time></span>
      <span class="ib-subj">${esc(m.subject || "(intet emne)")}</span>${m.snippet ? `<span class="ib-snip">${esc(m.snippet)}</span>` : ""}</span>
      ${m.unread ? `<i class="dot" aria-label="Ulæst"></i>` : ""}</button></li>`;
  }).join("")}</ul>`;
}

/** Tegner graferne om i deres rigtige bredde, så tekst og streger har samme størrelse på telefon og computer. */
export function fitCharts(root) {
  root.querySelectorAll("figure.chart[data-chart]").forEach((f) => {
    const w = f.clientWidth;
    if (!w || Math.abs(w - (+f.dataset.w || 0)) < 8) return;
    try {
      const o = JSON.parse(f.dataset.chart);
      const tmp = document.createElement("div");
      tmp.innerHTML = areaChart(o.series, o.labels, { h: w > 520 ? 190 : 160, unit: o.unit, W: w });
      f.replaceChildren(...tmp.firstElementChild.childNodes);
      f.dataset.w = w;
    } catch {}
  });
}

// ---------------- ikoner (stregtegnede, følger temaets farver) ----------------
const P = {
  check: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
  receipt: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9 17h6"/>',
  pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  brief: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 16h15a3 3 0 1 1-3 3M3 12h18"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  coins: '<circle cx="9" cy="9" r="6"/><path d="M15.5 9.5A6 6 0 1 1 9.5 15.5"/>',
  news: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/>',
  book: '<path d="M4 19V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zm0 0a2 2 0 0 0 2 2h13"/>',
  branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 7v10M18 10c0 4-6 3-11 7"/>',
  laptop: '<rect x="4" y="5" width="16" height="11" rx="2"/><path d="M2 20h20"/>',
  code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 4l-4 16"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 3v4M17 5h4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  hourglass: '<path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9"/>',
  note: '<path d="M4 4h16v12l-4 4H4z"/><path d="M16 20v-4h4"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  pages: '<path d="M7 3h8l4 4v14H7z"/><path d="M15 3v4h4M10 12h6M10 16h6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  data: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  reply: '<path d="M9 14 4 9l5-5"/><path d="M20 20v-5a6 6 0 0 0-6-6H4"/>',
  ruler: '<path d="M3 17 17 3l4 4L7 21z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/>',
  home: '<path d="M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  wallet: '<path d="M19 7V5a1.5 1.5 0 0 0-1.5-1.5h-12A2.5 2.5 0 0 0 3 6v12a2.5 2.5 0 0 0 2.5 2.5H19a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2H5.5"/><path d="M16.5 13.7h.01"/>',
  cube: '<path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/>',
};
const KEY_ICON = { today: "check", inbox: "mail", money: "trend", invoices: "receipt", agents: "bot", runs: "pulse", business: "brief", chats: "chat", server: "server",
  weather: "sun", air: "wind", elpris: "bolt", fx: "coins", crypto: "coins", hn: "news", wiki: "book", mynews: "news", websearch: "news", github: "branch", devices: "laptop",
  mail: "mail", code: "code", revenue: "trend", topcustomers: "users", week: "calendar", taskstrend: "check", agentrate: "bot", ai: "spark", clock: "clock",
  countdown: "hourglass", holidays: "calendar", scratch: "note", focus: "target", goal: "target", actions: "grid", pages: "pages", uptime: "globe", source: "data",
  note: "note", checklist: "check", links: "grid", tasks: "check", stat: "trend", kpis: "trend", quick: "grid",
  venter: "bell", leadpipe: "users", tilbudkonv: "receipt", papirkonto: "wallet", kursalarmer: "pulse" };
/** Et ikon som SVG. Ren funktion. */
export function icon(name, cls = "ic") {
  const d = P[name] || P[KEY_ICON[name]] || P.grid;
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
}
