// Fyld et område: træk et felt på planen eller i 3D, og få et helt køkken, en stue, en skabsvæg … tilpasset feltet.
// Rene funktioner (ingen DOM) – testes i node. Tingene er de samme parametriske ting som under Egne komponenter (familier.js) og kataloget (cad-items.js).
import { CATALOG } from "./cad-items.js";
import { FAM, MATERIALER, nyFam } from "./familier.js";
import { detectRooms } from "./cad-plan.js";

export const klem = (v, a, b) => Math.max(a, Math.min(b, v));
export const lodret = (w) => Math.abs(w.x1 - w.x2) <= 5, vandret = (w) => Math.abs(w.y1 - w.y2) <= 5, tyk = (w) => w.thickness || (w.type === "int" ? 108 : 300);
const LOEST = /^(taeppe|pendel|loftslem|gulvlampe|trappe)$/;

/** Udseender: farve på fronter, bordplade (nr. i familier.TOP) og frontstil. */
export const UDSEENDER = [
  { id: "hvid", navn: "Hvid", farve: "hvid", top: 2, stil: 0, greb: 0 }, { id: "eg", navn: "Eg", farve: "eg", top: 3, stil: 0, greb: 0 }, { id: "sort", navn: "Sort", farve: "sort", top: 4, stil: 0, greb: 0 },
  { id: "groen", navn: "Grøn shaker", farve: "groen", top: 3, stil: 1, greb: 2 }, { id: "blaa", navn: "Blå shaker", farve: "blaa", top: 2, stil: 1, greb: 3 }, { id: "valnoed", navn: "Valnød, lameller", farve: "valnoed", top: 4, stil: 3, greb: 0 }];

// ---------------- Byggeklodser. Feltet er W × D: u går fra venstre mod højre langs bagvæggen, v fra bagvæggen ud i rummet. rot = drejning i forhold til bagvæggen ----------------
const kat = (type, u, v, rot = 0, x = {}) => ({ type, w: CATALOG[type].w, d: CATALOG[type].d, u, v, rot, ...x });
const fam = (f, u, v, maal, p, U, rot = 0) => { const F = FAM[f], har = (k) => F.valg.some((q) => q.k === k), pp = { farve: MATERIALER[U.farve] ? U.farve : "hvid", ...p };
  for (const k of ["top", "stil", "greb"]) if (har(k) && pp[k] === undefined && U[k] !== undefined) pp[k] = U[k];
  const t = nyFam(f, { ...maal, p: pp }); return { ...t, u, v, rot }; };
