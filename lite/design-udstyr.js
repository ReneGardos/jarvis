// Udstyr på facaden: træfelter mellem vinduerne, altankasser, markiser, espalier, lamper, baldakin, husnummer, værn på 1. sal og bånd mellem etagerne.
// Delene regnes ét sted (udstyrDele) og bruges ens på facadetegningen, i 3D, på fotobillederne og i prisen. Rene funktioner. Mål i mm.
import { DOORS, FACADES, designOf } from "./design.js";

const SIDER = ["south", "east", "north", "west"], K = "#1d1d1d", n0 = (v) => Math.round(v), hex = (c) => /^#[0-9a-f]{6}$/i.test(c || "");
/** Udstyr, der sættes på hele huset eller én side. kr er skøn ekskl. moms pr. enhed. */
export const STEDLIGT = {
  felt: { navn: "Felter mellem vinduer", tekst: "samler vinduer på række til ét bånd", enhed: "m²" },
  kasser: { navn: "Altankasser med planter", tekst: "under vinduer i stueplan", kr: 900, enhed: "stk" },
  markiser: { navn: "Markiser", tekst: "over vinduer og glasdøre i stueplan", kr: 9500, enhed: "stk" },
  espalier: { navn: "Espalier med klatreplanter", tekst: "på lukkede stykker mur", kr: 2200, enhed: "stk" },
};
export const LAMPER = { ingen: { navn: "Ingen" }, opned: { navn: "Op/ned-lys", kr: 1900 }, klassisk: { navn: "Klassisk staldlampe", kr: 2200 } };
export const BALDAKIN = { ingen: { navn: "Ingen" }, flad: { navn: "Flad, smal", kr: 9000 }, glas: { navn: "Glas på stålbeslag", kr: 12000 }, skraa: { navn: "Skrå med tagdækning", kr: 11000 } };
export const FELTMAT = ["trae_natur", "trae_sort", "trae_vandret", "zink", "cortenstaal", "fibercement", "skifer"].filter((k) => FACADES[k]);

const BLADE = 30;
/** Kun gyldige valg. */
export function udstyrOf(u = {}) { const o = {}; u ||= {}; for (const k of Object.keys(STEDLIGT)) if (u[k] === "alle" || SIDER.includes(u[k])) o[k] = u[k]; if (o.felt) o.feltmat = FELTMAT.includes(u.feltmat) ? u.feltmat : FELTMAT[0];
  if (LAMPER[u.lamper] && u.lamper !== "ingen") o.lamper = u.lamper; if (BALDAKIN[u.baldakin] && u.baldakin !== "ingen") o.baldakin = u.baldakin; if (/^\d{1,4} ?[A-Za-zÆØÅæøå]?$/.test(String(u.nummer || "").trim())) o.nummer = String(u.nummer).trim().toUpperCase(); if (u.vaern) o.vaern = true; if (u.baand) o.baand = true;
  if (hex(u.stof)) o.stof = u.stof.toLowerCase(); return o; }
export const harUdstyr = (u) => Object.keys(u || {}).length > 0;
const paa = (v, side) => v === "alle" || v === side;
/** Er åbningen en dør, man går ind ad (ikke garage, ikke terrassedør)? */
export const erHoveddoer = (o, d) => { if (o.type !== "door") return false; const s = DOORS[o.style || d.door] || DOORS.glas; return !s.panels && s.glass < 0.6; };
/** Lukkede stykker af væggen i stueplan: [[fra, til]] mindst min bredt. */
export function lukket(ops, len, min) { const l = []; let u = 0; for (const o of [...ops].filter((q) => !q.floor).sort((a, b) => a.pos - b.pos)) { if (o.pos - o.width / 2 - u >= min) l.push([u, o.pos - o.width / 2]); u = Math.max(u, o.pos + o.width / 2); } if (len - u >= min) l.push([u, len]); return l; }

