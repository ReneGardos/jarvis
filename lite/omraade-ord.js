// Indret hele huset på én gang – og styr opstillinger og rum med ord eller tale: "indret hele huset i eg", "lav stuen om til U-sofa i petrol",
// "vis et andet forslag til køkkenet", "gør sofaen rustrød", "lav et soveværelse på 12 m² mod nordvest". Rene funktioner – testes i node.
import { OPSTILLINGER, UDSEENDER, forslag, forstaa, gulvI, klem, rumI, udfyld } from "./omraade.js";
import { RUM, gaetRum, lavRum } from "./omraade-rum.js";
import { STOFFER } from "./siddemoebler.js";

const areal = (q) => ((q.x1 - q.x0) * (q.y1 - q.y0)) / 1e6, inde = (q, x, y, k = 45) => x > q.x0 - k && x < q.x1 + k && y > q.y0 - k && y < q.y1 + k, uid = () => Math.random().toString(36).slice(2, 7);
/** Rumnavn → rumtype. null = kender det ikke (så gættes der ikke). */
export function typeAf(navn = "") { const n = navn.toLowerCase(); return RUM.find((r) => r.id === (/alrum/.test(n) ? "alrum" : /køkken|koekken/.test(n) ? "koek" : /spise/.test(n) ? "spis" : /stue|ophold|salon|lounge/.test(n) ? "stue" : /sove|forældre|master/.test(n) ? "sove" : /\bwc\b|toilet/.test(n) ? "wc" : /bad/.test(n) ? "bad" : /værelse|kammer|gæst|børne/.test(n) ? "vaer" : /kontor|arbejd/.test(n) ? "kontor" : /bryggers|vaske|teknik/.test(n) ? "bryg" : /walk|garderobe|depot/.test(n) ? "walk" : /entr|forstue|vindfang/.test(n) ? "entre" : "")) || null; }

/**
 * Husets zoner: ét felt pr. rumnavn. Står der flere navne i samme åbne rum (køkken og stue uden væg imellem), deles gulvet midt imellem dem.
 * Et stort alrum deles i køkken, spiseplads og – er der plads – en sofagruppe. → [{ navn, type, felt, hele }]
 */
export function zoner(m) { const ud = [];
  for (const r of rumI(m)) { const B = r.rects?.length ? r.rects : [r.bbox], navne = (m.labels || []).filter((l) => !l.floor && B.some((q) => inde(q, l.x, l.y))); let felter = navne.length ? navne.map((l) => ({ l, q: { ...r.bbox } })) : [];
    for (const a of felter) for (const b of felter) { if (a === b) continue; const dx = b.l.x - a.l.x, dy = b.l.y - a.l.y; if (Math.abs(dx) >= Math.abs(dy)) { const k = (a.l.x + b.l.x) / 2; if (dx > 0) a.q.x1 = Math.min(a.q.x1, k); else a.q.x0 = Math.max(a.q.x0, k); } else { const k = (a.l.y + b.l.y) / 2; if (dy > 0) a.q.y1 = Math.min(a.q.y1, k); else a.q.y0 = Math.max(a.q.y0, k); } }
    for (const { l, q } of felter) { const g = q.x1 - q.x0 > 300 && q.y1 - q.y0 > 300 ? gulvI(r, q, [l.x, l.y]) || gulvI(r, q) : null; if (!g) continue; const T = typeAf(l.text); if (!T) continue; const ld = g.x1 - g.x0 >= g.y1 - g.y0, L = ld ? g.x1 - g.x0 : g.y1 - g.y0, K = ld ? g.y1 - g.y0 : g.x1 - g.x0;
      const del = (a, b) => (ld ? { ...g, x0: Math.round(g.x0 + L * a), x1: Math.round(g.x0 + L * b) } : { ...g, y0: Math.round(g.y0 + L * a), y1: Math.round(g.y0 + L * b) });
      if (T.id === "alrum" && K >= 3000 && L >= 6400) { const tre = L >= 9600 && !(m.labels || []).some((q2) => /stue/i.test(q2.text || "")); const D = tre ? [["koek", 0, 0.36], ["spis", 0.36, 0.62], ["stue", 0.62, 1]] : [["koek", 0, 0.54], ["spis", 0.54, 1]]; for (const [id, a, b] of D) ud.push({ navn: l.text, type: RUM.find((t) => t.id === id), felt: del(a, b), hele: false }); }
      else ud.push({ navn: l.text, type: T, felt: g, hele: felter.length === 1 }); } }
  return ud; }
