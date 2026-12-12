// Fordeleren (ren funktion): afgør for hver chat-besked, om den skal svares på i chatten som nu, eller om den er en
// tydelig flertrinsopgave, Jarvis Manager skal planlægge og fordele. Forsigtig med vilje: i tvivl → chatten.
//
// Regler først (gratis og forudsigelige). Kun i et smalt tvivlsbånd spørges en hurtig model (ét lille kald).
// Manageren får KUN opgaver inden for det, dens specialister kan (research, firma, CAD/beregning, kode, grafik,
// server-agenter). Alt, chattens egne værktøjer er bedre til (mail, dokumenter, kalender, bolig, selvudvikling …),
// bliver i chatten.

const W = (words) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${words})`, "iu");     // ordgrænse, der også virker foran æ/ø/å

/** Hvad manageren kan – ét udtryk pr. område. */
export const DOMAINS = {
  research: W("undersøg|research|slå\\s+op|find\\s+(?:ud|oplysninger|information|fakta)|cvr|konkurrent|sammenlign|vejrudsigt"),
  business: W("kunde(?:n|r|rne)?|faktura(?:en|er|kladde)?|medarbejder|vagt(?:plan)?|omsætning|udestående"),
  cad: W("tegn(?:e|ing)?\\s|plantegning|facade|u-værdi|trappe|tagkonstruktion|carport|tilbygning|mængder|materialeliste|br18"),
  developer: W("hjemmeside|webapp|web-app|landingsside|html|kodeprojekt"),
  image: W("logo|ikon|illustration|diagram|svg"),
};
/** Handlingsord: at der skal GØRES noget (ikke kun svares). */
const ACTION = W("lav|opret|byg|tegn|beregn|udregn|skriv|undersøg|find|slå\\s+op|sammenlign|planlæg|gem|analysér|analyser|gennemgå|saml|udarbejd");
/** Rækkefølge: flere ting efter hinanden. */
const SEQUENCE = /(?:,?\s+og\s+(?:derefter|bagefter|så|til\s+sidst|dernæst)\s)|(?:\bderefter\b)|(?:\bbagefter\b)|(?:\bførst\b[\s\S]{3,200}\b(?:så|derefter|bagefter|til\s+sidst)\b)|(?:(?:^|\n)\s*1[.)]\s[\s\S]*\n\s*2[.)]\s)/i;
/** Brugeren beder udtrykkeligt om, at Jarvis klarer det hele selv. */
const AUTONOMY = W("klar\\s+det\\s+hele|gør\\s+det\\s+hele|fra\\s+start\\s+til\\s+slut|fra\\s+ende\\s+til\\s+anden|lav\\s+en\\s+plan\\s+og\\s+udfør|tag\\s+dig\\s+af\\s+det\\s+hele");
/** Det er chattens egne værktøjer bedre til – bliver altid i chatten. */
const CHAT_ONLY = W("mail|e-mail|indbakke|sms|besked\\s+til|kalender|aftale|møde|påmind|pdf|word|excel|powerpoint|dokument|opskrift|bog|"
  + "bolig|ejendom|byggesag|jura|kontrakt|ansøgning|jobsøgning|aktie|krypto|kurs|ændr\\s+dig\\s+selv|rediger\\s+dig\\s+selv|github|"
  + "skycomputer|hjemmet|kamera|billede(?:t)?\\s+af|video|3d-print|forbind|indstilling");

export const ESCAPE = /^\/chat\s+/i;                                           // skriv /chat foran for altid at få et almindeligt svar

function countActions(t) {
  const seen = new Set(); const re = new RegExp(ACTION.source, "giu"); let m;
  while ((m = re.exec(t))) seen.add(m[0].toLowerCase().replace(/\s+/g, " ").slice(0, 5));
  return seen.size;
}

/**
 * → {to: "chat" | "manager" | "ask", reason, domains}
 *   "ask" = reglerne er i tvivl; kalderen må spørge en hurtig model (decideWithModel) – ellers gælder "chat".
 * ctx: {enabled, canManager, agentIsDefault, hasAttachment, research}
 */
export function routeMessage(text, ctx = {}) {
  const t = String(text || "").trim();
  const chat = (reason) => ({ to: "chat", reason, domains: [] });
  if (ctx.enabled === false) return chat("slået fra");
  if (ctx.canManager === false) return chat("ingen adgang til manageren");
  if (ESCAPE.test(t)) return chat("brugeren bad om et almindeligt svar");
  if (ctx.hasAttachment) return chat("billeder og filer håndteres af chatten");
  if (ctx.research) return chat("research-knappen er slået til");
  if (ctx.agentIsDefault === false) return chat("brugeren har valgt en bestemt assistent");
  if (t.length < 40) return chat("kort besked");
  if (t.length > 4000) return chat("meget lang besked");
  if (CHAT_ONLY.test(t)) return chat("chattens egne værktøjer er bedre til dette");
  const domains = Object.entries(DOMAINS).filter(([, re]) => re.test(t)).map(([k]) => k);
  if (!domains.length) return chat("uden for managerens områder");
  const actions = countActions(t), seq = SEQUENCE.test(t), auto = AUTONOMY.test(t);
  if (actions < 2 && !auto) return chat("én ting ad gangen klarer chatten");
  if (domains.length >= 2 && (seq || auto || actions >= 3)) return { to: "manager", reason: "opgaven har flere trin på tværs af områder", domains };
  if (seq && actions >= 2) return { to: "manager", reason: "opgaven har flere trin efter hinanden", domains };
  if (auto) return { to: "manager", reason: "du bad Jarvis klare det hele", domains };
  if (domains.length >= 2 || (actions >= 3 && t.length >= 90)) return { to: "ask", reason: "måske flere trin", domains };
  return chat("ét område og ingen rækkefølge");
}

export const DECIDE_PROMPT = `Afgør om brugerens besked er en opgave med FLERE adskilte trin, der skal planlægges og udføres efter hinanden
(fx undersøg noget OG lav noget ud fra det), eller noget der kan besvares/løses i ét svar. Er du i tvivl, er det ét svar.
Svar KUN med JSON: {"plan": true} eller {"plan": false}`;

/** Tvivlsbåndet: ét lille kald til en hurtig model. Fejl, uklart svar eller over DECIDE_TIMEOUT_MS → chatten.
 *  llm(messages, opts) → tekst. Brugeren må aldrig vente længe på, at fordeleren bestemmer sig. */
export const DECIDE_TIMEOUT_MS = 2500;
export async function decideWithModel(text, llm, timeoutMs = DECIDE_TIMEOUT_MS) {
  let timer;
  try {
    const call = llm([{ role: "system", content: DECIDE_PROMPT }, { role: "user", content: String(text).slice(0, 1500) }],
      { tier: "fast", json: true, temperature: 0, max_tokens: 200, effort: "low" });     // tænkende modeller skal have plads til at svare
    const raw = await Promise.race([call, new Promise((res) => { timer = setTimeout(() => res(""), timeoutMs); })]);
    const m = String(raw || "").match(/\{[\s\S]*\}/);
    return m ? JSON.parse(m[0]).plan === true : false;
  } catch { return false; } finally { clearTimeout(timer); }
}

/** Hele afgørelsen: regler, og kun i tvivl modellen. → {to: "chat" | "manager", reason, domains, asked} */
export async function route(text, ctx = {}, llm = null) {
  const r = routeMessage(text, ctx);
  if (r.to !== "ask") return { ...r, asked: false };
  const plan = llm ? await decideWithModel(text, llm) : false;
  return { to: plan ? "manager" : "chat", reason: plan ? "opgaven har flere trin" : "kan klares i ét svar", domains: r.domains, asked: !!llm };
}
