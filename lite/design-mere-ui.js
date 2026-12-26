// Flere skærme i Tegning → Design: Nye idéer (motoren med låse og ønsker), Udstyr på facaden, Vurdering (rettelser og 50 års økonomi) og Sammenlign (før/nu og designark).
// Regnearbejdet ligger i design-motor.js, design-udstyr.js og design-ark.js.
import { download, esc, state } from "./core.js";
import { facadeProSVG } from "./cad-plan.js";
import { FACADES } from "./design.js";
import * as P from "./design-pro.js";
import * as M from "./design-motor.js";
import { BALDAKIN, FELTMAT, LAMPER, STEDLIGT } from "./design-udstyr.js";

const kr = (n) => Math.round(n).toLocaleString("da-DK") + " kr";
export const MERE_SEK = { ideer: "Nye idéer", udstyr: "Udstyr på facaden", vurder: "Vurdering", sammen: "Sammenlign" };
const st = { laas: {}, oenske: "alle", runde: 0, liste: null, a: "nu", b: "", del: 50, foerste: null };
const kun = (x) => JSON.parse(JSON.stringify(x.design || {})), paa = (m, design) => ({ ...m, design: JSON.parse(JSON.stringify(design)) });
const tegn = (m, side) => { try { return facadeProSVG(m, side, { ren: true }); } catch { return ""; } };
const knap = (attr, key, on, navn, lille = "", farve = "") => `<button type="button" class="ds-opt${on ? " on" : ""}" ${attr}="${esc(key)}" aria-pressed="${!!on}">${farve ? `<i class="ds-dot" style="background:${farve}"></i>` : ""}<span class="ds-l">${esc(navn)}</span>${lille ? `<small>${esc(lille)}</small>` : ""}</button>`;
const valg = (navn, key, cur, opts) => `<label class="dp-felt"><span>${esc(navn)}</span><select data-dmsel="${key}">${opts.map(([v, t]) => `<option value="${esc(v)}"${v === (cur || "") ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;

// ---------------- Nye idéer ----------------
const lav = (m) => (st.liste = M.ideer(m, { laas: st.laas, oenske: st.oenske, runde: st.runde }).map(({ m: x, ...r }) => ({ ...r, design: kun(x) })));
export function ideerHTML(m, { side, sider }) { if (!st.liste) lav(m); let nu = 0; try { nu = P.prisPro(m).total; } catch {}
  return `<p class="dp-note">Jarvis prøver tusindvis af kombinationer på dit hus og viser de seks, der passer bedst sammen. Husets form og vinduernes mål røres ikke.</p>
    ${valg("Hvad går du efter?", "oenske", st.oenske, Object.entries(M.OENSKER))}
    <div class="ds-gl">Behold som nu</div><div class="ds-grid dp-to">${Object.entries(M.LAASE).map(([k, t]) => knap("data-dmlaas", k, st.laas[k], t, st.laas[k] ? "låst" : "må skifte")).join("")}</div>
    ${sider}
    <div class="dp-kort">${st.liste.map((f, i) => { const x = paa(m, f.design); let t = f.total; try { t = P.prisPro(x).total; } catch {} return `<button type="button" class="dp-k" data-dmide="${i}"><span class="dp-mini">${tegn(x, side)}</span><b>${esc(f.navn)}</b><span>${esc(f.ide)}</span><small>${kr(t)}${nu ? ` · ${t >= nu ? "+" : "−"}${kr(Math.abs(t - nu))} i forhold til nu` : ""}</small></button>`; }).join("") || `<p class="dp-note">Der er ikke flere kombinationer. Lås færre dele op.</p>`}</div>
    <button type="button" class="btn primary dm-ny" data-dmny>Vis seks andre</button>`; }

// ---------------- Udstyr ----------------
export function udstyrHTML(m, { prev }) { const u = P.proOf(m).udstyr, har = P.oppe(m), steder = [["", "Ingen"], ["alle", "Hele huset"], ...Object.entries(P.SIDER).map(([k, t]) => [k, "Mod " + t.toLowerCase()])], ej = (k) => (u[k] && !har.has(k) ? `<em>Ikke plads på huset</em>` : ""), ja = (k, navn, tekst) => `<button type="button" class="ds-opt dp-ja${u[k] ? " on" : ""}" data-dmja="${k}" aria-pressed="${!!u[k]}"><span class="ds-l">${navn}</span><small>${ej(k) || tekst}</small></button>`, pris = P.prisPro(m).rows.filter((r) => /Felter mellem|Altankasser|Markiser|Espalier|Udelamper|Baldakin|Husnummer|Værn på|Bånd mellem/.test(r.post));
  return `${prev}
    <div class="ds-gl">Sæt på facaden</div><div class="dp-felter">${Object.entries(STEDLIGT).map(([k, x]) => `<div>${valg(x.navn, "sted-" + k, u[k], steder)}<small class="dm-t">${ej(k) || esc(x.tekst)}</small></div>`).join("")}</div>
    ${u.felt ? `<div class="ds-gl">Materiale i felterne</div><div class="ds-grid dp-to">${FELTMAT.map((k) => knap("data-dmfelt", k, u.feltmat === k, FACADES[k].navn, "", FACADES[k].color)).join("")}</div>` : ""}
    ${u.markiser ? `<div class="ds-gl">Markisernes stof</div><div class="dp-prv">${["#c9a97a", "#703731", "#114232", "#2b3a44", "#7a7b7a", "#0e0e10", "#ba8f4c", "#637d96"].map((c) => `<button type="button" data-dmstof="${c}" aria-pressed="${(u.stof || "#c9a97a") === c}" title="${esc(P.farveNavn(c))}" aria-label="Stof: ${esc(P.farveNavn(c))}" style="background:${c}"></button>`).join("")}</div>` : ""}
    <div class="ds-gl">Ved hoveddøren</div><div class="dp-felter">${valg("Lamper", "lamper", u.lamper, Object.entries(LAMPER).map(([k, x]) => [k === "ingen" ? "" : k, x.navn]))}${valg("Baldakin", "baldakin", u.baldakin, Object.entries(BALDAKIN).map(([k, x]) => [k === "ingen" ? "" : k, x.navn]))}<label class="dp-felt"><span>Husnummer</span><input type="text" maxlength="6" autocomplete="off" data-dmnr value="${esc(u.nummer || "")}" placeholder="fx 14B"></label></div>
    <div class="ds-gl">Huse i flere etager</div><div class="ds-grid dp-to">${ja("vaern", "Værn på 1. sal", "ved glasdøre og lave vinduer")}${ja("baand", "Bånd mellem etagerne", "deler en høj facade")}</div>
    ${pris.length ? `<div class="dp-maal">${pris.map((r) => `<div><span>${esc(r.post)}, ${String(r.mængde).replace(".", ",")} ${esc(r.enhed)}</span><b>${kr(r.beløb)}</b></div>`).join("")}</div>` : ""}<p class="dp-note">Delene er sat, hvor der er plads. De ses på facaderne, i 3D og på fotobillederne.</p>`; }

// ---------------- Vurdering ----------------
export function vurderHTML(m, { prev }) { const v = M.vurder(m), L = M.levetid(m), godt = v.score >= 85 ? "Et roligt hus" : v.score >= 65 ? "Godt, med lidt at hente" : "Der er noget at rette";
  return `${prev}<div class="dm-score"><b>${v.score}</b><div><strong>${godt}</strong><span>Ro og balance ud fra tommelfingerregler, højst 100. Brug det som hjælp, ikke som facit.</span></div></div>
    <ul class="dm-punkter">${v.punkter.map((x, i) => `<li class="${x.p >= 0.85 ? "ok" : x.p >= 0.6 ? "mid" : "lav"}"><b>${esc(x.navn)}</b><span>${esc(x.tekst)}</span>${x.ret ? `<button type="button" class="btn" data-dmret="${i}">${esc(x.ret.navn)}</button>` : ""}</li>`).join("")}</ul>
    <div class="ds-gl">Hvad koster det over 50 år?</div>
    <div class="dp-maal"><div><span>Lavet nyt</span><b>${kr(L.nyt)}</b></div>${L.rows.map((r) => `<div><span>${esc(r.navn)}<small>${esc(r.tekst)}${r.skoen ? " (skøn)" : ""}</small></span><b>${r.kr ? kr(r.kr) : "0 kr"}</b></div>`).join("")}<div class="sum"><span>I alt over 50 år</span><b>${kr(L.ialt)}</b></div></div>
    <p class="dp-note">Dagens priser ekskl. moms, uden renter og prisstigninger. Levetider for de fleste tage og pleje af træ og tegl er fra ${M.KILDER.map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(t)}</a>`).join(" og ")}. Priser på maling og de linjer, der er mærket skøn, er Jarvis' egne skøn.</p>`; }