/** En ting langs væggen fra u0 til u1 – delt i flere, hvis den bliver længere, end familien kan laves. */
const langs = (f, u0, u1, d, h, p, U, { v = null, deling = 0 } = {}) => { const max = deling || FAM[f].maal.w[1], n = Math.max(1, Math.ceil((u1 - u0) / max - 0.001)), b = (u1 - u0) / n; return Array.from({ length: n }, (_, i) => { const w = Math.floor(b); return fam(f, u0 + b * (i + 0.5), v ?? d / 2, { w, d, h }, typeof p === "function" ? p(w) : p, U); }); };
const moduler = (w, m = 600) => Math.max(1, Math.round(w / m));
const koek = (u0, u1, U, c, x = {}) => langs("koekken", u0, u1, 600, 910, (w) => ({ modul: moduler(w), skuffer: Math.max(1, Math.round(moduler(w) / 3)), vask: 1, kog: 1, ovn: 1, overskabe: c.vindue(u0, u1) ? 0 : 1, ...x }), U);
const oe = (u, v, w, d, U, x = {}, rot = 0) => fam("koekkenoe", u, v, { w: Math.round(w), d: Math.round(d), h: 910 }, { modul: moduler(w, 700), udhaeng: d >= 850 ? 300 : 0, ...x }, { ...U, farve: U.farve === "hvid" ? "eg" : U.farve }, rot);
// Køleskab og ovn i højskabe i den ende af rækken, hvor der ikke er vindue
const hoeje = (W, U, c, n = 2) => { const b = 600 * n, h = c.H, vV = !c.vindue(0, b), venstre = c.vend ? !(!c.vindue(W - b, W)) : vV, u0 = venstre ? 0 : W - b; return { L: [fam("skab", u0 + b / 2, 300, { w: b, d: 600, h }, { laager: n, hylder: 4, sokkel: 150 }, U)], fra: venstre ? b : 0, til: venstre ? W : W - b }; };
const spis = (u, v, W, D, U) => { const lang = Math.max(W, D), kort = Math.min(W, D), rot = W >= D ? 0 : 90, type = lang >= 3600 && kort >= 2300 ? "spisebord8" : lang >= 2900 && kort >= 2000 ? "spisebord" : lang >= 2100 && kort >= 1900 ? "spisebord4" : "rundbord", c = CATALOG[type]; void U; return [kat(type, u, v, rot), ...(c.w >= 1800 ? [kat("pendel", u - (rot ? 0 : c.w / 4), v - (rot ? c.w / 4 : 0)), kat("pendel", u + (rot ? 0 : c.w / 4), v + (rot ? c.w / 4 : 0))] : [kat("pendel", u, v)])]; };
const sofa = (u, v, w, U, x = {}, rot = 0, d = 950) => fam("sofa", u, v, { w: Math.round(w), d: Math.round(d), h: 800 }, { pladser: klem(Math.round((w - 360) / 750), 1, 6), chaise: 0, ...x, farve: "graa" }, U, rot);
const taeppe = (u, v, w, d) => kat("taeppe", u, v, 0, { w: Math.round(w), d: Math.round(d) });
const tv = (u0, u1, v, U, rot = 180) => fam("skuffer", (u0 + u1) / 2, v, { w: Math.round(klem(u1 - u0, 900, 3000)), d: 420, h: 500 }, { raekker: 1, kol: klem(Math.round((u1 - u0) / 700), 1, 4) }, U, rot);
const seng = (u, W, U, bred = 0) => { const w = bred || (W >= 2900 ? 1900 : W >= 2500 ? 1700 : W >= 2000 ? 1500 : 1000), n = Math.min(450, Math.floor((W - w) / 2)); return [fam("seng", u, 1050, { w, d: 2100, h: 1000 }, { puder: w > 1200 ? 2 : 1 }, { farve: U.farve === "hvid" ? "eg" : U.farve }), ...(n >= 300 ? [-1, 1].map((s) => fam("skuffer", u + s * (w / 2 + n / 2 + 15), 200, { w: n, d: 400, h: 500 }, { raekker: 2, kol: 1 }, U)) : [])]; };
const skabe = (u0, u1, U, c, v = null) => langs("skab", u0, u1, 600, c.H, (w) => ({ laager: klem(Math.round(w / 500), 1, 8), hylder: 5, sokkel: 100 }), U, { deling: 3000, v });
const reoler = (u0, u1, U, h, d = 320) => langs("reol", u0, u1, d, h, (w) => ({ fag: klem(Math.round(w / 800), 1, 10), hylder: Math.max(1, Math.round(h / 380) - 1) }), U);
const siderad = (f, side, W, v0, v1, d, h, p, U) => fam(f, side < 0 ? d / 2 : W - d / 2, (v0 + v1) / 2, { w: Math.round(v1 - v0), d, h }, p, U, side < 0 ? 90 : 270);
/** Vinklen i højre hjørne er den samme ting, set fra den anden væg. */
const vinkel = (W, D, U, c, x = {}) => { const h = c.hoejre, w = Math.round(W), d = Math.round(D), p = (a, b) => ({ modul: moduler(a - 600), modul2: moduler(b - 600), skuffer: 1, vask: 1, kog: 1, ovn: 1, overskabe: c.vindue(0, W) || h ? 0 : 1, ...x }); return h ? fam("vinkelkoekken", W / 2, D / 2, { w: d, d: w, h: 910 }, p(d, w), U, 270) : fam("vinkelkoekken", W / 2, D / 2, { w, d, h: 910 }, p(w, d), U); };

/**
 * Opstillingerne. min = [bredde langs væggen, dybde] i mm. byg(W, D, U, c) → ting. c: { H (skabshøjde), vend, hoejre (væg til højre, ikke til venstre), vindue(u0, u1), vV, vH (væg til venstre/højre) }
 * hoej = høje skabe, der ikke må stå foran et vindue. fri = kan stå midt i rummet.
 */
