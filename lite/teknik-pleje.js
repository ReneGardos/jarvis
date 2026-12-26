// Teknik: vedligehold, logbog, garanti, guidet fejlfinding, rapport og QR-mærkat. HTML og regler som rene funktioner; knapperne bindes nederst.
import { $, $$, download, esc, toast } from "./core.js";
import { KNOW, badge, evidenceHTML, pct } from "./teknik.js";

const DAY = { late: ["Overskredet", "bad"], today: ["I dag", "warn"], soon: ["Snart", "warn"], ok: ["", ""] };
export const da = (s) => { const m = String(s || "").match(/^(\d{4})-(\d\d)-(\d\d)/); return m ? `${+m[3]}.${+m[2]}.${m[1]}` : ""; };
export const kr = (x) => (+x || 0).toLocaleString("da-DK", { minimumFractionDigits: Number.isInteger(+x || 0) ? 0 : 2, maximumFractionDigits: 2 }) + " kr.";
/** 90 → "hver 3. måned", 365 → "en gang om året". */
export function every(d) { const y = d / 365, m = d / 30.4; if (Math.abs(y - Math.round(y)) < 0.03 && y >= 0.97) return Math.round(y) === 1 ? "en gang om året" : `hvert ${Math.round(y)}. år`; if (Math.abs(m - Math.round(m)) < 0.08 && m >= 0.9) return Math.round(m) === 1 ? "en gang om måneden" : `hver ${Math.round(m)}. måned`; return d % 7 === 0 ? (d === 7 ? "en gang om ugen" : `hver ${d / 7}. uge`) : d === 1 ? "hver dag" : `hver ${d}. dag`; }

export const dueHTML = (list = []) => (list.length ? `<h3>Det er der tid til</h3><div class="tk-grid">${list.map((x) => `<button class="tk-row tk-duerow" type="button" data-care="${x.object_id}"><span><b>${esc(x.title)}</b><small>${esc(x.object)} · ${da(x.next_due)}</small></span>${badge(DAY, x.due)}</button>`).join("")}</div>` : "");

const F = [["nickname", "Kaldenavn", "text", "Vaskemaskinen"], ["place", "Placering", "text", "Bryggers"], ["serial", "Serienummer", "text", ""], ["bought", "Købt", "date", ""], ["warranty_until", "Garanti til", "date", ""], ["price", "Pris", "text", ""], ["shop", "Købt hos", "text", ""]];
export function ownedHTML(o = {}) {
  const rows = F.filter(([k]) => o[k]).map(([k, l, t]) => `<div><dt>${l}</dt><dd>${esc(t === "date" ? da(o[k]) : o[k])}</dd></div>`).join("");
  return `<div class="card tk-own"><h3>Min ting</h3>${rows ? `<dl class="tk-dl">${rows}</dl>` : ""}<details><summary>${rows ? "Ret" : "Tilføj placering, købsdato og garanti"}</summary><form class="tk-in" data-owned><div class="tk-two">${F.map(([k, l, t, ph]) => `<label>${l}<input name="${k}" type="${t}" value="${esc(o[k] || "")}" placeholder="${ph}" maxlength="80"></label>`).join("")}</div><button class="btn sub" type="submit">Gem</button></form></details></div>`;
}

