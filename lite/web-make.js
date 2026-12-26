// Webstudie – skærmene til at ændre uden kode: skru på spillet, tegn baner, ret quizzen og varelisten.
// ctx: { p, page, sheet, checkpoint(label), done(), readImage(file), notNow() }. Alt læses fra og skrives tilbage i projektets egne filer.
import { esc, generate, toast } from "./core.js";
import { ic } from "./icons.js";
import { TILES, blankLevel, knobs, paint, parseQuiz, quizMessages, readLevels, readQuiz, setKnob, solve, writeLevels, writeQuiz } from "./web-knobs.js";
import { readGoods, writeGoods } from "./web-compose.js";

export const canTune = (p) => !!(knobs(p.files).length || readLevels(p.files) || readQuiz(p.files));
const show = (v) => String(v).replace(".", ",");

/** Skydere og farver. Spillet starter forfra med de nye tal, når du slipper. */
export function openTune(ctx) {
  const { p } = ctx; if (ctx.notNow()) return; let saved = false;
  const k = knobs(p.files), tal = k.filter((x) => x.type === "tal"), farver = k.filter((x) => x.type === "farve"), start = Object.fromEntries(k.map((x) => [x.id, x.value]));
  const w = ctx.sheet(`<h3>Skru på det</h3>
    ${readLevels(p.files) ? `<button class="web-mi" data-go="baner" type="button">${ic("edit", 18)}<span class="grow"><b>Tegn banerne</b><br><small class="muted">Med fingeren eller musen</small></span></button>` : ""}
    ${readQuiz(p.files) ? `<button class="web-mi" data-go="quiz" type="button">${ic("bulb", 18)}<span class="grow"><b>Ret spørgsmålene</b><br><small class="muted">Skriv dine egne, eller få forslag</small></span></button>` : ""}
    <div class="kn">${tal.map((x) => `<label><span>${esc(x.label)}<output>${show(x.value)}</output></span><input type="range" data-kn="${esc(x.id)}" min="${x.min}" max="${x.max}" step="${x.step}" value="${x.value}"></label>`).join("")}</div>
    ${farver.length ? `<div class="kn-c">${farver.map((x) => `<label><input type="color" data-kn="${esc(x.id)}" value="${x.value}"><small>${esc(x.label)}</small></label>`).join("")}</div>` : ""}
    <div class="wp-row">${k.length ? `<button class="btn ghost" data-reset type="button">Som før</button>` : ""}<span class="grow"></span><button class="btn" data-close type="button">Færdig</button></div>`, "tune");
  const set = (id, v) => { if (!saved) { ctx.checkpoint("Skruet på spillet"); saved = true; } if (setKnob(p.files, id, v)) ctx.done(); };
  w.addEventListener("input", (e) => { const o = e.target.closest("label")?.querySelector("output"); if (o) o.textContent = show(e.target.value); });
  w.addEventListener("change", (e) => { if (e.target.dataset.kn) set(e.target.dataset.kn, e.target.value); });
  w.addEventListener("click", (e) => {
    const g = e.target.closest("[data-go]")?.dataset.go; if (g) { w.remove(); g === "baner" ? openLevels(ctx) : openQuiz(ctx); }
    if (e.target.closest("[data-reset]")) { for (const [id, v] of Object.entries(start)) if (saved) setKnob(p.files, id, v); if (saved) ctx.done(); w.querySelectorAll("[data-kn]").forEach((i) => { i.value = start[i.dataset.kn]; const o = i.closest("label").querySelector("output"); if (o) o.textContent = show(i.value); }); }
  });
}

function full(title, html) {
  const w = document.createElement("div"); w.className = "wiz wmk"; w.setAttribute("role", "dialog"); w.setAttribute("aria-modal", "true"); w.setAttribute("aria-label", title);
  w.innerHTML = `<header><button class="iconbtn" data-x type="button" aria-label="Luk uden at gemme">${ic("close", 20)}</button><h2>${title}</h2><button class="btn sm" data-save type="button">Gem</button></header>${html}`; document.body.append(w); return w;
}

