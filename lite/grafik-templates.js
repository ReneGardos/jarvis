// Skabeloner til Design-studiet. Hver skabelon bygger et færdigt design i sit format med eksempeltekst, der er let at rette.
// Rene funktioner (tests/grafik.test.js). Paletter kan skiftes, så samme skabelon findes i flere farver.
import { FORMATS, cleanDesign, newId } from "./grafik.js";

export const PALETTES = {
  hav: { label: "Hav", bg: "#0b2545", main: "#13315c", accent: "#f4d35e", light: "#eef4ed", text: "#ffffff", dark: "#0b2545" },
  jul: { label: "Jul", bg: "#7b1e22", main: "#a4161a", accent: "#e9c46a", light: "#fdf6ec", text: "#ffffff", dark: "#3a0f12" },
  natur: { label: "Natur", bg: "#2d4a3e", main: "#3f6b4f", accent: "#e8b04a", light: "#f4f1e8", text: "#ffffff", dark: "#1f3329" },
  koral: { label: "Koral", bg: "#ff6f59", main: "#ef476f", accent: "#ffd166", light: "#fff7f0", text: "#ffffff", dark: "#3d1d27" },
  minimal: { label: "Minimal", bg: "#f5f5f2", main: "#111111", accent: "#e63946", light: "#ffffff", text: "#111111", dark: "#111111" },
  lilla: { label: "Lilla", bg: "#3c096c", main: "#5a189a", accent: "#ff9e00", light: "#f6f0ff", text: "#ffffff", dark: "#240046" },
};

const T = (o) => ({ type: "text", font: "sans", weight: 400, align: "left", lineHeight: 1.25, ...o });
const R = (o) => ({ type: "rect", ...o });
const E = (o) => ({ type: "ellipse", ...o });
const I = (o) => ({ type: "image", fit: "cover", ...o });
const S = (o) => ({ type: "shape", ...o });
const Q = (o) => ({ type: "qr", ...o });