export function careHTML(c, now = new Date()) {
  const idag = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const items = c.items.map((s) => `<details class="tk-svc"><summary><span><b>${esc(s.title)}</b><small>${esc(every(s.interval_days))} · næste ${da(s.next_due)}</small></span>${badge(DAY, s.due) === `<span class="badge "></span>` ? "" : badge(DAY, s.due)}</summary><div class="tk-in">
    ${s.professional ? `<p class="tk-warn">Skal gøres af en fagmand.</p>` : ""}${s.how ? `<p>${esc(s.how)}</p>` : ""}<p>${badge(KNOW, s.status)} <small class="muted">${s.status === "hypothesis" ? "Intervallet er et almindeligt skøn og står ikke i en kilde." : s.last_done ? `Sidst gjort ${da(s.last_done)}` : "Ikke gjort endnu"}</small></p>${s.evidence?.length ? evidenceHTML(s.evidence) : ""}
    <form data-done="${s.id}"><div class="tk-two"><label>Dato<input type="date" name="day" value="${idag}" max="${idag}"></label><label>Pris i kr.<input name="cost" inputmode="decimal" autocomplete="off"></label></div><input name="note" maxlength="1000" placeholder="Bemærkning" aria-label="Bemærkning"><div class="row tk-act"><button class="btn sm" type="submit">Gjort</button><button class="btn ghost sm" type="button" data-svcdel="${s.id}">Fjern</button></div></form></div></details>`).join("");
  return `<div class="card"><h3>Vedligehold</h3>${items || `<p class="muted">Ingen opgaver endnu.</p>`}<div class="row tk-act"><button class="btn sm" type="button" data-suggest>Foreslå ud fra manualen</button></div>
    <details><summary>Tilføj selv</summary><form class="tk-in" data-svcnew><label>Hvad<input name="title" maxlength="120" required placeholder="Rens filteret"></label><div class="tk-two"><label>Hvor tit<select name="interval_days">${[[7, "Hver uge"], [30, "Hver måned"], [91, "Hver 3. måned"], [182, "Hvert halve år"], [365, "Hvert år"], [730, "Hvert 2. år"]].map(([d, l]) => `<option value="${d}" ${d === 182 ? "selected" : ""}>${l}</option>`).join("")}</select></label><label>Sidst gjort<input type="date" name="last_done" max="${idag}"></label></div><button class="btn sub" type="submit">Tilføj</button></form></details>
    <p class="muted tk-lim">Har du sagt ja til notifikationer, får du besked på dagen, også når Jarvis er lukket.</p></div>
    <div class="card"><h3>Logbog</h3>${c.cost ? `<p><b>${kr(c.cost)}</b> <span class="muted">brugt i alt</span></p>` : ""}<form data-lognew><textarea name="text" rows="2" maxlength="4000" required aria-label="Hvad skete der" placeholder="Skiftede remmen"></textarea><div class="tk-two"><label>Dato<input type="date" name="day" value="${idag}"></label><label>Pris i kr.<input name="cost" inputmode="decimal" autocomplete="off"></label></div><button class="btn sub" type="submit">Skriv i logbogen</button></form>
    ${c.log.length ? `<ul class="tk-log">${c.log.map((x) => `<li><span><b>${da(x.day)}</b> ${x.kind === "sound" ? `Lydmåling${x.data.normal ? " (normal)" : ""}${x.data.situation ? `, ${esc(x.data.situation)}` : ""}` : esc(x.text)}${x.cost ? ` <small>${kr(x.cost)}</small>` : ""}</span><button class="btn ghost sm" type="button" data-logdel="${x.id}" aria-label="Slet posten">Slet</button></li>`).join("")}</ul>` : ""}</div>`;
}

