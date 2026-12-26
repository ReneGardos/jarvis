// Avanceret facadedesign: egne farver, flere materialer på samme hus (nederst/øverst, gavl, hver side for sig), sokkel, murværk (forbandt og fuge),
// vinduesindfatning, skodder, murstik, gesims og hjørnebrædder – plus færdige forslag til netop dette hus og ønsker skrevet med ord.
// Alt ligger i m.design.pro og tegnes ens på facader, byggetegninger og 3D. Rene funktioner (ingen DOM). Mål i mm.
import { FACADES, COVERS, STYLES, FRAME_COLORS, WINDOWS, applyDesign, coverOf, designChecks, designCost, designOf, facadeOf, rammeFarve } from "./design.js";
import { DECK, estimate, floorsOf, mesh3d, stacked, upperOpenings, wallGeom } from "./cad.js";
import { harUdstyr, STEDLIGT, udstyrDele, udstyrOf, udstyrPris, LAMPER, BALDAKIN } from "./design-udstyr.js";

/** Kendte farver (RAL-navne; skærmfarven er en tilnærmelse – bestil altid efter farveprøve). */
export const FARVER = [
  ["Renhvid", "RAL 9010", "#f1ece1"], ["Trafikhvid", "RAL 9016", "#f1f0ea"], ["Cremehvid", "RAL 9001", "#e9e0d2"], ["Lysegrå", "RAL 7035", "#cbd0cc"], ["Stengrå", "RAL 7030", "#939388"], ["Støvgrå", "RAL 7037", "#7a7b7a"],
  ["Basaltgrå", "RAL 7012", "#575d5e"], ["Antracitgrå", "RAL 7016", "#383e42"], ["Dybsort", "RAL 9005", "#0e0e10"], ["Oxidrød (svenskrød)", "RAL 3009", "#703731"], ["Lys elfenben", "RAL 1015", "#e6d2b5"], ["Okkergul", "RAL 1024", "#ba8f4c"],
  ["Mosgrøn", "RAL 6005", "#114232"], ["Resedagrøn", "RAL 6011", "#6c7c59"], ["Olivengrøn", "RAL 6003", "#50533c"], ["Gråblå", "RAL 5008", "#2b3a44"], ["Dueblå", "RAL 5014", "#637d96"], ["Chokoladebrun", "RAL 8017", "#442f29"],
].map(([navn, kode, color]) => ({ navn, kode, color }));
export const FUGER = { lys: { navn: "Lys", color: "#e9dfd2" }, graa: { navn: "Grå", color: "#a9a6a0" }, moerk: { navn: "Mørk", color: "#4b4a48" }, ton: { navn: "Tone i tone", color: null } };
export const FORBANDT = { loeber: { navn: "Løberforbandt", tekst: "½ sten forskudt" }, kvart: { navn: "Kvartstens", tekst: "¼ sten forskudt" }, kryds: { navn: "Krydsforbandt", tekst: "løbere og kopper skiftevis" }, stablet: { navn: "Stablet", tekst: "lige fuger, moderne" } };
export const INDFATNING = { ingen: { navn: "Ingen" }, puds: { navn: "Pudset ramme", b: 140, color: "#f3f0e8", kr: 380 }, trae: { navn: "Træ", b: 110, color: "#f4f4f2", kr: 290 }, tegl: { navn: "Teglramme", b: 108, color: "#8f4231", kr: 620 }, alu: { navn: "Slank alu", b: 45, color: "#26282b", kr: 450 } };
export const SKODDER = { ingen: { navn: "Ingen" }, lamel: { navn: "Lameller", kr: 3800 }, fyldning: { navn: "Fyldninger", kr: 4200 }, braedder: { navn: "Brædder", kr: 2900 } };
export const STIK = { ingen: { navn: "Intet" }, rulskifte: { navn: "Rulskifte", h: 228 }, bue: { navn: "Buet stik", h: 228 }, bjaelke: { navn: "Glat overligger", h: 160 } };
export const SIDER = { south: "Syd", east: "Øst", north: "Nord", west: "Vest" };
const MURET = new Set(["brick", "longbrick"]), num = (v, a, b, d) => (Number.isFinite(+v) ? Math.max(a, Math.min(b, Math.round(+v))) : d), hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c.toLowerCase() : null);
export const erMuret = (f) => MURET.has(f?.pattern);

/** Designets detaljer med standardværdier og kun gyldige valg. */
export function proOf(m) { const p = m?.design?.pro || {}, valg = (k, kat) => (kat[k] ? k : null), F = {}; for (const k of ["facade", "tag", "ramme", "doer", "indfatning", "skodder", "rende"]) if (hex(p.farver?.[k])) F[k] = hex(p.farver[k]);
  const sider = {}; for (const s of Object.keys(SIDER)) if (valg(p.sider?.[s], FACADES)) sider[s] = p.sider[s];
  return { farver: F, forbandt: valg(p.forbandt, FORBANDT) || "loeber", fuge: valg(p.fuge, FUGER) || null, delt: valg(p.delt?.under, FACADES) ? { under: p.delt.under, h: num(p.delt.h, 300, 6000, 1000) } : null, gavl: valg(p.gavl, FACADES), sider,
    sokkel: { h: num(p.sokkel?.h, 0, 600, 0), farve: hex(p.sokkel?.farve) || "#8c8e90" }, indfatning: valg(p.indfatning, INDFATNING) || "ingen", skodder: valg(p.skodder, SKODDER) || "ingen", stik: valg(p.stik, STIK) || "ingen", gesims: !!p.gesims, hjoerner: !!p.hjoerner, udstyr: udstyrOf(p.udstyr) }; }
/** Er der valgt noget ud over ét materiale til hele huset? */
export const harPro = (m) => { const p = proOf(m); return !!(Object.keys(p.farver).length || p.fuge || p.forbandt !== "loeber" || p.delt || p.gavl || Object.keys(p.sider).length || p.sokkel.h || p.indfatning !== "ingen" || p.skodder !== "ingen" || p.stik !== "ingen" || p.gesims || p.hjoerner || harUdstyr(p.udstyr)); };
/** Ret detaljer: patch lægges oven på (farver og sider flettes; null fjerner et valg). */
export function medPro(m, patch) { const p = { ...(m.design?.pro || {}) }; for (const [k, v] of Object.entries(patch)) { if (["farver", "sider", "sokkel", "udstyr"].includes(k) && v) { p[k] = { ...(p[k] || {}), ...v }; for (const q of Object.keys(p[k])) if (p[k][q] == null) delete p[k][q]; } else if (v == null || v === "ingen" || v === false) delete p[k]; else p[k] = v; }
  const design = { ...designOf(m), pro: p }; delete design.style; return { ...m, design }; }

const lys = (c, k) => { const n = parseInt(c.slice(1), 16); return "#" + [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, "0")).join(""); };
/** Et facademateriale med husets fuge og forbandt. */
const medMur = (F, p) => (!erMuret(F) ? F : { ...F, forbandt: p.forbandt, joint: p.fuge ? FUGER[p.fuge].color || lys(F.color, 0.86) : F.joint });
/**
 * Hvilket materiale sidder hvor? { hoved, sider: { south, … }, under: { F, h } | null, gavl, sokkel: { h, F } | null }
 * En side med eget materiale gælder også gavltrekanten dér, medmindre gavlen har sit eget.
 */
export function flader(m) { const p = proOf(m), hoved = medMur(facadeOf(m), p), sider = {}; for (const s of Object.keys(SIDER)) sider[s] = p.sider[s] ? medMur(FACADES[p.sider[s]], p) : hoved;
  return { hoved, sider, under: p.delt ? { F: medMur(FACADES[p.delt.under], p), h: p.delt.h } : null, gavl: p.gavl ? medMur(FACADES[p.gavl], p) : null, sokkel: p.sokkel.h ? { h: p.sokkel.h, F: { navn: "Sokkel", color: p.sokkel.farve, pattern: "render" } } : null }; }