export const OPSTILLINGER = [
  { id: "k-lige", kat: "Køkken", navn: "Lige køkken", min: [1800, 600], byg: (W, D, U, c) => koek(0, W, U, c) },
  { id: "k-hoej", kat: "Køkken", navn: "Køkken med højskabe", min: [3000, 600], byg: (W, D, U, c) => { const h = hoeje(W, U, c); return [...h.L, ...koek(h.fra, h.til, U, c, { ovn: 0 })]; } },
  { id: "k-vinkel", kat: "Køkken", navn: "Vinkelkøkken", min: [2000, 1700], byg: (W, D, U, c) => [vinkel(Math.min(W, 6000), Math.min(D, 3600), U, c)], hel: true },
  { id: "k-u", kat: "Køkken", navn: "U-køkken", min: [2500, 1900], byg: (W, D, U, c) => { const d = Math.min(D, 3600), w = Math.min(W, 6000); return [fam("vinkelkoekken", w / 2, d / 2, { w: Math.round(w), d: Math.round(d), h: 910 }, { modul: moduler(w - 600), modul2: moduler(d - 600), skuffer: 1, vask: 1, kog: 1, ovn: 1, overskabe: 0 }, U), siderad("koekken", 1, w, 600, d, 600, 910, { modul: moduler(d - 600), skuffer: 1, vask: 0, kog: 0, ovn: 0, overskabe: 0 }, U)]; } },
  { id: "k-oe", kat: "Køkken", navn: "Køkken med ø", min: [2600, 2600], byg: (W, D, U, c) => { const d = klem(D - 1700, 900, 1200); return [...koek(0, W, U, c, { vask: 1 }), oe(W / 2, 600 + 1100 + d / 2, klem(W - 1200, 1400, 3200), d, U)]; } },
  { id: "k-hoej-oe", kat: "Køkken", navn: "Højskabe og kogeø", min: [3400, 2700], byg: (W, D, U, c) => { const h = hoeje(W, U, c, W >= 4400 ? 3 : 2), d = klem(D - 1700, 1000, 1300); return [...h.L, ...koek(h.fra, h.til, U, c, { kog: 0, ovn: 0 }), oe(W / 2, 1700 + d / 2, klem(W - 1200, 1800, 3600), d, U, { kog: 1 })]; } },
  { id: "k-vinkel-oe", kat: "Køkken", navn: "Vinkelkøkken med ø", min: [3700, 3300], byg: (W, D, U, c) => { const h = c.hoejre, d = klem(D - 2100, 900, 1100), w = klem(W - 600 - 1000 - 900, 1200, 2600), u = 600 + 1000 + w / 2; return [vinkel(Math.min(W, 6000), Math.min(D, 3600), U, c), oe(h ? W - u : u, 1700 + d / 2, w, d, U)]; } },
  { id: "k-halvoe", kat: "Køkken", navn: "Køkken med halvø", min: [2600, 2300], byg: (W, D, U, c) => { const l = klem(D - 600, 1500, 2600), h = c.vend; return [...koek(0, W, U, c), oe(h ? 475 : W - 475, 600 + l / 2, l, 950, U, {}, h ? 90 : 270)]; } },
  { id: "k-par", kat: "Køkken", navn: "Parallelkøkken", min: [1800, 2200], byg: (W, D, U, c) => { const d = Math.min(D, 2700); return [...koek(0, W, U, c, { vask: 0 }), ...langs("koekken", 0, W, 600, 910, (w) => ({ modul: moduler(w), skuffer: 2, vask: 1, kog: 0, ovn: 0, overskabe: 0 }), U, { v: d - 300 }).map((t) => ({ ...t, rot: 180 }))]; } },
  { id: "k-spis", kat: "Køkken", navn: "Køkken med spiseplads", min: [2300, 3300], byg: (W, D, U, c) => [...koek(0, W, U, c), ...spis(W / 2, 600 + 900 + (D - 1500) / 2, W, D - 1500, U)] },
  { id: "k-te", kat: "Køkken", navn: "Tekøkken", min: [1200, 600], byg: (W, D, U, c) => koek(0, Math.min(W, 1800), U, c, { ovn: 0, skuffer: 1 }) },

  { id: "s-sofa", kat: "Stue og salon", navn: "Sofagruppe med tv", min: [2300, 3000], byg: (W, D, U) => { const w = klem(W - 200, 1800, 3200); return [taeppe(W / 2, 1450, klem(w, 1800, 3000), 1700), sofa(W / 2, 475, w, U), kat("sofabord", W / 2, 1500), tv(W / 2 - 900, W / 2 + 900, D - 210, U)]; } },
  { id: "s-chaise", kat: "Stue og salon", navn: "Chaiselong og sofabord", min: [2400, 2200], byg: (W, D, U) => { const w = klem(W, 2400, 3600); return [taeppe(W / 2, 1500, Math.min(W, 2600), 1300), sofa(W / 2, 800, w, U, { chaise: 1 }, 0, 1600), kat("sofabord", W / 2 - w / 6, 1450, 0, { w: 900, d: 550 })]; } },
  { id: "s-hjoerne", kat: "Stue og salon", navn: "Hjørnesofa", min: [2800, 2600], byg: (W, D, U) => [taeppe(1000, 1750, 2000, 1400), kat("hjoernesofa", 1400, 1000), kat("sofabord", 950, 1550, 0, { w: 900, d: 600 }), ...(W >= 3900 ? [kat("lænestol", W - 500, 1500, 270)] : [])], hel: true },
  { id: "s-to", kat: "Stue og salon", navn: "To sofaer over for hinanden", min: [1900, 3000], fri: true, byg: (W, D, U) => { const w = klem(W - 100, 1800, 2600), v = D / 2; return [taeppe(W / 2, v, Math.min(W, 2600), 1700), sofa(W / 2, v - 1025, w, U), sofa(W / 2, v + 1025, w, U, {}, 180), kat("sofabord", W / 2, v)]; } },
  { id: "s-salon", kat: "Stue og salon", navn: "Salon med lænestole", min: [2900, 2800], fri: true, byg: (W, D, U) => { const w = klem(W - 1000, 1800, 2600); return [taeppe(W / 2, 1500, Math.min(W - 200, 3000), 1900), sofa(W / 2, 475, w, U), kat("sofabord", W / 2, 1500, 0, { w: 1000, d: 600 }), kat("lænestol", W / 2 - 700, 2380, 150), kat("lænestol", W / 2 + 700, 2380, 210), ...(W >= 3400 ? [kat("gulvlampe", W / 2 - w / 2 - 250, 300), kat("plante", W / 2 + w / 2 + 300, 300)] : [])]; } },
  { id: "s-pejs", kat: "Stue og salon", navn: "Brændeovn med to stole", min: [2200, 2300], byg: (W, D, U) => [fam("ovn", W / 2, 375, { w: 500, d: 450, h: 1100 }, {}, { farve: "sort" }), kat("lænestol", W / 2 - 650, 1800, 160), kat("lænestol", W / 2 + 650, 1800, 200), taeppe(W / 2, 1650, 1700, 1100)] },
  { id: "s-tv", kat: "Stue og salon", navn: "Medievæg", min: [2400, 450], hoej: true, byg: (W, D, U, c) => { const s = klem(Math.round((W - 1500) / 2), 400, 1200); return [...reoler(0, s, U, c.H), tv(s + 20, W - s - 20, 210, U, 0), ...reoler(W - s, W, U, c.H)]; } },
  { id: "s-laese", kat: "Stue og salon", navn: "Læsehjørne", min: [1500, 1300], byg: (W, D, U) => [...reoler(0, Math.min(800, W - 700), U, 2000), kat("lænestol", Math.min(W - 400, 1500), Math.min(D - 400, 900), 200), kat("gulvlampe", Math.min(W - 200, 2000), 220)] },
  { id: "s-bio", kat: "Stue og salon", navn: "Hjemmebiograf", min: [2400, 3800], byg: (W, D, U) => [tv(W / 2 - 1100, W / 2 + 1100, 210, U, 0), sofa(W / 2, D - 475, klem(W - 100, 1800, 4000), U, {}, 180), taeppe(W / 2, D - 1700, Math.min(W - 200, 3000), 1400), kat("sofabord", W / 2, D - 1600)] },

  { id: "c-vaeg", kat: "Skabe og reoler", navn: "Skabsvæg til loftet", min: [500, 600], hoej: true, byg: (W, D, U, c) => skabe(0, W, U, c) },
  { id: "c-skyde", kat: "Skabe og reoler", navn: "Skydedørsskabe", min: [1000, 650], hoej: true, byg: (W, D, U, c) => langs("skydeskab", 0, W, 650, Math.max(1800, c.H), (w) => ({ laager: klem(Math.round(w / 900), 2, 5), fag: klem(Math.round(w / 800), 1, 8), spejl: 1 }), U, { deling: 4000 }) },
  { id: "c-vinkel", kat: "Skabe og reoler", navn: "Skabe rundt om hjørnet", min: [1800, 1700], hoej: true, byg: (W, D, U, c) => { const s = c.hoejre ? 1 : -1, d = Math.min(D, 3600); return [...skabe(0, W, U, c), siderad("skab", s, W, 600, d, 600, c.H, { laager: klem(Math.round((d - 600) / 500), 1, 8), hylder: 5 }, U)]; }, hel: true },
  { id: "c-walk", kat: "Skabe og reoler", navn: "Walk-in i begge sider", min: [1900, 1200], hoej: true, byg: (W, D, U, c) => { const d = Math.min(D, 4000); return [siderad("skydeskab", -1, W, 0, d, 550, Math.max(1800, c.H), { laager: klem(Math.round(d / 900), 2, 5), fag: klem(Math.round(d / 800), 1, 8), spejl: 0 }, U), siderad("reol", 1, W, 0, d, 450, c.H, { fag: klem(Math.round(d / 800), 1, 10), hylder: 5 }, U), ...(W >= 2700 && d >= 2200 ? [fam("skuffer", W / 2, d / 2 + 200, { w: 1000, d: 500, h: 900 }, { raekker: 4, kol: 2 }, U)] : [])]; } },
  { id: "c-reol", kat: "Skabe og reoler", navn: "Reolvæg", min: [400, 320], hoej: true, byg: (W, D, U, c) => reoler(0, W, U, c.H) },
  { id: "c-lav", kat: "Skabe og reoler", navn: "Lave reoler under vindue", min: [600, 320], byg: (W, D, U) => reoler(0, W, U, 800) },
  { id: "c-kom", kat: "Skabe og reoler", navn: "Kommoder på række", min: [600, 480], byg: (W, D, U) => langs("skuffer", 0, W, 480, 800, (w) => ({ raekker: 4, kol: klem(Math.round(w / 700), 1, 4) }), U, { deling: 2400 }) },
  { id: "c-entre", kat: "Skabe og reoler", navn: "Garderobe til entré", min: [1700, 600], hoej: true, byg: (W, D, U, c) => { const b = klem(Math.round(W * 0.4), 700, 1500), s = c.vend; return [...(s ? skabe(b, W, U, c) : skabe(0, W - b, U, c)), fam("baenk", s ? b / 2 : W - b / 2, 200, { w: b - 20, d: 400, h: 450 }, { rum: klem(Math.round(b / 400), 1, 6), ryg: 0 }, U)]; } },
  { id: "c-bryg", kat: "Skabe og reoler", navn: "Bryggers med vask og skabe", min: [1900, 650], byg: (W, D, U, c) => { const s = W - 1230, h = s >= 1400 ? 600 : 0; return [...(h ? skabe(0, h, U, c) : []), ...langs("koekken", h, s, 600, 910, (w) => ({ modul: moduler(w), skuffer: 0, vask: 1, kog: 0, ovn: 0, overskabe: c.vindue(h, s) ? 0 : 1 }), U), kat("vask", s + 310, 300), kat("tumbler", s + 920, 300)]; } },

  { id: "b-bord", kat: "Spiseplads", navn: "Spisebord, der passer", min: [1900, 1900], fri: true, byg: (W, D, U) => [...(W >= 2600 && D >= 2400 ? [taeppe(W / 2, D / 2, Math.min(W - 200, 3400), Math.min(D - 200, 2400))] : []), ...spis(W / 2, D / 2, W, D, U)] },
  { id: "b-baenk", kat: "Spiseplads", navn: "Bord med bænk ved væggen", min: [1700, 2000], byg: (W, D, U) => { const w = klem(W - 100, 1600, 3000); return [fam("baenk", W / 2, 225, { w, d: 450, h: 450 }, { rum: klem(Math.round(w / 500), 1, 6), ryg: 0 }, U), fam("bord", W / 2, 950, { w: Math.round(w), d: 900, h: 740 }, { benform: 1 }, { farve: "eg" }), kat("pendel", W / 2, 950)]; } },
  { id: "b-bar", kat: "Spiseplads", navn: "Højbord", min: [1300, 1300], fri: true, byg: (W, D, U) => [fam("bord", W / 2, D / 2, { w: Math.round(klem(W - 600, 1000, 2400)), d: 700, h: 1050 }, {}, U)] },

  { id: "r-seng", kat: "Soveværelse", navn: "Seng med natborde", min: [1700, 2700], byg: (W, D, U) => seng(W / 2, W, U) },
  { id: "r-master", kat: "Soveværelse", navn: "Seng og skabsvæg overfor", min: [2300, 3500], byg: (W, D, U, c) => [...seng(W / 2, W, U), ...skabe(0, W, U, c, D - 300).map((t) => ({ ...t, rot: 180 }))], hel: true },
  { id: "r-barn", kat: "Soveværelse", navn: "Børne- eller teenageværelse", min: [2500, 2300], byg: (W, D, U, c) => [fam("seng", 500, 1050, { w: 1000, d: 2100, h: 800 }, { puder: 1, skuffer: 2 }, { farve: "hvid" }), fam("bord", 1100 + klem(W - 1100, 1000, 1600) / 2, 350, { w: Math.round(klem(W - 1100, 1000, 1600)), d: 700, h: 740 }, { skuffer: 1 }, { farve: "eg" }), ...(W >= 3500 ? skabe(W - 800, W, U, c) : [])] },
  { id: "r-to", kat: "Soveværelse", navn: "To enkeltsenge", min: [2600, 2600], byg: (W, D, U) => [...[-1, 1].map((s) => fam("seng", W / 2 + s * 800, 1050, { w: 1000, d: 2100, h: 900 }, { puder: 1 }, { farve: "eg" })), fam("skuffer", W / 2, 200, { w: 450, d: 400, h: 500 }, { raekker: 2, kol: 1 }, U)] },

  { id: "w-lille", kat: "Bad", navn: "Lille bad", min: [1500, 1700], byg: (W, D, U) => [fam("vaskemoebel", 350, 240, { w: 600, d: 480, h: 850 }, { vaske: 1 }, U), kat("toilet", W >= 1900 ? 1000 : W - 350, 325), ...(W >= 1900 ? [kat("bruser", W - 450, 450)] : [kat("bruser", W - 450, D - 450)])] },
  { id: "w-kar", kat: "Bad", navn: "Bad med badekar", min: [2400, 2200], byg: (W, D, U) => [fam("vaskemoebel", 650, 240, { w: 1200, d: 480, h: 850 }, { vaske: 2 }, U), kat("toilet", 1650, 325), kat("badekar", W / 2, D - 375, 180), ...(W >= 2900 ? [kat("bruser", W - 450, 450)] : [])] },
  { id: "w-vask", kat: "Bad", navn: "Vaskemøbel, der passer", min: [450, 480], byg: (W, D, U) => { const w = Math.min(W, 2400); return [fam("vaskemoebel", W / 2, 240, { w: Math.round(w), d: 480, h: 850 }, { vaske: w >= 1200 ? 2 : 1 }, U)]; } },

  { id: "o-bord", kat: "Kontor", navn: "Skrivebord, der passer", min: [900, 1300], byg: (W, D, U) => [fam("bord", W / 2, 350, { w: Math.round(Math.min(W, 2000)), d: 700, h: 740 }, { skuffer: 1 }, { farve: U.farve === "hvid" ? "eg" : U.farve })] },
  { id: "o-to", kat: "Kontor", navn: "To arbejdspladser", min: [2600, 1300], byg: (W, D, U) => [0, 1].map((i) => fam("bord", (W / 2) * (i + 0.5), 350, { w: Math.round(Math.min(W / 2 - 40, 1800)), d: 700, h: 740 }, { skuffer: 1 }, U)) },
  { id: "o-reol", kat: "Kontor", navn: "Skrivebord og reolvæg", min: [1500, 2400], byg: (W, D, U, c) => [...reoler(0, W, U, c.H), fam("bord", W / 2, 1650, { w: Math.round(klem(W - 400, 1200, 2000)), d: 750, h: 740 }, { skuffer: 1 }, { farve: "eg" }, 180)], hoej: true },
];
export const KATS = [...new Set(OPSTILLINGER.map((o) => o.kat))];
const opst = (id) => OPSTILLINGER.find((o) => o.id === id);

