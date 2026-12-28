// Token-budget: den gratis AI har et loft pr. minut og pr. døgn. Hver besked "koster" det, vi sender (instrukser + historik)
// PLUS det, vi beder om lov til at få tilbage (max_tokens). Før: ca. 2.700 + 4.096 pr. "Hej" – altså én besked i minuttet.
// Her skæres der ned på alt det, en besked ikke har brug for. Rene funktioner.

// Ordgrænsen (?<![\p{L}\p{N}]) virker også foran æ/ø/å – det gør \b ikke i JavaScript (så "ændr", "åbn", "ønsk" blev aldrig genkendt)
const ACTION_WORDS = /(?<![\p{L}\p{N}])(forretning|forsæt|virksomhed|startup|krigsrum|udvid|eksport|opkøb|marked|sammenlign|undersøg|hvad hvis|what if|business|company|research|compare|develop|calculate|dig selv|hvad ved du om|har du (?:set|lært|undersøgt)|reservedel|delnummer|generer|billed|foto|plantegning|huset|kloak|din (egen )?kode|egen kode|redig|opdater dig|udvikl|implementér|implementer|ny funktion|github|tilføj|læg|sæt|fjern|kort|widget|dashboard|forside|opret|lav|tegn|skriv|send|find|vis|åbn|søg|beregn|udregn|regn|husk|gem|slet|ret|ændr|flyt|planlæg|book|bestil|afbestil|aflys|ring|pizza|takeaway|fakt|tilbud|mail|kunde|opgave|regning|bolig|aktie|bedste bud|dine bud|nyheder om|dagsbudget|tabsloft|svaret|nye svar|animation|animér|animer|klaptavle|hologram|neonskilt|venter på mig|venter der|godkende|ugens tal|konvertering|annonce|konkurrent|leads?|kundeemne|nye kunder|salgsmail|opsøgende|outreach|følge? op|opfølgning|trader|daytrad|simul|scan|kursalarm|papirhandel|papirkonto|tidsmaskine|stop.?loss|firma|agent|rutine|kalender|plan|rapport|analys|undersøg|research|forskning|studier?|kilder?|efterforsk|sårbarhed|cve|osint|er det sandt|sammenlign|oversæt|kode|program|hvor meget|hvad koster|pris|guide|vejledning|opskrift|bog|salgsopstilling|oplæg|præsentation|dokument|print|udskriv|bedre måde|ny måde|smartere|optimer|forbedr|fremover|næste gang|virkede|lov|paragraf|jura|juridisk|advokat|ret til|rettighed|klag|indsigelse|ank|frist|bøde|afgift|udlejer|depositum|husleje|opsag|opsig|fyret|afsked|kontrakt|aftale|vilkår|inkasso|rykker|gæld|erstatning|reklamation|fortryd|gdpr|persondata|afgørelse|svindel|snyd|phishing|fup|cvr|seriøs|mac|computer|terminal|browser|hjemmeside|klik|udfyld|formular|log ind|log på|e-boks|eboks|digital post|indbakke|ulæst|i dag|i morgen|ledig|overblik|påmind|forfald|job|stilling|ansøg|ansog|cv|jobmarked|arbejdsmarked|uopfordret|praktikplads|legat|jobsamtale|ansættelsessamtale|interview|samtalen hos|samtale hos|møde med|ring|opkald|telefon|tænd|sluk|skru|afspil|stream|fjernsyn|radio|højttaler|enheder|chromecast|sonos|airplay|lydstyrke|skærmdel|del skærm|del min skærm|ovn|tv(?![\p{L}])|pause|skycomputer|derhjemme|hjemmet|ejendom|udlejning|lejer|friværdi|sommerhus|ejendomsskat|grundskyld|realkredit|restgæld|cashflow|udgift|forsikring|rente|lån|skat|betalt|mangler|steget|huse|terminsydelse|afdrag)\p{L}*/iu;

/** Har Jarvis lige stillet et spørgsmål (så er brugerens næste besked et svar – fx et firmanavn – og ikke småsnak)? Ren funktion. */
export function answersQuestion(recent = []) {
  const last = [...recent].reverse().find((m) => m && m.role === "assistant");
  const c = String(last?.content || "").replace(/```[\s\S]*?```/g, "").replace(/\n\s*(?:\*\*)?Forslag:[^\n]*$/i, "").trim();
  return /\?\s*(?:[*_)\]"”]|\p{Extended_Pictographic})*$/u.test(c.slice(-200));
}
/** Startede samtalen (inden for de seneste beskeder) med en guidet hjælper eller en handling? */
function guidedRecently(recent = []) {
  return recent.slice(-6).some((m) => m && m.role === "user" && /^Hjælp mig med: /.test(String(m.content || "")));
}

