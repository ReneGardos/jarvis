import { planDele } from "./familier.js";
import { KATALOG, tingAf } from "./moebel-katalog.js";
// Inventar og møbler: katalog, plansymboler (som på en arkitekttegning), automatisk møblering pr. rum og redigering
// (flyt, drej, ret mål, slet). Elementerne ligger i m.items = [{ id, type, x, y, w, d, rot }] (x,y = midtpunkt i mm,
// rot i grader mod uret: 0/90/180/270). Rene funktioner – testes i node.

export const CATALOG = {
  loftslem:   { navn: "Loftslem", w: 600, d: 1200, h: 20, kat: "Teknik", color: 0xe9e6de },
  radiator:   { navn: "Radiator", w: 1000, d: 110, h: 600, kat: "Teknik", color: 0xf2f2f0 },
  teknik:     { navn: "Varmeunit/teknikskab", w: 600, d: 600, h: 2000, kat: "Teknik", color: 0xdfe3e6 },
  tumbler:    { navn: "Tørretumbler", w: 600, d: 600, h: 850, kat: "Bryggers", color: 0xf2f2f0 },
  opvask:     { navn: "Opvaskemaskine", w: 600, d: 600, h: 850, kat: "Køkken", color: 0xd9dde0 },
  komfur:     { navn: "Komfur/ovn", w: 600, d: 600, h: 900, kat: "Køkken", color: 0x3a3d42 },
  seng2:      { navn: "Dobbeltseng", w: 1800, d: 2000, h: 500, kat: "Sove", color: 0xe8e2d8 },
  seng1:      { navn: "Enkeltseng", w: 900, d: 2000, h: 500, kat: "Sove", color: 0xe8e2d8 },
  natbord:    { navn: "Natbord", w: 450, d: 400, h: 500, kat: "Sove", color: 0xb08a5e },
  garderobe:  { navn: "Garderobe", w: 1200, d: 600, h: 2100, kat: "Sove", color: 0xf1efea },
  sofa:       { navn: "Sofa", w: 2400, d: 900, h: 800, kat: "Stue", color: 0x6f7682 },
  sofabord:   { navn: "Sofabord", w: 1200, d: 600, h: 450, kat: "Stue", color: 0xb08a5e },
  lænestol:   { navn: "Lænestol", w: 800, d: 800, h: 800, kat: "Stue", color: 0x6f7682 },
  tvbord:     { navn: "Tv-møbel", w: 1800, d: 400, h: 500, kat: "Stue", color: 0x3b3e44 },
  spisebord:  { navn: "Spisebord (6)", w: 1800, d: 900, h: 750, kat: "Køkken", color: 0xb08a5e },
  koekken:    { navn: "Køkkenrække", w: 2400, d: 600, h: 900, kat: "Køkken", color: 0xf1efea },
  koekkenoe:  { navn: "Køkkenø", w: 2000, d: 900, h: 900, kat: "Køkken", color: 0xf1efea },
  koeleskab:  { navn: "Køleskab", w: 600, d: 650, h: 1850, kat: "Køkken", color: 0xdfe3e7 },
  toilet:     { navn: "Toilet", w: 400, d: 650, h: 450, kat: "Bad", color: 0xfafafa },
  haandvask:  { navn: "Håndvask", w: 600, d: 450, h: 850, kat: "Bad", color: 0xfafafa },
  bruser:     { navn: "Bruseniche", w: 900, d: 900, h: 30, kat: "Bad", color: 0xd6dde3 },
  badekar:    { navn: "Badekar", w: 1700, d: 750, h: 550, kat: "Bad", color: 0xfafafa },
  vask:       { navn: "Vaskemaskine", w: 600, d: 600, h: 850, kat: "Bad", color: 0xeceff2 },
  skrivebord: { navn: "Skrivebord", w: 1400, d: 700, h: 740, kat: "Kontor", color: 0xb08a5e },
  reol:       { navn: "Reol", w: 800, d: 350, h: 1900, kat: "Kontor", color: 0xb08a5e },
  // Flere møbler i rigtige mål (typiske handelsmål) – bruges af "indret i dansk design"
  sofa2:      { navn: "Sofa, 2 pers.", w: 1700, d: 880, h: 780, kat: "Stue", color: 0x7d8a94 },
  hjoernesofa:{ navn: "Hjørnesofa", w: 2800, d: 2000, h: 780, kat: "Stue", color: 0x7d8a94 },
  skaenk:     { navn: "Skænk", w: 1800, d: 450, h: 750, kat: "Stue", color: 0xc9a77a },
  taeppe:     { navn: "Tæppe 170 × 240", w: 2400, d: 1700, h: 12, kat: "Stue", color: 0xcfc8ba },
  gulvlampe:  { navn: "Gulvlampe", w: 400, d: 400, h: 1500, kat: "Stue", color: 0x23262a },
  plante:     { navn: "Stor plante", w: 500, d: 500, h: 1400, kat: "Stue", color: 0x5f7f56 },
  spisebord4: { navn: "Spisebord (4)", w: 1400, d: 850, h: 740, kat: "Køkken", color: 0xc9a77a },
  spisebord8: { navn: "Plankebord (8)", w: 2400, d: 1000, h: 740, kat: "Køkken", color: 0xc9a77a },
  rundbord:   { navn: "Rundt spisebord Ø120", w: 1200, d: 1200, h: 740, kat: "Køkken", color: 0xc9a77a },
  pendel:     { navn: "Pendel over bord", w: 450, d: 450, h: 300, kat: "Køkken", color: 0x23262a },
  hoejskab:   { navn: "Højskab med ovn", w: 600, d: 600, h: 2100, kat: "Køkken", color: 0xf1efea },
  seng160:    { navn: "Dobbeltseng 160", w: 1600, d: 2000, h: 500, kat: "Sove", color: 0xe8e2d8 },
  seng140:    { navn: "Seng 140", w: 1400, d: 2000, h: 500, kat: "Sove", color: 0xe8e2d8 },
  kommode:    { navn: "Kommode", w: 1000, d: 450, h: 800, kat: "Sove", color: 0xc9a77a },
  vaskeskab:  { navn: "Vaskeskab 120 med to vaske", w: 1200, d: 480, h: 850, kat: "Bad", color: 0xc9a77a },
  badekarfrit:{ navn: "Fritstående badekar", w: 1700, d: 800, h: 580, kat: "Bad", color: 0xfafafa },
  haandklaede:{ navn: "Håndklædetørrer", w: 500, d: 100, h: 1200, kat: "Bad", color: 0xc3c8cc },
  egen:       { navn: "Egen ting", w: 600, d: 600, h: 900, kat: "Egne", color: 0xb9bec6 },
  tagvindue:  { navn: "Tagvindue 78 × 118", w: 780, d: 835, h: 60, kat: "Tagetage", color: 0x8fb8d8 },   // d er målt vandret; vinduet følger tagets hældning
  kvist:      { navn: "Kvist", w: 1600, d: 1600, h: 2300, kat: "Tagetage", color: 0xe8e2d6 },
  trappe:     { navn: "Trappe (lige)", w: 900, d: 3000, h: 2600, kat: "Bygning", color: 0xc9a77a },
};
// Møblerne fra kataloget kan slås op som alle andre (navn og mål), men tælles ikke med i de gamle lister
for (const k of KATALOG) Object.defineProperty(CATALOG, k.type, { value: { navn: k.navn, w: k.w, d: k.d, h: k.h, kat: k.kat, color: 0xcfc6b8, fam: k.fam, frit: k.frit }, enumerable: false });
export const KATEGORIER = ["Sove", "Stue", "Køkken", "Bad", "Kontor", "Bygning", "Tagetage"];