/** Lodret inddeling af en væg fra z0 til z1: [{ z0, z1, F, slags }] nedefra. */
export function zoner(m, side, z0, z1, fl = flader(m)) { const out = [], add = (a, b, F, slags) => { if (b - a > 1) out.push({ z0: a, z1: b, F, slags }); }; let z = z0;
  if (fl.sokkel && fl.sokkel.h > z) { const t = Math.min(z1, fl.sokkel.h); add(z, t, fl.sokkel.F, "sokkel"); z = t; } if (fl.under && fl.under.h > z) { const t = Math.min(z1, fl.under.h); add(z, t, fl.under.F, "under"); z = t; } add(z, z1, fl.sider[side] || fl.hoved, "hoved"); return out; }
export const gavlFlade = (m, side, fl = flader(m)) => fl.gavl || fl.sider[side] || fl.hoved;

// ---------------- 2D: detaljer om vinduer, langs murkronen og på hjørnerne ----------------
const K = "#1d1d1d", n0 = (v) => Math.round(v), R = (x, z, w, h, f, sw = 9, ekstra = "") => `<rect x="${n0(x)}" y="${n0(-(z + h))}" width="${n0(w)}" height="${n0(h)}" fill="${f}" stroke="${K}" stroke-width="${sw}"${ekstra}/>`;
/** Farven på en detalje: eget valg, ellers detaljens standard. */
export const detaljeFarve = (m, k) => { const p = proOf(m); return p.farver[k] || (k === "indfatning" ? INDFATNING[p.indfatning].color : k === "skodder" ? lys(rammeFarve(m), 0.86) : k === "rende" ? "#9aa0a6" : rammeFarve(m)) || "#f4f4f2"; };
/** Skoddernes bredde: et halvt vindue, men højst det, der er plads til (fri = afstand til nabo eller hjørne på hver side). */
export const skoddeBredde = (w, fri = Infinity) => { const b = Math.min(w / 2, 750, fri); return b >= 220 ? Math.round(b) : 0; };
/** Detaljerne om én åbning på facaden (tegnes under karmen). o: { u, sill, w, h, type }, fri: [venstre, højre] mm til nabo/hjørne. */
export function detaljer2d(m, o, F, fri = [Infinity, Infinity], p = proOf(m)) { const S = [], dor = o.type === "door", st = STIK[p.stik], ind = INDFATNING[p.indfatning], x = o.u, z = o.sill, top = z + o.h;
  if (st.h && (erMuret(F) || p.stik === "bjaelke")) { const h = st.h, c = p.stik === "bjaelke" ? "#d8d4ca" : lys(F.color, 0.9);
    if (p.stik === "bue") { const pil = Math.min(120, o.w * 0.08); S.push(`<path d="M${n0(x - 60)} ${n0(-top)}Q${n0(x + o.w / 2)} ${n0(-top - pil * 2)} ${n0(x + o.w + 60)} ${n0(-top)}L${n0(x + o.w + 110)} ${n0(-top - h)}Q${n0(x + o.w / 2)} ${n0(-top - h - pil * 2)} ${n0(x - 110)} ${n0(-top - h)}Z" fill="${c}" stroke="${K}" stroke-width="7"/>`); for (let u = x - 20; u < x + o.w + 20; u += 78) { const t = (u - x) / o.w, b = 4 * pil * t * (1 - t); S.push(`<path d="M${n0(u)} ${n0(-top - b)}l${n0((t - 0.5) * 80)} ${-h}" stroke="${F.joint || "#ddd"}" stroke-width="8"/>`); } }
    else { S.push(R(x - 115, top, o.w + 230, h, c, 7)); if (p.stik === "rulskifte") for (let u = x - 115 + 67; u < x + o.w + 110; u += 67) S.push(`<path d="M${n0(u)} ${n0(-top)}v${-h}" stroke="${F.joint || "#ddd"}" stroke-width="8"/>`); } }
  if (ind.b) { const b = ind.b, c = detaljeFarve(m, "indfatning"), bund = dor ? 0 : b; S.push(R(x - b, z - bund, o.w + 2 * b, o.h + b + bund, c, 8)); if (p.indfatning === "trae") S.push(`<path d="M${n0(x - b)} ${n0(-top)}h${n0(o.w + 2 * b)}" stroke="${K}" stroke-width="6"/>`); }
  if (p.skodder !== "ingen" && !dor && o.w <= 2000 && z >= 300) { const c = detaljeFarve(m, "skodder"), k = ind.b || 0; for (const s of [0, 1]) { const b = skoddeBredde(o.w, fri[s] - k - 60); if (!b) continue; const x0 = s ? x + o.w + k + 20 : x - k - 20 - b; S.push(R(x0, z, b, o.h, c, 10, ' class="skodde"'));
      if (p.skodder === "lamel") for (let q = z + 70; q < top - 60; q += 70) S.push(`<path d="M${n0(x0 + 45)} ${n0(-q)}h${n0(b - 90)}" stroke="${lys(c, 0.7)}" stroke-width="12"/>`); else if (p.skodder === "fyldning") S.push(R(x0 + 60, z + 70, b - 120, o.h * 0.42, "none", 9), R(x0 + 60, z + o.h * 0.42 + 140, b - 120, o.h * 0.58 - 210, "none", 9)); else { for (let q = x0 + 120; q < x0 + b - 40; q += 120) S.push(`<path d="M${n0(q)} ${n0(-z)}v${n0(-o.h)}" stroke="${lys(c, 0.7)}" stroke-width="8"/>`); for (const q of [0.15, 0.8]) S.push(R(x0 + 15, z + o.h * q, b - 30, 90, lys(c, 0.9), 7)); } } }
  return S.join(""); }
/** Gesims og hjørnebrædder på et vægstykke u0..u1 med murkrone i z1. */
export function kanter2d(m, u0, u1, z0, z1, p = proOf(m)) { const S = [], c = detaljeFarve(m, "indfatning"); if (p.hjoerner) for (const u of [u0, u1 - 140]) S.push(R(u, z0, 140, z1 - z0, p.farver.indfatning || rammeFarve(m), 8)); if (p.gesims) S.push(R(u0 - 40, z1 - 190, u1 - u0 + 80, 70, INDFATNING[p.indfatning].b ? c : "#f1ede3", 8), R(u0 - 70, z1 - 120, u1 - u0 + 140, 120, INDFATNING[p.indfatning].b ? c : "#f1ede3", 8)); return S.join(""); }

// ---------------- 3D ----------------
const PAT = { brick: 1, longbrick: 2, boardV: 3, boardH: 4, panel: 5, seam: 6, render: 7, slate: 8 }, FB = { loeber: 0, kvart: 1, kryds: 2, stablet: 3 };
/**
 * Tal til facadens shader: ni materialer (syd, øst, nord, vest, under, sokkel, gavl, og hvilke zoner der er i brug).
 * { n: 7, pat[], color[], joint[], forbandt, under (mm), sokkel (mm), gavlFra (mm, 1e9 = ingen egen gavl) }
 */
export function shaderData(m, H) { const f = flader(m), p = proOf(m), l = [f.sider.south, f.sider.east, f.sider.north, f.sider.west, f.under?.F || f.hoved, f.sokkel?.F || f.hoved, f.gavl || f.hoved];
  return { n: l.length, pat: l.map((q) => PAT[q.pattern] || 7), color: l.map((q) => q.color), joint: l.map((q) => q.joint || q.line || "#888888"), forbandt: FB[p.forbandt], under: f.under ? f.under.h : -1e9, sokkel: f.sokkel ? f.sokkel.h : -1e9, gavlFra: f.gavl ? H : 1e9 }; }
