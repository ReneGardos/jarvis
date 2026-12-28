// Værktøjet "Afstand og lås" i Plan: tryk på to ting, se afstanden, skriv den, og lås den. Plus afstandene i panelet for det valgte,
// låse for flere valgte og "Gå planen igennem". Regnearbejdet ligger i afstand.js, bindinger.js og plantaenk.js.
import * as A from "./afstand.js";
import * as B from "./bindinger.js";
import * as T from "./plantaenk.js";
import { laesMaal } from "./cad-dyn.js";

const CSS = `
.af-afsnit { display: grid; gap: 6px; }
.pe-panel.af > .row { flex-wrap: nowrap; padding-right: 44px; } .pe-panel.af > .row b { min-width: 0; line-height: 1.3; } .pe-panel.af > .row .btn { flex: none; } #afGen .as-knap { position: sticky; bottom: -14px; margin: 0 -14px -14px; padding: 10px 14px 14px; background: inherit; background: var(--panel, #111a26); }
.af-tal { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 8px; align-items: center; } .af-tal .pe-eb { min-height: 48px; padding: 0 14px; } .af-tal .pe-eb.on { background: #35d39a; color: #052318; } .af-tal input { width: 100%; box-sizing: border-box; min-height: 48px; border-radius: 12px; border: 1.5px solid var(--accent-line, #2a6f86); background: var(--panel3, #1a2430); color: var(--text); font: 700 20px var(--ui, system-ui); text-align: center; }
.af-seg { display: flex; gap: 4px; padding: 3px; border-radius: 11px; background: var(--panel3, #1a2430); } .af-seg button { flex: 1; min-height: 40px; padding: 0 10px; border: 0; border-radius: 9px; background: none; color: var(--muted); font: 600 13px var(--ui, system-ui); white-space: nowrap; } .af-seg button[aria-pressed="true"] { background: var(--panel, #0d1620); color: var(--text); box-shadow: 0 1px 4px rgba(0, 0, 0, .3); }
.af-r { display: grid; grid-template-columns: minmax(0, 1fr) 92px 44px; gap: 6px; align-items: center; min-height: 44px; } .af-r > span { min-width: 0; font-size: 13.5px; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; } .af-r small { display: block; color: var(--muted); font-size: 11.5px; } .af-r input { width: 100%; box-sizing: border-box; min-height: 42px; border: 1px solid var(--line, #2a3140); border-radius: 10px; background: var(--panel3, #1a2430); color: var(--text); font: 600 16px var(--ui, system-ui); text-align: center; } .af-r output { text-align: center; font-weight: 600; font-size: 14px; }
.af-l { width: 44px; height: 42px; border: 0; border-radius: 10px; background: var(--panel3, #1a2430); color: var(--muted); font-size: 16px; line-height: 1; } .af-l[aria-pressed="true"] { background: #35d39a; color: #052318; } .af-l[disabled] { opacity: .35; }
.af-v { display: flex; justify-content: space-between; align-items: center; gap: 10px; width: 100%; min-height: 44px; padding: 6px 12px; border: 0; border-radius: 10px; background: var(--panel3, #1a2430); color: var(--text); font: 500 14px var(--ui, system-ui); text-align: left; } .af-v b { white-space: nowrap; } .af-v small { display: block; color: var(--muted); font-size: 11.5px; }
.pe-panel.af .pe-eb { justify-content: center; text-align: center; } .pe-panel.af .pe-eb[disabled] { opacity: .4; }
.af-g { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 8px; align-items: start; padding: 8px 0; border-top: 1px solid var(--line, #2a3140); font-size: 14px; } .af-g input { width: 22px; height: 22px; margin: 1px 0 0; accent-color: #35d39a; } .af-g small { display: block; color: var(--muted); font-size: 12.5px; } .af-g.fra { opacity: .55; }
.pe-afm { fill: rgba(64, 224, 255, .22); stroke: #40e0ff; } .pe-afm.b { fill: rgba(240, 160, 48, .22); stroke: #f0a030; } .pe-afl { stroke: #40e0ff; } .pe-aft { fill: #fff; stroke: #0d1620; paint-order: stroke; font-weight: 700; } .ws.lys .pe-afl { stroke: #0a6f90; } .ws.lys .pe-aft { fill: #0d1620; stroke: #fff; } .ws .pe-svg[data-tool="afst"] ~ .pe-touch { cursor: crosshair; } .ws.lys .pe-bind { --pe-papir: #fff; }`;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const cmTal = (mm) => String(Math.round(mm) / 10).replace(".", ","), PIL = { nord: "↑", syd: "↓", øst: "→", vest: "←" };
const stor = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** ctx: { get(), commit(fn, besked) → bool, draw(), toast(t), ved(raw) → nøgle | "", plan(k) (vælg i Plan), px() (mm pr. skærmpunkt), sat(info) } */
export function mountAfstand(ctx) {
  if (!document.getElementById("afCss")) { const s = document.createElement("style"); s.id = "afCss"; s.textContent = CSS; document.head.appendChild(s); }
  let a = null, b = null, led = null, maal = "flade", flyt = null, visLaase = false, indstil = false;
  const nu = () => { const m = ctx.get(); return a && b ? A.afstand(m, a, b, { led, maal }) : null; }, ryd = () => { a = b = null; led = null; };
  const trin = () => (!a ? "Tryk på den første ting" : !b ? "Tryk på det, du vil måle til" : "Skriv et nyt mål, eller lås det");

  /** Skriv en afstand. En lås mellem de to får det nye mål med. */
  function saet(ka, kb, mm, o = {}) {
    let r = null; const ok = ctx.commit((m) => { r = B.skriv(m, ka, kb, mm, o); if (r.fejl) throw new Error("⚠️ " + r.fejl); return r.m; }, "");
    if (ok && r?.tekst) { ctx.toast(stor(r.tekst)); ctx.sat(r.sat); } return ok ? r : null;
  }
  const laas = (fn, efter) => { let r; const ok = ctx.commit((m) => { r = fn(m); if (r.fejl) throw new Error(r.fejl); return r.m; }, ""); if (ok) { const t = B.liste(r.m).find((x) => x.id === r.id); ctx.toast(t?.art === "afstand" ? `🔒 ${A.cmT(t.mm)} holdes fast` : t?.art === "mindst" ? `🔒 Mindst ${A.cmT(t.mm)}` : r.tekst || efter); } return ok; };
  const loesn = (id) => ctx.commit((m) => B.loesn(m, id), "Løsnet");

  function tryk(raw) {
    const m = ctx.get(), k = ctx.ved(raw) || A.fastVed(m, raw, 16 * ctx.px()); if (!k) return ctx.toast("Tryk på en væg, en dør, et vindue, et møbel eller skellet");
    if (k === a) { ryd(); a = null; return ctx.draw(); } if (!a) a = k; else { b = k; led = null; if (!nu()) { ctx.toast("De to står vinkelret på hinanden – vælg noget andet at måle til"); b = null; } } ctx.draw();
  }
  function svg(m, s) {
    let o = ""; for (const [k, c] of [[a, ""], [b, " b"]]) { const D = k && A.del(m, k); if (D) o += D.pts.length === 2 ? `<line class="pe-afm${c}" x1="${D.pts[0][0]}" y1="${-D.pts[0][1]}" x2="${D.pts[1][0]}" y2="${-D.pts[1][1]}" stroke-width="${4 * s}"/>` : `<polygon class="pe-afm${c}" points="${D.pts.map((p) => `${p[0]},${-p[1]}`).join(" ")}" stroke-width="${2 * s}"/>`; }
    const q = a && b && A.afstand(m, a, b, { led, maal }); if (!q) return o; const [x, y] = [(q.a[0] + q.b[0]) / 2, -(q.a[1] + q.b[1]) / 2], lod = Math.abs(q.a[0] - q.b[0]) < Math.abs(q.a[1] - q.b[1]);
    o += `<line class="pe-afl" x1="${q.a[0]}" y1="${-q.a[1]}" x2="${q.b[0]}" y2="${-q.b[1]}" stroke-width="${2.2 * s}"/>` + [q.a, q.b].map((p) => `<line class="pe-afl" x1="${p[0] - (lod ? 7 * s : 0)}" y1="${-p[1] - (lod ? 0 : 7 * s)}" x2="${p[0] + (lod ? 7 * s : 0)}" y2="${-p[1] + (lod ? 0 : 7 * s)}" stroke-width="${2.2 * s}"/>`).join("");
    if (q.led !== "fri" && q.over <= 0) for (const [k, p] of [[a, q.a], [b, q.b]]) { const D = A.del(m, k), i = q.led === "x" ? 1 : 0, z = Math.max(D.b[i], Math.min(D.b[i + 2], p[i])), e = [...p]; e[i] = z; o += `<line class="pe-afl" x1="${p[0]}" y1="${-p[1]}" x2="${e[0]}" y2="${-e[1]}" stroke-width="${1.1 * s}" stroke-dasharray="${5 * s} ${4 * s}"/>`; }   // hjælpelinjer, når de to ikke står ud for hinanden
    return o + `<text class="pe-aft" x="${x + (lod ? 12 * s : 0)}" y="${y - (lod ? 0 : 12 * s)}" font-size="${16 * s}" stroke-width="${5 * s}" text-anchor="${lod ? "start" : "middle"}"${lod ? ' dominant-baseline="central"' : ""}>${A.cmT(q.mm)}</text>`;
  }

  function panel(box) {
    const m = ctx.get(); if (a && !A.del(m, a)) ryd(); if (b && !A.del(m, b)) b = null; const q = nu(), l = q && B.mellemTo(m, a, b, q.led), N = (k) => esc(stor(A.bestemt(m, k))), L = B.liste(m).map((x) => ({ x, t: B.tilstand(m, x) })).filter(({ t }) => !t.mangler);
    const seg = (navn, v, S, d) => `<div class="af-seg" role="group" aria-label="${navn}">${S.map(([k, n]) => `<button type="button" data-${d}="${k}" aria-pressed="${k === String(v ?? "")}">${n}</button>`).join("")}</div>`;
    let h = `<div class="row"><b class="grow">${a && b ? `${N(a)} ↔ ${esc(A.bestemt(m, b))}` : a ? N(a) : "Afstand og lås"}</b>${a ? `<button class="btn ghost sm" type="button" data-af="ny">Ny</button>` : ""}</div>`;
    if (!q) h += `<p class="muted pe-hint">${trin()}${a ? ":" : ". Væg, dør, vindue, møbel eller skel."}</p>` + (a ? A.naboer(m, a).map((n) => `<button type="button" class="af-v" data-til="${n.k}" data-led="${n.led}"><span>${PIL[n.retning] || "·"} ${esc(stor(A.bestemt(m, n.k)))}</span><b>${A.cmT(n.mm)}</b></button>`).join("") : "");
    else { const V = A.mellem(m, a, b, maal), kan = q.led !== "fri"; h += `<div class="af-tal">${kan ? `<input data-af="mm" inputmode="decimal" enterkeyhint="done" aria-label="Afstand i cm" value="${cmTal(Math.max(0, q.mm))}"><b>cm</b>${l && l.art !== "maal" ? `<button type="button" class="pe-eb on" data-af="loesn">🔒 Låst</button>` : `<button type="button" class="pe-eb" data-af="laas">🔓 Lås</button>`}` : `<input readonly aria-label="Afstand" value="${A.cmT(q.mm)}"><span></span><span></span>`}</div>`
      + (kan && indstil ? seg("Mål fra", maal, [["flade", "Fra kant"], ["midte", "Fra midte"]], "maal") + (V.length > 1 ? seg("Retning", q.led, [["x", "↔ Vandret"], ["y", "↕ Lodret"]], "ret") : "") + seg("Hvad flytter sig", flyt, [["", "Jarvis vælger"], ["a", "Den første"], ["b", "Den anden"]], "flyt") : "")
      + `<div class="pe-ebtns fire"><button type="button" class="pe-eb" data-af="mindst"${kan ? "" : " disabled"}>≥ Mindst</button><button type="button" class="pe-eb" data-af="flugt"${kan ? "" : " disabled"}>∥ På linje</button><button type="button" class="pe-eb" data-af="gem">↔ Vis</button><button type="button" class="pe-eb" data-af="indstil" aria-expanded="${indstil}"${kan ? "" : " disabled"}>⚙ Mere</button></div>`; }
    h += `<div class="pe-ebtns"><button type="button" class="pe-eb" data-af="gennem">✦ Gå planen igennem</button><button type="button" class="pe-eb" data-af="liste"${L.length ? "" : " disabled"}>${L.length ? `${visLaase ? "Skjul" : "Se"} låse og mål (${L.length})` : "Ingen låse endnu"}</button></div>`;
    if (visLaase) h += L.map(({ x, t }) => `<div class="af-r" style="grid-template-columns:minmax(0,1fr) 44px"><span${t.ok ? "" : ' style="color:#ff8a7e"'}>${x.art === "maal" ? "↔ " : "🔒 "}${esc(t.tekst)}${t.ok ? "" : "<small>Holder ikke lige nu</small>"}</span><button type="button" class="af-l" data-loesn="${x.id}" aria-label="Fjern">✕</button></div>`).join("") + (L.length > 1 ? `<button type="button" class="af-v" data-af="alle"><span>Løsn alle</span></button>` : "");
    box.innerHTML = `<div class="pe-panel af"><button type="button" class="pe-x" data-close aria-label="Luk">✕</button>${h}</div>`;
    const $ = (s) => box.querySelector(s), paa = (s, f) => box.querySelectorAll(s).forEach((e) => (e.onclick = () => f(e.dataset, e)));
    paa("[data-til]", (d) => { b = d.til; led = d.led === "fri" ? null : d.led; ctx.draw(); }); paa("[data-maal]", (d) => { maal = d.maal; ctx.draw(); }); paa("[data-ret]", (d) => { led = d.ret; ctx.draw(); }); paa("[data-flyt]", (d) => { flyt = d.flyt || null; ctx.draw(); }); paa("[data-loesn]", (d) => { loesn(d.loesn); ctx.draw(); });
    const inp = $('input[data-af="mm"]'); if (inp) { inp.onfocus = () => inp.select(); inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); inp.blur(); } }; inp.onchange = () => { const mm = laesMaal(inp.value); if (mm == null) return ctx.toast("Skriv målet i cm, fx 90 – eller 1,20 m."); const r = saet(a, b, mm, { led: q.led, maal, flyt }); if (r) { a = r.ka; b = r.kb; led = q.led; } setTimeout(ctx.draw, 0); }; }
    paa("[data-af]", (d) => { const k = d.af; if (k === "mm") return; if (k === "ny") ryd(); if (k === "liste") visLaase = !visLaase; if (k === "indstil") indstil = !indstil; if (k === "loesn") loesn(l.id); if (k === "alle") ctx.commit((n) => ({ ...n, bindinger: [] }), "Alle låse er løsnet");
      if (k === "laas" || k === "mindst" || k === "gem") laas((n) => B.laasAfstand(n, a, b, { led: q.led === "fri" ? null : q.led, maal, art: { laas: "afstand", mindst: "mindst", gem: "maal" }[k] })); if (k === "flugt") laas((n) => B.laasFlugt(n, a, b)); if (k === "gennem") return gennemgang(); ctx.draw(); });
  }

  /** Afstandene i panelet for det valgte: et felt og en lås ud for hver. */
  function afsnit(box, k) {
    const p = box.querySelector(".pe-panel"), m = ctx.get(); if (!p || !k || !/^[woi]/.test(k)) return; const N = A.naboer(m, k), E = B.forDel(m, k), pos = E.find((x) => x.art === "laas"), D = A.del(m, k); if (!D || D.skraa) return;
    const d = document.createElement("div"); d.className = "af-afsnit"; d.innerHTML = `<div class="pe-sub">Afstande (cm)</div>${N.map((n, i) => { const l = B.mellemTo(m, k, n.k, n.led); return `<div class="af-r"><span>${PIL[n.retning] || ""} ${esc(stor(A.bestemt(m, n.k)))}</span>${n.kan ? `<input data-id="af${i}" data-afn="${i}" inputmode="decimal" enterkeyhint="done" aria-label="Afstand til ${esc(A.bestemt(m, n.k))} i cm" value="${cmTal(n.mm)}">` : `<output>${A.cmT(n.mm)}</output>`}<button type="button" class="af-l" data-afl="${i}" aria-pressed="${!!l && l.art !== "maal"}" aria-label="${l ? "Løsn afstanden" : "Hold afstanden"}"${n.kan ? "" : " disabled"}>${l && l.art !== "maal" ? "🔒" : "🔓"}</button></div>`; }).join("")}
      <div class="pe-ebtns"><button type="button" class="pe-eb" data-afp="til">Mål til noget andet</button>${D.fast ? "" : `<button type="button" class="pe-eb" data-afp="staa">${pos ? "🔒 Løsn den" : "Bliv stående"}</button>`}</div>${E.filter((x) => !/^(afstand|mindst|laas|maal)$/.test(x.art)).map((x) => `<div class="af-r" style="grid-template-columns:minmax(0,1fr) 44px"><span>🔒 ${esc(B.tilstand(m, x).tekst)}</span><button type="button" class="af-l" data-afx="${x.id}" aria-label="Løsn">✕</button></div>`).join("")}`; const foerste = p.querySelector(":scope > .row"); foerste ? foerste.after(d) : p.appendChild(d);
    d.querySelectorAll("[data-afn]").forEach((i) => { i.onfocus = () => i.select(); i.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); i.blur(); } }; i.onchange = () => { const n = N[+i.dataset.afn], mm = laesMaal(i.value); if (mm == null) return ctx.toast("Skriv målet i cm, fx 90 – eller 1,20 m."); const r = saet(k, n.k, mm, { led: n.led, flyt: "a" }); if (r) ctx.plan(r.ka); setTimeout(ctx.draw, 0); }; });
    d.querySelectorAll("[data-afl]").forEach((e) => (e.onclick = () => { const n = N[+e.dataset.afl], l = B.mellemTo(ctx.get(), k, n.k, n.led); if (l && l.art !== "maal") loesn(l.id); else laas((x) => B.laasAfstand(x, k, n.k, { led: n.led })); ctx.draw(); }));
    d.querySelectorAll("[data-afx]").forEach((e) => (e.onclick = () => { loesn(e.dataset.afx); ctx.draw(); }));
    d.querySelectorAll("[data-afp]").forEach((e) => (e.onclick = () => { if (e.dataset.afp === "til") return ctx.start(k); if (pos) loesn(pos.id); else laas((x) => B.laasPos(x, k)); ctx.draw(); }));
  }
  /** Flere valgte: lås dem i forhold til hinanden. */
  function flere(box, valgt) {
    const p = box.querySelector(".pe-panel"), K = [...valgt].filter((k) => /^[woi]/.test(k)); if (!p || K.length < 2) return; const alleO = K.every((k) => k[0] !== "w"), d = document.createElement("div"); d.className = "af-afsnit";
    d.innerHTML = `<div class="pe-sub">Lås i forhold til hinanden</div><div class="pe-ebtns tre">${K.length === 2 ? `<button type="button" class="pe-eb" data-afm="maal">🔒 Afstand</button><button type="button" class="pe-eb" data-afm="flugt">∥ På linje</button>` : `<button type="button" class="pe-eb" data-afm="lige">= Lige langt</button>`}${alleO ? `<button type="button" class="pe-eb" data-afm="ens">≡ Samme bredde</button>` : ""}</div>`; p.appendChild(d);
    d.querySelectorAll("[data-afm]").forEach((e) => (e.onclick = () => { const k = e.dataset.afm; laas((n) => (k === "maal" ? B.laasAfstand(n, K[0], K[1]) : k === "flugt" ? B.laasFlugt(n, K[0], K[1]) : k === "lige" ? B.laasLige(n, K) : B.laasEns(n, K))); ctx.draw(); }));
  }

  /** Gå planen igennem: vis alle rettelser med før og efter. Et flueben væk, og resten regnes om. */
  async function gennemgang() {
    const { planSVGof } = await import("./arkitekt-plan.js"), m0 = ctx.get(); let R = T.gennemgaa(m0); const alle = R.trin, fra = new Set(), foer = document.activeElement;
    if (!alle.length) return ctx.toast(R.rest.length ? `Jeg fandt ${R.rest.length}, men kan ikke rette dem selv: ${R.rest[0].tekst.toLowerCase()}` : "✦ Planen er gået igennem. Jeg fandt ingen skæve mål");
    document.getElementById("afGen")?.remove(); const ov = document.createElement("div"); ov.id = "afGen"; ov.className = "cad-ov"; const luk = () => { ov.remove(); removeEventListener("keydown", tast, true); foer?.focus?.(); }, tast = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); luk(); } };
    const tegn = () => { const n = R.trin.length; ov.innerHTML = `<div class="cad-ovbox" role="dialog" aria-modal="true" aria-label="Jarvis har gået planen igennem"><div class="cad-ovhead"><b>✦ Jarvis fandt ${alle.length} ting, der kan blive bedre</b></div><div class="cad-ovbody"><div class="as-fe"><figure>${planSVGof(m0)}<figcaption>Før</figcaption></figure><figure>${planSVGof(R.m, m0)}<figcaption>Efter</figcaption></figure></div><div>${alle.map((f) => `<label class="af-g${fra.has(f.id) ? " fra" : ""}"><input type="checkbox" data-g="${esc(f.id)}"${fra.has(f.id) ? "" : " checked"}><span>${esc(f.tekst)}<small>${esc(f.hvorfor)}</small></span></label>`).join("")}</div>${R.rest.filter((f) => !fra.has(f.id)).length ? `<p class="muted">Skal du selv se på: ${esc(R.rest.filter((f) => !fra.has(f.id)).slice(0, 3).map((f) => f.tekst.toLowerCase()).join("; "))}.</p>` : ""}<div class="as-knap"><button class="btn ghost" type="button" data-nej>Annuller</button><button class="btn" type="button" data-ja${n ? "" : " disabled"}>Ret ${n === alle.length ? (n === 1 ? "den" : "dem alle") : n}</button></div></div></div>`; };
    addEventListener("keydown", tast, true); tegn(); document.body.appendChild(ov); ov.querySelector("[data-ja]").focus({ preventScroll: true }); ov.querySelector(".cad-ovbox").scrollTop = 0;
    ov.addEventListener("change", (e) => { const g = e.target.dataset?.g; if (!g) return; e.target.checked ? fra.delete(g) : fra.add(g); const y = ov.querySelector(".cad-ovbox").scrollTop; R = T.gennemgaa(m0, { uden: [...fra] }); tegn(); ov.querySelector(".cad-ovbox").scrollTop = y; });
    ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest("[data-nej]")) return luk(); if (e.target.closest("[data-ja]")) { const n = R.trin.length; luk(); if (ctx.commit(() => R.m, `${n} ${n === 1 ? "rettelse" : "rettelser"} lavet – Fortryd tager dem alle tilbage`)) ctx.draw(); } });
  }
  return { par: () => { const m = ctx.get(), q = nu(); return (q && B.mellemTo(m, a, b, q.led)?.id) || null; }, tryk, svg, panel, afsnit, flere, gennemgang, saet, ryd, start: (k) => { ryd(); a = k; }, til: (k) => { b = k; led = null; }, trin };
}
