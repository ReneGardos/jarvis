// Jarvis Labs – biblioteket: alt, Jarvis har undersøgt og bygget, gemmes og bruges igen. Første gang slår han op; næste gang kan han det.
// Rene funktioner over listen state.labBib. Hver post: { id, ting, ord, tekst, model?, type?, param?, viden, t, updatedAt, brugt }
const FYLD = new Set("jarvis hey hej ok kan vil du jeg vi gerne have lav lave byg bygge konstruer konstruere design designe tegn udvikl opret et en den det til af med og i på for som der fra mig min mit ny nyt labs lab the a an to build make design create of with for and please stk mm cm m kg".split(" "));
const st = (w) => (w.length > 5 ? w.replace(/(?:erne|ene|ens|ets|en|et|er|e|s)$/, "") : w);
/** De bærende ord i en opgave – uden udsagnsord, småord og tal med enhed. */
export const noegle = (t) => [...new Set(String(t || "").toLowerCase().replace(/konstruér/g, "konstruer").replace(/\d+(?:[.,]\d+)?\s*(?:mm|cm|m|kg|kw|hk|liter|l|o\/min|v|w|bar)(?![a-zæøå])/g, " ").replace(/[^a-zæøå0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 1 && !FYLD.has(w)).map(st))];
const nyId = () => "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
/** Den gemte ting, opgaven handler om. praecis = opgaven siger ikke andet end tingens navn, så den kan bruges direkte. */
export function find(L, tekst, type = null) {
  const o = noegle(tekst); if (!o.length) return null; let b = null; for (const x of L || []) { if (type ? x.type !== type : !x.model) continue; const v = [x.ord, noegle(x.tekst)].filter((q) => q?.length); for (const q of v) { if (!q.every((w) => o.includes(w))) continue; const ekstra = o.filter((w) => !q.includes(w)); if (!b || q.length > b.n || (q.length === b.n && (x.updatedAt || 0) > (b.post.updatedAt || 0))) b = { post: x, n: q.length, praecis: !ekstra.length && !/\d/.test(tekst.replace(/[a-zæøå]+-?\d+\w*/gi, "")) }; } } return b;
}
/** Udgaven af den måde, frie ting bygges på. Ældre poster bygges forfra i stedet for at blive genbrugt. */
export const UDG = 2;
/** Gem eller opdatér. Samme ting får én post; den nyeste udgave vinder. */
export function gem(L, p, nu = Date.now(), loft = 120) { const ord = noegle(p.ting), i = (L || []).findIndex((x) => (x.type || "") === (p.type || "") && x.ord?.join(" ") === ord.join(" ")), g = i >= 0 ? L[i] : null, ny = { id: g?.id || nyId(), ting: String(p.ting).slice(0, 80), ord, tekst: String(p.tekst || p.ting).slice(0, 300), ...(p.model ? { model: p.model, v: UDG } : {}), ...(p.type ? { type: p.type, param: p.param } : {}), viden: p.viden || g?.viden || null, t: g?.t || nu, updatedAt: nu, brugt: (g?.brugt || 0) + 1 }; return [ny, ...(L || []).filter((_, j) => j !== i)].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, loft); }
/** Er opslaget nyt nok til at bruge uden at søge igen? */
export const frisk = (x, nu = Date.now(), dage = 180) => !!x?.viden?.kilder?.length && nu - (x.updatedAt || 0) < dage * 864e5;
