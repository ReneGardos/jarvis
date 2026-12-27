// Møbellag og indretningsforslag. Hvert møbel ligger på et lag (fast inventar, møbler, lamper …), som kan skjules, låses, dæmpes og farves – i plan, 3D og på ark.
// En tegning kan også have flere indretninger (Forslag A, B, C), som man skifter imellem. Rene funktioner: hver ændring giver en ny tegning.
// Gemmes i m.mlag = { skjul: [id], laas: [id], daemp: [id], farver, egne: [{ id, navn, farve }] } og m.forslag = [{ id, navn, items, etager, finish }], m.forslagNu.
const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
export const MLAG = [
  { id: "faste", navn: "Fast inventar", farve: "#4f8fd0", hvad: "Køkken, bad og hvidevarer" }, { id: "moebler", navn: "Møbler", farve: "#c98a3c", hvad: "Sofaer, borde, stole og senge" }, { id: "opbev", navn: "Opbevaring", farve: "#8a6fc7", hvad: "Skabe, reoler og kommoder" },
  { id: "lys", navn: "Lamper", farve: "#d9a400", hvad: "Loft, væg og gulv" }, { id: "tekstil", navn: "Tekstiler", farve: "#c4627f", hvad: "Tæpper og gardiner" }, { id: "pynt", navn: "Pynt og planter", farve: "#3f9d63", hvad: "Planter, billeder og spejle" },
  { id: "fritid", navn: "Fritid og børn", farve: "#e0663a", hvad: "Spil, musik, motion og leg" }, { id: "ude", navn: "Have og garage", farve: "#5f7f56", hvad: "Terrasse, have, værksted og biler" },
];
const FAMLAG = { faste: "koekken vinkelkoekken koekkenoe vaskemoebel hoejskabe koelefrys emhaette brusekabine kar toiletvalg ovn pejs vasketaarn wellness badting hvidevarer", opbev: "skab reol skuffer skydeskab vaegreol tvvaeg entremoebel skaenk svaevehylde bar skabe2 praktisk vasketing skaerm knager badeting bryggersting rumdeler", lys: "lampe loftslampe vaeglampe loftlampe", tekstil: "gulvtaeppe gardin", pynt: "groenplante spejl vaegpynt groent samling", fritid: "klaver musik spil biograf motion traening boernehjoerne babyting dyr leg", ude: "hoejbed udemoebel udesofa udebord udekoekken spa haveleg udeliv haveting skjul vaerksted koeretoej" };
const F2L = new Map(Object.entries(FAMLAG).flatMap(([l, s]) => s.split(" ").map((f) => [f, l])));
const T2L = [["faste", /^(koekken|koekkenoe|hoejskab|koeleskab|komfur|opvask|vask|tumbler|toilet|haandvask|vaskeskab|bruser|badekar|badekarfrit|haandklaede|radiator|teknik)$/], ["opbev", /^(garderobe|reol|kommode|skaenk|natbord|tvbord)$/], ["lys", /^(gulvlampe|pendel)$/], ["tekstil", /^taeppe$/], ["pynt", /^plante$/]];
const BYGNING = /^(trappe|loftslem|tagvindue|kvist)$/;   // en del af huset – altid synlig
export const lagene = (m) => [...MLAG, ...(m?.mlag?.egne || [])];
/** Hvilket lag ligger tingen på? null for trappe og andet, der hører til huset. */
export function lagFor(t, m = null) { if (!t || BYGNING.test(t.type)) return null; if (t.mlag && lagene(m).some((l) => l.id === t.mlag)) return t.mlag; return (t.fam && F2L.get(t.fam)) || (!t.fam && T2L.find(([, r]) => r.test(t.type))?.[0]) || "moebler"; }
const st = (m, k) => m?.mlag?.[k] || [];
export const skjult = (m, t) => { const S = st(m, "skjul"); return S.length > 0 && S.includes(lagFor(t, m)); };
export const laast = (m, t) => !!t?.laast || (st(m, "laas").length > 0 && st(m, "laas").includes(lagFor(t, m)));
export const daempet = (m, t) => st(m, "daemp").length > 0 && st(m, "daemp").includes(lagFor(t, m));
export const farveFor = (m, t) => (m?.mlag?.farver ? lagene(m).find((l) => l.id === lagFor(t, m))?.farve || null : null);
/** De møbler, der skal ses. Giver samme liste tilbage, når intet er skjult. */
export const synlige = (m, L = m?.items || []) => (st(m, "skjul").length ? L.filter((t) => !skjult(m, t)) : L);
/** Tegningen uden skjulte møbler på nogen etage – til ark, 3D og fotobilleder. */
export function kunSynlige(m) { if (!st(m, "skjul").length) return m; const lv = m.levels && Object.fromEntries(Object.entries(m.levels).map(([k, l]) => [k, l?.items ? { ...l, items: synlige(m, l.items) } : l])); return { ...m, items: synlige(m), ...(lv ? { levels: lv } : {}) }; }
const saet = (m, x) => { const n = { ...(m.mlag || {}), ...x }; for (const k of Object.keys(n)) if (!n[k] || (Array.isArray(n[k]) && !n[k].length)) delete n[k]; const { mlag, ...r } = m; void mlag; return Object.keys(n).length ? { ...r, mlag: n } : m.mlag ? { ...r, mlag: {} } : r; };
const kend = (m, id) => { const l = lagene(m).find((q) => q.id === id); if (!l) throw new Error("Det lag findes ikke."); return l; };
/** felt: "skjul" | "laas" | "daemp". til = true/false, eller udeladt = skift. */
export function skift(m, felt, id, til) { kend(m, id); const L = st(m, felt), har = L.includes(id), on = til === undefined ? !har : til; return on === har ? m : saet(m, { [felt]: on ? [...L, id] : L.filter((q) => q !== id) }); }
/** Vis kun ét lag (tryk igen: vis alle). */
export function kunDette(m, id) { kend(m, id); const andre = lagene(m).map((l) => l.id).filter((q) => q !== id), nu = st(m, "skjul"); return saet(m, { skjul: nu.length === andre.length && !nu.includes(id) ? [] : andre }); }
export const visAlle = (m) => saet(m, { skjul: [], daemp: [] });
export const medFarver = (m, til = !m?.mlag?.farver) => saet(m, { farver: til ? 1 : 0 });
export function nytLag(m, navn, farve = "#b0487a") { navn = String(navn || "").trim().slice(0, 24); if (!navn) throw new Error("Laget skal have et navn."); if (lagene(m).some((l) => l.navn.toLowerCase() === navn.toLowerCase())) throw new Error(`Laget "${navn}" findes allerede.`); const e = st(m, "egne"); if (e.length >= 12) throw new Error("Der er plads til 12 egne lag."); let id = "e-" + navn.toLowerCase().replace(/[^a-z0-9æøå]+/g, "-"); while (lagene(m).some((l) => l.id === id)) id += "x"; return { m: saet(m, { egne: [...e, { id, navn, farve }] }), id }; }
const overalt = (m, fn) => ({ ...m, items: (m.items || []).map(fn), ...(m.levels ? { levels: Object.fromEntries(Object.entries(m.levels).map(([k, l]) => [k, l?.items ? { ...l, items: l.items.map(fn) } : l])) } : {}) });
/** Slet et eget lag. Møblerne går tilbage til deres almindelige lag. */
export function sletLag(m, id) { if (MLAG.some((l) => l.id === id)) throw new Error("De faste lag kan ikke slettes."); kend(m, id); const n = overalt(m, (t) => { if (t.mlag !== id) return t; const { mlag, ...r } = t; void mlag; return r; }), uden = (k) => st(m, k).filter((q) => q !== id); return saet(n, { egne: st(m, "egne").filter((l) => l.id !== id), skjul: uden("skjul"), laas: uden("laas"), daemp: uden("daemp") }); }
export function retLag(m, id, x) { kend(m, id); return saet(m, { egne: st(m, "egne").map((l) => (l.id === id ? { ...l, ...x } : l)) }); }
/** Læg møbler på et lag. */
export function flytTil(m, ids, id) { kend(m, id); const S = new Set(ids); return { ...m, items: (m.items || []).map((t) => { if (!S.has(t.id)) return t; const { mlag, ...r } = t; void mlag; return lagFor(r, m) === id ? r : { ...r, mlag: id }; }) }; }
/** Antal møbler på hvert lag (alle etager). */
export function antal(m) { const ud = Object.fromEntries(lagene(m).map((l) => [l.id, 0])); for (const L of [m?.items || [], ...Object.values(m?.levels || {}).map((l) => l?.items || [])]) for (const t of L) { const l = lagFor(t, m); if (l) ud[l]++; } return ud; }