/** Er det bare småsnak (hilsen, tak, kort ja/nej) uden noget, der kræver værktøjer? */
export function isSmallTalk(text, recent = [], { strict = false } = {}) {
  const t = String(text || "").trim();
  if (!t || t.length > 60 || ACTION_WORDS.test(t)) return false;
  const greet0 = /^(hej|hejsa|hallo|goddag|godmorgen|godaften|godnat|dav|davs|tak|mange tak|super|fedt|perfekt|fint|nå|nåh|haha|lol|farvel|vi ses)\b/i.test(t);
  // Et svar på Jarvis' eget spørgsmål ("Hvad hedder firmaet?" → "1-2-3 rent") er indhold – ikke småsnak
  if (!greet0 && (answersQuestion(recent) || guidedRecently(recent))) return false;
  if (/[0-9]{2,}/.test(t)) return false;
  // "ja", "gør det", "den første" er svar på noget, Jarvis lige har foreslået – så skal værktøjerne med
  if (/^(ja|jo|nej|ok|okay|gør det|den|det|de|første|anden|sidste)\b/i.test(t) && recent.length) return false;
  const greet = /^(hej|hejsa|hallo|goddag|godmorgen|godaften|godnat|dav|davs|tak|mange tak|super|fedt|perfekt|fint|godt|nå|nåh|hvordan går det|hvad så|er du der|kan du høre mig|test|haha|lol|farvel|vi ses)\b/i.test(t);
  // strict (fx når samtalen har et dokument): korte spørgsmål som "Hvem er bygherre?" er IKKE småsnak
  return greet || (!strict && t.split(/\s+/).length <= 3);
}

/** Skal appens handlinger (opret, find, åbn …) beskrives for modellen? Kun når beskeden – eller det, I lige talte om – lægger op til det. */
export function needsActions(text, recent = []) {
  const t = String(text || "");
  if (ACTION_WORDS.test(t)) return true;
  const last = recent.slice(-2).map((m) => String(m.content || "")).join(" ");
  if (/```json|\{\s*"tool"/.test(last) || (t.length < 40 && ACTION_WORDS.test(last.slice(-400)))) return true;   // korte svar som "ja, gør det" fortsætter en handling
  // Svar på et spørgsmål i en guidet hjælper (Firmatjek, Svindeltjek, Juridisk hjælp …) skal kunne bruge værktøjerne
  return guidedRecently(recent) && answersQuestion(recent);
}

/** Hvor langt et svar skal der være plads til? Korte svar kræver et lille budget; kun rigtige skriveopgaver får det store. */
export function pickMaxTokens(text, { voice = false, deep = false, files = 0 } = {}) {
  const t = String(text || "");
  if (voice) return 700;
  if (deep) return 4096;
  if (files) return 2400;                 // dokumenter fylder selv meget – plads til en grundig analyse, men under minut-loftet
  if (/\b(skriv|udkast|rapport|artikel|tekst til|beskrivelse|referat|kontrakt|brev|plan(?:tegning)?|tegn|kode|program|script|html|tabel|analys|forretningsplan|tilbud|detaljeret|grundigt|udførligt|trin for trin|oversæt)\w*/i.test(t) || t.length > 600) return 4096;
  if (isSmallTalk(t)) return 500;
  return 1600;
}

/** Forkort én gammel besked: begyndelsen og slutningen bærer meningen. */
export function clip(content, max = 900) {
  const s = String(content || "");
  return s.length <= max ? s : s.slice(0, Math.round(max * 0.65)) + " […] " + s.slice(-Math.round(max * 0.3));
}

/** Historikken, der sendes med: de seneste beskeder fuldt ud, ældre forkortet, og et samlet loft. */
export function trimHistory(history = [], { keep = 10, full = 2, maxEach = 900, budget = 7000 } = {}) {
  const last = history.slice(-keep).map((m, i, a) => ({ role: m.role, content: i >= a.length - full ? clip(m.content, 3000) : clip(m.content, maxEach) }));
  let total = last.reduce((n, m) => n + m.content.length, 0);
  while (last.length > full && total > budget) total -= last.shift().content.length;
  return last;
}

/** Groft skøn over tokens (dansk: ca. 3 tegn pr. token). */
export const estTokens = (messages) => Math.ceil(messages.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : 400), 0) / 3);

/** Hvor mange tegn dokumenttekst der er plads til i beskeden. Den gratis AI tager ca. 8.000 tokens i minuttet –
 *  instrukser + historik (used) + svaret (maxTokens) + dokumentet skal tilsammen holde sig under. Ca. 3 tegn pr. token. */
export function docBudget({ used = 0, maxTokens = 2400, fresh = false, local = false } = {}) {
  if (local) return 3000;                                  // lille model på enheden: lille kontekst
  return Math.max(4500, Math.min(fresh ? 24000 : 9000, (7600 - used - maxTokens) * 3));
}