// ---------------- Feltet: ind i rummet, magnet til væggene, og hvilken væg opstillingen skal stå op ad ----------------
const cache = new WeakMap();
export const rumI = (m) => { const k = m.walls || m, c = cache.get(k); if (c && c.l === m.labels) return c.R; const R = detectRooms(m); cache.set(k, { l: m.labels, R }); return R; };
const flade = (q) => Math.max(0, q.x1 - q.x0) * Math.max(0, q.y1 - q.y0), snit = (a, b) => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
const over = (a, b, k = 20) => a.x0 < b.x1 - k && a.x1 > b.x0 + k && a.y0 < b.y1 - k && a.y1 > b.y0 + k;

/** Det største rektangel af gulv i rummet r, der ligger inden for f (og dækker punktet p, hvis det er givet). Vinklede rum er delt i bånd – de lægges sammen igen her. */
export function gulvI(r, f = r.bbox, p = null) {
  const B = (r.rects?.length ? r.rects : [r.bbox]).map((q) => snit(q, f)).filter((q) => q.x1 - q.x0 > 1 && q.y1 - q.y0 > 1), xs = [...new Set(B.flatMap((q) => [q.x0, q.x1]))].sort((a, b) => a - b), ys = [...new Set(B.flatMap((q) => [q.y0, q.y1]))].sort((a, b) => a - b); let bedst = null;
  for (const x0 of xs) for (const x1 of xs) { if (x1 - x0 < 300) continue; for (const y0 of ys) for (const y1 of ys) { if (y1 - y0 < 300) continue; const q = { x0, y0, x1, y1 }, a = flade(q); if (bedst && a <= bedst.a) continue; if (p && !(p[0] > x0 - 45 && p[0] < x1 + 45 && p[1] > y0 - 45 && p[1] < y1 + 45)) continue; if (B.reduce((n, b) => n + flade(snit(b, q)), 0) >= a * 0.97) bedst = { a, q }; } }
  return bedst?.q || null; }
