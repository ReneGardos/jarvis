// Design → Indretning: stil, hvem der bor her, "Indret hele huset for mig", og ét rum ad gangen med forslag tegnet i rummet, gulv, vægge og loft, deling og sammenlægning.
// Regnearbejdet ligger i finishes.js, lofte.js, indret-auto.js og del-rum.js.
import { navngiv } from "./omraade-ord.js";
import { MATERIALER, TRAESORTER, traeAf } from "./familier.js";
import { STOFFER } from "./siddemoebler.js";
import { UDSEENDER } from "./omraade.js";
import { STILGRUPPER } from "./stilarter.js";
import * as F from "./finishes.js";
import * as A from "./indret-auto.js";
import * as D from "./del-rum.js";
import { AKUSTIK, LOFTE, loftProeve } from "./lofte.js";
import { RUMDELERE } from "./moebler-nordisk.js";
import { RUM } from "./omraade-rum.js";
import { CSS, finishPlan, rumTegning } from "./finish-ui.js";
import * as ML from "./moebel-lag.js";
import { forslagKort, lagPanel } from "./moebel-lag-ui.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]), dk = (v, n = 1) => v.toFixed(n).replace(".", ","), hex = (n) => "#" + n.toString(16).padStart(6, "0");
const st = { gruppe: "", rum: null, svar: null, del: null, delSlags: null, budM: null, bud: null }; let cssIn = false;
const BRUG = ["", "vaer|barn", "teen", "baby", "gaest", "kontor", "motion", "spil", "bio", "musik", "sove", "walk"].map((x) => x.split("|").pop());

function budFor(m, navn) { const k = m; if (st.budM === k && st.budN === navn) return st.bud; st.budM = k; st.budN = navn; try { st.bud = A.rumForslag(m, navn, { antal: 6 }); } catch (e) { console.warn("rumforslag", e); st.bud = []; } return st.bud; }