const iFelt = (m, f) => (m.items || []).filter((t) => t.type !== "trappe" && !t.floor && t.x > f.x0 && t.x < f.x1 && t.y > f.y0 && t.y < f.y1);
/** Opstillinger til en zone: Jarvis' egen liste for rumtypen først, så resten af kategorien, der passer helt. */
function kandidater(m, z, x) { const F = forslag(m, z.felt, z.type.kat, x).filter((q) => q.passer), hele = F.filter((q) => !q.udeladt), forst = z.type.ind.map((id) => hele.find((q) => q.id === id)).filter(Boolean), rest = z.type.id === "wc" || !z.type.ind.length ? [] : hele.filter((q) => !forst.includes(q) && !["k-te", "s-sove", "s-niche", "s-tv", "s-laese", "s-hvile", "s-day", "b-bar", "w-vask", "w-wc", "c-lav", ...(z.type.id === "sove" ? ["r-to", "r-barn"] : [])].includes(q.id)); const L = [...forst, ...rest], ud = L.length ? L : F.slice(0, 1); return ud.length < 3 ? [...ud, ...ud.map((q) => ({ ...q, side: 1 }))] : ud; }   // få muligheder: samme opstilling mod en anden væg er også et forslag

/** Rum uden navn (eller blot "Rum") får et: Jarvis gætter ud fra størrelsen og det, huset mangler. Gange og småkroge lades være. → { m, gaettet: [navne] } */
export function navngiv(m0) { let m = m0; const gaettet = []; const R = rumI(m0).map((r) => ({ r, g: gulvI(r) })).filter(({ r, g }) => g && areal(g) > 2 && Math.min(g.x1 - g.x0, g.y1 - g.y0) >= 1300).sort((a, b) => b.r.area - a.r.area);
  for (const { r, g } of R) { const B = r.rects?.length ? r.rects : [r.bbox], her = (m.labels || []).filter((l) => !l.floor && B.some((q) => inde(q, l.x, l.y))); if (her.some((l) => l.text && !/^rum\s*\d*$/i.test(l.text.trim()))) continue;
    const w = g.x1 - g.x0, d = g.y1 - g.y0, a = areal(g), har = (re) => (m.labels || []).some((l) => re.test(l.text || "")); if (Math.max(w, d) > 3.6 * Math.min(w, d) && Math.min(w, d) < 2200) continue;   // en gang
    const yder = a < 9 && !har(/entr/i) && (m.walls || []).some((q) => q.type !== "int" && !q.floor && (q.openings || []).some((o) => { if (o.type !== "door") return false; const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) || 1; return inde(g, q.x1 + ((q.x2 - q.x1) / L) * o.pos, q.y1 + ((q.y2 - q.y1) / L) * o.pos, 450); }));
    const id = yder ? "entre" : a >= 24 && !har(/køkken|alrum/i) ? "alrum" : gaetRum(m, g), T = RUM.find((t) => t.id === id); if (!T || id === "gang") continue; const v = new Set(her), ens = (m.labels || []).filter((l) => (l.text || "").startsWith(T.navn)).length, navn = ens ? `${T.navn} ${ens + 1}` : T.navn; m = { ...m, labels: [...(m.labels || []).filter((l) => !v.has(l)), { x: Math.round((g.x0 + g.x1) / 2), y: Math.round((g.y0 + g.y1) / 2), text: navn }] }; gaettet.push(navn); }
  return { m, gaettet }; }

/**
 * Indret alle rum. Rum uden navn får et først. variant 0, 1, 2 … giver andre opstillinger. om: også rum, der er møbleret i forvejen (deres møbler byttes ud).
 * → { m, rum: [{ navn, opst }], sprunget: [navne], tekst } eller { fejl }
 */