// ---------------- Sammenlign ----------------
function muligheder(m) { const l = [["nu", "Det, du har nu", null], ...(st.foerste ? [["foer", "Da du åbnede Design", st.foerste]] : []), ...P.gemte(m).map((g) => ["g:" + g.id, "Gemt: " + g.navn, g.design]), ...(st.liste || []).map((x, i) => ["i:" + i, "Idé: " + x.navn, x.design])]; for (const f of P.FORSLAG_NAVNE) l.push(["f:" + f.id, "Forslag: " + f.navn, null]); return l; }
function hent(m, key) { if (key.startsWith("f:")) return P.forslagEt(m, key.slice(2)); const x = muligheder(m).find(([k]) => k === key); return x?.[2] ? paa(m, x[2]) : m; }
export function sammenHTML(m, { side, sider }) { const O = muligheder(m), har = (k) => O.some(([q]) => q === k); if (!har(st.a)) st.a = "nu"; if (!har(st.b) || !st.b) st.b = har("foer") && JSON.stringify(st.foerste) !== JSON.stringify(kun(m)) ? "foer" : O.find(([k]) => k.startsWith("g:"))?.[0] || O.find(([k]) => k !== "nu" && k !== "foer")?.[0] || "nu";
  const a = hent(m, st.a), b = hent(m, st.b), R = M.sammenlign(a, b), opt = O.map(([k, t]) => [k, t]);
  return `<div class="dp-felter">${valg("Til venstre", "a", st.a, opt)}${valg("Til højre", "b", st.b, opt)}</div>${sider}
    <div class="dm-del" style="--x:${st.del}%"><div class="dm-under">${tegn(b, side)}</div><div class="dm-over">${tegn(a, side)}</div><i></i></div>
    <label class="dm-range"><input type="range" data-dmdel min="0" max="100" value="${st.del}" aria-label="Flyt skillelinjen mellem de to designs"></label>
    <table class="dm-tab"><thead><tr><th></th><th>Venstre</th><th>Højre</th></tr></thead><tbody>${R.map((r) => `<tr><th>${esc(r.navn)}</th><td class="${r.bedst === "a" ? "god" : ""}">${esc(r.a)}</td><td class="${r.bedst === "b" ? "god" : ""}">${esc(r.b)}</td></tr>`).join("")}</tbody></table>
    <div class="row dm-knapper">${st.a !== "nu" ? `<button type="button" class="btn" data-dmbrug="a">Brug det til venstre</button>` : ""}${st.b !== "nu" ? `<button type="button" class="btn" data-dmbrug="b">Brug det til højre</button>` : ""}</div>
    <div class="ds-gl">Tag designet med</div><p class="dp-note">Ét A3-ark med alle fire facader, materialeprøver, m², farvekoder og pris for det design, du har nu.</p><button type="button" class="btn primary dm-ny" data-dmark>Hent designark (PDF)</button>`; }
