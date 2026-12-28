// Fanen Byggeansøgning: tjekliste over det, kommunen skal have, de manglende oplysninger og ansøgningssættet som PDF.
import { esc } from "./core.js";
import { outerBox } from "./cad-plan.js";
import { hjoerner, HJOERNER, saetGraense, saetSkeltype, saetTerraen, skelSider, tal, terraen, TERRAEN } from "./terraen.js";
import { saetTagetage, tagetage } from "./tagetage.js";
import { foreslaaLoft } from "./loft.js";
import { floorsOf } from "./cad.js";
import { ansoegningsData, ansoegningsStatus, ansoegningsTjek } from "./ansoegning.js";
import { drawingSet, logEksport, projektOf, setPdf, setProjekt } from "./tegningssaet.js";

const IK = { ok: "✓", bad: "✕", warn: "!", info: "i" }, slug = (s) => String(s || "projekt").replace(/[^\p{L}\d ._-]/gu, "").trim().slice(0, 50) || "projekt";
let valgt = 0;
const kom = (v, d = 2) => (v == null || !Number.isFinite(v) ? "" : String(Math.round(v * 10 ** d) / 10 ** d).replace(".", ","));
/** Skel, terræn og lokalplan: det, tegningen ikke selv kan vide. Terrænet skrives i cm under gulvet – eller som koter, når gulvets kote er kendt. */
function grundKort(m) {
  const S = skelSider(m), G = m.site?.graenser || {}, T = terraen(m), H = hjoerner(outerBox(m)), gk = m.site?.gulvkote, kendt = Number.isFinite(gk), navn = (s) => s[0].toUpperCase() + s.slice(1);
  const f = (a, l, v, ph) => `<label class="as-f"><span>${l}</span><input ${a} inputmode="decimal" value="${esc(v)}" placeholder="${esc(ph)}"/></label>`;
  return `<div class="card as-form an-grund"><h3>Skel, terræn, tagetage og lokalplan</h3>
    <h4>Hvad er der på den anden side af skellet?</h4>${S.length ? `<div class="as-felter">${S.map((s, i) => `<label class="as-f"><span>Mod ${s.retning}, ${kom(s.laengde / 1000, 1)} m${s.type === "vej" && !s.valgt ? " (gæt ud fra adressen)" : ""}</span><select data-skel="${i}">${[["nabo", "Nabo"], ["vej", "Vej"], ["sti", "Sti"]].map(([k, t]) => `<option value="${k}"${s.type === k ? " selected" : ""}>${t}</option>`).join("")}</select></label>`).join("")}</div><p class="muted">Husets højde begrænses mod nabo og sti, men ikke mod vej. Alle skel kræver mindst 2,5 m.${S.some((s) => s.type === "vej" && !s.valgt) ? ` <button class="btn sub" type="button" data-an="vejok">Gættet på vejen er rigtigt</button>` : ""}</p>` : `<p class="muted">Skellet er ikke hentet. Sæt adressen på tegningen først.</p>`}
    <h4>Terrænet ved husets hjørner</h4><div class="as-felter">${f("data-gulvkote", "Gulvets kote (DVR90), hvis du kender den", kendt ? kom(gk) : "", "fx 23,45")}${H.map(([x, y], i) => f(`data-terr="${i}"`, `${navn(HJOERNER[i])} ${kendt ? "(kote, DVR90)" : "(cm under gulv)"}`, kendt ? kom(gk + T.z(x, y) / 1000) : kom(-T.z(x, y) / 10, 0), kendt ? kom(gk + TERRAEN / 1000) : "15")).join("")}</div>
    <p class="muted">${kendt ? "Skriv terrænets kote ved hvert hjørne." : "Skriv, hvor mange cm terrænet ligger under gulvet i stuen. Ligger det over gulvet, så skriv minus."} Facader, snit, fundament, situationsplan og højdekontrol følger med.${T.maalt ? ` <button class="btn sub" type="button" data-an="plan0">Plan grund igen</button>` : ""}</p>
    ${(() => { const TE = tagetage(m), b = m.roof?.tagetage || ""; return TE || b ? `<h4>Tagetagen</h4><div class="as-felter"><label class="as-f"><span>Bruges loftet til beboelse?</span><select data-tagetage="1">${[["", "Nej"], ["ny", "Ja, det indrettes nu"], ["findes", "Ja, det er allerede indrettet"]].map(([k, t]) => `<option value="${k}"${b === k ? " selected" : ""}>${t}</option>`).join("")}</select></label></div><p class="muted">${TE ? `Efter 1,5 m-reglen er det ${kom(TE.areal, 1)} m², og ${kom(TE.staa, 1)} m² har mindst 2,3 m under skråvæggen.` : "Taget er for lavt til, at noget tæller med."} Så tæller tagetagen som en etage, og den får sit eget ark.</p>${b ? `<div class="row an-loft"><button class="btn sub" type="button" data-an="loft">${m.levels?.tag?.walls?.length ? "Lav nyt forslag til rum" : "Lav forslag til rum"}</button><button class="btn sub" type="button" data-an="loftplan">Åbn planen for tagetagen</button></div>` : ""}` : ""; })()}
    <h4>Lokalplanens grænser</h4><div class="as-felter"><label class="as-f"><span>Lokalplan</span><input data-graense="navn" value="${esc(G.navn || "")}" placeholder="fx Lokalplan 123"/></label>${[["pct", "Bebyggelsesprocent, højst", "30"], ["hoejde", "Højde, højst (m)", "8,5"], ["etager", "Etager, højst", "2"], ["skel", "Afstand til skel, mindst (m)", "2,5"], ["byggelinje", "Byggelinje mod vej (m)", "ingen"]].map(([k, l, p]) => f(`data-graense="${k}"`, l, G[k] == null ? "" : kom(G[k]), p)).join("")}</div><p class="muted">Lad et felt stå tomt, når lokalplanen ikke siger noget. Så bruges bygningsreglementet.</p></div>`;
}

