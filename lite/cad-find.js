// Søgning i Tegning: find en funktion, en tegning, et værktøj eller et møbel ud fra det, man skriver – også med stavefejl og andre ord for det samme.
// Rene funktioner (ingen DOM). Brugeren kan også skrive en hel sætning; så er det en besked til Jarvis (erBesked).
export const norm = (t) => String(t ?? "").toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Uden symboler og emoji foran: "🌿 Terrasse på grunden" → "Terrasse på grunden". */
export const rens = (t) => String(t ?? "").replace(/[\p{Extended_Pictographic}\u200d\ufe0f✚✎⬇⤒◈◳]/gu, "").replace(/\s+/g, " ").trim();
// Andre ord for det samme (nøglen er det, der står i appen)
const ORD = { ingenioer: "statik baerende vaeg fjerne vaeg bjaelke spaer fundament last sne vind baereevne beregning varmepumpe varmetab", "tegn udearealerne": "have terrasse indkoersel sti traeer bede fliser materialer omgivelser", plan: "2d grundplan plantegning stueplan", "3d": "model rumligt se huset", udseende: "design facade farve mursten tegl tag stil", indretning: "moebler gulv stil indret", snit: "tvaersnit gennemskaering hoejde", facader: "facade ude nord syd oest vest", tag: "tagsten haeldning tagplan spaer", "el og ventilation": "stroem stik kontakt stikkontakt stikkontakter lampe installation udsugning", kloak: "afloeb regnvand spildevand", vaegopslag: "fliser badevaerelse koekken elevation", tegningssaet: "pdf print udskriv ark byggeansoegning", planloesning: "forslag forbedr flyt vaeg moderne", skemaer: "tabel liste doere vinduer", rum: "vaerelser areal doere", tilbygning: "udvid byg til udestue", eksport: "hent download dxf ifc excel pris materialer fil", laerred: "tegn" };
const afstand = (a, b, max) => { if (Math.abs(a.length - b.length) > max) return max + 1; let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const n = [i]; let lav = i; for (let j = 1; j <= b.length; j++) { n[j] = Math.min(p[j] + 1, n[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); lav = Math.min(lav, n[j]); } if (lav > max) return max + 1; p = n; } return p[b.length]; };
/** Hvor godt passer ét skrevet ord til et ord i listen? 0 = slet ikke. */
function ordScore(q, w) { if (w === q) return 10; if (w.startsWith(q)) return 8 - Math.min(3, (w.length - q.length) * 0.2); if (q.length >= 3 && w.includes(q)) return 4; if (q.length >= 4 && w.length >= 4) { const max = q.length > 6 ? 2 : 1, d = afstand(q, w.slice(0, q.length + max), max + 1), e = Math.min(d, afstand(q, w, max)); if (e <= max) return 3 - e; } return 0; }
/** Bedste træf først. liste: [{ navn, ord?, gruppe? }]. Alle skrevne ord skal passe på noget. */
export function find(q, liste, max = 12) {
  const Q = norm(q).split(" ").filter(Boolean); if (!Q.length) return [];
  return liste.map((x, i) => { const N = norm(x.navn), n = N.split(" "), o = norm(`${x.ord || ""} ${ORD[N] || ""}`).split(" ").filter(Boolean), g = norm(x.gruppe || "").split(" "); let s = 0;
    for (const w of Q) { const b = Math.max(0, ...n.map((v, k) => ordScore(w, v) * (k ? 0.92 : 1)), ...o.map((v) => ordScore(w, v) * 0.7), ...g.map((v) => ordScore(w, v) * 0.35)); if (!b) return null; s += b; }
    if (N === Q.join(" ")) s += 6; return { x, s: s / Q.length + (x.vaegt || 0), i }; }).filter(Boolean).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, max).map((r) => r.x);
}
const VERBER = /^(goer|lav|flyt|tilfoej|saet|slet|fjern|drej|skift|aendr|udvid|byg|tegn|hvad|hvor|hvordan|kan|er|vis mig|giv|indret|mal|forstoer|formindsk|hvorfor|jeg vil|jeg oensker|der skal)\b/;
/** Er det en besked til Jarvis (en ændring eller et spørgsmål) snarere end en søgning? */
export function erBesked(q) { const n = norm(q), ord = n.split(" ").filter(Boolean); return ord.length >= 5 || (ord.length >= 2 && VERBER.test(n)) || (ord.length >= 2 && /\d/.test(n)) || /\?\s*$/.test(String(q)); }