/** Tegn fanen. api: { setModel, refresh, setPane, toast, talk, walk } */
export function renderIndret(host, m, api) {
  if (!host) return;
  if (!cssIn) { cssIn = true; const el = document.createElement("style"); el.textContent = CSS; document.head.appendChild(el); }
  if (!m?.walls?.length) { host.innerHTML = `<div class="empty">Tegn eller hent et hus først – så kan det indrettes.</div>`; return; }
  const rooms = F.roomsOf(m), cl = F.clearances(m, rooms), fit = F.roomFit(m, rooms, cl), stil = F.stilOf(m), list = F.materialList(m, rooms), bad = cl.filter((c) => c.status !== "ok"), hjem = A.hjemOf(m), moebler = (m.items || []).filter((t) => t.type !== "trappe").length, lavt = F.lavtLoft(m, rooms);
  if (!rooms.some((r) => r.name === st.rum)) { st.rum = (rooms.find((r) => /stue|alrum/i.test(r.name)) || rooms[0])?.name || null; st.del = null; }
  const r = rooms.find((x) => x.name === st.rum), f = r && F.finishOf(m, r.name), opt = (table, cur) => Object.entries(table).map(([k, v]) => `<option value="${k}"${k === cur ? " selected" : ""}>${esc(v.navn)}</option>`).join(""), S = Object.entries(F.STILE).filter(([k]) => !st.gruppe || k === stil || STILGRUPPER[st.gruppe][1].includes(k)).sort((a, b) => (b[0] === stil) - (a[0] === stil)), bl = m.finish?.bland || {}, U = A.udtrykAf(m), prik = (attr, v, on, navn, farve) => `<button type="button" ${attr}="${v}" aria-pressed="${!!on}" aria-label="${esc(navn)}" title="${esc(navn)}"><i style="background:${hex(farve)}"></i></button>`;
  const tal = (k, navn) => `<div>${navn}<span><button type="button" data-hj="${k}|-1" aria-label="Færre: ${navn}">−</button><b>${hjem[k]}</b><button type="button" data-hj="${k}|1" aria-label="Flere: ${navn}">+</button></span></div>`, chip = (attr, v, on, t) => `<button type="button" ${attr}="${esc(v)}" aria-pressed="${!!on}">${esc(t)}</button>`;
  const plan = finishPlan(m, rooms, cl), nu = r && A.nuI(m, r), slags = r && (A.fordelRum(rooms, hjem, m.meta?.rumbrug).get(r.name) || A.slagsAf(r.name)), erVaer = r && A.slagsAf(r.name) === "vaer", bud = r ? budFor(m, r.name) : [], nabo = r ? D.naboer(m, r.name) : [];
  host.innerHTML = `
    <h3 class="in-h">Indretning</h3>
    <p class="in-sub">Vælg en stil, fortæl hvem der bor her, og lad Jarvis indrette. Bagefter kan du skifte ét rum ad gangen. Alt er i rigtige mål og ses også i 3D.</p>
    <div class="in-chips in-filter" role="group" aria-label="Find en stil">${[["", "Alle"], ...Object.entries(STILGRUPPER).map(([k, g]) => [k, g[0]])].map(([k, n]) => chip("data-gr", k, st.gruppe === k, n)).join("")}<button type="button" data-a="overrask">✦ Overrask mig</button></div>
    <div class="in-stil" role="tablist" aria-label="Stil">${S.map(([k, s]) => `<button type="button" role="tab" data-stil="${k}" aria-selected="${k === stil}"><span class="in-sw">${[LOFTE[s.loft?.bo || "gips"].farve, F.VAEGGE[s.vaeg.bo].farve, F.GULVE[s.gulv.bo].farve, s.pal.trae, s.pal.stof].map((c) => `<i style="background:${hex(c)}"></i>`).join("")}</span><b>${esc(s.navn)}</b><small>${esc(s.tekst)}</small></button>`).join("")}</div>
    <details class="in-card in-bland"${st.bland ? " open" : ""}><summary>Bland din egen stil${Object.keys(bl).length ? " (ændret)" : ""}</summary><p class="in-note">Behold gulv og vægge fra ${esc(F.STILE[stil].navn)}, og vælg selv farverne. Møbler, Jarvis har sat, skifter med det samme.</p>
      <div class="in-lab">Køkken og skabe: ${esc(UDSEENDER.find((u) => u.id === U.koek)?.navn || "")}</div><div class="in-prik">${UDSEENDER.map((u) => prik("data-bk", u.id, U.koek === u.id, u.navn, MATERIALER[u.farve][1])).join("")}</div>
      <div class="in-lab">Træ på møbler: ${esc(MATERIALER[traeAf(U.rest)][0])}</div><div class="in-prik">${[...TRAESORTER, "sort"].map((k) => prik("data-bt", k, traeAf(U.rest) === k, MATERIALER[k][0], MATERIALER[k][1])).join("")}</div>
      <div class="in-lab">Betræk: ${esc(STOFFER[U.stof]?.[0] || "")}</div><div class="in-prik">${STOFFER.map((q, i) => prik("data-bs", i, U.stof === i, q[0], q[1])).join("")}</div>
      ${Object.keys(bl).length ? `<div class="in-chips"><button type="button" data-a="blandvaek">Tilbage til stilens egne farver</button></div>` : ""}</details>
    <div class="in-card"><h4>Hvem bor her?</h4><div class="in-hjem">${tal("baby", "Baby")}${tal("barn", "Børn")}${tal("teen", "Teenagere")}</div><div class="in-chips">${chip("data-hjt", "kontor", hjem.kontor, "Hjemmekontor")}${chip("data-hjt", "motion", hjem.motion, "Motion")}${chip("data-hjt", "dyr", hjem.dyr, "Hund eller kat")}</div></div>
    <button type="button" class="in-stort" data-a="indret">${moebler ? "Indret hele huset om" : "Indret hele huset for mig"}</button>
    <div class="in-acts"><button type="button" data-a="3d">Se det i 3D</button><button type="button" data-a="walk">Gå rundt i huset</button><button type="button" data-a="talk">Sig det med tale</button><button type="button" data-a="ryd"${moebler ? "" : " disabled"}>Ryd møblerne</button></div>
    ${st.svar ? `<div class="in-svar" role="status"><b>${esc(st.svar.tekst)}</b>${st.svar.mangler?.length ? `<br>Der er ikke værelser nok til: ${esc(st.svar.mangler.map((k) => A.SLAGSNAVN[k]).join(", "))}. Vælg et stort rum herunder, og tryk på det under "Del".` : ""}<ul>${st.svar.rum.map((x) => `<li><b>${esc(x.navn)}</b>: ${esc(x.opst.toLowerCase())}${x.hvorfor?.length ? `<br><small>${esc(x.hvorfor.join(", "))}</small>` : ""}${x.fejl?.length ? `<br><small style="color:var(--warn, #b25c00)">Obs: ${esc(x.fejl.join(", "))}</small>` : ""}</li>`).join("")}</ul></div>` : ""}
    <div class="in-card" data-forslag></div>
    <figure class="in-plan">${plan.replace(/<g font-family/g, `<g pointer-events="none" font-family`)}</figure>
    <div class="in-leg"><span><i style="background:#ff5d5d"></i>Trangt</span><span><i style="background:#ffb020"></i>Smalt</span><span>Tryk på et rum for at ændre det.</span></div>
    ${r ? `<nav class="in-rumnav" role="tablist" aria-label="Rum">${rooms.map((x) => `<button type="button" role="tab" data-rv="${esc(x.name)}" aria-selected="${x.name === r.name}">${esc(x.name)}</button>`).join("")}</nav>
    <div class="in-card" data-rum="${esc(r.name)}"><h4>${esc(r.name)}</h4><p class="in-note" style="margin:0">${dk((r.bbox.x1 - r.bbox.x0) / 1000, 2)} × ${dk((r.bbox.y1 - r.bbox.y0) / 1000, 2)} m, ${dk(r.area > 500 ? r.area / 1e6 : r.area)} m². ${esc(fit[r.name]?.tekst || "")}</p>
      ${erVaer || m.meta?.rumbrug?.[r.name] ? `<div class="in-tre" style="margin-top:10px"><label>Rummet bruges som<select data-brug>${BRUG.map((k) => `<option value="${k}"${(m.meta?.rumbrug?.[r.name] || "") === k ? " selected" : ""}>${k ? esc(A.SLAGSNAVN[k][0].toUpperCase() + A.SLAGSNAVN[k].slice(1)) : `Jarvis vælger${slags && A.SLAGSNAVN[slags] ? ` (${A.SLAGSNAVN[slags]})` : ""}`}</option>`).join("")}</select></label></div>` : ""}
      <div class="in-lab">Forslag til rummet</div>
      ${bud.length ? `<div class="in-bud">${bud.map((b, i) => `<button type="button" data-bud="${i}" aria-pressed="${nu === b.id}">${rumTegning(m, r, b.ting)}<b>${esc(b.navn)}</b>${b.hvorfor.length ? `<span>${esc(b.hvorfor.slice(0, 2).join(", "))}</span>` : ""}${b.advarsel || b.fejl.length ? `<em>${esc(b.advarsel || b.fejl[0])}</em>` : ""}</button>`).join("")}</div>` : `<p class="in-note" style="margin:0">${/gang/i.test(r.name) ? "Gangen holdes fri, så man kan komme forbi." : "Jarvis har ingen faste forslag til dette rum. Sæt møbler ind under Plan med ＋ Indsæt."}</p>`}
      <div class="in-lab">Overflader</div><div class="in-tre"><label>Gulv<select data-k="gulv">${opt(F.GULVE, f.gulv)}</select></label><label>Vægge<select data-k="vaeg">${opt(F.VAEGGE, f.vaeg)}</select></label><label>Loft<select data-k="loft">${opt(LOFTE, f.loft)}</select><svg viewBox="0 0 240 34" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>${loftProeve(f.loft, "inlp")}</defs><rect width="240" height="34" fill="url(#inlp)"/></svg></label></div>
      <p class="in-note">${esc(LOFTE[f.loft].navn)} ${AKUSTIK[LOFTE[f.loft].akustik]}${LOFTE[f.loft].fald ? ` og tager ca. ${LOFTE[f.loft].fald / 10} cm af højden` : ""}.${lavt.some((x) => x.rum === r.name) ? ` <b style="color:var(--warn, #b25c00)">Så er der kun ${dk(lavt.find((x) => x.rum === r.name).mm / 1000, 2)} m til loftet. Et beboelsesrum skal have mindst 2,3 m.</b>` : ""}</p>
      <div class="in-chips">${chip("data-alle", "1", false, "Brug gulv, vægge og loft i alle opholdsrum")}</div></div>
    <div class="in-card" data-del><h4>Del ${esc(r.name.toLowerCase())}</h4><p class="in-note" style="margin:0">Vælg, hvad det nye rum skal være. Jarvis finder pladsen og sætter væg og dør.</p>
      <div class="in-chips">${D.NYE.map((id) => chip("data-dels", id, st.delSlags === id && st.del, RUM.find((x) => x.id === id).navn)).join("")}</div>
      ${st.del ? (st.del.length ? `<div class="in-bud" style="margin-top:12px">${st.del.map((x, i) => { const R = F.roomsOf(x.m), a = R.find((q) => q.name === x.navn), hel = { ...r, rects: null, name: r.name }; void a; return `<button type="button" data-delv="${i}">${rumTegning(x.m, hel, [])}<b>${esc(x.navn)} på ${dk(x.areal)} m²</b><span>${esc(x.restNavn)} bliver ${dk(x.rest)} m²${x.doer ? ", dør med" : ""}</span></button>`; }).join("")}</div>` : `<p class="in-note">Det er der ikke plads til i ${esc(r.name.toLowerCase())}. Begge rum skal kunne nås, og rum til ophold skal have vindue.</p>`) : ""}
      <div class="in-lab">Skil af uden at bygge</div><div class="in-chips">${RUMDELERE.map((t, i) => chip("data-skil", i, false, t)).join("")}</div>
      ${nabo.length ? `<div class="in-lab">Læg sammen med</div><div class="in-chips">${nabo.slice(0, 6).map((x) => chip("data-sam", x.navn, false, x.navn)).join("")}</div>` : ""}</div>` : ""}
    <div class="in-card"><h4>Plads omkring møblerne</h4>${!moebler ? `<p class="in-note" style="margin:0">Der står ingen møbler endnu.</p>` : bad.length ? `<ul class="in-list">${bad.slice(0, 8).map((c) => `<li><div><b>${esc(c.rum)}</b>: ${esc(c.ting.toLowerCase())} mod ${esc(c.mod)}<small>${c.hvorfor && c.hvorfor !== "gennemgang" ? esc(c.hvorfor) + ", " : ""}sigt efter mindst ${F.cm(c.krav)}</small></div><span style="color:${c.status === "trang" ? "#d64545" : "var(--warn, #b25c00)"}"><b>${F.cm(c.mm)}</b></span></li>`).join("")}</ul>` : `<p class="in-fit ok" style="margin:0">Der er god plads omkring alle møbler.</p>`}
      <p class="in-note">Målene er almindelige tommelfingerregler for indretning, ikke lovkrav.</p></div>
    <div class="in-card"><h4>Møbellag</h4><p class="in-note" style="margin:0 0 6px">Skjul, lås eller farv møblerne lag for lag. Det gælder i plan, 3D, ark og fotobilleder.</p><div data-mlagliste></div></div>
    <div class="in-card"><h4>Materialer</h4><ul class="in-list">${list.map((x) => `<li><div><b>${x.art === "maling" ? "Maling: " : ""}${esc(x.art === "maling" ? x.navn.toLowerCase() : x.navn)}</b><small>${{ gulv: "Gulv", vaeg: "Vægge", loft: "Loft" }[x.slags]} i ${esc(x.rum.slice(0, 6).join(", "))}${x.rum.length > 6 ? " m.fl." : ""}</small></div><span>${dk(x.m2)} m²${x.spild ? `<small>køb ca. ${dk(x.koeb)} m²${x.stk ? `, ${x.stk} stk.` : ""}</small>` : ""}${x.laegter ? `<small>ca. ${x.laegter} m lægter</small>` : ""}</span></li>`).join("")}</ul>
      <p class="in-note">Målt på tegningen. "Køb ca." har spild lagt til. Formaterne er typiske handelsmål. Troldtekt-plader er regnet som 60 × 120 cm eller 60 × 240 cm, skruet på lægter for hver 60 cm.</p></div>`;
  // ---------------- Tryk ----------------
  const set = (n, msg) => { st.budM = null; api.setModel(n); api.refresh?.(); const p = host.closest(".cad-pane"), y = p?.scrollTop; renderIndret(host, n, api); if (p) p.scrollTop = y; if (msg) api.toast?.(msg); }, igen = () => { const p = host.closest(".cad-pane"), y = p?.scrollTop; renderIndret(host, m, api); if (p) p.scrollTop = y; };
  const vaelg = (navn, rul) => { st.rum = navn; st.del = null; igen(); if (rul) host.querySelector(".in-rumnav")?.scrollIntoView({ block: "start", behavior: "smooth" }); host.querySelector('.in-rumnav [aria-selected="true"]')?.scrollIntoView({ inline: "center", block: "nearest" }); };
  const gør = (fn, msg) => { const n = fn(m); st.budM = null; set(n, msg); };
  forslagKort(host.querySelector("[data-forslag]"), m, gør, { toast: api.toast, mini: (x) => finishPlan(x, rooms, []) }); lagPanel(host.querySelector("[data-mlagliste]"), m, gør, { toast: api.toast, titel: false });
  // Gulvfladerne på planen er knapper til rummene
  const flader = [...host.querySelectorAll(".in-plan .in-fl")]; let n = 0; for (const x of rooms) { const antal = x.poly ? 1 : x.rects?.length || 1; for (let i = 0; i < antal; i++) { const e = flader[n++]; if (!e) continue; e.dataset.rumtryk = x.name; e.classList.toggle("valgt", x.name === r?.name && antal === 1); } }
  host.querySelector(".in-plan").onclick = (e) => { const svg = host.querySelector(".in-plan svg"), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse()), x = rooms.find((q) => (q.rects?.length ? q.rects : [q.bbox]).some((b) => p.x > b.x0 - 40 && p.x < b.x1 + 40 && -p.y > b.y0 - 40 && -p.y < b.y1 + 40)); if (x) vaelg(x.name, true); };
  host.onclick = (e) => { const b = e.target.closest("button"); if (!b || !host.contains(b)) return; let d = b.dataset, stilValg = d.stil;
    if (d.gr != null) { st.gruppe = d.gr; return igen(); }
    const blandet = (n, msg) => { st.bland = true; if ((m.items || []).some((t) => t.auto)) n = A.indretHus(n, { behold: rooms.filter((x) => A.egneI(m, x)).map((x) => x.name) }).m; return set(n, msg); };
    if (d.bk) return blandet(A.medBland(m, { koek: d.bk }), `Køkken: ${b.title}`); if (d.bt) return blandet(A.medBland(m, { rest: d.bt }), `Træ: ${b.title}`); if (d.bs) return blandet(A.medBland(m, { stof: +d.bs }), `Betræk: ${b.title}`); if (d.a === "blandvaek") return blandet(A.medBland(m, null), "Stilens egne farver er tilbage");
    if (d.a === "overrask") { const L = Object.keys(F.STILE).filter((k) => k !== stil && (!st.gruppe || STILGRUPPER[st.gruppe][1].includes(k))), k = L[Math.floor(Math.random() * L.length)]; if (!k) return; stilValg = k; }
    if (stilValg) { d = { stil: stilValg }; st.svar = null; const har = (m.items || []).some((t) => t.auto); let n2 = F.setStil(m, d.stil); if (har) { const egne = rooms.filter((x) => A.egneI(m, x)).map((x) => x.name); n2 = A.indretHus(n2, { stil: d.stil, behold: egne }).m; } return set(n2, `Stil: ${F.STILE[d.stil].navn}`); }
    if (d.hj) { const [k, v] = d.hj.split("|"); return set(A.medHjem(m, { [k]: hjem[k] + +v })); } if (d.hjt) return set(A.medHjem(m, { [d.hjt]: !hjem[d.hjt] }));
    if (d.rv) return vaelg(d.rv);
    if (d.bud) { const x = bud[+d.bud]; if (x) set(A.brugBud(m, r.name, x), `${x.navn} er sat ind i ${r.name.toLowerCase()}`); return; }
    if (d.alle) { const op = rooms.filter((x) => F.roomKind(x.name) === "bo").map((x) => x.name); return set(F.setFinish(m, op, { gulv: f.gulv, vaeg: f.vaeg, loft: f.loft }), `Sat i ${op.length} rum`); }
    if (d.dels) { st.delSlags = d.dels; st.del = D.delForslag(m, r.name, { slags: d.dels, antal: 4 }); return igen(); }
    if (d.delv) { const x = st.del[+d.delv]; st.del = null; if (x) { const fdr = D.faerdig(x); st.rum = x.navn; set(fdr, `${x.tekst} Fortryd under Plan.`); } return; }
    if (d.skil) { const x = D.skilAf(m, r.name, +d.skil); if (x.fejl) api.toast?.("⚠️ " + x.fejl); else set(x.m, x.tekst); return; }
    if (d.sam) { const x = D.laegSammen(m, r.name, d.sam); if (x.fejl) return api.toast?.("⚠️ " + x.fejl); st.rum = x.navn; set(x.m, x.tekst); st.svar = { tekst: `${x.tekst} ${x.advarsel}`, rum: [] }; return renderIndret(host, x.m, api); }
    if (d.a === "indret") { const { m: mn } = navngiv(m), egne = F.roomsOf(mn).filter((x) => A.egneI(mn, x)).map((x) => x.name), u = A.indretHus(mn, { stil, behold: egne }), sat = u.rum.filter((x) => x.opst); if (!sat.length && egne.length) return api.toast?.("Du har selv møbleret rummene. Fjern møblerne først, hvis Jarvis skal gøre det.");
      st.svar = { tekst: `${sat.length} rum er indrettet i stilen ${F.STILE[stil].navn}.${egne.length ? ` ${egne.join(", ")} har du selv møbleret, så ${egne.length === 1 ? "det" : "dem"} er ikke rørt.` : ""}`, rum: sat, mangler: u.mangler }; return set(u.m, `Huset er indrettet. Fortryd under Plan.`); }
    if (d.a === "ryd") { st.svar = null; return set({ ...m, items: (m.items || []).filter((t) => t.type === "trappe" || ML.laast(m, t)) }, "Møblerne er fjernet. Låste møbler blev stående. Fortryd under Plan."); }
    if (d.a === "3d") return api.setPane?.("3d"); if (d.a === "walk") return api.walk?.(); if (d.a === "talk") return api.talk?.(); };
  host.onchange = (e) => { const s = e.target; if (s.dataset.brug != null) return set(A.medBrug(m, r.name, s.value)); if (s.dataset.k) return set(F.setFinish(m, [r.name], { [s.dataset.k]: s.value })); };
}