/** ctx: { get, setModel, toast, download, openViewer, setPane } */
export function renderAnsoeg(host, m, ctx) {
  if (!host) return; if (!m.walls?.length) { host.innerHTML = `<div class="empty">Tegn eller beskriv et hus først – så samler Jarvis byggeansøgningen.</div>`; return; }
  let S; try { S = drawingSet(m, { images: false, kun: "ansoegning" }); } catch (e) { host.innerHTML = `<div class="empty">Ansøgningen kunne ikke samles: ${esc(e.message)}</div>`; return; }
  const D = ansoegningsData(m), tj = ansoegningsTjek(m, D), st = ansoegningsStatus(tj), P = projektOf(m), grupper = [...new Set(tj.map((t) => t.gruppe))]; valgt = Math.min(valgt, S.ark.length - 1);
  const felt = (k, l, ph = "") => `<label class="as-f"><span>${l}</span><input data-pf="${k}" value="${esc(P[k] ?? "")}" placeholder="${esc(ph)}"/></label>`;
  host.innerHTML = `<div class="as-bar"><button class="btn" type="button" data-an="pdf">Hent ansøgningssæt (PDF)</button><button class="btn sub" type="button" data-an="kloak">Åbn kloakplanen</button><button class="btn sub" type="button" data-an="saet">Hele tegningssættet</button></div>
    <p class="as-msg ${st.klar ? "ok" : ""}" aria-live="polite"><b>${esc(st.tekst)}.</b> ${S.ark.length} ark i A3: oplysninger, situationsplan, højder og arealer, planer, tagplan, facader, snit, afløbsplan og redning med dagslys.</p>
    <div class="cad-kpi"><div><span>Bebygget</span><b>${D.pct != null ? String(D.pct).replace(".", ",") + " %" : "–"}</b></div><div><span>Højde</span><b>${D.hoejde != null ? String(D.hoejde).replace(".", ",") + " m" : "–"}</b></div><div><span>Nærmeste skel</span><b>${D.skel != null ? String(D.skel).replace(".", ",") + " m" : "–"}</b></div><div><span>Etageareal</span><b>${String(D.medregnet).replace(".", ",")} m²</b></div></div>
    ${grupper.map((g) => `<div class="card ax-rules an-tjek"><h3>${esc(g)}</h3><ul class="ax-checks">${tj.filter((t) => t.gruppe === g).map((t) => `<li class="${t.level}"><b class="ax-ic">${IK[t.level]}</b><div><b>${esc(t.title)}</b><span>${esc(t.text)}</span></div></li>`).join("")}</ul></div>`).join("")}
    ${grundKort(m)}
    <div class="card as-form"><h3>Oplysninger til ansøgningen</h3><div class="as-felter">${felt("navn", "Projektets navn", "fx Parcelhus Skovvej 4")}${felt("adresse", "Adresse")}${felt("matrikel", "Matrikelnummer", "fx 12ab, Ikast By")}${felt("bygherre", "Ejer/bygherre")}${felt("konstruktionsklasse", "Konstruktionsklasse", "typisk KK1")}${felt("brandklasse", "Brandklasse", "typisk BK1")}<label class="as-f as-bred"><span>Beskrivelse af arbejdet</span><input data-pf="beskrivelse" value="${esc(P.beskrivelse)}" placeholder="fx Nyt enfamiliehus i ét plan med saddeltag"/></label></div></div>
    <div class="as-grid"><div class="as-liste" role="listbox" aria-label="Ark">${S.ark.map((a, i) => `<button type="button" role="option" data-ark="${i}" aria-selected="${i === valgt}"><b>${a.nr}</b><span>${esc(a.titel)}</span><small>${a.skala ? `1:${a.skala}` : ""}</small></button>`).join("")}</div>
      <button type="button" class="as-ark" aria-label="Åbn arket i fuld skærm">${S.ark[valgt].svg}</button></div>
    <p class="muted an-note">Ansøgningen sendes via Byg og Miljø (bygogmiljoe.dk) med MitID. Tallene er regnet ud fra tegningen og er vejledende – kommunen afgør sagen, og lokalplan og servitutter kan stille andre krav. Statik, energiramme og brandforhold dokumenteres af din rådgiver.</p>`;
  const igen = () => renderAnsoeg(host, ctx.get(), ctx), msg = (t) => { const e = host.querySelector(".as-msg"); if (e) e.textContent = t; };
  host.querySelectorAll("[data-ark]").forEach((b) => (b.onclick = () => { valgt = +b.dataset.ark; host.querySelectorAll("[data-ark]").forEach((x) => x.setAttribute("aria-selected", String(x === b))); host.querySelector(".as-ark").innerHTML = S.ark[valgt].svg; }));
  host.querySelector(".as-ark").onclick = () => ctx.openViewer(host.querySelector(".as-ark svg").outerHTML, S.ark[valgt].title);
  host.querySelectorAll("[data-pf]").forEach((i) => (i.onchange = () => { ctx.setModel(setProjekt(ctx.get(), { [i.dataset.pf]: i.value.trim() })); igen(); }));
  const saet = (m2) => { ctx.setModel(m2); setTimeout(() => {   // først når markøren er flyttet: så bliver den stående i det næste felt
    const e = document.activeElement, n = host.contains(e) && ["terr", "graense", "skel", "gulvkote", "tagetage"].find((k) => k in e.dataset), v = n && e.dataset[n]; if (!host.isConnected) return; igen(); if (n) host.querySelector(v ? `[data-${n}="${v}"]` : `[data-${n}]`)?.focus({ preventScroll: true }); }, 0); };
  host.querySelectorAll("[data-skel]").forEach((i) => (i.onchange = () => saet(saetSkeltype(ctx.get(), +i.dataset.skel, i.value))));
  const te = host.querySelector("[data-tagetage]"); if (te) te.onchange = () => saet(saetTagetage(ctx.get(), te.value));
  host.querySelectorAll("[data-graense]").forEach((i) => (i.onchange = () => saet(saetGraense(ctx.get(), i.dataset.graense, i.value))));
  const gk = host.querySelector("[data-gulvkote]"); if (gk) gk.onchange = () => { const c = ctx.get(), v = tal(gk.value), site = { ...(c.site || {}) }; if (v == null) delete site.gulvkote; else site.gulvkote = Math.round(v * 1000) / 1000; saet({ ...c, site }); };
  host.querySelectorAll("[data-terr]").forEach((i) => (i.onchange = () => { const c = ctx.get(), b = outerBox(c), T = terraen(c), g = c.site?.gulvkote, z = hjoerner(b).map(([x, y]) => T.z(x, y)), v = tal(i.value), ny = v == null ? TERRAEN : Number.isFinite(g) ? (v - g) * 1000 : -v * 10;
    if (Math.abs(ny) > 10000) { ctx.toast?.("Terrænet ligger mere end 10 m fra gulvet. Tjek tallet."); return igen(); } z[+i.dataset.terr] = ny; saet(saetTerraen(c, b, z)); }));
  host.querySelectorAll("[data-an]").forEach((b) => (b.onclick = async () => {
    const k = b.dataset.an; if (k === "loftplan") return ctx.visPlan?.(floorsOf(ctx.get())); if (k === "loft") { const r = foreslaaLoft(ctx.get()); ctx.toast?.(r.fejl || r.kort); if (r.m) saet(r.m); return; }
    if (k === "plan0") return saet(saetTerraen(ctx.get(), null, null)); if (k === "vejok") { let c = ctx.get(); skelSider(c).forEach((s, i) => { if (s.type === "vej" && !s.valgt) c = saetSkeltype(c, i, "vej"); }); return saet(c); }
    if (k === "kloak" || k === "saet") return ctx.setPane(k);
    b.disabled = true; msg("Laver ansøgningssættet …");
    try { const p = projektOf(ctx.get()), fil = `${slug(p.navn || p.adresse || "jarvis-projekt")} - byggeansøgning.pdf`, r = await setPdf(ctx.get(), { kun: "ansoegning" }); ctx.download(fil, r.pdf, "application/pdf"); ctx.setModel(logEksport(ctx.get(), fil)); igen(); host.querySelector(".as-msg").textContent = `${fil} er hentet (${r.ark.length} ark).`; }
    catch (e) { b.disabled = false; msg(`Filen kunne ikke laves: ${e.message}`); }
  }));
}