// ---------------- Flere indretninger på samme hus ----------------
export const MAX_FORSLAG = 6;
const faste = (L) => (L || []).filter((t) => BYGNING.test(t.type)), loese = (L) => (L || []).filter((t) => !BYGNING.test(t.type));
const pak = (m) => ({ items: clone(loese(m.items)), etager: Object.fromEntries(Object.entries(m.levels || {}).filter(([, l]) => loese(l?.items).length).map(([k, l]) => [k, clone(loese(l.items))])), finish: clone(m.finish) || null });
const ud = (m, f) => { const n = { ...m, items: [...faste(m.items), ...clone(f.items || [])] }; if (m.levels) n.levels = Object.fromEntries(Object.entries(m.levels).map(([k, l]) => [k, l ? { ...l, items: [...faste(l.items), ...clone(f.etager?.[k] || [])] } : l])); if (f.finish) n.finish = clone(f.finish); else delete n.finish; return n; };
const nyId = (L) => { let i = 1; while (L.some((f) => f.id === "f" + i)) i++; return "f" + i; }, nytNavn = (L) => { for (const c of "ABCDEFGH") if (!L.some((f) => f.navn === `Forslag ${c}`)) return `Forslag ${c}`; return "Forslag"; };
/** Forslagene med det aktive opdateret til det, der står på tegningen nu. */
export function forslagene(m) { const L = m?.forslag || []; return L.map((f) => (f.id === m.forslagNu ? { ...f, ...pak(m) } : f)); }
/** Begynd på et nyt forslag. start: "kopi" (af det nuværende) eller "tom". Det nuværende gemmes altid først. */
export function nytForslag(m, { start = "kopi", navn = "" } = {}) { let L = forslagene(m), n = m; if (!L.length) L = [{ id: "f1", navn: "Forslag A", ...pak(m) }]; if (L.length >= MAX_FORSLAG) throw new Error(`Der er plads til ${MAX_FORSLAG} forslag. Slet et først.`); const id = nyId(L), f = { id, navn: String(navn).trim().slice(0, 28) || nytNavn(L), ...(start === "tom" ? { items: [], etager: {}, finish: clone(m.finish) || null } : pak(m)) }; if (start === "tom") n = ud(m, f); return { ...n, forslag: [...L, f], forslagNu: id }; }
/** Skift til et andet forslag. Det, der står nu, gemmes i det forslag, man forlader. */
export function brugForslag(m, id) { const L = forslagene(m), f = L.find((q) => q.id === id); if (!f) throw new Error("Det forslag findes ikke."); return id === m.forslagNu ? m : { ...ud(m, f), forslag: L, forslagNu: id }; }
export function sletForslag(m, id) { const L = forslagene(m), i = L.findIndex((q) => q.id === id); if (i < 0) throw new Error("Det forslag findes ikke."); let n = m; if (id === m.forslagNu) { const f = L[i + 1] || L[i - 1]; if (f) n = { ...ud(m, f), forslagNu: f.id }; } const R = L.filter((q) => q.id !== id); if (R.length < 2) { const { forslag, forslagNu, ...r } = n; void forslag; void forslagNu; return r; } return { ...n, forslag: R }; }
export function omdoeb(m, id, navn) { navn = String(navn || "").trim().slice(0, 28); if (!navn) throw new Error("Forslaget skal have et navn."); return { ...m, forslag: forslagene(m).map((f) => (f.id === id ? { ...f, navn } : f)) }; }
/** En tegning med et forslags møbler – til miniaturer og sammenligning. Rører ikke den rigtige. */
export const somForslag = (m, f) => ud(m, f);