// ---------------- lyd ----------------
export function soundHTML(log = []) {
  const s = log.filter((x) => x.kind === "sound"), n = s.find((x) => x.data.normal);
  return `<div class="card tk-sound"><h3>Mål lyden</h3><p class="muted">Hold telefonen samme sted hver gang, cirka 20 cm fra maskinen. ${n ? `Jeg sammenligner med den normale lyd fra ${da(n.day)}.` : "Mål også, når den kører, som den skal. Så kan jeg høre forskellen senere."}</p>
    <input data-sit maxlength="120" placeholder="Hvornår: fx centrifugering" aria-label="Situation"><label class="tk-check"><input type="checkbox" data-normal> Den kører normalt nu</label><button class="btn" type="button" data-rec>Mål i 8 sekunder</button><div class="tk-snd" role="status"></div></div>`;
}
export function soundResultHTML(m, diff, normal) {
  const top = Math.max(...m.bands), names = ["Dyb rumlen", "Brummen", "Lav støj", "Mellemtoner", "Høje toner", "Hvin"];
  return `<div class="tk-bars" role="img" aria-label="Hvor lyden ligger">${m.bands.map((b, i) => `<div><span>${names[i]}</span><i style="width:${Math.max(2, Math.round(100 + ((b - top) * 100) / 40))}%"></i></div>`).join("")}</div>
    <p>${m.peaks.length ? `<b>Tydeligste toner:</b> ${m.peaks.slice(0, 4).map((p) => `${p.hz.toLocaleString("da-DK", { maximumFractionDigits: 0 })} Hz`).join(", ")}` : "Ingen tydelige toner, kun støj."}${m.beat_strength >= 0.35 ? `<br><b>Rytme:</b> ${m.beat_hz.toLocaleString("da-DK")} slag i sekundet` : ""}</p>
    ${diff ? (diff.length ? `<b>Forskel fra normalt</b><ul>${diff.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>` : `<p>Den lyder som den normale måling.</p>`) : normal ? `<p>Gemt som den normale lyd.</p>` : `<p class="muted">Der er ingen normal måling at sammenligne med endnu.</p>`}<p class="muted tk-lim">Målingen er gemt og bruges, når du leder efter en fejl. Den siger ikke i sig selv, hvad der er galt.</p>`;
}

// ---------------- guidet fejlfinding ----------------
/** Næste årsag at kontrollere: den mest sandsynlige, der ikke er testet eller sprunget over. null = færdig. Ren funktion. */
export function nextCause(d, skipped = []) {
  if (d.causes.some((c) => c.level === "confirmed")) return null;
  const i = d.causes.findIndex((c, k) => !c.tested && !skipped.includes(k)); return i < 0 ? null : i;
}
export function guideHTML(d, skipped = []) {
  const i = nextCause(d, skipped), out = d.causes.filter((c) => c.tested === "ruled_out").length, ok = d.causes.findIndex((c) => c.level === "confirmed");
  if (i === null) return ok >= 0 ? `<h3>Fundet: ${esc(d.causes[ok].name)}</h3><p>Din kontrol viste fejlen. Næste skridt er en plan.</p><button class="btn" type="button" data-gplan="${ok}">Lav reparationsplan</button>`
    : `<h3>Ingen af årsagerne kunne bekræftes</h3><p>${out} af ${d.causes.length} er udelukket${skipped.length ? `, og ${skipped.length} er sprunget over` : ""}. Mål lyden, tag flere billeder, eller lad en fagmand se på den.</p><button class="btn sub" type="button" data-gend>Luk guiden</button>`;
  const c = d.causes[i], n = out + skipped.length + 1;
  return `<p class="muted">Kontrol ${n} af ${d.causes.length}</p><h3>${esc(c.name)}</h3>${c.checks?.length ? `<ol>${c.checks.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : `<p>Den her kan du ikke kontrollere selv.</p>`}
    ${c.professional_checks?.length ? `<p class="tk-warn">En fagmand skal kontrollere: ${c.professional_checks.map(esc).join("; ")}</p>` : ""}${c.confirmed_when ? `<p><b>Det er fejlen, hvis:</b> ${esc(c.confirmed_when)}</p>` : ""}
    <div class="tk-yn"><button class="btn" type="button" data-g="confirmed" data-i="${i}">Ja, det passer</button><button class="btn sub" type="button" data-g="ruled_out" data-i="${i}">Nej</button><button class="btn ghost" type="button" data-g="skip" data-i="${i}">Kan ikke tjekke</button></div>`;
}

// ---------------- rapport og mærkat ----------------
/** Rapport som tekst (# = overskrift). Status står ved hver oplysning, så en antagelse ikke bliver til fakta på papir. */
export function reportText(o, c) {
  const st = (s) => KNOW[s]?.[0] || s, L = [], own = F.filter(([k]) => c.owned[k]).map(([k, l, t]) => `${l}: ${t === "date" ? da(c.owned[k]) : c.owned[k]}`);
  const sec = (h, rows) => { if (rows.length) L.push(`# ${h}`, ...rows, ""); };
  sec("Ting", [[o.type, o.manufacturer, o.model].filter(Boolean).join(", "), `Genkendelse: ${o.status_label}, ${pct(o.confidence)}`, ...own, o.summary].filter(Boolean));
  sec("Sikkerhed", (o.safety || []).map((s) => `${s.name}: ${s.text}`));
  if (o.system?.explanation) sec("Sådan virker den (skrevet af AI)", [o.system.explanation]);
  sec("Oplysninger", o.facts.filter((f) => f.status !== "hypothesis" && f.kind !== "connection").map((f) => `- ${f.component ? f.component + ": " : ""}${f.name ? f.name + ". " : ""}${f.text} [${st(f.status)}]`));
  sec("Vedligehold", c.items.map((s) => `- ${s.title}, ${every(s.interval_days)}, næste ${da(s.next_due)}${s.professional ? ", fagmand" : ""} [${st(s.status)}]`));
  sec("Fejl og reparationer", o.diagnoses.map((d) => `- ${d.symptom}: ${d.cause ? `${d.cause} (${d.outcome_label})` : "ikke afsluttet"}`));
  sec(`Logbog${c.cost ? `, ${kr(c.cost)} i alt` : ""}`, c.log.filter((x) => x.kind !== "sound").map((x) => `- ${da(x.day)} ${x.text}${x.cost ? ` (${kr(x.cost)})` : ""}`));
  sec("Dokumenter", o.documents.slice(0, 15).map((d) => `- ${d.title}${d.origin === "manufacturer" ? " (fabrikanten)" : ""}: ${d.url}`));
  return L.join("\n");
}
export const fileName = (o) => (c => c || "Ting")(`${o.owned?.nickname || o.name}`.replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60));
export const linkTo = (id, loc = location) => `${loc.origin}${loc.pathname.replace(/index\.html$/, "")}#teknik=${id}`;
async function labelPng(o) {
  const { qrMatrix } = await import("./qr.js"), q = qrMatrix(linkTo(o.id)), W = 900, H = 420, k = Math.floor(340 / (q.size + 8)), c = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = c.getContext("2d"), pad = Math.floor((H - k * (q.size + 8)) / 2);
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); g.fillStyle = "#000"; q.modules.forEach((r, y) => r.forEach((on, x) => on && g.fillRect(pad + (x + 4) * k, pad + (y + 4) * k, k, k)));
  const x = pad * 2 + k * (q.size + 8), lines = []; g.font = "700 46px system-ui, sans-serif"; for (const w of (o.owned?.nickname || o.name).split(" ")) { const t = lines.length ? `${lines.at(-1)} ${w}` : w; if (lines.length && g.measureText(t).width <= W - x - 30) lines[lines.length - 1] = t; else lines.push(w); }
  let y = 110; for (const l of lines.slice(0, 3)) { g.fillText(l, x, y, W - x - 30); y += 56; } g.font = "400 32px system-ui, sans-serif"; for (const l of [o.owned?.place, o.model, "Scan for manual og logbog"].filter(Boolean)) { g.fillText(l, x, y + 8, W - x - 30); y += 46; }
  return new Promise((r) => c.toBlob(r, "image/png"));
}
/** Telefonens Del-menu, når den findes (gem i Filer, print, send) – ellers almindelig download. */
export async function give(blob, name) { const f = new File([blob], name, { type: blob.type }); if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [f] })) { try { return await navigator.share({ files: [f] }); } catch (e) { if (e.name === "AbortError") return; } } download(name, blob); }
export async function saveReport(o, c) { const { textPdf } = await import("./pdf.js"); await give(new Blob([textPdf({ title: o.owned?.nickname ? `${o.owned.nickname}: ${o.name}` : o.name, sub: `Rapport fra Jarvis, ${da(new Date().toISOString())}`, body: reportText(o, c), footer: "Lavet af Jarvis. Oplysninger om delene uden kilde er udeladt." })], { type: "application/pdf" }), `${fileName(o)}.pdf`); }
export async function saveLabel(o) { await give(await labelPng(o), `${fileName(o)} mærkat.png`); }

