// Projekter styret med tale og chat, uden AI: "opret et projekt der hedder Danmarksgade", "læg tegningen i projektet",
// "skriv i projektet, at taget skal være sort", "tilføj lars@firma.dk til projektet", "hvad er der i projektet Danmarksgade?"
// Ren funktion: projektOrd(tekst, { folders, her }) → { gør, … } eller null (= ikke om projekter). her = det projekt, man står i.
const re = (s, f = "iu") => new RegExp(s, f);
const rens = (t) => String(t || "").replace(/\s+/g, " ").trim().replace(/^["“”'«»]+|["“”'«».!?,;:]+$/gu, "").trim();
const HOEFLIG = re("^(?:hey |hej )?(?:jarvis[, ]+)?(?:(?:kan|vil|gider|må) du (?:ikke |lige |godt |gerne )*|vær sød at |jeg vil (?:gerne )?(?:have (?:at )?du |have dig til at )?|prøv (?:lige )?at |så |nu |ok(?:ay)? )?(?:lige )?");
// "kan du lægge …" → "læg …"
const BYD = { lave: "lav", oprette: "opret", starte: "start", lægge: "læg", putte: "put", gemme: "gem", tilføje: "tilføj", smide: "smid", flytte: "flyt", sætte: "sæt", skrive: "skriv", notere: "notér", huske: "husk", åbne: "åbn", vise: "vis", invitere: "inviter", dele: "del" };
const NAVNEFORM = new RegExp(`^(?:${Object.keys(BYD).join("|")})(?![\\p{L}])`, "iu");
const IP = "(?:ind i|over i|ned i|op i|i|til|på|under)", DET = "(?:mit |vores |det (?:her )?|dette )?(?:nye |delte |fælles )?(?:projektet|projekt|projektmappen|sagen)";
const HVAD = [
  ["samtale", /^(?:den her |denne |hele )?(?:samtalen?|chatten)$/iu],
  ["alt", /^(?:det hele|alt|alting|alt det her)$/iu],
  ["det", /^(?:det|den|det her|den her|dette|denne)$/iu],
  ["model3d", /^(?:mine? |vores |den (?:nye |her )?|de (?:nye |her )?|alle (?:mine )?)?(?:3[- ]?d[- ]?(?:tegning|modell?|figur|print|fil)(?:en|et|er|erne)?|modellen)(?: (?:af |med |der hedder )?(.+))?$/iu],
  ["fil", /^(?:min |mine |den (?:her )?|det (?:her )?|de )?(?:fil(?:en|er|erne)?|pdf(?:[’']?en)?|billede(?:t|r|rne)?|vedhæftning(?:en|er|erne)?)$/iu],
  ["tegning", /^(?:mine? |vores |den (?:nye |her )?|de (?:nye |her )?|alle (?:mine )?)?(?:plan|grund|hus|bygge)?(?:tegning(?:en|er|erne)?|blue ?prints?(?:et|ene)?|skitsen)(?: (?:af |over |der hedder )?(.+))?$/iu],
  ["beregning", /^(?:mine? |vores |den (?:nye |her )?|de (?:nye |her )?|alle (?:mine )?)?(?:ingeniør|styrke|statik)?-?(?:beregning(?:en|er|erne)?|konstruktion(?:en|er)?|udregning(?:en|er|erne)?)(?: (?:af |på |for |der hedder )?(.+))?$/iu],
  ["dokument", /^(?:mit |mine |det (?:nye |her )?|alle (?:mine )?)?(?:dokument(?:et|er|erne)?|rapporten|notatet|brevet|kontrakten)(?: (?:om |til |der hedder )?(.+))?$/iu],
  ["faktura", /^(?:min |den (?:nye |her )?)?faktura(?:en|er|erne)?(?: (?:til |nr\.? |nummer )?(.+))?$/iu],
  ["tilbud", /^(?:mit |det (?:nye |her )?)?tilbud(?:det|dene)?(?: (?:til |nr\.? |nummer |på )?(.+))?$/iu],
  ["design", /^(?:mit |den |det (?:nye |her )?)?(?:design(?:et|s|ene)?|flyeren|plakaten|opslaget|invitationen|visitkortet)(?: (?:til |om |der hedder )?(.+))?$/iu],
  ["animation", /^(?:min |den (?:nye |her )?)?animation(?:en|er)?$/iu],
  ["boligsag", /^(?:min |den (?:her )?)?(?:bolig|købs)(?:sag|case|analyse)(?:n|en)?$/iu],
  ["investering", /^(?:mine |min |vores )?(?:investering(?:en|er|erne)?|beholdning(?:en)?|portefølje(?:n)?|aktier(?:ne)?)$/iu],
  ["bord", /^(?:(?:alt |det )?på bordet|bordet|(?:alt )?det,? der ligger på bordet)$/iu],
  ["bordfelt", /^(?:feltet|det (?:valgte|åbne) felt)$/iu],
  ["teknik", /^(?:min |den )?(?:maskinen|apparatet|tingen fra teknik)(?: (.+))?$/iu],
  ["regning", /^(?:min |mine |den (?:nye |her )?|alle (?:mine )?)?regning(?:en|er|erne)?(?: (?:fra |til |på )?(.+))?$/iu],
  ["ejendom", /^(?:min |mine |den (?:her )?)?(?:ejendom(?:men|me|mene)?|boligen|huset)(?: (?:på |i )?(.+))?$/iu],
  ["moede", /^(?:mit |det (?:her )?|vores )?(?:mødet?|referatet|mødereferatet)(?: (?:om |med |fra )?(.+))?$/iu],
  ["sag", /^(?:min |den (?:her )?)?(?:juridiske sag|sagen|klagen)(?: (?:om |mod )?(.+))?$/iu],
  ["plan", /^(?:min |den (?:her )?)?forretningsplan(?:en)?(?: (?:for |om )?(.+))?$/iu],
  ["hjemmeside", /^(?:min |den (?:nye |her )?)?(?:hjemmesiden?|webstedet|appen)(?: (?:til |der hedder )?(.+))?$/iu],
];
const slags = (t) => { for (const [k, r] of HVAD) { const m = rens(t).match(r); if (m) return { k, navn: rens(m[1] || "") }; } return null; };

/** Projektet, der nævnes. Uden navn: det, man står i, ellers det eneste, der findes. → { f } | { mangler: navn } */
export function findProjekt(navn, folders = [], her = null) {
  const n = rens(navn).toLowerCase().replace(/^(?:der hedder|kaldet|som hedder|med navnet|om|til|for|på) /u, "");
  if (!n) { const f = folders.find((x) => x.id === her) || (folders.length === 1 ? folders[0] : null); return f ? { f } : { mangler: "" }; }
  const L = folders.map((f) => [f, String(f.name || "").toLowerCase()]);
  const f = (L.find(([, x]) => x === n) || L.find(([, x]) => x.startsWith(n)) || L.find(([, x]) => x.includes(n)) || L.find(([, x]) => x.length > 3 && n.includes(x)))?.[0];
  return f ? { f } : { mangler: rens(navn) };
}

export function projektOrd(raa, { folders = [], her = null } = {}) {
  let t = String(raa || "").replace(/\s+/g, " ").trim(); if (!t || t.length > 600) return null;
  t = t.replace(HOEFLIG, "").trim().replace(NAVNEFORM, (w) => BYD[w.toLowerCase()]).replace(/(projekt(?:et)?), (der hedder|som hedder|kaldet|med navnet)/iu, "$1 $2");
  const kort = rens(t); let m;
  const P = (navn) => findProjekt(navn, folders, her);
  // Nyt projekt
  if ((m = kort.match(re("^(?:opret|lav|start|begynd|nyt) (?:på )?(?:mig )?(?:et )?(?:nyt )?(?:fælles )?projekt(?:(?: der hedder| som hedder| kaldet| med navnet| ved navn|:)? (.+))?$")))) {
    const navn = rens(m[1]);
    if (/^(?:(?:til at|hvor|som|der|så|med (?:en|et))(?=\s|$)|på \d)/iu.test(navn) || navn.length > 60) return null;      // en opgave til Jarvis, ikke et navn
    return { goer: "opret", navn: navn.replace(/^(?:for|til|om|på) /iu, "").replace(/^\p{Ll}/u, (c) => c.toUpperCase()) };
  }
  // "Forbind mig med lars@firma.dk", "vis mine forbindelser", "hvem er jeg forbundet med?"
  if ((m = kort.match(/^(?:forbind|connect) (?:mig )?(?:med |til )(?:(\S+@\S+\.\S+)|(.{2,40}) (?:på|i) jarvis)$/iu))) return { goer: "folk", hvem: m[1] || m[2] };
  if (/^(?:(?:vis|åbn) (?:mig )?(?:mine |alle )?(?:forbindelser|kontakter) (?:i jarvis|på jarvis)|vis (?:mine )?folk|hvem er jeg forbundet med(?: i jarvis| på jarvis)?|vis mit (?:link|forbindelseslink|qr-kode)|(?:tilføj|find) en (?:ny )?forbindelse)$/iu.test(kort)) return { goer: "folk", hvem: "" };
  // Mapper: "lav en mappe der hedder Økonomi i projektet X", "læg tegningen i mappen Økonomi"
  if ((m = kort.match(re(`^(?:opret|lav|tilføj|ny) (?:en )?(?:ny )?(?:under)?mappen?(?:(?: der hedder| som hedder| kaldet| med navnet| til|:)? (.+?))??(?: (?:inde |ind )?(?:i|under) mappen (.+?))?(?: ${IP} ${DET}(?: (.+))?)?$`))) && m[1]) return { goer: "mappe", navn: rens(m[1]).replace(/^\p{Ll}/u, (c) => c.toUpperCase()), ...(m[2] ? { over: rens(m[2]) } : {}), ...P(m[3]) };
  if ((m = kort.match(re(`^(?:læg|put|gem|tilføj|smid|flyt|sæt) (.+?) (?:ind |over |ned )?(?:i|til|under|på) (?:mappen|undermappen) (.+?)(?: ${IP} ${DET}(?: (.+))?)?$`)))) { const h = slags(m[1]); return { goer: "laeg", hvad: h || { k: "", navn: rens(m[1]) }, mappe: rens(m[2]), ...P(m[3]) }; }
  // Budget: "tilføj 25.000 kr. til advokat i budgettet", "sæt flytning til 8000 kroner på budgettet i projektet X"
  if ((m = kort.match(re(`^(?:tilføj|sæt|læg|skriv|notér|noter|afsæt) (.+?) (?:på|i|til|ind i|ind på) budgettet(?: (?:${IP}|for) ${DET}(?: (.+))?)?$`)))) {
    const b = m[1].match(/(\d{1,3}(?:[. ]\d{3})+|\d+)(?:,(\d{1,2}))?\s*(tusind|t\.?kr|mio\.?|million(?:er)?)?\s*(?:kroner|kr\.?|dkk)?/iu); if (!b) return null;
    const kr = (+b[1].replace(/[. ]/g, "") + (b[2] ? +`0.${b[2]}` : 0)) * (/^t/i.test(b[3] || "") ? 1000 : /^m/i.test(b[3] || "") ? 1e6 : 1), tekst = rens(m[1].replace(b[0], " ").replace(/(?:^| )(?:til|for|på|med|kr\.?|kroner)(?= |$)/giu, " "));
    return tekst && kr ? { goer: "budget", tekst: tekst.replace(/^\p{Ll}/u, (c) => c.toUpperCase()), beloeb: kr, ...P(m[2]) } : null;
  }
  // "Sammenlign tilbuddene i projektet", "giv opgaven ring til kommunen til Lars i projektet Danmarksgade"
  if ((m = kort.match(re(`^sammenlign (?:de |mine |alle )?(?:tilbud|tilbuddene|priserne|tilbudene)(?: ${IP} ${DET}(?: (.+))?)?$`)))) return { goer: "sammenlign", ...P(m[1]) };
  if ((m = kort.match(re(`^giv opgaven (.{3,150}) til (mig|\\p{L}[\\p{L} -]{0,40}?)(?: ${IP} ${DET}(?: (.+))?)?$`)))) return { goer: "giv", tekst: rens(m[1]).replace(/^\p{Ll}/u, (c) => c.toUpperCase()), hvem: rens(m[2]), ...P(m[3]) };
  // "Hvad er det vigtigste i projektet?", "hvor langt er vi i projektet", "ordn selv nye filer i projektet"
  if ((m = kort.match(re(`^(?:hvad er (?:det )?(?:vigtigste|næste skridt|næste)|hvad skal (?:jeg|vi) (?:gøre )?(?:nu|først)|hvor langt er (?:jeg|vi)) (?:${IP}|med) ${DET}(?: (.+))?$`)))) return { goer: "naeste", ...P(m[1]) };
  if ((m = kort.match(re(`^(ordn selv|stop med at ordne) (?:nye |mine )?(?:filer|filerne) ?(?:${IP} )?${DET}?(?: (.+))?$`)))) return { goer: "auto", til: /^ordn/i.test(m[1]), ...P(m[2]) };
  // "Giv mig et overblik over projektet", "hvad er status på projektet Danmarksgade"
  if ((m = kort.match(re(`^(?:(?:giv|lav|vis) (?:mig )?(?:et )?(?:kort )?(?:overblik|status) (?:over|på|for)|(?:hvad er )?status på|hvordan går det med) ${DET}(?: (.+))?$`)))) return { goer: "overblik", ...P(m[1]) };
  // "Find aftalen i projektet Danmarksgade", "ryd op i projektet"
  if ((m = kort.match(re(`^(?:find|søg efter|led efter) (?:mig )?(.{2,80}?) ${IP} ${DET}(?: (.+))?$`)))) return { goer: "find", tekst: rens(m[1]), ...P(m[2]) };
  if ((m = kort.match(re(`^(?:ryd op|sortér|sorter|organis[eé]r|læg (?:alt|tingene|det hele) på plads) ?(?:${IP} )?${DET}(?: (.+))?$`)))) return { goer: "ryd", ...P(m[1]) };
  // Åbn, og hvad er der
  if ((m = kort.match(re(`^(?:åbn|vis|gå til|find) (?:mig )?${DET}(?: (.+))?$`)))) return { goer: "aabn", ...P(m[1]) };
  if ((m = kort.match(re(`^(?:hvad (?:er der|ligger der|har (?:jeg|vi))|vis (?:mig )?(?:alt|indholdet)|hvad indeholder) ?(?:${IP} )?${DET}(?: (.+))?$`)))) return { goer: "vis", ...P(m[1]) };
  // En note: "skriv i projektet, at …" / "husk i projektet Danmarksgade: …"
  if ((m = t.match(re(`^(?:skriv|notér|noter|husk|gem) (?:ned )?${IP} ${DET}(?: ([^:,]{2,60}?))?(?:,? at |: ?)(.{3,})$`)))) { const p = P(m[1]); return { goer: "note", tekst: rens(m[2]).replace(/^\p{Ll}/u, (c) => c.toUpperCase()), ...p }; }
  // En opgave: "tilføj opgaven bestil vinduer til projektet"
  if ((m = kort.match(re(`^(?:tilføj|opret|lav|læg|sæt) (?:en )?(?:ny )?opgaven?:? (?:om at |at )?(.+?) ${IP} ${DET}(?: (.+))?$`)))) return { goer: "opgave", tekst: rens(m[1]).replace(/^\p{Ll}/u, (c) => c.toUpperCase()), ...P(m[2]) };
  if ((m = t.match(re(`^(?:ny |en ny )?opgave ${IP} ${DET}(?: ([^:]{2,60}?))?: ?(.{3,})$`)))) return { goer: "opgave", tekst: rens(m[2]), ...P(m[1]) };
  // Andre med: "inviter Lars til projektet", "tilføj lars@firma.dk til projektet X", "del projektet med Lars"
  if ((m = kort.match(re(`^del ${DET}(?: (.+?))?(?: med (.+))?$`)))) return { goer: "inviter", hvem: rens(m[2]), ...P(m[1]) };
  if ((m = kort.match(re(`^(?:inviter|invitér|tilføj|tilknyt|giv) (.+?) (?:adgang )?${IP} ${DET}(?: (.+))?$`))) && (/^(?:inviter|invitér|tilknyt|giv)/iu.test(kort) || /\S+@\S+\.\S+/.test(m[1]) || !slags(m[1]) && /^\p{Lu}[\p{L}-]+(?: \p{Lu}[\p{L}-]+){0,2}$/u.test(m[1]) || /^(?:en person|andre|nogen|flere|en kollega)$/iu.test(m[1]))) return { goer: "inviter", hvem: /^(?:en person|andre|nogen|flere|en kollega)$/iu.test(m[1]) ? "" : rens(m[1]), ...P(m[2]) };
  // Læg noget i projektet
  if ((m = kort.match(re(`^(?:læg|put|gem|tilføj|smid|flyt|sæt|tag) (.+?) (?:med )?${IP} ${DET}(?: (.+))?$`)))) { const h = slags(m[1]); return { goer: "laeg", hvad: h || { k: "", navn: rens(m[1]) }, ...P(m[2]) }; }
  // "læg tegningen i Danmarksgade" – uden ordet projekt, når der findes et projekt med det navn
  if ((m = kort.match(re(`^(?:læg|put|gem|smid|flyt) (.+?) ${IP} (.{3,60})$`)))) { const h = slags(m[1]), p = h && folders.find((f) => String(f.name).toLowerCase() === rens(m[2]).toLowerCase()); if (p) return { goer: "laeg", hvad: h, f: p }; }
  return null;
}