const hel = (q, rum) => ({ x0: Math.round(q.x0), y0: Math.round(q.y0), x1: Math.round(q.x1), y1: Math.round(q.y1), rum });
/** Ret feltet til: det holdes inde i det rum, det dækker mest af, og kanterne griber fat i væggene, når de er højst 40 cm fra. */
export function tilpasFelt(m, a, b = null, { greb = 400 } = {}) {
  const f = b ? { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) } : { ...a };
  let bedst = null; for (const r of rumI(m)) { const s = (r.rects?.length ? r.rects : [r.bbox]).reduce((n, q) => n + flade(snit(f, q)), 0); if (s > 0 && (!bedst || s > bedst.s)) bedst = { s, r }; }
  if (!bedst) return { ...f, rum: null };
  const q = gulvI(bedst.r, { x0: f.x0 - greb, y0: f.y0 - greb, x1: f.x1 + greb, y1: f.y1 + greb }) || snit(f, bedst.r.bbox), ud = { ...f }, stor = { x0: f.x0 - greb, y0: f.y0 - greb, x1: f.x1 + greb, y1: f.y1 + greb };
  // Nåede gulvet helt ud til det udvidede felts kant, er der ingen væg i nærheden, og feltets egen kant gælder
  for (const [k, e] of [["x0", 1], ["y0", 1], ["x1", -1], ["y1", -1]]) ud[k] = Math.abs(q[k] - stor[k]) < 2 ? f[k] : q[k];
  return hel(ud, bedst.r.name || ""); }