/** Alle skabeloner: id → { label, format, kind, build(p) → { title, pages } }. */
export const TEMPLATES = {
  flyer_event: { label: "Flyer – begivenhed", format: "a5", kind: "Flyer", build: (p) => {
    const W = 559, H = 794;
    return { title: "Sommerfest", pages: [{ bg: p.bg, els: [
      I({ id: "foto", x: 0, y: 0, w: W, h: 360, query: "summer party outdoor lights" }),
      R({ id: "tone", x: 0, y: 0, w: W, h: 360, fill: p.dark, opacity: 0.35 }),
      T({ id: "kicker", x: 40, y: 390, w: 479, h: 26, text: "LØRDAG 21. JUNI · KL. 15", size: 17, weight: 700, color: p.accent, spacing: 2 }),
      T({ id: "titel", x: 40, y: 422, w: 479, h: 150, text: "Sommerfest i gården", font: "display", size: 66, color: p.text, lineHeight: 1.02 }),
      T({ id: "tekst", x: 40, y: 580, w: 479, h: 90, text: "Grill, musik og leg for hele familien. Tag en ret med til fællesbordet – vi sørger for drikkevarer.", size: 18, color: p.text, lineHeight: 1.45, opacity: 0.9 }),
      R({ id: "knap", x: 40, y: 700, w: 230, h: 52, fill: p.accent, radius: 26 }),
      T({ id: "knaptekst", x: 40, y: 714, w: 230, h: 26, text: "Gratis adgang", size: 19, weight: 700, color: p.dark, align: "center" }),
      T({ id: "sted", x: 290, y: 714, w: 229, h: 26, text: "Gården, Vestergade 12", size: 15, color: p.text, align: "right", opacity: 0.85 }),
    ] }] };
  } },
  plakat_tilbud: { label: "Plakat – tilbud", format: "a3", kind: "Plakat", build: (p) => {
    const W = 1123, H = 1587;
    return { title: "Udsalg", pages: [{ bg: p.accent, els: [
      E({ id: "cirkel", x: 560, y: -220, w: 820, h: 820, fill: p.main, opacity: 0.9 }),
      E({ id: "cirkel2", x: -260, y: 1060, w: 700, h: 700, fill: p.main, opacity: 0.25 }),
      T({ id: "kicker", x: 90, y: 140, w: 600, h: 50, text: "KUN DENNE WEEKEND", size: 36, weight: 800, color: p.dark, spacing: 3 }),
      T({ id: "titel", x: 80, y: 260, w: 960, h: 560, text: "UDSALG\n-50%", font: "display", size: 220, color: p.dark, lineHeight: 0.95 }),
      T({ id: "tekst", x: 90, y: 900, w: 820, h: 200, text: "På alle vinterjakker, støvler og strik. Så længe lager haves.", size: 48, color: p.dark, lineHeight: 1.3 }),
      R({ id: "bund", x: 0, y: H - 200, w: W, h: 200, fill: p.dark }),
      T({ id: "butik", x: 90, y: H - 140, w: 943, h: 80, text: "Butikken · Strøget 8 · åben 10–18", size: 44, weight: 700, color: p.light }),
    ] }] };
  } },
  ig_tilbud: { label: "Instagram – tilbud", format: "ig", kind: "Opslag", build: (p) => ({ title: "Instagram-tilbud", pages: [{ bg: p.bg, els: [
    I({ id: "foto", x: 540, y: 0, w: 540, h: 1080, query: "fresh coffee cup cafe" }),
    T({ id: "kicker", x: 70, y: 120, w: 430, h: 40, text: "NYHED", size: 30, weight: 800, color: p.accent, spacing: 6 }),
    T({ id: "titel", x: 70, y: 190, w: 440, h: 420, text: "Morgen-kaffe til halv pris", font: "display", size: 96, color: p.text, lineHeight: 1 }),
    T({ id: "tekst", x: 70, y: 660, w: 420, h: 150, text: "Hver hverdag kl. 7–9. Vis opslaget i kassen.", size: 34, color: p.text, opacity: 0.85, lineHeight: 1.35 }),
    R({ id: "streg", x: 70, y: 880, w: 120, h: 10, fill: p.accent, radius: 5 }),
    T({ id: "handle", x: 70, y: 920, w: 430, h: 50, text: "@ditbrand", size: 32, weight: 700, color: p.text }),
  ] }] }) },
  ig_citat: { label: "Instagram – citat", format: "ig", kind: "Opslag", build: (p) => ({ title: "Citat", pages: [{ bg: p.light, gradient: { from: p.light, to: p.accent, angle: 150 }, els: [
    T({ id: "anf", x: 80, y: 120, w: 300, h: 260, text: "“", font: "serif", size: 360, color: p.main, lineHeight: 1 }),
    T({ id: "citat", x: 110, y: 360, w: 860, h: 400, text: "Det er ikke, hvad du ser på, der betyder noget – det er, hvad du ser.", font: "serif", size: 62, italic: true, color: p.dark, align: "left", lineHeight: 1.3 }),
    R({ id: "streg", x: 110, y: 820, w: 100, h: 6, fill: p.main }),
    T({ id: "navn", x: 110, y: 850, w: 860, h: 50, text: "Henry David Thoreau", size: 34, weight: 700, color: p.dark }),
  ] }] }) },
  story_event: { label: "Story – begivenhed", format: "story", kind: "Story", build: (p) => ({ title: "Story", pages: [{ bg: p.bg, gradient: { from: p.main, to: p.bg, angle: 180 }, els: [
    I({ id: "foto", x: 90, y: 260, w: 900, h: 900, query: "concert crowd stage", radius: 40 }),
    T({ id: "kicker", x: 90, y: 1220, w: 900, h: 50, text: "FREDAG · 20.00", size: 44, weight: 800, color: p.accent, align: "center", spacing: 4 }),
    T({ id: "titel", x: 60, y: 1290, w: 960, h: 260, text: "Koncert i baggården", font: "display", size: 120, color: p.text, align: "center", lineHeight: 1 }),
    R({ id: "knap", x: 290, y: 1640, w: 500, h: 110, fill: p.accent, radius: 55 }),
    T({ id: "knaptekst", x: 290, y: 1670, w: 500, h: 50, text: "Swipe op for billetter", size: 38, weight: 700, color: p.dark, align: "center" }),
  ] }] }) },
  invitation: { label: "Invitation", format: "invitation", kind: "Invitation", build: (p) => ({ title: "Invitation", pages: [{ bg: p.light, els: [
    R({ id: "ramme", x: 30, y: 30, w: 734, h: 499, fill: "none", stroke: p.main, strokeW: 3 }),
    R({ id: "ramme2", x: 44, y: 44, w: 706, h: 471, fill: "none", stroke: p.accent, strokeW: 1.5 }),
    T({ id: "kicker", x: 80, y: 90, w: 634, h: 30, text: "DU ER INVITERET TIL", size: 18, weight: 700, color: p.main, align: "center", spacing: 5 }),
    T({ id: "titel", x: 60, y: 135, w: 674, h: 120, text: "Julefrokost", font: "hand", size: 92, color: p.dark, align: "center", lineHeight: 1.1 }),
    R({ id: "streg", x: 347, y: 275, w: 100, h: 3, fill: p.accent }),
    T({ id: "tid", x: 80, y: 300, w: 634, h: 70, text: "Fredag den 12. december kl. 18.30\nHos Mette og René, Skovvej 4", size: 22, color: p.dark, align: "center", lineHeight: 1.5 }),
    T({ id: "osa", x: 80, y: 430, w: 634, h: 30, text: "Svar udbedes senest 1. december", size: 16, italic: true, color: p.main, align: "center" }),
  ] }] }) },
  cv: { label: "CV", format: "a4", kind: "CV", build: (p) => ({ title: "CV", pages: [{ bg: "#ffffff", els: [
    R({ id: "side", x: 0, y: 0, w: 260, h: 1123, fill: p.dark }),
    E({ id: "fotoramme", x: 50, y: 60, w: 160, h: 160, fill: p.accent }),
    T({ id: "initialer", x: 50, y: 108, w: 160, h: 70, text: "RG", font: "display", size: 58, color: p.dark, align: "center" }),
    T({ id: "kontaktoverskrift", x: 40, y: 270, w: 190, h: 24, text: "KONTAKT", size: 14, weight: 800, color: p.accent, spacing: 3 }),
    T({ id: "kontakt", x: 40, y: 302, w: 190, h: 120, text: "+45 12 34 56 78\nnavn@mail.dk\nOdense", size: 14, color: "#ffffff", lineHeight: 1.7 }),
    T({ id: "kompoverskrift", x: 40, y: 460, w: 190, h: 24, text: "KOMPETENCER", size: 14, weight: 800, color: p.accent, spacing: 3 }),
    T({ id: "kompetencer", x: 40, y: 492, w: 190, h: 220, text: "Ledelse\nRengøring og service\nKundeservice\nPlanlægning\nKørekort B", size: 14, color: "#ffffff", lineHeight: 1.8 }),
    T({ id: "navn", x: 310, y: 70, w: 440, h: 70, text: "René Gardos", font: "display", size: 52, color: p.dark }),
    T({ id: "rolle", x: 310, y: 140, w: 440, h: 30, text: "Indehaver · Serviceleder", size: 20, color: p.main }),
    R({ id: "streg", x: 310, y: 190, w: 70, h: 5, fill: p.accent }),
    T({ id: "profiloverskrift", x: 310, y: 230, w: 440, h: 26, text: "PROFIL", size: 15, weight: 800, color: p.dark, spacing: 3 }),
    T({ id: "profil", x: 310, y: 264, w: 440, h: 110, text: "Selvstændig og løsningsorienteret leder med erfaring i at drive serviceforretning, lede medarbejdere og skabe tilfredse kunder.", size: 15, color: "#333333", lineHeight: 1.6 }),
    T({ id: "erfaringoverskrift", x: 310, y: 410, w: 440, h: 26, text: "ERFARING", size: 15, weight: 800, color: p.dark, spacing: 3 }),
    T({ id: "job1", x: 310, y: 446, w: 440, h: 110, text: "Indehaver – Success Cleaning (2019–nu)\nDrift, salg, planlægning og ledelse af 8 medarbejdere.", size: 15, color: "#333333", lineHeight: 1.6 }),
    T({ id: "job2", x: 310, y: 566, w: 440, h: 110, text: "Serviceleder – Firma A/S (2014–2019)\nAnsvar for kundeaftaler og kvalitetskontrol.", size: 15, color: "#333333", lineHeight: 1.6 }),
    T({ id: "udduoverskrift", x: 310, y: 710, w: 440, h: 26, text: "UDDANNELSE", size: 15, weight: 800, color: p.dark, spacing: 3 }),
    T({ id: "uddannelse", x: 310, y: 746, w: 440, h: 80, text: "Handelsskole, Odense (2012)", size: 15, color: "#333333", lineHeight: 1.6 }),
  ] }] }) },
  visitkort: { label: "Visitkort", format: "kort", kind: "Visitkort", build: (p) => ({ title: "Visitkort", pages: [
    { bg: p.dark, els: [
      R({ id: "streg", x: 80, y: 260, w: 90, h: 8, fill: p.accent }),
      T({ id: "firma", x: 80, y: 150, w: 844, h: 100, text: "Success Cleaning", font: "display", size: 82, color: "#ffffff" }),
      T({ id: "slogan", x: 80, y: 300, w: 844, h: 50, text: "Rent. Hurtigt. Ordentligt.", size: 34, color: p.accent }),
    ] },
    { bg: "#ffffff", els: [
      T({ id: "navn", x: 80, y: 120, w: 844, h: 70, text: "René Gardos", size: 58, weight: 800, color: p.dark }),
      T({ id: "rolle", x: 80, y: 195, w: 844, h: 40, text: "Indehaver", size: 32, color: p.main }),
      R({ id: "streg2", x: 80, y: 265, w: 70, h: 6, fill: p.accent }),
      T({ id: "kontakt", x: 80, y: 310, w: 844, h: 180, text: "+45 12 34 56 78\nrene@successcleaning.dk\nsuccesscleaning.dk", size: 32, color: "#333333", lineHeight: 1.55 }),
    ] }] }) },
  menukort: { label: "Menukort", format: "a4", kind: "Menu", build: (p) => ({ title: "Menu", pages: [{ bg: p.light, els: [
    T({ id: "kicker", x: 80, y: 90, w: 634, h: 30, text: "RESTAURANT", size: 18, weight: 700, color: p.main, align: "center", spacing: 8 }),
    T({ id: "titel", x: 60, y: 125, w: 674, h: 110, text: "Aftenmenu", font: "serif", size: 80, italic: true, color: p.dark, align: "center" }),
    R({ id: "streg", x: 347, y: 250, w: 100, h: 2, fill: p.accent }),
    ...[["Forret", "Rejecocktail med citron og dild", "95,-", 300], ["Hovedret", "Mørbradbøf med bløde løg og kartofler", "215,-", 470], ["Dessert", "Risalamande med kirsebærsauce", "85,-", 640]].flatMap(([h, d, pr, y], i) => [
      T({ id: `ret${i}h`, x: 120, y, w: 554, h: 40, text: h.toUpperCase(), size: 18, weight: 800, color: p.main, spacing: 4 }),
      T({ id: `ret${i}`, x: 120, y: y + 40, w: 440, h: 70, text: d, font: "serif", size: 26, color: p.dark, lineHeight: 1.35 }),
      T({ id: `ret${i}p`, x: 560, y: y + 40, w: 114, h: 40, text: pr, font: "serif", size: 26, weight: 700, color: p.dark, align: "right" }),
    ]),
    T({ id: "fod", x: 80, y: 1000, w: 634, h: 40, text: "Spørg tjeneren om allergener", size: 16, italic: true, color: p.main, align: "center" }),
  ] }] }) },
  praesentation: { label: "Præsentation", format: "slide", kind: "Præsentation", build: (p) => ({ title: "Præsentation", pages: [
    { bg: p.bg, gradient: { from: p.bg, to: p.main, angle: 135 }, els: [
      T({ id: "kicker", x: 160, y: 360, w: 1200, h: 50, text: "STRATEGI 2027", size: 36, weight: 800, color: p.accent, spacing: 6 }),
      T({ id: "titel", x: 150, y: 420, w: 1500, h: 260, text: "Sådan vokser vi det næste år", font: "display", size: 120, color: p.text, lineHeight: 1 }),
      T({ id: "navn", x: 160, y: 760, w: 1200, h: 50, text: "René Gardos · januar 2027", size: 36, color: p.text, opacity: 0.8 }),
    ] },
    { bg: "#ffffff", els: [
      T({ id: "s2titel", x: 150, y: 140, w: 1620, h: 110, text: "Tre fokusområder", font: "display", size: 84, color: p.dark }),
      ...["Flere faste kunder", "Bedre planlægning", "Stærkere brand"].flatMap((t, i) => [
        E({ id: `nr${i}`, x: 150 + i * 560, y: 380, w: 120, h: 120, fill: p.accent }),
        T({ id: `nrt${i}`, x: 150 + i * 560, y: 410, w: 120, h: 60, text: String(i + 1), font: "display", size: 56, color: p.dark, align: "center" }),
        T({ id: `punkt${i}`, x: 150 + i * 560, y: 540, w: 460, h: 140, text: t, size: 50, weight: 700, color: p.dark, lineHeight: 1.15 }),
      ]),
    ] }] }) },
  certifikat: { label: "Diplom / gavekort", format: "a4l", kind: "Diplom", build: (p) => ({ title: "Gavekort", pages: [{ bg: p.light, els: [
    R({ id: "ramme", x: 40, y: 40, w: 1043, h: 714, fill: "none", stroke: p.accent, strokeW: 6 }),
    R({ id: "bånd", x: 0, y: 300, w: 1123, h: 190, fill: p.main }),
    T({ id: "kicker", x: 100, y: 130, w: 923, h: 40, text: "GAVEKORT", size: 30, weight: 800, color: p.main, align: "center", spacing: 10 }),
    T({ id: "titel", x: 100, y: 330, w: 923, h: 130, text: "1 x hovedrengøring", font: "serif", size: 86, italic: true, color: "#ffffff", align: "center" }),
    T({ id: "til", x: 100, y: 540, w: 923, h: 50, text: "Til: Mor · Fra: René", size: 32, color: p.dark, align: "center" }),
    T({ id: "fod", x: 100, y: 640, w: 923, h: 40, text: "Gyldig til 31. december 2027", size: 22, italic: true, color: p.main, align: "center" }),
  ] }] }) },
  facebook_cover: { label: "Facebook-cover", format: "fb", kind: "Cover", build: (p) => ({ title: "Facebook-cover", pages: [{ bg: p.bg, els: [
    I({ id: "foto", x: 900, y: 0, w: 740, h: 624, query: "clean bright living room" }),
    R({ id: "skrå", x: 760, y: -100, w: 260, h: 900, fill: p.bg, rot: 12 }),
    T({ id: "titel", x: 260, y: 200, w: 640, h: 150, text: "Success Cleaning", font: "display", size: 92, color: p.text }),
    T({ id: "tekst", x: 260, y: 350, w: 640, h: 60, text: "Erhvervs- og privatrengøring i Odense", size: 36, color: p.accent }),
  ] }] }) },
  nyhedsbrev: { label: "Nyhedsbrev / folder", format: "a4", kind: "Folder", build: (p) => ({ title: "Nyhedsbrev", pages: [{ bg: "#ffffff", els: [
    R({ id: "top", x: 0, y: 0, w: 794, h: 300, fill: p.bg }),
    T({ id: "kicker", x: 60, y: 70, w: 674, h: 26, text: "NYHEDSBREV · DECEMBER", size: 16, weight: 800, color: p.accent, spacing: 4 }),
    T({ id: "titel", x: 60, y: 110, w: 674, h: 150, text: "Et år med vækst og nye kunder", font: "display", size: 58, color: p.text, lineHeight: 1.05 }),
    I({ id: "foto", x: 60, y: 340, w: 674, h: 300, query: "team office meeting happy", radius: 14 }),
    T({ id: "tekst1", x: 60, y: 670, w: 320, h: 330, text: "I år har vi fået 14 nye faste kunder og ansat to nye medarbejdere. Tak for tilliden – vi glæder os til 2027.", size: 16, color: "#333333", lineHeight: 1.6 }),
    R({ id: "boks", x: 414, y: 670, w: 320, h: 230, fill: p.light, radius: 14 }),
    T({ id: "boksoverskrift", x: 440, y: 694, w: 270, h: 30, text: "Nyt i 2027", size: 20, weight: 800, color: p.main }),
    T({ id: "bokstekst", x: 440, y: 732, w: 270, h: 160, text: "• Online booking\n• Vinduespudsning\n• Faste priser", size: 17, color: "#333333", lineHeight: 1.7 }),
    T({ id: "fod", x: 60, y: 1060, w: 674, h: 24, text: "successcleaning.dk · +45 12 34 56 78", size: 14, color: p.main, align: "center" }),
  ] }] }) },
  yt_thumb: { label: "YouTube-miniature", format: "yt", kind: "YouTube", build: (p) => ({ title: "YouTube-miniature", pages: [{ bg: p.bg, els: [
    I({ id: "foto", x: 620, y: 0, w: 660, h: 720, query: "surprised man face" }),
    S({ id: "pil", shape: "arrow", x: 470, y: 470, w: 220, h: 120, fill: p.accent, rot: -20 }),
    T({ id: "titel", x: 60, y: 90, w: 640, h: 360, text: "DET HER ÆNDREDE ALT", font: "display", size: 112, color: p.text, lineHeight: 0.95, outline: p.dark, outlineW: 8 }),
    S({ id: "mærke", shape: "badge", x: 60, y: 500, w: 190, h: 190, fill: p.accent }),
    T({ id: "mærketekst", x: 60, y: 565, w: 190, h: 60, text: "NY!", font: "display", size: 58, color: p.dark, align: "center" }),
  ] }] }) },
  li_post: { label: "LinkedIn-opslag", format: "li", kind: "Opslag", build: (p) => ({ title: "LinkedIn-opslag", pages: [{ bg: p.light, els: [
    R({ id: "side", x: 0, y: 0, w: 24, h: 627, fill: p.main }),
    T({ id: "kicker", x: 80, y: 90, w: 700, h: 30, text: "VI SØGER", size: 24, weight: 800, color: p.main, spacing: 5 }),
    T({ id: "titel", x: 76, y: 140, w: 720, h: 220, text: "Servicemedarbejder til vores team i Odense", font: "display", size: 66, color: p.dark, lineHeight: 1.05 }),
    T({ id: "tekst", x: 80, y: 430, w: 680, h: 80, text: "Fast tid · 30–37 timer · start 1. februar", size: 28, color: "#333333" }),
    E({ id: "cirkel", x: 860, y: 120, w: 280, h: 280, fill: p.accent }),
    T({ id: "ikon", x: 860, y: 190, w: 280, h: 140, text: "🧹", size: 120, align: "center" }),
    T({ id: "url", x: 820, y: 480, w: 340, h: 40, text: "successcleaning.dk/job", size: 24, weight: 700, color: p.main, align: "center" }),
  ] }] }) },
  pinterest: { label: "Pinterest-pin", format: "pin", kind: "Pin", build: (p) => ({ title: "Pin", pages: [{ bg: p.light, els: [
    I({ id: "foto", x: 0, y: 0, w: 1000, h: 900, query: "cozy scandinavian living room" }),
    R({ id: "boks", x: 70, y: 780, w: 860, h: 520, fill: "#ffffff", radius: 30, shadow: true }),
    T({ id: "kicker", x: 120, y: 830, w: 760, h: 40, text: "5 NEMME TRICKS", size: 34, weight: 800, color: p.main, align: "center", spacing: 5 }),
    T({ id: "titel", x: 110, y: 890, w: 780, h: 260, text: "Sådan får du et hyggeligt hjem til vinter", font: "serif", size: 70, color: p.dark, align: "center", lineHeight: 1.15 }),
    T({ id: "url", x: 120, y: 1390, w: 760, h: 40, text: "dinblog.dk", size: 32, color: p.main, align: "center" }),
  ] }] }) },
  kupon: { label: "Kupon / rabat", format: "a6", kind: "Kupon", build: (p) => ({ title: "Kupon", pages: [{ bg: p.accent, els: [
    R({ id: "ramme", x: 18, y: 18, w: 523, h: 361, fill: "none", stroke: p.dark, strokeW: 3, radius: 14 }),
    S({ id: "mærke", shape: "badge", x: 360, y: 40, w: 160, h: 160, fill: p.main }),
    T({ id: "procent", x: 360, y: 92, w: 160, h: 60, text: "-20%", font: "display", size: 50, color: "#ffffff", align: "center" }),
    T({ id: "titel", x: 40, y: 60, w: 310, h: 120, text: "Rabat på din næste rengøring", font: "display", size: 40, color: p.dark, lineHeight: 1.05 }),
    T({ id: "kode", x: 40, y: 230, w: 300, h: 40, text: "KODE: JUL20", size: 26, weight: 800, color: p.dark, spacing: 3, bg: "#ffffff" }),
    Q({ id: "qr", data: "https://successcleaning.dk", x: 400, y: 230, w: 110, h: 110 }),
    T({ id: "fod", x: 40, y: 320, w: 330, h: 30, text: "Gælder til 31. januar 2027", size: 15, italic: true, color: p.dark }),
  ] }] }) },
  takkekort: { label: "Takkekort", format: "a6", kind: "Kort", build: (p) => ({ title: "Tak", pages: [{ bg: p.light, els: [
    S({ id: "hjerte", shape: "heart", x: 230, y: 50, w: 100, h: 90, fill: p.main }),
    T({ id: "titel", x: 30, y: 150, w: 499, h: 110, text: "Tusind tak", font: "hand", size: 84, color: p.dark, align: "center" }),
    T({ id: "tekst", x: 60, y: 275, w: 439, h: 70, text: "for jeres hjælp og de fine ord. Det betød rigtig meget.", size: 18, color: "#444444", align: "center", lineHeight: 1.45 }),
  ] }] }) },
  julekort: { label: "Julekort", format: "a6", kind: "Kort", build: (p) => ({ title: "Glædelig jul", pages: [{ bg: p.bg, gradient: { from: p.main, to: p.dark, angle: 170 }, els: [
    ...[[60, 40, 22], [150, 90, 14], [470, 50, 26], [390, 120, 12], [500, 300, 16], [40, 300, 12]].map(([x, y, r], i) => S({ id: `stjerne${i}`, shape: "star", x, y, w: r * 2, h: r * 2, fill: p.accent, opacity: 0.85 })),
    T({ id: "titel", x: 30, y: 130, w: 499, h: 110, text: "Glædelig jul", font: "hand", size: 80, color: "#ffffff", align: "center" }),
    T({ id: "tekst", x: 60, y: 255, w: 439, h: 50, text: "og godt nytår fra os alle", size: 20, color: p.accent, align: "center" }),
  ] }] }) },
  prisliste: { label: "Prisliste", format: "a4", kind: "Prisliste", build: (p) => ({ title: "Prisliste", pages: [{ bg: "#ffffff", els: [
    R({ id: "top", x: 0, y: 0, w: 794, h: 220, fill: p.bg }),
    T({ id: "titel", x: 60, y: 70, w: 674, h: 90, text: "Priser 2027", font: "display", size: 72, color: p.text }),
    ...[["Hovedrengøring (op til 100 m²)", "1.995 kr."], ["Fast rengøring hver 14. dag", "495 kr."], ["Vinduespudsning, hus", "395 kr."], ["Flytterengøring", "fra 2.495 kr."], ["Erhverv – pr. time", "385 kr."]].flatMap(([n, pr], i) => [
      T({ id: `n${i}`, x: 70, y: 280 + i * 110, w: 480, h: 40, text: n, size: 26, color: p.dark }),
      T({ id: `p${i}`, x: 560, y: 280 + i * 110, w: 164, h: 40, text: pr, size: 26, weight: 800, color: p.main, align: "right" }),
      { type: "line", id: `l${i}`, x: 70, y: 345 + i * 110, w: 654, h: 2, stroke: "#e0e0e0", strokeW: 2 },
    ]),
    T({ id: "fod", x: 70, y: 900, w: 500, h: 80, text: "Alle priser inkl. moms. Ring for et fast tilbud.", size: 18, italic: true, color: "#555555", lineHeight: 1.5 }),
    Q({ id: "qr", data: "https://successcleaning.dk", x: 594, y: 880, w: 130, h: 130 }),
  ] }] }) },
  ugeplan: { label: "Ugeplan", format: "a4l", kind: "Plan", build: (p) => ({ title: "Ugeplan", pages: [{ bg: p.light, els: [
    T({ id: "titel", x: 50, y: 40, w: 700, h: 70, text: "Ugeplan", font: "display", size: 56, color: p.dark }),
    ...["Mandag", "Tirsdag", "Onsdag", "Torsdag", "Fredag", "Lørdag", "Søndag"].flatMap((d, i) => [
      R({ id: `kol${i}`, x: 50 + i * 147, y: 140, w: 137, h: 600, fill: "#ffffff", radius: 12, stroke: "#e3e3e3", strokeW: 1 }),
      R({ id: `hd${i}`, x: 50 + i * 147, y: 140, w: 137, h: 50, fill: i >= 5 ? p.accent : p.main, radius: 12 }),
      T({ id: `dag${i}`, x: 50 + i * 147, y: 152, w: 137, h: 30, text: d, size: 18, weight: 800, color: i >= 5 ? p.dark : "#ffffff", align: "center" }),
    ]),
  ] }] }) },
  tomt: { label: "Tomt design", format: "a4", kind: "Tomt", build: () => ({ title: "Uden titel", pages: [{ bg: "#ffffff", els: [] }] }) },
};

