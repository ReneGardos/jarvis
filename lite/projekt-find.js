// Find, ryd op og hold øje i et projekt – uden AI, så det virker med det samme og uden net. Ingen DOM – testes i node.
import * as P from "./projekt.js";

const liste = (v) => (Array.isArray(v) ? v : []), lav = (t) => String(t || "").toLowerCase();
export const BILLEDFIL = /\.(?:png|jpe?g|webp|gif|heic|avif|bmp)$/i, TEGNFIL = /\.(?:dwg|dxf|ifc|rvt|skp)$/i, FORMFIL = /\.(?:stl|obj|3mf|step|stp|glb|fcstd)$/i;
const FYLD = new Set("hvad hvor hvem hvornår hvilken hvilke hvordan hvorfor er var har den det de en et og i på til for af med om der som vi jeg du find vis mig min mit mine vores alt alle fra stod står skal kan blev".split(" "));
const stamme = (o) => { const s = o.replace(/(?:erne|ene|er|en|et|ne|e|s)$/u, ""); return s.length >= 4 ? s : o; };
export const ord = (q) => { const L = (lav(q).match(/[\p{L}\p{N}.,-]+/gu) || []).map((x) => x.replace(/^[.,-]+|[.,-]+$/g, "")).filter(Boolean), uden = L.filter((x) => !FYLD.has(x)); return [...new Set((uden.length ? uden : L).map(stamme))].slice(0, 8); };
const dok = (d) => [d?.subtitle, ...liste(d?.sections).map((a) => [a.title, a.md, ...liste(a.items).map((i) => (Array.isArray(i) ? i.join(": ") : typeof i === "string" ? i : "")), ...liste(a.rows).map((r) => liste(r).join(" | "))].join(" "))].join(" ");
export function tekstAf(t) { try { return String((t.k === "fil" ? t.data?.text : t.k === "dokument" ? dok(t.data) : P.SLAGS[t.k].tekst?.(t.data)) || ""); } catch { return ""; } }
/** Et kort udklip omkring det første fund: [før, fundet, efter]. */
export function uddrag(tekst, O, om = 60) {
  const t = String(tekst || "").replace(/\s+/g, " "), l = t.toLowerCase(); let i = -1, n = 0; for (const o of O) { const j = l.indexOf(o); if (j >= 0) { i = j; n = o.length; break; } }
  if (i < 0) return null; while (i + n < t.length && /[\p{L}\p{N}]/u.test(t[i + n])) n++;
  const a = Math.max(0, i - om), b = Math.min(t.length, i + n + om); return [(a ? "… " : "") + t.slice(a, i), t.slice(i, i + n), t.slice(i + n, b) + (b < t.length ? " …" : "")];
}
/** Søg i alt i projektet. samtaler = de samtaler, der hører til. → [{ art, id, titel, under, uddrag, ikon }], bedste først. */
export function soeg(s, f, q, samtaler = [], max = 24) {
  const O = ord(q); if (!O.length) return []; const M = P.mapper(f), navnAf = (key) => M.find((m) => m.id === P.mappeAf(f, key))?.navn || "", R = [];
  const med = (x, felter, tekst, vaegt = 0) => {
    const T = lav(x.titel), F = lav(felter), B = lav(tekst); let ramt = 0, p = 0;
    for (const o of O) { const a = T.includes(o), b = F.includes(o), c = B.includes(o); if (a || b || c) ramt++; p += a ? (T.startsWith(o) || T.includes(" " + o) ? 12 : 8) : b ? 5 : c ? 3 : 0; }
    if (ramt) R.push({ ...x, ramt, p: p + vaegt + (T === lav(q).trim() ? 20 : 0), uddrag: uddrag(tekst, O.filter((o) => !T.includes(o))) || null });
  };
  for (const m of M) med({ art: "mappe", id: m.id, titel: m.navn, under: "Mappe", ikon: "folder" }, "mappe", "", 1);
  for (const t of P.indhold(s, f)) { const S = P.SLAGS[t.k]; if (t.k === "opgave") { med({ art: "opgave", id: t.id, titel: t.titel, under: t.data?.done ? "Opgave, færdig" : "Opgave", ikon: "check" }, "opgave", ""); continue; }
    const sted = navnAf(P.noegle(t.k, t.id)); med({ art: "ting", id: P.noegle(t.k, t.id), titel: t.titel || S.navn, under: [S.navn, sted && `i ${sted}`].filter(Boolean).join(" "), ikon: S.ikon, tid: t.tid }, `${S.navn} ${S.fler} ${t.fakta} ${sted}`, tekstAf(t)); }
  for (const b of P.budget(f).linjer) med({ art: "budget", id: b.id, titel: b.tekst, under: `Budget, ${Math.round(b.beloeb).toLocaleString("da-DK")} kr.${b.betalt ? ", betalt" : ""}`, ikon: "card" }, `budget ${b.beloeb} ${Math.round(b.beloeb).toLocaleString("da-DK")}`, "");
  if (f.instructions) { const u = uddrag(f.instructions, O); if (u) med({ art: "note", id: "note", titel: "Det skal Jarvis vide", under: "Noter", ikon: "brain" }, "", f.instructions); }
  for (const c of samtaler) med({ art: "samtale", id: c.id, titel: c.title || "Samtale", under: "Samtale", ikon: "chat", tid: c.updatedAt }, "", liste(c.messages).map((m) => (typeof m.content === "string" ? m.content : "")).join(" ").replace(/```[\s\S]*?```/g, " ").slice(0, 200000));
  const hele = R.filter((x) => x.ramt === O.length); return (hele.length ? hele : R.filter((x) => x.ramt * 2 >= O.length)).sort((a, b) => b.ramt - a.ramt || b.p - a.p || (b.tid || 0) - (a.tid || 0)).slice(0, max);
}

