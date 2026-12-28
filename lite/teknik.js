// TEKNIK – rene funktioner (ingen DOM, testes i node): visning af en undersøgelse, dele, fejl og viden, læsning af STL/OBJ og systemdiagram.
// Siden selv er teknik-ui.js, 3D-visningen teknik-3d.js. Al analyse sker på serveren (backend/app/engineering).
import { esc } from "./core.js";
import { md } from "./md.js";

export const STATUS = { identified: ["Genkendt", "ok"], probable: ["Sandsynlig", "warn"], uncertain: ["Usikker", "bad"], unknown: ["Ukendt", "bad"] };
export const KNOW = { verified: ["Efterprøvet", "ok"], manufacturer: ["Fra fabrikanten", "ok"], corroborated: ["Flere kilder", "ok"], user: ["Oplyst af dig", "acc"], single: ["Én kilde", "warn"], hypothesis: ["AI-antagelse", "warn"], outdated: ["Forældet", ""] };
export const LEVEL = { confirmed: ["Bekræftet", "ok"], probable: ["Sandsynlig", "warn"], possible: ["Mulig", ""] };
export const RUN = { queued: "Klar til at gå i gang", running: "I gang", paused: "På pause", needs_input: "Mangler oplysninger", done: "Færdig", failed: "Stoppet", cancelled: "Annulleret" };
export const TABS = [["overblik", "Overblik"], ["fejl", "Fejl"], ["pleje", "Vedligehold"], ["alt", "Dele og viden"]];
export const SECTIONS = [["dele", "Dele"], ["dokumenter", "Dokumenter"], ["model", "3D og CAD"], ["viden", "Alt, jeg ved"]];
const DIFF = { let: "Let", middel: "Middel", svær: "Svær", fagmand: "Kræver fagmand", ukendt: "Ikke vurderet" };

