// Investering → fanen Plan: din egen målfordeling og en opsparingsberegner. Rene funktioner + HTML (testes i node).
// Målene og antagelserne er brugerens egne. Jarvis regner på dem og foreslår hverken papirer eller fordeling.
import { da, keyOf, pct, toNum } from "./invest.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const kr = (n) => `${da(n, 0)} kr.`;

/** Saml rækker fra portfolioValue pr. papir (to køb af samme papir = én linje). Papirer uden værdi i kroner er ikke med. */
export function bySymbol(rows = []) {
  const m = new Map();
  for (const r of rows) {
    if (!(r.vaerdi_dkk > 0)) continue;
    const k = keyOf(r.sym), x = m.get(k) || { key: k, sym: r.sym, navn: r.navn || r.sym, vaerdi: 0 };
    x.vaerdi += r.vaerdi_dkk; m.set(k, x);
  }
  return [...m.values()].sort((a, b) => b.vaerdi - a.vaerdi);
}

/** Afstand til målet. maal = { key: procent }. indskud = nye penge i kroner.
 *  forskel = kroner fra målet, når indskuddet er med (plus = mangler, minus = ligger over).
 *  nye = hvordan indskuddet kan deles, så beholdningen kommer tættest på målet UDEN at sælge noget. */
export function targetPlan(papirer = [], maal = {}, indskud = 0) {
  const sum = Math.round(papirer.reduce((s, p) => s + (Number(maal[p.key]) || 0), 0) * 10) / 10;
  const nu = papirer.reduce((s, p) => s + p.vaerdi, 0), ny = Math.max(0, Number(indskud) || 0), ialt = nu + ny;
  if (!papirer.length || !nu) return { ok: false, sum, rows: [] };
  const rows = papirer.map((p) => { const m = Number(maal[p.key]) || 0; return { ...p, nu_pct: (p.vaerdi / nu) * 100, maal_pct: m, forskel: (ialt * m) / 100 - p.vaerdi }; });
  const mangler = rows.reduce((s, r) => s + Math.max(0, r.forskel), 0);
  let rest = Math.round(ny);
  for (const r of rows) r.nye = 0;
  if (ny && mangler) {
    const op = rows.filter((r) => r.forskel > 0).sort((a, b) => b.forskel - a.forskel);
    for (const r of op) { r.nye = Math.floor((ny * r.forskel) / mangler); rest -= r.nye; }
    op[0].nye += rest;                                     // øreafrunding til det papir, der mangler mest
  }
  return { ok: Math.abs(sum - 100) < 0.05, sum, nu, ny, rows, stoerst: Math.max(...rows.map((r) => Math.abs(r.nu_pct - r.maal_pct))) };
}

export function targetHtml(papirer, maal = {}, indskud = 0) {
  if (!papirer.length) return `<div class="card"><h3>Min målfordeling</h3><p class="muted iv-small">Tilføj papirer under "Mine papirer", så kan du skrive, hvor meget hvert papir skal fylde.</p></div>`;
  const sat = papirer.some((p) => Number(maal[p.key]) > 0), t = targetPlan(papirer, maal, indskud);
  const form = `<form class="ivg-form" data-form="maal"><ul>${papirer.map((p, i) => `<li><label for="ivg${i}">${esc(p.navn)}</label><small class="muted">nu ${da(t.rows[i]?.nu_pct, 0)} %</small><input id="ivg${i}" name="m:${esc(p.key)}" inputmode="decimal" value="${maal[p.key] ? da(maal[p.key], maal[p.key] % 1 ? 1 : 0) : ""}" placeholder="%"/></li>`).join("")}</ul>
    <div class="iv-form"><input name="indskud" inputmode="decimal" placeholder="Nye penge i kr. (valgfri)" aria-label="Nye penge i kroner" value="${indskud > 0 ? da(indskud, 0) : ""}"/><button class="btn sub sm">Regn ud</button></div></form>`;
  let svar = "";
  if (sat && !t.ok) svar = `<p class="iv-note">Dine mål giver ${da(t.sum, 1)} % i alt. De skal give 100 %, ${t.sum < 100 ? `så der mangler ${da(100 - t.sum, 1)}` : `så træk ${da(t.sum - 100, 1)} fra`}.</p>`;
  else if (sat) svar = `<h4>Afstand til dit mål${t.ny ? " (når de nye penge er regnet med)" : ""}</h4><ul class="ivs">${t.rows.map((r) => `<li><span>${esc(r.navn)}</span><b>${Math.abs(r.forskel) < 1 ? "rammer målet" : r.forskel > 0 ? `mangler ${kr(r.forskel)}` : `ligger ${kr(-r.forskel)} over`}</b><small class="muted">${da(r.nu_pct, 0)} % nu, mål ${da(r.maal_pct, 0)} %</small></li>`).join("")}</ul>
    ${t.ny ? `<h4>${kr(t.ny)} fordelt uden at sælge noget</h4><ul class="ivs">${t.rows.filter((r) => r.nye > 0).map((r) => `<li><span>${esc(r.navn)}</span><b>${kr(r.nye)}</b></li>`).join("") || `<li><span>Alle papirer rammer allerede målet.</span></li>`}</ul>` : ""}
    <p class="muted iv-small">${t.stoerst < 5 ? "Beholdningen ligger tæt på dit eget mål." : `Det papir, der er længst fra dit mål, er ${da(t.stoerst, 0)} procentpoint ved siden af.`} Kun et regnestykke på de mål, du selv har skrevet. Salg kan koste kurtage og skat, som ikke er med.</p>`;
  return `<div class="card"><h3>Min målfordeling</h3><p class="muted iv-small">Skriv, hvor mange procent hvert papir skal fylde. Jarvis vælger ikke målet for dig.</p>${form}${svar}</div>`;
}