// ---------------- knapper ----------------
const num = (v) => { const s = String(v || "").trim(); if (!s) return null; const n = Number(/,\d{1,2}$/.test(s) ? s.replace(/[.\s]/g, "").replace(",", ".") : s.replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "")); if (!isFinite(n) || n < 0) throw new Error("Prisen skal være et tal"); return n; };
export const pris = num;
const vals = (f) => Object.fromEntries(new FormData(f).entries());
/** Binder alt i `el`. api = {post, put, del}; changed(care) tegner igen med det nye svar. */
export function bind(el, id, { post, put, del, changed }) {
  const go = (b, fn, busy) => async (e) => { e?.preventDefault?.(); const t = b.textContent; b.disabled = true; if (busy) b.textContent = busy; try { await fn(); } catch (x) { toast(x.message || "Det gik ikke"); } if (b.isConnected) { b.disabled = false; b.textContent = t; } };
  const form = (sel, fn, busy) => $$(sel, el).forEach((f) => { const b = $("[type=submit]", f); f.onsubmit = go(b, () => fn(f, vals(f)), busy); });
  form("[data-owned]", async (f, v) => { changed(await put(`/objects/${id}/owned`, v)); toast("Gemt"); });
  form("[data-svcnew]", async (f, v) => changed(await post(`/objects/${id}/service`, { ...v, interval_days: +v.interval_days })));
  form("[data-done]", async (f, v) => { changed(await post(`/service/${f.dataset.done}/done`, { ...v, cost: num(v.cost) })); toast("Skrevet i logbogen"); });
  form("[data-lognew]", async (f, v) => changed(await post(`/objects/${id}/log`, { ...v, kind: "note", cost: num(v.cost) })));
  $$("[data-suggest]", el).forEach((b) => b.onclick = go(b, async () => { const r = await post(`/objects/${id}/service/suggest`, {}, 120000); changed(r); toast(r.added ? `${r.added} forslag tilføjet` : "Jeg fandt ikke noget nyt"); }, "Læser manualen"));
  $$("[data-svcdel]", el).forEach((b) => b.onclick = go(b, async () => changed(await del(`/service/${b.dataset.svcdel}`))));
  $$("[data-logdel]", el).forEach((b) => b.onclick = go(b, async () => { if (confirm("Slet posten i logbogen?")) changed(await del(`/log/${b.dataset.logdel}`)); }));
}
export function bindSound(el, id, log, { post }) {
  const b = $("[data-rec]", el); if (!b) return; const out = $(".tk-snd", el);
  b.onclick = async () => {
    b.disabled = true; try {
      const L = await import("./teknik-lyd.js"), normal = $("[data-normal]", el).checked, situation = $("[data-sit]", el).value.trim();
      let r; try { r = await L.record(8, (s) => { out.textContent = `Lytter. ${s} sekunder tilbage`; }); } catch { throw new Error("Jarvis må ikke bruge mikrofonen. Giv lov i browserens indstillinger."); }
      const m = L.measure(r.samples, r.rate); if (!m) { out.textContent = "Jeg kunne næsten ikke høre noget. Hold telefonen tættere på, og prøv igen."; return; }
      const same = (x) => (x.data.situation || "").toLowerCase() === situation.toLowerCase(), base = log.find((x) => x.kind === "sound" && x.data.normal && same(x)) || log.find((x) => x.kind === "sound" && x.data.normal);
      const res = await post(`/objects/${id}/log`, { kind: "sound", sound: { ...m, normal, situation } }); log.splice(0, log.length, ...res.log); out.innerHTML = soundResultHTML(m, !normal && base ? L.compare(m, base.data) : null, normal);
    } catch (e) { out.textContent = e.message || "Målingen gik ikke"; } finally { b.disabled = false; }
  };
}
/** Guiden: ét skridt ad gangen. outcome(i, svar) gemmer og returnerer den nye diagnose; plan(i) laver planen. */
export function runGuide(box, d, { outcome, plan, close }) {
  const skip = []; const draw = () => { box.innerHTML = `<div class="tk-guide" role="group" aria-label="Guidet fejlfinding">${guideHTML(d, skip)}</div>`; const on = (s, f) => $$(s, box).forEach((b) => b.onclick = async () => { $$("button", box).forEach((x) => (x.disabled = true)); try { await f(b); } catch (e) { toast(e.message); draw(); } });
    on("[data-g]", async (b) => { const i = +b.dataset.i; if (b.dataset.g === "skip") skip.push(i); else d = await outcome(i, b.dataset.g); draw(); }); on("[data-gplan]", (b) => plan(+b.dataset.gplan)); on("[data-gend]", close); };
  draw(); box.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
}