/** GLSL: farve og relief (gH, gR og rl kommer fra medRelief i cad-3d-parts.js) på facaden i punktet (h vandret, v lodret). Bruges af facadeMat i cad-ui.js. */
export const FACADE_GLSL = { hoved: `uniform int uPat[7]; uniform vec3 uCol[7]; uniform vec3 uJnt[7]; uniform int uForb; uniform vec3 uZon; varying vec3 vWP; varying vec3 vWN;
float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 facadeC(int pat, vec3 c0, vec3 jnt, float h, float v, float aw, float far){ vec3 c = c0;
  if (pat == 1 || pat == 2) { float cH = pat == 1 ? 66.0 : 50.0, L = pat == 1 ? 240.0 : 540.0, J = pat == 1 ? 12.0 : 10.0, row = floor(v / cH), off = mod(row, 2.0) * 0.5;
    if (uForb == 1) off = mod(row, 2.0) * 0.25; else if (uForb == 3) off = 0.0; else if (uForb == 2) { float q = mod(row, 4.0); if (mod(row, 2.0) > 0.5) { L *= 0.5; off = 0.5; } else off = q > 1.0 ? 0.5 : 0.0; }
    float hh = h + off * L, col = floor(hh / L), fx = mod(hh, L), fy = mod(v, cH), wx = max(fwidth(h), 0.3), wy = max(fwidth(v), 0.3), fjx = smoothstep(20.0, 95.0, wx), fjy = smoothstep(11.0, 34.0, wy); far = fjx * fjy;   // på en gavl set skråt ses rækkerne længe, selv om stenene flyder sammen
    float mort = max((1.0 - smoothstep(J - wx, J + wx, fx)) * (1.0 - fjx), (1.0 - smoothstep(J - wy, J + wy, fy)) * (1.0 - fjy) + 0.18 * fjy);
    float t1 = hsh(vec2(row, col)), t2 = hsh(vec2(col, row) + 17.0), korn = rl(vec2(hh, v) / 7.0), skjold = rl(vec2(h, v) / 1400.0);
    t1 = mix(t1, 0.5, fjx); t2 = mix(t2, 0.35, fjx); c0 = mix(c0, vec3(dot(c0, vec3(0.3, 0.59, 0.11))) * vec3(1.12, 1.0, 0.86), 0.36);
    c = c0 * 0.84 * (0.68 + 0.56 * t1) * (0.90 + 0.2 * korn); c = mix(c, c * vec3(1.14, 0.94, 0.80), t2 * 0.7); c = mix(c, c0 * vec3(0.42, 0.36, 0.38), step(0.93, t2) * 0.7);
    c = mix(c, jnt * vec3(0.47, 0.45, 0.41) * (0.82 + 0.3 * korn), mort * 0.92); c *= 0.88 + 0.22 * skjold; c *= 1.0 - 0.26 * smoothstep(420.0, 0.0, v + 120.0 * rl(vec2(h / 260.0, 3.0)));   // jordslåede sten nederst
    gH = -5.0 * mort + (korn * 1.4 + t1 * 2.0) * (1.0 - far); gR = 0.05 * korn;
    c = mix(c, mix(c0 * 0.78, jnt * 0.66, 0.16) * (0.88 + 0.22 * skjold), far);
  } else if (pat == 3 || pat == 4) { float t = pat == 3 ? h : v, f = mod(t, 150.0), ln = 1.0 - smoothstep(8.0 - aw, 8.0 + aw, f); c = c0 * (0.9 + 0.14 * hsh(vec2(floor(t / 150.0), 3.0))) * (1.0 - 0.6 * ln * (1.0 - far));
    vec2 aa = pat == 3 ? vec2(v / 420.0, h / 9.0) : vec2(h / 420.0, v / 9.0); float aare = rl(aa + floor(t / 150.0) * 7.0); c *= 1.0 + (aare - 0.5) * 0.24 * (1.0 - far); gH = (-14.0 * ln + aare * 1.2) * (1.0 - far);
  } else if (pat == 5) { float ln = max(1.0 - smoothstep(10.0 - aw, 10.0 + aw, mod(h, 1200.0)), 1.0 - smoothstep(10.0 - aw, 10.0 + aw, mod(v, 2400.0))); c = c0 * (1.0 - 0.45 * ln * (1.0 - far)) * (0.95 + 0.08 * hsh(vec2(floor(h / 1200.0), floor(v / 2400.0)))); gH = -10.0 * ln * (1.0 - far);
  } else if (pat == 6) { float ln = 1.0 - smoothstep(14.0 - aw, 14.0 + aw, mod(h, 500.0)); c = c0 * (1.0 + 0.25 * ln * (1.0 - far)); gH = 24.0 * ln * (1.0 - far);
  } else if (pat == 8) { float row = floor(v / 200.0), hh = h + mod(row, 2.0) * 150.0, ln = max(1.0 - smoothstep(6.0 - aw, 6.0 + aw, mod(hh, 300.0)), 1.0 - smoothstep(9.0 - aw, 9.0 + aw, mod(v, 200.0))); c = c0 * (0.86 + 0.26 * hsh(vec2(row, floor(hh / 300.0)))) * (1.0 - 0.5 * ln * (1.0 - far)); gH = -8.0 * ln * (1.0 - far);
  } else { float k = rl(vec2(h, v) / 5.0); c = c0 * (0.93 + 0.07 * rl(vec2(h, v) / 900.0) + 0.05 * rl(vec2(h, v) / 60.0)); gH = (k * 1.5 + rl(vec2(h, v) / 70.0) * 2.0) * (1.0 - smoothstep(3.0, 12.0, aw)); }
  return c; }
`, farve: `#include <color_fragment>
  { vec3 n = normalize(vWN); if (dot(n, cameraPosition - vWP) < 0.0) n = -n;
    if (abs(n.y) < 0.6) { bool ew = abs(n.x) > abs(n.z); float h = ew ? vWP.z : vWP.x, v = vWP.y, aw = max(max(fwidth(h), fwidth(v)), 0.3), far = smoothstep(11.0, 34.0, aw);
      int k = ew ? (n.x > 0.0 ? 1 : 3) : (n.z > 0.0 ? 0 : 2); if (v < uZon.y) k = 5; else if (v < uZon.x) k = 4; else if (v > uZon.z) k = 6;
      diffuseColor.rgb = facadeC(uPat[k], uCol[k], uJnt[k], h, v, aw, far); } else if (uPat[0] == 1 || uPat[0] == 2) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.33))), 0.35) * 0.6; }` };
/** Udstyret på én ydervæg w (fra stacked): se udstyrDele i design-udstyr.js. */
export function vaegUdstyr(m0, w, side, len, p = proOf(m0)) { if (!harUdstyr(p.udstyr)) return []; const H = m0.floorHeight || m0.wallHeight || 2600, muret = erMuret(flader(m0).sider[side]);
  return udstyrDele(w.openings || [], { u: p.udstyr, d: designOf(m0), side, len, H, dk: H + DECK, etager: w.annex ? 1 : floorsOf(m0), T: (w.thickness || 300) / 2, tag: coverOf(m0).color, stikH: p.stik !== "ingen" && (muret || p.stik === "bjaelke") ? STIK[p.stik].h : p.indfatning !== "ingen" ? INDFATNING[p.indfatning].b : 0 }); }