// ---------------- Med ord ----------------
const ORDLAG = [["faste", /fast(?:e)? inventar|hvidevarer|køkken og bad/], ["lys", /lamper(?:ne)?|belysning(?:en)?/], ["tekstil", /tæpper(?:ne)?|gardiner(?:ne)?|tekstiler(?:ne)?/], ["pynt", /pynt(?:en)?|planter(?:ne)?|billeder(?:ne)?/], ["opbev", /opbevaring(?:en)?|skabe(?:ne)?|reoler(?:ne)?/], ["fritid", /fritid|legetøj(?:et)?/], ["ude", /have(?:n|møbler(?:ne)?)|udemøbler(?:ne)?|garage(?:n|ting)/], ["moebler", /møbler(?:ne)?/]];
/** "skjul lamperne", "lås møblerne", "vis kun køkken og bad", "nyt forslag", "vis forslag B" → { m, changed, tekst } eller null. */
export function lagOrd(text, m) { const t = String(text || "").toLowerCase().trim().replace(/[.!?]+$/, ""); if (t.length > 90) return null; const ok = (n, tekst) => ({ m: n, changed: n !== m, tekst: n === m ? tekst : "✓ " + tekst }); let q;
  try {
    if (/^(?:lav |start |begynd på )?(?:et )?(?:nyt|tomt) (?:indretnings)?forslag(?: til indretning(?:en)?)?(?: (?:som )?kopi)?$/.test(t)) { const n = nytForslag(m, { start: /tomt/.test(t) ? "tom" : "kopi" }), f = n.forslag.at(-1); return ok(n, `${f.navn} er klar. Det, du havde, er gemt i ${n.forslag[0].navn}.`); }
    if ((q = /^(?:vis|skift til|brug|gå til|åbn) (forslag \p{L}+)$/u.exec(t)) && m?.forslag?.length) { const f = m.forslag.find((x) => x.navn.toLowerCase() === q[1]); return f ? ok(brugForslag(m, f.id), `${f.navn} er vist.`) : { m, changed: false, tekst: `⚠️ ${q[1][0].toUpperCase() + q[1].slice(1)} findes ikke. Du har: ${m.forslag.map((x) => x.navn).join(", ")}.` }; }
    q = /^(skjul|vis kun|vis|tænd|sluk|lås op|lås|dæmp)(?: for)? (?:alle |laget )?(.+)$/.exec(t); if (!q) return null; const ord = q[2].replace(/ op$/, ""), op = / op$/.test(q[2]) ? "lås op" : q[1];
    if (/^(?:alle )?(?:møbel)?lag(?:ene)?$/.test(ord) && op === "vis") return ok(visAlle(m), "Alle møbellag er vist."); const egne = (m.mlag?.egne || []).find((l) => l.navn.toLowerCase() === ord), id = egne?.id || ORDLAG.find(([, r]) => new RegExp(`^(?:${r.source})$`).test(ord))?.[0]; if (!id) return null; const navn = lagene(m).find((l) => l.id === id).navn;
    if (op === "vis kun") return ok(kunDette(visAlle(m), id), `Kun ${navn.toLowerCase()} er vist.`); if (op === "skjul" || op === "sluk") return ok(skift(m, "skjul", id, true), `${navn} er skjult.`); if (op === "vis" || op === "tænd") return ok(skift(skift(m, "skjul", id, false), "daemp", id, false), `${navn} er vist.`); if (op === "dæmp") return ok(skift(m, "daemp", id, true), `${navn} er dæmpet.`);
    return ok(skift(m, "laas", id, op === "lås"), `${navn} er ${op === "lås" ? "låst. De kan ikke flyttes ved en fejl" : "låst op"}.`);
  } catch (e) { return { m, changed: false, tekst: "⚠️ " + e.message }; } }