// ---------------- Hvor hører tingene til? ----------------
const EMNER = [
  ["Tegninger", /tegning|plan(?:er|tegning)|blueprint/, ["tegning"], /tegning|plantegning|stueplan|facade|snit|situationsplan/, (n) => TEGNFIL.test(n)],
  ["3D-modeller", /3d|model/, ["model3d"], /3d/, (n) => FORMFIL.test(n)],
  ["Beregninger", /beregning|statik|ingeniør|konstruktion/, ["beregning"], /beregning|statik|dimensioner|eftervisning/],
  ["Økonomi", /økonomi|budget|regning|faktura|tilbud/, ["regning", "faktura", "tilbud", "investering"], /faktura|regning|tilbud|budget|kvittering|ordrebekræftelse|prisoverslag/],
  ["Bank og lån", /bank|lån|finansier/, [], /lånetilbud|lånebevis|realkredit|finansiering|rente|kreditvurdering/],
  ["Aftaler", /aftale|kontrakt|advokat|handel/, ["sag"], /aftale|kontrakt|skøde|købstilbud|fuldmagt|underskri/],
  ["Billeder", /billede|foto|besigtig/, [], /foto|billede/, (n) => BILLEDFIL.test(n)],
  ["Myndigheder", /myndighed|kommune|byggesag/, [], /byggetilladelse|kommune|lokalplan|nabohøring|ansøgning|br18/],
  ["Dokumenter", /dokument|papir|rapport/, ["dokument", "moede"], /rapport|energimærke|referat|elinstallation|forsikring|notat/],
  ["Design", /design|grafik|logo/, ["design", "animation"], /logo|design|skitse|farver/],
  ["Kode", /kode|hjemmeside|web|app/, ["hjemmeside"], /hjemmeside/],
  ["Boliger", /bolig/, ["boligsag", "ejendom"], /salgsopstilling|boligannonce/],
];
/** Point for, at en ting hører til i en mappe: navnet, slagsen, emnet – og hvor lignende ting allerede ligger. */
function point(t, m, naboer) {
  const n = lav(t.titel), mn = lav(m.navn), tx = lav(tekstAf(t)).slice(0, 3000); let p = 0;
  for (const w of mn.match(/\p{L}{4,}/gu) || []) { const s = stamme(w); if (n.includes(s)) p += 4; }
  for (const [, mappe, slags, om, fil] of EMNER) if (mappe.test(mn)) { let q = 0; if (slags.includes(t.k)) q += 4; if (om.test(n)) q += 3; if (fil?.(t.titel)) q += 3; if (tx && (tx.match(new RegExp(om.source, "g")) || []).length >= 2) q += 2; p += q; }
  if (naboer > 0) p += Math.min(2, naboer);
  return p;
}
/** Forslag til oprydning: { flyt: [{ key, titel, ikon, til, navn }], nye: [{ navn, keys, titler }] }. Der flyttes intet, før man siger ja. */
export function foreslaa(s, f) {
  const T = P.indhold(s, f).filter((t) => t.k !== "opgave"), sted = (t) => P.mappeAf(f, P.noegle(t.k, t.id)), M = P.traeMapper(f), nej = new Set(liste(f.ladligge)), loese = T.filter((t) => !sted(t) && !nej.has(P.noegle(t.k, t.id))), ud = { flyt: [], nye: [] };
  const rest = []; for (const t of loese) {
    const L = M.map((m) => [m, point(t, m, t.k === "fil" ? 0 : T.filter((x) => x.k === t.k && sted(x) === m.id).length)]).sort((a, b) => b[1] - a[1]);
    if (L[0]?.[1] >= 3 && L[0][1] > (L[1]?.[1] || 0)) ud.flyt.push({ key: P.noegle(t.k, t.id), titel: t.titel, ikon: P.SLAGS[t.k].ikon, til: L[0][0].id, navn: L[0][0].navn }); else rest.push(t);
  }
  // Ingen mappe passer: samme slags ting samles i en ny, men først når der er nok til, at det hjælper
  if (loese.length >= 4) { const G = new Map(); for (const t of rest) { if (M.length && point(t, { navn: "" }, 0)) continue; const n = lav(t.titel), e = EMNER.find(([, , k, , fil]) => k.includes(t.k) || fil?.(t.titel)) || EMNER.find(([, , , om]) => om.test(n)) || (t.k === "fil" && !M.length ? EMNER.find((x) => x[0] === "Dokumenter") : null); if (!e || M.some((m) => e[1].test(lav(m.navn)))) continue; G.set(e[0], [...(G.get(e[0]) || []), t]); }
    if (G.size > 1 || M.length || ud.flyt.length) for (const [navn, L] of G) if (L.length > 1 || !M.length) ud.nye.push({ navn, keys: L.map((t) => P.noegle(t.k, t.id)), titler: L.map((t) => t.titel) }); }
  return ud;
}

