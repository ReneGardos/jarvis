// Jarvis' plan på skærmen: veje, greb, risiko og udlejning for en købscase, og tre veje for en ejendom, du ejer.
import { esc } from "./core.js";
import { ic } from "./icons.js";
import { bedstePlan, ejerplan, greb, lejUd, renoTjek, risiko, strategier } from "./ejd-plan.js";
import { ca, kk, kr, pct } from "./ejd-ui.js";

const fort = (v) => `${v < 0 ? "−" : "+"}${ca(Math.abs(v))}`, tone = (m) => (m >= 15 ? "ok" : m >= 5 ? "varsel" : "fare");
/** Den bedste plan og vejene side om side. Søjlerne har samme nulpunkt. */
export function planHTML(c) {
  const P = bedstePlan(c); if (!P) return ""; const V = strategier(c), max = Math.max(1, ...V.map((x) => Math.abs(x.deal.fortjeneste))), minus = V.some((x) => x.deal.fortjeneste < 0), nul = minus ? 34 : 0, w = (v) => (Math.abs(v) / max) * (v < 0 ? nul : 100 - nul);
  const skift = P.vej.id !== "nu" || P.afslag > 0;
  return `<div class="card ejp"><div class="pl-top"><span class="pl-ic">${ic("bulb", 20)}</span><div><small>Jarvis' plan</small><p>${esc(P.tekst)}</p></div></div>
    ${V.length > 1 ? `<div class="pl-veje">${V.map((x) => { const f = x.deal.fortjeneste; return `<div class="pl-vej${x === P.vej ? " top" : ""}"><span><b>${esc(x.navn)}</b><small>${esc(x.hvad)}</small></span><span class="pl-tal t-${tone(x.deal.margin)}"><b>${fort(f)}</b><small>${pct(x.deal.margin)}</small></span>${x.id === "nu" ? `<em>Nu</em>` : `<button type="button" class="linkbtn" data-pl-brug='${esc(JSON.stringify(x.aendring))}'>Brug</button>`}<i class="pl-bane"><i class="t-${tone(x.deal.margin)}" style="left:${(f < 0 ? nul - w(f) : nul).toFixed(1)}%;width:${Math.max(0.8, w(f)).toFixed(1)}%"></i>${minus ? `<u style="left:${nul}%"></u>` : ""}</i></div>`; }).join("")}</div>` : ""}
    ${skift ? `<button type="button" class="btn" data-pl-brug='${esc(JSON.stringify({ ...P.vej.aendring, ...(P.afslag ? { koebspris: P.bud } : {}) }))}'>Læg planen ind${P.afslag ? ` med bud på ${kr(P.bud)}` : ""}</button>` : ""}</div>`;
}
export function grebHTML(c) {
  const G = greb(c); if (!G.length) return ""; const max = G[0].kr, r = renoTjek(c);
  return `<div class="card pl-greb"><h3>Det flytter mest</h3><ul>${G.map((g) => `<li><button type="button" data-pl-brug='${esc(JSON.stringify(g.aendring))}' aria-label="Prøv: ${esc(g.tekst)}, ${fort(g.kr)}"><span><b>${esc(g.tekst)}</b><small>${esc(g.detalje)}</small></span><strong>${fort(g.kr)}</strong><i style="width:${Math.max(3, (g.kr / max) * 100).toFixed(1)}%"></i></button></li>`).join("")}</ul><p class="muted es-small">Tryk for at prøve. Hvert greb er regnet for sig.</p>
    ${r && !r.daekket ? `<p class="bc-note">Renoveringen skal løfte salgsprisen mindst <b>${pct(r.noedvendig)}</b> for at tjene sig hjem. Regnestykket regner med ${r.regnet > 0 ? pct(r.regnet) : "intet løft"}.</p>` : ""}</div>`;
}
/** 2.000 forløb som søjler: rød er tab, grå er lille gevinst, grøn er målet. */
export function risikoHTML(c) {
  const r = risiko(c); if (!r) return ""; const max = Math.max(...r.soejler.map((s) => s.n)), N = r.soejler.length, ord = r.tab_pct >= 50 ? "Mere end hvert andet forløb giver tab" : r.tab_pct >= 25 ? "Der er mærkbar risiko for tab" : r.tab_pct >= 8 ? "De fleste forløb giver gevinst" : "Casen kan tåle, at meget går galt";
  return `<div class="card pl-ris"><h3>Hvor sikker er casen?</h3><p>${ord}. <b>${r.tab_pct} %</b> ender med tab, og <b>${r.maal_pct} %</b> når 15 % margin.</p>
    <svg viewBox="0 0 ${N * 10} 60" preserveAspectRatio="none" role="img" aria-label="Fordeling af udfald. Tab i ${r.tab_pct} procent">${r.soejler.map((s, i) => { const h = Math.max(0.6, (s.n / max) * 58); return `<rect class="${s.til <= 0 ? "fare" : s.fra < 0 ? "midt" : "ok"}" x="${i * 10 + 1}" y="${(60 - h).toFixed(1)}" width="8" height="${h.toFixed(1)}" rx="1.5"/>`; }).join("")}</svg>
    <dl><div><dt>Går det skidt</dt><dd class="${r.daarlig < 0 ? "neg" : ""}">${fort(r.daarlig)}</dd></div><div><dt>Mest typisk</dt><dd class="${r.midt < 0 ? "neg" : ""}">${fort(r.midt)}</dd></div><div><dt>Går det godt</dt><dd class="${r.god < 0 ? "neg" : ""}">${fort(r.god)}</dd></div></dl>
    <details><summary>Sådan er det regnet</summary><p class="muted es-small">2.000 forløb, hvor salgsprisen svinger fra −12 til +10 %, byggeriet fra −10 til +35 %, og salget kan trække op til 8 måneder ud. Udsvingene er Jarvis' skøn, ikke en statistik for området. Skidt og godt er de yderste 10 % i hver ende.</p></details></div>`;
}
export function lejUdSvar(c) {
  const x = lejUd(c, c.leje_md); if (!x) return ""; if (!x.leje) return `<p>Udlejning går lige op ved ca. <b>${kr(x.nul)}</b> om måneden. Skriv den leje, du regner med.</p>`;
  return `<div class="bs-pen"><span><small>Tilbage pr. md</small><b class="${x.netto_md < 0 ? "neg" : "pos"}">${x.netto_md < 0 ? "−" : "+"}${kr(Math.abs(x.netto_md))}</b></span><span><small>Af egne penge</small><b>${x.afkast_pct == null ? "–" : pct(x.afkast_pct)}</b></span><span><small>Går op ved</small><b>${kr(x.nul)}</b></span></div>`;
}
export const lejUdHTML = (c) => (lejUd(c) ? `<div class="card pl-lej"><h3>Eller lej den ud</h3><label>Forventet leje pr. måned<input data-pl-leje inputmode="numeric" placeholder="fx 9.500" value="${c.leje_md ? Number(c.leje_md).toLocaleString("da-DK") : ""}"/></label><div data-pl-lejsvar>${lejUdSvar(c)}</div><p class="muted es-small">Før afdrag, skat, tomgang og vedligehold. Mange boliger har regler for, hvor høj lejen må være. Tjek dem, før du regner med tallet.</p></div>` : "");