/**
 * Delene på én ydervæg: [{ slags, lag: "bag" | "for", u (midte langs væggen), z (underkant), b, h, d (dybde), ud (afstand fra mur), farve, F?, fald? (grader ned og ud), tekst? }].
 * w er en væg fra stacked(m); ops har sill målt fra stueplans gulv og floor = etage. o: { u (udstyrOf), d (designOf), side, len, H (én etage), dk (etage + dæk), etager, tag (farve), stikH }.
 */
export function udstyrDele(ops, o) { const { u, d, side, len, H, dk, etager = 1 } = o, out = [], add = (slags, x, lag = "for") => out.push({ slags, lag, ud: 0, ...x }), A = [...ops].sort((a, b) => a.pos - b.pos), v = (q) => q.pos - q.width / 2, h = (q) => q.pos + q.width / 2, lok = (q) => (q.sill || 0) - (q.floor || 0) * dk;
  if (paa(u.felt, side)) { const F = FACADES[u.feltmat]; for (let e = 0; e < etager; e++) { const V = A.filter((q) => (q.floor || 0) === e); for (let i = 1; i < V.length; i++) { const a = V[i - 1], b = V[i]; if (a.type === "door" || b.type === "door") continue; const hul = v(b) - h(a), z0 = Math.max(a.sill || 0, b.sill || 0), z1 = Math.min((a.sill || 0) + a.height, (b.sill || 0) + b.height); if (hul >= 150 && hul <= 1700 && z1 - z0 > 300 && Math.abs(a.height - b.height) <= 200 && Math.abs((a.sill || 0) - (b.sill || 0)) <= 200) add("felt", { u: (h(a) + v(b)) / 2, z: z0, b: hul, h: z1 - z0, d: 22, farve: F.color, F }, "bag"); } } }
  if (u.baand && etager > 1) for (let e = 1; e < etager; e++) add("baand", { u: len / 2, z: H + (e - 1) * dk + 40, b: len + 2 * (o.T || 150), h: 180, d: 40, farve: "#f1ede3" }, "bag");
  for (const q of A) { const sill = q.sill || 0, top = sill + q.height, dor = q.type === "door", glas = !dor || (DOORS[q.style || d.door]?.glass || 0) >= 0.6;
    if (u.vaern && q.floor && lok(q) < 600 && glas) { const b = q.width + 120; add("vaern", { u: q.pos, z: sill + 1060, b, h: 40, d: 40, ud: 40, farve: "#2a2d31" }); add("vaern", { u: q.pos, z: sill + 60, b, h: 30, d: 30, ud: 45, farve: "#2a2d31" }); const n = Math.max(2, Math.ceil(b / 110)); for (let i = 0; i <= n; i++) add("vaern", { u: q.pos - b / 2 + 15 + (i * (b - 30)) / n, z: sill + 90, b: 14, h: 970, d: 14, ud: 53, farve: "#2a2d31" }); }
    if (q.floor) continue;
    if (paa(u.kasser, side) && !dor && sill >= 500 && sill <= 1500 && q.width <= 2400) { const b = q.width - 40; add("kasse", { u: q.pos, z: sill - 250, b, h: 190, d: 200, farve: "#5b4a3a" }); add("planter", { u: q.pos, z: sill - 75, b: b - 40, h: 150, d: 180, ud: 10, farve: "#5d8a4a" }); }
    if (paa(u.markiser, side) && glas && DOORS[q.style]?.panels !== true && q.width >= 700 && top + 420 <= H + 300) { const fri = Math.min(300, ...A.filter((x) => x !== q && !x.floor).map((x) => Math.abs(x.pos - q.pos) - (x.width + q.width) / 2 - 40)); if (fri >= 0) add("markise", { u: q.pos, z: top + 60 - 180, b: q.width + fri, h: 24, d: 1000, fald: 22, farve: u.stof || "#c9a97a" }); }
    if (erHoveddoer(q, d)) { const t = Math.min(top + 90 + (o.stikH || 0), H - 120);
      if (u.baldakin && t >= top) { const B = q.width + 700; if (u.baldakin === "skraa") add("baldakin", { u: q.pos, z: t + 40, b: B, h: 90, d: 1000, fald: 20, farve: o.tag || "#3a3f47" }); else add("baldakin", { u: q.pos, z: t, b: B, h: u.baldakin === "glas" ? 20 : 110, d: 950, farve: u.baldakin === "glas" ? "#bfd9e3" : "#2f3236", glas: u.baldakin === "glas" }); }
      const plads = (x, br) => x - br / 2 > 60 && x + br / 2 < len - 60 && !A.some((z) => z !== q && !z.floor && x + br / 2 > v(z) - 60 && x - br / 2 < h(z) + 60), l = v(q) - 330, r = h(q) + 330;
      if (u.lamper) for (const x of [l, r]) if (plads(x, 140)) add("lampe", u.lamper === "opned" ? { u: x, z: 1780, b: 100, h: 220, d: 110, farve: "#26282b", form: "opned" } : { u: x, z: 1780, b: 210, h: 230, d: 230, farve: "#2f3c35", form: "klassisk" });
      if (u.nummer) { const x = [r, l].find((q2) => plads(q2, 260)); if (x != null) add("nummer", { u: x, z: 1430, b: 260, h: 200, d: 12, farve: "#22252a", tekst: u.nummer }); } } }
  if (paa(u.espalier, side)) for (const [a, b] of lukket(A, len, 1900).filter(([x, y]) => !out.some((k) => k.slags === "felt" && k.u > x && k.u < y)).sort((x, y) => y[1] - y[0] - (x[1] - x[0])).slice(0, 1)) { const B = Math.min(1700, b - a - 800), x = (a + b) / 2, hh = Math.min(2000, H - 450); for (let i = 0; i <= 4; i++) add("espalier", { u: x - B / 2 + 15 + (i * (B - 30)) / 4, z: 150, b: 30, h: hh, d: 25, ud: 40, farve: "#8b6a45" }); for (let i = 0; i <= 5; i++) add("espalier", { u: x, z: 200 + (i * (hh - 130)) / 5, b: B, h: 30, d: 20, ud: 65, farve: "#8b6a45" });
    for (let i = 0; i < BLADE; i++) { const p = (Math.sin(i * 91.7) + 1) / 2, s = 170 + 170 * ((Math.sin(i * 37.1) + 1) / 2); add("blade", { u: x - B / 2 + s / 2 + p * (B - s), z: 150 + (i / BLADE) * (hh - 300), b: s, h: s * 0.85, d: 150, ud: 70, farve: i % 3 ? "#4f7a3f" : "#6b9450" }); } }
  return out; }

