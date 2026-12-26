// Fanen Byggeansøgning: tjekliste over det, kommunen skal have, de manglende oplysninger og ansøgningssættet som PDF.
import { esc } from "./core.js";
import { ansoegningsData, ansoegningsStatus, ansoegningsTjek } from "./ansoegning.js";
import { drawingSet, logEksport, projektOf, setPdf, setProjekt } from "./tegningssaet.js";

const IK = { ok: "✓", bad: "✕", warn: "!", info: "i" }, slug = (s) => String(s || "projekt").replace(/[^\p{L}\d ._-]/gu, "").trim().slice(0, 50) || "projekt";
let valgt = 0;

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
    <div class="card as-form"><h3>Oplysninger til ansøgningen</h3><div class="as-felter">${felt("navn", "Projektets navn", "fx Parcelhus Skovvej 4")}${felt("adresse", "Adresse")}${felt("matrikel", "Matrikelnummer", "fx 12ab, Ikast By")}${felt("bygherre", "Ejer/bygherre")}${felt("konstruktionsklasse", "Konstruktionsklasse", "typisk KK1")}${felt("brandklasse", "Brandklasse", "typisk BK1")}<label class="as-f as-bred"><span>Beskrivelse af arbejdet</span><input data-pf="beskrivelse" value="${esc(P.beskrivelse)}" placeholder="fx Nyt enfamiliehus i ét plan med saddeltag"/></label></div></div>
    <div class="as-grid"><div class="as-liste" role="listbox" aria-label="Ark">${S.ark.map((a, i) => `<button type="button" role="option" data-ark="${i}" aria-selected="${i === valgt}"><b>${a.nr}</b><span>${esc(a.titel)}</span><small>${a.skala ? `1:${a.skala}` : ""}</small></button>`).join("")}</div>
      <button type="button" class="as-ark" aria-label="Åbn arket i fuld skærm">${S.ark[valgt].svg}</button></div>
    <p class="muted an-note">Ansøgningen sendes via Byg og Miljø (bygogmiljoe.dk) med MitID. Tallene er regnet ud fra tegningen og er vejledende – kommunen afgør sagen, og lokalplan og servitutter kan stille andre krav. Statik, energiramme og brandforhold dokumenteres af din rådgiver.</p>`;
  const igen = () => renderAnsoeg(host, ctx.get(), ctx), msg = (t) => { const e = host.querySelector(".as-msg"); if (e) e.textContent = t; };
  host.querySelectorAll("[data-ark]").forEach((b) => (b.onclick = () => { valgt = +b.dataset.ark; host.querySelectorAll("[data-ark]").forEach((x) => x.setAttribute("aria-selected", String(x === b))); host.querySelector(".as-ark").innerHTML = S.ark[valgt].svg; }));
  host.querySelector(".as-ark").onclick = () => ctx.openViewer(host.querySelector(".as-ark svg").outerHTML, S.ark[valgt].title);
  host.querySelectorAll("[data-pf]").forEach((i) => (i.onchange = () => { ctx.setModel(setProjekt(ctx.get(), { [i.dataset.pf]: i.value.trim() })); igen(); }));
  host.querySelectorAll("[data-an]").forEach((b) => (b.onclick = async () => {
    const k = b.dataset.an; if (k === "kloak" || k === "saet") return ctx.setPane(k);
    b.disabled = true; msg("Laver ansøgningssættet …");
    try { const p = projektOf(ctx.get()), fil = `${slug(p.navn || p.adresse || "jarvis-projekt")} - byggeansøgning.pdf`, r = await setPdf(ctx.get(), { kun: "ansoegning" }); ctx.download(fil, r.pdf, "application/pdf"); ctx.setModel(logEksport(ctx.get(), fil)); igen(); host.querySelector(".as-msg").textContent = `${fil} er hentet (${r.ark.length} ark).`; }
    catch (e) { b.disabled = false; msg(`Filen kunne ikke laves: ${e.message}`); }
  }));
}