/** Kassens otte hjørner i tegningens koordinater (x, y, z op), også når den er skrå. Rækkefølge: bunden rundt, så toppen. */
export function hjoerner(k) { const ux = Math.cos(k.ang), uy = Math.sin(k.ang), c = Math.cos(k.tilt || 0), s = Math.sin(k.tilt || 0), out = []; for (const h of [-k.h / 2, k.h / 2]) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const A = (a * k.w) / 2, B = (b * k.d) / 2, b2 = B * c - h * s; out.push([k.x + ux * A - uy * b2, -k.z + uy * A + ux * b2, k.y + h * c + B * s]); } return out; }
const KASSE = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
/** Delens form i tegningens koordinater { pts, faces }: planter er runde buske, resten er kasser. */
export function krop(k) { if (k.slags === "planter") { const n = Math.max(2, Math.round(k.w / 170)), pts = [], faces = []; for (let i = 0; i < n; i++) { const du = -k.w / 2 + ((i + 0.5) * k.w) / n, q = kugle({ ...k, w: (k.w / n) * 1.25, h: k.h * (1.15 + 0.35 * (i % 2)), x: k.x + Math.cos(k.ang) * du, z: k.z - Math.sin(k.ang) * du }), o = pts.length; pts.push(...q.pts); faces.push(...q.faces.map((f) => f.map((v) => v + o))); } return { pts, faces }; } return k.slags === "blade" ? kugle(k) : { pts: hjoerner(k), faces: KASSE }; }
function kugle(k) { const N = 7, R = 4, c = Math.cos(k.ang), s = Math.sin(k.ang), P = (a, b, h) => [k.x + c * a - s * b, -k.z + s * a + c * b, k.y + h], pts = [P(0, 0, -k.h / 2)], faces = []; for (let r = 1; r < R; r++) { const v = -Math.PI / 2 + (r * Math.PI) / R; for (let i = 0; i < N; i++) { const t = (i * 2 * Math.PI) / N + r * 0.4, u = 1 + 0.12 * Math.sin(i * 5.1 + r * 3 + k.x); pts.push(P((k.w / 2) * Math.cos(v) * Math.cos(t) * u, (k.d / 2) * Math.cos(v) * Math.sin(t) * u, (k.h / 2) * Math.sin(v))); } } pts.push(P(0, 0, k.h / 2)); const T = pts.length - 1;
  for (let i = 0; i < N; i++) { const j = (i + 1) % N; faces.push([0, 1 + j, 1 + i]); for (let r = 0; r < R - 2; r++) faces.push([1 + r * N + i, 1 + r * N + j, 1 + (r + 1) * N + j, 1 + (r + 1) * N + i]); faces.push([T, T - N + i, T - N + j]); } return { pts, faces }; }
/**
 * De faste dele i 3D som kasser: [{ w, h, d, x, y (3D-højde, midte), z, ang, farve, slags }] – indfatning, skodder, stik, gesims, hjørnebrædder.
 * outward(w, m) giver ydersiden (outwardSign fra cad-build.js).
 */
export function kasser3d(m0, outward) { const m = stacked(m0), p = proOf(m0), fl = flader(m0), H = m0.wallHeight || 2600, out = []; if (!harPro(m0)) return out;
  const cInd = detaljeFarve(m0, "indfatning"), cSk = detaljeFarve(m0, "skodder"), ind = INDFATNING[p.indfatning], st = STIK[p.stik];
  for (const w of m.walls || []) { if (w.type === "int") continue; let g; try { g = wallGeom(w); } catch { continue; } const sg = outward(w, m0) || 1, T = (w.thickness || 300) / 2, nx = g.nx * sg, ny = g.ny * sg, ang = Math.atan2(g.uy, g.ux), side = Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? "east" : "west") : ny > 0 ? "north" : "south", F = fl.sider[side], z1 = w.h || (m._stacked ? m.wallHeight : H);
    const add = (du, z, b, h, d, farve, slags) => { const k = T + d / 2; out.push({ w: b, h, d, x: w.x1 + g.ux * du + nx * k, y: z + h / 2, z: -(w.y1 + g.uy * du + ny * k), ang, farve, slags }); };
    const ops = [...(w.openings || [])].sort((a, b) => a.pos - b.pos);
    if (p.gesims) { const c = ind.b ? cInd : "#f1ede3"; add(g.len / 2, z1 - 120, g.len + 2 * T + 140, 120, 70, c, "gesims"); add(g.len / 2, z1 - 190, g.len + 2 * T + 80, 70, 40, c, "gesims"); }
    if (p.hjoerner) for (const u of [-T + 70, g.len + T - 70]) add(u, 0, 140, z1, 28, p.farver.indfatning || rammeFarve(m0), "hjoerne");
    for (const [i, o] of ops.entries()) { const z = o.sill || 0, dor = o.type === "door"; if (st.h && (erMuret(F) || p.stik === "bjaelke")) add(o.pos, z + o.height, o.width + 230, st.h, 14, p.stik === "bjaelke" ? "#d8d4ca" : lys(F.color, 0.8), "stik");
      if (ind.b) { const b = ind.b, d = p.indfatning === "alu" ? 40 : 28; add(o.pos, z + o.height, o.width + 2 * b, b, d, cInd, "indfatning"); if (!dor) add(o.pos, z - b, o.width + 2 * b, b, d, cInd, "indfatning"); for (const s of [-1, 1]) add(o.pos + s * (o.width / 2 + b / 2), z, b, o.height, d, cInd, "indfatning"); }
      if (p.skodder !== "ingen" && !dor && o.width <= 2000 && z - (o.floor || 0) * ((m.floorHeight || H) + 300) >= 300) { const k = ind.b || 0, sam = (q) => q && Math.abs((q.floor || 0) - (o.floor || 0)) < 1; const forrige = [...ops.slice(0, i)].reverse().find(sam), naeste = ops.slice(i + 1).find(sam), fri = [o.pos - o.width / 2 - (forrige ? (forrige.pos + forrige.width / 2 + o.pos - o.width / 2) / 2 : -T), (naeste ? (naeste.pos - naeste.width / 2 + o.pos + o.width / 2) / 2 : g.len + T) - o.pos - o.width / 2];
        for (const [s, sgn] of [[0, -1], [1, 1]]) { const b = skoddeBredde(o.width, fri[s] - k - 60); if (!b) continue; const u = o.pos + sgn * (o.width / 2 + k + 20 + b / 2); add(u, z, b, o.height, 36, cSk, "skodde"); if (p.skodder === "lamel") for (let q = z + 70; q < z + o.height - 70; q += 110) add(u, q, b - 90, 26, 50, lys(cSk, 0.82), "skodde"); else for (const q of p.skodder === "fyldning" ? [0.08, 0.5, 0.92] : [0.18, 0.82]) add(u, z + o.height * q - 45, b, 90, 48, lys(cSk, 0.92), "skodde"); } } }
    for (const q of vaegUdstyr(m0, w, side, g.len, p)) { const f = ((q.fald || 0) * Math.PI) / 180, kk = T + q.ud + (q.d / 2) * Math.cos(f); out.push({ w: q.b, h: q.h, d: q.d, x: w.x1 + g.ux * q.u + nx * kk, y: q.z + q.h / 2 + (q.fald ? 120 : 0), z: -(w.y1 + g.uy * q.u + ny * kk), ang, tilt: q.fald ? -sg * f : 0, farve: q.farve, slags: q.slags, udstyr: true, F: q.F, glas: q.glas, tekst: q.tekst, sg }); }
  }
  return out; }

// ---------------- Mængder, pris og råd ----------------
/** Areal pr. materiale: [{ navn, slags, m2, kr }] – ydervæggen delt efter side, højde, sokkel og gavl (gavltrekanten regnes ekstra). */
export function materialer(m0) { if (!m0?.walls?.length) return []; const m = stacked(m0), H = m.wallHeight || 2600, fl = flader(m0), sum = new Map(), add = (F, slags, a) => { if (a <= 0) return; const k = F.navn + "|" + slags, e = sum.get(k) || { navn: F.navn, slags, m2: 0, kr: F.kr || 0 }; e.m2 += a / 1e6; sum.set(k, e); };
  const xs = m.walls.flatMap((w) => [w.x1, w.x2]), ys = m.walls.flatMap((w) => [w.y1, w.y2]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  for (const w of m.walls) { if (w.type === "int") continue; const v = Math.abs(w.x1 - w.x2) < Math.abs(w.y1 - w.y2), side = v ? ((w.x1 + w.x2) / 2 > cx ? "east" : "west") : (w.y1 + w.y2) / 2 > cy ? "north" : "south", L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    for (const z of zoner(m0, side, 0, w.h || H, fl)) { const hul = (w.openings || []).reduce((s, o) => s + o.width * Math.max(0, Math.min(z.z1, (o.sill || 0) + o.height) - Math.max(z.z0, o.sill || 0)), 0); add(z.F, z.slags, L * (z.z1 - z.z0) - hul); } }
  try { const g = mesh3d(m); for (const i of g.groups.wall || []) { let q = g.faces[i].v.map((k) => g.vertices[k]); if (!q.every((p) => p[2] >= H - 1) || !q.some((p) => p[2] > H + 1)) continue; const e1 = q[1].map((x, k) => x - q[0][k]), e2 = q[2].map((x, k) => x - q[0][k]), e3 = q[3] ? q[3].map((x, k) => x - q[0][k]) : e2, kryds = (a, b) => Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) / 2, x0 = q.reduce((s, p) => s + p[0], 0) / q.length, y0 = q.reduce((s, p) => s + p[1], 0) / q.length, ew = Math.max(...q.map((p) => p[0])) - Math.min(...q.map((p) => p[0])) < 10; add(gavlFlade(m0, ew ? (x0 > cx ? "east" : "west") : y0 > cy ? "north" : "south", fl), "gavl", kryds(e1, e2) + kryds(e2, e3)); } } catch {}
  return [...sum.values()].map((e) => ({ ...e, m2: Math.round(e.m2 * 10) / 10 })).filter((e) => e.m2 >= 0.1).sort((a, b) => b.m2 - a.m2); }
