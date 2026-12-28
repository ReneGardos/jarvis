// 3D-værkstedets regler: printere, materialer, pris og tid, ret en valgt del, huller, skabeloner, bedste vending og lag.
// Rene funktioner (tests/print3d-core.test.js). Modellen er en liste af dele i mm – se form3d.js.
import { checkForm, cleanForm, compile, rotM, tightBounds } from "./form3d.js";
import { colorIn, partsNamed, scaleForm, scaleP, sizeForm } from "./form3d-ord.js";
import { formOf } from "./form3d-lib.js";
import { clean } from "./maal.js";

/** Printere: navn og byggeplads i mm (bredde, dybde, højde). */
export const PRINTERS = {
  bambu: { navn: "Bambu Lab A1 / P1S / X1C", bed: [256, 256, 256], flow: 10 }, a1mini: { navn: "Bambu Lab A1 mini", bed: [180, 180, 180], flow: 9 },
  prusa: { navn: "Prusa MK4", bed: [250, 210, 220], flow: 8 }, prusamini: { navn: "Prusa MINI", bed: [180, 180, 180], flow: 5 },
  ender: { navn: "Creality Ender 3", bed: [220, 220, 250] }, k1: { navn: "Creality K1", bed: [220, 220, 250], flow: 10 }, egen: { navn: "Min egen printer", bed: [220, 220, 250] },
};
/** Materialer: det, man skal vide for at vælge. */
export const MATERIALER = {
  PLA: "Nemmest at printe. Til pynt og ting indendørs – bliver blød ved ca. 55 °C.", PETG: "Stærk og tåler vand. God til køkken, bad og beslag.",
  TPU: "Bøjelig som gummi. Til fødder, covers og pakninger.", ABS: "Tåler varme og slag, men kræver lukket printer og udluftning.",
};
export const LAG = { fin: [0.12, "Fin"], normal: [0.2, "Normal"], hurtig: [0.28, "Hurtig"] };
export const STD = { printer: "bambu", material: "PLA", infill: 15, lag: "normal", pris: 150, bed: [220, 220, 250] };
const n0 = (v, lo, hi, d) => { const x = Number(v); return v !== "" && v != null && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
/** Indstillinger, der altid er gyldige. Ren funktion. */
export function setupOf(s = {}) {
  const printer = PRINTERS[s.printer] ? s.printer : STD.printer, bed = printer === "egen" ? [0, 1, 2].map((i) => n0(s.bed?.[i], 50, 1000, STD.bed[i])) : PRINTERS[printer].bed;
  return { printer, navn: PRINTERS[printer].navn, flow: PRINTERS[printer].flow || 3.2, bed, material: MATERIALER[s.material] ? s.material : STD.material, infill: n0(s.infill, 0, 100, STD.infill), lag: LAG[s.lag] ? s.lag : STD.lag, mm: LAG[LAG[s.lag] ? s.lag : STD.lag][0], pris: n0(s.pris, 1, 5000, STD.pris) };
}

const dk = (v, d = 1) => String(+Number(v).toFixed(d)).replace(".", ",");
export const mm = (v) => (v >= 100 ? `${dk(v / 10)} cm` : `${dk(v, v < 10 ? 1 : 0)} mm`);
export const tidT = (min) => (min < 60 ? `${Math.max(5, Math.round(min / 5) * 5)} min` : `${Math.floor(Math.round(min / 10) * 10 / 60)} t${Math.round(min / 10) * 10 % 60 ? ` ${Math.round(min / 10) * 10 % 60} min` : ""}`);
/** Passer den på pladen (evt. drejet en kvart omgang)? Ren funktion. */
export const passer = (size, bed) => size[2] <= bed[2] && (size[0] <= bed[0] && size[1] <= bed[1] || size[1] <= bed[0] && size[0] <= bed[1]);
const VAEG = 0.84, TAET = { PLA: 1.24, PETG: 1.27, TPU: 1.21, ABS: 1.04 };
/** Regn lagene igennem: to vægge hele vejen rundt, tæt bund og top, og fyld resten → { gram, minutes, vaeg, fyld, tæt } i cm³. Ren funktion. */
export function skiv(m, S) {
  const { pos, tri, size } = m, n = Math.max(1, Math.min(160, Math.round(size[2] / S.mm))), dz = size[2] / n, O = new Float64Array(n), A = new Float64Array(n); let flad = 0;
  for (let i = 0; i < tri.length; i += 3) {
    const p = [tri[i] * 3, tri[i + 1] * 3, tri[i + 2] * 3], z = p.map((q) => pos[q + 2]), lo = Math.min(...z), hi = Math.max(...z), ux = pos[p[1]] - pos[p[0]], uy = pos[p[1] + 1] - pos[p[0] + 1], uz = z[1] - z[0], wx = pos[p[2]] - pos[p[0]], wy = pos[p[2] + 1] - pos[p[0] + 1], wz = z[2] - z[0], nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz); if (!l) continue; if (Math.abs(nz) / l > 0.6) flad += Math.abs(nz) / 2; const q = Math.hypot(nx, ny); if (!q) continue;
    for (let k = Math.max(0, Math.ceil(lo / dz - 0.5)); k < n && (k + 0.5) * dz < hi; k++) { const h = (k + 0.5) * dz, e = []; for (let j = 0; j < 3; j++) { const a = p[j], b = p[(j + 1) % 3], za = z[j] - h, zb = z[(j + 1) % 3] - h; if (za < 0 === zb < 0) continue; const t = za / (za - zb); e.push(pos[a] + (pos[b] - pos[a]) * t, pos[a + 1] + (pos[b + 1] - pos[a + 1]) * t); } if (e.length < 4) continue; const L = Math.hypot(e[2] - e[0], e[3] - e[1]); O[k] += L; A[k] += (((e[0] + e[2]) * nx + (e[1] + e[3]) * ny) / (4 * q)) * L; }
  }
  let v = 0, r = 0; for (let k = 0; k < n; k++) { const a = Math.max(0, A[k]), w = Math.min(a, O[k] * VAEG); v += w * dz; r += (a - w) * dz; } const t = Math.min(r, flad * Math.min(1, S.mm * 5)), f = (r - t) * (S.infill / 100), mm3 = v + t + f, lag = Math.max(1, size[2] / S.mm);
  return { gram: (mm3 / 1000) * TAET[S.material], minutes: (mm3 / (S.flow * (S.mm / 0.2) ** 0.35) + lag * (S.flow > 6 ? 1.6 : 3)) / 60 + 6, vaeg: v / 1000, tæt: t / 1000, fyld: f / 1000 };
}
/** Fyldet i ét lag som streger, skiftevis hver sin vej. L = lagStreger. Ren funktion. */
export function fyldStreger(L, infill, nr = 0, max = 160) {
  if (!L.length || infill <= 0) return []; const c = Math.SQRT1_2, s = nr % 2 ? -c : c, P = new Float64Array(L.length); let lo = Infinity, hi = -Infinity; for (let i = 0; i < L.length; i += 2) { P[i] = L[i] * c + L[i + 1] * s; P[i + 1] = -L[i] * s + L[i + 1] * c; if (P[i + 1] < lo) lo = P[i + 1]; if (P[i + 1] > hi) hi = P[i + 1]; } const d = Math.max(0.42 / (infill / 100), (hi - lo) / max), y0 = Math.ceil(lo / d) * d + 1e-4, R = Array.from({ length: Math.max(0, Math.floor((hi - y0) / d) + 1) }, () => []);
  for (let i = 0; i < P.length; i += 4) { const [ax, ay, bx, by] = [P[i], P[i + 1], P[i + 2], P[i + 3]], a = Math.max(0, Math.ceil((Math.min(ay, by) - y0) / d)), b = Math.min(R.length - 1, Math.floor((Math.max(ay, by) - y0) / d)); for (let k = a; k <= b; k++) { const y = y0 + k * d; if (ay < y !== by < y) R[k].push(ax + ((bx - ax) * (y - ay)) / (by - ay)); } }
  const ud = []; R.forEach((X, k) => { X.sort((a, b) => a - b); const y = y0 + k * d; for (let i = 0; i + 1 < X.length; i += 2) { const a = X[i] + 0.6, b = X[i + 1] - 0.6; if (b > a) ud.push(a * c - y * s, a * s + y * c, b * c - y * s, b * s + y * c); } }); return ud;
}
/** Alt om printet: mål, vægt, tid, pris og problemer med en løsning, der kan trykkes på. Ren funktion. */
export function printInfo(m, setup, spec = {}) {
  const S = setupOf(setup), c = checkForm(m, { material: S.material, infill: S.infill / 100, bed: Infinity }), sk = skiv(m, S), gram = Math.max(1, Math.round(sk.gram)), minutes = Math.max(5, Math.round(sk.minutes)), kr = (gram / 1000) * S.pris, fits = passer(c.size, S.bed), P = [];
  const add = (slem, titel, hvad, fix = null, fix2 = null) => P.push({ slem, titel, hvad, fix, fix2 });
  if (!fits) add(2, "For stor til printeren", `${c.size.map(mm).join(" × ")}. Der er plads til ${S.bed.map((v) => dk(v / 10)).join(" × ")} cm.`, ["passer", "Gør den mindre"], ["del", "Del den i to"]);
  if (c.pieces > Math.max(1, spec.pieces || 1)) add(2, `${c.pieces} løse stykker`, "De hænger ikke sammen og falder fra hinanden.", spec.parts ? ["saml", "Saml dem"] : null);
  if (c.open) add(1, "Nettet har små huller", "De fleste programmer retter det selv, når filen åbnes.");
  if (!c.stands) add(2, "Kan vælte", "Den rører pladen for lidt eller er for tung i den ene side.", spec.parts ? ["fod", "Sæt en fod på"] : null);
  else if (c.brim) add(1, "Høj og smal", "Slå kant (brim) til i printprogrammet, så den bliver siddende.");
  if (c.support && (spec.parts || []).some((p) => p.type === "gevind" || p.gitter === "gyroid")) c.support = false;   // gevind og gyroid bærer sig selv
  if (spec.led) { c.support = false; add(1, "Print den uden støtte i leddene", "Støtte inde i leddene gør dem stive. Slå støtte fra, eller vælg støtte kun fra pladen. Vrik leddene løse, når den er kold."); }
  if (c.support) add(1, "Skal bruge støtte", "Noget hænger frit i luften. Se det med rødt.", spec.parts ? ["vend", "Prøv at vende den"] : null);
  if (spec.tynd?.areal > 15 && spec.tynd.del > 0.015) add(1, "Tynde vægge", "Nogle steder er væggen under 0,8 mm og kan forsvinde i printet. Se det med lilla.", spec.parts ? ["tykkere", "Gør den større"] : null);
  return { ...c, gram, sk, fits, minutes, kr, S, lag: Math.max(1, Math.round(c.size[2] / S.mm)), problemer: P, klar: !P.some((p) => p.slem > 1) };
}
export const krT = (kr) => `${dk(kr, kr < 10 ? 1 : 0)} kr.`;