// ---------------- Opsparing ----------------
export const PLAN0 = { start: 0, md: 1000, aar: 15, afkast: 6, udsving: 15, omk: 0.5 };
const MAX = { start: 1e8, md: 1e6, aar: 40, afkast: 20, udsving: 60, omk: 5 };
export function normPlan(v = {}) {
  const g = (k) => { const n = v[k] === "" || v[k] == null ? PLAN0[k] : typeof v[k] === "number" ? v[k] : toNum(v[k]); return Math.min(MAX[k], Math.max(k === "aar" ? 1 : 0, Number.isFinite(n) ? n : PLAN0[k])); };
  return { start: Math.round(g("start")), md: Math.round(g("md")), aar: Math.round(g("aar")), afkast: g("afkast"), udsving: g("udsving"), omk: g("omk") };
}

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const cache = new Map();
/** Simulér opsparingen `n` gange med tilfældige månedsafkast (fast startværdi, så samme tal altid giver samme svar).
 *  afkast = forventet afkast om året før omkostninger, udsving = standardafvigelse om året. Svar pr. år: 10 %, midten og 90 %. */
export function savings(plan, n = 1500) {
  const p = normPlan(plan), ck = JSON.stringify([p, n]);
  if (cache.has(ck)) return cache.get(ck);
  const s = p.udsving / 100 / (1 + p.afkast / 100), mu = (Math.log(1 + p.afkast / 100) - (s * s) / 2 + Math.log(1 - p.omk / 100)) / 12, sm = s / Math.sqrt(12);
  const r = rng(20261223), vals = new Float64Array(n).fill(p.start), aar = [{ aar: 0, lav: p.start, midt: p.start, hoej: p.start, ind: p.start }];
  for (let m = 1; m <= p.aar * 12; m++) {
    for (let i = 0; i < n; i++) { const z = Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()); vals[i] = vals[i] * Math.exp(mu + sm * z) + p.md; }
    if (m % 12 === 0) { const q = Float64Array.from(vals).sort(), at = (x) => Math.round(q[Math.min(n - 1, Math.floor(x * n))]); aar.push({ aar: m / 12, lav: at(0.1), midt: at(0.5), hoej: at(0.9), ind: p.start + p.md * m }); }
  }
  const slut = aar.at(-1), tab = vals.reduce((k, v) => k + (v < slut.ind ? 1 : 0), 0) / n;
  const fast = (a) => { const f = (1 + a) ** (1 / 12); let v = p.start; for (let m = 0; m < p.aar * 12; m++) v = v * f + p.md; return v; };
  const out = { plan: p, aar, slut, tab_pct: Math.round(tab * 100), omk_kr: Math.round(fast(p.afkast / 100) - fast((1 + p.afkast / 100) * (1 - p.omk / 100) - 1)), nutid: Math.round(slut.midt / 1.02 ** p.aar) };
  cache.set(ck, out); if (cache.size > 20) cache.delete(cache.keys().next().value);
  return out;
}