/** Delene som SVG. toU: langs væggen → vandret på tegningen. fyld(F): mønster til et materiale. */
export function udstyr2d(dele, toU, fyld = (F) => F.color) { return dele.map((k) => { const x = toU(k.u) - k.b / 2, r = (a, z, b, h, f, sw = 8, ekstra = "") => `<rect x="${n0(a)}" y="${n0(-(z + h))}" width="${n0(b)}" height="${n0(h)}" fill="${f}" ${sw ? `stroke="${K}" stroke-width="${sw}"` : ""}${ekstra}/>`, c = ` class="ud-${k.slags}"`;
  if (k.slags === "felt") return r(x, k.z, k.b, k.h, fyld(k.F), 9, c);
  if (k.slags === "markise") { const H = 430, z = k.z + 180 - H, n = Math.max(3, Math.round(k.b / 220)); let s = r(x, z, k.b, H, "#f7f2e8", 9, c); for (let i = 0; i < n; i += 2) s += `<rect x="${n0(x + (i * k.b) / n)}" y="${n0(-(z + H))}" width="${n0(k.b / n)}" height="${H}" fill="${k.farve}"/>`; return s + `<path d="M${n0(x)} ${n0(-z - 90)}h${n0(k.b)}" stroke="${K}" stroke-width="6"/>`; }
  if (k.slags === "baldakin") return k.fald ? `<path${c} d="M${n0(x)} ${n0(-(k.z - 130))}h${n0(k.b)}l-60 -340h${n0(-(k.b - 120))}z" fill="${k.farve}" stroke="${K}" stroke-width="10"/>` : r(x, k.z, k.b, Math.max(k.h, 40), k.farve, 10, c);
  if (k.slags === "planter") { let s = ""; for (let q = x + 60, i = 0; q < x + k.b - 30; q += 95, i++) s += `<circle cx="${n0(q)}" cy="${n0(-(k.z + 60 + (i % 3) * 22))}" r="66" fill="${i % 4 === 1 ? "#c65d6b" : i % 2 ? "#6b9450" : k.farve}"/>`; return s; }
  if (k.slags === "blade") return `<ellipse cx="${n0(x + k.b / 2)}" cy="${n0(-(k.z + k.h / 2))}" rx="${n0(k.b / 2)}" ry="${n0(k.h / 2)}" fill="${k.farve}" opacity=".9"/>`;
  if (k.slags === "nummer") return r(x, k.z, k.b, k.h, k.farve, 6, c) + `<text x="${n0(x + k.b / 2)}" y="${n0(-(k.z + 48))}" font-size="${k.tekst.length > 3 ? 105 : 140}" font-weight="700" text-anchor="middle" fill="#fff">${k.tekst}</text>`;
  if (k.slags === "lampe" && k.form === "klassisk") return `<path${c} d="M${n0(x + k.b / 2)} ${n0(-(k.z + k.h))}v60" stroke="${K}" stroke-width="22"/><path d="M${n0(x)} ${n0(-(k.z + 60))}q${n0(k.b / 2)} -200 ${n0(k.b)} 0z" fill="${k.farve}" stroke="${K}" stroke-width="7"/><circle cx="${n0(x + k.b / 2)}" cy="${n0(-(k.z + 40))}" r="34" fill="#fff3c9"/>`;
  return r(x, k.z, k.b, k.h, k.farve, k.b < 40 || k.h < 40 ? 0 : 7, c); }).join(""); }

