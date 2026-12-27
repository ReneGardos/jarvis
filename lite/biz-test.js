// Forretningsmotoren: prøv en idé i tre trin, hvert stærkere end det før: tal med kunder → en side → nogen betaler. Rene funktioner uden AI og net.
// Pæne ord tæller mindst, og penge tæller mest. Grænserne er tommelfingerregler, ikke målte tal, og det står på kortet.
import { forsoegResultat, laesTal } from "./biz-regn.js";
const tx = (v, n = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n), lille = (t) => (t ? t.charAt(0).toLowerCase() + t.slice(1) : t);
export const TRIN = [
  { id: "samtaler", navn: "Tal med kunder", styrke: "Svagt bevis", viser: "Findes problemet?", af: "talte du med", ja: "havde selv prøvet at løse det", min: 8 },
  { id: "side", navn: "Vis en side", styrke: "Middel bevis", viser: "Vil nogen have det?", af: "besøgte siden", ja: "skrev sig op", min: 100, maal_pct: 5 },
  { id: "forsalg", navn: "Få nogen til at betale", styrke: "Stærkt bevis", viser: "Vil de betale?", af: "fik tilbuddet", ja: "betalte eller skrev under", min: 3 },
];
/** Dommen over ét trin. "bestået" | "dumpet" | "for tidligt" */
export function dom(id, r) {
  const n = laesTal(r?.n) || 0, ja = laesTal(r?.ja) || 0; if (!(n > 0) || ja < 0 || ja > n) return null;
  if (id === "samtaler") return ja >= 5 && ja / n >= 0.5 ? { d: "bestået", t: "Mindst fem har selv brugt tid eller penge på problemet." } : n >= 8 ? { d: "dumpet", t: "For få har gjort noget ved problemet. Så gør det nok ikke ondt nok." } : { d: "for tidligt", t: `Tal med ${8 - n} mere, før du beslutter noget.` };
  if (id === "forsalg") return ja >= 3 ? { d: "bestået", t: `${ja} har betalt eller skrevet under. Det er det stærkeste bevis.` } : n >= 20 && !ja ? { d: "dumpet", t: "Ingen ville betale. Ret prisen, tilbuddet eller kunden." } : { d: "for tidligt", t: `Der mangler ${3 - ja}, før det tæller.` };
  const f = forsoegResultat({ besoeg: n, ja, maal_pct: 5 }); if (n < 100) return { d: "for tidligt", t: `Få ${100 - n} besøgende mere først.`, f };
  return f.dom === "bestået" ? { d: "bestået", t: `${String(f.pct).replace(".", ",")} % skrev sig op. Målet er 5 %.`, f } : f.dom === "dumpet" ? { d: "dumpet", t: `Kun ${String(f.pct).replace(".", ",")} % skrev sig op. Målet er 5 %.`, f } : { d: "for tidligt", t: `${String(f.pct).replace(".", ",")} % er for tæt på 5 %. Få flere besøgende.`, f };
}
/** Den samlede dom: det stærkeste bevis vejer tungest. */
export function samlet(test = {}) {
  const D = Object.fromEntries(TRIN.map((t) => [t.id, dom(t.id, test[t.id])?.d]));
  if (D.forsalg === "bestået") return { d: "ok", t: "Byg den", h: "Folk betaler. Lav den mindste udgave, og lever til de første." };
  if (D.forsalg === "dumpet") return { d: "bad", t: "Byg den ikke endnu", h: "Ingen ville betale. Ret tilbuddet, og prøv forsalget igen." };
  if (D.samtaler === "dumpet") return { d: "bad", t: "Vælg et andet problem", h: "Kunderne gør ikke noget ved det i dag. Spørg, hvad de så bruger tid og penge på." };
  if (D.side === "dumpet") return { d: "tjek", t: "Ret tilbuddet", h: D.samtaler === "bestået" ? "Problemet findes, men siden overbeviser ikke. Prøv en ny overskrift eller en anden kunde." : "Siden virker ikke. Tal med kunderne, før du retter den." };
  const n = TRIN.find((t) => D[t.id] !== "bestået"); return { d: "tjek", t: `Næste: ${lille(n.navn)}`, h: n.viser, naeste: n.id };
}
/** Spørgsmålene handler om det, kunden HAR gjort – ikke om, hvad de synes om idéen. */
export const spoergsmaal = (p) => [`Hvornår oplevede du sidst ${p.problem ? `det her: ${lille(tx(p.problem, 140)).replace(/[.!?]+$/, "")}` : "det problem"}?`, "Hvad gjorde du ved det?", "Hvad kostede det dig i tid eller penge?", "Hvad er det mest irriterende ved den måde, du gør det på nu?", "Har du ledt efter noget bedre? Hvad fandt du?", "Hvem andre burde jeg tale med?"];
export const sideOpgave = (p) => `Lav en landingsside for ${p.navn}. ${tx(p.ide, 300)} ${p.kunde ? `Kunden er ${lille(tx(p.kunde, 120))}.` : ""} Én overskrift, tre fordele, prisen og en formular til at skrive sig op. Skriv tydeligt, at det ikke er klar endnu, og at man får besked, når det er. Opfind ikke kunder, tal eller anmeldelser.`;
export const forsalgTekst = (p) => `Hej [navn]\n\nTak for snakken om ${p.problem ? lille(tx(p.problem, 120)).replace(/[.!?]+$/, "") : "det, du fortalte"}. Jeg er ved at starte ${p.navn}${p.ide ? `: ${lille(tx(p.ide, 160)).replace(/[.!?]+$/, "")}` : ""}.\n\nJeg søger de første tre kunder${p.pris ? `. Prisen er ${Math.round(p.pris).toLocaleString("da-DK")} kr` : ""}. Du kan sige ja nu, og jeg leverer [dato]. Bliver det ikke til noget, får du alle pengene tilbage.\n\nSkal jeg skrive dig op?`;
/** "Jeg har talt med 8, og 5 havde problemet" · "3 af 12 betalte" → { id, n, ja } eller null */
export function resultat(t) {
  const s = String(t), id = /forsalg|forudbestil|betal|købte|skrev under|underskrev|pre-?order/i.test(s) ? "forsalg" : /besøg|landingsside|siden|skrev sig op|tilmeld|visit|sign.?up/i.test(s) ? "side" : /talt? med|talte med|samtale|interview|spurgt|ringet til/i.test(s) ? "samtaler" : ""; if (!id) return null;
  let m = s.match(/(\d[\d.]*)\s*(?:\p{L}+\s*){0,3}(?:af|ud af|of|out of)\s*(?:de\s*)?(\d[\d.]*)/iu), n, ja; if (m) [ja, n] = [laesTal(m[1]), laesTal(m[2])];
  else { const l = (s.match(/\d[\d.]*/g) || []).map((x) => laesTal(x.replace(/\.$/, ""))); if (l.length !== 2) return null; [n, ja] = [Math.max(...l), Math.min(...l)]; }
  return n > 0 && ja <= n ? { id, n, ja } : null;
}