export function fanSvg(aar, w = 640, h = 240) {
  const top = Math.max(1, ...aar.map((a) => Math.max(a.hoej, a.ind))), X = (i) => ((i / (aar.length - 1)) * w).toFixed(1), Y = (v) => (18 + (1 - v / top) * (h - 44)).toFixed(1);
  const sti = (k) => aar.map((a, i) => `${i ? "L" : "M"}${X(i)},${Y(a[k])}`).join("");
  const baand = `${sti("hoej")}${[...aar].reverse().map((a, i) => `L${X(aar.length - 1 - i)},${Y(a.lav)}`).join("")}Z`, s = aar.at(-1);
  return `<svg class="ivf" viewBox="0 0 ${w} ${h}" role="img" aria-label="Efter ${s.aar} år: ${kr(s.lav)} i et dårligt forløb, ${kr(s.midt)} i midten og ${kr(s.hoej)} i et godt forløb. Indbetalt ${kr(s.ind)}"><path class="baand" d="${baand}"/><path class="ind" d="${sti("ind")}"/><path class="midt" d="${sti("midt")}"/>
    <text x="4" y="14">${da(top, 0)} kr.</text><text x="4" y="${h - 6}">i dag</text><text x="${w - 4}" y="${h - 6}" text-anchor="end">om ${s.aar} år</text></svg>`;
}

export function savingsHtml(plan) {
  const r = savings(plan), p = r.plan, s = r.slut;
  const felt = (k, l, v) => `<label>${l}<input name="${k}" inputmode="decimal" value="${v}"/></label>`;
  return `<div class="card"><h3>Hvad kan min opsparing blive til?</h3>
    <form class="ivo" data-form="opspar">${felt("start", "Har i dag (kr.)", da(p.start, 0))}${felt("md", "Pr. måned (kr.)", da(p.md, 0))}${felt("aar", "Antal år", p.aar)}${felt("afkast", "Afkast om året (%)", da(p.afkast, 1))}${felt("udsving", "Udsving om året (%)", da(p.udsving, 1))}${felt("omk", "Omkostninger (% om året)", da(p.omk, 2))}<button class="btn sub sm">Regn ud</button></form>
    <div class="iv-hero"><div class="down"><b>${kr(s.lav)}</b><small>dårligt forløb (1 af 10 ender lavere)</small></div><div><b>${kr(s.midt)}</b><small>i midten</small></div><div class="up"><b>${kr(s.hoej)}</b><small>godt forløb (1 af 10 ender højere)</small></div></div>
    ${fanSvg(r.aar)}
    <p class="iv-small"><span class="ivb-key ivb-k1"></span> midten, med feltet mellem dårligt og godt forløb <span class="ivb-key ivb-k2"></span> det, du selv har sat ind: ${kr(s.ind)}</p>
    <ul class="ivs"><li><span>Risiko for at ende med mindre, end du satte ind</span><b>${r.tab_pct} %</b></li><li><span>Omkostningerne koster ca.</span><b>${kr(r.omk_kr)}</b></li><li><span>Midten i nutidens penge (2 % inflation)</span><b>${kr(r.nutid)}</b></li></ul>
    <p class="muted iv-small">Afkast og udsving er antagelser, du selv kan ændre – ikke en prognose. 1.500 tilfældige forløb, uden skat. I virkeligheden kommer store fald oftere, end beregningen tror.</p></div>`;
}

/** Tekst om gennemsnitslinjerne på grafen: afstand + seneste krydsning i perioden. snit = { "50": [...], "200": [...] } på linje med punkter. */
export function averagesText(punkter = [], snit = null) {
  const a = snit?.["50"] || [], b = snit?.["200"] || [], sidst = punkter.at(-1)?.[1];
  const d = (arr) => { const v = arr.at(-1); return Number.isFinite(v) && v ? (sidst / v - 1) * 100 : null; }, d50 = d(a), d200 = d(b);
  if (!sidst || (d50 == null && d200 == null)) return "";
  let kryds = "";
  for (let i = punkter.length - 1; i > 0 && !kryds; i--) if ([a[i], b[i], a[i - 1], b[i - 1]].every(Number.isFinite) && a[i] > b[i] !== a[i - 1] > b[i - 1])
    kryds = ` 50-dages linjen gik ${a[i] > b[i] ? "over" : "under"} 200-dages linjen ${new Date(punkter[i][0] * 1000).toLocaleDateString("da-DK", { day: "numeric", month: "long" })}.`;
  return `Kursen er ${[d50 != null ? `${pct(d50)} fra 50-dages snittet` : "", d200 != null ? `${pct(d200)} fra 200-dages snittet` : ""].filter(Boolean).join(" og ")}.${kryds}`;
}