// ---------- Spørgsmål, der kan besvares uden AI ----------
/** Er det et spørgsmål (og ikke noget, der skal laves)? Ren funktion. */
export const erSpoerg = (text) => { const t = clean(text); if (/^(?:kan|vil|må) (?:du|jeg|vi) (?:ikke )?(?:godt )?(?:lige )?(?:lave|gøre|sætte|flytte|fjerne|tilføje|bygge|farve|dreje|vende|skrive|få)/.test(t)) return false; return /\?\s*$/.test(String(text)) || /^(?:hvad|hvor|hvilke|hvilken|hvilket|hvordan|hvorfor|hvornår|hvem|er |kan den|kan det|kan man|tåler|holder den|passer den|skal den have|skal jeg|bør |forklar|fortæl)/.test(t); };
/** Mål, vægt, tid og pris svares med det samme. Ren funktion. */
export function svarSelv(text, info) {
  const t = clean(text); if (!info || !erSpoerg(text)) return ""; const S = info.S;
  if (/kost|pris|billig|dyr/.test(t)) return `Filamentet koster ca. ${krT(info.kr)}: ${info.gram} g ${S.material} til ${dk(S.pris, 0)} kr. pr. kg.`;
  if (/lang tid|hvor længe|printtid|hvornår er den/.test(t)) return `Ca. ${tidT(info.minutes)} på en almindelig printer med ${dk(S.mm, 2)} mm lag og ${S.infill} % fyld. Dit printprogram viser den præcise tid.`;
  if (/vej(?:er|e)|tung|gram|hvor meget filament/.test(t)) return `Ca. ${info.gram} g i ${S.material} med ${S.infill} % fyld.`;
  if (/hvor (?:stor|høj|bred|dyb|lang|lille)|hvilke mål|hvad er målene/.test(t)) return `${info.size.map(mm).join(" bred × ").replace(/ bred × ([^×]*)$/, " dyb × $1")} høj.`;
  if (/passer den (?:på|til|i) (?:min |en |mit )?(?:print|plade)|plads til den|for stor/.test(t)) return info.fits ? `Ja, den passer på ${S.navn}.` : `Nej. Den er ${info.size.map(mm).join(" × ")}, og der er plads til ${S.bed.map(mm).join(" × ")}. Skriv “gør den mindre”, eller vælg en større printer under Print.`;
  if (/støtte|support/.test(t)) return info.support ? "Ja, noget hænger frit i luften. Slå støtte til i printprogrammet, eller prøv at vende den under Print." : "Nej, den kan printes uden støtte.";
  if (/klar til (?:at )?print|kan (?:den|det) printes/.test(t)) return info.klar ? `Ja. ${info.problemer.length ? info.problemer.map((p) => p.titel.toLowerCase()).join(", ").replace(/^./, (x) => x.toUpperCase()) + "." : "Jeg fandt ingen problemer."}` : `Ikke helt: ${info.problemer.filter((p) => p.slem > 1).map((p) => p.titel.toLowerCase()).join(" og ")}. Du kan rette det under Print.`;
  return "";
}