export function indretHus(ind, { udseende = "hvid", stof = null, variant = 0, om = false, kun = null } = {}) {
  const { m: m0, gaettet } = kun ? { m: ind, gaettet: [] } : navngiv(ind);
  const Z = zoner(m0).filter((z) => !kun || z.navn === kun); if (!Z.length) return { fejl: (m0.labels || []).length ? "Jeg kender ikke rumnavnene. Kald rummene fx Stue, Køkken og Soveværelse." : "Rummene har ingen navne endnu. Lav et rum først, eller giv rummene navne." };
  let m = m0; const rum = [], sprunget = []; const gid = uid();
  for (const [i, z] of Z.entries()) { if (!z.type.ind.length) continue; const staar = iFelt(m0, z.felt); if (staar.length && !om) { sprunget.push(z.navn); continue; } if (staar.length) { const v = new Set(staar.map((t) => t.id)); m = { ...m, items: m.items.filter((t) => !v.has(t.id)) }; }
    const K = kandidater(m, z, { udseende, stof }); if (!K.length) { sprunget.push(z.navn); continue; } const valg = K[variant % K.length], r = udfyld(m, valg.id, z.felt, { udseende, stof, side: valg.side ?? null, gid: `h${gid}${i}` }); if (r.fejl) { sprunget.push(z.navn); continue; } m = r.m; rum.push({ navn: z.navn, opst: r.navn, ids: r.ids }); }
  const navne = [...new Set(rum.map((r) => r.navn))]; if (!navne.length) return { fejl: sprunget.length ? `Rummene er møbleret i forvejen. Sig “indret huset forfra”, hvis møblerne skal byttes ud.` : "Der var ikke plads til noget i de rum, der har navn." };
  return { m, rum, sprunget: [...new Set(sprunget)].filter((n) => !navne.includes(n)), tekst: `${navne.length === 1 ? navne[0] : `${navne.length} rum`} indrettet${navne.length > 1 ? `: ${navne.join(", ")}` : ` med ${rum.map((r) => r.opst.toLowerCase()).join(" og ")}`}.${gaettet.length ? ` Jeg har selv givet ${gaettet.length === 1 ? "et rum" : `${gaettet.length} rum`} navn: ${gaettet.join(", ")}.` : ""}` };
}

// ---------------- Med ord ----------------
const BESTEMT = [["stuen", /stue/i], ["køkkenet", /køkken/i], ["køkken-?alrummet|alrummet", /alrum/i], ["soveværelset", /sove/i], ["badet|badeværelset", /bad/i], ["kontoret", /kontor/i], ["bryggerset", /bryggers/i], ["entr[ée]en", /entr/i], ["spisestuen", /spise/i], ["værelset", /^værelse/i], ["toilettet|wc'et", /wc|toilet/i], ["walk-?in(?:'et|-rummet)?", /walk/i]];
/** Hvilket rum er nævnt? Det fulde navn ("værelse 2") først, derefter bestemt form ("stuen"). */
function rumI2(t, Z) { const navne = [...new Set(Z.map((z) => z.navn))].sort((a, b) => b.length - a.length); for (const n of navne) { const s = n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); if (new RegExp(`(?:i|til|på|for|af|indret|møbl[eé]r)\\s+(?:mit |min |vores )?${s}(?:et|en|t|n)?(?!\\p{L})`, "u").test(t)) return n; }
  for (const [o, r] of BESTEMT) if (new RegExp(`(?<!\\p{L})(?:${o})(?!\\p{L})`, "u").test(t)) { const n = navne.filter((q) => r.test(q)).sort((a, b) => a.length - b.length)[0]; if (n) return n; } return null; }
// Ord, der kun kan betyde en hel opstilling. Enkelte ting ("et skab på 120 cm", "en sofa") klarer komponenterne selv.
const HEL = /u-? ?sofa|hjørnesofa|chaiselong|sovesofa|daybed|modulsofa|lædersalon|salon|hjemmebiograf|biograf|siddeniche|medievæg|læsehjørne|kogeø|halvø|u-? ?køkken|vinkelkøkken|hjørnekøkken|parallelkøkken|tekøkken|udekøkken|spisekøkken|køkken\p{L}* med (?:ø|en ø|højskabe|spiseplads)|walk-? ?in|skabsvæg|reolvæg|langbord|højbord|havelounge|(?:to|fire) (?:sofaer|loungestole|lænestole|arbejdspladser)|seng\p{L}* og skabe/iu;
const RETNING = [[/nordvest/, -1, 1], [/nordøst/, 1, 1], [/sydvest/, -1, -1], [/sydøst/, 1, -1], [/(?<!\p{L})nord/u, 0, 1], [/(?<!\p{L})syd/u, 0, -1], [/(?<!\p{L})øst/u, 1, 0], [/(?<!\p{L})vest/u, -1, 0]];
const svar = (r) => (r.fejl ? { changed: false, tekst: "⚠️ " + r.fejl } : { m: r.m, changed: true, tekst: "✓ " + r.tekst });