/** Mine ejendomme: behold, byg til eller sælg. Tallene side om side, uden at vælge for dig. */
export function ejerplanHTML(p) {
  const x = ejerplan(p); if (!x || (!x.saelg && !x.byg)) return ""; const b = x.behold, B = x.byg;
  return `<div class="card pl-ejer"><h3>Hvad kan du gøre med den?</h3><div class="pl-tre">
    <div><span>${ic("home", 18)} Behold</span><b class="${b.md < 0 && !x.egen ? "neg" : ""}">${b.md < 0 ? "−" : "+"}${kr(Math.abs(b.md))}<small> pr. md</small></b><p>${b.opsparing_md ? `Heraf er ${kr(b.opsparing_md)} afdrag, altså opsparing. ` : ""}${b.afkast_pct != null ? `Friværdien giver ${pct(b.afkast_pct)} om året.` : x.egen ? "Du bor i den, så det er din boligudgift." : ""}</p></div>
    ${B ? `<div><span>${ic("bricks", 18)} Byg til</span><b class="${B.pr_m2 < 0 ? "neg" : "pos"}">${B.pr_m2 < 0 ? "−" : "+"}${kr(Math.abs(B.pr_m2))}<small> pr. m²</small></b><p>En ny m² koster ca. ${kr(B.koster)} og er her værd ca. ${kr(B.m2pris)}.${B.rest_m2 != null ? ` Der kan bygges ca. ${Math.round(B.rest_m2)} m² til.` : ""}</p>${p.sager.some((s) => !s.afsluttet) ? "" : `<button type="button" class="linkbtn" data-es-nysag>Start byggesag</button>`}</div>` : ""}
    ${x.saelg ? `<div><span>${ic("tag", 18)} Sælg</span><b class="${x.saelg.provenu < 0 ? "neg" : ""}">${kk(x.saelg.provenu)}<small> til dig</small></b><p>Efter lån, mægler og omkostninger. ${esc(x.saelg.skat.split(" – ")[0])}.</p></div>` : ""}</div><p class="muted es-small">Regnestykker på dine egne tal, ikke rådgivning. Bank og revisor kender detaljerne.</p></div>`;
}