// ---------- Ret en bestemt del ----------
const V = (a, b) => a.map((v, i) => +(v + b[i]).toFixed(3));
/** Flyt en del. Ren funktion. */
export const flyt = (p, v) => (p.type === "pill" && !p.at ? { ...p, a: V(p.a, v), b: V(p.b, v) } : { ...p, at: V(p.at || [0, 0, 0], v) });
const paa = (spec, ids, f) => ({ ...spec, live: undefined, parts: spec.parts.map((p, i) => (ids.includes(i) ? f(p, i) : p)) });
/** Delens egen kasse, før spejling og kopier. Ren funktion. */
export function delKasse(p) { const B = compile({ parts: [{ ...p, cut: undefined, mirror: undefined, copies: undefined, row: undefined, overflade: undefined, o: undefined }] }); return B.length ? tightBounds(B) : { lo: p.at || [0, 0, 0], hi: p.at || [0, 0, 0], size: [0, 0, 0] }; }
const ren = (p, f) => { const q = cleanForm([{ ...p, ...f }])[0]; return q ? { ...q, ...(p.auto ? { auto: true } : {}) } : p; };
/** De mål, der kan ændres på en del: [{ k, navn, v, min, max }]. Ren funktion. */
export function delMaal(p) {
  const F = (k, navn, v, min = 0.4, max = 300) => ({ k, navn, v: +v.toFixed(1), min, max }), out = [];
  if (p.type === "box" || p.type === "ball") out.push(F("size.0", "Bredde", p.size[0]), F("size.1", "Dybde", p.size[1]), F("size.2", "Højde", p.size[2])); if (p.type === "box") out.push(F("r", "Runde kanter", p.r || 0, 0, +(Math.min(...p.size) / 2).toFixed(1)));
  if (p.type === "cyl") out.push(F("d", "Diameter i bunden", p.r * 2, 0), F("d2", "Diameter i toppen", p.r2 * 2, 0), F("h", "Længde", p.h));
  if (p.type === "ring") out.push(F("D", "Diameter", p.R * 2, 1.2), F("d", "Tykkelse", p.r * 2, 0.6, 100)); if (p.type === "pill" || p.type === "tube") out.push(F("d", "Tykkelse, start", p.r * 2, 0.6, 200), F("d2", "Tykkelse, slut", p.r2 * 2, 0.4, 200));
  if (p.type === "net") out.push(F("size.0", "Bredde", p.size[0], 0.4, 2000), F("size.1", "Dybde", p.size[1], 0.4, 2000), F("size.2", "Højde", p.size[2], 0.4, 2000)); if (p.type === "gevind") out.push(F("d", "Diameter", p.r * 2, 2), F("h", "Længde", p.h), { ...F("pitch", "Stigning", p.pitch, 0.4, 20), v: p.pitch }); if (p.gitter) out.push(F("celle", "Mønster", p.celle, 3, 80), F("vaeg", "Gittertykkelse", p.vaeg, 0.8, 12));
  if (p.taper) out.push({ ...F("taper", "Bredde foroven, gange", p.taper, 0.05, 3), v: p.taper }); if (p.egg) out.push({ ...F("egg", "Ægform", p.egg, -0.7, 0.7), v: p.egg }); if (p.tegning) out.push(F("tegnstr", "Tegningens størrelse", p.tegnstr, 1, 200)); if (p.overflade) out.push(F("dybde", "Mønsterets dybde", p.dybde, 0.2, 8), F("moenster", "Mønsterets størrelse", p.moenster, 1, 80));
  if (p.type === "plate") out.push(F("h", "Tykkelse", p.h)); if (p.type === "text") out.push(F("s", "Højde på bogstaver", p.size, 2, 200), F("h", "Tykkelse", p.h, 0.4, 100));
  return out;
}
/** Sæt ét mål på en del. Ren funktion. */
export function saetMaal(p, k, v) {
  v = Number(v); if (!Number.isFinite(v)) return p; const m = /^size\.(\d)$/.exec(k);
  return ren(p, m ? { size: p.size.map((x, i) => (i === +m[1] ? v : x)) } : k === "d" ? { r: v / 2 } : k === "d2" ? { r2: v / 2 } : k === "D" ? { R: v / 2 } : k === "s" ? { size: v } : { [k]: v });
}
/** Gør en del k gange større om sin egen midte. Ren funktion. */
export function skalerDel(p, k) {
  const q = scaleP(p, k), b0 = delKasse(p), b1 = delKasse(q), v = [0, 1, 2].map((i) => (b0.lo[i] + b0.hi[i] - b1.lo[i] - b1.hi[i]) / 2); return ren(flyt(q, v), {});
}
const RETN = [[/til højre|mod højre/, [1, 0, 0], "til højre"], [/til venstre|mod venstre/, [-1, 0, 0], "til venstre"], [/bagud|tilbage|længere ind|bagover/, [0, 1, 0], "bagud"], [/fremad|frem(?!\p{L})|forover|længere ud/u, [0, -1, 0], "frem"], [/(?<!\p{L})op(?:ad)?(?!\p{L})|højere op/u, [0, 0, 1], "op"], [/(?<!\p{L})ned(?:ad)?(?!\p{L})|længere ned/u, [0, 0, -1], "ned"]];
const talMm = (t) => { const m = /(\d+(?:\.\d+)?) ?(mm|millimeter|cm|centimeter)?(?! ?(?:grader|°|%|procent))/.exec(t); return m ? m[1] * (/^c/.test(m[2] || "") ? 10 : 1) : null; };
const navnPaa = (spec, ids) => { const s = [...new Set(ids.map((i) => spec.parts[i]?.name || "delen"))].join(" og "); return s[0].toUpperCase() + s.slice(1); };
/** Hvilke dele tales der om? Et navn i sætningen går forud for den del, man har trykket på. Ren funktion. */
export function delene(spec, t, valgt = []) {
  for (const w of t.split(" ")) if (w.length > 2 && !/^(?:den|det|flyt|drej|gør|lav|lidt|mere|til|mod|kopier|kopiér|spejl|hele|modellen|figuren)$/.test(w)) { const ids = partsNamed(spec, w); if (ids.length) return ids; }
  return /(?:^| )(?:hele|modellen|figuren|alt)(?: |$)/.test(t) ? [] : valgt.filter((i) => spec.parts[i]);
}
/** Ret den valgte (eller nævnte) del uden AI → { spec, tekst, valgt } eller null. Ren funktion. */
export function retDel(spec, text, valgt = []) {
  if (!spec?.parts?.length) return null; const t = clean(text).replace(/^(?:og |så |kan du |vil du |prøv at |nu )+/, "").replace(/(?<=\p{L})’s/gu, ""), ids = delene(spec, t, valgt); if (!ids.length) return null;
  const nævnt = !valgt.length || ids.some((i) => !valgt.includes(i)), N = navnPaa(spec, ids), done = (s, tekst, v = ids) => ({ spec: s, tekst, valgt: v }); let m;
  if (/^(?:flyt|ryk|skub|løft|sænk|træk)(?: |$)/.test(t)) { const r = RETN.find(([re]) => re.test(t)) || (/^løft/.test(t) ? RETN[4] : /^sænk/.test(t) ? RETN[5] : null); if (!r) return null; const v = talMm(t) ?? (/lidt/.test(t) ? 2 : /meget/.test(t) ? 15 : 5); return done(paa(spec, ids, (p) => flyt(p, r[1].map((x) => x * v))), `${N}: ${dk(v)} mm ${r[2]}`); }
  if ((m = /^(?:drej|rotér|roter|vip|vend)(?: |$)/.exec(t)) && (/\d+ ?(?:grader|°)/.test(t) || valgt.length)) { const g = +(/(-?\d+(?:\.\d+)?) ?(?:grader|°)/.exec(t)?.[1] ?? 90), ax = /vip|forover|bagover|frem|tilbage/.test(t) ? 0 : /til siden|sidelæns/.test(t) ? 1 : 2; return done(paa(spec, ids, (p) => { const b = delKasse(p), r = [...(p.rot || [0, 0, 0])]; r[ax] = (r[ax] + g) % 360; const q = ren(p, { rot: r }), c = delKasse(q); return flyt(q, [0, 1, 2].map((i) => (b.lo[i] + b.hi[i] - c.lo[i] - c.hi[i]) / 2)); }), `${N}: drejet ${dk(g, 0)}°`); }
  if (/^(?:kopier|kopiér|duplikér|dupliker|lav en (?:kopi|til)|en til|én til)(?: |$)/.test(t)) return kopier(spec, ids);
  if (/^(?:spejl|spejlvend)|på begge sider|(?:også )?på den anden side/.test(t)) return done(paa(spec, ids, (p) => ({ ...p, mirror: "x" })), `${N}: også på den anden side`);
  if (nævnt) return null;                                            // farve, størrelse og fjern med navn klarer editForm
  const egen = /^(?:gør|lav|farv|mal|den|det|delen|fjern|slet|væk|større|mindre|\d)/.test(t) && !/(?:^| )(?:hul|fod|sokkel|øsken|tekst)(?: |$)/.test(t);
  if (/^(?:fjern|slet|tag|væk)(?: (?:den|det|delen|denne|dette))?(?: (?:væk|igen|her))*$/.test(t)) return ids.length < spec.parts.length ? done({ ...spec, parts: spec.parts.filter((_, i) => !ids.includes(i)) }, `Fjernet: ${N.toLowerCase()}`, []) : null;
  const c = colorIn(t); if (egen && c) return done(paa(spec, ids, (p) => ({ ...p, color: c.farve })), `${N}: ${c.navn}`);
  if ((m = /(\d+(?:\.\d+)?) ?(?:%|procent) (større|mindre)/.exec(t))) return done(paa(spec, ids, (p) => skalerDel(p, 1 + (m[2] === "større" ? 1 : -1) * Math.min(90, +m[1]) / 100)), `${N}: ${m[1]} % ${m[2]}`);
  if ((m = /(\d+(?:\.\d+)?) ?(mm|millimeter|cm|centimeter)? (høj|bred|dyb|lang|tyk)t?(?: |$)/.exec(t)) && egen) { const v = m[1] * (/^c/.test(m[2] || "") ? 10 : 1), i = m[3] === "høj" ? 2 : m[3] === "dyb" ? 1 : 0; return done(paa(spec, ids, (p) => { if (p.size && Array.isArray(p.size) && !p.rot) return ren(p, { size: p.size.map((x, k) => (k === i ? v : x)) }); const b = delKasse(p).size, x = m[3] === "lang" ? Math.max(...b) : m[3] === "tyk" ? Math.min(...b) : b[i]; return x ? skalerDel(p, v / x) : p; }), `${N}: ${mm(v)} ${m[3]}`); }
  if (egen && (m = /(større|mindre|længere|kortere|tykkere|tyndere|højere|lavere|bredere|smallere|dybere)/.exec(t))) { const k0 = /lidt/.test(t) ? 1.1 : /meget|dobbelt/.test(t) ? 1.6 : 1.25, k = /mindre|kort|tynd|lav|smal/.test(m[1]) ? 1 / k0 : k0, ax = /høj|lav/.test(m[1]) ? 2 : /bred|smal/.test(m[1]) ? 0 : /dyb/.test(m[1]) ? 1 : -1; return done(paa(spec, ids, (p) => (ax >= 0 && Array.isArray(p.size) ? ren(p, { size: p.size.map((x, i) => (i === ax ? x * k : x)) }) : ax === 2 && p.h && !p.rot ? ren(p, { h: p.h * k }) : /tyk|tynd/.test(m[1]) && ["pill", "tube", "ring"].includes(p.type) ? ren(p, { r: p.r * k, ...(p.r2 != null ? { r2: p.r2 * k } : {}) }) : skalerDel(p, k))), `${N}: ${m[1]}`); }
  if (/rund(?:e|ere)? (?:kanterne|kanter|hjørner|hjørnerne|den|det)|afrund|blødere kanter/.test(t)) { const v = talMm(t) ?? 3; return done(paa(spec, ids, (p) => (p.type === "box" ? ren(p, { r: v }) : p.type === "cyl" ? ren(p, { edge: v }) : p.type === "plate" ? ren(p, { r: v }) : p)), `${N}: runde kanter`); }
  if (/^(?:gør|lav|hul) (?:den|det|delen)?.*(?:hul indeni|hul indvendig|hult)|^hul (?:den|det) ud/.test(t)) return done(paa(spec, ids, (p) => ren(p, { hollow: talMm(t) ?? 2 })), `${N}: hul indeni`);
  return null;
}
/** "gør den til gitter", "lav bikube i pladen", "fjern gitteret" → { spec, tekst, valgt } eller null. Ren funktion. */
export function lavGitter(spec, text, valgt = []) {
  const t = clean(text); if (!spec?.parts?.length || !/gitter|bikube|honeycomb|gyroid|svampestruktur/.test(t) || /^(?:hvad|hvorfor|er )/.test(t)) return null; const væk = /^(?:fjern|slet|uden|ikke)|massiv/.test(t), kan = (p) => !p.cut && p.type !== "text", nævnt = delene(spec, t.replace(/gitter\p{L}*/gu, ""), valgt); let ids = nævnt.filter((i) => kan(spec.parts[i])); if (!ids.length) { const v = spec.parts.map((p, i) => [kan(p) ? delKasse(p).size.reduce((a, b) => a * b, 1) : -1, i]).sort((a, b) => b[0] - a[0]); ids = væk ? v.map(([, i]) => i) : [v[0][1]]; }
  if (væk) return { spec: paa(spec, ids, (p) => { const { gitter, celle, vaeg, ...r } = p; return r; }), tekst: "Gitteret er væk", valgt }; const slags = /bikube|honeycomb/.test(t) || !/gyroid/.test(t) && Math.min(...delKasse(spec.parts[ids[0]]).size) < 7 ? "hex" : "gyroid", M = talMm(t), stor = Math.max(...delKasse(spec.parts[ids[0]]).size); return { spec: paa(spec, ids, (p) => ren(p, { gitter: slags, celle: M || Math.max(6, Math.min(24, Math.round(stor / 7))), vaeg: Math.max(1.6, stor / 70), hollow: undefined })), tekst: `${navnPaa(spec, ids)}: ${slags === "hex" ? "bikube" : "let gitter"}`, valgt };
}
const glatte = new WeakMap();
/** Samme model uden overflademønstre – til den hurtige visning og til at tjekke, om delene hænger sammen. */
export const glat = (spec) => { if (!spec?.parts?.some((p) => p.overflade)) return spec; if (!glatte.has(spec)) glatte.set(spec, { ...spec, parts: spec.parts.map(({ overflade, dybde, moenster, ...p }) => p) }); return glatte.get(spec); };
const FLADEORD = [["pels", /pels|uld(?:en)?(?!\p{L})/u], ["skæl", /skæl/], ["fjer", /fjer(?!n)/], ["strik", /strik/], ["mursten", /mursten/], ["tagsten", /tagsten|tegl/], ["bark", /bark/], ["brædder", /brædde|planke/], ["flet", /flet|kurve/], ["prikker", /prikke|nopre/], ["riller", /riller|rillet/], ["ringe", /ringmønster/], ["ternet", /tern|flise/], ["læder", /læder/], ["klippe", /klippe/], ["træ", /træ/], ["sten", /sten|brosten/], ["ru", /(?:^| )ru(?: |$)/]];
/** "giv kroppen pels", "murstensmønster på pladen", "glat overflade" → { spec, tekst, valgt } eller null. Ren funktion. */
export function lavOverflade(spec, text, valgt = []) {
  const t = clean(text), ord = /mønster|struktur|overflade|tekstur/.test(t); if (!spec?.parts?.length || !/^(?:kan du |og |så )*(?:giv|lav|sæt|gør|fjern|læg|skift|\p{L}+(?:mønster|struktur)|glat)/u.test(t)) return null; const glatT = /^(?:fjern|glat)|(?:^| )glat(?:te)? overflade/.test(t) && ord, f = FLADEORD.find(([n, re]) => re.test(t) && (ord || /^(?:pels|skæl|fjer|strik|bark|ru)$/.test(n))); if (!glatT && !f) return null; if (!ord && !/^(?:kan du )?(?:giv|gør)/.test(t)) return null;
  const kan = (p) => !p.cut && !["text", "gevind"].includes(p.type), u = t.replace(/\p{L}*(?:mønster|struktur|overflade|tekstur)\p{L}*/gu, "").replace(f?.[1] || /$^/, ""); let ids = delene(spec, u, valgt).filter((i) => kan(spec.parts[i])); if (!ids.length) { const v = spec.parts.map((p, i) => [kan(p) ? delKasse(p).size.reduce((a, b) => a * b, 1) : -1, i]).sort((a, b) => b[0] - a[0]); ids = v.filter(([x]) => x > 0 && (glatT || x > v[0][0] * 0.2)).map(([, i]) => i); } if (!ids.length) return null;
  if (glatT) return { spec: paa(spec, ids, ({ overflade, dybde, moenster, ...p }) => p), tekst: `${navnPaa(spec, ids)}: glat igen`, valgt }; const tal = talMm(t); return { spec: paa(spec, ids, (p) => saetFlade(p, f[0], tal)), tekst: `${navnPaa(spec, ids)}: ${f[0]}`, valgt };
}
/** "giv den sorte striber", "lav pletter på kroppen", "fjern striberne" → { spec, tekst, valgt } eller null. Ren funktion. */
export function lavTegning(spec, text, valgt = []) {
  const t = clean(text), f = [["leopard", /leopard(?:pletter|mønster)?/], ["giraf", /girafmønster|girafpletter/], ["striber", /strib/], ["prikker", /prikke/], ["pletter", /plet/], ["melering", /meler|spættet/]].find(([, re]) => re.test(t)); if (!spec?.parts?.length || !f || !/^(?:kan du |og |så )*(?:giv|lav|sæt|gør|mal|fjern)/.test(t)) return null; const kan = (p) => !p.cut && p.type !== "text", rest = t.replace(/\p{L}*(?:leopard|giraf|strib|prikke|plet|meler|spættet)\p{L}*/gu, ""), v = spec.parts.map((p, i) => [kan(p) ? delKasse(p).size.reduce((a, b) => a * b, 1) : -1, i]).sort((a, b) => b[0] - a[0]); let ids = delene(spec, rest, valgt).filter((i) => kan(spec.parts[i]));
  if (!ids.length) { const c = spec.parts[v[0][1]]?.color; ids = spec.parts.map((p, i) => i).filter((i) => kan(spec.parts[i]) && spec.parts[i].color === c); } if (!ids.length) return null; if (/^fjern/.test(t)) return { spec: paa(spec, ids, (p) => saetTegning(p, "")), tekst: `${navnPaa(spec, ids)}: ensfarvet igen`, valgt };
  const s = Math.max(...delKasse(spec.parts[ids[0]]).size), farve2 = colorIn(rest)?.farve || "#1d1b1a"; return { spec: paa(spec, ids, (p) => saetTegning({ ...p, tegnz: undefined }, f[0], farve2, talMm(t) || +Math.max(3, s / (f[0] === "pletter" ? 5 : 8)).toFixed(1))), tekst: `${ids.length > 3 ? "Hele kroppen" : navnPaa(spec, ids)}: ${f[0]}`, valgt };
}
/** En farvetegning (striber, pletter …) i en størrelse, der passer til delen; tom fjerner den. Ren funktion. */
export function saetTegning(p, navn, farve2 = "", str = 0) { if (!navn) { const { tegning, farve2: _, tegnstr, tegnz, tegnakse, ...r } = p; return r; } const s = Math.max(...delKasse(p).size); return ren(p, { tegning: navn, farve2: farve2 || p.farve2 || "#1d1b1a", tegnstr: str || p.tegnstr || +Math.max(3, s / (navn === "pletter" ? 5 : 8)).toFixed(1) }); }
/** En overflade i en størrelse, der passer til delen. Ren funktion. */
export function saetFlade(p, navn, moenster = 0) { if (!navn) { const { overflade, dybde, moenster: _, ...r } = p; return r; } const s = delKasse(p).size.filter((v) => v > 0).sort((a, b) => a - b), m = moenster || Math.max(2.5, Math.min(24, s[s.length - 1] / (navn === "pels" ? 7 : 9))); return ren(p, { overflade: navn, moenster: +m.toFixed(1), dybde: +Math.max(0.35, Math.min(2.4, m * (navn === "pels" ? 0.22 : 0.15), s[0] * 0.16)).toFixed(2) }); }
/** Vil brugeren have flere detaljer på det, der er? Ren funktion. */
export const merDetalje = (text) => /^(?:kan du )?(?:gør|gøre|lav|lave) (?:den|det|modellen|figuren) (?:meget |endnu |lidt )?(?:mere )?(?:detaljeret|avanceret|naturtro|realistisk|ægte|virkelig)|^(?:endnu )?(?:flere|mere) detaljer|^(?:mere|endnu mere) (?:detaljeret|avanceret|naturtro)|^finpuds/.test(clean(text));
/** Detaljer område for område: oppe, midt på, nede og til sidst det hele. → [{ navn, ids, fra, til, note }]. Ren funktion. */
export function omgange(spec) {
  const K = spec.parts.map((p) => delKasse(p)), lo = Math.min(...K.map((b) => b.lo[2])), h = Math.max(...K.map((b) => b.hi[2])) - lo || 1, i = (a, b) => K.map((k, n) => [n, ((k.lo[2] + k.hi[2]) / 2 - lo) / h, k.size.reduce((x, y) => x * y, 1)]).filter(([, z]) => z >= a && z <= b).sort((x, y) => y[2] - x[2]).map(([n]) => n), alle = K.map((k, n) => [n, k.size.reduce((x, y) => x * y, 1)]).sort((x, y) => y[1] - x[1]).map(([n]) => n);
  const N = (hvor) => `Arbejd KUN med ${hvor}. Billederne viser netop det område tæt på. Ret det, der ser forkert eller for enkelt ud, og tilføj 6-14 små, ægte detaljer, som tingen har i virkeligheden: kanter, folder, samlinger, bolte, poter, øjenbryn, lister. Hver detalje skal røre en del, der findes, og være mindst 1 mm. Brug row, copies, mirror, radii og egg. Lav ikke det, der allerede er der, igen.`;
  return [{ navn: "toppen", ids: i(0.6, 1), fra: 0.55, til: 1, note: N("den øverste del") }, { navn: "midten", ids: i(0.28, 0.65), fra: 0.25, til: 0.68, note: N("den midterste del") }, { navn: "bunden", ids: i(0, 0.32), fra: 0, til: 0.35, note: N("den nederste del") }, { navn: "overfladerne", ids: alle, fra: 0, til: 1, note: "Se på hele modellen. Giv de store dele den overflade, de har i virkeligheden (\"overflade\", \"dybde\", \"moenster\"), hvor det gør den mere ægte – ikke på alt. Blød overgangene mellem kropsdele med \"blend\", rund skarpe kanter med \"r\", og ret farver og proportioner, der er ved siden af. Få nye dele." }].filter((o) => o.ids.length);
}
/** Er en ny udgave en forbedring, eller gik noget i stykker? a, b = checkForm før og efter. Ren funktion. */
export const holder = (a, b, na, nb) => !!b && b.pieces <= Math.max(1, a.pieces) && !b.open && nb >= na * 0.7 && b.size.every((v, i) => v < a.size[i] * 1.35 + 6 && v > a.size[i] * 0.7 - 2);
/** Et strøg med fingeren (mm på pladen) → en del, der smelter sammen med modellen eller graver i den. Ren funktion. */
export function stroeg(spec, shift, P, { r = 4, grav = false, spejl = false, farve = "" } = {}) {
  const s = spec.s || [1, 1, 1], til = (q) => { const w = q.map((v, i) => v + shift[i]), u = spec.turn ? drejTilbage(spec.turn, w) : w; return u.map((v, i) => +(v / s[i]).toFixed(2)); }, n = Math.min(36, P.length), L = Array.from({ length: n }, (_, i) => til(P[Math.round((i * (P.length - 1)) / Math.max(1, n - 1))])); if (!L.length) return null; if (L.length === 1) L.push(L[0].map((v, i) => +(v + (i === 2 ? 0.05 : 0)).toFixed(2))); const R = r / Math.cbrt(s[0] * s[1] * s[2]);
  return cleanForm([{ type: "tube", name: grav ? "gravet" : "formet", points: L, r: R, r2: R, blend: R * 0.9, ...(grav ? { cut: true } : { color: farve }), ...(spejl ? { mirror: "x" } : {}) }])[0];
}
/** "print 4 stk", "læg 6 kopier på pladen" → antal eller 0. Ren funktion. */
export const antalI = (text) => { const m = /^(?:print|lav|læg|giv mig|jeg skal (?:bruge|have))? ?(\d{1,3}|to|tre|fire|fem|seks|otte|ti) (?:stk|styk|stykker|ens|kopier|eksemplarer)(?: |$)/.exec(clean(text)); return m ? Math.min(200, +m[1] || { to: 2, tre: 3, fire: 4, fem: 5, seks: 6, otte: 8, ti: 10 }[m[1]]) : 0; };
/** "vis tre bud på en lampe" → { n, ting } eller null. Ren funktion. */
export const budI = (text) => { const m = /^(?:kan du )?(?:giv|vis|lav|kom med|find)(?: mig)? (\d|et par|to|tre|fire|nogle|flere)(?: forskellige| nye)? (?:bud|forslag|varianter|udgaver|versioner|idéer|ideer)(?: (?:på|til|af|over) (.+))?$/i.exec(String(text || "").trim().replace(/[.!?]+$/, "")); return m ? { n: Math.min(4, Math.max(2, +m[1] || { to: 2, "et par": 2, fire: 4 }[m[1].toLowerCase()] || 3)), ting: m[2] || "" } : null; };
/** Læg en kopi ved siden af. Ren funktion. */
export function kopier(spec, ids) { const nye = ids.map((i) => { const p = spec.parts[i], b = delKasse(p); return { ...flyt(p, [+(b.size[0] * 0.8 + 2).toFixed(1), 0, 0]), auto: undefined }; }); return { spec: { ...spec, live: undefined, parts: [...spec.parts, ...nye].slice(0, 260) }, tekst: `${navnPaa(spec, ids)}: kopieret – træk den på plads`, valgt: nye.map((_, i) => spec.parts.length + i) }; }