/** Lav et rum af ord: "lav et soveværelse på 12 m² mod nordvest", "lav et bad på 2 x 3 m i det nordøstlige hjørne". Lægges i det største åbne rum. */
function rumAfOrd(t, m) { const q = /(?:^|\s)(?:lav|tilføj|byg|sæt|jeg vil have|giv mig)\s+(?:mig\s+)?(?:et|en|1)\s+(?:nyt?\s+)?(?:lille\s+|stort\s+|stor\s+)?(soveværelse|værelse|børneværelse|gæsteværelse|badeværelse|bad|wc|toilet|kontor|bryggers|walk-?in|entré|entre|stue|køkken-alrum|køkken|spisestue|gang)(?!\p{L})/u.exec(t); if (!q) return null;
  const ret = RETNING.find(([r]) => r.test(t)), m2 = /(\d+(?:[.,]\d+)?)\s*(?:m2|m²|kvm|kvadratmeter)/.exec(t), mm = /(\d+(?:[.,]\d+)?)\s*(?:m|meter)?\s*(?:x|×|gange)\s*(\d+(?:[.,]\d+)?)\s*(?:m|meter)(?!²|2)/.exec(t); if (!ret && !m2 && !mm) return null;   // "lav et køkken" alene betyder møblerne
  const T = typeAf(q[1]) || RUM.find((r) => r.id === "vaer"), tal = (s) => +s.replace(",", "."), R = [...rumI(m)].filter((r) => !(m.labels || []).some((l) => /bad|wc|sove|værelse|kontor/i.test(l.text || "") && (r.rects?.length ? r.rects : [r.bbox]).some((b) => inde(b, l.x, l.y)))).sort((a, b) => b.area - a.area)[0];
  const A = m2 ? tal(m2[1]) * 1e6 : T.areal * 1.25e6; let w = mm ? tal(mm[1]) * 1000 : 0, d = mm ? tal(mm[2]) * 1000 : 0; if (!R && !(m.walls || []).length) { w ||= Math.sqrt(A * 1.2); d ||= A / w; return lavRum(m, { x0: 0, y0: 0, x1: w, y1: d }, T.id); }
  if (!R) return { fejl: "Der er ikke noget åbent rum at tage af. Træk selv feltet under ＋ Indsæt → Lav et rum." };
  const g = gulvI(R) || R.bbox, W = g.x1 - g.x0, D = g.y1 - g.y0; if (!w) { w = klem(Math.sqrt(A * 1.15), T.side, W); d = klem(A / w, T.side, D); w = klem(A / d, T.side, W); } w = Math.min(w, W); d = Math.min(d, D); const [, rx, ry] = ret || [0, -1, 1], x0 = rx < 0 ? g.x0 : rx > 0 ? g.x1 - w : (g.x0 + g.x1 - w) / 2, y0 = ry > 0 ? g.y1 - d : ry < 0 ? g.y0 : (g.y0 + g.y1 - d) / 2;
  // Er der sagt et mål, skal det holdes så godt, som husets vægge, døre og vinduer tillader
  const maal = mm ? w * d : m2 ? A : 0, F = (maal ? [700, 250, 0, -400] : [700]).map((slaek) => lavRum(m, { x0, y0, x1: x0 + w, y1: y0 + d }, T.id, { slaek })), G = F.filter((r) => !r.fejl); if (!G.length) return F[0]; const af = (r) => Math.abs(areal(r.felt) * 1e6 - maal); return maal ? G.sort((a, b) => af(a) - af(b))[0] : G[0]; }

