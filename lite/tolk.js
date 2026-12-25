// Tolken: når talegenkendelsen har skrevet noget, Jarvis ikke genkender som en ordre, gætter en hurtig AI på, hvad René sagde.
// Den må kun føre til at noget vises, tegnes eller åbnes – aldrig til at sende, slette eller betale (det tjekkes i voice.js).
/** Skal tolken spørges? Korte sætninger, der ikke er spørgsmål. Ren funktion. */
export function unclear(text) {
  const t = String(text || "").trim().toLowerCase(), n = t.split(/\s+/).length;
  return n >= 1 && n <= 16 && !/\?$/.test(t) && !/^(?:(?:og|men|så|jamen|nå|jo) )*(?:hvad|hvem|hvor|hvorfor|hvordan|hvornår|hvilke|er |har |kan man|ja|nej|tak|hej|godmorgen|godnat|okay|ok|fint|super)(?![a-zæøå])/.test(t);
}
export function tolkPrompt(text, before = [], alt = "") {
  return [{ role: "system", content: `Du retter dansk tale, der er skrevet forkert ned. René taler til sin assistent Jarvis på telefonen, og talegenkendelsen staver efter lyden.
Jarvis kan: tegne ting ("tegn en raket"), lave graf, PDF/dokument, flyer/plakat, 3D-tegning, hus eller møbel med mål ("tegn et hus på 120 m2 med 3 værelser", "tegn en reol på 80 gange 30 gange 200"), skrive brev/tekst, vise opgaver/regninger/kunder/fakturaer, åbne sider (Lærredet, Bordet, Design-studiet, Skriv, Opgaver, Mail, Firma).
Eksempler på fejl: "Læv et billede, Henrik Hedt" = "tegn en raket" · "Tejn Reket" = "tegn en raket" · "Læv en PDF-fil" = "lav en pdf" · "Åben lader" = "åbn lærredet".
Læs sætningen HØJT for dig selv: hvilken ordre lyder sådan? Brug det, der blev sagt før – er sætningen kun et svar ("En raket."), så sæt det sammen til hele ordren.
Svar KUN med JSON: {"ordre":"den rettede ordre på dansk, eller tom","sikker":0-100}
Er det almindelig snak, en besked til nogen, eller er du i tvivl, så er "ordre" tom. Find aldrig på noget, der ikke lyder som sætningen.` },
  { role: "user", content: `${before.length ? `Sagt lige før:\n${before.map((x) => `- ${String(x).slice(0, 160)}`).join("\n")}\n\n` : ""}Skrevet ned: "${String(text).slice(0, 300)}"${alt ? `\nEn anden model hørte: "${String(alt).slice(0, 300)}"` : ""}` }];
}
/** AI'ens svar → rettet ordre eller "". Ren funktion. */
export function readTolk(raw) {
  try { const j = JSON.parse((/\{[\s\S]*\}/.exec(String(raw || "")) || [""])[0]); const o = String(j.ordre || "").trim().slice(0, 300); return o && +j.sikker >= 60 ? o : ""; } catch { return ""; }
}