/** "lav et hul på 5 mm", "to skruehuller", "hul til en 4 mm skrue i midten" → { spec, tekst } eller null. Ren funktion. */
export function lavHul(spec, text, valgt = []) {
  const t = clean(text); if (!spec?.parts?.length || !/(?:^| )(?:skrue|bolt|kabel|aksel)?hul(?:ler|let)?(?: |$)/.test(t) || !/^(?:kan du |og |så )*(?:lav|bor|sæt|tilføj|skær|giv|jeg vil have|et |to |tre |fire |hul|skruehul|\d)/.test(t) || /snor|kæde|nøgle|fjern|hul indeni|hul indvendig/.test(t)) return null;
  const skrue = /skrue|bolt/.test(t), kabel = /kabel|ledning/.test(t), v = /(\d+(?:\.\d+)?) ?(mm|millimeter|cm|centimeter)/.exec(t) || /(?:på|til en|ø) (\d+(?:\.\d+)?)()/.exec(t), d0 = v ? v[1] * (/^c/.test(v[2] || "") ? 10 : 1) : kabel ? 7 : 4, D = Math.min(200, d0 + (skrue || !v ? 0.5 : 0)), antal = /(?:^| )(?:to|2) (?!mm|cm)/.test(t) ? 2 : /(?:^| )(?:tre|3) (?!mm|cm)/.test(t) ? 3 : /(?:^| )(?:fire|4) (?!mm|cm|millimeter)/.test(t) ? 4 : 1;
  const hel = tightBounds(compile({ parts: spec.parts.filter((p) => p.type !== "text") })), vb = valgt.map((i) => spec.parts[i]).filter(Boolean)[0], b = vb ? delKasse(vb) : hel, c = [0, 1, 2].map((i) => (b.lo[i] + b.hi[i]) / 2);
  const ax = /ovenfra|oppefra|lodret|ned gennem|i bunden|i toppen/.test(t) ? 2 : /forfra|foran|bagfra|i fronten/.test(t) ? 1 : /fra siden|sidelæns|på tværs/.test(t) ? 0 : b.size.indexOf(Math.min(...b.size)), L = Math.hypot(...hel.size) * 2 + 20, rot = ax === 1 ? [90, 0, 0] : ax === 0 ? [0, 90, 0] : null;
  if (D >= Math.min(...[0, 1, 2].filter((i) => i !== ax).map((i) => b.size[i]))) return { spec: null, tekst: `Et hul på ${dk(D)} mm er bredere end ${vb ? "delen" : "modellen"}. Vælg en større del, eller lav et mindre hul.` };
  const o = [0, 1, 2].filter((i) => i !== ax).sort((p, q) => b.size[q] - b.size[p])[0], nye = Array.from({ length: antal }, (_, i) => { const at = [...c]; if (antal > 1) at[o] = b.lo[o] + b.size[o] * (antal === 2 ? [0.18, 0.82][i] : 0.14 + (0.72 * i) / (antal - 1)); return { type: "cyl", name: skrue ? "skruehul" : "hul", r: D / 2, r2: D / 2, h: L, at, cut: true, ...(rot ? { rot } : {}) }; });
  return { spec: { ...spec, live: undefined, parts: [...spec.parts, ...cleanForm(nye)] }, tekst: `${antal > 1 ? `${antal} huller` : "Hul"} på ${dk(D)} mm${skrue && v ? ` (til en ${dk(d0)} mm skrue)` : ""} – ${["fra siden", "forfra", "oppefra"][ax]}`, valgt: [] };
}