/** Udstyret talt op til prisen: [{ post, mængde, enhed, beløb }] (skøn ekskl. moms). dele = alle vægges dele. */
export function udstyrPris(dele, u, len2 = 0) { const n = (s) => dele.filter((k) => k.slags === s), R = [], add = (post, m, enhed, kr) => { if (m > 0) R.push({ post: post + " (skøn)", mængde: Math.round(m * 10) / 10, enhed, beløb: Math.round(m * kr) }); }, f = n("felt");
  if (f.length) add(`Felter mellem vinduer: ${f[0].F.navn.toLowerCase()}`, f.reduce((s, k) => s + (k.b * k.h) / 1e6, 0), "m²", f[0].F.kr * 1.3); add(STEDLIGT.kasser.navn, n("kasse").length, "stk", STEDLIGT.kasser.kr); add(STEDLIGT.markiser.navn, n("markise").length, "stk", STEDLIGT.markiser.kr); add(STEDLIGT.espalier.navn, n("blade").length / BLADE, "stk", STEDLIGT.espalier.kr);
  if (u.lamper) add("Udelamper", n("lampe").length, "stk", LAMPER[u.lamper].kr); if (u.baldakin) add(`Baldakin: ${BALDAKIN[u.baldakin].navn.toLowerCase()}`, n("baldakin").length, "stk", BALDAKIN[u.baldakin].kr); add("Husnummer", n("nummer").length ? 1 : 0, "stk", 500); add("Værn på 1. sal", n("vaern").filter((k) => k.h === 40).length, "stk", 7500); add("Bånd mellem etagerne", n("baand").length ? n("baand").reduce((s, k) => s + k.b, 0) / 1000 : 0, "m", 650); void len2; return R; }
