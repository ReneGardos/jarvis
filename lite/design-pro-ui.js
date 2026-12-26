// Skærmene til det avancerede facadedesign (Tegning → Design): forslag på dit eget hus, facaden set fra alle sider, hvor man trykker på et vindue,
// egne farver, flere materialer, detaljer, gemte designs og ønsker skrevet med ord. Regnearbejdet ligger i design-pro.js.
import { esc } from "./core.js";
import { facadeProSVG } from "./cad-plan.js";
import { COVERS, DOORS, FACADES, WINDOWS, coverOf, designOf, facadeOf, rammeFarve } from "./design.js";
import * as P from "./design-pro.js";
import { MERE_SEK, huskFoerste, ideerHTML, mereKlik, mereSkift, mereTekst, sammenHTML, udstyrHTML, vurderHTML } from "./design-mere-ui.js";

const kr = (n) => Math.round(n).toLocaleString("da-DK") + " kr", mm = (v) => (v / 10).toLocaleString("da-DK") + " cm";
const st = { side: "south", valgt: null, hvem: "en", svar: null, foer: false, fcache: null, fm: null, nat: false };
const SEK = { forslag: "Forslag til dit hus", detaljer: "Detaljer", farver: "Farver", ...MERE_SEK };
/** De ekstra afsnit: { id: html(m) }. */
export const MERE = { ideer: (m) => ideerHTML(m, { side: st.side, sider: visning(m, { kunSider: true }) }), udstyr: (m) => udstyrHTML(m, { prev: visning(m) }), vurder: (m) => vurderHTML(m, { prev: visning(m) }), sammen: (m) => sammenHTML(m, { side: st.side, sider: visning(m, { kunSider: true }) }) };
export { huskFoerste };
export const PRO_SEK = SEK;

