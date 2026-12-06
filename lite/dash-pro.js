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