/** Udstyret på alle ydervægge. */
export function alleUdstyr(m0) { const m = stacked(m0), xs = m.walls.flatMap((w) => [w.x1, w.x2]), ys = m.walls.flatMap((w) => [w.y1, w.y2]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, p = proOf(m0); return m.walls.filter((w) => w.type !== "int").flatMap((w) => vaegUdstyr(m0, w, sideAf(w, cx, cy), Math.hypot(w.x2 - w.x1, w.y2 - w.y1), p)); }
const sideAf = (w, cx, cy) => (Math.abs(w.x1 - w.x2) < Math.abs(w.y1 - w.y2) ? ((w.x1 + w.x2) / 2 > cx ? "east" : "west") : (w.y1 + w.y2) / 2 > cy ? "north" : "south");
const SLAGS = { hoved: "", under: " (nederst)", gavl: " (gavl)", sokkel: "" };
/** Vejledende pris ekskl. moms med de avancerede valg. Detaljepriserne er skøn. { rows, total } */
export function prisPro(m, q = estimate(m)) { const c = designCost(m, q), p = proOf(m); if (!harPro(m)) return c;
  const rows = c.rows.filter((r) => !/^Facade:/.test(r.post)), M = materialer(m).filter((x) => x.kr), add = (post, n, enhed, kr) => { if (n > 0) rows.push({ post, mængde: Math.round(n * 10) / 10, enhed, beløb: Math.round(n * kr) }); };
  M.forEach((x) => rows.splice(0, 0, { post: `Facade: ${x.navn}${SLAGS[x.slags] || ""}`, mængde: x.m2, enhed: "m²", beløb: Math.round(x.m2 * x.kr) }));
  const O = stacked(m).walls.filter((w) => w.type !== "int").flatMap((w) => w.openings || []), V = O.filter((o) => o.type !== "door"), om = O.reduce((s, o) => s + 2 * (o.width + o.height), 0) / 1000;
  if (INDFATNING[p.indfatning].kr) add(`Indfatning: ${INDFATNING[p.indfatning].navn.toLowerCase()} (skøn)`, om, "m", INDFATNING[p.indfatning].kr); if (SKODDER[p.skodder].kr) add(`Skodder: ${SKODDER[p.skodder].navn.toLowerCase()} (skøn)`, V.filter((o) => o.width <= 2000 && (o.sill || 0) >= 300).length, "par", SKODDER[p.skodder].kr);
  if (p.stik !== "ingen") add(`Over åbninger: ${STIK[p.stik].navn.toLowerCase()} (skøn)`, O.reduce((s, o) => s + o.width, 0) / 1000, "m", 850); if (p.gesims) add("Gesims (skøn)", q.perimeter, "m", 950); if (p.sokkel.h) add("Sokkel, pudset (skøn)", (q.perimeter * p.sokkel.h) / 1000, "m²", 650); if (harUdstyr(p.udstyr)) rows.push(...udstyrPris(alleUdstyr(m), p.udstyr));
  return { rows, total: rows.reduce((s, r) => s + r.beløb, 0) }; }
const lave1sal = (m) => floorsOf(m) > 1 && stacked(m).walls.some((w) => w.type !== "int" && (w.openings || []).some((o) => o.floor && (o.sill || 0) - o.floor * ((m.floorHeight || m.wallHeight || 2600) + DECK) < 600));
const UDNAVN = { lamper: "Udelamper", nummer: "Husnummer", baldakin: "Baldakin", vaern: "Værn på 1. sal", baand: "Bånd mellem etagerne" }, SLAGSAF = { felt: "felt", kasser: "kasse", markiser: "markise", espalier: "espalier", lamper: "lampe", nummer: "nummer", baldakin: "baldakin", vaern: "vaern", baand: "baand" };
/** Hvilket af det valgte udstyr er der faktisk blevet plads til? */
export function oppe(m) { const s = new Set(alleUdstyr(m).map((k) => k.slags)); return new Set(Object.keys(SLAGSAF).filter((k) => s.has(SLAGSAF[k]))); }
/** Råd om de avancerede valg (tommelfingerregler). */
export function raad(m) { const p = proOf(m), f = flader(m), out = [], trae = (F) => /^boardV|^boardH/.test(F?.pattern || ""), nederst = f.under ? [f.under.F] : Object.values(f.sider);
  if (nederst.some(trae) && p.sokkel.h < 150) out.push({ level: "warn", text: "Træ helt nede ved terrænet bliver vådt af sprøjt. En sokkel på mindst 15 cm over gulv giver ca. 30 cm fri afstand til jorden." });
  if (p.delt && f.under && f.under.F.pattern === f.hoved.pattern && f.under.F.color === f.hoved.color) out.push({ level: "info", text: "Over- og underdel er samme materiale – skillelinjen kan ikke ses." });
  if (p.stik !== "ingen" && p.stik !== "bjaelke" && !Object.values(f.sider).some(erMuret)) out.push({ level: "info", text: "Murstik kan kun ses på tegl. Vælg en teglfacade eller en glat overligger." });
  const n = new Set([f.under?.F, f.gavl, ...Object.values(f.sider)].filter(Boolean).map((F) => F.navn)).size; if (n > 3) out.push({ level: "warn", text: `Facaden har ${n} materialer. To, højst tre, giver som regel et roligere hus.` });
  const U = p.udstyr; if (harUdstyr(U)) { const har = oppe(m), T = { felt: "to ens vinduer ved siden af hinanden", kasser: "vinduer med brystning mellem 50 og 150 cm", markiser: "vinduer eller glasdøre med plads over", espalier: "et lukket stykke mur på mindst 1,9 m", lamper: "en hoveddør med plads ved siden af", nummer: "en hoveddør med plads ved siden af", baldakin: "en hoveddør med plads over", vaern: "glasdøre eller lave vinduer på 1. sal", baand: "to etager" }; for (const [k, t] of Object.entries(T)) if (U[k] && !har.has(k)) out.push({ level: "info", text: `${UDNAVN[k] || STEDLIGT[k].navn}: ikke sat op. Det kræver ${t}${U[k] in SIDER ? ` på siden mod ${SIDER[U[k]].toLowerCase()}` : ""}.` }); }
  if (!U.vaern && lave1sal(m)) out.push({ level: "warn", text: "Der er en dør eller et lavt vindue på 1. sal uden værn. Den skal sikres mod fald, fx med et værn (Design → Udstyr)." });
  if (p.hjoerner && !Object.values(f.sider).some(trae)) out.push({ level: "info", text: "Hjørnebrædder hører til træfacader." });
  return out; }
/** Kort beskrivelse til tegninger og kort: "Rød tegl; nederst …; gavl …; sokkel 30 cm". */
export function beskriv(m) { const p = proOf(m), f = flader(m), T = [f.hoved.navn + (p.farver.facade ? ` i ${farveNavn(p.farver.facade)}` : "")]; if (f.under) T.push(`nederste ${(f.under.h / 1000).toFixed(1).replace(".", ",")} m ${f.under.F.navn.toLowerCase()}`); for (const [s, k] of Object.entries(p.sider)) T.push(`${SIDER[s].toLowerCase()} ${FACADES[k].navn.toLowerCase()}`); if (f.gavl) T.push(`gavl ${f.gavl.navn.toLowerCase()}`); if (p.sokkel.h) T.push(`sokkel ${p.sokkel.h} mm`); if (p.forbandt !== "loeber" && erMuret(f.hoved)) T.push(FORBANDT[p.forbandt].navn.toLowerCase()); if (p.stik !== "ingen") T.push(STIK[p.stik].navn.toLowerCase() + " over åbninger"); if (p.indfatning !== "ingen") T.push("indfatning: " + INDFATNING[p.indfatning].navn.toLowerCase()); if (p.skodder !== "ingen") T.push("skodder: " + SKODDER[p.skodder].navn.toLowerCase()); if (p.gesims) T.push("gesims"); if (p.hjoerner) T.push("hjørnebrædder"); const har = harUdstyr(p.udstyr) ? oppe(m) : new Set(), U = Object.fromEntries(Object.entries(p.udstyr).filter(([k]) => har.has(k))); for (const k of Object.keys(STEDLIGT)) if (U[k]) T.push(STEDLIGT[k].navn.toLowerCase() + (U[k] === "alle" ? "" : ` mod ${SIDER[U[k]].toLowerCase()}`)); if (U.baldakin) T.push(`baldakin (${BALDAKIN[U.baldakin].navn.toLowerCase()})`); if (U.lamper) T.push(`udelamper (${LAMPER[U.lamper].navn.toLowerCase()})`); if (U.baand) T.push("bånd mellem etagerne"); if (U.vaern) T.push("værn på 1. sal"); return T.join("; "); }
export const farveNavn = (c) => { const h = FARVER.find((f) => f.color === c), r = Object.values(FRAME_COLORS).find((f) => f.color === c); return h ? `${h.navn.toLowerCase()} (${h.kode})` : r ? r.navn.toLowerCase() : c; };

// ---------------- Forslag til netop dette hus ----------------
const FORSLAG = [
  { id: "teglgavl", navn: "Tegl og træ", ide: "Muren bliver tung og rolig nederst, og lærketræ i gavlen gør huset lettere.", d: { facade: "tegl_roed", cover: ["tegl_sort", "staal"], ramme: "sort" }, pro: { gavl: "trae_natur", fuge: "graa", sokkel: { h: 150 } } },
  { id: "hvidnordisk", navn: "Lys nordisk", ide: "Hvid puds, sorte rammer og natur-eg ved haven.", d: { facade: "puds_hvid", cover: ["staal", "tegl_sort"], ramme: "sort" }, pro: { sokkel: { h: 200, farve: "#575d5e" }, indfatning: "alu", gavl: "trae_natur" } },
  { id: "murermester", navn: "Murermester", ide: "Rød tegl i krydsforbandt med rulskifter, gesims og hvide vinduer – som de gode huse fra 1920'erne.", d: { facade: "tegl_roed", cover: ["tegl_roed", "beton", "staal"], ramme: "hvid" }, pro: { forbandt: "kryds", fuge: "lys", stik: "rulskifte", gesims: true, sokkel: { h: 250, farve: "#575d5e" } } },
  { id: "sorttrae", navn: "Sort træhus", ide: "Sort lodret træ på en lys sokkel med egetræsvinduer.", d: { facade: "trae_sort", cover: ["staal", "beton"], ramme: "eg" }, pro: { sokkel: { h: 250, farve: "#cbd0cc" }, hjoerner: false } },
  { id: "svensk", navn: "Svenskrød", ide: "Rødmalet træ med hvide hjørnebrædder, indfatninger og sokkel.", d: { facade: "trae_natur", cover: ["tegl_sort", "beton", "staal"], ramme: "hvid" }, pro: { farver: { facade: "#703731", indfatning: "#f1f0ea" }, indfatning: "trae", hjoerner: true, sokkel: { h: 250 } } },
  { id: "todelt", navn: "To materialer", ide: "Mørk tegl op til brystningen og lys puds ovenover.", d: { facade: "puds_hvid", cover: ["tegl_sort", "staal"], ramme: "antracit" }, pro: { delt: { under: "tegl_sort", h: 900 }, fuge: "moerk" } },
  { id: "gaard", navn: "Landlig", ide: "Kalket mur, mørkegrønne vinduer og skodder.", d: { facade: "vandskuret", cover: ["tegl_roed", "straa", "beton", "staal"], ramme: "groen" }, pro: { skodder: "fyldning", farver: { skodder: "#2f4a3a" }, sokkel: { h: 300, farve: "#383e42" }, gesims: true } },
  { id: "langsten", navn: "Moderne langsten", ide: "Langformat tegl med fuge i samme tone og smalle alurammer.", d: { facade: "tegl_lang", cover: ["zink", "staal", "tegl_sort"], ramme: "antracit" }, pro: { fuge: "ton", indfatning: "alu", stik: "bjaelke", farver: { indfatning: "#383e42" } } },
  { id: "groen", navn: "Rolig grøn", ide: "Resedagrønt vandret træ med creme indfatninger.", d: { facade: "trae_vandret", cover: ["beton", "staal", "tegl_sort"], ramme: "hvid" }, pro: { farver: { facade: "#6c7c59", indfatning: "#e9e0d2" }, indfatning: "trae", hjoerner: true, sokkel: { h: 250 } } },
];
/** Kun overflader, farver og detaljer: husets form, taghældning og vinduernes mål bliver, som de er. */
export function brugForslag(m, f) { const nu = coverOf(m), flat = !m.roof?.type || m.roof.type === "flat", pitch = flat ? (m.roof?.pitch ?? 2) : m.roof.pitch ?? 30, d = designOf(m), cover = flat ? d.cover : f.d.cover.find((k) => pitch >= COVERS[k].pitch[0] && pitch <= COVERS[k].pitch[1]) || Object.keys(COVERS).find((k) => COVERS[k].navn === nu.navn) || d.cover;
  return { ...m, design: { ...d, style: undefined, facade: f.d.facade, cover, window: { ...d.window, color: f.d.ramme }, pro: JSON.parse(JSON.stringify(f.pro)) } }; }
export const FORSLAG_NAVNE = FORSLAG.map(({ id, navn }) => ({ id, navn }));
/** Ét af forslagene sat på huset (uden pris). */
export const forslagEt = (m, id) => { const f = FORSLAG.find((x) => x.id === id), gavl = m.roof?.type && !["flat", "hip"].includes(m.roof.type); return f ? brugForslag(m, gavl ? f : { ...f, pro: { ...f.pro, gavl: undefined } }) : m; };
/** Åbningen [væg, nummer, etage] i tegningen; på 1. sal er målene fra etagens gulv. */
export function aabning(m, [wi, oi, e = 0] = []) { const w = m.walls?.[wi]; if (!e) return w?.openings?.[oi]; const k = m.walls.filter((x) => x.type !== "int").indexOf(w); return w && (m.levels?.[e]?.ext?.[k] || (w.openings || []).map(upperOpenings))[oi]; }
/** Forslag med pris og begrundelse: [{ id, navn, ide, m, total, passer[] }]. */
export function forslag(m) { if (!m?.walls?.length) return []; const q = estimate(m), pitch = m.roof?.pitch ?? 30, flat = !m.roof?.type || m.roof.type === "flat", gavl = !flat && m.roof.type !== "hip";
  return FORSLAG.map((f) => { const n = brugForslag(m, gavl ? f : { ...f, pro: { ...f.pro, gavl: undefined } }), passer = [flat ? "Det flade tag bliver, som det er." : `Taget på ${pitch}° passer til ${coverOf(n).navn.toLowerCase()}.`]; if (f.pro.gavl) passer.push(gavl ? "Huset har gavle, der kan få deres eget materiale." : "Huset har ingen gavle, så hele facaden er ens."); return { id: f.id, navn: f.navn, ide: f.ide, m: n, total: prisPro(n, q).total, passer, advarsler: [...designChecks(n), ...raad(n)].filter((x) => x.level !== "info").map((x) => x.text) }; }); }

// ---------------- Gemte designs ----------------
const NOEGLER = ["facade", "cover", "window", "door", "insMat", "pro", "style"];
export const gemte = (m) => (m?.designGemt || []).filter((g) => g?.design);
export function gemDesign(m, navn) { const d = designOf(m), design = Object.fromEntries(NOEGLER.filter((k) => d[k] !== undefined).map((k) => [k, d[k]])), l = gemte(m), nr = l.length + 1; return { ...m, designGemt: [...l.slice(-7), { id: "g" + (Math.max(0, ...l.map((g) => +String(g.id).slice(1) || 0)) + 1), navn: String(navn || "").trim().slice(0, 40) || `Design ${nr}`, design: JSON.parse(JSON.stringify(design)) }] }; }
export const sletDesign = (m, id) => ({ ...m, designGemt: gemte(m).filter((g) => g.id !== id) });
export const brugGemt = (m, id) => { const g = gemte(m).find((x) => x.id === id); return g ? { ...m, design: JSON.parse(JSON.stringify(g.design)) } : m; };

// ---------------- Ét vindue eller én dør ad gangen ----------------
/** Ret åbning oi i væg wi. ret: { width, height, sill, style }. hvem: "en" | "ens" (samme type og mål). Returnerer { m, antal } eller { fejl }. */
export function retAabning(m, wi, oi, ret, hvem = "en", etage = 0) {
  if (etage) { const yd = m.walls.map((w, i) => [w, i]).filter(([w]) => w.type !== "int"), k = yd.findIndex(([, i]) => i === wi), lv = m.levels?.[etage] || {}, ext = yd.map(([w], i) => lv.ext?.[i] || (w.openings || []).map(upperOpenings)); if (k < 0) return { fejl: "Åbningen findes ikke længere." };
    const u = retAabning({ ...m, walls: yd.map(([w], i) => ({ ...w, openings: ext[i] })) }, k, oi, ret, hvem); return u.fejl ? u : { antal: u.antal, m: { ...m, levels: { ...(m.levels || {}), [etage]: { ...lv, ext: u.m.walls.map((w) => w.openings) } } } }; }
  const o0 = m.walls?.[wi]?.openings?.[oi]; if (!o0) return { fejl: "Åbningen findes ikke længere." }; const H = m.wallHeight || 2600, ens = (o) => o.type === o0.type && Math.abs(o.width - o0.width) < 5 && Math.abs(o.height - o0.height) < 5 && Math.abs((o.sill || 0) - (o0.sill || 0)) < 5; let antal = 0, fejl = null;
  const walls = m.walls.map((w, i) => { if (w.type === "int" ? i !== wi : hvem === "en" && i !== wi) return w; const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), T = 100; const openings = (w.openings || []).map((o, j) => { if (!(i === wi && j === oi) && !(hvem === "ens" && ens(o))) return o; const n = { ...o }; for (const k of ["width", "height", "sill"]) if (ret[k] != null) n[k] = Math.round(+ret[k]); if (ret.style) n.style = ret.style;
      const mit = i === wi && j === oi, nej = (t) => { if (mit) fejl = t; return o; }; if (!(n.width >= 300 && n.height >= 300 && (n.sill || 0) >= 0)) return nej("Målene er for små."); if ((n.sill || 0) + n.height > H - 50) return nej(`Den går op over loftet: brystning og højde må højst være ${H - 50} mm tilsammen.`); if (n.pos - n.width / 2 < T || n.pos + n.width / 2 > L - T) return nej("Så bred kan den ikke være – den rammer hjørnet."); if ((w.openings || []).some((x, k) => k !== j && Math.abs(x.pos - n.pos) < (x.width + n.width) / 2 + 100)) return nej("Så bred kan den ikke være – den rammer naboen."); antal++; return n; }); return { ...w, openings }; });
  return fejl ? { fejl } : { m: { ...m, walls }, antal }; }