/** Et tryk i et rum = hele rummet (det største rektangel gulv, der når hen til fingeren). null uden for huset. */
export function heleRummet(m, [x, y]) { for (const r of rumI(m)) if ((r.rects?.length ? r.rects : [r.bbox]).some((q) => x > q.x0 - 45 && x < q.x1 + 45 && y > q.y0 - 45 && y < q.y1 + 45)) return hel(gulvI(r, r.bbox, [x, y]) || r.bbox, r.name || ""); return null; }

const SIDER = [["n", 0], ["w", 90], ["s", 180], ["e", 270]];
/** Tegningens mål → feltets egne (u langs bagvæggen fra venstre, v ud i rummet) og tilbage. */
const ind = (f, rot, x, y) => (rot === 0 ? [x - f.x0, f.y1 - y] : rot === 90 ? [y - f.y0, x - f.x0] : rot === 180 ? [f.x1 - x, y - f.y0] : [f.y1 - y, f.x1 - x]);
const udad = (f, rot, u, v) => (rot === 0 ? [f.x0 + u, f.y1 - v] : rot === 90 ? [f.x0 + v, f.y0 + u] : rot === 180 ? [f.x1 - u, f.y0 + v] : [f.x1 - v, f.y1 - u]);
const kasse = (t) => { const q = (((Math.round((t.rot || 0) / 90) * 90) % 180) + 180) % 180 === 90, w = (q ? t.d : t.w) / 2, d = (q ? t.w : t.d) / 2; return { x0: t.x - w, x1: t.x + w, y0: t.y - d, y1: t.y + d }; };
/** Det gulv, tingen fylder: en eller to kasser (vinkelkøkken, hjørnesofa og chaiselong er L-formede og må gerne have noget stående i vinklen). */
export function kasser(t) { const L = t.fam === "vinkelkoekken" ? [600, 600, -1] : t.type === "hjoernesofa" ? [900, 900, 1] : t.fam === "sofa" && t.p?.chaise ? [950, t.w / 3, 1] : null; if (!L) return [kasse(t)];
  const [d, b, s] = L, a = ((t.rot || 0) * Math.PI) / 180, del = (u, v, w, h) => kasse({ x: t.x + u * Math.cos(a) + v * Math.sin(a), y: t.y + u * Math.sin(a) - v * Math.cos(a), w, d: h, rot: t.rot }); return [del(0, -t.d / 2 + d / 2, t.w, d), del(s * (t.w / 2 - b / 2), 0, b, t.d)]; }