// ---------- Vend den, så den er nemmest at printe ----------
const gang = (A, B) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c])), grad = (v) => +((v * 180) / Math.PI).toFixed(2);
/** Læg en drejning oven i den, modellen har. Ren funktion. */
export function drejMere(turn, r) { const M = gang(rotM(r), rotM(turn || [0, 0, 0])), sb = Math.max(-1, Math.min(1, -M[6])); const o = Math.abs(sb) > 0.99999 ? [grad(Math.atan2(-M[5], M[4])), grad(Math.asin(sb)), 0] : [grad(Math.atan2(M[7], M[8])), grad(Math.asin(sb)), grad(Math.atan2(M[3], M[0]))]; return o.map((v) => (Math.abs(v) < 0.01 ? 0 : v)); }
/** En flytning set på pladen → den samme flytning, før modellen blev vendt. Ren funktion. */
export const drejTilbage = (turn, v) => { const M = rotM(turn); return [0, 1, 2].map((c) => M[c] * v[0] + M[3 + c] * v[1] + M[6 + c] * v[2]); };
/** Hvor god er en vending? Overhæng og højde trækker ned, en stor fod trækker op. */
function vendTal(m, R) {
  const { pos, tri } = m; let lo = Infinity, hi = -Infinity; const z = new Float32Array(pos.length / 3); for (let i = 0; i < z.length; i++) { const v = R[6] * pos[i * 3] + R[7] * pos[i * 3 + 1] + R[8] * pos[i * 3 + 2]; z[i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  let over = 0, fod = 0; for (let i = 0; i < tri.length; i += 3) { const a = tri[i], b = tri[i + 1], c = tri[i + 2], P = (k, q) => pos[k * 3 + q], u = [0, 1, 2].map((q) => P(b, q) - P(a, q)), w = [0, 1, 2].map((q) => P(c, q) - P(a, q)), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], A = Math.hypot(...n) / 2; if (!A) continue; const nz = (R[6] * n[0] + R[7] * n[1] + R[8] * n[2]) / (2 * A); if (Math.max(z[a], z[b], z[c]) < lo + 0.35) fod += A; else if (nz < -0.72) over += A; }
  return { over, fod, h: hi - lo, tal: over + (hi - lo) * 1.5 - Math.min(fod, 900) * 0.45 + (fod < 25 ? 600 : 0) };
}
/** Den bedste af de seks sider at stå på → { turn, bedre } . Ren funktion. */
export function bedstVend(m, turn) {
  const R = [[0, 0, 0], [90, 0, 0], [-90, 0, 0], [180, 0, 0], [0, 90, 0], [0, -90, 0]], L = R.map((r) => ({ r, ...vendTal(m, rotM(r)) })), nu = L[0], b = [...L].sort((x, y) => x.tal - y.tal)[0]; return b === nu || nu.tal - b.tal < 25 ? { turn: turn || null, bedre: false } : { turn: drejMere(turn, b.r), bedre: true, over: [Math.round(nu.over), Math.round(b.over)] };
}
/** Skalér, så den lige passer på printeren. Ren funktion. */
export function saaDenPasser(spec, size, bed) { const k = Math.max(...[[0, 1], [1, 0]].map(([a, b]) => Math.min(bed[0] / size[a], bed[1] / size[b], bed[2] / size[2]))) * 0.95; return k < 1 ? scaleForm(spec, k) : spec; }

// ---------- Lag ----------
/** Omridset i højden z som streger [x1,y1,x2,y2,…]. Ren funktion. */
export function lagStreger(m, z) {
  const { pos, tri } = m, out = []; for (let i = 0; i < tri.length; i += 3) { const q = []; for (let k = 0; k < 3; k++) { const a = tri[i + k] * 3, b = tri[i + ((k + 1) % 3)] * 3, za = pos[a + 2] - z, zb = pos[b + 2] - z; if (za < 0 === zb < 0) continue; const t = za / (za - zb); q.push(pos[a] + (pos[b] - pos[a]) * t, pos[a + 1] + (pos[b + 1] - pos[a + 1]) * t); } if (q.length === 4) out.push(...q); } return out;
}
/** Løse trekanter (print3d-geo) → et net med fælles hjørner, som resten af værkstedet bruger. Ren funktion. */
export function samlNet(m, color = "#8fb7d6") {
  const t = m.tris, n = t.length / 3, ix = new Map(), pos = [], tri = new Uint32Array(n), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) { const p = [t[i * 3], t[i * 3 + 1], t[i * 3 + 2]], k = p.map((v) => Math.round(v * 2000)).join(); let j = ix.get(k); if (j === undefined) { ix.set(k, (j = pos.length / 3)); pos.push(...p); for (let q = 0; q < 3; q++) { if (p[q] < lo[q]) lo[q] = p[q]; if (p[q] > hi[q]) hi[q] = p[q]; } } tri[i] = j; }
  const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]], P = new Float32Array(pos.length); for (let i = 0; i < P.length; i++) P[i] = pos[i] - c[i % 3]; const T = n / 3;
  return { pos: P, tri, col: new Array(T).fill(color), own: new Int16Array(T).fill(-1), size: hi.map((v, i) => v - lo[i]), shift: c, h: 0.4 };
}