/** Byg en skabelon i en palette. Returnerer et rent design. Ren funktion. */
export function fromTemplate(id, paletteId = "hav", now = Date.now()) {
  const t = TEMPLATES[id] || TEMPLATES.tomt;
  const p = PALETTES[paletteId] || PALETTES.hav;
  const raw = t.build(p);
  return cleanDesign({ id: newId("d"), title: raw.title, format: t.format, pages: raw.pages, brand: { colors: [p.main, p.accent, p.dark] } }, now);
}

/** Skift farverne i et design til en anden palette (farve for farve). Ren funktion. */
export function recolor(design, fromId, toId) {
  const a = PALETTES[fromId], b = PALETTES[toId]; if (!a || !b) return design;
  const map = new Map(Object.keys(a).filter((k) => k !== "label").map((k) => [a[k].toLowerCase(), b[k].toLowerCase()]));
  const sw = (c) => (c && map.has(String(c).toLowerCase()) ? map.get(String(c).toLowerCase()) : c);
  return { ...design, pages: design.pages.map((pg) => ({ ...pg, bg: sw(pg.bg), ...(pg.gradient ? { gradient: { ...pg.gradient, from: sw(pg.gradient.from), to: sw(pg.gradient.to) } } : {}),
    els: pg.els.map((e) => ({ ...e, ...(e.fill ? { fill: sw(e.fill) } : {}), ...(e.stroke ? { stroke: sw(e.stroke) } : {}), ...(e.color ? { color: sw(e.color) } : {}), ...(e.bg ? { bg: sw(e.bg) } : {}) })) })) };
}

