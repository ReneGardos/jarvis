// Mappen til banken: casen eller byggesagen som et dokument med tal, plan, risiko og tidsplan. Ren funktion; dokumentet kan rettes og printes.
import { num } from "./estates.js";
import { ARBEJDER, budgetStatus, normSag, sagStatus, tidsplan } from "./byggesag.js";
import { laaneluft, m2prisFor, regnCase } from "./ejd.js";
import { greb, risiko } from "./ejd-plan.js";

const kr = (n) => `${Math.round(n).toLocaleString("da-DK")} kr.`, pct = (n) => `${String(n).replace(".", ",")} %`, dk = (d) => String(d || "").split("-").reverse().join(".");
const kildeTxt = (k) => (!k ? "Antaget" : k === "dig" ? "Oplyst af ansøger" : k[0].toUpperCase() + k.slice(1));
export function bankmappe(p, { estates = [], ctx = {}, navn = "", dato = new Date().toISOString().slice(0, 10) } = {}) {
  const S = [], c = p.bolig?.case, k = p.bolig?.kilder || {}, d = c && regnCase(c).deal, sag0 = p.sager.find((x) => !x.afsluttet), F = (title, items, md) => S.push({ kind: "facts", title, items: items.filter((x) => x && x[1] != null && x[1] !== ""), ...(md ? { md } : {}) }), T = (title, head, rows, md) => S.push({ kind: "table", title, head, rows, ...(md ? { md } : {}) });
  const areal = num(p.ejendom?.boligareal) || num(c?.boligareal), grund = num(p.ejendom?.grund) || num(c?.grund);
  F("Ejendommen", [["Adresse", p.adresse], areal && ["Boligareal", `${areal} m²`], grund && ["Grund", `${Math.round(grund)} m²`], c?.opfoert && ["Opført", String(c.opfoert)], c?.energimaerke && ["Energimærke", String(c.energimaerke)], c?.byggeret_rest_m2 != null && ["Kan bygges til", `ca. ${Math.round(c.byggeret_rest_m2)} m²`]]);
  if (d && !p.ejendom) {
    const i = d.input, r = risiko(c), g = greb(c).slice(0, 4);
    F("Kort fortalt", [["Købspris", kr(i.koebspris)], ["Forventet salgspris", kr(d.salgspris)], ["Samlede udgifter", kr(d.total)], ["Forventet gevinst før skat", `${kr(d.fortjeneste)} (${pct(d.margin)})`], ["Lån", kr(d.laan)], ["Egne penge", kr(d.egenkapital)], ["Går op ved en salgspris på", `${kr(d.breakEvenM2)} pr. m²`]]);
    T("Budget", ["Post", "Beløb"], [["Købspris", kr(i.koebspris)], ["Tinglysning og rådgivning", kr(d.koebOmk)], i.renovering && ["Renovering", kr(i.renovering)], i.tilbyg_m2 && [`Tilbygning, ${i.tilbyg_m2} m²`, kr(i.tilbyg_m2 * i.tilbyg_pris_m2)], [`Renter og drift i ${i.maaneder} måneder`, kr(d.kapital + d.drift)], ["Salg", kr(d.salgOmk)], ["I alt", kr(d.total)]].filter(Boolean));
    T("Forudsætninger", ["Tal", "Værdi", "Kilde"], [["Salgspris pr. m²", kr(i.m2pris), kildeTxt(k.m2pris)], ["Prisløft efter istandsættelse", pct(Math.round((i.standard - 1) * 1000) / 10), kildeTxt(k.standard)], ["Renovering", kr(i.renovering), kildeTxt(k.renovering)], ["Rente", pct(i.rente_pct), kildeTxt(k.rente_pct)], ["Udbetaling", pct(i.udbetaling_pct), kildeTxt(k.udbetaling_pct)], ["Tid til salg", `${i.maaneder} måneder`, kildeTxt(k.maaneder)]]);
    T("Hvis tallene skrider", ["Byggepris", "Salg −10 %", "Som ventet", "Salg +10 %"], [15, 0, -15].map((b) => [`${b > 0 ? "+" : ""}${b} %`, ...[-10, 0, 10].map((m) => kr(d.scenarier.find((x) => x.m2 === m && x.bygge === b).fortjeneste))]), `I 2.000 regnede forløb med udsving i salgspris, byggepris og tid ender ${r.tab_pct} % med tab. Det mest typiske er ${kr(r.midt)}, og 8 af 10 ligger mellem ${kr(r.daarlig)} og ${kr(r.god)}. Udsvingene er skøn.`);
    if (g.length) S.push({ kind: "list", title: "Det kan forbedre projektet", items: g.map((x) => `${x.tekst}: ca. ${kr(x.kr)} bedre. ${x.detalje}.`) });
  }
  if (sag0) {
    const s = normSag(sag0), st = sagStatus(s, ctx), b = budgetStatus(s), t = tidsplan(s, ctx, dato), m = m2prisFor(p);
    F("Byggeriet", [["Arbejde", `${ARBEJDER[s.arbejde]}${s.m2 ? `, ${s.m2} m²` : ""}`], ["Status", `${st.faseNavn}, ${st.pct} % klaret`], ["Byggetilladelse", s.datoer.tilladelse ? `Givet ${dk(s.datoer.tilladelse)}` : { ja: "Kræves, ikke givet endnu", nej: "Kræves normalt ikke", tjek: "Skal afklares" }[st.tilladelse.svar]], b.budget && ["Budget", kr(b.budget)], b.brugt && ["Brugt", kr(b.brugt)], b.ventet && ["Ventes at ende på", kr(b.ventet)], s.arbejde === "tilbyg" && s.m2 && m && ["Skønnet værdi af de nye m²", kr(s.m2 * m.m2pris)], ["Ventes færdigt", dk(t.slut)]]);
    if (b.linjer.length) T("Byggebudget", ["Post", "Budget", "Brugt"], [...b.linjer.map((x) => [x.tekst, x.budget ? kr(x.budget) : "Mangler pris", x.brugt ? kr(x.brugt) : ""]), ["I alt", kr(b.budget), kr(b.brugt)]]);
    T("Tidsplan", ["Fase", "Fra", "Til", ""], t.trin.map((x) => [x.navn, dk(x.fra), dk(x.til), x.faktisk ? "Sket" : "Skøn"]));
  }
  const L = laaneluft(estates); if (L.rows.length) T("Sikkerhed i andre ejendomme", ["Ejendom", "Plads under realkreditloftet"], [...L.rows.filter((x) => x.id !== p.ejendom?.id || sag0).map((x) => [x.navn, kr(x.luft)]), ["I alt", kr(L.ialt)]], "Ejendomsværdierne er ejerens egne tal. Banken fastsætter belåningsværdien.");
  S.push({ kind: "list", title: "Det skal banken normalt også bruge", items: ["De seneste tre lønsedler og seneste årsopgørelse", "Budget og oversigt over gæld", p.ejendom ? "Tegninger og byggetilladelse" : "Salgsopstilling, tilstandsrapport, elrapport og energimærke", "Tilbud fra håndværkere"] });
  return { type: "rapport", title: `${p.ejendom ? "Byggeprojekt" : "Købsprojekt"}: ${p.navn}`, subtitle: p.adresse, folder: "Ejendomme", meta: { ...(navn ? { Ansøger: navn } : {}), Dato: dk(dato) }, sections: S, design: { tema: "minimal" } };
}