// ---------------- Ønsker med ord ----------------
const ORD_FARVE = [[/svenskrød|falurød|oxidrød/, "#703731"], [/antracit/, "#383e42"], [/resedagrøn|støvet grøn|salviegrøn/, "#6c7c59"], [/mosgrøn|mørkegrøn/, "#114232"], [/oliven/, "#50533c"], [/gråblå|mørkeblå/, "#2b3a44"], [/dueblå|lyseblå|blå/, "#637d96"], [/creme|cremehvid|råhvid/, "#e9e0d2"], [/okker|gul/, "#ba8f4c"], [/lysegrå/, "#cbd0cc"], [/mørkegrå/, "#575d5e"], [/grå/, "#939388"], [/brun/, "#442f29"], [/sort/, "#0e0e10"], [/hvid/, "#f1ece1"], [/grøn/, "#2f4a3a"], [/rød/, "#703731"]];
const ORD_MAT = [[/langsten|langformat|kolumba/, "tegl_lang"], [/sorte? (?:tegl|mursten)|mørk(?:e)? (?:tegl|mursten)/, "tegl_sort"], [/gule? (?:tegl|mursten)/, "tegl_gul"], [/hvide? (?:tegl|mursten)|blødstrøgen/, "tegl_blod"], [/tegl|mursten/, "tegl_roed"], [/brændt træ|shou/, "trae_brændt"], [/sort(?:e|malet)? træ|sorte brædder/, "trae_sort"], [/vandret/, "trae_vandret"], [/lærk|naturtræ|træbeklæd|\btræ\b|brædder/, "trae_natur"], [/kalket|vandskur/, "vandskuret"], [/grå puds/, "puds_graa"], [/puds|pudset/, "puds_hvid"], [/fibercement|eternit/, "fibercement"], [/zink/, "zink"], [/corten|rust/, "cortenstaal"], [/skifer/, "skifer"]];
const ORD_TAG = [[/røde? (?:vinge)?tegl/, "tegl_roed"], [/sorte? tegl|glasered/, "tegl_sort"], [/tegl/, "tegl_roed"], [/skifer/, "skifer"], [/zink/, "zink"], [/stål/, "staal"], [/strå/, "straa"], [/sedum|grønt tag/, "sedum"], [/bølge|fibercement|eternit/, "fibercement"], [/beton/, "beton"], [/pap/, "tagpap"], [/solcelle/, "solcelle"]];
/**
 * "hvid puds, lærk i gavlen, sorte vinduer og sokkel på 30 cm" → nyt design. Hver del af sætningen læses for sig.
 * Returnerer { m, gjort: [tekst], ikke: [de dele, der ikke blev forstået] }.
 */