export const pct = (x) => `${Math.round((+x || 0) * 100)} %`;
export const badge = (map, k) => { const [t, c] = map[k] || [k || "", ""]; return `<span class="badge ${c}">${esc(t)}</span>`; };
const day = (s) => { const d = new Date(s || ""); return isNaN(d) ? "" : d.toLocaleDateString("da-DK", { day: "numeric", month: "short", year: "numeric" }); };
const link = (u, t) => (/^https?:\/\//i.test(u || "") ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>` : esc(t));

/** Kilden bag en oplysning: hvem, hvad, hvornår – og det ordrette sted. */
export function evidenceHTML(list = []) {
  if (!list.length) return `<p class="muted">Ingen kilde. Det er AI'ens egen antagelse, og den skal kontrolleres.</p>`;
  return `<ul class="tk-ev">${list.map((e) => `<li>${link(e.url, e.title || e.url || "Kilde")}<small>${[e.origin === "manufacturer" ? "fabrikanten" : e.origin === "user" ? "dig" : e.site, e.doc_version, e.published && `udgivet ${String(e.published).slice(0, 10)}`, e.retrieved_at && `hentet ${String(e.retrieved_at).slice(0, 10)}`].filter(Boolean).map(esc).join(" · ")}</small>${e.quote ? `<q>${esc(e.quote)}</q>` : ""}</li>`).join("")}</ul>`;
}

/** Én oplysning. Status står altid ved siden af teksten. */
export function factHTML(f, { actions = true } = {}) {
  return `<details class="tk-fact" data-fact="${f.id}"><summary><span>${f.name && f.kind !== "connection" ? `<b>${esc(f.name)}</b> ` : ""}${f.kind === "connection" ? `<b>${esc(f.name)}</b> ` : ""}${esc(f.text)}</span>${badge(KNOW, f.status)}</summary>
    <div class="tk-in">${f.conflicts_with ? `<p class="tk-warn">En anden kilde siger noget andet. Bekræft den, der er rigtig.</p>` : ""}${evidenceHTML(f.evidence)}
    ${actions && f.status !== "outdated" ? `<div class="row tk-act"><button class="btn sub sm" type="button" data-ok="${f.id}">Det passer</button><button class="btn ghost sm" type="button" data-no="${f.id}">Det er forkert</button></div>` : ""}</div></details>`;
}

export const safetyHTML = (list = []) => (list.length ? `<div class="tk-safe" role="note">${list.map((s) => `<p><b>${esc(s.name)}.</b> ${esc(s.text)}</p>`).join("")}</div>` : "");

/** Genkendelsen med beviser. Procenten er regnet ud fra beviserne, og de kan foldes ud. */
export function identityHTML(id = {}) {
  if (!id.name) return "";
  const facts = [["Type", id.type], ["Mærke", id.manufacturer], ["Model", id.model], ["Serienummer", id.serial], ...(id.plate_data || []).slice(0, 6).map((d) => [d.name, d.value])].filter(([, v]) => v);
  return `<div class="tk-id"><div class="tk-idh"><h3>${esc(id.name)}</h3>${badge(STATUS, id.status)}</div>
    ${facts.length ? `<dl class="tk-dl">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
    <details class="tk-why"><summary>Sikkerhed ${pct(id.confidence)}. Se hvorfor</summary><div class="tk-in"><ul>${(id.evidence || []).map((e) => `<li>${esc(e.text)} <small>+${Math.round(e.weight * 100)}</small></li>`).join("") || "<li>Ingen beviser endnu</li>"}</ul></div></details>
    ${(id.conflicts || []).map((c) => `<p class="tk-warn">${esc(c)}</p>`).join("")}
    ${(id.damage || []).length ? `<p><b>Set på billederne:</b> ${id.damage.map((d) => esc(d.what + (d.where ? ` (${d.where})` : ""))).join(", ")}</p>` : ""}</div>`;
}

/** Svaret på dit spørgsmål. Indtil kilderne er læst, vises det, der kan ses på billedet, og det står der. */
export function answerHTML(r) {
  if (r.answer?.text) return `<div class="tk-svar">${md(r.answer.text)}${r.answer.sure ? "" : `<p class="tk-warn">Jeg fandt ikke et sikkert svar i kilderne.</p>`}${r.answer.lines?.length ? `<details><summary>Det bygger svaret på</summary><ul class="tk-lines">${r.answer.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></details>` : ""}</div>`;
  const f = r.first || {}, t = [f.text, f.answer].filter(Boolean); if (!t.length || r.diagnosis) return "";
  return `<div class="tk-svar"><p>${t.map(esc).join(" ")}</p><p class="muted tk-lim">Set på billedet, ikke kontrolleret mod kilder${["running", "queued"].includes(r.status) ? " endnu" : ""}.</p></div>`;
}
/** Fremskridt på én linje. Trinene kan foldes ud. */
export function progressHTML(steps = [], status = "running", open = false) {
  const n = steps.length || 1, k = steps.filter((s) => s.status === "done" || s.status === "failed").length, now = steps.filter((s) => s.status === "running").map((s) => s.label);
  return `<div class="tk-prog"><b>${esc(now.join(" · ") || RUN[status] || status)}</b><div class="tk-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${k}" aria-label="Fremskridt"><i style="width:${Math.round((100 * k) / n)}%"></i></div><details ${open ? "open" : ""} data-steps><summary>Trin ${Math.min(k + 1, n)} af ${n}</summary>${stepsHTML(steps, status)}</details></div>`;
}
/** Det dokument, man helst vil åbne: fabrikantens manual til netop modellen først. Ren funktion. */
export const bestManual = (docs = []) => docs.filter((d) => /^https?:/i.test(d.url || "") && !["video", "cad", "page"].includes(d.doc_type)).map((d) => [d, (d.exact_model ? 4 : 0) + (d.origin === "manufacturer" ? 2 : 0) + (/manual|service|user/i.test(`${d.doc_type} ${d.doc_label}`) ? 1 : 0)]).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

/** Dit foto med det, Jarvis har peget på: typeskilt, dele og skader. Kun rammer, AI'en selv har angivet; tallene henviser til listen under billedet. */
export function scanHTML(images = [], marks = [], live = false) {
  if (!images.length) return "";
  const of = (id) => marks.filter((m) => m.id === id), main = [...images].sort((a, b) => of(b).length - of(a).length)[0], M = of(main), p = (v) => `${(v / 10).toFixed(1)}%`;
  return `<figure class="tk-scan${live ? " live" : ""}"><div class="tk-scanimg"><img alt="Dit billede" data-full="${main}">${M.map((m, i) => `<i class="tk-mark ${m.kind}" style="top:${p(m.box[0])};left:${p(m.box[1])};height:${p(m.box[2] - m.box[0])};width:${p(m.box[3] - m.box[1])}"><b>${i + 1}</b></i>`).join("")}<span class="tk-sweep" aria-hidden="true"></span></div>
    ${M.length ? `<ol class="tk-marks">${M.map((m) => `<li class="${m.kind}">${esc(m.label)}${m.note && !["ok", "uklart"].includes(m.note) ? ` <small>${esc(m.note)}</small>` : ""}</li>`).join("")}</ol>` : ""}
    ${images.length > 1 ? `<div class="tk-photos">${images.filter((f) => f !== main).map((f) => `<img alt="Dit billede" data-thumb="${f}">`).join("")}</div>` : ""}</figure>`;
}
/** Nøgletal for en ting: hvor sikker genkendelsen er, og hvor meget Jarvis ved. Kun tal, der findes. */
export function hudHTML(o) {
  const n = Math.round((+o.confidence || 0) * 100), R = 25, C = 2 * Math.PI * R, c = o.counts || {}, doc = Object.entries(c).filter(([k]) => !["hypothesis", "outdated"].includes(k)).reduce((s, [, v]) => s + v, 0);
  const specs = (o.facts || []).filter((f) => f.kind === "spec" && f.name && f.status !== "hypothesis" && f.text.length <= 16).slice(0, 3).map((f) => [f.name, f.text]);
  const tiles = [["Dele", o.components?.length || 0], ["Med kilde", doc], ["Antagelser", c.hypothesis || 0], ["Dokumenter", o.documents?.length || 0], ...specs];
  return `<div class="tk-hud"><div class="tk-ring" role="img" aria-label="Genkendelse ${n} %"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="${R}"/><circle class="v" cx="32" cy="32" r="${R}" stroke-dasharray="${((C * n) / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 32 32)"/></svg><b>${n}</b></div>
    <dl class="tk-stats">${tiles.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></div>`;
}

/** Trinene, mens agenterne arbejder. */
export function stepsHTML(steps = [], status = "running") {
  const mark = { done: "✓", failed: "!", running: "", pending: "" };
  return `<ol class="tk-steps">${steps.map((s) => `<li class="${s.status}"><i aria-hidden="true">${mark[s.status] ?? ""}</i><div><b>${esc(s.label)}</b><small>${esc(s.note || (s.status === "running" ? `${s.agent_name} arbejder` : s.status === "pending" ? (status === "running" ? "Venter" : "Ikke kørt") : ""))}</small></div></li>`).join("")}</ol>`;
}

/** Fejlfinding: niveau, hvorfor, hvordan de skelnes, og hvad man selv kan kontrollere. */
export function diagnosisHTML(d) {
  if (!d?.causes?.length) return "";
  return `<div class="tk-diag" data-diag="${d.id || ""}"><h3>${esc(d.symptom || "Fejlfinding")}</h3>
    ${d.outcome && d.outcome !== "open" ? `<p class="tk-done">${badge({ x: [d.outcome_label ? d.outcome_label[0].toUpperCase() + d.outcome_label.slice(1) : d.outcome, d.outcome === "not_solved" ? "bad" : "ok"] }, "x")} ${esc(d.cause)}${d.note ? `. ${esc(d.note)}` : ""}</p>` : `<p class="muted">Mulige årsager. Ingen er bekræftet, før en kontrol viser det.</p>`}
    ${(d.questions || []).length && (!d.outcome || d.outcome === "open") ? `<p><b>Det ville hjælpe at vide:</b> ${d.questions.map(esc).join(" ")}</p>` : ""}
    ${d.causes.map((c, i) => `<details class="tk-cause ${c.tested === "ruled_out" ? "out" : c.level}" ${i ? "" : "open"}><summary><span><b>${esc(c.name)}</b>${c.component ? `<small>${esc(c.component)}</small>` : ""}</span>${c.tested === "ruled_out" ? `<span class="badge">Udelukket</span>` : badge(LEVEL, c.level)}</summary><div class="tk-in">
      <p>${esc(c.why)}</p>${c.distinguish ? `<p><b>Sådan skelner du:</b> ${esc(c.distinguish)}</p>` : ""}${c.solved_before ? `<p class="tk-done">Den fejl har løst det samme før.</p>` : ""}
      ${c.checks?.length ? `<b>Kontrollér selv</b><ol>${c.checks.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : ""}
      ${c.professional_checks?.length ? `<b>Kun for en fagmand</b><ul>${c.professional_checks.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      ${c.confirmed_when ? `<p><b>Bekræftet, når:</b> ${esc(c.confirmed_when)}</p>` : ""}${c.evidence?.length ? evidenceHTML(c.evidence) : `<p class="muted">Ingen kilde om netop denne fejl.</p>`}
      ${d.id ? `<div class="row tk-act"><button class="btn sm" type="button" data-plan="${i}">Lav reparationsplan</button><button class="btn sub sm" type="button" data-out="confirmed" data-i="${i}">Kontrollen viste fejlen</button><button class="btn ghost sm" type="button" data-out="ruled_out" data-i="${i}">Udeluk</button></div>` : ""}</div></details>`).join("")}
    ${d.plan ? planHTML(d.plan, d) : ""}</div>`;
}

export function planHTML(p, d = {}) {
  const ol = (t, xs) => (xs?.length ? `<b>${t}</b><ol>${xs.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : "");
  return `<section class="tk-plan"><h3>Plan: ${esc(p.cause)}</h3><p>${badge(LEVEL, p.cause_level)} <span class="badge ${p.professional ? "bad" : ""}">${esc(DIFF[p.difficulty] || p.difficulty)}</span>${p.time ? ` <span class="badge">${esc(p.time)}</span>` : ""}</p>
    <p>${esc(p.solution)}</p>${p.from_manufacturer ? "" : `<p class="muted">Planen bygger ikke på fabrikantens egen vejledning.</p>`}${safetyHTML(p.safety)}
    ${ol("Først", p.before)}${ol("Trin", p.steps)}${p.professional_steps?.length ? `<b>Det skal en fagmand gøre</b><ul>${p.professional_steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    ${p.tools?.length ? `<p><b>Værktøj:</b> ${p.tools.map(esc).join(", ")}</p>` : ""}
    ${p.parts?.length ? `<b>Dele</b><ul>${p.parts.map((x) => `<li>${esc(x.name)}${x.part_number ? ` <code>${esc(x.part_number)}</code>` : ` <small class="muted">delnummer ikke fundet</small>`}</li>`).join("")}</ul>` : ""}
    ${ol("Tjek bagefter", p.verify)}${p.evidence?.length ? `<details><summary>Kilder til planen</summary>${evidenceHTML(p.evidence)}</details>` : ""}
    ${d.id ? `<div class="row tk-act"><button class="btn sm" type="button" data-out="solved" data-i="${p.cause_index ?? 0}">Det løste fejlen</button><button class="btn sub sm" type="button" data-out="not_solved" data-i="${p.cause_index ?? 0}">Det hjalp ikke</button></div>` : ""}</section>`;
}

/** Det, der kan siges om en CAD-fil – og hvad der ikke kan. */
export function cadHTML(c, id = "") {
  const size = c.size ? c.size.map((x) => (+x).toLocaleString("da-DK")).join(" × ") + (c.units ? ` ${c.units}` : "") : "";
  const kids = {}; for (const a of c.assembly || []) (kids[a.parent] ||= []).push(a);
  const roots = Object.keys(kids).filter((p) => !(c.assembly || []).some((a) => a.child === p));
  const tree = (n, k, seen = []) => `<li>${esc(n)}${k > 1 ? ` <small>${k} stk.</small>` : ""}${kids[n] && !seen.includes(n) && seen.length < 8 ? `<ul>${kids[n].map((a) => tree(a.child, a.count, [...seen, n])).join("")}</ul>` : ""}</li>`;
  return `<div class="card tk-cad"><h3>${esc(c.name)}</h3><p class="muted">${esc(c.format)}${size ? ` · ${esc(size)}` : ""}</p>${id && /^(STL|OBJ)$/.test(c.format) ? `<button class="btn sm" type="button" data-view3d="${id}" data-fmt="${esc(c.format)}">Vis i 3D</button>` : ""}
    <ul>${(c.facts || []).map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
    ${roots.length ? `<b>Samling</b><ul class="tk-tree">${roots.map((r) => tree(r, 1)).join("")}</ul>` : c.parts?.length ? `<details><summary>${c.parts.length} dele</summary><ul>${c.parts.map((p) => `<li>${esc(p.name)}${p.count > 1 ? ` <small>${p.count} stk.</small>` : ""}${p.size ? ` <small>${p.size.map((x) => (+x).toLocaleString("da-DK")).join(" × ")}</small>` : ""}</li>`).join("")}</ul></details>` : ""}
    ${c.dimensions?.length ? `<details><summary>${c.dimensions.length} mål</summary><ul>${c.dimensions.map((d) => `<li>${esc(d.text ? d.text + " " : "")}${(+d.value).toLocaleString("da-DK")} ${esc(d.unit || "")}</li>`).join("")}</ul></details>` : ""}
    ${c.texts?.length ? `<details><summary>Tekst på tegningen</summary><p>${c.texts.map(esc).join(" · ")}</p></details>` : ""}
    ${(c.limits || []).map((l) => `<p class="muted tk-lim">${esc(l)}</p>`).join("")}</div>`;
}

/** Principskitse: delene i en ring med deres forbindelser. Viser sammenhæng, ikke mål eller placering. Ren funktion. */
export function systemSVG(parts = [], links = []) {
  const used = new Set(links.flatMap((l) => [l.from, l.to]));
  const P = [...parts.filter((p) => used.has(p.name)), ...parts.filter((p) => !used.has(p.name))].slice(0, 10);
  if (P.length < 2) return "";
  const W = 360, R = 118, H = 330, cx = W / 2, cy = H / 2, at = Object.fromEntries(P.map((p, i) => { const a = -Math.PI / 2 + (i / P.length) * 2 * Math.PI; return [p.name, [cx + R * 1.02 * Math.cos(a), cy + R * Math.sin(a)]]; }));
  const cut = (t) => (t.length > 17 ? t.slice(0, 16) + "…" : t);
  const lines = links.filter((l) => at[l.from] && at[l.to]).map((l) => { const [a, b] = [at[l.from], at[l.to]], mx = (a[0] + b[0]) / 2 + (cx - (a[0] + b[0]) / 2) * 0.35, my = (a[1] + b[1]) / 2 + (cy - (a[1] + b[1]) / 2) * 0.35; return `<path d="M${a[0].toFixed(1)} ${a[1].toFixed(1)}Q${mx.toFixed(1)} ${my.toFixed(1)} ${b[0].toFixed(1)} ${b[1].toFixed(1)}"><title>${esc(`${l.from} → ${l.to}: ${l.how || ""}`)}</title></path>`; }).join("");
  const nodes = P.map((p) => { const [x, y] = at[p.name], w = Math.max(52, cut(p.name).length * 6.7 + 16), X = Math.max(w / 2 + 2, Math.min(W - w / 2 - 2, x)); return `<g role="button" tabindex="0" data-comp="${p.id ?? ""}" transform="translate(${X.toFixed(1)} ${y.toFixed(1)})"><rect x="${(-w / 2).toFixed(1)}" y="-17" width="${w.toFixed(1)}" height="34" rx="9"/><text y="4">${esc(cut(p.name))}</text><title>${esc(p.name)}</title></g>`; }).join("");
  return `<svg class="tk-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Principskitse over delene og deres forbindelser">${lines}${nodes}</svg>`;
}

/** Komponentens side. */
export function componentHTML(c, kinds = {}) {
  const order = ["function", "principle", "connection", "effect", "failure", "diagnostic", "repair", "replacement", "part_number", "spec", "material", "note"];
  const rows = order.filter((k) => c.profile?.[k]?.length);
  return `<div class="tk-comp"><div class="tk-idh"><h3>${esc(c.name)}</h3>${c.seen ? `<span class="badge acc">Set på dit billede</span>` : ""}</div>${c.category ? `<p class="muted">${esc(c.category)}</p>` : ""}
    ${rows.map((k) => `<section><h4>${esc(kinds[k] || k)}</h4>${c.profile[k].map((f) => factHTML(f)).join("")}</section>`).join("") || `<p class="muted">Jeg ved ikke noget om delen endnu. Spørg, eller undersøg tingen igen med flere billeder.</p>`}
    ${c.used_by?.length ? `<p><b>Bruges af:</b> ${c.used_by.map((u) => esc(u.component)).join(", ")}</p>` : ""}
    ${c.same_kind_in?.length ? `<p><b>Samme slags del i:</b> ${c.same_kind_in.map((s) => `<button class="tk-link" type="button" data-obj="${s.object_id}">${esc(s.object)}</button>`).join(" ")}</p>` : ""}</div>`;
}

export const docsHTML = (docs = []) => (docs.length ? `<div class="tk-docs">${docs.map((d) => `<article><div>${link(d.url, d.title)}</div><small>${[d.doc_label, d.origin === "manufacturer" ? "fabrikantens egen" : d.site, d.doc_version, d.published && `udgivet ${String(d.published).slice(0, 10)}`, `hentet ${String(d.retrieved_at || "").slice(0, 10)}`].filter(Boolean).map(esc).join(" · ")}</small>${d.exact_model ? "" : `<small class="tk-lim">Nævner ikke netop din model</small>`}</article>`).join("")}</div>` : `<p class="muted">Ingen dokumenter fundet endnu. Har du manualen, så tilføj den som fil.</p>`);

export const rowHTML = (x, kind) => `<button class="tk-row" type="button" data-${kind}="${x.id}">${x.cover ? `<img alt="" data-thumb="${x.cover}">` : `<span class="tk-ph" aria-hidden="true"></span>`}<span><b>${esc(x.owned?.nickname || x.name || x.title)}</b><small>${kind === "inv" ? `${[RUN[x.status] || x.status, day(x.created_at)].filter(Boolean).map(esc).join(" · ")}` : `${x.owned?.nickname ? esc(x.name) : esc(x.domain_label)}${x.owned?.place ? ` · ${esc(x.owned.place)}` : ""} · ${x.documented || 0} oplysninger med kilde`}</small></span></button>`;
export const explainHTML = (o) => (o.system?.explanation ? `<section><h3>Sådan virker den</h3>${md(o.system.explanation)}<p class="muted tk-lim">Forklaringen er skrevet af AI ud fra kilderne og dens egen viden.</p></section>` : "");

// ---------------- 3D-filer i browseren ----------------
/** STL (binær eller tekst) → Float32Array med 9 tal pr. trekant. */
export function parseSTL(buf) {
  const dv = new DataView(buf), n = buf.byteLength >= 84 ? dv.getUint32(80, true) : -1;
  if (n >= 0 && buf.byteLength === 84 + n * 50) {
    const out = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) out[i * 9 + k] = dv.getFloat32(84 + i * 50 + 12 + k * 4, true);
    return [{ name: "", tris: out }];
  }
  const v = [...new TextDecoder().decode(buf).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].flatMap((m) => [+m[1], +m[2], +m[3]]);
  if (!v.length || v.some((x) => !isFinite(x))) throw new Error("Filen kunne ikke læses som STL");
  return [{ name: "", tris: Float32Array.from(v.slice(0, Math.floor(v.length / 9) * 9)) }];
}
export function parseOBJ(text) {
  const vs = [], g = new Map(); let cur = "";
  for (const ln of String(text).split(/\r?\n/)) {
    const p = ln.trim().split(/\s+/);
    if (p[0] === "v") vs.push([+p[1], +p[2], +p[3]]);
    else if ((p[0] === "o" || p[0] === "g") && p[1]) cur = p.slice(1).join(" ");
    else if (p[0] === "f") { const q = p.slice(1).map((x) => { const i = parseInt(x, 10); return vs[i > 0 ? i - 1 : vs.length + i]; }); if (q.some((x) => !x)) throw new Error("Filen kunne ikke læses som OBJ"); if (!g.has(cur)) g.set(cur, []); for (let i = 1; i + 1 < q.length; i++) g.get(cur).push(...q[0], ...q[i], ...q[i + 1]); }
  }
  if (!g.size) throw new Error("Filen indeholder ingen flader");
  return [...g].map(([name, t]) => ({ name, tris: Float32Array.from(t) }));
}
/** Deler et net i de stykker, der ikke hænger sammen. Største først. Ren funktion. */
export function splitBodies(tris) {
  const id = new Map(), par = [], n = tris.length / 9, v = new Uint32Array(n * 3);
  const find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  for (let i = 0; i < n * 3; i++) { const k = `${tris[i * 3].toFixed(4)},${tris[i * 3 + 1].toFixed(4)},${tris[i * 3 + 2].toFixed(4)}`; let x = id.get(k); if (x === undefined) { x = par.length; id.set(k, x); par.push(x); } v[i] = x; }
  for (let i = 0; i < n; i++) { const a = find(v[i * 3]); par[find(v[i * 3 + 1])] = a; par[find(v[i * 3 + 2])] = a; }
  const out = new Map();
  for (let i = 0; i < n; i++) { const r = find(v[i * 3]); if (!out.has(r)) out.set(r, []); out.get(r).push(i); }
  return [...out.values()].sort((a, b) => b.length - a.length).map((ix) => { const t = new Float32Array(ix.length * 9); ix.forEach((i, k) => t.set(tris.subarray(i * 9, i * 9 + 9), k * 9)); return t; });
}
export function bounds(tris) { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < tris.length; i++) { const k = i % 3; if (tris[i] < lo[k]) lo[k] = tris[i]; if (tris[i] > hi[k]) hi[k] = tris[i]; } return { lo, hi, size: hi.map((h, i) => h - lo[i]), mid: hi.map((h, i) => (h + lo[i]) / 2) }; }
/** Fil → dele med navn, trekanter og mål. Over 60 løse stykker samles resten i én del. */
export function modelParts(buf, fmt) {
  const src = fmt === "OBJ" ? parseOBJ(new TextDecoder().decode(buf)) : parseSTL(buf);
  let P = src.length > 1 ? src : splitBodies(src[0].tris).map((tris) => ({ name: "", tris }));
  if (P.length > 60) { const rest = P.slice(59), all = new Float32Array(rest.reduce((n, p) => n + p.tris.length, 0)); let o = 0; for (const p of rest) { all.set(p.tris, o); o += p.tris.length; } P = [...P.slice(0, 59), { name: "Øvrige smådele", tris: all }]; }
  return P.map((p, i) => ({ ...p, name: p.name || `Del ${i + 1}`, ...bounds(p.tris) }));
}
/** Hvor langt hver del flyttes, når modellen skilles ad (k = 0–1): væk fra midten, og dele i midten langs den længste led. */
export function explodeOffset(part, whole, k) {
  const big = Math.max(...whole.size, 1e-6), d = part.mid.map((m, i) => m - whole.mid[i]), len = Math.hypot(...d);
  if (len < big * 0.02) { const ax = whole.size.indexOf(big); return [0, 1, 2].map((i) => (i === ax && part.index ? k * big * 0.35 * part.index : 0)); }
  return d.map((x) => x * k * 1.4);
}

// ---------------- chatten ----------------
/** Kort svar i chatten på "hvad ved du om …". */
export async function runTeknik(a, api) {
  const q = String(a.q || a.ting || "").trim().slice(0, 300);
  if (q.length < 2) return { ok: false, text: "Skriv, hvad jeg skal slå op." };
  let r; try { r = await api.get(`/api/engineering/knowledge?q=${encodeURIComponent(q)}`); } catch (e) { return { ok: false, text: `Kunne ikke slå op: ${e.message}` }; }
  const objs = r.objects || [], rows = (r.results || []).slice(0, 12);
  if (!objs.length && !rows.length) return { ok: true, text: `Jeg har ikke undersøgt "${q}" før. Brugeren kan tage et billede på siden Teknik, så undersøger jeg det.`, html: `<p><button class="btn sub sm" type="button" data-go-page="teknik">Undersøg den i Teknik</button></p>` };
  return { ok: true, text: `Kendte ting: ${objs.map((o) => `${o.name} (${o.status_label}, ${o.documented} oplysninger med kilde)`).join("; ") || "ingen direkte"}\n${rows.map((f) => `- ${f.object}${f.component ? " / " + f.component : ""}: ${f.kind_label} ${f.name} ${f.text} [${f.status_label}${f.evidence?.[0]?.url ? ", " + f.evidence[0].url : ""}]`).join("\n")}\nSkriv status med ved hver oplysning. AI-antagelser er ikke fakta.`.slice(0, 6000),
    html: objs.map((o) => `<button class="btn sub sm" type="button" data-teknik-obj="${o.id}">Åbn ${esc(o.name)}</button>`).join(" ") };
}