// ---------------- Baner ----------------
const LOOK = { "#": "#6b3b2a", "=": "#a8642f", o: "#1c8f86", m: "#6a3fa0", T: "#e0475b", "^": "#4b2a4f", S: "#c8452d", L: "#f2a33a" };
function tile(x, t, a, b, s) {
  if (t === " ") return; x.fillStyle = LOOK[t]; const X = a * s, Y = b * s;
  if (t === "#") x.fillRect(X, Y, s, s); else if (t === "=") x.fillRect(X, Y, s, s * .3);
  else if (t === "o") { x.beginPath(); x.moveTo(X + s / 2, Y + s * .12); x.lineTo(X + s * .82, Y + s / 2); x.lineTo(X + s / 2, Y + s * .88); x.lineTo(X + s * .18, Y + s / 2); x.fill(); }
  else if (t === "^") for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo(X + i * s / 3, Y + s); x.lineTo(X + (i + .5) * s / 3, Y + s * .3); x.lineTo(X + (i + 1) * s / 3, Y + s); x.fill(); }
  else if (t === "m") { x.beginPath(); x.arc(X + s / 2, Y + s, s * .42, Math.PI, 0); x.fill(); }
  else if (t === "T") { x.fillRect(X + s * .1, Y + s * .45, s * .8, s * .2); x.fillRect(X + s * .25, Y + s * .65, s * .5, s * .35); }
  else if (t === "L") { x.beginPath(); x.roundRect(X + s * .1, Y, s * .8, s, [s * .4, s * .4, 0, 0]); x.fill(); }
  else { x.beginPath(); x.roundRect(X + s * .18, Y + s * .15, s * .64, s * .85, s * .2); x.fill(); }
}
export function openLevels(ctx) {
  const { p } = ctx; if (ctx.notNow()) return; let L = readLevels(p.files), n = 0, t = "#", dirty = false, back = []; if (!L) return;
  const w = full("Tegn banen", `<div class="wmk-bar"><select aria-label="Bane" data-lv></select><button class="wt" data-a="ny" type="button">Ny bane</button><button class="wt" data-a="fortryd" type="button">Fortryd</button><button class="wt" data-a="bred" type="button">Længere</button><button class="wt" data-a="smal" type="button">Kortere</button><button class="wt" data-a="slet" type="button">Slet bane</button></div>
    <div class="wmk-map"><canvas aria-label="Banen. Vælg et felt nedenunder, og tegn med fingeren"></canvas></div><p class="wmk-msg" role="status">Vælg noget nedenunder, og tegn på banen. Brug Flyt for at komme til højre.</p>
    <div class="wmk-tiles" role="group" aria-label="Felter"><button type="button" data-t="flyt" aria-pressed="false">${ic("expand", 20)}<small>Flyt</small></button>${TILES.map(([k, l]) => `<button type="button" data-t="${k}" aria-pressed="${k === t}"><canvas width="44" height="44" data-ti="${k}"></canvas><small>${l}</small></button>`).join("")}</div>
    <div class="wmk-foot"><button class="btn sub" data-a="tjek" type="button">Kan banen gennemføres?</button></div>`);
  const cv = w.querySelector(".wmk-map canvas"), box = w.querySelector(".wmk-map"), msg = w.querySelector(".wmk-msg"), sel = w.querySelector("[data-lv]"); let s = 30, mark = null;
  w.querySelectorAll("[data-ti]").forEach((c) => { const x = c.getContext("2d"); if (c.dataset.ti === " ") { x.strokeStyle = "#c8452d"; x.lineWidth = 5; x.beginPath(); x.moveTo(11, 11); x.lineTo(33, 33); x.moveTo(33, 11); x.lineTo(11, 33); x.stroke(); } else { x.translate(4, 4); tile(x, c.dataset.ti, 0, 0, 36); } });
  const draw = () => {
    const m = L[n], d = Math.min(2, devicePixelRatio || 1); s = Math.max(22, Math.min(box.clientWidth < 700 ? 34 : 46, Math.floor((box.clientHeight - 12) / m.length))); cv.style.width = m[0].length * s + "px"; cv.style.height = m.length * s + "px"; cv.width = m[0].length * s * d; cv.height = m.length * s * d;
    const x = cv.getContext("2d"); x.scale(d, d); x.fillStyle = "#ffe3c2"; x.fillRect(0, 0, m[0].length * s, m.length * s); x.strokeStyle = "rgba(59,36,23,.13)"; x.beginPath(); for (let a = 0; a <= m[0].length; a++) { x.moveTo(a * s, 0); x.lineTo(a * s, m.length * s); } for (let b = 0; b <= m.length; b++) { x.moveTo(0, b * s); x.lineTo(m[0].length * s, b * s); } x.stroke();
    m.forEach((r, b) => [...r].forEach((q, a) => tile(x, q, a, b, s))); if (mark) { x.strokeStyle = "#d1121f"; x.lineWidth = 4; x.beginPath(); x.arc(mark.x * s, mark.y * s, s * .9, 0, 7); x.stroke(); }
    sel.innerHTML = L.map((_, i) => `<option value="${i}"${i === n ? " selected" : ""}>Bane ${i + 1}</option>`).join("");
  };
  const keep = () => { back.push(JSON.stringify([L, n])); if (back.length > 40) back.shift(); dirty = true; mark = null; };
  let on = false, last = null; const cell = (e) => { const r = cv.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) / s), Math.floor((e.clientY - r.top) / s)]; };
  const put = (e) => { let [a, b] = cell(e); const pts = []; if (last) { const k = Math.max(Math.abs(a - last[0]), Math.abs(b - last[1])); for (let i = 1; i <= k; i++) pts.push([Math.round(last[0] + (a - last[0]) * i / k), Math.round(last[1] + (b - last[1]) * i / k)]); } else pts.push([a, b]); for (const [q, r] of pts) L[n] = paint(L[n], q, r, t); last = [a, b]; draw(); };
  cv.addEventListener("pointerdown", (e) => { if (t === "flyt" || e.button) return; e.preventDefault(); cv.setPointerCapture(e.pointerId); keep(); on = true; last = null; put(e); }); cv.addEventListener("pointermove", (e) => { if (on) put(e); }); for (const k of ["pointerup", "pointercancel"]) cv.addEventListener(k, () => { on = false; });
  w.querySelector(".wmk-tiles").onclick = (e) => { const b = e.target.closest("[data-t]"); if (!b) return; t = b.dataset.t; cv.style.touchAction = t === "flyt" ? "auto" : "none"; w.querySelectorAll("[data-t]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); }; cv.style.touchAction = "none";
  sel.onchange = () => { n = +sel.value; mark = null; box.scrollLeft = 0; draw(); };
  const check = async () => { msg.innerHTML = `<span class="spin"></span> Prøver banen…`; const at = JSON.stringify(L[n]), r = await solve(L[n], p.files); if (!w.isConnected || at !== JSON.stringify(L[n])) return r; msg.textContent = r.ok ? r.text + ". Billerne er ikke regnet med." : r.text + "."; mark = r.at || null; draw(); if (mark) box.scrollTo({ left: mark.x * s - box.clientWidth / 2 }); return r; };
  w.addEventListener("click", async (e) => {
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (e.target.closest("[data-x]")) { if (!dirty || confirm("Luk uden at gemme banerne?")) close(); return; }
    if (e.target.closest("[data-save]")) { const bad = L.findIndex((m) => !["S", "L", "o"].every((q) => m.some((r) => r.includes(q)))); if (bad >= 0) { n = bad; draw(); msg.textContent = "Bane " + (bad + 1) + " skal have en start, en låge og mindst én krystal."; return; } if (dirty) { ctx.checkpoint("Nye baner"); writeLevels(p.files, L); ctx.done(); toast("Banerne er gemt"); } return close(); }
    if (a === "tjek") return check(); if (a === "fortryd") { const b = back.pop(); if (b) { [L, n] = JSON.parse(b); mark = null; draw(); } return; }
    if (a === "ny") { if (L.length >= 12) return toast("Der kan være 12 baner"); keep(); L.push(blankLevel(32, L[0].length)); n = L.length - 1; box.scrollLeft = 0; draw(); }
    if (a === "slet") { if (L.length < 2) return toast("Der skal være mindst én bane"); if (confirm(`Slet bane ${n + 1}?`)) { keep(); L.splice(n, 1); n = Math.max(0, n - 1); draw(); } }
    if (a === "bred" && L[n][0].length < 120) { keep(); L[n] = L[n].map((r) => r + r.at(-1).replace(/[^#]/, " ").repeat(8)); draw(); }
    if (a === "smal" && L[n][0].length > 20) { keep(); L[n] = L[n].map((r) => r.slice(0, -4)); draw(); }
  });
  const o = new ResizeObserver(draw); const close = () => { o.disconnect(); w.remove(); }; o.observe(box); draw();
}

// ---------------- Quiz ----------------
export function openQuiz(ctx) {
  const { p } = ctx; if (ctx.notNow()) return; const Q = readQuiz(p.files); if (!Q) return; let dirty = false;
  const w = full("Dine spørgsmål", `<div class="wmk-list"><div class="wiz-two"><label>Sekunder pr. spørgsmål<input data-sek type="number" inputmode="numeric" min="5" max="120" value="${Q.sek}"></label><label>Spørgsmål i en runde<input data-antal type="number" inputmode="numeric" min="1" max="50" value="${Q.antal}"></label></div>
    <form class="wp-ask" data-ai><input placeholder="Få forslag om et emne, fx fugle" aria-label="Emne" maxlength="200"><button class="btn sm" type="submit">Foreslå</button></form><p class="wmk-msg" role="status"></p><div data-l></div><button class="btn sub" data-ny type="button">${ic("plus", 16)} Nyt spørgsmål</button></div>`);
  const box = w.querySelector("[data-l]"), msg = w.querySelector(".wmk-msg"), card = (x) => `<article class="wmk-q">${x.ny ? `<small class="wmk-tjek">Forslag fra AI. Tjek svaret, før du gemmer</small>` : ""}<label>Spørgsmål<textarea rows="2" data-q maxlength="160">${esc(x.q)}</textarea></label>${[0, 1, 2, 3].map((i) => `<label${i ? "" : ` class="ret"`}>${i ? "Forkert svar" : "Rigtigt svar"}<input data-s maxlength="60" value="${esc(x.svar[i] || "")}"></label>`).join("")}<label>Forklaring bagefter<input data-f maxlength="200" value="${esc(x.fordi)}"></label><button class="btn ghost sm" data-x1 type="button">Slet spørgsmålet</button></article>`;
  box.innerHTML = Q.list.map(card).join(""); w.addEventListener("input", (e) => { if (!e.target.closest("[data-ai]")) dirty = true; });
  w.querySelector("[data-ai]").onsubmit = async (e) => {
    e.preventDefault(); const i = e.target.querySelector("input"), b = e.target.querySelector("button"), emne = i.value.trim(); if (!emne) return i.focus(); b.disabled = true; msg.innerHTML = `<span class="spin"></span> Finder på spørgsmål…`;
    try { const l = parseQuiz(await generate(quizMessages(emne), { tier: "reasoning", json: true, temperature: .5, max_tokens: 1600 })); if (!l.length) throw new Error("svaret kunne ikke bruges"); if (!w.isConnected) return; box.insertAdjacentHTML("afterbegin", l.map(card).join("")); dirty = true; msg.textContent = `${l.length} forslag er lagt øverst. AI kan tage fejl, så tjek svarene.`; i.value = ""; } catch (err) { msg.textContent = `Jeg fik ikke lavet forslag (${err.message || err}). Prøv igen, eller skriv selv.`; } b.disabled = false;
  };
  w.addEventListener("click", (e) => {
    if (e.target.closest("[data-x]") && (!dirty || confirm("Luk uden at gemme spørgsmålene?"))) w.remove();
    if (e.target.closest("[data-x1]")) { e.target.closest("article").remove(); dirty = true; }
    if (e.target.closest("[data-ny]")) { box.insertAdjacentHTML("beforeend", card({ q: "", svar: [], fordi: "" })); box.lastElementChild.scrollIntoView({ block: "center" }); box.lastElementChild.querySelector("textarea").focus(); dirty = true; }
    if (e.target.closest("[data-save]")) {
      const list = [...box.querySelectorAll("article")].map((a) => ({ a, q: a.querySelector("[data-q]").value, svar: [...a.querySelectorAll("[data-s]")].map((s) => s.value), fordi: a.querySelector("[data-f]").value })), used = list.filter((x) => x.q.trim() || x.svar.some((s) => s.trim())), bad = used.find((x) => !x.q.trim() || !x.svar[0].trim() || new Set(x.svar.map((s) => s.trim()).filter(Boolean)).size < 2);
      if (!used.length) { msg.textContent = "Skriv mindst ét spørgsmål."; return msg.scrollIntoView({ block: "center" }); }
      if (bad) { bad.a.scrollIntoView({ block: "center" }); bad.a.querySelector("[data-q]").focus({ preventScroll: true }); return toast("Et spørgsmål skal have et rigtigt svar og mindst ét andet, forkert svar", 5000); }
      if (dirty) { ctx.checkpoint("Nye spørgsmål"); const n = writeQuiz(p.files, { list: used, sek: w.querySelector("[data-sek]").value, antal: w.querySelector("[data-antal]").value }); ctx.done(); toast(`${n} spørgsmål er gemt`); } w.remove();
    }
  });
}

// ---------------- Varer ----------------
export const goodsPage = (p, page) => [page, ...Object.keys(p.files)].find((k) => /\.html?$/.test(k || "") && p.files[k] != null && readGoods(p.files[k])) || "";
export function openGoods(ctx) {
  const { p } = ctx, page = goodsPage(p, ctx.page); if (ctx.notNow() || !page) return; let L = readGoods(p.files[page]), dirty = false; const up = "../".repeat(page.split("/").length - 1), fresh = {};
  const w = full("Dine varer", `<div class="wmk-list"><div data-l></div><button class="btn sub" data-ny type="button">${ic("plus", 16)} Ny vare</button></div>`), box = w.querySelector("[data-l]");
  const pull = () => { [...box.children].forEach((a, i) => { for (const k of ["navn", "tekst", "pris"]) L[i][k] = a.querySelector(`[data-k=${k}]`).value; }); };
  const src = (v) => { const f = (v.src || "").replace(/^(\.\.?\/)+/, ""), d = fresh[f] || p.files[f]; return /^data:image\//.test(d || "") ? d : /^https:/.test(v.src || "") ? v.src : ""; };
  const draw = () => { box.innerHTML = L.map((v, i) => `<article class="wmk-v" data-i="${i}"><label class="wmk-pic" aria-label="Vælg billede">${src(v) ? `<img src="${esc(src(v))}" alt="">` : ic("image", 26)}<input type="file" accept="image/*" hidden></label><div><label>Navn<input data-k="navn" maxlength="80" value="${esc(v.navn)}"></label><label>Pris<input data-k="pris" maxlength="30" value="${esc(v.pris)}" placeholder="Fx 150"></label><label>Tekst<input data-k="tekst" maxlength="200" value="${esc(v.tekst)}"></label>
    <div class="wp-row"><button class="wt" data-m="-1" type="button" aria-label="Flyt op"${i ? "" : " disabled"}>↑</button><button class="wt" data-m="1" type="button" aria-label="Flyt ned"${i < L.length - 1 ? "" : " disabled"}>↓</button><button class="btn ghost sm" data-x1 type="button">Slet varen</button></div></div></article>`).join("") || `<p class="muted">Ingen varer endnu.</p>`; };
  draw(); w.addEventListener("input", () => { dirty = true; });
  w.addEventListener("change", async (e) => { if (e.target.type !== "file" || !e.target.files[0]) return; const i = +e.target.closest("[data-i]").dataset.i; pull(); const v = L[i]; try { const [f, d] = await ctx.readImage(e.target.files[0]); let k = f, c = 2; while (p.files[k] != null && p.files[k] !== d) k = f.replace(/(\.\w+)$/, `-${c++}$1`); fresh[k] = d; if (!w.isConnected) return; pull(); v.src = up + k; dirty = true; draw(); } catch (err) { toast(err.message, 6000); } });
  w.addEventListener("click", (e) => {
    const a = e.target.closest("[data-i]"), i = a ? +a.dataset.i : -1, m = e.target.closest("[data-m]");
    if (e.target.closest("[data-x]") && (!dirty || confirm("Luk uden at gemme varerne?"))) w.remove();
    if (m) { pull(); const [v] = L.splice(i, 1); L.splice(i + +m.dataset.m, 0, v); dirty = true; draw(); } if (e.target.closest("[data-x1]")) { pull(); L.splice(i, 1); dirty = true; draw(); }
    if (e.target.closest("[data-ny]")) { pull(); L.push({ navn: "", tekst: "", pris: "", pic: "", src: "" }); dirty = true; draw(); box.lastElementChild.querySelector("input[data-k=navn]").focus(); }
    if (e.target.closest("[data-save]")) {
      pull(); const names = L.map((v) => v.navn.trim()).filter(Boolean); if (L.some((v) => !v.navn.trim() && (v.pris || v.tekst || v.src))) return toast("En vare mangler et navn"); if (new Set(names).size < names.length) return toast("To varer har samme navn. Giv dem hvert sit, så kurven kan kende forskel", 5000);
      if (dirty) { ctx.checkpoint("Varer rettet"); for (const v of L) { const f = (v.src || "").replace(/^(\.\.?\/)+/, ""); if (fresh[f]) p.files[f] = fresh[f]; } p.files[page] = writeGoods(p.files[page], L); ctx.done(); toast("Varerne er gemt"); } w.remove();
    }
  });
}