/** Udfør sætningen. → { m, changed, tekst } eller null, når den handler om noget andet. */
export function udfoerOmraade(text, m) { const t = ` ${String(text || "").toLowerCase().replace(/[.!?]+(?=\s|$)|["“”]/g, " ").replace(/\s+/g, " ").trim()} `, x = forstaa(t) || {}, farver = { ...(x.udseende ? { udseende: x.udseende } : {}), ...(x.stof !== undefined ? { stof: x.stof } : {}) };
  if (!/\p{L}/u.test(t) || /(?:^|\s)(?:hvad|hvor|hvorfor|hvordan|hvilke[nt]?|er der|kan man)\s/.test(t) && !/kan du/.test(t)) return null;
  const nyt = rumAfOrd(t, m); if (nyt) return svar(nyt); if (!(m.walls || []).length) return null; const Z = zoner(m), rum = rumI2(t, Z);
  // Hele huset – men en navngiven stil ("dansk design", "nordisk") hører til Indretning, som også skifter gulve og vægge
  if (/indret|møbl[eé]r/.test(t) && /hele huset|huset|alle rum|det hele|boligen/.test(t) && !/dansk|nordisk|skandinavisk|klassisk|(?:lys|mørk) stil/.test(t)) return svar(indretHus(m, { ...farver, ...(farver.stof === undefined && UD_STOF(t) !== null ? { stof: UD_STOF(t) } : {}), om: /forfra|igen|(?<!\p{L})om(?!\p{L})|nyt?(?!\p{L})|andet|anderledes/u.test(t) }));
  const Zr = Z.filter((z) => z.navn === rum);
  if (rum && /(?:andet|nyt|nye|flere|anderledes) (?:forslag|opstilling|indretning|møblering)|anderledes/.test(t)) { const nu = new Set(iFelt(m, Zr[0].felt).map((q) => q.omr).filter(Boolean)), K = kandidater(m, Zr[0], farver), T0 = iFelt(m, Zr[0].felt).filter((q) => nu.has(q.omr)).map((q) => q.fam || q.type).sort().join(), i = K.findIndex((q) => q.ting.map((e) => e.fam || e.type).sort().join() === T0); return svar(indretHus(m, { ...farver, kun: rum, om: true, variant: i + 1 })); }
  if (HEL.test(t)) { const id = x.id; if (!id || /\d\s*(?:cm|mm|m|meter)(?!\p{L}|²)/u.test(t)) return null; const o = OPSTILLINGER.find((q) => q.id === id), P = Zr.length ? Zr : Z.filter((z) => z.type.kat === o.kat), S = P.sort((a, b) => areal(b.felt) - areal(a.felt)); if (o.kat === "Terrasse") return null;
    if (!S.length) return svar({ fejl: `Jeg ved ikke, hvor ${o.navn.toLowerCase()} skal stå. Sig hvilket rum, fx “i stuen”.` }); let sidst;
    for (const z of S) { // Det, der står i zonen af samme slags, byttes ud: en ny sofagruppe fjerner den gamle, men lader køkkenet stå
      const samme = /Køkken/.test(o.kat) ? /koek|opvask|komfur|hoejskab|stol/ : /Stue/.test(o.kat) ? /sofa|laenestol|lænestol|puf|loungebord|tvbord|taeppe|gulvlampe|plante|skuffer|reol|ovn/ : /Spise/.test(o.kat) ? /spise|bord|stol|baenk|pendel|taeppe/ : /./, v = new Set(iFelt(m, z.felt).filter((q) => samme.test(`${q.fam || ""} ${q.type}`)).map((q) => q.id)), b = { ...m, items: (m.items || []).filter((q) => !v.has(q.id)) }, r = udfyld(b, id, z.felt, { ...farver, gid: "o" + uid() }); if (!r.fejl) return svar({ ...r, tekst: `${r.navn}${farver.stof !== undefined ? ` i ${STOFFER[farver.stof][0].toLowerCase()}` : farver.udseende ? ` i ${UDSEENDER.find((q) => q.id === farver.udseende).navn.toLowerCase()}` : ""} står i ${z.navn}.` }); sidst = r; }
    return svar({ fejl: `${sidst.fejl.replace(/\.$/, "")} – der er ikke så meget i ${S[0].navn}.` }); }
  // Nyt betræk på det, der står der: "gør sofaen petrol", "stolene i stuen skal være i cognac læder"
  if (x.stof !== undefined && /sofa|stol|møbler|betræk|puf/.test(t) && /gør|skift|ret|skal være|lav|giv|betræk/.test(t)) { const slags = /sofa(?!\p{L}*bord)/u.test(t) ? /sofa/ : /stol/.test(t) ? /stol/ : /puf/.test(t) ? /puf/ : /./, L = (m.items || []).filter((q) => q.p?.stof !== undefined && slags.test(q.fam) && (!Zr.length || Zr.some((z) => inde(z.felt, q.x, q.y)))); if (!L.length) return null; const v = new Set(L.map((q) => q.id)); return { m: { ...m, items: m.items.map((q) => (v.has(q.id) ? { ...q, p: { ...q.p, stof: x.stof } } : q)) }, changed: true, tekst: `✓ ${L.length === 1 ? "Møblet har" : `${L.length} møbler har`} nu betræk i ${STOFFER[x.stof][0].toLowerCase()}.` }; }
  // Et bestemt rum: "indret soveværelset i valnød"
  if (rum && /indret|møbl[eé]r/.test(t) && !/dansk|nordisk|skandinavisk|klassisk|(?:lys|mørk) stil/.test(t)) return svar(indretHus(m, { ...farver, kun: rum, om: true }));
  return null; }
function UD_STOF(t) { const q = /sofa\p{L}* i ([^,]+?)(?= og|,|$)/u.exec(t); const s = q && forstaa(q[1])?.stof; return s === undefined || s === null ? null : s; }