// ---------- Skabeloner med rigtige mål ----------
const G = "#30363d", B0 = (name, size, at, color, o = {}) => ({ type: "box", name, size, at, color, ...o }), hul = (d, h, at, rot) => ({ type: "cyl", name: "skruehul", r: d / 2, r2: d / 2, h, at, cut: true, ...(rot ? { rot } : {}) });
const STIG = [[3, 0.5], [4, 0.7], [5, 0.8], [6, 1], [8, 1.25], [10, 1.5], [12, 1.75], [16, 2], [20, 2.5], [24, 3], [30, 3.5], [36, 4]], stig = (M) => STIG.reduce((a, b) => (Math.abs(b[0] - M) < Math.abs(a[0] - M) ? b : a))[1], nøgle = (M) => Math.round(M * 1.55 + 0.6), sekskant = (n) => Array.from({ length: 6 }, (_, i) => { const a = (Math.PI / 3) * i, r = n / Math.sqrt(3); return [+(r * Math.cos(a)).toFixed(3), +(r * Math.sin(a)).toFixed(3)]; });
/** Tandhjul med rigtige evolvent-tænder (20° indgreb), så to med samme modul passer sammen. Ren funktion. */
export function tandhjul(z, m, luft = 0.12) {
  z = Math.round(z); const rp = (z * m) / 2, rb = rp * Math.cos(Math.PI / 9), ra = rp + m, rf = Math.max(rp - 1.25 * m, m), inv = (a) => Math.tan(a) - a, half = Math.PI / (2 * z) - luft / 2 / rp + inv(Math.PI / 9), side = []; for (let i = 0; i <= 2; i++) { const r = Math.max(rb, rf) + ((ra - Math.max(rb, rf)) * i) / 2, a = Math.acos(Math.min(1, rb / r)); side.push([r, half - inv(a)]); } const P = []; for (let t = 0; t < z; t++) { const c = (2 * Math.PI * t) / z, L = [[rf, side[0][1] + 0.02], ...side]; for (const [r, a] of L) P.push([r * Math.cos(c - a), r * Math.sin(c - a)]); for (const [r, a] of [...L].reverse()) P.push([r * Math.cos(c + a), r * Math.sin(c + a)]); } return P.map((p) => p.map((v) => +v.toFixed(3)));
}
export const SKABELONER = {
  tandhjul: { navn: "Tandhjul", felter: [["z", "Tænder", 18, 8, 48], ["m", "Modul", 2, 1, 6], ["h", "Tykkelse", 8, 2, 60], ["d", "Aksel", 5, 0, 60]], byg: (v) => ({ note: "To tandhjul med samme modul passer sammen. Afstand mellem akslerne: (tænder + tænder) × modul / 2.", parts: [{ type: "plate", name: "tandhjul", points: tandhjul(v.z, v.m), h: v.h, at: [0, 0, v.h / 2], color: "#8b97a1" }, ...(v.d > 0.5 ? [{ ...hul(Math.min(v.d + 0.3, v.z * v.m * 0.7), v.h + 20, [0, 0, v.h / 2]), name: "aksel" }] : [])] }) },
  bolt: { navn: "Bolt med gevind", felter: [["M", "Størrelse M", 10, 5, 36], ["l", "Længde", 30, 8, 150], ["lu", "Luft", 0.2, 0, 0.8]], byg: (v) => { const n = nøgle(v.M), hh = v.M * 0.64; return { note: "Print den stående med fine lag. Under M6 bliver gevindet utydeligt.", parts: [{ type: "plate", name: "hoved", points: sekskant(n), h: hh, r: 0.5, at: [0, 0, hh / 2], color: "#59636c" }, { type: "gevind", name: "gevind", r: v.M / 2 - v.lu / 2, h: v.l + 1, pitch: stig(v.M), at: [0, 0, hh + v.l / 2 - 0.5], color: "#8b97a1" }] }; } },
  moetrik: { navn: "Møtrik", felter: [["M", "Størrelse M", 10, 5, 36], ["lu", "Luft", 0.3, 0, 0.8]], byg: (v) => { const h = v.M * 0.84; return { parts: [{ type: "plate", name: "møtrik", points: sekskant(nøgle(v.M)), h, r: 0.5, at: [0, 0, h / 2], color: "#59636c" }, { type: "gevind", name: "gevind", r: v.M / 2 + v.lu / 2, h: h + 8, pitch: stig(v.M), at: [0, 0, h / 2], cut: true }] }; } },
  lampe: { navn: "Lampeskærm i gitter", felter: [["D", "Bredde", 90, 40, 220], ["h", "Højde", 90, 30, 220], ["c", "Mønster", 18, 8, 50], ["v", "Tykkelse", 2, 1.2, 6]], byg: (v) => ({ note: "Kun til LED-pærer. Hold afstand til pæren.", parts: [{ type: "cyl", name: "gitter", r: v.D / 2, r2: v.D * 0.4, h: v.h, at: [0, 0, v.h / 2], gitter: "gyroid", celle: v.c, vaeg: v.v, color: "#ffd9a0" }, { type: "cyl", name: "hulrum", r: v.D / 2 - 12, r2: v.D * 0.4 - 12, h: v.h + 2, at: [0, 0, v.h / 2], cut: true }, { type: "ring", name: "kant", R: v.D / 2 - 6, r: 2.5, at: [0, 0, 2.2], color: "#ffd9a0" }, { type: "ring", name: "kant", R: v.D * 0.4 - 6, r: 2.5, at: [0, 0, v.h - 2.2], color: "#ffd9a0" }] }) },
  rist: { navn: "Rist i bikube", felter: [["b", "Bredde", 90, 25, 240], ["d", "Dybde", 60, 25, 240], ["h", "Tykkelse", 4, 1.6, 30], ["c", "Hul", 10, 4, 40]], byg: (v) => ({ parts: [{ type: "box", name: "rist", size: [v.b, v.d, v.h], at: [0, 0, v.h / 2], gitter: "hex", celle: v.c + 1.8, vaeg: 1.8, color: "#3f9f8f" }] }) },
  pasprøve: { navn: "Pasprøve", felter: [["d", "Tap", 10, 5, 20], ["h", "Højde", 8, 4, 20]], byg: (v) => { const L = [0.1, 0.2, 0.3, 0.4, 0.5], p = v.d + 6; return { pieces: 2, note: "Fem huller med 0,1 til 0,5 mm luft, mindst til venstre. Prøv tappen, og se, hvilken luft din printer skal have.", parts: [B0("plade", [p * 5 + 4, v.d + 8, v.h], [0, 0, v.h / 2], "#4b8fd1", { r: 1 }), ...L.map((q, i) => ({ ...hul(v.d + q * 2, v.h + 20, [(i - 2) * p, 0, 0]), name: "hul" })), { type: "cyl", name: "tap", r: v.d / 2, r2: v.d / 2, h: v.h + 6, at: [0, v.d * 1.4 + 6, v.h / 2 + 3], edge: 0.5, color: "#ffc877" }] }; } },
  aeske: { navn: "Æske med låg", felter: [["b", "Bredde", 70, 20, 240], ["d", "Dybde", 50, 20, 240], ["h", "Højde", 34, 12, 200]], byg: (v) => ({ ...sizeForm(formOf("æske"), { list: [v.b, v.d, v.h] }) }) },
  skilt: { navn: "Navneskilt", tekst: ["t", "Tekst", "Jarvis"], felter: [["b", "Bredde", 100, 30, 240], ["h", "Højde", 32, 12, 150], ["k", "Bogstaver", 14, 5, 60], ["d", "Tykkelse", 3, 1.6, 12]], byg: (v) => ({ parts: [B0("plade", [v.b, v.h, v.d], [0, 0, v.d / 2], G, { r: Math.min(1, v.d / 2.2) }), { type: "text", name: "tekst", text: v.t, size: Math.min(v.k, (v.b * 0.9) / (Math.max(2, v.t.length) * 0.72)), h: 2, at: [0, 0, v.d + 0.6], color: "#ffd23f" }] }) },
  beslag: { navn: "Vinkelbeslag", felter: [["l", "Længde", 45, 15, 200], ["b", "Bredde", 25, 12, 120], ["t", "Tykkelse", 4, 2, 15], ["s", "Skruehul", 4.5, 2, 12]], byg: (v) => ({ parts: [B0("plade", [v.b, v.l, v.t], [0, v.l / 2, v.t / 2], "#59636c", { r: 0.8 }), B0("plade", [v.b, v.t, v.l], [0, v.t / 2, v.l / 2], "#59636c", { r: 0.8 }), { type: "plate", name: "ribbe", points: [[v.t * 0.6, v.t * 0.6], [v.l * 0.5, v.t * 0.6], [v.t * 0.6, v.l * 0.5]], h: 3, at: [0, 0, 0], rot: [90, 0, 90], color: "#59636c" }, ...[-1, 1].flatMap((k) => (v.b > v.s * 2 + 12 ? [hul(v.s, 60, [k * v.b * 0.29, v.l * 0.72, 0]), hul(v.s, 60, [k * v.b * 0.29, 0, v.l * 0.72], [90, 0, 0])] : k > 0 ? [hul(v.s, 60, [0, v.l * 0.75, 0]), hul(v.s, 60, [0, 0, v.l * 0.75], [90, 0, 0])] : []))] }) },
  afstand: { navn: "Afstandsstykke", felter: [["D", "Ydre mål", 20, 4, 200], ["d", "Hul", 8.5, 1, 190], ["h", "Højde", 8, 0.8, 200]], byg: (v) => { const d = Math.min(v.d, v.D - 1.6); return { parts: [{ type: "cyl", name: "skive", r: v.D / 2, r2: v.D / 2, h: v.h, at: [0, 0, v.h / 2], edge: Math.min(0.5, v.h / 4), color: "#4b8fd1" }, { ...hul(d, v.h + 20, [0, 0, v.h / 2]), name: "hul" }] }; } },
  krog: { navn: "Vægkrog", felter: [["h", "Højde", 74, 40, 160], ["u", "Udhæng", 42, 18, 110], ["t", "Tykkelse", 9, 5, 20], ["b", "Bredde", 20, 10, 60], ["s", "Skruehul", 4.5, 3, 8]], byg: (v) => { const { h, u, t } = v, z = h * 0.26; return { note: "Ligger på siden, så den bliver stærkest og ikke skal bruge støtte.", turn: [0, 90, 0], parts: [{ type: "plate", name: "krog", points: [[0, 0], [6, 0], [6, h], [0, h], [0, z + t * 2.2], [-t * 0.9, z + t], [-(u - t * 1.4), z + t], [-(u - t), z + t * 1.5], [-(u - t), z + t * 2.6], [-u, z + t * 2.6], [-u, z + t * 0.7], [-(u - t * 0.8), z], [-t * 0.9, z], [0, z - t]], h: v.b, at: [0, 0, 0], rot: [90, 0, 90], r: 1, color: G }, ...[0.88, 0.1].map((q) => hul(v.s, 60, [0, 3, h * q], [90, 0, 0]))] }; } },
  kabel: { navn: "Kabelholder", felter: [["d", "Kabel", 6, 2, 30], ["n", "Antal", 3, 1, 8], ["b", "Dybde", 14, 6, 60]], byg: (v) => { const n = Math.round(v.n), p = v.d + 5, w = n * p + 3, h = v.d + 5; return { note: "Kan skrues eller limes fast.", parts: [B0("blok", [w, v.b, h], [0, 0, h / 2], "#3f9f8f", { r: 1.6 }), ...Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * p).flatMap((x) => [{ type: "cyl", name: "kabelhul", r: v.d / 2 + 0.3, r2: v.d / 2 + 0.3, h: v.b + 20, at: [x, 0, h - v.d * 0.62], rot: [90, 0, 0], cut: true }, B0("åbning", [v.d * 0.72, v.b + 20, v.d], [x, 0, h + v.d * 0.12], "#3f9f8f", { cut: true })])] }; } },
  potte: { navn: "Urtepotte", felter: [["D", "Bredde", 100, 40, 240], ["h", "Højde", 90, 30, 240], ["t", "Væg", 2.4, 1.6, 8]], byg: (v) => { const R = v.D / 2, r = R * 0.72; return { note: "Har hul i bunden, så vandet kan løbe ud.", parts: [{ type: "turn", name: "potte", points: [[0, 0], [r, 0], [R - 2, v.h * 0.82], [R, v.h * 0.82], [R, v.h], [R - v.t, v.h], [r - v.t, v.t + 0.6], [0, v.t + 0.6]], at: [0, 0, 0], color: "#c8794a" }, { type: "cyl", name: "drænhul", r: 4, r2: 4, h: 40, at: [0, 0, 0], cut: true }] }; } },
  adapter: { navn: "Rør-adapter", felter: [["a", "Udvendigt, bund", 32, 6, 200], ["b", "Udvendigt, top", 40, 6, 200], ["h", "Længde", 50, 12, 240], ["t", "Væg", 2.4, 1.2, 10]], byg: (v) => { const a = v.a / 2, b = v.b / 2, h = v.h, s = (q) => [[a - q, 0], [a - q, h * 0.4], [b - q, h * 0.6], [b - q, h]]; return { parts: [{ type: "turn", name: "rør", points: [[0, 0], ...s(0), [0, h]], at: [0, 0, 0], color: "#4b8fd1" }, { type: "turn", name: "hulrum", points: [[0, -1], [a - v.t, -1], ...s(v.t).slice(1, 3), [b - v.t, h + 1], [0, h + 1]], at: [0, 0, 0], cut: true }] }; } },
};
/** Skabelon + mål → model. Ukendte mål bliver til standardmål. Ren funktion. */
export function skabelon(k, v = {}) {
  const T = SKABELONER[k]; if (!T) return null; const x = Object.fromEntries(T.felter.map(([f, , d, lo, hi]) => [f, n0(v[f], lo, hi, d)])); if (T.tekst) x[T.tekst[0]] = String(v[T.tekst[0]] ?? T.tekst[2]).trim().slice(0, 30) || T.tekst[2];
  const s = T.byg(x); return { kind: undefined, ...s, navn: T.navn, parts: cleanForm(s.parts), skab: { k, v: x } };
}