/** Hvor høj en tekst bliver ca. (tegnbredde ≈ 0,5 × størrelse). Ren funktion. */
const estH = (text, size, w, lh = 1.4) => String(text).split("\n").reduce((n, ln) => n + Math.max(1, Math.ceil((ln.length * size * 0.5) / w)), 0) * size * lh;
const plain = (md) => String(md || "").replace(/\*\*|__|`|^#+\s*/gm, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();

/**
 * Et Skriv-dokument (brev, rapport, artikel …) som et færdigt design i A4: forside med titel og evt. billede,
 * derefter afsnittene med overskrifter, punktlister, faktabokse, citater og tabeller – fordelt på så mange sider, der skal til.
 * Alt kan derefter rettes som i Canva. Ren funktion.
 */
export function docToDesign(doc, paletteId = "hav", now = Date.now(), { cover: withCover = true } = {}) {
  const p = PALETTES[paletteId] || PALETTES.hav, W = 794, H = 1123, M = 72, CW = W - 2 * M, BOT = H - 80;
  const pages = [];
  // forside
  const cover = [];
  const img = doc.cover?.url || doc.coverQuery;
  if (img) cover.push(I({ id: "forside_foto", x: 0, y: 0, w: W, h: 620, ...(doc.cover?.url ? { src: doc.cover.url, credit: doc.cover.credit || "" } : { query: doc.coverQuery }) }), R({ id: "forside_tone", x: 0, y: 0, w: W, h: 620, fill: p.dark, opacity: 0.25 }));
  const ty = img ? 680 : 300;
  if (!img) cover.push(E({ id: "forside_cirkel", x: W - 330, y: H - 360, w: 560, h: 560, fill: p.main, opacity: 0.9 }), E({ id: "forside_cirkel2", x: W - 170, y: H - 520, w: 240, h: 240, fill: p.accent, opacity: 0.95 }));
  cover.push(R({ id: "forside_streg", x: M, y: ty - 30, w: 90, h: 8, fill: p.accent, radius: 4 }),
    T({ id: "titel", x: M, y: ty, w: CW, h: estH(doc.title, 60, CW, 1.05), text: doc.title || "Dokument", font: "display", size: 60, color: img ? p.dark : p.text, lineHeight: 1.05 }));
  if (doc.subtitle) cover.push(T({ id: "undertitel", x: M, y: ty + estH(doc.title, 60, CW, 1.05) + 24, w: CW, h: estH(doc.subtitle, 28, CW), text: doc.subtitle, size: 28, color: img ? p.dark : p.text, opacity: 0.85 }));
  const meta = Object.entries(doc.meta || {}).map(([k, v]) => `${k}: ${v}`).join("   ·   ");
  if (meta) cover.push(T({ id: "meta", x: M, y: H - 120, w: CW, h: 40, text: meta, size: 14, color: img ? p.dark : p.text, opacity: 0.7 }));
  if (withCover) pages.push({ bg: img ? p.light : p.bg, els: cover });
  // indhold
  let els = [], y = M, n = 0;
  const flush = () => { if (els.length) pages.push({ bg: "#ffffff", els }); els = []; y = M; };
  const id = (k) => `${k}_${++n}`;
  const put = (h, make) => { if (y + h > BOT && els.length) flush(); make(y); y += h; };
  const para = (text, o = {}) => { const size = o.size || 15, w = o.w || CW, h = estH(text, size, w, o.lh || 1.5);
    // et afsnit, der ikke kan være på det, der er tilbage af siden, deles ved en sætning
    if (h > Math.max(BOT - y, (BOT - M) * 0.5) && text.length > 200) { const mid = text.length >> 1, cut = text.lastIndexOf(". ", mid) > 40 ? text.lastIndexOf(". ", mid) + 1 : text.lastIndexOf(" ", mid);
      if (cut > 0) { para(text.slice(0, cut).trim(), { ...o, after: 4 }); para(text.slice(cut).trim(), o); return; } }
    put(h + (o.after ?? 14), (yy) => els.push(T({ id: id(o.k || "tekst"), x: o.x ?? M, y: yy, w, h, text, size, color: o.color || "#222222", lineHeight: o.lh || 1.5, ...(o.extra || {}) }))); };
  if (!withCover) {   // uden forside: titlen øverst på side 1 (Bordet)
    const th = estH(doc.title || "Dokument", 40, CW, 1.1); put(th + 8, (yy) => els.push(T({ id: "titel", x: M, y: yy, w: CW, h: th, text: doc.title || "Dokument", font: "display", size: 40, color: p.dark, lineHeight: 1.1 })));
    if (doc.subtitle) para(doc.subtitle, { size: 18, color: "#555555", after: 10 });
    put(26, (yy) => els.push(R({ id: "titelstreg", x: M, y: yy, w: 80, h: 6, fill: p.accent, radius: 3 })));
  }
  for (const sec of doc.sections || []) {
    if (sec.title) { put(10, () => {}); if (sec.image?.ratio && els.length && y + 50 + Math.min(CW * sec.image.ratio, BOT - M - 80) > BOT) flush();   // overskriften følger med sit billede
      para(sec.title, { size: 26, k: "overskrift", color: p.dark, lh: 1.15, after: 10, extra: { weight: 700, font: "serif" } }); }
    if (sec.image?.url && sec.image.ratio) { const ih = Math.min(CW * sec.image.ratio, BOT - M - 80), iw = ih / sec.image.ratio; put(ih + 18, (yy) => els.push(I({ id: id("billede"), x: M + (CW - iw) / 2, y: yy, w: iw, h: ih, radius: 8, src: sec.image.url, credit: sec.image.credit || "" }))); }   // hele billedet (graf/tegning), ikke beskåret
    else if (sec.image?.url || sec.imageQuery) put(330, (yy) => els.push(I({ id: id("billede"), x: M, y: yy, w: CW, h: 310, radius: 10, ...(sec.image?.url ? { src: sec.image.url, credit: sec.image.credit || "" } : { query: sec.imageQuery }) })));
    if (sec.kind === "quote") { const t = "“" + plain(sec.md) + "”", h = estH(t, 22, CW - 40, 1.35);
      put(h + 30, (yy) => { els.push(R({ id: id("citatstreg"), x: M, y: yy, w: 6, h, fill: p.accent }), T({ id: id("citat"), x: M + 24, y: yy, w: CW - 24, h, text: t, size: 22, font: "serif", italic: true, color: p.main, lineHeight: 1.35 })); }); }
    else if (sec.md) for (const para_ of plain(sec.md).split(/\n{2,}/)) para(para_);
    if (sec.kind === "facts" && sec.items?.length) { const t = sec.items.map(([a, b]) => `${a}: ${b}`).join("\n"), h = estH(t, 15, CW - 48, 1.6) + 40;
      put(h + 18, (yy) => { els.push(R({ id: id("faktaboks"), x: M, y: yy, w: CW, h, fill: p.light, radius: 12 }), T({ id: id("fakta"), x: M + 24, y: yy + 20, w: CW - 48, h: h - 40, text: t, size: 15, color: p.dark, lineHeight: 1.6 })); }); }
    else if (sec.items?.length) sec.items.forEach((it, i) => para((sec.kind === "steps" ? `${i + 1}. ` : "•  ") + plain(it), { after: 6, x: M + 12, w: CW - 12 }));
    if (sec.kind === "table" && sec.rows?.length) {
      const cols = Math.max(sec.head?.length || 0, ...sec.rows.map((r) => r.length)), cw = CW / cols;
      const row = (cells, head) => { const h = Math.max(...cells.map((c) => estH(c, 13, cw - 16, 1.35))) + 16;
        put(h, (yy) => { els.push(R({ id: id("rad"), x: M, y: yy, w: CW, h, fill: head ? p.main : els.length % 2 ? "#f4f4f4" : "#ffffff" }));
          cells.forEach((c, j) => c && els.push(T({ id: id("celle"), x: M + j * cw + 8, y: yy + 8, w: cw - 16, h: h - 16, text: c, size: 13, weight: head ? 700 : 400, color: head ? "#ffffff" : "#222222", lineHeight: 1.35 }))); }); };
      if (sec.head?.length) row(sec.head, true);
      sec.rows.forEach((r) => row(r, false)); put(16, () => {});
    }
  }
  if (doc.lines?.length) { const total = doc.lines.reduce((a, l) => a + l.antal * l.pris, 0);
    doc.lines.forEach((l) => para(`${l.tekst} – ${l.antal} ${l.enhed} × ${l.pris.toLocaleString("da-DK")} kr.`, { after: 6 }));
    para(`I alt: ${total.toLocaleString("da-DK")} kr.`, { size: 20, extra: { weight: 700 }, color: p.dark }); }
  flush();
  // sidetal
  pages.forEach((pg, i) => { if (i) pg.els.push(T({ id: `sidetal_${i}`, x: M, y: H - 52, w: CW, h: 20, text: `${doc.title || ""} · ${i + 1}`, size: 11, color: "#888888", align: "right" })); });
  return cleanDesign({ title: doc.title || "Dokument", format: "a4", pages }, now);
}

export { FORMATS };