/** Det frie gulv foran døre (så bredt som døren, 85 cm ud på begge sider) og vinduernes plads i væggen. */
function spaerret(m) { const doere = [], vinduer = [];
  for (const w of m.walls || []) { if (w.floor || (!lodret(w) && !vandret(w))) continue; const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L;
    for (const o of w.openings || []) { const x = w.x1 + ux * o.pos, y = w.y1 + uy * o.pos, h = o.width / 2, d = tyk(w) / 2 + (o.type === "door" ? 850 : 300), b = { x0: x - (lodret(w) ? d : h), x1: x + (lodret(w) ? d : h), y0: y - (lodret(w) ? h : d), y1: y + (lodret(w) ? h : d) }; (o.type === "door" ? doere : vinduer).push({ ...b, sill: o.sill || 0 }); } }
  return { doere, vinduer }; }
const vedVaeg = (m, f, side) => { const lod = side === "w" || side === "e", k = side === "n" ? f.y1 : side === "s" ? f.y0 : side === "w" ? f.x0 : f.x1, a = lod ? f.y0 : f.x0, b = lod ? f.y1 : f.x1; let l = 0;
  for (const w of m.walls || []) { if (w.floor || (lod ? !lodret(w) : !vandret(w))) continue; if (Math.abs(Math.abs((lod ? w.x1 : w.y1) - k) - tyk(w) / 2) > 60) continue; l += Math.max(0, Math.min(b, Math.max(lod ? w.y1 : w.x1, lod ? w.y2 : w.x2)) - Math.max(a, Math.min(lod ? w.y1 : w.x1, lod ? w.y2 : w.x2))); }
  return l >= (b - a) * 0.6; };
/** Længste stykke af [0, W] uden de spærrede stykker. */
const friLaengde = (W, S) => { let u = 0, bedst = [0, 0]; for (const [a, b] of [...S, [W, W]].sort((p, q) => p[0] - q[0])) { if (a - u > bedst[1] - bedst[0]) bedst = [u, a]; u = Math.max(u, b); } return bedst; };

/** Prøv en opstilling med ryggen mod én side. → { ting, udeladt, rot, point } eller null, hvis den ikke kan være der. */
function proevSide(m, f, o, U, side, rot, S, { vend = false } = {}) {
  const lod = rot % 180 === 90, W0 = lod ? f.y1 - f.y0 : f.x1 - f.x0, D = lod ? f.x1 - f.x0 : f.y1 - f.y0; if (W0 < o.min[0] || D < o.min[1]) return null;
  const lok = (b) => { const p = ind(f, rot, b.x0, b.y0), q = ind(f, rot, b.x1, b.y1); return { x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]), y0: Math.min(p[1], q[1]), y1: Math.max(p[1], q[1]) }; };
  const doere = S.doere.map(lok).filter((b) => over(b, { x0: 0, y0: 0, x1: W0, y1: D })), vin = S.vinduer.map(lok).filter((b) => b.y0 < 200 && b.y1 > -400 && b.x1 > 0 && b.x0 < W0);
  // Rækken langs væggen lægges på det længste stykke uden dør (og uden vindue, når det er høje skabe)
  const bag = [...doere.filter((b) => b.y0 < 560), ...(o.hoej ? vin : [])].map((b) => [Math.max(0, b.x0), Math.min(W0, b.x1)]), [a, b] = o.fri ? [0, W0] : friLaengde(W0, bag), W = b - a; if (W < o.min[0]) return null;
  const vV = a > 5 ? false : vedVaeg(m, f, SIDER[(SIDER.findIndex((q) => q[1] === rot) + 1) % 4][0]), vH = b < W0 - 5 ? false : vedVaeg(m, f, SIDER[(SIDER.findIndex((q) => q[1] === rot) + 3) % 4][0]);
  const c = { H: klem(Math.min(2400, (m.wallHeight || 2500) - 50), 1800, 2400), vend, vV, vH, hoejre: vend ? !(vH && !vV) : vH && !vV, vindue: (p, q) => vin.some((v) => v.x0 < a + q - 50 && v.x1 > a + p + 50) };
  let L; try { L = o.byg(W, D, U, c); } catch { return null; }
  const ud = [], sat = []; let udeladt = 0, antal = 0;
  for (const { u, v, rot: r = 0, ...t } of L) { const [x, y] = udad(f, rot, a + u, v), q = { ...t, x: Math.round(x), y: Math.round(y), rot: (((r + rot) % 360) + 360) % 360 }, k = kasse(q), kk = kasser(q), los = LOEST.test(t.type);
    if (!los && (S.doere.some((d) => kk.some((q2) => over(q2, d))) || sat.some((e) => kk.some((q2) => over(q2, e, 40))) || k.x0 < f.x0 - 30 || k.x1 > f.x1 + 30 || k.y0 < f.y0 - 30 || k.y1 > f.y1 + 30)) { udeladt++; continue; }
    if (!los) { sat.push(...kk); antal++; } ud.push(q); }
  if (!sat.length) return null;
  const vaeg = vedVaeg(m, f, side); return { ting: ud, udeladt, rot, point: (o.fri ? 0 : vaeg ? 4000 : 0) - udeladt * 3000 + (o.hel && (vV || vH) ? 800 : 0) + W * 0.5 + antal * 50 };
}
/**
 * Fyld feltet med en opstilling. → { m, ids, tekst, udeladt, fjernet, rot } eller { fejl }.
 * Møbler, der stod i vejen i feltet, tages væk (Fortryd henter dem igen). side = 0–3 vælger væggen selv, ellers den bedste. gid = fælles mærke på tingene.
 */