// ---------- Det gamle format, hjælpetekst til AI'en og forslag ----------
/** Modeller fra den gamle side (klodser, der stod på z) → dele. Ren funktion. */
export function fraGammel(list) {
  return cleanForm((Array.isArray(list) ? list : []).flatMap((p) => {
    const t = p?.type, h = t === "box" ? p.size?.[2] ?? 10 : t === "sphere" ? 2 * (p.r || 5) : p?.h ?? 10, rot = p?.rot || [0, 0, 0], M = rotM(rot), at = (p?.at || [0, 0, 0]).map((v, i) => v + (M[i * 3 + 2] * h) / 2), o = { name: p?.label, at, ...(rot.some(Boolean) ? { rot } : {}) };
    if (t === "box") return [{ ...o, type: "box", size: p.size }]; if (t === "sphere") return [{ ...o, type: "ball", r: p.r }]; if (t === "cylinder") return [{ ...o, type: "cyl", r: p.r, h }]; if (t === "cone") return [{ ...o, type: "cyl", r: p.r, r2: p.r2 || 0, h }];
    return t === "tube" ? [{ ...o, type: "cyl", r: p.r, h }, { ...o, name: "hul", type: "cyl", r: p.hole, h: h + 2, cut: true }] : [];
  }));
}
/** Det, AI'en skal vide om printeren og den valgte del. Ren funktion. */
export function noteTil(setup, spec, valgt = []) {
  const S = setupOf(setup), v = valgt.map((i) => spec?.parts?.[i] && `nr. ${i} (${spec.parts[i].name || spec.parts[i].type})`).filter(Boolean); return `Printer: ${S.navn}, plads ${S.bed.join("×")} mm. Materiale: ${S.material}.${v.length ? ` Brugeren har trykket på del ${v.join(", ")} – "den", "det" og "her" betyder den del.` : ""}`;
}
export const svarPrompt = (text, info, spec) => [{ role: "system", content: "Du er ekspert i 3D-print og hjælper en dansker i et 3D-værksted. Svar på dansk i 1-4 korte sætninger uden overskrifter. Vær konkret. Er du ikke sikker, så sig det. Find ikke på tal om modellen – brug kun dem, du får." }, { role: "user", content: `${info ? `Modellen: ${spec?.navn || "uden navn"}, ${info.size.map((v) => Math.round(v)).join("×")} mm, ${info.gram} g ${info.S.material}, ${info.S.infill} % fyld, ${info.S.mm} mm lag, printer ${info.S.navn}. ${info.problemer.map((p) => p.titel).join(", ") || "Ingen problemer fundet"}.${spec?.parts ? ` Dele: ${[...new Set(spec.parts.map((p) => p.name).filter(Boolean))].slice(0, 20).join(", ")}.` : ""}` : "Der er ingen model endnu."}\n\nSpørgsmål: ${String(text).slice(0, 600)}` }];
/** Er det en helt ny ting (og ikke en rettelse)? Ren funktion. */
export const erNy = (text) => { const t = clean(text); return /^(?:kan du |vil du |jeg vil (?:gerne )?have |prøv at )?(?:lav|lave|design|designe|byg|bygge|modellér|modeller|opret|print|start på|form)?(?: mig)? ?(?:en ny|et nyt|noget nyt|en|et|min|mit|to|nogle) \p{L}/u.test(t) && !/(?:^| )(?:på (?:den|det|toppen|siden|hovedet|ryggen|foden|modellen|figuren)|på$|til den|under den|ved siden af|ekstra|større|mindre|bredere|højere|længere|kopi|hul|huller|skruehul\p{L}*|fod|sokkel|bundplade|øsken|låg|hank|tekst)(?: |$)/u.test(t); };
/** Næste skridt som knapper: først det, der er galt, så noget at bygge videre på. Ren funktion. */
export function forslag(spec, info, valgt = []) {
  if (!spec) return ["Lav en tiger", "Lav en telefonholder", "Lav en sportsvogn", "Lav en æske på 8 x 6 x 4 cm"];
  if (valgt.length) return ["Gør den større", "Gør den rød", "Flyt den 5 mm op", "Kopiér den", "Fjern den"];
  const o = []; if (spec.parts) { if (spec.ai && spec.parts.length < 90) o.push("Gør den mere detaljeret"); if (info && !info.stands) o.push("Sæt en fod på"); if (spec.figur) o.push(spec.led ? "Fjern leddene" : "Gør den leddelt"); if (!spec.parts.some((p) => p.type === "text")) o.push("Skriv Jarvis på den"); if (info && info.size[2] < 60 && !spec.parts.some((p) => /øsken/.test(p.name || ""))) o.push("Lav den til en nøglering"); o.push("Gør den 20 % større", "Gør den blå"); } o.push("Hvad koster den at printe?"); return o.slice(0, 5);
}