export function designFraTekst(m, tekst, { buildFn = null } = {}) { const dele = String(tekst || "").toLowerCase().replace(/(\d),(\d)/g, "$1.$2").split(/,|;|\.(?!\d)|\n|\bmen\b|\bog\b(?= (?:\S+ ){0,3}(?:vindue|ramme|tag|gavl|sokkel|skodde|indfatning|dør|gesims|hjørne|fuge|rulskifte|facade|hoveddør|nederst|puds|træ|tegl))/).map((s) => s.trim()).filter(Boolean), gjort = [], ikke = []; let n = m; const find = (l, t) => l.find(([re]) => re.test(t))?.[1], pro = (p, t) => { n = medPro(n, p); gjort.push(t); };
  const uds = (u, t) => pro({ udstyr: u }, t), mod = (s) => (s ? ` mod ${SIDER[s].toLowerCase()}` : ""), maal = (t) => { const q = /(\d+(?:\.\d+)?)\s*(mm|cm|m)\b/.exec(t); return q ? Math.round(+q[1] * { mm: 1, cm: 10, m: 1000 }[q[2]]) : null; }, nej = (t) => /\b(?:ingen|uden|fjern|væk)\b/.test(t);
  for (const t of dele) { const c = find(ORD_FARVE, t), mat = find(ORD_MAT, t), h = maal(t), side = Object.entries({ south: /\bsyd/, north: /\bnord/, east: /\bøst/, west: /\bvest/ }).find(([, re]) => re.test(t))?.[0];
    if (/markise/.test(t)) uds({ markiser: nej(t) ? null : side || "alle", ...(c && !nej(t) ? { stof: c } : {}) }, nej(t) ? "Markiserne er væk" : "Markiser" + mod(side)); else if (/altankasse|blomsterkasse|blomster/.test(t)) uds({ kasser: nej(t) ? null : side || "alle" }, nej(t) ? "Altankasserne er væk" : "Altankasser" + mod(side));
    else if (/espalier|klatreplante|efeu|vedbend/.test(t)) uds({ espalier: nej(t) ? null : side || "alle" }, nej(t) ? "Espalier er væk" : "Espalier" + mod(side)); else if (/lampe|udelys|udendørslys/.test(t)) uds({ lamper: nej(t) ? null : /klassisk|stald|gammel/.test(t) ? "klassisk" : "opned" }, nej(t) ? "Lamperne er væk" : "Lamper ved hoveddøren");
    else if (/baldakin|halvtag|udhæng over (?:hoved)?dør/.test(t)) uds({ baldakin: nej(t) ? null : /glas/.test(t) ? "glas" : /skrå|tegl/.test(t) ? "skraa" : "flad" }, nej(t) ? "Baldakinen er væk" : "Baldakin over hoveddøren"); else if (/husnummer|nummer \d/.test(t)) { const q = /(\d{1,4} ?[a-zæøå]?)\b/.exec(t)?.[1]; if (q || nej(t)) uds({ nummer: nej(t) ? null : q }, nej(t) ? "Husnummeret er væk" : `Husnummer ${q.toUpperCase()}`); else ikke.push(t); }
    else if (/mellem vindue/.test(t)) uds({ felt: nej(t) ? null : side || "alle", ...(mat && !nej(t) ? { feltmat: mat } : {}) }, nej(t) ? "Felterne er væk" : "Felter mellem vinduerne"); else if (/værn/.test(t)) uds({ vaern: !nej(t) || null }, nej(t) ? "Værnet er væk" : "Værn på 1. sal");
    else if (/skodde/.test(t)) pro(nej(t) ? { skodder: null } : { skodder: /lamel/.test(t) ? "lamel" : /bræt|bræd/.test(t) ? "braedder" : "fyldning", ...(c ? { farver: { skodder: c } } : {}) }, nej(t) ? "Skodderne er væk" : `Skodder${c ? ` i ${farveNavn(c)}` : ""}`);
    else if (/indfatning|ramme om|vinduesramme om/.test(t)) pro(nej(t) ? { indfatning: null } : { indfatning: /puds/.test(t) ? "puds" : /tegl/.test(t) ? "tegl" : /alu|slank/.test(t) ? "alu" : "trae", ...(c ? { farver: { indfatning: c } } : {}) }, nej(t) ? "Indfatningerne er væk" : `Indfatninger${c ? ` i ${farveNavn(c)}` : ""}`);
    else if (/sokkel/.test(t)) pro({ sokkel: nej(t) ? { h: 0 } : { h: h || proOf(n).sokkel.h || 250, ...(c ? { farve: c } : {}) } }, nej(t) ? "Soklen er skjult" : `Sokkel på ${(h || proOf(n).sokkel.h || 250) / 10} cm`);
    else if (/rulskifte|stik\b|buede?/.test(t)) pro({ stik: nej(t) ? null : /bue/.test(t) ? "bue" : "rulskifte" }, nej(t) ? "Murstikkene er væk" : /bue/.test(t) ? "Buede stik over åbningerne" : "Rulskifte over åbningerne");
    else if (/gesims/.test(t)) pro({ gesims: !nej(t) }, nej(t) ? "Gesimsen er væk" : "Gesims langs murkronen"); else if (/hjørne(?:bræ|liste)/.test(t)) pro({ hjoerner: !nej(t) }, nej(t) ? "Hjørnebrædderne er væk" : "Hjørnebrædder");
    else if (/krydsforbandt/.test(t)) pro({ forbandt: "kryds" }, "Krydsforbandt"); else if (/stablet/.test(t)) pro({ forbandt: "stablet" }, "Stablet forbandt");
    else if (/fuge/.test(t)) pro({ fuge: /mørk|sort/.test(t) ? "moerk" : /grå/.test(t) ? "graa" : /ton/.test(t) ? "ton" : "lys" }, "Ny fugefarve");
    else if (/gavl/.test(t) && (mat || nej(t))) pro({ gavl: nej(t) ? null : mat }, nej(t) ? "Gavlen følger facaden" : `Gavl i ${FACADES[mat].navn.toLowerCase()}`);
    else if (/nederst|underdel|forneden|bund/.test(t) && (mat || nej(t))) pro({ delt: nej(t) ? null : { under: mat, h: h || 1000 } }, nej(t) ? "Ét materiale i hele højden" : `Nederste ${((h || 1000) / 1000).toFixed(1).replace(".", ",")} m i ${FACADES[mat].navn.toLowerCase()}`);
    else if (/vindue|ramme|karm/.test(t) && c) { const k = Object.keys(FRAME_COLORS).find((q) => new RegExp({ hvid: "hvid", sort: "sort", antracit: "antracit", graa: "grå", eg: "\\beg", groen: "grøn" }[q]).test(t)); n = applyDesign(medPro(n, { farver: { ramme: k ? null : c } }), k ? { window: { color: k } } : {}); gjort.push(`Vinduer i ${k ? FRAME_COLORS[k].navn.toLowerCase() : farveNavn(c)}`); }
    else if (/vindue/.test(t) && Object.entries(WINDOWS).some(([, w]) => t.includes(w.navn.toLowerCase().split(/[ (]/)[0])) || /sprosse|dannebrog/.test(t)) { const k = /dannebrog/.test(t) ? "dannebrog" : /sprosse/.test(t) ? "sprosser" : Object.keys(WINDOWS).find((q) => t.includes(WINDOWS[q].navn.toLowerCase().split(/[ (]/)[0])); n = applyDesign(n, { window: { style: k } }); gjort.push(`Vinduestype: ${WINDOWS[k].navn.toLowerCase()}`); }
    else if (/dør/.test(t) && c) pro({ farver: { doer: c } }, `Hoveddør i ${farveNavn(c)}`);
    else if (/\btag/.test(t) && !/gavl/.test(t) && find(ORD_TAG, t)) { const k = find(ORD_TAG, t); n = applyDesign(medPro(n, { farver: { tag: null } }), { cover: k }); gjort.push(`Tag: ${COVERS[k].navn.toLowerCase()}`); } else if (/\btag/.test(t) && c) pro({ farver: { tag: c } }, `Taget i ${farveNavn(c)}`);
    else if (side && mat) pro({ sider: { [side]: mat } }, `${SIDER[side]}siden i ${FACADES[mat].navn.toLowerCase()}`);
    else if (mat) { n = applyDesign(medPro(n, { farver: { facade: null } }), { facade: mat }); gjort.push(`Facade: ${FACADES[mat].navn.toLowerCase()}`); const f = c && /malet|male|i farven/.test(t) ? c : null; if (f) n = medPro(n, { farver: { facade: f } }); }
    else if (/facade|hus|mur|væg/.test(t) && c) pro({ farver: { facade: c } }, `Facaden i ${farveNavn(c)}`);
    else { const s = Object.entries(STYLES).find(([k, v]) => t.includes(k.replace("_", " ")) || t.includes(v.navn.toLowerCase())); if (s) { n = applyDesign(n, { style: s[0] }, { buildFn }); gjort.push(`Stil: ${s[1].navn}`); } else ikke.push(t); } }
  return { m: n, gjort, ikke }; }