export function udfyld(m, id, f, { udseende = "hvid", side = null, vend = false, gid = "o" + Math.random().toString(36).slice(2, 7) } = {}) {
  const o = opst(id); if (!o) return { fejl: "Den opstilling findes ikke." }; const U = UDSEENDER.find((u) => u.id === udseende) || UDSEENDER[0], S = spaerret(m);
  const alle = SIDER.map(([s, rot]) => proevSide(m, f, o, U, s, rot, S, { vend })).filter(Boolean).sort((a, b) => b.point - a.point); if (!alle.length) return { fejl: `${o.navn} kræver mindst ${meter(o.min[0])} × ${meter(o.min[1])} m fri plads.` };
  const r = side == null ? alle[0] : alle[((side % alle.length) + alle.length) % alle.length], ting = r.ting.map((t, i) => ({ id: `${gid}-${i}`, ...t, omr: gid })), K = ting.filter((t) => !LOEST.test(t.type)).flatMap(kasser);
  const vaek = (m.items || []).filter((t) => t.type !== "trappe" && !t.floor && (LOEST.test(t.type) ? t.x > f.x0 && t.x < f.x1 && t.y > f.y0 && t.y < f.y1 : K.some((k) => over(k, kasse({ ...t, w: t.w || CATALOG[t.type]?.w || 500, d: t.d || CATALOG[t.type]?.d || 500 })))));
  const v = new Set(vaek.map((t) => t.id)); return { m: { ...m, items: [...(m.items || []).filter((t) => !v.has(t.id)), ...ting] }, ids: ting.map((t) => t.id), navn: o.navn, ting, udeladt: r.udeladt, fjernet: vaek.length, rot: r.rot, sider: alle.length, tekst: `${o.navn} sat ind${r.udeladt ? ` (${r.udeladt} ting var der ikke plads til)` : ""}${vaek.length ? ` – ${vaek.length} ${vaek.length === 1 ? "møbel" : "møbler"} byttet ud` : ""}.` };
}
const meter = (mm) => (mm / 1000).toFixed(1).replace(".", ",");

/** Hvad hører til i rummet? Kategorien, der vises først. */
export function katFor(rum = "") { const n = String(rum).toLowerCase(); return /køkken|koekken|alrum/.test(n) ? "Køkken" : /stue|ophold|salon|lounge/.test(n) ? "Stue og salon" : /bad|wc|toilet/.test(n) ? "Bad" : /sove|værelse|vaerelse|kammer/.test(n) ? "Soveværelse" : /kontor|arbejd/.test(n) ? "Kontor" : /spise/.test(n) ? "Spiseplads" : /entr|gang|bryggers|depot|garderobe|skab|walk/.test(n) ? "Skabe og reoler" : "Køkken"; }
/** Opstillinger i en kategori: dem, der kan være i feltet, først (den største først) – derefter resten med det, de kræver. */
export function forslag(m, f, kat, x = {}) { return OPSTILLINGER.filter((o) => o.kat === kat).map((o) => { const r = udfyld(m, o.id, f, { ...x, gid: "p" }); return { id: o.id, navn: o.navn, passer: !r.fejl, udeladt: r.udeladt || 0, ting: r.ting || null, kraever: `${meter(o.min[0])} × ${meter(o.min[1])} m`, areal: o.min[0] * o.min[1] }; }).sort((a, b) => b.passer - a.passer || (a.passer ? a.udeladt - b.udeladt || b.areal - a.areal : a.areal - b.areal)); }
/** Et frit strøg (pen, finger eller mus): gik det rundt om noget, bruges omkredsen – ellers er det en diagonal fra start til slut. */
export function stroeg(P) { const a = P[0], b = P[P.length - 1]; let l = 0; for (let i = 1; i < P.length; i++) l += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), k = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }, diag = Math.hypot(k.x1 - k.x0, k.y1 - k.y0) || 1;
  return l > diag * 1.7 && Math.hypot(a[0] - b[0], a[1] - b[1]) < diag * 0.6 ? { ...k, rundt: true } : { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]), rundt: false }; }