/** Facaden (kun huset) fra den valgte side. Vinduer og døre kan trykkes på. */
export function visning(m, { vaelg = false, kunSider = false } = {}) {
  let svg = ""; if (!kunSider) try { svg = facadeProSVG(m, st.side, { ren: true, nat: st.nat && !vaelg }); } catch { svg = `<p class="muted">Facaden kunne ikke tegnes.</p>`; }
  return `<div class="dp-prev${vaelg ? " vaelg" : ""}"><div class="dp-side seg" role="group" aria-label="Facade mod">${Object.entries(P.SIDER).map(([k, t]) => `<button type="button" data-dpside="${k}" aria-pressed="${st.side === k}">${t}</button>`).join("")}</div>${kunSider ? "" : `<div class="dp-svg">${svg}${vaelg ? "" : `<button type="button" class="dp-nat" data-dpnat aria-pressed="${st.nat}">${st.nat ? "Vis dag" : "Vis aften"}</button>`}</div>`}${vaelg ? `<p class="dp-tip">Tryk på et vindue eller en dør på tegningen for at rette netop den.</p>` : ""}</div>`;
}
const chip = (attr, key, on, navn, lille = "", farve = "") => `<button type="button" class="ds-opt${on ? " on" : ""}" ${attr}="${esc(key)}" aria-pressed="${!!on}">${farve ? `<i class="ds-dot" style="background:${farve}"></i>` : ""}<span class="ds-l">${esc(navn)}</span>${lille ? `<small>${esc(lille)}</small>` : ""}</button>`;
const valg = (navn, feltNavn, nu, muligheder) => `<label class="dp-felt"><span>${esc(navn)}</span><select data-dpsel="${feltNavn}">${muligheder.map(([k, t]) => `<option value="${k}"${String(nu ?? "") === String(k) ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
const materialer = (foerst) => [["", foerst], ...Object.entries(FACADES).map(([k, f]) => [k, f.navn])];
/** Farvevælger: kendte farver som prøver, fri farve og "standard". */
export const farvevalg = (navn, k, nu, egen) => `<div class="dp-farve"><div class="dp-fh"><b>${esc(navn)}</b><small>${egen ? esc(P.farveNavn(egen)) : "materialets egen farve"}</small>${egen ? `<button type="button" class="dp-lille" data-dpfarve="${k}|">Standard</button>` : ""}<label class="dp-fri" title="Vælg helt frit"><input type="color" data-dpfri="${k}" value="${egen || nu}" aria-label="${esc(navn)}: vælg farve frit"></label></div>
  <div class="dp-prv">${P.FARVER.map((f) => `<button type="button" data-dpfarve="${k}|${f.color}" aria-pressed="${egen === f.color}" title="${esc(`${f.navn}, ${f.kode}`)}" aria-label="${esc(`${navn}: ${f.navn}, ${f.kode}`)}" style="background:${f.color}"></button>`).join("")}</div></div>`;

function ordBoks() { const s = st.svar; return `<form class="dp-ord" data-dpord><label for="dpOrd">Skriv, hvad du ønsker</label><div class="row"><input id="dpOrd" type="text" enterkeyhint="done" autocomplete="off" placeholder="hvid puds, lærk i gavlen, markiser mod syd"><button class="btn primary" type="submit">Lav det</button></div>${s ? `<p class="dp-svar${s.gjort.length ? "" : " nej"}">${s.gjort.length ? `✓ ${esc(s.gjort.join(" · "))}` : "Det forstod jeg ikke."}${s.ikke.length ? ` <span>Ikke forstået: ${esc(s.ikke.join(", "))}. Nævn et materiale, en farve eller en del af huset.</span>` : ""}</p>` : ""}</form>`; }
function liste(m) { if (st.fm !== m) { st.fm = m; try { st.fcache = P.forslag(m); } catch (e) { console.warn("designforslag", e); st.fcache = []; } } return st.fcache; }

export function forslagHTML(m) {
  const G = P.gemte(m), F = liste(m), nu = (() => { try { return P.prisPro(m).total; } catch { return 0; } })(), side = st.side;
  const tegn = (x) => { try { return facadeProSVG(x, side, { ren: true }); } catch { return ""; } };
  return `${ordBoks()}<p class="dp-note">Nu: ${esc(P.beskriv(m))}. Tag: ${esc(coverOf(m).navn.toLowerCase())}.</p>
    <div class="ds-gl">Forslag tegnet på dit hus, set fra</div>${visning(m, { kunSider: true })}
    <div class="dp-kort">${F.map((f) => `<button type="button" class="dp-k" data-dpforslag="${f.id}"><span class="dp-mini">${tegn(f.m)}</span><b>${esc(f.navn)}</b><span>${esc(f.ide)}</span><small>${kr(f.total)}${nu ? ` · ${f.total >= nu ? "+" : "−"}${kr(Math.abs(f.total - nu))} i forhold til nu` : ""}</small>${f.advarsler.length ? `<em>${esc(f.advarsler[0])}</em>` : ""}</button>`).join("")}</div>
    <p class="dp-note">Husets form, taghældning og vinduernes mål bliver, som de er. Prisen er for facade, tag, vinduer og yderdøre lavet helt nye (ekskl. moms), ikke for at male om.</p>
    <div class="ds-gl">Dine gemte designs</div>
    <div class="row dp-gem"><input id="dpNavn" type="text" maxlength="40" placeholder="Navn, fx Sort med eg" aria-label="Navn på designet"><button type="button" class="btn" data-dpgem>Gem dette design</button></div>
    ${G.length ? `<div class="dp-kort">${G.map((g) => { const x = P.brugGemt(m, g.id); let t = 0; try { t = P.prisPro(x).total; } catch {} return `<div class="dp-k gemt"><button type="button" class="dp-mini" data-dpbrug="${g.id}" aria-label="Brug ${esc(g.navn)}">${tegn(x)}</button><b>${esc(g.navn)}</b><small>${kr(t)}${nu ? ` · ${t >= nu ? "+" : "−"}${kr(Math.abs(t - nu))} i forhold til nu` : ""}</small><div class="row"><button type="button" class="btn" data-dpbrug="${g.id}">Brug</button><button type="button" class="btn sub" data-dpslet="${g.id}">Slet</button></div></div>`; }).join("")}</div>` : `<p class="dp-note">Gem det, du ser nu, og prøv noget andet. Så kan du sammenligne dem her side om side.</p>`}`;
}

/** Ekstra valg under Facade: egne materialer på dele af huset, forbandt og fuge. */
export function facadeHTML(m) {
  const p = P.proOf(m), F = P.flader(m), muret = [F.hoved, F.under?.F, ...Object.values(F.sider)].some(P.erMuret), M = (() => { try { return P.materialer(m); } catch { return []; } })();
  return `<div class="ds-gl">Flere materialer på huset</div><div class="dp-felter">${valg("Nederste del", "under", p.delt?.under, materialer("Som resten"))}${valg("Gavltrekanter", "gavl", p.gavl, materialer("Som facaden"))}${Object.entries(P.SIDER).map(([k, t]) => valg(`Siden mod ${t.toLowerCase()}`, "side-" + k, p.sider[k], materialer("Som facaden"))).join("")}</div>
    ${p.delt ? `<div class="ds-sliders"><label>Skillelinje over gulv <b>${mm(p.delt.h)}</b><input type="range" data-dprange="delt" min="300" max="${Math.max(2400, (m.wallHeight || 2600) - 200)}" step="50" value="${p.delt.h}"></label></div>` : ""}
    ${muret ? `<div class="ds-gl">Murværk</div><div class="ds-grid dp-to">${Object.entries(P.FORBANDT).map(([k, f]) => chip("data-dpforbandt", k, p.forbandt === k, f.navn, f.tekst)).join("")}</div><div class="ds-grid dp-to">${Object.entries(P.FUGER).map(([k, f]) => chip("data-dpfuge", k, p.fuge === k, `${f.navn} fuge`, "", f.color || F.hoved.color)).join("")}</div>` : ""}
    ${M.length ? `<div class="dp-maal">${M.map((x) => `<div><span>${esc(x.navn)}${{ under: ", nederst", gavl: ", gavl" }[x.slags] || ""}</span><b>${x.m2.toLocaleString("da-DK")} m²</b></div>`).join("")}</div>` : ""}`;
}
export function detaljerHTML(m) {
  const p = P.proOf(m), ja = (k, navn, tekst) => `<button type="button" class="ds-opt dp-ja${p[k] ? " on" : ""}" data-dpja="${k}" aria-pressed="${p[k]}"><span class="ds-l">${navn}</span><small>${tekst}</small></button>`;
  return `${visning(m)}
    <div class="ds-gl">Omkring vinduer og døre</div><div class="ds-grid dp-to">${Object.entries(P.INDFATNING).map(([k, x]) => chip("data-dpind", k, p.indfatning === k, k === "ingen" ? "Ingen indfatning" : x.navn, x.b ? `${mm(x.b)} bred` : "", x.b ? P.detaljeFarve(P.medPro(m, { indfatning: k }), "indfatning") : "")).join("")}</div>
    <div class="ds-gl">Over åbninger</div><div class="ds-grid dp-to">${Object.entries(P.STIK).map(([k, x]) => chip("data-dpstik", k, p.stik === k, x.navn)).join("")}</div>
    <div class="ds-gl">Skodder</div><div class="ds-grid dp-to">${Object.entries(P.SKODDER).map(([k, x]) => chip("data-dpsko", k, p.skodder === k, x.navn)).join("")}</div>
    <div class="ds-gl">Sokkel</div><div class="ds-sliders"><label>Højde over gulv <b>${p.sokkel.h ? mm(p.sokkel.h) : "skjult"}</b><input type="range" data-dprange="sokkel" min="0" max="600" step="50" value="${p.sokkel.h}"></label></div>
    <div class="ds-gl">Kanter</div><div class="ds-grid dp-to">${ja("gesims", "Gesims", "bånd langs murkronen")}${ja("hjoerner", "Hjørnebrædder", "14 cm på alle hjørner")}</div>`;
}
export function farverHTML(m) {
  const p = P.proOf(m), D = p.farver, F = (n, k, nu) => farvevalg(n, k, nu, D[k]);
  return `${visning(m)}<p class="dp-note">RAL-farverne er en tilnærmelse på skærmen. Bestil altid efter en rigtig farveprøve.</p>
    ${F("Facade", "facade", facadeOf(m).color)}${F("Tag", "tag", coverOf(m).color)}${F("Vinduesrammer", "ramme", rammeFarve(m))}${F("Hoveddør", "doer", "#4a3a2a")}
    ${p.indfatning !== "ingen" || p.hjoerner || p.gesims ? F("Indfatning og kanter", "indfatning", P.detaljeFarve(m, "indfatning")) : ""}${p.skodder !== "ingen" ? F("Skodder", "skodder", P.detaljeFarve(m, "skodder")) : ""}${F("Tagrender og nedløb", "rende", P.detaljeFarve(m, "rende"))}
    ${farvevalg("Sokkel", "sokkel", p.sokkel.farve, m.design?.pro?.sokkel?.farve)}`;
}
/** Under Vinduer: tegningen med tryk og felterne for den valgte åbning. */
export function aabningHTML(m) {
  let felt = ""; const v = st.valgt, o = v && P.aabning(m, v);
  if (o) { const dor = o.type === "door", kat = dor ? DOORS : WINDOWS, nu = o.style || (dor ? designOf(m).door : designOf(m).window.style), t = (navn, k, val) => `<label class="dp-felt"><span>${navn}</span><input type="number" inputmode="numeric" data-dpmaal="${k}" min="0" step="10" value="${val}"></label>`;
    felt = `<div class="dp-valgt"><div class="dp-fh"><b>${dor ? "Døren" : "Vinduet"}, du har valgt${v[2] ? ` på ${v[2]}. sal` : ""}</b><button type="button" class="dp-lille" data-dpluk>Luk</button></div><div class="dp-felter">${valg("Type", "aabtype", nu, Object.entries(kat).filter(([k]) => k !== "inder").map(([k, x]) => [k, x.navn]))}${t("Bredde (mm)", "width", o.width)}${t("Højde (mm)", "height", o.height)}${dor ? "" : t("Fra gulv til underkant (mm)", "sill", o.sill || 0)}</div><div class="seg" role="group" aria-label="Hvad skal rettes?"><button type="button" data-dphvem="en" aria-pressed="${st.hvem === "en"}">Kun denne</button><button type="button" data-dphvem="ens" aria-pressed="${st.hvem === "ens"}">Alle med samme mål</button></div></div>`; } else st.valgt = null;
  return `${visning(m, { vaelg: true })}${felt}`;
}
/** Markér den valgte åbning på tegningen (efter hver gentegning). */
export function efterTegning(host) { if (!st.valgt) return; const g = host.querySelector(`.dp-prev.vaelg [data-op="${st.valgt.join(":")}"]`), r = g?.querySelector("rect"); if (r) { const c = r.cloneNode(); c.setAttribute("fill", "rgba(255,140,0,.22)"); c.setAttribute("stroke", "#e06c00"); c.setAttribute("stroke-width", "70"); g.appendChild(c); } }

/** Klik i de nye skærme. ctx: { get, brug(m), tegn(), toast }. Returnerer true, når klikket er håndteret. */
export function proKlik(e, ctx) {
  const op = e.target.closest?.(".dp-prev.vaelg [data-op]"); if (op) { st.valgt = op.dataset.op.split(":").map(Number); ctx.tegn(); return true; }
  const t = e.target.closest("button"); if (!t) return false; const d = t.dataset, m = ctx.get(), pro = (p) => { ctx.brug(P.medPro(m, p)); return true; };
  if (mereKlik(t, ctx)) return true; if (d.dpnat != null) { st.nat = !st.nat; ctx.tegn(); return true; }
  if (d.dpside) { st.side = d.dpside; ctx.tegn(); return true; }
  if (d.dpforslag) { const f = liste(m).find((x) => x.id === d.dpforslag); if (f) { st.svar = null; ctx.brug(f.m); ctx.toast(`✓ ${f.navn} er sat på huset. Fortryd med ↶ i Plan.`); } return true; }
  if (d.dpgem != null) { const navn = t.parentElement.querySelector("input")?.value; ctx.brug(P.gemDesign(m, navn)); ctx.toast("✓ Designet er gemt på tegningen"); return true; }
  if (d.dpbrug) { ctx.brug(P.brugGemt(m, d.dpbrug)); return true; } if (d.dpslet) { ctx.brug(P.sletDesign(m, d.dpslet)); return true; }
  if (d.dpfarve) { const [k, c] = d.dpfarve.split("|"); return pro(k === "sokkel" ? { sokkel: { farve: c || null, ...(c && !P.proOf(m).sokkel.h ? { h: 200 } : {}) } } : { farver: { [k]: c || null } }); }
  if (d.dpforbandt) return pro({ forbandt: d.dpforbandt === "loeber" ? null : d.dpforbandt }); if (d.dpfuge) return pro({ fuge: P.proOf(m).fuge === d.dpfuge ? null : d.dpfuge });
  if (d.dpind) return pro({ indfatning: d.dpind }); if (d.dpstik) return pro({ stik: d.dpstik }); if (d.dpsko) return pro({ skodder: d.dpsko }); if (d.dpja) return pro({ [d.dpja]: !P.proOf(m)[d.dpja] });
  if (d.dpluk != null) { st.valgt = null; ctx.tegn(); return true; } if (d.dphvem) { st.hvem = d.dphvem; ctx.tegn(); return true; }
  return false;
}
/** Valglister, tal, skydere og frie farver. */
export function proSkift(e, ctx) {
  const r = e.target, d = r.dataset, m = ctx.get(), pro = (p) => { ctx.brug(P.medPro(m, p), r); return true; };
  if (mereSkift(r, ctx)) return true;
  if (d.dpsel === "under") return pro({ delt: r.value ? { under: r.value, h: P.proOf(m).delt?.h || 1000 } : null }); if (d.dpsel === "gavl") return pro({ gavl: r.value || null }); if (d.dpsel?.startsWith("side-")) return pro({ sider: { [d.dpsel.slice(5)]: r.value || null } });
  if (d.dprange === "delt") return pro({ delt: { ...P.proOf(m).delt, h: +r.value } }); if (d.dprange === "sokkel") return pro({ sokkel: { h: +r.value } });
  if (d.dpfri) return pro(d.dpfri === "sokkel" ? { sokkel: { farve: r.value, ...(P.proOf(m).sokkel.h ? {} : { h: 200 }) } } : { farver: { [d.dpfri]: r.value } });
  if ((d.dpsel === "aabtype" || d.dpmaal) && st.valgt) { const u = P.retAabning(m, st.valgt[0], st.valgt[1], d.dpmaal ? { [d.dpmaal]: +r.value } : { style: r.value }, st.hvem, st.valgt[2] || 0); if (u.fejl) { ctx.toast("⚠️ " + u.fejl); ctx.tegn(); } else { ctx.brug(u.m, r); if (u.antal > 1) ctx.toast(`✓ Rettet på ${u.antal}`); } return true; }
  return false;
}
export function proTekst(r) { if (mereTekst(r)) return true; const d = r.dataset; if (d.dprange) { const b = r.closest("label")?.querySelector("b"); if (b) b.textContent = +r.value ? mm(+r.value) : "skjult"; return true; } return false; }
export function proOrd(form, ctx, buildFn) { const v = form.querySelector("input").value.trim(); if (!v) return; const u = P.designFraTekst(ctx.get(), v, { buildFn }); st.svar = u; if (u.gjort.length) ctx.brug(u.m); else ctx.tegn(); }
export { COVERS };
