// "Lav den om til …" – hvad som helst på Bordet kan blive til noget andet, uanset hvordan René siger det. Rene funktioner.
// omdan(text, board) → [{ op:"omdan", id, til, hvad, said, saa? }] eller null.   til: tegning | model | dok | design | graf | film | holo | punkter | andet
const DESIGN = "plakat|flyer|løbeseddel|folder|brochure|præsentation|powerpoint|slides|slideshow|opslag|facebook-?opslag|instagram-?opslag|story|invitation|visitkort|postkort|julekort|kort|banner|logo|menukort|gavekort|forside|annonce|reklame|infografik|diplom|skilt";
const TIL = [
  ["holo", "hologram(?:met)?"], ["model", "3d(?: ?-?(?:model|figur|tegning|print|udgave|version|form|ting|objekt))?|model|figur|skulptur|(?:3d-? ?)?print(?:fil)?|noget (?:i 3d|jeg kan printe)"],
  ["film", "video|film|animation"], ["tegning", "2d(?: ?-?tegning)?|(?:flad |almindelig )?tegning|skitse|billede"],
  ["punkter", "punkter|punktopstilling|liste|punktliste|huskeliste|tjekliste"], ["dok", "pdf(?:fil)?|dokument|word-?dokument|rapport|tekst|brev|artikel|notat|opsummering|resumé|historie|tilbud|side"],
  ["design", DESIGN], ["graf", "graf|søjler|søjlegraf|søjlediagram|linjegraf|kurve|lagkage|lagkagediagram|cirkeldiagram|diagram|tabel|skema|regneark"],
];
const NAVN = "tegning(?:en)?|raketten|billedet?|figuren|modellen|3d-?modellen|3d-?tegningen|grafen|diagrammet|tabellen|dokumentet|pdfen|teksten|svaret|rapporten|brevet|listen|designet|flyeren|plakaten|præsentationen|tingen|huset|det hele";
const PRON = "den|det|dem|den her|det her|den der|det der|denne|dette|dem her";
const ADJ = "(?:(?:flot|flotte|stor|stort|lille|ny|nyt|rigtig|rigtigt|sej|sejt|enkel|enkelt|pæn|pænt|fin|fint|kort|lang|langt|printbar|detaljeret|færdig|færdigt|hel|helt|professionel|professionelt|rød|blå|grøn|gul|rødt|blåt|grønt|gult|sort|hvid) )*";
const DO = "(?:lav|lave|gør|gøre|omdan|omdanne|forvandl|forvandle|skift|skifte|konvertér|konverter|konvertere|byg|bygge|form|forme|sæt|sætte|stil|vis|vise|få|have|se|bruge|brug|skriv|skrive|tegn|tegne|opstil|print|design|designe|genskab)";
const START = /^(?:(?:jarvis|okay|ok|nu|så|og|men|nej|ja|fint|fedt|godt|super|prøv at|prøv|bare|lige|kan du|kunne du|vil du|gider du|må jeg|kan jeg|kan vi|jeg vil(?: gerne)?|jeg ville(?: gerne)?|jeg skal(?: gerne)?|jeg ønsker(?: at)?|vi skal|at du|at|også|nu skal du|du skal|i stedet) )+/u;
const SLUT = /(?: (?:i stedet(?: for)?|nu|tak|for mig|også|igen|med det samme|her|lige|agtig(?:t)?))+$/u;

const kind = (w) => { for (const [k, r] of TIL) if (new RegExp(`^(?:${r})$`, "u").test(w)) return k; return ""; };
/** Hvilket panel taler han om? "den" = det valgte; "tegningen" = den nyeste af slagsen. */
function kilde(w, board, find) {
  const act = board.panels.find((p) => p.id === board.active) || board.panels.at(-1); if (!w || new RegExp(`^(?:${PRON}|det hele)$`, "u").test(w)) return act || null;
  const hit = find ? find(w) : []; return board.panels.find((p) => p.id === hit[0]) || (new RegExp(`^(?:den |det |min |mit )?(?:${NAVN})$`, "u").test(w) ? act : null) || board.panels.find((p) => p.title && w.length > 3 && w.replace(/(?:ten|en|et|n|t)$/, "").length > 2 && p.title.toLowerCase().includes(w.replace(/(?:ten|en|et|n|t)$/, ""))) || null;
}
/**
 * Vil han have noget, der ligger fremme, lavet om til noget andet? norm = teksten med små bogstaver uden tegn. Ren funktion.
 * find(ord) → id'er på de paneler, ordet peger på.
 */