const uid = () => Math.random().toString(36).slice(2, 9);
const r1 = (v) => Math.round(v);
const clone = (m) => JSON.parse(JSON.stringify(m));
const norm = (rot) => ((Math.round((rot || 0) / 90) * 90) % 360 + 360) % 360;

/** Loftslamper hænger fra husets eget loft. */
const katalogTing = (type, m) => { const t = tingAf(type); if (t?.fam === "loftslampe" && m.wallHeight) t.p.loft = Math.round(m.wallHeight); return t; };
export function addItem(m, type, [x, y], over = {}) {
  const c = CATALOG[type]; if (!c) throw new Error("Ukendt møbel");
  const n = clone(m);
  (n.items ||= []).push({ id: uid(), ...(katalogTing(type, m) || { type, w: c.w, d: c.d }), x: r1(x), y: r1(y), rot: 0, ...over });
  return n;
}
const find = (m, id) => { const i = (m.items || []).findIndex((t) => t.id === id); if (i < 0) throw new Error("Møblet findes ikke"); return i; };
export function moveItem(m, id, [x, y]) { const n = clone(m), i = find(n, id); n.items[i].x = r1(x); n.items[i].y = r1(y); return n; }
export function rotateItem(m, id, by = 90) { const n = clone(m), i = find(n, id); n.items[i].rot = norm((n.items[i].rot || 0) + by); return n; }
export function updateItem(m, id, patch) {
  const n = clone(m), i = find(n, id);
  for (const k of ["w", "d"]) if (patch[k] != null) { const v = +patch[k]; if (!(v >= 100 && v <= 8000)) throw new Error("Mål skal være 100–8000 mm"); n.items[i][k] = r1(v); }
  if (patch.rot != null) n.items[i].rot = norm(patch.rot);
  return n;
}
export function removeItem(m, id) { const n = clone(m); n.items = (n.items || []).filter((t) => t.id !== id); return n; }

