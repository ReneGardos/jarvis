// Forslagene under et svar: altid noget, brugeren kan sige – aldrig spørgsmål til brugeren (test: tests/tanke.test.js).
export const SUGGEST = `Slut med én linje: Forslag: <…> | <…> | <…>. Det er knapper, brugeren trykker på, så skriv dem som noget, brugeren siger til dig: "Regn det ud for 40 m²", "Hvad koster det?". Skriv aldrig spørgsmål til brugeren ("Skal jeg …", "Vil du …"). Har du lige spurgt om noget, du mangler, så skriv mulige svar på det, eller udelad linjen.`;
const IRR = { bede: "bed", være: "vær", tjekke: "tjek", se: "se", gå: "gå", slå: "slå", få: "få", gøre: "gør", spørge: "spørg" };
const imperative = (v) => IRR[v] || (v.length > 3 && v.endsWith("e") ? v.slice(0, -1).replace(/([bdfgklmnprst])\1$/, "$1") : v);
const mine = (s) => s.replace(/(?<!\p{L})(dig|din|dit|dine|du)(?!\p{L})/giu, (w) => ({ dig: "mig", din: "min", dit: "mit", dine: "mine", du: "jeg" })[w.toLowerCase()]);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** Ét forslag set fra brugerens side: "Skal jeg undersøge loven for dig?" → "Undersøg loven for mig". */
export function asUser(s) {
  const t = String(s || "").trim(); let m;
  if ((m = t.match(/^(?:skal|må|kan) jeg (også |evt\. |eventuelt )?(\p{L}+) (.+?)[?.]*$/iu)) && /[eåø]$/i.test(m[2]) && !/^(?:have|bruge|betale|ansøge|vente|være|gøre|sælge|købe|vælge)$/i.test(m[2]) && !/^kan/i.test(t)) return cap(`${imperative(m[2].toLowerCase())} ${m[1] || ""}${mine(m[3])}`);
  if ((m = t.match(/^(?:vil|ønsker) du (?:have|at) (?:mig til at|at jeg|jeg) (?:skal )?(\p{L}+) (.+?)[?.]*$/iu))) return cap(`${imperative(m[1].toLowerCase())} ${mine(m[2])}`);
  if ((m = t.match(/^(?:vil du (?:gerne )?have|ønsker du) (.+?)[?.]*$/iu))) return `Giv mig ${mine(m[1])}`;
  if ((m = t.match(/^har du brug for (.+?)[?.]*$/iu))) return `Jeg har brug for ${mine(m[1])}`;
  return t;
}
/** Mangler Jarvis en oplysning (kort svar, der ender med et spørgsmål)? */
export const asksForInfo = (text) => { const t = String(text || "").replace(/```[\s\S]*?```/g, "").trim(); return t.length < 260 && /\?\s*[*_)"”]*$/.test(t); };
export function fixSuggestions(list, text = "") {
  const need = asksForInfo(text), out = [];
  for (const raw of list || []) {
    const s = asUser(raw);
    if (/^(?:har|er|vil|ønsker|bor|ved|kender) du (?!nok|sikker|klar)/i.test(s) && /(?<!\p{L})(din|dit|dine|dig)(?!\p{L})/iu.test(s)) continue;      // stadig et spørgsmål til brugeren
    if (need && /^(?:hv\p{L}+|kan du (?:give|sende|oplyse|fortælle|uddybe|uploade|beskrive))(?!\p{L})/iu.test(s)) continue;                        // et spørgsmål er ikke et svar på det, Jarvis mangler
    if (s.length > 2 && s.length < 120 && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  return out.slice(0, 3);
}