// ---------------- Det, der kræver noget af dig ----------------
/** Nyt fra de andre siden sidst, frister og manglende betaling. siden = sidste besøg, mig = eget bruger-id. */
export function overblik(s, f, { siden = 0, mig = 0, nu = Date.now(), navn = () => "En anden" } = {}) {
  const T = P.indhold(s, f), ud = [], fra = siden && f.delt ? T.filter((t) => t.by && t.by !== mig && t.tid > siden) : [], ms = (d) => { const x = Date.parse(d); return Number.isFinite(x) ? x + 864e5 - 1 : null; };
  if (fra.length) { const N = [...new Set(fra.map((t) => navn(t.by)))]; ud.push({ slags: "nyt", ikon: "spark", tekst: fra.length === 1 ? `${N[0]} har ændret ${fra[0].titel}` : `${N.slice(0, 2).join(" og ")} har ændret ${fra.length} ting`, keys: fra.map((t) => P.noegle(t.k, t.id)) }); }
 for (const t of T) if (t.k === "opgave" && !t.data?.done && mig && t.data?.til === mig && t.by && t.by !== mig && t.tid > siden) ud.push({ slags: "nyt", ikon: "user", tekst: `${navn(t.by)} har givet dig opgaven ${t.titel}`, keys: [P.noegle(t.k, t.id)] });
  const K = siden ? liste(f.kommentarer).filter((k) => k.af && k.af !== mig && k.t > siden) : []; if (K.length) { const k = K.at(-1), t = T.find((x) => P.noegle(x.k, x.id) === k.key); ud.push({ slags: "nyt", ikon: "chat", tekst: K.length === 1 ? `${navn(k.af)} har skrevet om ${t?.titel || "projektet"}` : `${K.length} nye kommentarer, senest om ${t?.titel || "projektet"}`, keys: [k.key], kommentar: true }); }
  for (const t of T) {
    const frist = t.k === "regning" && !/betalt/i.test(t.data?.status || "") ? ms(t.data?.forfald) : t.k === "opgave" && !t.data?.done && t.data?.due ? ms(new Date(t.data.due).toISOString().slice(0, 10)) : null; if (frist === null || frist - nu > 7 * 864e5) continue;
    const d = Math.floor((frist - nu) / 864e5); ud.push({ slags: d < 0 ? "sent" : "snart", ikon: "clock", tid: frist, tekst: `${t.titel} ${d < 0 ? "er over fristen" : d === 0 ? "har frist i dag" : d === 1 ? "har frist i morgen" : `har frist om ${d} dage`}`, keys: [P.noegle(t.k, t.id)] });
  }
  return ud.sort((a, b) => (a.slags === "nyt" ? 1 : 0) - (b.slags === "nyt" ? 1 : 0) || (a.tid || 0) - (b.tid || 0)).slice(0, 4);
}
/** Spørgsmål, der passer til det, der faktisk ligger i projektet. */
export function spoergsmaal(s, f) {
  const T = P.indhold(s, f), aabne = T.filter((t) => t.k === "opgave" && !t.data?.done).length, laes = T.find((t) => t.k !== "opgave" && tekstAf(t).length > 200), ud = [];
  if (!T.length && !f.instructions && !P.budget(f).linjer.length) return [];
  ud.push(aabne ? "Hvad er det næste, vi skal gøre?" : "Hvad mangler vi?"); if (P.budget(f).linjer.length) ud.push("Hvordan ser økonomien ud?"); if (laes) ud.push(`Hvad er det vigtigste i ${laes.titel}?`); return ud.slice(0, 4);
}
/** En lille plantegning som SVG, så en tegning kan kendes på listen. Kun tal kommer ind i billedet. */
export function miniPlan(m) {
  const W = liste(m?.walls).filter((w) => [w.x1, w.y1, w.x2, w.y2].every(Number.isFinite)).slice(0, 160); if (!W.length) return "";
  const X = W.flatMap((w) => [w.x1, w.x2]), Y = W.flatMap((w) => [w.y1, w.y2]), x = Math.min(...X), y = Math.min(...Y), b = Math.max(...X) - x || 1, h = Math.max(...Y) - y || 1, k = 88 / Math.max(b, h), r = (n) => Math.round(n * 10) / 10;
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${W.map((w) => `M${r((w.x1 - x) * k + (100 - b * k) / 2)} ${r((w.y1 - y) * k + (100 - h * k) / 2)}L${r((w.x2 - x) * k + (100 - b * k) / 2)} ${r((w.y2 - y) * k + (100 - h * k) / 2)}`).join("")}"/></svg>`;
}