/** Husk designet, som det var, da man åbnede fanen. */
export const huskFoerste = (m) => { const id = state.settings.cadProjectId || ""; if (st.hus !== id) Object.assign(st, { hus: id, liste: null, runde: 0, foerste: null, a: "nu", b: "" }); if (!st.foerste) st.foerste = kun(m); };   // et andet hus: glem idéer og udgangspunkt

export function mereKlik(t, ctx) { const d = t.dataset, m = ctx.get(), uds = (u) => { ctx.brug(P.medPro(m, { udstyr: u })); return true; };
  if (d.dmlaas) { st.laas = { ...st.laas, [d.dmlaas]: !st.laas[d.dmlaas] }; st.runde = 0; lav(m); ctx.tegn(); return true; }
  if (d.dmny != null) { st.runde++; if (!lav(m).length) { st.runde = 0; lav(m); } ctx.tegn(); return true; }
  if (d.dmide) { const f = st.liste?.[+d.dmide]; if (f) { ctx.brug(paa(m, f.design)); ctx.toast(`✓ ${f.navn} er sat på huset. Fortryd med ↶ i Plan.`); } return true; }
  if (d.dmja) return uds({ [d.dmja]: P.proOf(m).udstyr[d.dmja] ? null : true }); if (d.dmfelt) return uds({ feltmat: d.dmfelt }); if (d.dmstof) return uds({ stof: d.dmstof });
  if (d.dmret) { const x = M.vurder(m).punkter[+d.dmret]?.ret; if (x) { ctx.brug(x.m); ctx.toast(`✓ Gjort: ${x.navn.toLowerCase()}`); } return true; }
  if (d.dmbrug) { ctx.brug(paa(m, kun(hent(m, st[d.dmbrug])))); st[d.dmbrug] = "nu"; ctx.tegn(); ctx.toast("✓ Designet er sat på huset. Fortryd med ↶ i Plan."); return true; }
  if (d.dmark != null) { t.disabled = true; import("./design-ark.js").then((A) => A.designPdf(m, {})).then((pdf) => { download("designark.pdf", pdf, "application/pdf"); ctx.toast("✓ Designarket er hentet"); }).catch((e) => ctx.toast("⚠️ Arket kunne ikke laves: " + e.message)).finally(() => { t.disabled = false; }); return true; }
  return false; }
export function mereSkift(r, ctx) { const d = r.dataset, m = ctx.get(), uds = (u) => { ctx.brug(P.medPro(m, { udstyr: u }), r); return true; }, k = d.dmsel;
  if (k === "oenske") { st.oenske = r.value; st.runde = 0; lav(m); ctx.tegn(); return true; }
  if (k === "a" || k === "b") { st[k] = r.value; ctx.tegn(); return true; } if (k?.startsWith("sted-")) return uds({ [k.slice(5)]: r.value || null }); if (k) return uds({ [k]: r.value || null });
  if (d.dmnr != null) { const v = r.value.trim(), u = P.medPro(m, { udstyr: { nummer: v || null } }); if (v && !P.proOf(u).udstyr.nummer) { ctx.toast("⚠️ Skriv et husnummer som 14 eller 14B"); return true; } ctx.brug(u, r); return true; }
  return d.dmdel != null; }
export function mereTekst(r) { if (r.dataset.dmdel == null) return false; st.del = +r.value; r.closest(".ds-body")?.querySelector(".dm-del")?.style.setProperty("--x", st.del + "%"); return true; }