export function omdan(norm, board, find) {
  if (!board?.panels.length) return null; const rå = String(norm || "").trim(); let t = rå.replace(START, "").replace(SLUT, "").trim(), m; if (!t || t.split(" ").length > 16) return null;
  const S = `(?:${PRON}|(?:den |det |min |mit )?(?:${NAVN})|\\p{L}{4,}(?:en|et))`, T = "(\\p{L}[\\p{L}\\d-]*(?: (?:i 3d|jeg kan printe))?|3d(?: ?-?\\p{L}+)?|2d(?: ?-?\\p{L}+)?)", ART = "(?:(?:en|et|min|mit|noget) )?", REST = "(?: (.+))?", rx = (s) => new RegExp(`^${s}$`, "u");
  const ud = (src, ord, rest = "", løs = false) => {
    let k = kind(ord); if (!k && / /.test(ord)) k = kind(ord.split(" ")[0]); const p = kilde(src, board, find); if (!p) return null;
    if (!k) { if (løs || !["tegning", "model"].includes(p.kind) || /^(?:noget|andet|alt|den|det|dem|mig|os|dig|højre|sidst|i|rød|blå|grøn|gul|sort|hvid|grå|brun|lilla|orange|pink|større|mindre|fuld|midten|venstre|højre|\d)/.test(ord)) return null; return [{ op: "omdan", id: p.id, til: "andet", hvad: (/ til (?:en |et )?(.+)$/u.exec(t)?.[1] || [ord, rest].filter(Boolean).join(" ")), said: rå }]; }
    if (samme(p, k, ord) || k === "holo" && p.kind === "hus") return null; return [{ op: "omdan", id: p.id, til: k, hvad: ord + (rest ? " " + rest : ""), said: rå, ...(k === "graf" && /tabel|skema|regneark/.test(ord) ? { type: "table" } : k === "graf" && /lagkage|cirkel/.test(ord) ? { type: "pie" } : k === "graf" && /linje|kurve/.test(ord) ? { type: "line" } : {}), ...(/print/.test(ord) && /fil/.test(ord) ? { gem: true } : {}) }];
  };
  // "lav en plakat ud af den", "en 3D-model af tegningen"
  if ((m = rx(`(?:${DO}(?: mig)? )?${ART}${ADJ}${T} (?:ud )?(?:af|over|fra|med|på baggrund af) (${S})`).exec(t)) && kind(m[1])) { if (!(kind(m[1]) === "graf" || kind(m[1]) === "dok") || new RegExp(`^(?:${PRON}|(?:den |det |min |mit )?(?:${NAVN}))$`, "u").test(m[2])) { const r = ud(m[2], m[1]); if (r) return r; } }
  // "lav den om til …", "gør det til …", "vis den som …", "jeg vil have den i 3D"
  if ((m = rx(`${DO}(?: (${S}))?(?: (?:helt )?(?:om|op))? (?:til|som|i|ind i) ${ART}${ADJ}${T}${REST}`).exec(t))) { const om = /(?: om)? til /.test(t); if (kind(m[2]) || om) { const r = ud(m[1], m[2], m[3], !om || !m[1]); if (r) return r; } }
  // "den skal være i 3D", "det skal være en plakat", "den skal laves om til …"
  if ((m = rx(`(${S}) (?:skal|må|kan|kunne|bør)(?: (?:gerne|hellere|lige))? (?:være|blive(?: til)?|laves(?: om)?(?: til)?|vises|stå)(?: (?:til|som|i))? ${ART}${ADJ}${T}${REST}`).exec(t)) && kind(m[2])) return ud(m[1], m[2], m[3]);
  if ((m = rx(`(${S})(?: (?:om|op))? (?:i|som|til) ${ART}${ADJ}${T}${REST}`).exec(t)) && kind(m[2])) return ud(m[1], m[2], m[3]);
  // kun målet: "i 3D", "som plakat", "hellere en graf"
  if ((m = rx(`(?:hellere )?(?:i|som|til) ${ART}${ADJ}${T}`).exec(t)) && kind(m[1])) return ud("den", m[1]);
  // skal den kunne printes, er den en model
  if ((m = rx(`(?:(${S}) skal(?: gerne)?(?: jeg)?(?: også)? (?:kunne |til at )?(?:kunne )?(?:3d-?)?print(?:es|e)(?: ud)?(?: .*)?|(?:${DO} )?(${S}) (?:skal |klar )?(?:til|på|i) (?:min |en |min egen )?(?:3d-? ?)?printer\\p{L}*)`).exec(t))) { const p = kilde(m[1] || m[2], board, find); if (p?.kind === "tegning") return ud(m[1] || m[2], "model"); }
  // en tegning med rigtige mål, eller set bagfra, er i virkeligheden en 3D-ting
  { const p = kilde("den", board, find); if (p?.kind === "tegning" && p.scene?.shapes?.length && !p.scene.acts?.length && !p.scene.back) {
    if (/^(?:gør |lav )?(?:den|det) (?:skal være |skal )?(?:ca |cirka )?\d+(?:[.,]\d+)? ?(?:mm|millimeter|cm|centimeter)(?: (?:høj|højt|bred|bredt|lang|langt|dyb))?$/u.test(t) || /^(?:vis|se|drej|vend|rotér|roter) (?:mig )?(?:den|det) ?(?:rundt|bagfra|fra (?:bagsiden|siden|alle sider|den anden side)|om(?: på ryggen)?|så jeg kan se den fra \p{L}+(?: \p{L}+)?)$/u.test(t)) return [{ op: "omdan", id: p.id, til: "model", hvad: "3d", said: rå, saa: t }]; } }
  if (/^(?:vis|gør|lav) (?:den|det) (?:fladt?|flad igen|som før)$/.test(t)) return ud("den", "tegning");
  if (/^(?:tegn|illustrér|illustrer) (?:den|det|dem|det hele|det her)$/.test(t)) return ud("den", "tegning");
  return null;
}
/** Er den allerede det? Så er det en rettelse og ikke en omdannelse. */
function samme(p, k, ord) {
  if (k === "holo" || k === "andet" || k === "punkter" && p.kind !== "liste") return false; if (k === "film") return false; if (p.kind === "graf" && k === "model") return true;
  return p.kind === k && !(k === "design" || k === "dok" && !/^(?:pdf|pdffil|dokument|side|tekst|word-?dokument)$/.test(ord)) || (p.kind === "hus" || p.kind === "ting") && (k === "model" || k === "tegning");
}
/** Hvad panelet indeholder, som ord – det, der skal med over i den nye form. text = det, der allerede er tekst. Ren funktion. */
export function indhold(p, text = null) {
  if (!p) return ""; if (p.kind === "graf") return `${p.title}\n${(p.chart?.items || []).map((i) => `${i.label}: ${i.value}${p.chart.unit ? " " + p.chart.unit : ""}`).join("\n")}`;
  if (p.kind === "dok") return `${p.doc?.title || p.title}${p.doc?.subtitle ? "\n" + p.doc.subtitle : ""}\n${(p.doc?.sections || []).map((s) => [s.title, s.md, (s.items || []).map((x) => "- " + (typeof x === "string" ? x : x?.text || x?.join?.(" – ") || "")).join("\n")].filter(Boolean).join("\n")).join("\n\n")}`.slice(0, 6000);
  if (p.kind === "design") return `${p.title}\n${(p.design?.pages || []).flatMap((g) => g.els || []).filter((e) => e.text).map((e) => e.text).join("\n")}`.slice(0, 5000);
  if (p.kind === "svar") return `${p.title}\n${p.md || ""}`.slice(0, 6000); if (text) return `${p.title}\n${text}`.slice(0, 6000);
  if (p.kind === "tegning") return `${p.title}: ${Object.keys(p.scene?.objects || {}).join(", ")}`; return p.title || "";
}