/** Elementets omsluttende rektangel i modelkoordinater (bruges til at ramme det med et tryk). */
export function itemBox(t) {
  const q = norm(t.rot) % 180 === 90, w = q ? t.d : t.w, d = q ? t.w : t.d;
  return { x0: t.x - w / 2, y0: t.y - d / 2, x1: t.x + w / 2, y1: t.y + d / 2 };
}
export const hitItem = (m, [x, y], pad = 0) => [...(m.items || [])].reverse().find((t) => { const b = itemBox(t); return x >= b.x0 - pad && x <= b.x1 + pad && y >= b.y0 - pad && y <= b.y1 + pad; }) || null;

/**
 * Plansymbol som SVG-gruppe. Tegnes i elementets egne koordinater (centreret, y nedad i SVG), roteres og flyttes.
 * cls styrer farver i editoren (mørk) og på tegningsarket (lyst). sw = stregtykkelse.
 */
export function symbolSVG(t, { sw = 14, cls = "it" } = {}) {
  const w = t.w, d = t.d, hw = w / 2, hd = d / 2, R = (x, y, ww, hh, rx = 0, k = "") => `<rect class="${k}" x="${x}" y="${y}" width="${ww}" height="${hh}" rx="${rx}"/>`;
  const C = (x, y, r, k = "") => `<circle class="${k}" cx="${x}" cy="${y}" r="${r}"/>`;
  const Lp = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  const s = [];
  // Dynens kant og den ombukkede flig, hynder i en sofa, og en stol med ryg (vender mod bordet, v = drejning)
  const dyne = () => `<path d="M${-hw} ${-hd + 560}H${hw}M${-hw} ${-hd + 760}H${hw}M${hw} ${-hd + 760}L${hw - Math.min(420, w * 0.4)} ${-hd + 760 + Math.min(420, w * 0.4)}L${hw} ${-hd + 760 + Math.min(420, w * 0.4)}" fill="none"/>`;
  const hynder = (n) => { const a = 150, ww = (w - 2 * a) / n; for (let i = 0; i < n; i++) s.push(R(-hw + a + ww * i, -hd + 330, ww, d - 330, 50, "soft"), R(-hw + a + ww * i + 25, -hd + 170, ww - 50, 190, 60, "soft")); s.push(Lp(-hw + a, -hd + 200, -hw + a, hd), Lp(hw - a, -hd + 200, hw - a, hd)); };
  const stol = (x, y, v) => s.push(`<g transform="translate(${Math.round(x)} ${Math.round(y)}) rotate(${Math.round(v)})">${R(-215, -210, 430, 420, 60, "soft")}${R(-215, -235, 430, 60, 25, "soft")}</g>`);
  const hane = (x, y) => s.push(C(x, y, 22), Lp(x, y, x, y + 110));
  switch (t.fam ? "egen" : t.type) {
    case "seng2": case "seng1": {
      s.push(R(-hw, -hd, w, d, 40));
      const pw = t.type === "seng2" ? hw - 150 : w - 200;
      if (t.type === "seng2") s.push(R(-hw + 100, -hd + 80, pw, 380, 60, "soft"), R(50, -hd + 80, pw, 380, 60, "soft")); else s.push(R(-hw + 100, -hd + 80, pw, 380, 60, "soft"));
      s.push(dyne());
      break;
    }
    case "sofa2": s.push(R(-hw, -hd, w, d, 80)); hynder(2); break;
    case "hjoernesofa": s.push(`<path d="M${-hw} ${-hd}H${hw}V${hd}H${hw - 950}V${-hd + 950}H${-hw}Z"/>`, `<path class="soft" d="M${-hw + 150} ${-hd + 220}H${hw - 220}V${hd - 60}H${hw - 890}V${-hd + 890}H${-hw + 150}Z"/>`); break;
    case "rundbord": s.push(C(0, 0, hw)); for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2 + Math.PI / 4; stol(Math.cos(a) * (hw + 150), Math.sin(a) * (hw + 150), (a * 180) / Math.PI + 90); } break;
    case "spisebord4": case "spisebord8": { s.push(R(-hw, -hd, w, d, 30)); const n = t.type === "spisebord8" ? 4 : 2; for (let i = 0; i < n; i++) for (const sg of [-1, 1]) stol(-hw + (w * (i + 0.5)) / n, sg * (hd + 170), sg > 0 ? 180 : 0); break; }
    case "taeppe": s.push(`<rect class="soft" x="${-hw}" y="${-hd}" width="${w}" height="${d}" rx="20" stroke-dasharray="${sw * 4} ${sw * 3}"/>`); break;
    case "pendel": s.push(`<circle cx="0" cy="0" r="${hw}" fill="none" stroke-dasharray="${sw * 3} ${sw * 2}"/>`, Lp(-90, 0, 90, 0), Lp(0, -90, 0, 90)); break;
    case "gulvlampe": s.push(C(0, 0, hw), C(0, 0, 60, "soft")); break;
    case "plante": s.push(C(0, 0, hw, "soft"), `<path d="M0 ${-hw}V${hw}M${-hw} 0H${hw}M${-hw * 0.7} ${-hw * 0.7}L${hw * 0.7} ${hw * 0.7}M${-hw * 0.7} ${hw * 0.7}L${hw * 0.7} ${-hw * 0.7}" fill="none"/>`); break;
    case "skaenk": case "kommode": s.push(R(-hw, -hd, w, d, 20), Lp(-hw / 3, -hd, -hw / 3, hd), Lp(hw / 3, -hd, hw / 3, hd)); break;
    case "hoejskab": s.push(R(-hw, -hd, w, d, 10), Lp(-hw, -hd, hw, hd), Lp(-hw, hd, hw, -hd)); break;
    case "seng160": case "seng140": { s.push(R(-hw, -hd, w, d, 40), R(-hw + 100, -hd + 80, hw - 150, 380, 60, "soft"), R(50, -hd + 80, hw - 150, 380, 60, "soft"), dyne()); break; }
    case "vaskeskab": s.push(R(-hw, -hd, w, d, 20), `<ellipse class="soft" cx="${-hw / 2}" cy="20" rx="${hw / 2 - 90}" ry="${hd - 90}"/>`, `<ellipse class="soft" cx="${hw / 2}" cy="20" rx="${hw / 2 - 90}" ry="${hd - 90}"/>`); break;
    case "badekarfrit": s.push(R(-hw, -hd, w, d, hd), R(-hw + 90, -hd + 90, w - 180, d - 180, hd - 90, "soft")); break;
    case "haandklaede": s.push(R(-hw, -hd, w, d, 20), Lp(-hw + 80, 0, hw - 80, 0)); break;
    case "sofa": s.push(R(-hw, -hd, w, d, 80)); hynder(3); break;
    case "lænestol": s.push(R(-hw, -hd, w, d, 80)); hynder(1); break;
    case "spisebord": {
      s.push(R(-hw, -hd, w, d, 30));
      for (let i = 0; i < 3; i++) { const x = -hw + w * (i + 0.5) / 3; stol(x, -hd - 170, 0); stol(x, hd + 170, 180); }
      break;
    }
    case "koekken": {
      s.push(R(-hw, -hd, w, d));
      { const n = Math.max(2, Math.round(w / 600)); for (let i = 1; i < n; i++) s.push(Lp(-hw + (w * i) / n, hd - 60, -hw + (w * i) / n, hd)); s.push(Lp(-hw, hd - 60, hw, hd - 60)); }
      s.push(R(-hw + w * 0.18, -hd + 80, 520, 400, 40, "soft"), C(-hw + w * 0.18 + 260, -hd + 290, 26)); hane(-hw + w * 0.18 + 260, -hd + 110);
      for (const [dx, dy] of [[0, 0], [280, 0], [0, 260], [280, 260]]) s.push(C(hw - w * 0.25 + dx - 140, -hd + 170 + dy, dx === dy ? 95 : 75), C(hw - w * 0.25 + dx - 140, -hd + 170 + dy, 34));
      break;
    }
    case "koekkenoe": s.push(R(-hw, -hd, w, d, 20), Lp(-hw, 0, hw, 0)); break;
    case "koeleskab": s.push(R(-hw, -hd, w, d), Lp(-hw, -hd, hw, hd), Lp(hw, -hd, -hw, hd)); break;
    case "toilet": s.push(R(-hw + 20, -hd, w - 40, 180, 30), `<ellipse cx="0" cy="${-hd + 180 + (d - 180) / 2}" rx="${hw - 10}" ry="${(d - 180) / 2}"/>`); break;
    case "haandvask": s.push(R(-hw, -hd, w, d, 40), `<ellipse class="soft" cx="0" cy="${hd * 0.15}" rx="${hw * 0.65}" ry="${hd * 0.55}"/>`, C(0, hd * 0.15, 22)); hane(0, -hd + 60); break;
    case "bruser": s.push(R(-hw, -hd, w, d), Lp(-hw, -hd, hw, hd), Lp(hw, -hd, -hw, hd), C(0, 0, 45)); break;
    case "badekar": s.push(R(-hw, -hd, w, d, 60), R(-hw + 80, -hd + 80, w - 160, d - 160, 200, "soft"), C(hw - 260, 0, 30), C(hw - 45, 0, 22)); break;
    case "vask": s.push(R(-hw, -hd, w, d), Lp(-hw, -hd + 90, hw, -hd + 90), C(0, 40, Math.min(w, d) * 0.33), C(0, 40, Math.min(w, d) * 0.23)); break;
    case "garderobe": { s.push(R(-hw, -hd, w, d)); for (let x = -hw + 300; x < hw; x += 300) s.push(Lp(x, -hd + 40, x, hd - 40)); s.push(Lp(-hw, 0, hw, 0)); break; }
    case "reol": { s.push(R(-hw, -hd, w, d)); s.push(Lp(-hw, 0, hw, 0)); break; }
    case "skrivebord": s.push(R(-hw, -hd, w, d), R(-300, -hd + 140, 600, 40, 10), R(-215, -20, 430, 130, 15, "soft")); stol(0, hd + 190, 180); break;
    case "tagvindue": s.push(R(-hw, -hd, w, d), R(-hw + 60, -hd + 60, w - 120, d - 120, 0, "soft"), Lp(-hw + 60, -hd + 60, hw - 60, hd - 60), Lp(hw - 60, -hd + 60, -hw + 60, hd - 60)); break;
    case "kvist": s.push(R(-hw, -hd, w, d), R(-hw + 100, -hd + 100, w - 200, d - 200), Lp(-hw + 200, hd - 60, hw - 200, hd - 60)); break;
    case "trappe": {
      s.push(R(-hw, -hd, w, d));
      const n = Math.max(3, Math.round(d / 250));
      for (let i = 1; i < n; i++) s.push(Lp(-hw, -hd + (d * i) / n, hw, -hd + (d * i) / n));
      s.push(Lp(0, hd - 150, 0, -hd + 250), `<path d="M-120 ${-hd + 420} L0 ${-hd + 250} L120 ${-hd + 420}" fill="none"/>`);
      break;
    }
    case "egen": if (t.fam) { for (const q of planDele(t)) { const x = q.x - q.w / 2, y = q.y - q.d / 2; s.push(q.k === "stiplet" ? `<rect x="${x}" y="${y}" width="${q.w}" height="${q.d}" stroke-dasharray="60 40"/>` : q.k === "roer" ? C(q.x, q.y, q.w / 2) : q.k === "vask" ? R(x, y, q.w, q.d, 60) + C(q.x, q.y, 22) : q.k === "kog" ? R(x, y, q.w, q.d, 10) + [-1, 1].flatMap((a) => [-1, 1].map((b) => C(q.x + a * q.w * 0.24, q.y + b * q.d * 0.23, Math.min(q.w, q.d) * 0.17))).join("") : /hynde|madras|dyne|pude/.test(q.k) ? R(x, y, q.w, q.d, 50) : q.k === "jord" ? `<rect x="${x}" y="${y}" width="${q.w}" height="${q.d}" stroke-dasharray="30 60"/>` : R(x, y, q.w, q.d, q.k === "omrids" ? 8 : 0)); } break; } else { const n = String(t.navn || "Egen").replace(/[&<>"]/g, ""), f = Math.min(d * 0.4, (w * 1.5) / Math.max(3, n.length)); s.push(R(-hw, -hd, w, d, 20), `<text x="0" y="${f * 0.35}" font-size="${f.toFixed(0)}" text-anchor="middle" stroke="none" fill="currentColor" font-family="Inter, Arial, sans-serif">${n}</text>`); break; }
    default: s.push(R(-hw, -hd, w, d, 30));
  }
  return `<g class="${cls}" data-item="${t.id}" data-t="${t.type}" transform="translate(${t.x} ${-t.y}) rotate(${-(t.rot || 0)})" stroke-width="${sw}">${s.join("")}</g>`;
}

/** Automatisk møblering ud fra rummenes navne (rum fundet med detectRooms). Eksisterende møbler bevares. */
export function autoFurnish(m, rooms) {
  let n = clone(m); n.items ||= [];
  // Opstillingerne herunder lægger det tunge (køkken, seng, bad) mod nord. Er døren i nordvæggen, spejles rummets opstilling, så det ikke står foran døren
  let spejl = null; const put = (type, x, y, rot = 0) => { n = addItem(n, type, [x, spejl == null ? y : spejl - y], { rot: spejl == null ? rot : (540 - rot) % 360, auto: 1 }); };
  const doer = (r, k) => (m.walls || []).some((w) => Math.abs(w.y1 - w.y2) < 5 && Math.abs(w.y1 - k) < 320 && (w.openings || []).some((o) => { const x = w.x1 + Math.sign(w.x2 - w.x1) * o.pos; return o.type === "door" && x > r.bbox.x0 && x < r.bbox.x1; }));
  for (const r of rooms) {
    spejl = doer(r, r.bbox.y1) && !doer(r, r.bbox.y0) ? r.bbox.y0 + r.bbox.y1 : null;
    const { x0, y0, x1, y1 } = r.bbox, w = x1 - x0, d = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, p = 120;
    if ((n.items || []).some((t) => t.x > x0 && t.x < x1 && t.y > y0 && t.y < y1)) continue; // allerede møbleret
    const nm = r.name.toLowerCase();
    const longX = w >= d;
    if (/sove/.test(nm) && w > 2600 && d > 2600) {
      if (longX) { put("seng2", cx, y1 - p - 1000, 0); put("natbord", cx - 1150, y1 - p - 200); put("natbord", cx + 1150, y1 - p - 200); if (w > 3600) put("garderobe", x0 + p + 300, cy - 200, 90); }
      else { put("seng2", x1 - p - 1000, cy, 90); if (d > 3600) put("garderobe", cx, y0 + p + 300, 0); }
    } else if (/værelse|vaerelse/.test(nm) && w > 2000 && d > 2200) {
      put("seng1", x0 + p + 450, y1 - p - 1000, 0); if (w > 2600) put("skrivebord", x1 - p - 700, y0 + p + 350, 180);
    } else if (/alrum/.test(nm) && rooms.some((q) => /^(køkken|koekken)$/i.test(q.name.trim()))) { // huset har et særskilt køkken → alrummet er spise-/opholdsstue
      put("spisebord", cx, cy, longX ? 0 : 90); if (Math.max(w, d) > 5200) put("sofa", longX ? x0 + p + 1100 : cx, longX ? cy : y0 + p + 450, longX ? 90 : 180);
    } else if (/alrum/.test(nm)) {
      put("koekken", x0 + p + 1200, y1 - p - 300, 0); if (w > 5000 && d > 3500) put("koekkenoe", w > 6000 ? x0 + 1900 : x0 + p + 1200, cy - 300, 0);
      if (w > 5500) put("spisebord", x1 - p - 1500, cy, 0); put("koeleskab", x0 + p + 2400 + 330, y1 - p - 325, 0);
    } else if (/køkken|koekken/.test(nm)) {
      put(longX ? "koekken" : "koekken", longX ? cx : x0 + p + 300, longX ? y1 - p - 300 : cy, longX ? 0 : 90);
    } else if (/stue|ophold/.test(nm) && w > 3000 && d > 3000) {
      put("sofa", cx, y0 + p + 450, 180); put("sofabord", cx, y0 + p + 1500, 0); put("tvbord", cx, y1 - p - 200, 0);
    } else if (/spise/.test(nm)) put("spisebord", cx, cy, longX ? 0 : 90);
    else if (/bad/.test(nm) && w > 1500 && d > 1500) {
      put("bruser", x1 - p - 450, y1 - p - 450); put("toilet", x0 + p + 200 + 100, y0 + p + 325, 180); put("haandvask", x0 + p + 300 + 100, y1 - p - 225, 0);
    } else if (/bad/.test(nm) && Math.min(w, d) >= 1000 && Math.max(w, d) >= 2200) { // smalt bad: bruser i den ene ende, toilet i den anden, håndvask imellem
      if (longX) { put("bruser", x1 - 500, cy); put("toilet", x0 + p + 330, cy, 90); put("haandvask", cx - 200, y1 - p - 225, 0); }
      else { put("bruser", cx, y1 - 500); put("toilet", cx, y0 + p + 330, 180); put("haandvask", x0 + p + 225, cy - 200, 90); }
    } else if (/toilet/.test(nm)) { put("toilet", cx, y1 - p - 325, 0); put("haandvask", cx, y0 + p + 225, 180); }
    else if (/bryggers|vask/.test(nm) && w > 1300) { put("vask", x0 + p + 300, y1 - p - 300); put("vask", x0 + p + 950, y1 - p - 300); }
    else if (/kontor/.test(nm)) put("skrivebord", cx, y1 - p - 350, 0);
  }
  return friDoere(n, new Set((m.items || []).map((t) => t.id)), rooms);
}

/** Møbler, der lige er sat ind, må ikke stå i vejen for en dør. De rykkes langs væggen til nærmeste frie plads i samme rum. */
function friDoere(m, gamle, rum, alle = false) {
  const doere = (m.walls || []).filter((w) => !w.floor).flatMap((w) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L; return (w.openings || []).filter((o) => o.type === "door" && !o.open).map((o) => { const x = w.x1 + ux * o.pos, y = w.y1 + uy * o.pos, h = o.width / 2 + 40, t = (w.thickness || 100) / 2 + 550, bx = Math.abs(ux) * h + Math.abs(uy) * t, by = Math.abs(uy) * h + Math.abs(ux) * t; return { x0: x - bx, x1: x + bx, y0: y - by, y1: y + by }; }); });
  const boks = (t, dx = 0, dy = 0) => { const q = (t.rot || 0) % 180 === 90, w = (q ? t.d : t.w) / 2, d = (q ? t.w : t.d) / 2; return { x0: t.x + dx - w, x1: t.x + dx + w, y0: t.y + dy - d, y1: t.y + dy + d }; }, over = (a, b) => a.x0 < b.x1 - 5 && a.x1 > b.x0 + 5 && a.y0 < b.y1 - 5 && a.y1 > b.y0 + 5;
  const mure = (m.walls || []).filter((w) => !w.floor).map((w) => { const t = (w.thickness || 100) / 2; return { x0: Math.min(w.x1, w.x2) - t, x1: Math.max(w.x1, w.x2) + t, y0: Math.min(w.y1, w.y2) - t, y1: Math.max(w.y1, w.y2) + t }; }), maal = (t) => ({ ...t, w: t.w || CATALOG[t.type]?.w || 500, d: t.d || CATALOG[t.type]?.d || 500 });
  for (const it of m.items || []) { if (gamle.has(it.id) || it.floor || !/^(?:haandvask|vaskeskab|toilet|kommode|skrivebord|garderobe|reol|vask|tumbler|seng1|seng2|seng140|seng160)$/.test(it.type) && !alle) continue; const t = maal(it); if (!doere.some((d) => over(boks(t), d))) continue; const lod = (t.rot || 0) % 180 === 90, andre = m.items.filter((o) => o !== it && !o.floor && o.type !== "taeppe").map((o) => boks(maal(o)));
    soeg: for (let k = 100; k <= 2400; k += 100) for (const e of [1, -1]) { const dx = lod ? 0 : e * k, dy = lod ? e * k : 0, b = boks(t, dx, dy), vej = { x0: Math.min(b.x0, t.x), x1: Math.max(b.x1, t.x), y0: Math.min(b.y0, t.y), y1: Math.max(b.y1, t.y) }; if (mure.some((w) => over(vej, w)) || doere.some((d) => over(b, d)) || andre.some((o) => over(b, o))) continue; it.x += dx; it.y += dy; break soeg; }
    // Ingen plads langs samme væg: prøv de andre vægge i rummet
    if (!doere.some((d) => over(boks(maal(it)), d)) || !/^(?:haandvask|vaskeskab|toilet)$/.test(it.type)) continue; const r = rum.find(({ bbox: q }) => t.x > q.x0 && t.x < q.x1 && t.y > q.y0 && t.y < q.y1)?.bbox; if (!r) continue;
    const kand = [[90, r.x0 + 120 + t.d / 2, null], [270, r.x1 - 120 - t.d / 2, null], [180, null, r.y0 + 120 + t.d / 2], [0, null, r.y1 - 120 - t.d / 2]].flatMap(([rot, x, y]) => { const ud = [], [a, b] = x == null ? [r.x0, r.x1] : [r.y0, r.y1]; for (let u = a + 60 + t.w / 2; u <= b - 60 - t.w / 2; u += 50) ud.push({ rot, x: Math.round(x ?? u), y: Math.round(y ?? u) }); return ud; }).filter((q) => { const b = boks({ ...t, ...q }), a = (q.rot * Math.PI) / 180, foran = boks({ ...t, x: q.x + Math.sin(a) * 500, y: q.y - Math.cos(a) * 500, rot: q.rot }); return !doere.some((d) => over(b, d)) && !andre.some((o) => over(b, o)) && !andre.some((o) => over(foran, o)); }).sort((p, q) => Math.hypot(p.x - t.x, p.y - t.y) - Math.hypot(q.x - t.x, q.y - t.y))[0];
    if (kand) Object.assign(it, kand); }
  return m;
}

/** Flyt ét møbel væk fra en dør i stuen. → ny model, eller null hvis der ikke er plads. */
export function flytFraDoer(m, id, rum = []) {
  const x = JSON.parse(JSON.stringify(m)), a = (x.items || []).find((t) => t.id === id); if (!a) return null; const foer = [a.x, a.y, a.rot];
  friDoere(x, new Set(x.items.filter((t) => t.id !== id).map((t) => t.id)), rum, true); return foer[0] !== a.x || foer[1] !== a.y || foer[2] !== a.rot ? x : null;
}
