// Tegneflade som i AutoCAD: værktøjer, kommandolinje (længder, @dx,dy, @L<vinkel), objektsnap (ende, midte, nærmeste),
// ortho, greb til at flytte og strække vægge, træk døre/vinduer langs væggen, flyt tekster, knib-zoom og panorering
// med fingrene, fuld skærm og konstruktionslag (isolering, mur). Al geometri ligger i cad-edit.js (testet).
import { hoejdekanter, tagetage } from "./tagetage.js";
import { forskyd, gering, skraaMaal } from "./fri-form.js";
import * as SO from "./skraa-ord.js";
import * as BV from "./bue-vaeg.js";
import { $, aiReady, esc, generate, save, state, toast } from "./core.js";
import { arkRamme, holdPaaArk, fotoMatrix } from "./luft-model.js";
import { fotoNu, hentFoto } from "./luft-foto.js";
import * as UP from "./ude-plan.js";
import { siteParts, sitePartsSVG, moveSiteElement, removeSiteById } from "./site-elements.js";
import { bounds, plan2d, wallGeom } from "./cad.js";
import * as E from "./cad-edit.js";
import { outwardSign, planLayers } from "./cad-build.js";
import { detectRooms, dimGeometry, sectionLine } from "./cad-plan.js";
import * as IT from "./cad-items.js";
import * as DR from "./cad-drop.js";
import * as DYN from "./cad-dyn.js";
import * as FIN from "./finishes.js";
import * as SK from "./skema.js";
import * as FL from "./flere.js";
import * as FAM from "./familier.js";
import * as DET from "./detalje.js";
import * as DUI from "./detalje-ui.js";
import { axesOf, openingSchedule } from "./cad-annot.js";
import * as DSG from "./design.js";
import * as VT from "./vaegtyper.js";
import * as VR from "./vaegtype-ret.js";
import * as VU from "./vaegtype-ui.js";
import * as NS from "./cad-naeste.js";
import * as PEN from "./cad-pen.js";
import * as LAGV from "./cad-lag.js";
import * as ML from "./moebel-lag.js";
import * as MLU from "./moebel-lag-ui.js";
import { fangMere } from "./cad-fang.js";
import { mountAfstand } from "./afstand-ui.js";
import { hold, bindingSVG } from "./bindinger.js";
import { taenk, husk } from "./plantaenk.js";
import { mountValg } from "./cad-valg-ui.js";
import { samlNy } from "./cad-samling.js";

const I = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TOOLS = [
  ["select", "Vælg og flyt", I('<path d="M5 3l14 8-6 1.5L10 19z"/>'), "V"],
  ["multi", "Vælg område eller flere", I('<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 3"/><path d="M9 12l2 2 4-4"/>'), "MA"],
  ["pan", "Panorér", I('<path d="M8 13V5.5a1.5 1.5 0 013 0V12m0-1V4.5a1.5 1.5 0 013 0V12m0-6.5a1.5 1.5 0 013 0V14a6 6 0 01-6 6h-1a6 6 0 01-5-2.7L4.6 14a1.5 1.5 0 012.4-1.8L8 13"/>'), "P"],
  ["ext", "Ydervæg", I('<path d="M3 17h18M3 13h18" stroke-width="2.6"/>'), "VÆG"],
  ["int", "Indervæg", I('<path d="M3 15h18"/>'), "I"],
  ["rect", "Rektangel (4 vægge)", I('<rect x="4" y="6" width="16" height="12" rx="1"/>'), "R"],
  ["skraa", "Skrå væg (hver 15°)", I('<path d="M4 19L20 7" stroke-width="2.6"/><path d="M4 19h9" stroke-dasharray="2 2.500"/>'), "SV"],
  ["buev", "Buet væg", I('<path d="M3 18C6 8 18 8 21 18" stroke-width="2.6"/><circle cx="3" cy="18" r="1.4"/><circle cx="21" cy="18" r="1.4"/>'), "BV"],
  ["pen", "Frihånd – Jarvis retter op", I('<path d="M4 17c3-7 5 4 8-3s4 3 8-4"/><path d="M17 4l3 3-2 2-3-3z"/>'), "PE"],
  ["window", "Vindue", I('<path d="M3 12h18M3 9h18M3 15h18"/>'), "VI"],
  ["door", "Dør", I('<path d="M5 20V8m0 0a12 12 0 0112 12M5 20h14"/>'), "D"],
  ["label", "Rumtekst", I('<path d="M6 6h12M12 6v13"/>'), "T"],
  ["item", "Møbler", I('<rect x="3" y="10" width="18" height="7" rx="2"/><path d="M5 10V7a2 2 0 012-2h10a2 2 0 012 2v3M5 17v2M19 17v2"/>'), "MØ"],
  ["linje", "Linje", I('<path d="M4 19L20 5"/><circle cx="4" cy="19" r="1.6"/><circle cx="20" cy="5" r="1.6"/>'), "LI"],
  ["frekt", "Firkant", I('<rect x="4" y="6" width="16" height="12"/>'), "FR"],
  ["cirkel", "Cirkel", I('<circle cx="12" cy="12" r="8"/><path d="M12 12h8"/>'), "CI"],
  ["bue", "Bue", I('<path d="M4 18A14 14 0 0 1 20 18"/><circle cx="4" cy="18" r="1.6"/><circle cx="20" cy="18" r="1.6"/><circle cx="12" cy="6.800" r="1.6"/>'), "BU"],
  ["vinkel", "Vinkelmål", I('<path d="M5 19h15M5 19L16 6"/><path d="M12 19a7 7 0 0 0-2.500-5.400"/>'), "VM"],
  ["sky", "Revisionssky", I('<path d="M7 18a4 4 0 0 1-1-7.900 5 5 0 0 1 9.600-1.600A4.500 4.500 0 0 1 17 18z"/>'), "SKY"],
  ["note", "Note med pil", I('<path d="M4 20l6-6M4 20l1-4M4 20l4-1"/><path d="M11 5h9v7h-9z"/>'), "NO"],
  ["skrav", "Skravering", I('<path d="M4 5h16v14H4z"/><path d="M4 13l8-8M4 19L18 5M10 19L20 9M16 19l4-4"/>'), "SK"],
  ["fyld", "Skravér et rum", I('<path d="M4 5h16v14H4z" stroke-width="2.6"/><path d="M7 16l8-8M11 16l6-6"/>'), "SR"],
  ["komp", "Egne komponenter", I('<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z"/><path d="M4 7.500l8 4.500 8-4.500M12 12v9"/>'), "KO"],
  ["afst", "Afstand og lås", I('<path d="M4 5v14M20 5v14M4 12h16"/><path d="M7 9.500L4 12l3 2.500M17 9.500l3 2.500-3 2.500"/>'), "AF"],
  ["measure", "Mål", I('<path d="M4 16L16 4l4 4L8 20z"/><path d="M9 11l2 2M12 8l2 2"/>'), "M"],
  ["trim", "Trim (skær til)", I('<path d="M4 20L20 4"/><path d="M4 8h9M11 16h9" stroke-dasharray="2 2"/><circle cx="6" cy="6" r="2"/>'), "TR"],
  ["forl", "Forlæng", I('<path d="M4 16h9"/><path d="M13 16h5" stroke-dasharray="2 2"/><path d="M19 5v15"/><path d="M15 13l3 3-3 3"/>'), "FO"],
  ["fillet", "Hjørne (fillet)", I('<path d="M5 20V9a4 4 0 014-4h11"/><circle cx="5" cy="20" r="1.5"/><circle cx="20" cy="5" r="1.5"/>'), "FI"],
  ["saml", "Saml to vægge", I('<path d="M4 20V8h9"/><path d="M13 8h7" stroke-dasharray="2 2"/><circle cx="4" cy="8" r="2"/>'), "SAML"],
  ["del", "Del en væg", I('<path d="M3 12h7M14 12h7" stroke-width="2.6"/><path d="M12 5v14" stroke-dasharray="2.500 2.500"/>'), "BR"],
  ["rens", "Ret alle samlinger", I('<path d="M4 19V6h10M20 6v13H9"/><path d="M12.500 12l2 2 4-4"/>'), "RET"],
  ["dim", "Mållinje", I('<path d="M4 8v8M20 8v8M4 12h16"/><path d="M7 10l-3 2 3 2M17 10l3 2-3 2"/>'), "DIM"],
  ["area", "Areal", I('<path d="M4 18L7 5l10 3 3 10z"/><path d="M9 13h4" />'), "AA"],
  ["erase", "Slet", I('<path d="M6 6l12 12M18 6L6 18"/>'), "S"],
];
// Almindelige modulmål (1 M = 100 mm): bredde, højde, brystning
const DOERMAAL = [[700, 2100, 0], [800, 2100, 0], [900, 2100, 0], [1000, 2100, 0], [1500, 2100, 0], [1800, 2100, 0], [2400, 2100, 0], [3000, 2100, 0]];
const VINDUESMAAL = [[600, 600, 1500], [600, 1200, 900], [900, 900, 1200], [900, 1200, 900], [1200, 1200, 900], [1500, 1200, 900], [1800, 1200, 900], [2100, 1200, 900], [1200, 1500, 600], [1800, 1500, 600], [900, 2100, 0], [1200, 2100, 0], [1800, 2100, 0], [2400, 2100, 0]];
// Værktøjerne samlet i få grupper (som de store tegneapps): et tryk på gruppen vælger det senest brugte og viser resten
const G = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const GROUPS = [
  ["Vælg", ["select", "multi", "pan"], G('<path d="M5 3l14 8-6 1.5L10 19z"/>')],
  ["Væg", ["ext", "int", "rect", "skraa", "buev", "pen"], G('<path d="M4 5h16v14H4zM4 12h9v7M8 5v7"/>')],
  ["Åbning", ["window", "door"], G('<path d="M5 20V5h10v15M3 20h18"/><path d="M12 12.5h.01"/>')],
  ["Indret", ["item", "komp", "label"], G('<path d="M4 12V8a2 2 0 012-2h12a2 2 0 012 2v4"/><path d="M3 12h3v3h12v-3h3v6H3zM6 18v2M18 18v2"/>')],
  ["Tegn", ["linje", "frekt", "cirkel", "bue", "note", "skrav", "fyld", "vinkel", "sky"], G('<path d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M14 6l4 4"/>')],
  ["Mål", ["afst", "measure", "dim", "area"], G('<path d="M4 16L16 4l4 4L8 20z"/><path d="M8 12l2 2M11 9l2 2M14 6l2 2"/>')],
  ["Ret", ["saml", "trim", "forl", "fillet", "del", "rens", "erase"], G('<path d="M20 20H9l-5-5 9-9 7 7-7 7"/><path d="M8.500 10.500l7 7"/>')],
];
const PROMPT = {
  select: "Tryk på en væg, dør, vindue, møbel eller et rum. Hold på en væg, og træk den. Mål kan trykkes på og skrives.",
  multi: "Tryk på vægge og møbler, eller træk en ramme: mod højre tager det, der er helt inde – mod venstre alt, den rører.",
  pan: "Træk for at panorere – knib for at zoome.",
  ext: "Ydervæg – angiv første punkt:", int: "Indervæg – angiv første punkt:", rect: "Rektangel – angiv første hjørne:",
  pen: "Tegn frit – stregen bliver til væg, rum, dør eller vindue. Kruseduller sletter.",
  window: "Tryk på en væg for at indsætte et vindue.", door: "Tryk på en væg for at indsætte en dør.",
  buev: "Buet væg – hvor begynder den?", bue: "Bue – startpunkt:", vinkel: "Vinkelmål – tryk på hjørnet:", sky: "Revisionssky – første hjørne:",
  linje: "Linje – første punkt:", frekt: "Firkant – første hjørne:", cirkel: "Cirkel – centrum:", note: "Note – tryk på det, noten handler om:", skrav: "Skravering – tryk på hjørnerne, og slut på det første:", fyld: "Tryk i det rum, der skal skraveres.", komp: "Vælg en komponent, og tryk på planen, hvor den skal stå.",
  label: "Tryk hvor rumteksten skal stå.", item: "Vælg et møbel og tryk i planen – eller træk det ind fra listen.", measure: "Mål – angiv første punkt:", trim: "Trim: tryk på den del af en væg eller streg, der skal væk.", forl: "Forlæng: tryk på enden af en væg eller streg – den går ud til det første, den rammer.", fillet: "Hjørne: tryk på første væg.",
  saml: "Saml: tryk på den første væg.", del: "Del: tryk på væggen, hvor den skal deles.", rens: "Tryk på en orange ring for at lukke den, eller ret dem alle.",
  afst: "Tryk på to ting – væg, dør, vindue, møbel eller skel – så ser du afstanden og kan skrive den.",
  dim: "Mållinje – angiv første punkt (gemmes på tegningen):", area: "Areal: tryk på hjørnerne – tryk på første punkt eller skriv C for at lukke.", erase: "Tryk på det, der skal slettes.",
};

export function mountPlanEditor(host, { get, set, sections = () => [], onDrag = null, onDraw = null, onAdresse = null, onMoebler = null }) {
  let tool = "select", start = null, chainStart = null, cursor = null, snapKind = null, selected = null, measureLine = null, vb = null;
  let temp = null, areaPts = [], areaDone = null;                                   // midlertidig model under træk (gemmes først når du slipper)
  const layers = { ark: !!state.settings.cadVis?.ark, photo: !!state.settings.cadVis?.foto, dims: true, text: true, openings: true, grid: true, build: true, rooms: true, items: true, axes: true, tags: true, vt: true };
  // Vægtyper: hvad der tegnes med (null = som huset), og hvad målene på et rektangel gælder
  VU.css(); const tegnType = { ext: null, int: null }; let firDel = "ext", firLinje = "midte";
  const typeNu = (del, m = get()) => tegnType[del] || VT.typeAf(m, m.vstd?.[del]) || null, brugT = (del, m) => typeNu(del, m) || VR.standardType(m, del);
  const vaelgT = (o) => VU.aabnValg({ m: get(), gemte: state.settings.cadVtyper || [], gem: (l) => { state.settings.cadVtyper = l; save("settings"); }, generate: aiReady() ? generate : null, toast, ...o });
  const vaelgTil = (ids) => { const m = get(), w = m.walls[ids[0]], del = w.type === "int" ? "int" : "ext"; if (ids.some((i) => (m.walls[i].type === "int") !== (del === "int"))) return toast("Vælg enten ydervægge eller indervægge, ikke begge dele"); if (m._level && del === "ext") return toast("Ydervæggene er fælles for alle etager. Ret dem i stueplanet."); vaelgT({ del, ids, nu: VR.vaegensType(m, w), brug: (t, x) => { let n; try { VU.brugType(get(), del, ids, t, x, (q) => { n = q; }); } catch (e) { toast(e.message); return false; } return commit(() => n, t ? `${t.navn} er sat på` : "Følger huset igen"); } }); };
  let placeRot = 0, flere = new Set(), trin = 100, VA = null, mellemrum = false;   // VA: vælg område, funktioner på det valgte og vægsamlinger (cad-valg-ui.js)
  let kaede = null, skPts = [], naeste = {}, komp = null, foersteDet = null; const FRI = { linje: "linje", frekt: "rekt", cirkel: "cirkel", note: "note", skrav: "skravering", fyld: "skravering", bue: "bue", vinkel: "vinkel", sky: "sky" };   // det frit tegnede: linjen under arbejde, skraveringens punkter, stil for det næste
  const kompListe = () => state.settings.cadKomp || [], gemKomp = (l) => { state.settings.cadKomp = l; save("settings"); };
  let roomsCache = { key: "", rooms: [] };
  const roomsOf = (m) => { const key = JSON.stringify(m.walls) + JSON.stringify(m.labels || []); if (roomsCache.key !== key) roomsCache = { key, rooms: detectRooms(m, temp ? 100 : 50) }; return roomsCache.rooms; };
  let snapOn = true, orthoOn = true, skraa = false; const lige = () => orthoOn && !skraa;   // skraa: værktøjet "Skrå væg" (låser hver 15°)
  // Næste skridt (forslag med ét tryk), sporing (flugt med hjørner) og frihånd med pen
  Object.assign(layers, { naeste: state.settings.cadNaeste !== false, spor: state.settings.cadSpor !== false, pen: state.settings.cadPen !== false, saml: state.settings.cadSaml !== false });
  let forslag = [], aiForslag = [], skjulte = new Set(), sidste = null, sporLinjer = [], penPts = null, nsT = 0, aiVenter = false;
  let hist = new E.History(get());
  // Mens noget trækkes, ses det med det samme, hvad låsene trækker med sig (bindinger.js)
  let fulgtAf = null, fulgtM = null; const medLaase = (n) => { if (fulgtAf !== n) { fulgtAf = n; fulgtM = n; try { const h = hold(get(), n); if (!h.fejl && h.m.walls.length === n.walls.length) fulgtM = h.m; } catch { /* vis trækket, som det er */ } } return fulgtM; };
  const model = () => (temp ? (drag?.moved && temp.bindinger?.length ? medLaase(temp) : temp) : VA?.vis()?.m || get());

  host.innerHTML = `
    <div class="pe-wrap">
      <div class="pe-toolbar" role="toolbar" aria-label="Tegneværktøjer">
        ${GROUPS.map(([name, keys, ic], gi) => `<div class="pe-g"><button type="button" class="pe-gb" data-g="${gi}" aria-haspopup="true" aria-expanded="false" aria-label="${name}">${ic}<span>${name}</span></button>
          <div class="pe-fly" hidden role="group" aria-label="${name}">${keys.map((key) => { const [k, n, i2, sc] = TOOLS.find((t) => t[0] === key); return `<button type="button" class="pe-tb" data-tool="${k}" aria-pressed="${k === tool}">${i2}<span>${n}</span><kbd>${sc}</kbd></button>`; }).join("")}</div></div>`).join("")}
      </div>
      <div class="pe-canvas">
        <svg class="pe-svg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Plantegning – tegneflade"></svg>
        <div class="pe-touch"></div>
        <div class="pe-hud" aria-live="polite"></div>
        <div class="pe-tip" hidden><span></span><button type="button" data-done>Færdig</button></div>
        <div class="pe-naeste" hidden role="group" aria-label="Forslag til næste skridt"></div>
        <div class="pe-float" role="toolbar" aria-label="Visning">
          <button type="button" data-act="undo" title="Fortryd (Ctrl+Z)" aria-label="Fortryd">${I('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>')}</button>
          <button type="button" data-act="redo" title="Gentag (Ctrl+Shift+Z)" aria-label="Gentag">${I('<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 000 12h3"/>')}</button>
          <button type="button" data-act="fit" title="Zoom til alt (Z)" aria-label="Zoom til alt">${I('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5M8.5 11h5"/>')}</button>
        </div>
      </div>
      <div class="pe-status">
        <details class="pe-show"><summary class="pe-laybtn" aria-label="Lag og hjælpelinjer">${G('<path d="M12 4l9 5-9 5-9-5z"/><path d="M3 14l9 5 9-5"/>')}<span>Lag</span></summary><div class="pe-showmenu">
          <div class="pe-mh">Visning – ét tryk sætter lagene</div><div class="pe-lv" role="group" aria-label="Lagvisning"></div>
          <div class="pe-mh">Hjælp til at tegne</div>
          <button class="pe-toggle on" data-tg="snap" title="Objektsnap (F3)"><i class="pe-sw" style="--c:#35c2ee"></i>Fang hjørner og midter</button>
          <button class="pe-toggle on" data-tg="ortho" title="Ortho (F8)"><i class="pe-sw" style="--c:#35c2ee"></i>Kun vandret og lodret</button>
          <button class="pe-toggle on" data-tg="spor" title="Stiplede hjælpelinjer, når du står i flugt med et hjørne et andet sted"><i class="pe-sw" style="--c:#35c2ee"></i>Flugt med hjørner</button>
          <button class="pe-toggle on" data-tg="naeste" title="Jarvis foreslår det næste skridt – ét tryk udfører det (Tab, mens du tegner vægge)"><i class="pe-sw" style="--c:#35d39a"></i>Forslag til næste skridt</button>
          <button class="pe-toggle on" data-tg="pen" title="Med en pen tegner du frit, og Jarvis retter op. Fingeren flytter stadig planen"><i class="pe-sw" style="--c:#35d39a"></i>Pennen tegner frit</button>
          <button class="pe-toggle on" data-tg="saml" title="En ny væg går selv det sidste stykke ud til den væg, den næsten rammer"><i class="pe-sw" style="--c:#35d39a"></i>Nye vægge samler sig selv</button>
          <div class="pe-mh">Vis på tegningen</div>
          <button class="pe-toggle" data-tg="ark" title="Arket er grunden: alt uden for skellet dæmpes, og man kan ikke rulle væk"><i class="pe-sw" style="--c:#e0574f"></i>Tegn på grunden</button>
          <button class="pe-toggle" data-tg="photo" title="Luftfoto under tegningen (som en raster-underlægning)"><i class="pe-sw" style="--c:#6f8f4e"></i>Luftfoto</button>
          <button class="pe-toggle on" data-tg="axes" title="Modullinjer 1-2-3 / A-B-C"><i class="pe-sw" style="--c:#8fa3b8"></i>Akser</button>
          <button class="pe-toggle on" data-tg="tags" title="Dør- og vinduesmærker"><i class="pe-sw" style="--c:#5cc8ff"></i>Mærker V1/D1</button>
          <button class="pe-toggle on" data-tg="vt" title="Vægtyper Y1, Y2 … og I1, I2 …"><i class="pe-sw" style="--c:#7fe0a8"></i>Vægtyper Y1/I1</button>
          <button class="pe-toggle on" data-tg="build" data-c="#d8b24a" title="Vis konstruktionslag"><i class="pe-sw" style="--c:#d8b24a"></i>Lag og isolering</button>
          <button class="pe-toggle on" data-tg="dims" data-c="#c9ced6" title="Vis målkæder"><i class="pe-sw" style="--c:#c9ced6"></i>Målkæder</button>
          <button class="pe-toggle on" data-tg="rooms" data-c="#6fd3a8" title="Vis rum og areal"><i class="pe-sw" style="--c:#6fd3a8"></i>Rum og areal</button>
          <button class="pe-toggle on" data-tg="items" data-c="#9aa1ab" title="Vis møbler"><i class="pe-sw" style="--c:#9aa1ab"></i>Møbler</button>
          <button class="pe-toggle on" data-tg="grid" data-c="#3a4654" title="Vis gitter"><i class="pe-sw" style="--c:#3a4654"></i>Gitter</button><div data-moebellag></div><div data-egnelag></div></div></details>
        <button class="pe-toggle pe-kbd" type="button" data-cmdtg title="Vis kommandolinjen">Kommando</button>
        <span class="pe-xy"></span>
      </div>
      <form class="pe-cmdline" autocomplete="off">
        <span class="pe-prompt"></span>
        <input class="pe-cmd" enterkeyhint="send" inputmode="text" aria-label="Kommando" placeholder="Skriv kommando eller mål, fx 4500 · @3000,0 · @4000<90 · R · C">
      </form>
      <div class="pe-legend" hidden><span><i class="ex"></i>Eksisterende</span><span><i class="ny"></i>Ny</span><span><i class="sec"></i>Snit</span></div>
      <div class="pe-props"></div>
    </div>`;
  // Al berøring går gennem en fast, usynlig flade oven på planen. Safari på iPhone/iPad følger ikke touch-action på SVG (WebKit 200610), så siden
  // rullede i stedet for at trække – og et træk dør, hvis det, man rørte ved, tegnes om undervejs (WebKit 164875). Fladen bliver altid stående.
  const flade = $(".pe-touch", host), under = (ev) => document.elementsFromPoint(ev.clientX, ev.clientY).find((e) => e !== flade && svg.contains(e)) || svg;
  const svg = $(".pe-svg", host), hud = $(".pe-hud", host), cmd = $(".pe-cmd", host), promptEl = $(".pe-prompt", host);

  // focusBox: zoom ind på netop dette udsnit (fx huset uden grund, lige efter et planforslag er brugt); flash: markering, der tegnes oven på i nogle sekunder
  let focusBox = null, focusMark = null, flashT = 0;
  const fit = () => {
    const m = get();
    const ark = !focusBox && layers.ark && arkRamme(m);
    let b = focusBox || (m.walls?.length ? bounds(m) : arkRamme(m) || { minX: 0, minY: 0, w: 10000, d: 8000 });
    const etHus = (m.site?.udhuse || []).some((u) => u.hus);   // en carport ved et rigtigt hus: vis altid begge dele
    const extra = focusBox ? [] : [...(etHus ? m.site.udhuse.filter((u) => u.hus) : m.site?.udhuse || []).flatMap((u) => u.pts), ...siteParts(m).filter((e) => !e.auto).flatMap((e) => [[e.x0, e.y0], [e.x1, e.y1]])];
    if (ark) { const x0 = Math.min(b.minX, ark.minX), y0 = Math.min(b.minY, ark.minY); b = { minX: x0, minY: y0, w: Math.max(b.minX + b.w, ark.minX + ark.w) - x0, d: Math.max(b.minY + b.d, ark.minY + ark.d) - y0 }; }   // arket er grunden
    else if (extra.length && m.walls?.length) { const xs = [b.minX, b.minX + b.w, ...extra.map((p) => p[0])], ys = [b.minY, b.minY + b.d, ...extra.map((p) => p[1])]; const hb = b; b = { minX: Math.min(...xs), minY: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), d: Math.max(...ys) - Math.min(...ys) };
      // Ligger udhusene langt væk, ville huset blive bittelille på en telefon. Så vises huset stort (med lidt luft), og man zoomer selv ud til resten.
      if (!etHus && (b.w > hb.w * 2.2 || b.d > hb.d * 2.2)) b = { minX: hb.minX - hb.w * 0.18, minY: hb.minY - hb.d * 0.18, w: hb.w * 1.36, d: hb.d * 1.36 }; }
    // Plads til målkæder og akser (faste px) og til øerne med værktøjer, så intet ligger under en knap
    const chat = svg.closest(".ws")?.classList.contains("tc-on"), r = svg.getBoundingClientRect(), W = r.width || 800, H = r.height || 600, big = W >= 700, lille = chat && !big && H < 340, enkel = lille || svg.closest(".ws")?.dataset.vis === "enkel", dimX = focusBox || ark || enkel ? (enkel ? (big ? 40 : 16) : 30) : m.walls?.length ? (big ? 108 : 92) : 30, dimY = focusBox || ark || enkel ? (enkel ? 20 : 34) : m.walls?.length ? (big ? 122 : 100) : 30;   // i fokus fylder huset skærmen – målkæderne må gerne gå ud over kanten
    const lav = big && H < 420;   // telefon på tværs: huset får højden, og de yderste målkæder ligger uden for kanten
    const L = lav ? 150 : big ? 84 : 0, T = lille ? 0 : lav ? 14 : big ? 50 : tool === "multi" ? 122 : 62, B = lille ? 14 : big ? 66 : tool === "afst" ? H * 0.47 : tool === "multi" ? 176 : 76;   // på telefon ligger målene i et panel under planen
    const k = Math.max(b.w / Math.max(80, W - L - 2 * dimX), b.d / Math.max(80, H - T - B - 2 * (lav ? 18 : dimY)));
    const w = W * k, h = H * k;
    vb = { x: b.minX + b.w / 2 - w / 2 - (L / 2) * k, y: -(b.minY + b.d / 2) - h / 2 - ((T - B) / 2) * k, w, h };
  };
  for (const k of ["ark", "photo", "naeste", "spor", "pen", "saml"]) host.querySelector(`[data-tg="${k}"]`)?.classList.toggle("on", !!layers[k]);
  fit();

  const toModel = (ev) => {
    const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [p.x, -p.y];
  };
  const pxToMm = () => vb.w / Math.max(1, svg.getBoundingClientRect().width || 900);
  const snapped = (p) => {
    sporLinjer = [];
    if (!snapOn) { snapKind = null; return p; }
    if (FRI[tool] || start || tool === "measure" || tool === "dim") { const f = DET.fang(model(), p, 14 * pxToMm()); if (f) { snapKind = f.kind; return f.p; } }
    const s = E.snap(p, model(), { grid: FRI[tool] && pxToMm() < 8 ? 10 : 50, tol: 14 * pxToMm(), mid: true, near: tool === "window" || tool === "door" || tool === "measure" || !!FRI[tool] });
    snapKind = s.kind === "grid" ? null : s.kind;
    // Intet hjørne eller midtpunkt tæt på: prøv skæring, vinkelret fra startpunktet og flugt med et hjørne et andet sted
    if (!snapKind && tool !== "select" && tool !== "pan" && tool !== "pen" && tool !== "multi") { const f = fangMere(p, model(), { tol: 12 * pxToMm(), fra: start, spor: layers.spor }); if (f) { snapKind = f.kind; sporLinjer = f.spor; return f.p; } }
    return [s.x, s.y];
  };
  const constrain = (p) => (start && (tool === "ext" || tool === "int" || tool === "linje") ? (lige() ? E.ortho(start, p) : snapKind ? p : E.polar(start, p)) : p);
  // Vejledningen står på selve tegningen (før kun i kommandolinjen, som er skjult på telefon og iPad)
  const setPrompt = (t) => {
    const txt = t || (start ? nextPrompt() : PROMPT[tool]); promptEl.textContent = txt;
    const tip = $(".pe-tip", host); tip.hidden = tool === "select" || tool === "pan"; tip.firstElementChild.textContent = txt;
    planNaeste();
  };
  const closeFly = () => host.querySelectorAll(".pe-fly").forEach((f) => { f.hidden = true; f.previousElementSibling.setAttribute("aria-expanded", "false"); });
  const nextPrompt = () => tool === "linje" ? "Næste punkt eller længde – tryk Færdig, når linjen slutter:" : tool === "frekt" || tool === "sky" ? "Modsat hjørne, eller bredde,højde:" : tool === "cirkel" ? "Radius – tryk eller skriv den:" : tool === "note" ? "Hvor skal teksten stå?" : tool === "rect" ? "Modsat hjørne, eller bredde,højde (fx 6000,4000):" : tool === "measure" ? "Andet punkt:" : lige() ? "Næste punkt, længde (fx 4500) eller C for at lukke:" : "Næste punkt – fri vinkel, 15° ad gangen. Skriv fx @4000<45, eller C for at lukke:";
  // Ændringer springer ikke – tegningen glider fra det, der vises nu, til det nye (180 ms). Selve modellen er gemt med det samme.
  const roligt = matchMedia("(prefers-reduced-motion: reduce)").matches; let glidId = 0;
  const stopGlid = () => { if (glidId) { cancelAnimationFrame(glidId); glidId = 0; temp = null; } };
  const glid = (fra, til) => { stopGlid(); temp = null; if (roligt || !DYN.mellem(fra, til, 0)) return draw(); const t0 = performance.now(), skridt = (nu) => { const k = Math.min(1, (nu - t0) / 180); if (k >= 1 || !host.isConnected) { glidId = 0; temp = null; return draw(); } temp = DYN.mellem(fra, til, 1 - (1 - k) ** 3); draw(); glidId = requestAnimationFrame(skridt); }; temp = fra; glidId = requestAnimationFrame(skridt); };
  // Møblerne følger med, når vægge, døre og vinduer flyttes (indret-levende.js). Hentes først, når tegningen er åbnet
  let LEV = null, levTid = 0; if (!get()?._loft) import("./indret-levende.js").then((Q) => { LEV = Q; }).catch((e) => console.warn("levende indretning", e));
  const foelg = (a, b, hurtig = false) => { if (!LEV || !b || a.walls === b.walls || a._loft || state.settings.cadFoelg === false) return null; try { return LEV.foelgMed(a, b, { hurtig }); } catch (e) { console.warn("følg med", e); return null; } };
  /** Mens man trækker: vis møblerne på vej. Er telefonen langsom, regnes der sjældnere, og møblerne bliver, hvor de sidst var. */
  const foelgLive = (m) => { if (!drag || !temp) return; drag.raa = temp; const t0 = performance.now(); if (drag.lev && t0 - drag.lev.t < levTid * 3) { temp = { ...temp, items: drag.lev.items }; return; } const q = foelg(m, temp, true); levTid = performance.now() - t0; if (q) temp = q.m; drag.lev = { t: performance.now(), items: temp.items }; };
  const commit = (fn, msg, slags = "") => {   // slags: "ny" = nytegnet væg, "stil" = møblerne skal blive stående (væggene samles eller deles kun)
    try {
      const foer = get(); let n = fn(foer), laast = ""; if (slags === "ny" && layers.saml) n = samlNy(n);   // en ny væg går selv det sidste stykke ud til den væg, den næsten rammer
      if (n === foer) { temp = null; return true; }
      const lev = slags === "stil" ? null : foelg(foer, n); if (lev) { n = lev.m; if (lev.om.length || lev.vaek.length || lev.trangt.length) setTimeout(() => toast(lev.tekst), 60); else if (msg && lev.flyttet) msg = `${msg}. ${lev.tekst}`; }
      if (n.bindinger?.length) { const h = hold(foer, n); if (h.fejl) throw new Error("🔒 " + h.fejl); if (h.m !== n) { laast = h.tekst; if (h.m.walls.length !== n.walls.length && selected?.wall != null) selected = null; n = h.m; } }   // låsene holdes, før ændringen gemmes
      const fra = model(); hist.push(n); set(n); glid(fra, n);
      sidste = NS.aendring(foer, n); sidstSat = null; aiForslag = []; planNaeste();
      if (n._removed) toast(`${n._removed} åbning(er) passede ikke længere og blev fjernet`);
      else if (laast || msg) toast(laast || msg);
      return true;
    } catch (e) { toast(e.message); temp = null; draw(); return false; }
  };

  // Massive vægflader mellem åbninger (forlænget ½ tykkelse i enderne, så hjørner lukkes)
  // Grundens skel og udhuse (fra kort/luftfoto) – kun til orientering, kan ikke redigeres her
  function siteSVG(m, s) {
    const pts = (p) => p.map(([x, y]) => `${x},${-y}`).join(" ");
    let out = m.site?.grundPts?.length > 2 ? `<polygon class="pe-grund" points="${pts(m.site.grundPts)}" stroke-width="${1.4 * s}" stroke-dasharray="${8 * s} ${5 * s}"/>` : "";
    const KC = { spildevand: "#c08850", regnvand: "#4fa3e0", faelles: "#a57bd8", draen: "#4fc08a" };
    for (const l of m.site?.kloak?.ledninger || []) out += `<polyline class="pe-kloak" points="${pts(l.pts)}" stroke="${KC[l.type] || KC.spildevand}" stroke-width="${2.2 * s}"${l.type === "regnvand" ? ` stroke-dasharray="${8 * s} ${5 * s}"` : l.type === "draen" ? ` stroke-dasharray="${2 * s} ${4 * s}"` : ""}/>`;
    for (const b of m.site?.kloak?.broende || []) out += `<circle class="pe-well" cx="${b.x}" cy="${-b.y}" r="${6 * s}" stroke-width="${1.6 * s}"/>`;
    for (const [i, u] of (m.site?.udhuse || []).entries()) {
      const cx = u.pts.reduce((a, p) => a + p[0], 0) / u.pts.length, cy = u.pts.reduce((a, p) => a + p[1], 0) / u.pts.length;
      out += `<polygon class="pe-udhus${selected?.udhus === i ? " sel" : ""}" data-udhus="${i}" points="${pts(u.pts)}" stroke-width="${1.6 * s}"/><text class="pe-udhus-t" x="${cx}" y="${-cy}" font-size="${11 * s}" text-anchor="middle">${String(u.type).replace(/[<&>]/g, "")}</text>`;
    }
    out += `<g class="pe-site-el">${sitePartsSVG(m, { fs: 11 * s, stroke: 1.4 * s, sel: selected?.site, halo: false })}</g><g class="pe-ting">${layers.items === false ? "" : UP.tingSVG(m, s, selected?.ting)}</g>`;   // terrasse, indkørsel, træer og hæk
    return out;
  }
  function wallPolys(m) {
    const out = [];
    for (const [i, w] of (m.walls || []).entries()) {
      let g; try { g = wallGeom(w); } catch { continue; }
      const t = (w.thickness || (w.type === "int" ? 108 : 300)) / 2;
      const pt = (d, o) => `${(w.x1 + g.ux * d + g.nx * o).toFixed(1)},${(-(w.y1 + g.uy * d + g.ny * o)).toFixed(1)}`;
      const ops = [...(w.openings || [])].sort((a, b) => a.pos - b.pos);
      let cur = -t; const ge = gering(m, w), A0 = cur, B0 = g.len + t, kS = ge?.[0] != null ? ge[0] * t : null, kE = ge?.[1] != null ? ge[1] * t : null;   // skrå hjørner samles i gering
      const add = (a, b) => { if (b - a > 1) out.push({ i, ext: w.type !== "int", ny: w.phase === "ny", pts: [pt(a === A0 && kS != null ? -kS : a, t), pt(b === B0 && kE != null ? g.len + kE : b, t), pt(b === B0 && kE != null ? g.len - kE : b, -t), pt(a === A0 && kS != null ? kS : a, -t)].join(" ") }); };
      for (const o of ops) { add(cur, o.pos - o.width / 2); cur = o.pos + o.width / 2; }
      add(cur, g.len + t);
    }
    return out;
  }

  function draw() {
    const m = model();
    const L = m.walls?.length ? plan2d(m) : { walls: [], openings: [], doors: [], windows: [], dims: [], text: [] };
    const s = pxToMm();
    const P = (p) => `${p[0].toFixed(1)},${(-p[1]).toFixed(1)}`;
    const poly = (arr, cls) => arr.map((g) => `<polyline class="${cls}" points="${g.map(P).join(" ")}"/>`).join("");
    let grid = "";
    if (layers.grid) {
      const minor = vb.w > 40000 ? 5000 : vb.w > 12000 ? 1000 : 500, major = minor * 5;
      for (let x = Math.ceil(vb.x / minor) * minor; x < vb.x + vb.w; x += minor) grid += `<line class="pe-grid ${x % major === 0 ? "maj" : ""}" x1="${x}" y1="${vb.y}" x2="${x}" y2="${vb.y + vb.h}"/>`;
      for (let y = Math.ceil(vb.y / minor) * minor; y < vb.y + vb.h; y += minor) grid += `<line class="pe-grid ${y % major === 0 ? "maj" : ""}" x1="${vb.x}" y1="${y}" x2="${vb.x + vb.w}" y2="${y}"/>`;
    }
    const showBuild = layers.build && m.build;
    const walls = wallPolys(m).map((p) => `<polygon class="pe-wallfill ${p.ext ? "ext" : "int"}${p.ny ? " ny" : ""} ${showBuild ? "layered" : ""} ${selected?.wall === p.i || (m.walls[p.i]?.bue && m.walls[p.i].bue.id === m.walls[selected?.wall]?.bue?.id) ? "sel" : ""}${m.walls[p.i]?.bue ? " bue" : ""}" points="${p.pts}"/>`).join("");
    let lay = "";
    if (showBuild) {
      const B = planLayers(m);
      lay = B.hatch.map(([a, b]) => `<line class="pe-hatch" x1="${a[0].toFixed(1)}" y1="${(-a[1]).toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${(-b[1]).toFixed(1)}"/>`).join("")
        + B.lines.map(([a, b]) => `<line class="pe-lay" x1="${a[0].toFixed(1)}" y1="${(-a[1]).toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${(-b[1]).toFixed(1)}"/>`).join("")
        + B.zig.map((z) => `<polyline class="pe-zig" points="${z.map(P).join(" ")}"/>`).join("");
    }
    // Fang-flader: vægge, åbninger, tekster
    const hits = (m.walls || []).map((w, i) => `<line class="pe-hit" data-wall="${i}" x1="${w.x1}" y1="${-w.y1}" x2="${w.x2}" y2="${-w.y2}" stroke-width="${Math.max(w.thickness || 300, 22 * s)}"/>`).join("");
    const opHits = (m.walls || []).flatMap((w, i) => { let g; try { g = wallGeom(w); } catch { return []; } return (w.openings || []).map((o, j) => {
      const c = [w.x1 + g.ux * o.pos, w.y1 + g.uy * o.pos], sel = selected?.open && selected.open.i === i && selected.open.j === j;
      return `<line class="pe-ophit ${sel ? "sel" : ""}" data-op="${i}:${j}" x1="${c[0] - g.ux * o.width / 2}" y1="${-(c[1] - g.uy * o.width / 2)}" x2="${c[0] + g.ux * o.width / 2}" y2="${-(c[1] + g.uy * o.width / 2)}" stroke-width="${Math.max((w.thickness || 300) + 120, 26 * s)}"/>`; }); }).join("");
    // Rum: flade, navn og areal (fundet ud fra væggene – opdateres når du flytter en væg)
    const rooms = layers.rooms && m.walls?.length >= 3 ? roomsOf(m) : [];
    // Rumflader tonet efter rumtype (vådrum blå, ophold varm, værelser neutral, gang mørk) – som på en salgsopstilling
    const kindOf = (n) => (/bad|wc|toilet|bryggers|vask/i.test(n) ? "wet" : /stue|alrum|køkken|koekken|spise/i.test(n) ? "live" : /værelse|vaerelse|sove|kontor|kammer/i.test(n) ? "bed" : /gang|entr|forstue|hall|fordeling/i.test(n) ? "hall" : /udhus|udestue|garage|carport|depot|skur|vinterhave/i.test(n) ? "out" : "");
    // Gulvet tegnes i det valgte materiale og i rigtigt mål (planker, sildeben, klinker); tonen for rumtype ligger ovenpå
    const nRooms = rooms.length ? FIN.numbered(rooms) : [], gulve = nRooms.length ? FIN.floorsSVG(m, nRooms, { px: s }) : { defs: "", rects: "" };
    const fitSVG = s < 34 && layers.items && nRooms.length && (m.items || []).length && !temp ? FIN.clearanceSVG(FIN.clearances(ML.kunSynlige(m), nRooms), { px: s }) : "";
    const roomFill = gulve.defs + gulve.rects + rooms.map((r) => r.poly ? `<polygon class="pe-room ${kindOf(r.name || "")}" points="${forskyd(r.poly, 25).map((p) => `${p[0].toFixed(0)},${(-p[1]).toFixed(0)}`).join(" ")}"/>` : `<rect class="pe-room ${kindOf(r.name || "")}" x="${r.bbox.x0 - 25}" y="${-(r.bbox.y1 + 25)}" width="${r.bbox.x1 - r.bbox.x0 + 50}" height="${r.bbox.y1 - r.bbox.y0 + 50}"/>`).join("");
    const labeled = new Set();
    const labels = layers.text ? (m.labels || []).map((l, k) => {
      const r = rooms.find((q) => q.name === l.text && !labeled.has(q)); if (r) labeled.add(r);
      // Tilpas teksten til rummet: skrump den i små rum, forkort hvis den stadig ikke kan være der, og drop arealet i helt lave rum
      let txt = l.text, fs = 13, showArea = !!r;
      if (r) { const wpx = (r.bbox.x1 - r.bbox.x0) / s - 6, hpx = (r.bbox.y1 - r.bbox.y0) / s, need = (t, f) => t.length * f * 0.56;
        if (need(txt, fs) > wpx) fs = Math.max(8.5, Math.floor((wpx / (txt.length * 0.56)) * 2) / 2);
        if (need(txt, fs) > wpx) { const n = Math.max(2, Math.floor(wpx / (fs * 0.56)) - 1); txt = txt.length > n + 1 ? txt.slice(0, n) + "." : txt; }
        if (hpx < 30 || wpx < 34) showArea = false; if (wpx < 16) txt = ""; }
      return `<text class="pe-label ${selected?.label === k ? "sel" : ""}" data-label="${k}" x="${l.x}" y="${-l.y}" font-size="${fs * s}" text-anchor="middle">${esc(txt)}${txt !== l.text ? `<title>${esc(l.text)}</title>` : ""}</text>${showArea ? `<text class="pe-area" x="${l.x}" y="${-l.y + (fs + 2) * s}" font-size="${Math.min(11, fs - 1) * s}" text-anchor="middle">${r.area.toFixed(1).replace(".", ",")} m²</text>` : ""}`;
    }).join("") + rooms.filter((r) => !labeled.has(r)).map((r) => `<text class="pe-area" x="${r.lx}" y="${-r.ly}" font-size="${11 * s}" text-anchor="middle">${esc(r.name)} · ${r.area.toFixed(1).replace(".", ",")} m²</text>`).join("") : "";
    // Målkæder (åbninger, indervægge, ydermål) på alle facader
    // Hele grunden på skærmen: huset fylder da så lidt, at målkæder, akser og snitmærker ville dække det – de kommer, når der zoomes ind
    const lille = m.walls?.length >= 3 && layers.ark && m.site?.grundPts?.length > 2 && (() => { const q = bounds(m); return Math.max(q.w, q.d) / s < 170; })();
    let dims = "";
    if (layers.dims && !lille && m.walls?.length >= 3) {
      const D = dimGeometry(m, { gap: 26 * s, first: 34 * s }), tk = 5 * s;
      dims = D.lines.map(([a, b]) => `<line class="pe-dim" x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}"/>`).join("")
        + D.ticks.map((p) => `<line class="pe-tick" x1="${p[0] - tk}" y1="${-p[1] + tk}" x2="${p[0] + tk}" y2="${-p[1] - tk}"/>`).join("")
        + D.texts.filter((t) => t.len > 28 * s).map((t) => t.vertical
          ? `<text class="pe-dimtxt" x="${t.x - 4 * s}" y="${-t.y}" font-size="${10 * s}" text-anchor="middle" transform="rotate(-90 ${t.x - 4 * s} ${-t.y})">${t.text}</text>`
          : `<text class="pe-dimtxt" x="${t.x}" y="${-t.y - 4 * s}" font-size="${10 * s}" text-anchor="middle">${t.text}</text>`).join("")
        + skraaMaal(m, 34 * s).map((q) => `<line class="pe-dim" x1="${q.a[0]}" y1="${-q.a[1]}" x2="${q.b[0]}" y2="${-q.b[1]}"/>${[q.a, q.b].map((p) => `<line class="pe-tick" x1="${p[0] - tk}" y1="${-p[1] + tk}" x2="${p[0] + tk}" y2="${-p[1] - tk}"/>`).join("")}<text class="pe-dimtxt" x="${q.x}" y="${-q.y - 4 * s}" font-size="${10 * s}" text-anchor="middle" transform="rotate(${-q.rot} ${q.x} ${-q.y})">${q.l}</text>`).join("")
        + BV.bueTekster(m, 14 * s).map((q) => `<text class="pe-dimtxt" x="${q.x}" y="${-q.y}" font-size="${10 * s}" text-anchor="middle" transform="rotate(${-q.rot} ${q.x} ${-q.y})">${q.t}</text>`).join("");
    }
    // Modullinjer (akser) med bobler uden for målkæderne
    let axes = "";
    if (layers.axes && !lille && m.walls?.length >= 3) {
      const A = axesOf(m), bb = bounds(m), far = 118 * s, r = 9 * s;
      const bub = (x, y, t) => `<circle class="pe-axb" cx="${x}" cy="${y}" r="${r}"/><text class="pe-axt" x="${x}" y="${y + 3.6 * s}" font-size="${10 * s}" text-anchor="middle">${t}</text>`;
      for (const a of A.xs) { const y0 = -(bb.maxY + far), y1 = -(bb.minY - far); axes += `<line class="pe-axis" x1="${a.v}" y1="${y0 + r}" x2="${a.v}" y2="${y1 - r}"/>` + bub(a.v, y0, a.label) + bub(a.v, y1, a.label); }
      for (const a of A.ys) { const x0 = bb.minX - far, x1 = bb.maxX + far; axes += `<line class="pe-axis" x1="${x0 + r}" y1="${-a.v}" x2="${x1 - r}" y2="${-a.v}"/>` + bub(x0, -a.v, a.label) + bub(x1, -a.v, a.label); }
    }
    // Dør- og vinduesmærker
    // Zoomet helt ud (hele huset på en telefon) ligger mærkerne oven i rumnavnene – de vises, når der zoomes ind
    const tagsSvg = layers.tags && layers.openings && s < 30 ? openingSchedule(m).tags.map((t) => t.door
      ? `<g class="pe-tag door${t.ny ? " ny" : ""}"><circle cx="${t.x}" cy="${-t.y}" r="${8.5 * s}"/><text x="${t.x}" y="${-t.y + 3.3 * s}" font-size="${8.5 * s}" text-anchor="middle">${t.code}</text></g>`
      : `<g class="pe-tag${t.ny ? " ny" : ""}"><rect x="${t.x - 10 * s}" y="${-t.y - 6.5 * s}" width="${20 * s}" height="${13 * s}" rx="${2 * s}"/><text x="${t.x}" y="${-t.y + 3.3 * s}" font-size="${8.5 * s}" text-anchor="middle">${t.code}</text></g>`).join("") : "";
    const leg = $(".pe-legend", host); if (leg) leg.hidden = !(m.walls || []).some((w) => w.phase === "ny");
    // Faste mållinjer (DIM)
    let udims = "";
    if (layers.dims) for (const d of m.dims || []) {
      const G = E.dimLine(d), tk = 5 * s, rot = ((G.ang % 180) + 180) % 180 > 90 ? G.ang - 180 : G.ang;
      udims += `<line class="pe-udim" x1="${G.A[0]}" y1="${-G.A[1]}" x2="${G.B[0]}" y2="${-G.B[1]}"/>` + G.ext.map(([p0, p1]) => `<line class="pe-udim ext" x1="${p0[0]}" y1="${-p0[1]}" x2="${p1[0]}" y2="${-p1[1]}"/>`).join("")
        + [G.A, G.B].map((q) => `<line class="pe-udim tick" x1="${q[0] - tk}" y1="${-q[1] + tk}" x2="${q[0] + tk}" y2="${-q[1] - tk}"/>`).join("")
        + `<text class="pe-udimt" x="${G.mid[0]}" y="${-G.mid[1]}" font-size="${11 * s}" text-anchor="middle" transform="rotate(${-rot} ${G.mid[0]} ${-G.mid[1]})">${G.len}</text>`;
    }
    // Tilvalg på grunden (terrasse, overdækning, carport) som stiplede omrids
    let addonSvg = "";
    if (m.addons?.length && m.walls?.length >= 3) try {
      const NAMES = { deck: "Terrasse", canopy: "Overdækning", carport: "Carport", box: "" };
      for (const q of DSG.addonPlacements(m, bounds(m), (m.walls.find((w) => w.type !== "int")?.thickness || 300) / 2)) {
        if (!NAMES[q.kind] && q.kind !== "box") continue;
        addonSvg += `<rect class="pe-addon ${q.kind}" x="${q.x - q.w / 2}" y="${-(q.y + q.d / 2)}" width="${q.w}" height="${q.d}"/>` + (NAMES[q.kind] ? `<text class="pe-addon-t" x="${q.x}" y="${-q.y}" font-size="${11 * s}" text-anchor="middle">${NAMES[q.kind]}</text>` : "");
      }
    } catch {}
    const vtMrk = layers.vt && !lille && s < 45 && [...(m.walls || [])].some((w) => w.vt) ? VR.maerker(m).map((q) => `<g class="pe-vt"><circle cx="${q.x}" cy="${-q.y}" r="${9 * s}"/><text x="${q.x}" y="${-q.y + 3.2 * s}" style="font-size:${8.5 * s}px" text-anchor="middle">${q.kode}</text></g>`).join("") : "";
    let areaSvg = "";
    if (tool === "area" && areaPts.length) {
      const pts = [...areaPts, ...(areaDone || !cursor ? [] : [cursor])];
      areaSvg = `<polygon class="pe-area-poly${areaDone ? " done" : ""}" points="${pts.map((q) => `${q[0]},${-q[1]}`).join(" ")}"/>` + areaPts.map((q) => `<circle class="pe-area-pt" cx="${q[0]}" cy="${-q[1]}" r="${4 * s}"/>`).join("");
      if (areaDone) { const cx = areaPts.reduce((a, q) => a + q[0], 0) / areaPts.length, cy = areaPts.reduce((a, q) => a + q[1], 0) / areaPts.length; areaSvg += `<text class="pe-dyn" x="${cx}" y="${-cy}" font-size="${15 * s}" text-anchor="middle">${String(areaDone.area).replace(".", ",")} m²</text>`; }
    }
    // Snitlinjer
    const secs = (lille || !(m.walls?.length > 2) ? [] : sections() || []).map((sec, i) => { const [a, b] = sectionLine(m, sec), Lt = "ABC"[i] || "S";
      return `<line class="pe-secline" x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}"/>` + [a, b].map((p) => `<circle class="pe-secdot" cx="${p[0]}" cy="${-p[1]}" r="${10 * s}"/><text class="pe-sectxt" x="${p[0]}" y="${-p[1] + 4 * s}" font-size="${11 * s}" text-anchor="middle">${Lt}</text>`).join(""); }).join("");
    // Greb for den valgte væg / åbning
    let grips = "";
    const gs = 9 * s;
    if (selected?.wall != null && m.walls[selected.wall]) {
      const w = m.walls[selected.wall];
      let g; try { g = wallGeom(w); } catch {}
      grips = [[w.x1, w.y1, "1"], [w.x2, w.y2, "2"]].map(([x, y, k]) => `<rect class="pe-grip" data-grip="${k}" x="${x - gs}" y="${-y - gs}" width="${gs * 2}" height="${gs * 2}"/>`).join("")
        + `<rect class="pe-grip mid" data-grip="m" x="${(w.x1 + w.x2) / 2 - gs}" y="${-(w.y1 + w.y2) / 2 - gs}" width="${gs * 2}" height="${gs * 2}" transform="rotate(45 ${(w.x1 + w.x2) / 2} ${-(w.y1 + w.y2) / 2})"/>`;
      if (g) {
        const o = (w.thickness || 300) / 2 + 28 * s, a = [w.x1 + g.nx * o, w.y1 + g.ny * o], b = [w.x2 + g.nx * o, w.y2 + g.ny * o];
        grips += `<line class="pe-seldim" x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}"/><text class="pe-seltxt" x="${(a[0] + b[0]) / 2 + g.nx * 14 * s}" y="${-((a[1] + b[1]) / 2 + g.ny * 14 * s)}" font-size="${13 * s}" text-anchor="middle">${Math.round(g.len)}</text>`;
      }
    }
    // Forhåndsvisning (gummibånd med dynamisk mål)
    let preview = "";
    if (start && cursor) {
      const c = constrain(cursor);
      if (tool === "ext" || tool === "int") {
        const len = Math.hypot(c[0] - start[0], c[1] - start[1]);
        preview = `<line class="pe-preview" x1="${start[0]}" y1="${-start[1]}" x2="${c[0]}" y2="${-c[1]}" stroke-width="${tool === "ext" ? (m.walls?.find((w) => w.type !== "int")?.thickness || 300) : 108}"/>`
          + `<text class="pe-dyn" x="${(start[0] + c[0]) / 2}" y="${-(start[1] + c[1]) / 2 - 18 * s}" font-size="${14 * s}" text-anchor="middle">${Math.round(len)}${lige() ? "" : ` · ${Math.round(((Math.atan2(c[1] - start[1], c[0] - start[0]) * 180) / Math.PI + 360) % 180)}°`}</text>`;
      } else if (tool === "rect") {
        const x = Math.min(start[0], c[0]), y = Math.max(start[1], c[1]);
        preview = `<rect class="pe-rectprev" x="${x}" y="${-y}" width="${Math.abs(c[0] - start[0])}" height="${Math.abs(c[1] - start[1])}"/><text class="pe-dyn" x="${(start[0] + c[0]) / 2}" y="${-(start[1] + c[1]) / 2}" font-size="${14 * s}" text-anchor="middle">${Math.round(Math.abs(c[0] - start[0]))} × ${Math.round(Math.abs(c[1] - start[1]))}</text>`;
      } else if (tool === "measure") {
        const r = E.measure(start, c);
        preview = `<line class="pe-measure" x1="${start[0]}" y1="${-start[1]}" x2="${c[0]}" y2="${-c[1]}"/><text class="pe-dyn" x="${(start[0] + c[0]) / 2}" y="${-(start[1] + c[1]) / 2 - 16 * s}" font-size="${14 * s}" text-anchor="middle">${Math.round(r.length)}</text>`;
      }
    }
    if (measureLine && tool === "measure" && !start) {
      const [a, b] = measureLine, r = E.measure(a, b);
      preview = `<line class="pe-measure" x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}"/><text class="pe-dyn" x="${(a[0] + b[0]) / 2}" y="${-(a[1] + b[1]) / 2 - 16 * s}" font-size="${14 * s}" text-anchor="middle">${Math.round(r.length)} mm</text>`;
    }
    if (selected?.det) { const e = (m.detalje || []).find((q) => q.id === selected.det); if (e && !DET.laast(m, e.id)) { const P = e.k === "cirkel" ? [e.pts[0], [e.pts[0][0] + e.r, e.pts[0][1]]] : e.flader?.length > 1 ? [] : e.pts; grips += P.map((p, i) => `<circle class="pe-grip" data-dgrip="${i}" cx="${p[0]}" cy="${-p[1]}" r="${8 * s}"/>`).join(""); } }
    if (cursor && FRI[tool] && (start || skPts.length)) {
      const c = start ? constrain(cursor) : cursor, a = start || skPts[skPts.length - 1], l = Math.hypot(c[0] - a[0], c[1] - a[1]), st = `fill="none" stroke="#40e0ff" stroke-width="${1.6 * s}" stroke-dasharray="${5 * s} ${3 * s}"`, tx = (x, y, t) => `<text class="pe-dyn" x="${x}" y="${-y - 12 * s}" font-size="${14 * s}" text-anchor="middle">${t}</text>`;
      preview += tool === "frekt" || tool === "sky" ? `<rect x="${Math.min(a[0], c[0])}" y="${-Math.max(a[1], c[1])}" width="${Math.abs(c[0] - a[0])}" height="${Math.abs(c[1] - a[1])}" ${st}/>${tx((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, `${Math.round(Math.abs(c[0] - a[0]))} × ${Math.round(Math.abs(c[1] - a[1]))}`)}` : tool === "cirkel" ? `<circle cx="${a[0]}" cy="${-a[1]}" r="${l}" ${st}/>${tx(c[0], c[1], `Ø${Math.round(l * 2)}`)}` : `<line x1="${a[0]}" y1="${-a[1]}" x2="${c[0]}" y2="${-c[1]}" ${st}/>${tool === "note" ? "" : tx((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, Math.round(l))}`;
    }
    if (tool === "buev" && skPts.length === 2 && cursor) { const [a, b] = skPts, B = BV.bueMaal(a, b, BV.pilGennem(a, b, cursor)); if (B) { const P = Array.from({ length: 33 }, (_, i) => { const v = B.a0 + (B.v * i) / 32; return `${(B.c[0] + B.r * Math.cos(v)).toFixed(0)},${(-(B.c[1] + B.r * Math.sin(v))).toFixed(0)}`; }); preview += `<polyline class="pe-preview" points="${P.join(" ")}" fill="none" stroke-width="${sidstVaeg === "int" ? 108 : m.walls?.find((w) => w.type !== "int")?.thickness || 300}"/><text class="pe-dyn" x="${cursor[0]}" y="${-cursor[1] - 18 * s}" font-size="${14 * s}" text-anchor="middle">R ${(B.r / 1000).toFixed(2).replace(".", ",")} m</text>`; } }
    if (skPts.length) preview += `<polyline points="${skPts.map((q) => `${q[0]},${-q[1]}`).join(" ")}" fill="rgba(64,224,255,.12)" stroke="#40e0ff" stroke-width="${1.6 * s}"/>${skPts.map((q, i) => `<circle cx="${q[0]}" cy="${-q[1]}" r="${(i ? 4 : 8) * s}" fill="${i ? "#40e0ff" : "none"}" stroke="#40e0ff" stroke-width="${2 * s}"/>`).join("")}`;
    // Snapmarkør og trådkors
    let mark = "";
    if (cursor && tool !== "select" && tool !== "pan") {
      const c = start ? constrain(cursor) : cursor, k = 8 * s;
      mark = `<g class="pe-cross"><line x1="${c[0] - 22 * s}" y1="${-c[1]}" x2="${c[0] + 22 * s}" y2="${-c[1]}"/><line x1="${c[0]}" y1="${-c[1] - 22 * s}" x2="${c[0]}" y2="${-c[1] + 22 * s}"/></g>`;
      if (snapKind === "endpoint") mark += `<rect class="pe-snap" x="${c[0] - k}" y="${-c[1] - k}" width="${k * 2}" height="${k * 2}"/>`;
      if (snapKind === "midpoint") mark += `<polygon class="pe-snap" points="${c[0]},${-c[1] - k} ${c[0] + k},${-c[1] + k} ${c[0] - k},${-c[1] + k}"/>`;
      if (snapKind === "kryds") mark += `<path class="pe-snap" d="M${c[0] - k} ${-c[1] - k}L${c[0] + k} ${-c[1] + k}M${c[0] + k} ${-c[1] - k}L${c[0] - k} ${-c[1] + k}"/><circle class="pe-snap" cx="${c[0]}" cy="${-c[1]}" r="${k * 1.25}"/>`;
      if (snapKind === "vinkelret") mark += `<path class="pe-snap" d="M${c[0] - k} ${-c[1] + k}H${c[0] + k}M${c[0]} ${-c[1] + k}V${-c[1] - k}"/>`;
      if (snapKind === "spor") mark += `<polygon class="pe-snap" points="${c[0]},${-c[1] - k} ${c[0] + k},${-c[1]} ${c[0]},${-c[1] + k} ${c[0] - k},${-c[1]}"/>`;
      for (const [a, b] of sporLinjer) mark += `<line class="pe-spor" x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}" stroke-width="${1.2 * s}" stroke-dasharray="${6 * s} ${5 * s}"/>`;
      if (snapKind === "nearest") mark += `<path class="pe-snap" d="M${c[0] - k} ${-c[1] - k}L${c[0] + k} ${-c[1] + k}M${c[0] + k} ${-c[1] - k}L${c[0] - k} ${-c[1] + k}"/>`;
    }
    { const ark = layers.ark && !focusBox && arkRamme(m); if (ark && !drag?.moved) { const nu = holdPaaArk(vb, ark); if (nu !== vb) { vb = nu; } } else if (ark && ["pan", "pinch"].includes(drag?.kind)) vb = holdPaaArk(vb, ark); }
    svg.setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    svg.style.setProperty("--s", s);
    svg.innerHTML = `<rect x="${vb.x}" y="${vb.y}" width="${vb.w}" height="${vb.h}" class="pe-bg"/>${photoLayer(m)}${grid}${udenfor(m)}
      ${siteSVG(m, s)}${roomFill}<g class="pe-skygge" pointer-events="none" transform="translate(70 80)">${walls.replace(/class="[^"]*"/g, "")}</g>${m.detalje?.length ? DET.detaljeSVG(m, { s, del: "flader", valgt: selected?.det }) : ""}${layers.items && m.nedefra?.length ? `<g class="pe-ned" pointer-events="none" opacity=".6" stroke-dasharray="${6 * s} ${4 * s}">${m.nedefra.map((t) => IT.symbolSVG({ ...t, id: "" }, { sw: 1.3 * s, cls: "pe-item" }).replace(/ data-item="[^"]*"/, "")).join("")}</g>` : ""}${layers.items ? ML.synlige(m).map((t) => moebelSVG(m, t, s)).join("") : ""}${selected?.rum ? rumMark(m) : ""}${walls}${lay}${layers.openings ? poly(L.openings, "pe-open") + poly(L.windows, "pe-win") + poly(L.doors, "pe-door") : ""}
      ${loftLinjer(m, s)}${addonSvg}${axes}${dims}${udims}${secs}${vtMrk}${tagsSvg}${labels}${fitSVG}${areaSvg}${m.detalje?.length ? DET.detaljeSVG(m, { s, del: "streger", valgt: selected?.det, hit: true }) : ""}${bindingSVG(m, { s, valgt: noegle(selected) || null, uden: tool === "afst" ? AF.par() : null })}${tool === "afst" ? AF.svg(m, s) : ""}${hits}${opHits}${grips}${preview}${mark}${naesteSVG(s)}${flereSVG(m, s)}${VA.svg(m, s)}${focusMark ? focusMark(s) : ""}`;
    const xy = $(".pe-xy", host);
    if (xy) xy.textContent = cursor ? `X ${Math.round(cursor[0])}  Y ${Math.round(cursor[1])}` : "";
    if (!temp || !drag) props();
    $(".pe-wrap", host).classList.toggle("traekker", !!drag?.moved && !["pan", "pinch"].includes(drag.kind));
    onDraw?.(tool === "select" && !selected?.det ? selected : null, m, !!drag?.moved && !["pan", "pinch"].includes(drag.kind));
    host.querySelectorAll("[data-act=undo]").forEach((b) => (b.disabled = !hist.canUndo));
    host.querySelectorAll("[data-act=redo]").forEach((b) => (b.disabled = !hist.canRedo));
  }
  // Det valgte rum lyser op i sin rigtige form
  /** Et møbel på planen med sit lags farve, dæmpning og lås. */
  const moebelSVG = (m, t, s) => { const f = ML.farveFor(m, t), g = IT.symbolSVG(t, { sw: 1.3 * s, cls: "pe-item" + (selected?.item === t.id ? " sel" : "") + (f ? " mlf" : "") + (ML.laast(m, t) ? " laast" : "") + (ML.daempet(m, t) ? " daemp" : "") }); return f ? g.replace("<g ", `<g style="--mlf:${esc(f)}" `) : g; };
  const rumMark = (m) => { const [x, y] = selected.rum, r = roomsOf(m).find((q) => (q.rects?.length ? q.rects : [q.bbox]).some((z) => x >= z.x0 - 60 && x <= z.x1 + 60 && y >= z.y0 - 60 && y <= z.y1 + 60)); return r ? (r.rects?.length ? r.rects : [r.bbox]).map((z) => `<rect class="pe-rumsel" x="${z.x0}" y="${-z.y1}" width="${z.x1 - z.x0}" height="${z.y1 - z.y0}"/>`).join("") : ""; };
  const flash = (t) => { hud.textContent = t; hud.classList.toggle("on", !!t); };

  // ---------------- lagvisninger (gemte sæt af lag) ----------------
  const egneVis = () => state.settings.cadLagvis || [];
  function visLagvis() {
    const el = $(".pe-lv", host); if (!el) return; const nu = LAGV.aktiv(layers, egneVis(), host.closest(".ws")?.dataset.vis || null);
    el.innerHTML = LAGV.alle(egneVis()).map((v) => `<span class="pe-lvb"><button type="button" data-lv="${esc(v.id)}" aria-pressed="${v.id === nu}" title="${esc(v.hvad || "")}">${esc(v.navn)}</button>${v.id.startsWith("egen-") ? `<button type="button" class="pe-lvx" data-lvx="${esc(v.id)}" aria-label="Slet visningen ${esc(v.navn)}">${I('<path d="M6 6l12 12M18 6L6 18"/>')}</button>` : ""}</span>`).join("")
      + `<button type="button" class="pe-lvny" data-lvny title="Gem de lag, der er slået til nu, som din egen visning">＋ Gem</button>`;
  }
  function brugLagvis(id, { stille = false } = {}) {
    let r; try { r = LAGV.brug(layers, id, egneVis()); } catch (e) { return stille ? null : toast(e.message); }
    Object.assign(layers, r.lag); for (const k of LAGV.LAG) host.querySelector(`[data-tg="${k}"]`)?.classList.toggle("on", !!layers[k]);
    if (r.vis && !stille) host.closest(".ws")?.querySelector(`[data-pv="${r.vis}"]`)?.click();
    state.settings.cadLagvisNu = id; if (!stille) { save("settings"); flash(`Visning: ${r.navn}`); setTimeout(() => flash(""), 1100); }
    visLagvis(); if (!stille) planNaeste(); draw();
  }
  $(".pe-lv", host).addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.lv) return brugLagvis(b.dataset.lv);
    if (b.dataset.lvx) { state.settings.cadLagvis = LAGV.slet(egneVis(), b.dataset.lvx); save("settings"); return visLagvis(); }
    if ("lvny" in b.dataset) { const navn = prompt("Navn på visningen (fx El-plan):"); if (!navn) return; try { state.settings.cadLagvis = LAGV.gem(egneVis(), navn, layers, host.closest(".ws")?.dataset.vis || null); state.settings.cadLagvisNu = state.settings.cadLagvis[state.settings.cadLagvis.length - 1].id; save("settings"); visLagvis(); toast(`Visningen "${navn.trim()}" er gemt`); } catch (err) { toast(err.message); } }
  });

  // ---------------- næste skridt, sporing og frihånd ----------------
  const tegnVaeg = (mm, a, b, type, fri = false) => (typeNu(type, mm) || type === "int" ? VR.tegnVaeg(mm, a, b, type, typeNu(type, mm), fri) : E.addWall(mm, a, b, type, mm.walls?.find((w) => w.type !== "int")?.thickness, fri));
  const tegnRum = (mm, a, b, type) => VR.tegnFirkant(mm, a, b, type, typeNu(type, mm), "midte", mm.walls?.find((w) => (w.type === "int") === (type === "int"))?.thickness);
  /** Tagetagen: linjerne for 1,5 m til tagets yderside (blå) og 2,3 m under skråvæggen (grøn). Regnes kun om, når tag eller kviste ændres. */
  let loftNoegle = "", loftKant = []; function loftLinjer(m, s) { if (!m._loft) return ""; const n = JSON.stringify([m.roof, m.wallHeight, m._floors, m.build, (m.items || []).filter((t) => t.type === "kvist"), m.walls.filter((w) => w.type !== "int").map((w) => [w.x1, w.y1, w.x2, w.y2])]); if (n !== loftNoegle) { loftNoegle = n; try { loftKant = hoejdekanter(tagetage(m)); } catch { loftKant = []; } } return `<g pointer-events="none" stroke-width="${1.6 * s}" stroke-dasharray="${8 * s} ${5 * s}">${loftKant.map(([a, b, c]) => `<line x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}" stroke="${c === "#1f5fa8" ? "#5aa9ff" : "#46c27a"}"/>`).join("")}</g>`; }
  // Afstande og låse (afstand-ui.js)
  const AF = mountAfstand({ get, commit: (fn, msg) => commit(fn, msg), draw: () => draw(), toast, px: () => pxToMm(), ved: (raw) => FL.ved(layers.items ? get() : { ...get(), items: [] }, raw, 14 * pxToMm()), sat: (v) => { sidstSat = v; planNaeste(); }, start: (k) => { setTool("afst"); AF.start(k); draw(); },
    plan: (k) => { selected = k[0] === "w" ? { wall: +k.slice(1) } : k[0] === "o" ? { open: { i: +k.slice(1).split(":")[0], j: +k.split(":")[1] } } : { item: k.slice(2) }; } });
  let sidstSat = null; const NS_TOOLS = ["select", "ext", "int", "rect", "window", "door", "pen"]; let nsFokus = null, fund = 0;
  const alleForslag = () => [...forslag, ...aiForslag].filter((f) => !skjulte.has(f.id)).slice(0, 4);
  /** Regn forslagene ud. Mens man tegner vægge, sker det med det samme; ellers lidt efter, så tegningen ikke hakker. */
  function planNaeste() {
    clearTimeout(nsT);
    if (!layers.naeste || !NS_TOOLS.includes(tool)) { forslag = []; fund = 0; return visNaeste(); }
    // Med et tegneværktøj i hånden vises kun det, der hører til det, man er i gang med – og de gamle forslag forsvinder med det samme
    const passer = (f) => (layers.items || NS.regel(f.id) !== "indret") && (tool === "select" || tool === "pen" || f.luk || /^(midt|jaevnt|magen)$/.test(NS.regel(f.id)));
    if (forslag.some((f) => !passer(f))) { forslag = forslag.filter(passer); visNaeste(); }
    const regn = (tegn) => { try { forslag = NS.ranger(NS.naesteSkridt(get(), { tool, start, chainStart, sidste, vaeg: tegnVaeg, maks: 7, skraa: !lige() }), state.settings.cadVaner || {}).filter(passer); if (tool === "select" && !start) { const h = husk(get(), sidstSat), alleF = taenk(get()), T = NS.ranger(alleF.filter((f) => f.vaegt > 1), state.settings.cadVaner || {}); fund = alleF.length;   /* pynt (vaegt 1) står kun under "Gå planen igennem" */ forslag = [...(h ? [h] : []), ...forslag.slice(0, 2), ...T, ...forslag.slice(2)]; } else fund = 0; forslag = forslag.slice(0, 3); } catch (e) { console.warn("næste skridt:", e); forslag = []; } visNaeste(); if (tegn && host.isConnected) draw(); };
    if ((tool === "ext" || tool === "int") && start) regn(false); else nsT = setTimeout(() => regn(true), 160);
  }
  function visNaeste() {
    const el = $(".pe-naeste", host); if (!el) return; const alle = alleForslag(), ai = aiReady() && !start && !!get().walls?.length && !aiForslag.length;
    el.hidden = !alle.length && !aiVenter; if (el.hidden) { el.innerHTML = ""; nsFokus = null; return; }
    const gen = `<button type="button" class="pe-ns mere" data-nsgen><b>✦ Gå planen igennem (${fund})</b></button>`;
    el.innerHTML = `<span class="pe-nsh" aria-hidden="true">${I('<path d="M12 3l1.900 5.100L19 10l-5.100 1.900L12 17l-1.900-5.100L5 10l5.100-1.900z"/><path d="M19 16l.800 2.200L22 19l-2.200.800L19 22l-.800-2.200L16 19l2.200-.800z"/>')}</span>`
      + alle.map((f, i) => `${i === 1 && fund > 1 && !start ? gen : ""}<button type="button" class="pe-ns${f.ai ? " ai" : ""}" data-ns="${esc(f.id)}" title="${esc(f.hvorfor || "")}${i === 0 && start ? " (Tab)" : ""}"><b>${esc(f.tekst)}</b>${f.hvorfor ? `<small>${esc(f.hvorfor)}</small>` : ""}</button>`).join("")
      + (alle.length < 2 && fund > 1 && !start ? gen : "")
      + (ai || aiVenter ? `<button type="button" class="pe-ns mere" data-nsai${aiVenter ? " disabled" : ""}><b>${aiVenter ? "Jarvis tænker …" : "Spørg Jarvis"}</b></button>` : "")
      + `<button type="button" class="pe-nsx" data-nsx aria-label="Skjul forslagene" title="Skjul forslagene">${I('<path d="M6 6l12 12M18 6L6 18"/>')}</button>`;
  }
  function brugForslag(id) {
    const f = alleForslag().find((q) => q.id === id); if (!f) return;
    const ok = commit((mm) => f.brug(mm), f.tekst); if (ok && f.luk) { start = null; chainStart = null; }
    if (ok && !f.ai) { state.settings.cadVaner = NS.laer(state.settings.cadVaner, f.id, true); save("settings"); }   // det, du bruger, kommer først næste gang
    nsFokus = null; setPrompt();
  }
  async function spoergJarvis() {
    if (aiVenter) return; aiVenter = true; visNaeste(); const m0 = get();
    try { const f = await NS.naesteMedAI(generate, m0); if (get() === m0) { aiForslag = f; if (!f.length) toast("Jarvis havde ikke flere forslag lige nu"); } }
    catch (e) { toast("Jarvis kunne ikke svare: " + (e?.message || e)); }
    aiVenter = false; visNaeste(); draw();
  }
  $(".pe-naeste", host).addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.ns) return brugForslag(b.dataset.ns);
    if ("nsgen" in b.dataset) return AF.gennemgang();
    if ("nsai" in b.dataset) return spoergJarvis();
    if ("nsx" in b.dataset) { for (const f of alleForslag()) { skjulte.add(f.id); if (!f.ai) state.settings.cadVaner = NS.laer(state.settings.cadVaner, f.id, false); } save("settings"); nsFokus = null; planNaeste(); }
  });
  $(".pe-naeste", host).addEventListener("pointerover", (e) => { const id = e.target.closest?.("[data-ns]")?.dataset.ns || null; if (id !== nsFokus) { nsFokus = id; draw(); } });
  $(".pe-naeste", host).addEventListener("pointerleave", () => { if (nsFokus) { nsFokus = null; draw(); } });
  /** Det første forslag (eller det, musen står på) vist på selve tegningen, og stregen fra pennen, mens den tegnes. */
  function naesteSVG(s) {
    let o = ""; const A = layers.naeste && !selected && !flere.size ? alleForslag() : [], f = A.find((q) => q.id === nsFokus) || (A[0]?.rolig ? null : A[0]);   // "rolige" forslag (indretning) vises først på planen, når man peger på dem
    if (f?.boks) o += `<rect class="pe-ghost" x="${f.boks.x0}" y="${-f.boks.y1}" width="${f.boks.x1 - f.boks.x0}" height="${f.boks.y1 - f.boks.y0}" stroke-width="${2 * s}" stroke-dasharray="${9 * s} ${6 * s}"/>`;
    for (const [a, b] of f?.linjer || []) o += `<line class="pe-ghost" x1="${a[0]}" y1="${-a[1]}" x2="${b[0]}" y2="${-b[1]}" stroke-width="${3 * s}" stroke-dasharray="${9 * s} ${6 * s}"/>`;
    if (penPts?.length > 1) o += `<polyline class="pe-pen" points="${penPts.map((q) => `${Math.round(q[0])},${Math.round(-q[1])}`).join(" ")}" stroke-width="${3 * s}"/>`;
    return o;
  }

  // BricsCAD-ændringer på en væg (fra kommandolinjen og egenskabspanelet)
  /** Panelet for en buet væg: hele buen rettes på én gang. */
  function buePanel(box, m, id) {
    const G = BV.bueGruppe(m, id), w = G.W[0].w, ext = w.type !== "int", ud = ext ? outwardSign(G.W[G.antal >> 1].w, m) : 1, f = (v) => (v / 1000).toFixed(2).replace(".", ","), alle = (mm, fn) => { let n = mm; for (const { i } of BV.bueGruppe(mm, id).W) n = fn(n, i); return n; };
    box.innerHTML = `<div class="pe-panel"><button type="button" class="pe-x" data-close aria-label="Luk">✕</button>
      <div class="row"><b class="grow">Buet ${ext ? "ydervæg" : "indervæg"}</b><button class="btn ghost sm" data-b="lige" type="button">Gør lige</button><button class="btn danger sm" data-p="del" type="button">Slet</button></div>
      <p class="muted pe-hint">${G.B ? `Radius ${f(G.B.r)} m · buelængde ${f(G.B.l)} m · ${G.antal} plane stykker` : "Næsten lige"}</p>
      <div class="pe-fields"><label>${ext ? "Buer ud (mm)" : "Pilhøjde (mm)"}<input data-b="pil" type="number" inputmode="numeric" step="50" value="${Math.round(G.pil * ud)}"></label>
        <label>Tykkelse<input data-b="t" type="number" inputmode="numeric" min="50" max="1000" value="${Math.round(w.thickness)}"></label>
        <label>Vindue (mm)<input data-b="vb" type="number" inputmode="numeric" step="100" value="1200"></label></div>
      <div class="pe-ebtns"><button type="button" class="pe-eb" data-b="vindue">Sæt vindue i midten</button></div>
      <p class="muted pe-hint">Skriv et minus for at bue den anden vej. Vinduer og døre får hver deres plane stykke i buen.</p></div>`;
    const q = (k) => box.querySelector(`[data-b="${k}"]`), ret = (pil) => { let tabt = 0; if (commit((mm) => { const z = BV.retBue(mm, id, pil); tabt = z.tabt; return z.m; }) && tabt) toast(`${tabt} ${tabt === 1 ? "åbning" : "åbninger"} var der ikke plads til`); const k = get().walls.findIndex((v) => v.bue?.id === id); selected = k >= 0 ? { wall: k } : null; draw(); };
    q("pil").onchange = () => ret(+q("pil").value * ud); q("lige").onclick = () => ret(0); q("t").onchange = () => commit((mm) => alle(mm, (n, i) => VR.saetTykkelse(n, i, +q("t").value)));
    q("vindue").onclick = () => { if (commit((mm) => BV.vindueIBue(mm, id, +q("vb").value || 1200), "Vindue sat i buen")) { const k = get().walls.findIndex((v) => v.bue?.id === id); selected = { wall: k }; draw(); } };
    box.querySelector("[data-p=del]").onclick = () => { if (commit((mm) => BV.sletBue(mm, id), "Buet væg slettet")) { selected = null; draw(); } }; const luk = box.querySelector("[data-close]"); if (luk) luk.onclick = () => { selected = null; draw(); };
  }
  function editOp(op, i, o = {}) {
    const m = get(), names = { offset: "Parallel kopi", copy: "Kopieret", rotate: "Drejet", mirror: "Spejlet", break: "Delt i to", join: "Samlet", extend: "Forlænget", array: "Række lavet" };
    const ok = commit((mm) => {
      if (op === "boej") return BV.goerBuet(mm, i, o.d ?? 1000, mm.walls[i].type === "int" ? 1 : outwardSign(mm.walls[i], mm)).m;
      if (op === "karnap") return SO.karnap(mm, i, { bredde: o.d > 1400 ? o.d : 3000 }).m;
      if (op === "hjoerne") { const w = mm.walls[i]; return SO.skaerHjoerne(mm, [w.x2, w.y2], o.d ?? 1500).m; }
      if (op === "offset") return E.offsetWall(mm, i, o.d ?? 1000);
      if (op === "copy") { const g = wallGeom(mm.walls[i]); return E.copyWall(mm, i, g.nx * (o.d ?? 1000), g.ny * (o.d ?? 1000)); }
      if (op === "rotate") return E.rotateWall(mm, i, o.d ?? 90);
      if (op === "mirror") { const b = bounds(mm), ax = o.axis || "x"; return E.mirrorWalls(mm, { axis: ax, at: ax === "x" ? b.minX + b.w / 2 : b.minY + b.d / 2, idx: [i], copy: true }); }
      if (op === "break") return E.breakWall(mm, i, o.d ?? wallGeom(mm.walls[i]).len / 2);
      if (op === "extend") return E.extendWall(mm, i, o.end ?? 2);
      if (op === "array") return E.arrayWall(mm, i, o.count ?? 3, o.d ?? 1000);
      if (op === "join") { for (let k = 0; k < mm.walls.length; k++) { if (k === i) continue; try { return E.joinWalls(mm, i, k); } catch {} } return mm; }
      return mm;
    }, names[op]);
    if (ok && ["offset", "copy", "mirror"].includes(op)) { selected = { wall: get().walls.length - 1 }; draw(); }
    if (op === "join" && get() === m) { setTool("saml"); VA.foerste(i, [(m.walls[i].x1 + m.walls[i].x2) / 2, (m.walls[i].y1 + m.walls[i].y2) / 2]); setPrompt("Saml: tryk på den anden væg."); draw(); }   // ingen på samme linje: vælg selv den anden
  }
  // Luftfoto som underlægning (fra Ejendomsmappen), drejet og skaleret ind i tegningens koordinater
  function photoLayer(m) {
    const f = m.site?.frame || m.site?.fotoFrame, last = state.settings.ejendom?.last; if (!layers.photo || !f) return "";
    // Tegningens eget foto (Fra adresse) – ellers det fra Ejendomsmappen, hvis det er den samme adresse
    let air = fotoNu(m.site.foto); if (!air && m.site.foto) { hentFoto(m.site.foto).then((r) => r && host.isConnected && draw()); return ""; }
    if (!air && last?._air?.data && last.adresse?.adresse && last.adresse.adresse === m.site.adresse) air = { ...last._air, url: last._air.data };
    if (!air?.bbox) return ""; const S = air.size || 768;
    return `<image class="pe-photo" href="${air.url}" x="0" y="0" width="${S}" height="${S}" preserveAspectRatio="none" transform="matrix(${fotoMatrix(f, air.bbox, S).join(" ")})"/>`;
  }
  // Når arket er grunden: alt uden for skellet dæmpes
  function udenfor(m) {
    const g = m.site?.grundPts; if (!layers.ark || !(g?.length > 2)) return "";
    return `<path class="pe-udenfor" fill-rule="evenodd" d="M${vb.x - vb.w} ${vb.y - vb.h}h${3 * vb.w}v${3 * vb.h}h${-3 * vb.w}z M${g.map(([x, y]) => `${x} ${-y}`).join("L")}z"/>`;
  }
  // På en telefon er egenskaberne en smal bjælke, til man trykker "Mere"
  let fuld = false, sidstValgt = "";
  function flereSVG(m, s) {
    if (tool !== "multi") return ""; const P = [];
    for (const k of drag?.valgt || VA.nye() || VA.vis()?.valgt || flere) { if (k[0] === "o") { const [i, j] = k.slice(1).split(":"), w = m.walls[i], o = w?.openings?.[j]; if (o) { const g = wallGeom(w), h = o.width / 2, c = [w.x1 + g.ux * o.pos, w.y1 + g.uy * o.pos]; P.push(`<line x1="${c[0] - g.ux * h}" y1="${-(c[1] - g.uy * h)}" x2="${c[0] + g.ux * h}" y2="${-(c[1] + g.uy * h)}" stroke="#ff9f43" stroke-opacity=".75" stroke-width="${Math.max((w.thickness || 100) + 60, 11 * s)}"/>`); } } else if (k[0] === "w") { const w = m.walls[+k.slice(1)]; if (w) P.push(`<line x1="${w.x1}" y1="${-w.y1}" x2="${w.x2}" y2="${-w.y2}" stroke="#40e0ff" stroke-opacity=".6" stroke-width="${Math.max(w.thickness || 100, 7 * s)}"/>`); } else if (k[0] === "d") { const e = (m.detalje || []).find((q) => "d:" + q.id === k); if (e) { const b = DET.boks(e), g = 5 * s; P.push(`<rect x="${b.x0 - g}" y="${-b.y1 - g}" width="${b.x1 - b.x0 + 2 * g}" height="${b.y1 - b.y0 + 2 * g}" fill="#40e0ff" fill-opacity=".18" stroke="#40e0ff" stroke-width="${2 * s}"/>`); } } else { const t = (m.items || []).find((q) => "i:" + q.id === k); if (t) { const b = IT.itemBox(t); P.push(`<rect x="${b.x0}" y="${-b.y1}" width="${b.x1 - b.x0}" height="${b.y1 - b.y0}" fill="#40e0ff" fill-opacity=".25" stroke="#40e0ff" stroke-width="${2 * s}"/>`); } } }
    return `<g pointer-events="none">${P.join("")}</g>`;
  }
  /** Panelet for flere valgte. På telefon er det en smal bjælke, så planen kan ses, mens man vælger videre. */
  function flerePanel(box, m) {
    flere = new Set([...flere].filter((k) => FL.findes(m, k))); const n = flere.size, F = n ? FL.felter(m, flere) : [], mobl = [...flere].filter((k) => k[0] === "i" || k[0] === "d").length;
    const B = (a, k, l, t = "") => `<button type="button" class="pe-eb" data-${a}="${k}"${t ? ` aria-label="${t}"` : ""}>${l}</button>`;
    box.innerHTML = `<div class="pe-panel pe-flere"><button type="button" class="pe-x" data-m="faerdig" aria-label="Færdig med at vælge flere">✕</button><div class="row"><b class="grow">${n ? (host.clientWidth < 700 && new Set([...flere].map((k) => k[0])).size > 1 ? `${n} valgt` : FL.tekst(flere)) : "Tryk på det, du vil vælge"}</b>${n ? `<button class="btn danger sm" data-m="slet" type="button">Slet</button>` : ""}</div>${n ? VA.knapper() : ""}
      <div class="pe-sub">Vælg</div><div class="pe-ebtns tre">${n ? B("alle", "ligner", "Alle som disse") : ""}${[["alt", "Alt"], ["yder", "Ydervægge"], ["inder", "Indervægge"], ["doere", "Døre"], ["vinduer", "Vinduer"], ["moebler", "Møbler"], ["streger", "Streger"]].filter(([k]) => FL.alle(m, k).size).map(([k, l]) => B("alle", k, l)).join("")}${n ? B("alle", "intet", "Ryd valget") : ""}</div>
      ${n ? `<div class="pe-sub">Flyt – eller træk det valgte med fingeren</div><div class="pe-fields"><label>Trin (mm)<input data-m="trin" type="number" inputmode="numeric" step="10" min="1" value="${trin}"></label></div><div class="pe-ebtns fire">${[["w", "←"], ["n", "↑"], ["s", "↓"], ["e", "→"]].map(([k, l]) => B("dir", k, l, `Flyt ${{ n: "op", s: "ned", e: "til højre", w: "til venstre" }[k]}`)).join("")}</div>
      <div class="pe-ebtns tre">${[...flere].some((k) => k[0] === "w") ? B("m", "vt", "Vægtype") : ""}${B("m", "komp", "Gem som komponent")}</div>
      ${mobl > 1 ? `<div class="pe-sub">Stil på linje</div><div class="pe-ebtns tre">${[["v", "Venstre"], ["cx", "Midte ↔"], ["h", "Højre"], ["t", "Øverst"], ["cy", "Midte ↕"], ["b", "Nederst"], ...(mobl > 2 ? [["fx", "Fordel ↔"], ["fy", "Fordel ↕"]] : [])].map(([k, l]) => B("lin", k, l)).join("")}</div>` : ""}
      ${F.map((f, i) => `<div class="pe-sub">Ret ${f.ids.length} ${f.navn}</div><div class="pe-fields">${f.felter.map((q) => `<label>${q.navn}${q.valg ? `<select data-f="${i}:${q.k}">${q.flere ? `<option selected disabled value="?">Forskellige</option>` : ""}${q.valg.map(([v, t]) => `<option value="${v}"${!q.flere && v === q.v ? " selected" : ""}>${t}</option>`).join("")}</select>` : `<input data-f="${i}:${q.k}" type="number" inputmode="numeric" step="10" value="${q.v}" placeholder="Forskellige">`}</label>`).join("")}</div>`).join("")}` : `<p class="muted pe-hint">Tryk på vægge, døre, vinduer, møbler og streger én efter én, eller vælg Ramme, Lasso, Streg eller Rum øverst. Tryk igen for at fjerne.</p>`}</div>`;
    const q = (k) => box.querySelector(`[data-m="${k}"]`), gør = (fn, msg) => { let r; if (commit((mm) => { r = fn(mm); return r.m || r; }, msg)) { if (r.valgt) flere = r.valgt; draw(); } };
    q("faerdig").onclick = () => setTool("select"); if (q("trin")) q("trin").onchange = () => { trin = Math.max(1, Math.round(+q("trin").value) || 100); };
    box.querySelectorAll("[data-alle]").forEach((b) => (b.onclick = () => { const k = b.dataset.alle; flere = k === "intet" ? new Set() : k === "ligner" ? FL.ligner(get(), flere) : new Set([...flere, ...FL.alle(get(), k)]); draw(); }));
    box.querySelectorAll("[data-dir]").forEach((b) => (b.onclick = () => { const [x, y] = { n: [0, 1], s: [0, -1], e: [1, 0], w: [-1, 0] }[b.dataset.dir]; gør((mm) => FL.flyt(mm, flere, x * trin, y * trin)); }));
    box.querySelectorAll("[data-lin]").forEach((b) => (b.onclick = () => gør((mm) => FL.juster(mm, flere, b.dataset.lin))));
    if (!n) return; VA.bind(box); q("slet").onclick = flereSlet; if (q("vt")) q("vt").onclick = () => vaelgTil([...flere].filter((k) => k[0] === "w").map((k) => +k.slice(1)));
    q("komp").onclick = () => { const n2 = prompt("Hvad skal komponenten hedde?"); if (!n2) return; try { const k = DET.komponentAf(get(), new Set([...flere].filter((x) => x[0] !== "o")), n2); gemKomp([k, ...kompListe()].slice(0, 60)); toast(`"${k.navn}" er gemt – find den under Indret → Egne komponenter`); } catch (e) { toast(e.message); } };
    box.querySelectorAll("[data-f]").forEach((el) => (el.onchange = () => { if (el.dataset.brugt || !el.value) return; el.dataset.brugt = "1"; const [i, k] = el.dataset.f.split(":"), f = F[+i], r = SK.retFlere(get(), f.skema, f.ids, k, el.value); if (r.fejl.length) toast(`${r.ok ? `${r.ok} rettet. ` : ""}${r.fejl[0]}`); if (r.ok) commit(() => r.m, r.fejl.length ? "" : `${r.ok} ${f.navn} rettet`); draw(); }));
  }
  const flereKopi = () => { let r; if (commit((mm) => (r = FL.flyt(mm, flere, 500, -500, { kopi: true })).m, "Kopieret – træk kopien på plads")) { flere = r.valgt; draw(); } };
  const flereSlet = () => { const v = flere; if (commit((mm) => FL.slet(mm, v), `${v.size} slettet`)) flere = new Set(); draw(); };
  const flereSkub = (dx, dy) => { let r; if (commit((mm) => (r = FL.flyt(mm, flere, dx, dy)).m)) { flere = r.valgt; draw(); } };
  /** Det valgte som nøgle til "vælg flere". */
  const noegle = (v) => (v?.wall != null ? "w" + v.wall : v?.open ? `o${v.open.i}:${v.open.j}` : v?.item ? "i:" + v.item : v?.det ? "d:" + v.det : "");
  /** Hvad vil fingeren vælge? Møbler og døre går forud for væggens brede trykflade; en skravering kommer sidst. */
  const flereVed = (t, raw) => { const m = get(), d = t.closest?.("[data-det]"), e = d && (m.detalje || []).find((q) => q.id === d.dataset.det), k = FL.ved(layers.items ? m : { ...m, items: [] }, raw, 14 * pxToMm()); if (!e || k[0] === "i" || k[0] === "o") return k || (e ? "d:" + e.id : ""); return e.k !== "skravering" ? "d:" + e.id : k || "d:" + e.id; };
  const skiftFlere = (k) => { const m = get(), til = !flere.has(k); til ? flere.add(k) : flere.delete(k); const g = (k[0] === "w" ? m.walls[+k.slice(1)] : k[0] === "i" ? m.items?.find((q) => "i:" + q.id === k) : k[0] === "d" ? m.detalje?.find((q) => "d:" + q.id === k) : null)?.grp; if (g) for (const q of DET.gruppe(m, g)) til ? flere.add(q) : flere.delete(q); draw(); };
  const startFlere = (k) => { setTool("multi"); flere = new Set(k ? [k] : []); draw(); };
  const detApi = { skriv: false, gør: (fn, msg) => { commit(fn, msg); draw(); }, ret: (p) => { const { tekst, pts, ...stil } = p; if (Object.keys(stil).length) naeste = { ...naeste, ...stil }; commit((mm) => DET.retDetalje(mm, selected.det, p)); draw(); }, vaelg: (id) => { selected = { det: id }; }, ryd: () => { selected = null; } };
  /** Tegn en fri del. Stilen fra den sidst rettede del følger med. */
  const friTegn = (e, msg) => { const st = { farve: naeste.farve, stil: naeste.stil, tyk: naeste.tyk, lag: naeste.lag, ...(e.k === "skravering" ? { moenster: naeste.moenster || "skraa", afst: naeste.afst || 200 } : {}) }; for (const k of Object.keys(st)) if (!st[k]) delete st[k]; if (st.lag && !DET.lagAf(get()).some((l) => l.navn === st.lag)) delete st.lag; let id = null; const ok = commit((mm) => { const r = DET.tilfoej(mm, { ...st, ...e }); id = r.id; return r.m; }, msg); return ok ? id : null; };
  const lukSkrav = () => { if (skPts.length < 3) { toast("Skraveringen skal have mindst tre hjørner"); return; } const p = skPts; skPts = []; const id = friTegn({ k: "skravering", pts: p, flader: [p] }, "Skraveret"); if (id) { setTool("select"); selected = { det: id }; draw(); } };
  function lagMenu() { const el = host.querySelector("[data-egnelag]"); if (el) DUI.lagMenu(el, get(), (fn, msg) => { commit(fn, msg); lagMenu(); }); const ml = host.querySelector("[data-moebellag]"); if (ml) MLU.lagPanel(ml, get(), (fn, msg) => { if (commit(fn, msg)) draw(); lagMenu(); }, { toast }); }
  const skriver = () => { const a = document.activeElement; return a?.matches?.(".pe-props textarea, .pe-props input[data-id]") && host.contains(a) ? a : null; };   // noteteksten må ikke forsvinde under fingrene, og den gemmes, når man trykker et andet sted
  host.addEventListener("pointerdown", (e) => { const a = skriver(); if (a && !e.target.closest(".pe-props")) a.blur(); }, true);
  host.addEventListener("click", (e) => { const a = skriver(); if (a && e.target.closest(".pe-props button")) a.blur(); }, true);
  // Mens man skriver i et felt, må en gentegning ikke bygge panelet om og smide det skrevne væk
  let iFelt = false, bygger = false; { const bx = $(".pe-props", host); bx.addEventListener("focusin", (e) => { iFelt = !!e.target.matches?.("input:not([type=checkbox]):not([type=range]), select"); }); for (const h of ["change", "focusout"]) bx.addEventListener(h, () => { iFelt = false; }, true); }
  function props() {
    if (iFelt && $(".pe-props", host).contains(document.activeElement)) return;
    if (selected?.det && skriver()?.dataset.id === selected.det) return;
    const nu = JSON.stringify(selected); if (nu !== sidstValgt && !drag) { if (!selected || Object.keys(selected)[0] !== Object.keys(JSON.parse(sidstValgt || "null") || {})[0]) fuld = false; sidstValgt = nu; }
    if (bygger) return; bygger = true; try { propsIndhold(); if (tool === "select" && selected) AF.afsnit($(".pe-props", host), noegle(selected)); else if (tool === "multi" && !VA.fk()) AF.flere($(".pe-props", host), flere); } finally { bygger = false; } const box = $(".pe-props", host), row = box.querySelector(".pe-panel > .row"), mere = row && !VA.fk() && (selected || tool === "multi") && box.querySelector(".pe-panel > :not(.row):not(.pe-x):not(.pe-hint)");
    const kn = noegle(selected); if (row && kn && tool === "select") { const p = document.createElement("button"); p.type = "button"; p.className = "btn sub sm pe-plus"; p.setAttribute("aria-label", "Vælg flere"); p.title = "Vælg flere (Shift + klik, eller hold fingeren nede)"; p.innerHTML = `＋<span> Vælg flere</span>`; p.onclick = () => startFlere(kn); row.appendChild(p); }
    if (mere) { const b = document.createElement("button"); b.type = "button"; b.className = "btn sub sm pe-mere"; b.textContent = fuld ? "Mindre" : "Mere"; b.onclick = () => { fuld = !fuld; props(); }; row.appendChild(b); }
    box.classList.toggle("smal", (!!selected || tool === "multi") && !fuld && !VA.fk()); VA.bjaelke(); box.classList.toggle("flere", tool === "multi");
  }
  function propsIndhold() {
    const box = $(".pe-props", host), m = get();
    if (tool === "multi" && VA.fk()) { VA.panel(box); return; }
    if (tool === "multi") return flerePanel(box, m);
    if ((tool === "fillet" || tool === "rens") && VA.vaegPanel(box, tool)) return;
    if (tool === "afst") return AF.panel(box);
    if (selected?.det) return DUI.detaljePanel(box, m, selected.det, detApi);
    if (tool === "komp" && komp && host.clientWidth < 700) { box.innerHTML = ""; return; }
    if (tool === "komp" && box.querySelector(".pe-panel")?.dataset.komp === `${kompListe().map((k) => k.id)}|${komp?.id || ""}`) return;   // behold det, man er ved at skrive
    if (tool === "komp") return DUI.komponentPanel(box, { liste: kompListe, gem: gemKomp, valgt: komp, toast, vaelg: (k) => { komp = k; placeRot = 0; setPrompt(`${k.navn}: tryk på planen, hvor den skal stå (R drejer).`); draw(); } });
    if (FRI[tool] && tool !== "note" && host.clientWidth >= 700) return DUI.naestePanel(box, m, naeste, FRI[tool], (p) => { naeste = { ...naeste, ...p }; });
    if (selected?.ting || selected?.site || selected?.udhus != null) {   // det, der står på grunden
      const sel = selected, h = UP.udePanel(m, sel); if (!h) { selected = null; return propsIndhold(); } box.innerHTML = h; box.querySelector("[data-close]").onclick = () => { selected = null; draw(); };
      box.querySelectorAll("[data-ude]").forEach((q) => (q.onchange = () => commit((mm) => UP.retUde(mm, sel, q.dataset.ude, q.type === "number" ? Math.max(500, Math.min(60000, +q.value || 1000)) : q.value), "Rettet")));
      box.querySelectorAll("[data-udek]").forEach((q) => (q.onclick = () => { const k = q.dataset.udek; if (k === "slet") { selected = null; return commit((mm) => (sel.site ? removeSiteById(mm, sel.site) : UP.sletUde(mm, sel)), "Slettet"); } commit((mm) => UP.retUde(mm, sel, k, k === "drej" ? 15 : 0), "Rettet"); })); return;
    }
    if (selected?.wall != null && m.walls[selected.wall]) {
      if (m.walls[selected.wall].bue) return buePanel(box, m, m.walls[selected.wall].bue.id);
      const i = selected.wall, w = m.walls[i];
      let len = 0; try { len = wallGeom(w).len; } catch {}
      box.innerHTML = `<div class="pe-panel"><button type="button" class="pe-x" data-close aria-label="Luk">✕</button>
        <div class="row"><b class="grow">${w.type === "int" ? "Indervæg" : "Ydervæg"} ${i + 1}</b>
          <button class="btn ghost sm" data-p="vt" type="button">Vægtype</button>          <button class="btn ghost sm" data-p="copy" type="button">Kopiér</button><button class="btn danger sm" data-p="del" type="button">Slet</button></div>
        ${VU.knap(VR.vaegensType(m, w), 'data-p="vt"')}${w.vt && w.type === "int" ? `<button type="button" class="pe-eb" data-p="vend">Vend væggen<small>side A og B bytter</small></button>` : ""}
        <div class="pe-fields">
          <label>Del<select data-f="type"><option value="ext"${w.type !== "int" ? " selected" : ""}>Ydervæg</option><option value="int"${w.type === "int" ? " selected" : ""}>Indervæg</option></select></label>
          <label>Tykkelse<input data-f="thickness" type="number" inputmode="numeric" min="50" max="1000" value="${Math.round(w.thickness)}"></label>
          <label>Længde<input data-f="len" type="number" inputmode="numeric" min="${E.MIN_WALL}" step="10" value="${Math.round(len)}"></label>
          <label>Vinkel (°)<input data-f="vinkel" type="number" inputmode="decimal" step="5" value="${(() => { const v = (Math.atan2(w.y2 - w.y1, w.x2 - w.x1) * 180) / Math.PI; return Math.round((((v % 180) + 180) % 180) * 10) / 10; })()}"></label>
          <label>Højde<input data-s="h" type="number" inputmode="numeric" step="10" value="${Math.round(w.h || m.wallHeight || 2600)}"></label>
          <label>Bærende<select data-s="baerende">${[["", "Ukendt"], ["ja", "Ja"], ["nej", "Nej"]].map(([k, l]) => `<option value="${k}"${(w.baerende || "") === k ? " selected" : ""}>${l}</option>`).join("")}</select></label>
          <label>Flyt (mm)<input data-f="move" type="number" inputmode="numeric" step="10" placeholder="± vinkelret"></label>
        </div>
        <div class="pe-sub">Rediger</div>
        <div class="pe-edit"><label>Afstand<input data-e="d" type="number" inputmode="numeric" step="50" value="1000"></label><label>Antal<input data-e="n" type="number" inputmode="numeric" min="1" max="50" value="3"></label>
          <div class="pe-ebtns">${[["offset", "Parallel", "O"], ["copy", "Kopiér", "CO"], ["array", "Række", "AR"], ["rotate", "Drej 90°", "RO"], ["mirror", "Spejl", "MI"], ["break", "Del i to", "BR"], ["join", "Saml", "J"], ["extend", "Forlæng", "EX"], ["boej", "Bøj", "BØ"], ...(w.type !== "int" ? [["karnap", "Karnap", "KA"], ["hjoerne", "Skær hjørnet", "SH"]] : [])].map(([k, l, c]) => `<button type="button" class="pe-eb" data-ed="${k}" title="${l} (${c})">${l}<small>${c}</small></button>`).join("")}</div></div>
        ${(w.openings || []).length ? `<div class="pe-sub">Åbninger</div>${w.openings.map((o, j) => `
          <div class="pe-open-row" data-j="${j}"><span>${o.type === "door" ? "Dør" : "Vindue"}</span>
            <label>Midte<input data-o="pos" type="number" step="10" value="${Math.round(o.pos)}"></label>
            <label>Bredde<input data-o="width" type="number" step="10" value="${o.width}"></label>
            <label>Højde<input data-o="height" type="number" step="10" value="${o.height}"></label>
            <button class="x" data-p="delopen" type="button" aria-label="Fjern åbning">✕</button></div>`).join("")}` : ""}
      </div>`;
      box.querySelectorAll("[data-f]").forEach((inp) => (inp.onchange = () => {
        const f = inp.dataset.f;
        commit((mm) => {
          if (f === "move") { const g = wallGeom(mm.walls[i]), d = +inp.value || 0; return E.moveWall(mm, i, g.nx * d, g.ny * d); }
          if (f === "vinkel") { const w = mm.walls[i], g = wallGeom(w), nu = (Math.atan2(g.uy, g.ux) * 180) / Math.PI, om = ((nu % 360) + 360) % 360 >= 180 ? 180 : 0, a = ((+inp.value + om) * Math.PI) / 180; return E.moveEndpoint(mm, i, 2, [w.x1 + Math.cos(a) * g.len, w.y1 + Math.sin(a) * g.len], { orthoLock: false }); }   // naboerne følger med
          if (f === "len") { const g = wallGeom(mm.walls[i]); return E.moveEndpoint(mm, i, 2, [mm.walls[i].x1 + g.ux * +inp.value, mm.walls[i].y1 + g.uy * +inp.value], { orthoLock: orthoOn }); }
          if (f === "thickness") return VR.saetTykkelse(mm, i, +inp.value);
          return E.updateWall(mm, i, { [f]: f === "type" ? inp.value : +inp.value });
        });
      }));
      box.querySelectorAll("[data-s]").forEach((inp) => (inp.onchange = () => commit((mm) => SK.ret(mm, "vaegge", "w" + i, inp.dataset.s, inp.value))));
      box.querySelectorAll("[data-o]").forEach((inp) => (inp.onchange = () => {
        const j = +inp.closest("[data-j]").dataset.j;
        commit((mm) => {
          const n = E.removeOpening(mm, i, j), o = mm.walls[i].openings[j];
          return E.addOpening(n, i, inp.dataset.o === "pos" ? +inp.value : o.pos, o.type, { ...o, [inp.dataset.o]: +inp.value });
        });
      }));
      box.querySelectorAll("[data-p=vt]").forEach((b) => (b.onclick = () => vaelgTil([i]))); { const v = box.querySelector("[data-p=vend]"); if (v) v.onclick = () => commit((mm) => VR.vendVaeg(mm, i), "Væggen er vendt"); }
      box.querySelector("[data-p=del]").onclick = () => { if (commit((mm) => E.deleteWall(mm, i), "Væg slettet")) { selected = null; draw(); } };
      box.querySelectorAll("[data-ed]").forEach((b) => (b.onclick = () => { const d = +box.querySelector('[data-e="d"]').value || 1000, cnt = +box.querySelector('[data-e="n"]').value || 3; editOp(b.dataset.ed, i, { d: b.dataset.ed === "break" ? undefined : d, count: cnt }); }));
      box.querySelector("[data-p=copy]").onclick = () => { const g = wallGeom(w), d = 1000; if (commit((mm) => E.copyWall(mm, i, g.nx * d, g.ny * d), "Kopieret 1 m til siden – træk den på plads")) { selected = { wall: get().walls.length - 1 }; draw(); } };
      box.querySelectorAll("[data-p=delopen]").forEach((b) => (b.onclick = () => commit((mm) => E.removeOpening(mm, i, +b.closest("[data-j]").dataset.j))));
    } else if (selected?.open && m.walls[selected.open.i]?.openings?.[selected.open.j]) {
      const { i, j } = selected.open, o = m.walls[i].openings[j];
      box.innerHTML = `<div class="pe-panel"><button type="button" class="pe-x" data-close aria-label="Luk">✕</button><div class="row"><b class="grow">${o.type === "door" ? "Dør" : "Vindue"}</b><button class="btn danger sm" data-p="delopen" type="button">Slet</button></div>
        <label class="pe-style">Standardmål<select data-std><option value="">${Math.round(o.width)} × ${Math.round(o.height)} mm</option>${(o.type === "door" ? DOERMAAL : VINDUESMAAL).map(([b, h, y]) => `<option value="${b},${h},${y}">${b / 100} × ${h / 100} M (${b} × ${h} mm)</option>`).join("")}</select></label>
        <label class="pe-style">Type<select data-ostyle>${Object.entries(o.type === "door" ? DSG.DOORS : DSG.WINDOWS).map(([k, v]) => `<option value="${k}"${(o.style || (o.type === "door" ? DSG.designOf(m).door : DSG.designOf(m).window.style)) === k ? " selected" : ""}>${v.navn}</option>`).join("")}</select></label>
        <div class="pe-fields">${[["pos", "Placering"], ["width", "Bredde"], ["height", "Højde"], ["sill", "Brystning"]].map(([k, l]) => `<label>${l}<input data-o="${k}" type="number" inputmode="numeric" step="10" value="${Math.round(o[k] || 0)}"></label>`).join("")}</div>
        ${o.type === "door" && !o.open && o.style !== "garage" ? `<div class="pe-ebtns"><button type="button" class="pe-eb" data-d="hs">⇆ Hængsel</button><button type="button" class="pe-eb" data-d="vend">⇅ Åbner mod</button></div><label class="pe-style">Åbner som<select data-slag>${Object.entries(SK.SLAG).map(([k, l]) => `<option value="${k}"${(o.slag || "") === k ? " selected" : ""}>${l}</option>`).join("")}</select></label>` : ""}
        <p class="muted pe-hint">Træk døren/vinduet langs væggen for at flytte det.</p></div>`;
      box.querySelectorAll("[data-d]").forEach((b) => (b.onclick = () => commit((mm) => SK.ret(mm, "aabninger", `o${i}:${j}`, b.dataset.d, o[b.dataset.d] ? "" : "1"))));
      { const sl = box.querySelector("[data-slag]"); if (sl) sl.onchange = () => commit((mm) => SK.ret(mm, "aabninger", `o${i}:${j}`, "slag", sl.value)); }
      box.querySelectorAll("[data-o]").forEach((inp) => (inp.onchange = () => commit((mm) => {
        if (inp.dataset.o === "pos") return E.moveOpening(mm, i, j, +inp.value);
        const n = E.removeOpening(mm, i, j); return E.addOpening(n, i, o.pos, o.type, { ...o, [inp.dataset.o]: +inp.value });
      })));
      box.querySelector("[data-p=delopen]").onclick = () => { if (commit((mm) => E.removeOpening(mm, i, j), "Åbning fjernet")) { selected = null; draw(); } };
      box.querySelector("[data-std]").onchange = (ev) => { if (!ev.target.value) return; const [b, h, y] = ev.target.value.split(",").map(Number); if (!commit((mm) => E.addOpening(E.removeOpening(mm, i, j), i, o.pos, o.type, { ...o, width: b, height: h, sill: y }), `${b} × ${h} mm`)) props(); };
      box.querySelector("[data-ostyle]").onchange = (ev) => commit((mm) => { const n = JSON.parse(JSON.stringify(mm)); n.walls[i].openings[j].style = ev.target.value; return n; }, "Type ændret");
    } else if (selected?.item && (m.items || []).some((t) => t.id === selected.item)) {
      const t = m.items.find((x) => x.id === selected.item), c = IT.CATALOG[t.type] || { navn: t.type };
      if (!get()._loft) import("./indret-smart-ui.js").then((Q) => { const p = box.querySelector(".pe-panel"); if (selected?.item !== t.id || !p || p.querySelector(".sm-r")) return; const el = Q.raekke({ get, set: (n) => commit(() => n), toast }, t.id, { efter: () => draw() }); if (el) p.querySelector(".row").after(el); }).catch((e) => console.warn("forslag", e));
      const mere = () => MLU.tingValg(box, m, t, (fn, msg) => { if (commit(fn, msg)) { if (ML.laast(get(), get().items.find((q) => q.id === t.id) || {})) selected = null; draw(); } }, toast);
      if (t.fam) { DUI.famPanel(box, m, t, { styk: () => import("./skema-ui.js").then((U) => { U.vaelgSkema("styk"); host.closest(".cad-app")?.querySelector('[data-pane="skema"]')?.click(); }), ret: (p, alle) => { let r; if (commit((mm) => (r = FAM.retIModel(mm, t.id, p, alle)).m) && r.antal > 1) toast(`${r.antal} rettet`); draw(); }, drej: () => commit((mm) => DYN.drej90(mm, t.id).m), kopi: () => kopier(), slet: () => { if (commit((mm) => IT.removeItem(mm, t.id))) { selected = null; draw(); } },
        gem: () => { try { const k = DET.komponentAf(get(), new Set(["i:" + t.id]), t.navn); k.ting[0].rot = 0; k.w = t.w; k.d = t.d; gemKomp([k, ...kompListe()].slice(0, 60)); toast(`"${k.navn}" er gemt under Indret → Egne komponenter`); } catch (e) { toast(e.message); } } }); return mere(); }
      box.innerHTML = `<div class="pe-panel"><button type="button" class="pe-x" data-close aria-label="Luk">✕</button><div class="row"><b class="grow">${esc(t.navn || c.navn)}</b>
          <button class="btn sub sm" data-p="rot" type="button">Drej 90°</button><button class="btn sub sm" data-p="kopi" type="button">Kopiér</button><button class="btn danger sm" data-p="delitem" type="button">Slet</button></div>
        <div class="pe-fields"><label>Bredde<input data-i="w" type="number" inputmode="numeric" step="10" value="${t.w}"></label><label>Dybde<input data-i="d" type="number" inputmode="numeric" step="10" value="${t.d}"></label></div>
        <p class="muted pe-hint">Træk møblet for at flytte det, i hjørnerne for størrelse og i ⟳ for at dreje. Tryk på et mål for at skrive det.</p></div>`;
      box.querySelector("[data-p=rot]").onclick = () => commit((mm) => DYN.drej90(mm, t.id).m);
      box.querySelector("[data-p=kopi]").onclick = () => kopier();
      box.querySelector("[data-p=delitem]").onclick = () => { if (commit((mm) => IT.removeItem(mm, t.id))) { selected = null; draw(); } };
      box.querySelectorAll("[data-i]").forEach((inp) => (inp.onchange = () => commit((mm) => IT.updateItem(mm, t.id, { [inp.dataset.i]: +inp.value })))); mere();
    } else if (tool === "ext" || tool === "int" || tool === "rect") {
      const del = tool === "rect" ? firDel : tool, seg = (navn, v, L, a) => `<div class="pe-sub">${navn}</div><div class="vt-chips">${L.map(([k, n]) => `<button type="button" data-${a}="${k}" aria-pressed="${k === v}">${n}</button>`).join("")}</div>`;
      box.innerHTML = `<div class="pe-panel vt-tegn">${VU.knap(brugT(del, m), 'data-tv')}${tool === "rect" ? seg("Vægge", firDel, [["ext", "Ydervægge"], ["int", "Indervægge"]], "fd") + seg("Målene gælder", firLinje, [["midte", "Midten"], ["ude", "Udvendigt"], ["inde", "Indvendigt"]], "fl") : ""}</div>`;
      box.querySelector("[data-tv]").onclick = () => vaelgT({ del, tegn: true, nu: brugT(del, get()), brug: (t) => { tegnType[del] = t; draw(); } });
      box.querySelectorAll("[data-fd]").forEach((b) => (b.onclick = () => { firDel = b.dataset.fd; draw(); })); box.querySelectorAll("[data-fl]").forEach((b) => (b.onclick = () => { firLinje = b.dataset.fl; draw(); }));
    } else if (selected?.label != null && m.labels?.[selected.label]) {
      const k = selected.label;
      box.innerHTML = `<div class="pe-panel"><button type="button" class="pe-x" data-close aria-label="Luk">✕</button><div class="row"><label class="grow">Tekst<input data-t value="${esc(m.labels[k].text)}" maxlength="60"></label>
        <button class="btn danger sm" data-p="dellabel" type="button">Slet</button></div><p class="muted pe-hint">Træk teksten for at flytte den.</p></div>`;
      box.querySelector("[data-t]").onchange = (e) => commit((mm) => E.addLabel(E.removeLabel(mm, k), [mm.labels[k].x, mm.labels[k].y], e.target.value));
      box.querySelector("[data-p=dellabel]").onclick = () => { if (commit((mm) => E.removeLabel(mm, k))) { selected = null; draw(); } };
    } else if (selected?.rum) {
      const r = DYN.rumVed(m, selected.rum); if (!r) { box.innerHTML = ""; return; }
      box.innerHTML = `<div class="pe-panel"><button type="button" class="pe-x" data-close aria-label="Luk">✕</button><div class="row"><b class="grow">${esc(r.navn)} · ${r.areal.toFixed(1).replace(".", ",")} m²</b></div><p class="muted pe-hint">Tryk på et af målene i rummet, og skriv det nye mål – så flyttes væggen.</p></div>`;
    } else box.innerHTML = "";
  }
  /** Ligger det valgte nede bag bjælken på en telefon, løftes planen, så det kan ses. */
  const visValgt = () => { const b = $(".pe-props", host), m = get(); if (!b?.firstElementChild || flyvId) return; const r = b.getBoundingClientRect(), s = svg.getBoundingClientRect(), dt = selected?.det && (m.detalje || []).find((e) => e.id === selected.det);
    if (dt) { const q = DET.boks(dt), k = s.width / vb.w, X1 = s.left + (q.x1 - vb.x) * k, Y0 = s.top + (-q.y1 - vb.y) * k, Y1 = s.top + (-q.y0 - vb.y) * k, bred = dt.k === "note" ? 110 : 20; if (r.width >= s.width * 0.8) { const over = Y1 + 30 - r.top; if (over > 0) flyv({ ...vb, y: vb.y + Math.min(over, Math.max(0, Y0 - s.top - 70)) / k }); } else if (Y1 > r.top && Y0 < r.bottom && X1 + bred > r.left) flyv({ ...vb, x: vb.x + (X1 + bred - r.left) / k }); return; }   /* det valgte må ikke gemme sig bag panelet */
    if (r.width < s.width * 0.8) return;
    const t = selected?.item && m.items.find((x) => x.id === selected.item), y = t ? Math.min(DR.boks(t)[1], t.y) : selected?.open ? (() => { const w = m.walls[selected.open.i], g = wallGeom(w); return w.y1 + g.uy * w.openings[selected.open.j].pos; })() : null; if (y == null) return;
    const px = s.top + ((-y - vb.y) / vb.h) * s.height, over = px + 46 - r.top; if (over > 0) flyv({ ...vb, y: vb.y + over * pxToMm() }); };
  const kopier = () => { const r = DYN.kopier(get(), selected.item); if (r.fejl) return toast(r.fejl); if (commit(() => r.m, r.tekst)) { selected = { item: r.id }; draw(); } };

  // ---------------- handlinger ----------------
  function placePoint(p, { praecis = false } = {}) {
    const m = get();
    if (tool === "ext" || tool === "int") {
      if (!start) { start = p; chainStart = p; setPrompt(); draw(); return; }
      const end = lige() ? E.ortho(start, p) : snapKind || praecis ? p : E.polar(start, p);   // et skrevet mål (@4000<37) bruges præcist
      if (commit((mm) => typeNu(tool, mm) || tool === "int" ? VR.tegnVaeg(mm, start, end, tool, typeNu(tool, mm), !lige()) : E.addWall(mm, start, end, tool, m.walls?.find((w) => w.type !== "int")?.thickness, !lige()), "", "ny")) {
        const nu = get().walls, ny = nu.length === (m.walls?.length || 0) + 1 ? nu[nu.length - 1] : null, slut = ny ? [ny.x2, ny.y2] : end; start = Math.hypot(slut[0] - end[0], slut[1] - end[1]) < 600 ? slut : end;
        if (chainStart && Math.hypot(end[0] - chainStart[0], end[1] - chainStart[1]) < 1) { start = null; chainStart = null; toast("Lukket"); }
      }
      setPrompt(); return;
    }
    if (tool === "rect") {
      if (!start) { start = p; setPrompt(); draw(); return; }
      if (commit((mm) => VR.tegnFirkant(mm, start, p, firDel, typeNu(firDel, mm), firLinje, m.walls?.find((w) => (w.type === "int") === (firDel === "int"))?.thickness), "Rektangel tegnet")) start = null;
      setPrompt(); return;
    }
    if (tool === "linje") {
      if (!start) { start = p; kaede = null; setPrompt(); draw(); return; }
      const c = constrain(p), fra = start; if (kaede && (get().detalje || []).some((e) => e.id === kaede)) commit((mm) => DET.forlaeng(mm, kaede, c)); else kaede = friTegn({ k: "linje", pts: [fra, c] });
      if (kaede) start = c; setPrompt(); draw(); return;
    }
    if (tool === "buev") {
      if (skPts.length === 1 && Math.hypot(p[0] - skPts[0][0], p[1] - skPts[0][1]) < 600) return toast("Buen skal være mindst 60 cm bred"); skPts.push(p); if (skPts.length < 3) { setPrompt(skPts.length === 1 ? "Buet væg – hvor slutter den?" : "Buet væg – tryk, hvor langt ud den skal bue:"); return draw(); }
      const [a, b] = skPts, W = (sidstVaeg === "int" ? m.walls?.find((w) => w.type === "int") : m.walls?.find((w) => w.type !== "int")) || {}; skPts = []; let id = null; if (commit((mm) => { const q = BV.tegnBue(mm, a, b, p, { type: sidstVaeg, thickness: W.thickness || E.DEFAULT_T?.[sidstVaeg] || (sidstVaeg === "int" ? 108 : 300), ...(W.vt ? { vt: W.vt } : {}) }); id = q.id; return q.m; })) { const G = BV.bueGruppe(get(), id); flash(`Buet væg: radius ${(G.B.r / 1000).toFixed(2).replace(".", ",")} m`); } setPrompt(); return draw();
    }
    if (tool === "bue" || tool === "vinkel") { skPts.push(p); if (skPts.length < 3) { setPrompt(tool === "bue" ? (skPts.length === 1 ? "Bue – et punkt på buen:" : "Bue – slutpunkt:") : skPts.length === 1 ? "Vinkelmål – et punkt på det ene ben:" : "Vinkelmål – et punkt på det andet ben:"); return draw(); }
      const P = skPts; skPts = []; const id = friTegn({ k: tool, pts: P }); if (id && tool === "vinkel") flash(`${String(DET.vinkelMaal({ pts: P }).grader).replace(".", ",")}°`); setPrompt(); draw(); return; }
    if (tool === "frekt" || tool === "cirkel" || tool === "sky") {
      if (!start) { start = p; setPrompt(); draw(); return; } const a = start; start = null;
      if (tool === "sky") { const id = Math.abs(p[0] - a[0]) > 100 && Math.abs(p[1] - a[1]) > 100 ? friTegn({ k: "sky", pts: [a, p], farve: naeste.farve || "roed" }) : (toast("Træk skyen lidt større"), null); if (id) { setTool("select"); selected = { det: id }; fuld = true; sidstValgt = JSON.stringify(selected); } setPrompt(); draw(); return; }
      const id = tool === "frekt" ? friTegn({ k: "rekt", pts: [a, p] }) : friTegn({ k: "cirkel", pts: [a], r: Math.max(10, Math.round(Math.hypot(p[0] - a[0], p[1] - a[1]))) }); void id; setPrompt(); draw(); return;
    }
    if (tool === "note") {
      if (!start) { start = p; setPrompt(); draw(); return; } const a = start; start = null; const naer = Math.hypot(p[0] - a[0], p[1] - a[1]) < 24 * pxToMm();
      const id = friTegn({ k: "note", pts: naer ? [a] : [a, p], tekst: "Note" }); if (id) { setTool("select"); selected = { det: id }; fuld = true; sidstValgt = JSON.stringify(selected); detApi.skriv = true; draw(); } return;
    }
    if (tool === "skrav") { if (skPts.length >= 3 && Math.hypot(p[0] - skPts[0][0], p[1] - skPts[0][1]) < 26 * pxToMm()) return lukSkrav(); skPts.push(p); setPrompt(`Skravering – ${skPts.length} hjørner. Slut på det første, eller tryk Færdig.`); draw(); return; }
    if (tool === "komp") { if (!komp) return toast("Vælg en komponent, eller lav en ny"); const k = komp; commit((mm) => DET.indsaetKomponent(mm, k, p, placeRot).m, `${k.navn} sat ind`); draw(); return; }
    if (tool === "measure") {
      if (!start) { start = p; measureLine = null; }
      else { measureLine = [start, p]; start = null; }
      setPrompt(); draw(); return;
    }
    if (tool === "dim") {
      if (!start) { start = p; setPrompt("Mållinje – andet punkt:"); draw(); return; }
      const a = start; start = null; commit((mm) => E.addDim(mm, a, p, 600), "Mållinje tilføjet"); setPrompt(); return;
    }
    if (tool === "area") {
      if (areaPts.length >= 3 && Math.hypot(p[0] - areaPts[0][0], p[1] - areaPts[0][1]) < 30 * pxToMm()) return closeArea();
      if (areaDone) { areaDone = null; areaPts = []; }
      areaPts.push(p); draw(); return;
    }
    if (tool === "label") {
      const t = prompt("Rummets navn (fx Stue, Bad, Værelse 1):");
      if (t) commit((mm) => E.addLabel(mm, p, t));
      return;
    }
    if (tool === "window" || tool === "door") {
      const hit = E.nearestWall(m, p, 40 * pxToMm());
      if (!hit) return toast("Tryk tættere på en væg");
      commit((mm) => E.addOpening(mm, hit.index, hit.pos, tool), tool === "door" ? "Dør indsat" : "Vindue indsat");
    }
  }

  function closeArea() {
    if (areaPts.length < 3) return toast("Mindst tre punkter");
    const r = E.polyAreaM2(areaPts); areaDone = r; flash(`Areal ${String(r.area).replace(".", ",")} m² · omkreds ${String(r.perim).replace(".", ",")} m`); draw();
  }
  function tap(ev, raw) {
    const m = get(), p = snapped(raw);
    const t = ev.target;
    const wallEl = t.closest?.("[data-wall]"), opEl = t.closest?.("[data-op]"), labelEl = t.closest?.("[data-label]");
    const itemEl = t.closest?.("[data-item]");
    const detEl = t.closest?.("[data-det]");
    if (tool === "afst") return AF.tryk(raw);
    if (tool === "fyld") { const r = roomsOf(m).find((q) => (q.rects?.length ? q.rects : [q.bbox]).some((z) => raw[0] > z.x0 && raw[0] < z.x1 && raw[1] > z.y0 && raw[1] < z.y1)); if (!r) return toast("Tryk inde i et lukket rum"); let id = null; if (commit((mm) => { const q = DET.skraverRum(mm, r, { moenster: naeste.moenster || "skraa", afst: naeste.afst || 200, ...(naeste.farve ? { farve: naeste.farve } : {}) }); id = q.id; return q.m; }, `${r.name} er skraveret`)) { setTool("select"); selected = { det: id }; draw(); } return; }
    if (tool === "erase" && detEl) return commit((mm) => DET.sletDetalje(mm, detEl.dataset.det), "Slettet");
    if (tool === "trim" && detEl) return commit((mm) => DET.trim(mm, detEl.dataset.det, raw), "Klippet");
    if (tool === "forl" && detEl) { return commit((mm) => DET.forlaengTil(mm, detEl.dataset.det, raw), "Forlænget"); }
    if (tool === "fillet" && detEl) { if (!foersteDet) { foersteDet = [detEl.dataset.det, raw]; setPrompt("Hjørne: tryk på den anden streg."); return; } const [a, pa] = foersteDet; foersteDet = null; commit((mm) => DET.hjoerne(mm, a, detEl.dataset.det, pa, raw), "Hjørne lukket"); setPrompt(); return; }
    if (tool === "multi" && VA.fk()) return VA.fkTryk(raw, ev.mus, flereVed(t, raw));
    if (tool === "multi" && VA.maade() === "rum") { VA.iRumVed(raw); return draw(); }
    if (tool === "multi") { const k = flereVed(t, raw); if (k) skiftFlere(k); return; }
    if (tool === "saml" || tool === "del" || tool === "rens" || (!detEl && (tool === "trim" || tool === "fillet" || tool === "forl"))) { const hit = E.nearestWall(m, raw, Math.max(26 * pxToMm(), 160)); if (VA.vaegTryk(tool, raw, hit ? hit.index : null)) return; }
    if (tool === "select" && detEl && !opEl && !labelEl && !wallEl) { selected = { det: detEl.dataset.det }; draw(); visValgt(); return; }
    if (tool === "select" && itemEl && !opEl) { selected = { item: itemEl.dataset.item }; draw(); visValgt(); return; }
    const siteEl = t.closest?.("[data-site]");
    const udeV = ((q, u) => (q ? { ting: q.dataset.ting } : u ? { udhus: +u.dataset.udhus } : null))(t.closest?.("[data-ting]"), t.closest?.("[data-udhus]"));
    if (tool === "erase" && udeV && !itemEl) { selected = null; return commit((mm) => UP.sletUde(mm, udeV), "Fjernet fra grunden"); }
    if (tool === "select" && (udeV || siteEl) && !wallEl && !opEl && !labelEl) { selected = udeV || { site: siteEl.dataset.site }; draw(); visValgt(); return; }
    if (tool === "erase" && siteEl && !itemEl) return commit((mm) => removeSiteById(mm, siteEl.dataset.site), "Fjernet fra grunden");
    if (tool === "erase" && itemEl) return commit((mm) => IT.removeItem(mm, itemEl.dataset.item), "Møbel slettet");
    if (tool === "select") {
      selected = opEl ? { open: { i: +opEl.dataset.op.split(":")[0], j: +opEl.dataset.op.split(":")[1] } } : labelEl ? { label: +labelEl.dataset.label } : wallEl ? { wall: +wallEl.dataset.wall } : DYN.rumVed(m, raw) ? { rum: raw } : null;
      draw(); visValgt(); return;
    }
    if (tool === "erase") {
      if (opEl) { const [i, j] = opEl.dataset.op.split(":").map(Number); return commit((mm) => E.removeOpening(mm, i, j), "Åbning fjernet"); }
      if (labelEl) return commit((mm) => E.removeLabel(mm, +labelEl.dataset.label), "Tekst slettet");
      const hit = E.nearestWall(m, raw, 30 * pxToMm());
      if (hit) commit((mm) => (mm.walls[hit.index].bue ? BV.sletBue(mm, mm.walls[hit.index].bue.id) : E.deleteWall(mm, hit.index)), "Væg slettet");
      return;
    }
    if (tool !== "pan") placePoint(start ? constrain(p) : p);
  }

  // ---------------- pointer: tryk, træk, panorér, knib ----------------
  const ptrs = new Map();
  let drag = null;
  for (const t of ["touchstart", "touchmove"]) flade.addEventListener(t, (ev) => { if (ev.cancelable) ev.preventDefault(); }, { passive: false });   // ingen rulning, lup eller tekstmarkering
  flade.addEventListener("contextmenu", (ev) => ev.preventDefault());
  let holdT = 0, holdM = 0, sidstEv = null, billede = 0, rul = 0, fart = null, svaev = 0, penBillede = 0;
  flade.addEventListener("pointerdown", (ev) => {
    clearTimeout(holdT); cancelAnimationFrame(svaev); svaev = 0; cancelAnimationFrame(flyvId); flyvId = 0; stopGlid();
    try { flade.setPointerCapture(ev.pointerId); } catch {}
    if (document.activeElement?.matches?.("input, textarea, select") && host.contains(document.activeElement)) document.activeElement.blur();
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (ptrs.size === 2) { // knib/panorér med to fingre
      const [a, b] = [...ptrs.values()];
      drag = { kind: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y), c0: [(a.x + b.x) / 2, (a.y + b.y) / 2], vb0: { ...vb } };
      temp = null; penPts = null; VA.afbryd(); return;
    }
    const raw = toModel(ev), t = ramt(under(ev), raw);
    const base = { x0: ev.clientX, y0: ev.clientY, raw0: raw, moved: false, target: t };
    const grip = t.closest?.("[data-grip]"), opEl = t.closest?.("[data-op]"), labelEl = t.closest?.("[data-label]"), wallEl = t.closest?.("[data-wall]");
    const dg = t.closest?.("[data-dgrip]"), valgtDet = selected?.det && document.elementsFromPoint(ev.clientX, ev.clientY).map((q) => q.closest?.("[data-det]")).find((q) => q?.dataset.det === selected.det), detEl = valgtDet || t.closest?.("[data-det]");   /* den valgte del kan trækkes, selv om den ligger over en væg */
    if (tool === "select" && ev.pointerType === "mouse" && (ev.shiftKey || ev.ctrlKey || ev.metaKey)) startFlere(noegle(selected));
    const tomt = tool === "select" && !grip && !dg && !opEl && !labelEl && !wallEl && !detEl && !t.closest?.("[data-item],[data-site]");
    if ((ev.pointerType === "mouse" && (ev.button === 1 || mellemrum))) drag = { ...base, kind: "pan", vb0: { ...vb } };   // midterste museknap eller mellemrum flytter altid planen
    else if (tool === "multi") { const k = flereVed(t, raw); drag = { ...base, kind: VA.fk() ? "fk" : k && flere.has(k) && !VA.tvang() ? "flere" : "ramme" }; }
    else if (tomt && ev.pointerType === "mouse" && ev.button === 0) drag = { ...base, kind: "ramme", fraVaelg: true };   // som i AutoCAD: træk på et tomt sted vælger et område
    else if (tool === "select" && dg && selected?.det) drag = { ...base, kind: "dgrip", id: selected.det, i: +dg.dataset.dgrip };
    else if (tool === "select" && detEl && (valgtDet || (!wallEl && !opEl && !labelEl)) && (selected?.det === detEl.dataset.det || (ev.pointerType === "mouse" && !t.closest("polygon")))) { selected = { det: detEl.dataset.det }; drag = { ...base, kind: "det", id: detEl.dataset.det }; }
    else if (tool === "select" && grip && selected?.wall != null) drag = { ...base, kind: "grip", which: grip.dataset.grip, i: selected.wall };
    else if (tool === "select" && opEl) { const [i, j] = opEl.dataset.op.split(":").map(Number); drag = { ...base, kind: "open", i, j }; }
    else if (tool === "select" && labelEl) drag = { ...base, kind: "label", k: +labelEl.dataset.label };
    else if (tool === "select" && t.closest?.("[data-item]") && !wallEl) { const id = t.closest("[data-item]").dataset.item, it = get().items.find((x) => x.id === id); selected = { item: id }; drag = { ...base, kind: "item", id, off: [it.x - raw[0], it.y - raw[1]] }; }
    else if (tool === "select" && t.closest?.("[data-site]") && !wallEl) { const id = t.closest("[data-site]").dataset.site, e = siteParts(get()).find((x) => x.id === id); selected = { site: id }; drag = { ...base, kind: "site", id, off: [(e.x0 + e.x1) / 2 - raw[0], (e.y0 + e.y1) / 2 - raw[1]] }; }
    else if (tool === "select" && !wallEl && ((selected?.ting && t.closest?.("[data-ting]")?.dataset.ting === selected.ting) || (selected?.udhus != null && +t.closest?.("[data-udhus]")?.dataset.udhus === selected.udhus))) { const c = UP.stedAf(get(), selected); drag = { ...base, kind: "ude", sel: selected, off: [c[0] - raw[0], c[1] - raw[1]] }; }
    else if (tool === "select" && wallEl && (selected?.wall === +wallEl.dataset.wall || ev.pointerType === "mouse")) drag = { ...base, kind: "grip", which: "m", i: +wallEl.dataset.wall };
    // Frihånd: værktøjet Frihånd, eller en rigtig pen på et tomt sted (fingeren flytter stadig planen)
    else if (tool === "pen" || (layers.pen && ev.pointerType === "pen" && tool === "select" && !grip && !dg && !opEl && !labelEl && !wallEl && !detEl && !t.closest?.("[data-item],[data-site]"))) drag = { ...base, kind: "pen", pts: [raw] };
    else drag = { ...base, kind: tool === "select" || tool === "pan" || ev.pointerType !== "mouse" ? "pan" : "tap", vb0: { ...vb } };
    // Finger: hold et øjeblik på en væg, så griber man fat i den. Et strøg flytter stadig planen.
    if (drag.kind === "pan" && tool === "select" && wallEl) { const d = drag; holdT = setTimeout(() => { if (drag !== d || d.moved || ptrs.size !== 1) return; try { navigator.vibrate?.(12); } catch {} d.kind = "grip"; d.which = "m"; d.i = +wallEl.dataset.wall; selected = { wall: d.i }; draw(); }, 240); }
    // Hold fingeren nede på en ting uden at flytte den: så vælger man flere, som i Billeder på telefonen
    clearTimeout(holdM); if (tool === "select" && ev.pointerType !== "mouse" && (opEl || wallEl || detEl || t.closest?.("[data-item]"))) { const d = drag; holdM = setTimeout(() => { if (drag !== d || d.moved || ptrs.size !== 1) return; const k = flereVed(t, raw); if (!k) return; try { navigator.vibrate?.(18); } catch {} temp = null; onDrag?.(null); startFlere(k); drag = { ...base, kind: "flere", holdt: true }; toast("Vælg flere: tryk på det næste"); }, 520); }
    // Hold fingeren nede på et tomt sted, og træk: så vælger man et område
    if (tomt && ev.pointerType !== "mouse" && drag.kind === "pan") { const d = drag; holdM = setTimeout(() => { if (drag !== d || d.moved || ptrs.size !== 1) return; try { navigator.vibrate?.(18); } catch {} setTool("multi"); drag = { ...base, kind: "ramme", holdt: true }; flash("Træk en ramme"); }, 520); }
    fart = drag.kind === "pan" ? { x: ev.clientX, y: ev.clientY, t: ev.timeStamp, vx: 0, vy: 0 } : null;
  });
  flade.addEventListener("pointermove", (ev) => {
    if (ptrs.has(ev.pointerId)) ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    const raw = toModel(ev);
    if (drag?.kind === "pinch" && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()], r = svg.getBoundingClientRect();
      const k = drag.d0 / Math.max(10, Math.hypot(a.x - b.x, a.y - b.y));
      const c = [(a.x + b.x) / 2, (a.y + b.y) / 2], v0 = drag.vb0, sc = v0.w / r.width;
      const w = Math.min(Math.max(v0.w * k, 1500), 250000), h = v0.h * (w / v0.w);
      const mx = v0.x + (drag.c0[0] - r.left) * sc, my = v0.y + (drag.c0[1] - r.top) * sc;
      vb = { x: mx - (c[0] - r.left) * (w / r.width), y: my - (c[1] - r.top) * (h / r.height), w, h };
      draw(); return;
    }
    if (drag && !drag.moved && Math.hypot(ev.clientX - drag.x0, ev.clientY - drag.y0) > 6) drag.moved = true;
    if (drag?.moved && drag.kind === "ramme") { if (drag.fraVaelg && tool !== "multi") { const v = drag; setTool("multi"); drag = v; VA.maade("ramme"); } VA.traek(drag.raw0, raw); draw(); return; }
    if (drag?.moved && drag.kind === "fk") { VA.fkTraek(drag, raw); draw(); return; }
    if (!drag && tool === "multi" && ev.pointerType === "mouse" && VA.over(raw)) { draw(); return; }
    if (drag?.moved && drag.kind === "pen") { for (const c of ev.getCoalescedEvents?.().length ? ev.getCoalescedEvents() : [ev]) drag.pts.push(toModel(c)); penPts = drag.pts; penBillede ||= requestAnimationFrame(() => { penBillede = 0; draw(); }); return; }
    if (drag?.moved) {
      if (drag.kind === "pan") {
        const sc = drag.vb0.w / svg.getBoundingClientRect().width;
        if (fart) { const dt = Math.max(1, ev.timeStamp - fart.t); fart = { x: ev.clientX, y: ev.clientY, t: ev.timeStamp, vx: fart.vx * 0.5 + ((ev.clientX - fart.x) / dt) * 0.5, vy: fart.vy * 0.5 + ((ev.clientY - fart.y) / dt) * 0.5 }; }
        vb = { ...drag.vb0, x: drag.vb0.x - (ev.clientX - drag.x0) * sc, y: drag.vb0.y - (ev.clientY - drag.y0) * sc };
        draw(); return;
      }
      sidstEv = ev; billede ||= requestAnimationFrame(() => { billede = 0; if (drag) flytMed(sidstEv); }); return;
    }
    if (ev.pointerType === "mouse" && !drag) flade.style.cursor = getComputedStyle(under(ev)).cursor;
    cursor = snapped(raw);
    if (tool !== "select" || drag) draw();
    else { const xy = $(".pe-xy", host); if (xy) xy.textContent = `X ${Math.round(raw[0])}  Y ${Math.round(raw[1])}`; }
  });
  // Det, der trækkes, følger med – højst én gang pr. billede. Kommer fingeren ud til kanten, ruller planen med.
  function flytMed(ev) {
      const m = get(), raw = toModel(ev), p = snapped(raw), ved = { x: ev.clientX, y: ev.clientY };
      if (drag) drag.raa = null;
      { const r = svg.getBoundingClientRect(), k = 26, sx = ev.clientX < r.left + k ? -1 : ev.clientX > r.right - k ? 1 : 0, sy = ev.clientY < r.top + k ? -1 : ev.clientY > r.bottom - k ? 1 : 0; cancelAnimationFrame(rul); rul = 0;
        if (sx || sy) rul = requestAnimationFrame(() => { rul = 0; if (!drag?.moved) return; const st = 5 * pxToMm(); vb = { ...vb, x: vb.x + sx * st, y: vb.y + sy * st }; flytMed(sidstEv); }); }
      try {
        if (drag.kind === "flere") { const f = (v) => Math.round(v / 10) * 10; let dx = f(raw[0] - drag.raw0[0]), dy = f(raw[1] - drag.raw0[1]); if (orthoOn) { if (Math.abs(dx) > 3 * Math.abs(dy)) dy = 0; else if (Math.abs(dy) > 3 * Math.abs(dx)) dx = 0; } const r = FL.flyt(m, flere, dx, dy); temp = r.m; drag.valgt = r.valgt; flash(`Flyt ${dx && dy ? `${Math.abs(dx)} × ${Math.abs(dy)}` : Math.abs(dx || dy)} mm`); }
        else if (drag.kind === "det") { const f = (v) => Math.round(v / 10) * 10, dx = f(raw[0] - drag.raw0[0]), dy = f(raw[1] - drag.raw0[1]); temp = DET.flytDetalje(m, drag.id, dx, dy); flash(`Flyt ${Math.round(Math.hypot(dx, dy))} mm`); }
        else if (drag.kind === "dgrip") { temp = DET.flytPunkt(m, drag.id, drag.i, p); const e = temp.detalje.find((q) => q.id === drag.id); if (e.k === "linje") flash(`Længde ${DET.linjeMaal(e).l} mm`); else if (e.k === "cirkel") flash(`Ø${e.r * 2} mm`); }
        else if (drag.kind === "grip") {
          const w = m.walls[drag.i], g = wallGeom(w);
          if (w.bue) {   // træk i buen: den bliver mere eller mindre buet
            const G = drag.bue || (drag.bue = BV.bueGruppe(m, w.bue.id)), z = BV.retBue(m, w.bue.id, Math.round(BV.pilGennem(G.a, G.b, raw) / 10) * 10); temp = z.m; const k = z.m.walls.findIndex((v) => v.bue?.id === w.bue.id), N = k >= 0 && BV.bueGruppe(z.m, w.bue.id); if (N?.B) flash(`Radius ${(N.B.r / 1000).toFixed(2).replace(".", ",")} m`);
          } else if (drag.which === "m") {
            let dx = p[0] - drag.raw0[0], dy = p[1] - drag.raw0[1];
            if (orthoOn) { const d = Math.round((dx * g.nx + dy * g.ny) / 10) * 10; dx = g.nx * d; dy = g.ny * d; }
            const lige = Math.min(Math.abs(w.x1 - w.x2), Math.abs(w.y1 - w.y2)) <= 5;
            if (orthoOn && lige) { const r = DR.flytVaeg(m, drag.i, [w.x1 + raw[0] - drag.raw0[0], w.y1 + raw[1] - drag.raw0[1]], { rum: false });
              if (r.fejl) { onDrag?.({ fejl: r.fejl }, { ...ved, t: r.fejl.split(" – ")[0].replace(/\.$/, ""), nej: true }); return; }
              temp = r.d ? r.m : null; drag.ny = r.i; selected = { wall: r.i }; const R = r.d ? roomsOf(r.m) : [], nr = Math.abs(w.x1 - w.x2) <= 5 ? 0 : 1, c = [(w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2], ved2 = [-1, 1].map((sg) => { const q = [...c]; q[nr] += r.d + sg * 350; return R.find((o) => (o.rects?.length ? o.rects : [o.bbox]).some((z) => q[0] >= z.x0 && q[0] <= z.x1 && q[1] >= z.y0 && q[1] <= z.y1)); }).filter(Boolean);
              onDrag?.(DYN.vaegVisning(r.m, r.i), { ...ved, t: r.d ? ved2.map((o) => `${o.name || "Rum"} ${o.area.toFixed(1).replace(".", ",")} m²`).join(" · ") || `${Math.round(Math.abs(r.d) / 10)} cm` : "Væg" }); }
            else { temp = E.moveWall(m, drag.i, dx, dy); flash(`Flyt ${Math.round(Math.hypot(dx, dy))} mm`); }
          } else {
            temp = E.moveEndpoint(m, drag.i, +drag.which, p, { orthoLock: orthoOn });
            try { flash(`Længde ${Math.round(wallGeom(temp.walls[drag.i]).len)} mm`); } catch {}
          }
        } else if (drag.kind === "open") {
          const f = DR.forhaandsvisAabning(m, drag.i, drag.j, raw); if (f.fejl) return; selected = { open: { i: drag.i, j: drag.j } };
          temp = { ...m, walls: m.walls.map((w, i) => (i === drag.i ? { ...w, openings: w.openings.map((o, j) => (j === drag.j ? f.o : o)) } : w)) }; onDrag?.(f);
        } else if (drag.kind === "label") temp = E.moveLabel(m, drag.k, p);
        else if (drag.kind === "ude") { temp = UP.flytUde(m, drag.sel, [raw[0] + drag.off[0], raw[1] + drag.off[1]]); flash("Flytter – slip for at lægge det"); }
        else if (drag.kind === "site") { temp = moveSiteElement(m, drag.id, [raw[0] + drag.off[0], raw[1] + drag.off[1]]); flash("Flytter – slip for at lægge den"); }
        else if (drag.kind === "item") { const it = m.items.find((x) => x.id === drag.id), f = DR.forhaandsvis(m, it.type, [raw[0] + drag.off[0], raw[1] + drag.off[1]], { id: drag.id }); if (!f.fejl) { temp = f.m; onDrag?.(f, { ...ved, t: f.status === "optaget" ? "Her står noget" : f.note || (f.vedVaeg ? "op ad væggen" : "") }); } }
      } catch (e) { flash(e.message); }
      if (drag?.kind === "open" || (drag?.kind === "grip" && drag.which === "m")) foelgLive(m);
      draw();
  }
  /** Zoomet langt ud dækker væggenes brede trykflader små møbler. Står fingeren inde i et møbel og ikke på selve væggen, gælder møblet. */
  function ramt(t, raw) {
    if (tool !== "select" || !t.closest?.("[data-wall],[data-op],[data-label]") || !layers.items) return t; const m = get(), wi = t.closest("[data-wall]")?.dataset.wall ?? t.closest("[data-op]")?.dataset.op.split(":")[0], w = wi != null ? m.walls[+wi] : null;
    if (w && (selected?.wall === +wi || selected?.open?.i === +wi)) return t; if (w) { const g = wallGeom(w); if (Math.abs((raw[0] - w.x1) * g.nx + (raw[1] - w.y1) * g.ny) <= (w.thickness || 300) / 2 + 20) return t; }
    const id = [...ML.synlige(m)].reverse().find((q) => { if (DR.LAG.test(q.type) || ML.laast(m, q)) return false; const b = DR.boks(q); return raw[0] > b[0] && raw[0] < b[2] && raw[1] > b[1] && raw[1] < b[3]; })?.id; return (id && svg.querySelector(`[data-item="${CSS.escape(id)}"]`)) || t;
  }
  // Dobbelttryk: zoom ind på rummet – og ud igen med det næste
  let flyvId = 0, sidsteTap = null, inde = false;
  const flyv = (til) => { cancelAnimationFrame(flyvId); const fra = { ...vb }, t0 = performance.now(); if (roligt) { vb = til; return draw(); } const sk = (nu) => { const k = Math.min(1, (nu - t0) / 260), e = 1 - (1 - k) ** 3; vb = { x: fra.x + (til.x - fra.x) * e, y: fra.y + (til.y - fra.y) * e, w: fra.w + (til.w - fra.w) * e, h: fra.h + (til.h - fra.h) * e }; draw(); flyvId = k < 1 && host.isConnected ? requestAnimationFrame(sk) : 0; }; flyvId = requestAnimationFrame(sk); };
  const zoomRum = (raw) => { const r = inde ? null : DYN.rumVed(get(), raw), nu = { ...vb }; if (r) { const hb = r.x.hi - r.x.lo, hd = r.y.hi - r.y.lo; focusBox = { minX: r.x.lo - hb * 0.12, minY: r.y.lo - hd * 0.12, w: hb * 1.24, d: hd * 1.24 }; } else focusBox = null; fit(); const til = vb; vb = nu; focusBox = null; inde = !!r; flyv(til); };
  const up = (ev) => {
    ptrs.delete(ev.pointerId); clearTimeout(holdT); clearTimeout(holdM);
    if (!drag) return;
    if (drag.moved && billede) { cancelAnimationFrame(billede); billede = 0; flytMed(ev); } cancelAnimationFrame(rul); rul = 0;
    if (drag.kind === "pinch") { if (ptrs.size === 0) drag = null; return; }
    const d = drag; drag = null; flash(""); onDrag?.(null);
    if (d.kind === "pen") {
      cancelAnimationFrame(penBillede); penBillede = 0; penPts = null;
      if (d.moved) { // forstå stregen og tegn den rigtigt; Fortryd tager det tilbage
        const g = PEN.genkend(d.pts, get(), { px: pxToMm(), skraa: !lige() }); let r = null;
        try { r = PEN.udfoer(get(), g, { vaeg: tegnVaeg, firkant: tegnRum }); } catch (e) { toast(e.message); draw(); return; }
        commit(() => r.m, r.tekst); draw(); return;
      }
    }
    if (d.holdt && !d.moved) { if (d.kind === "ramme" && !flere.size) setTool("select"); return draw(); }
    if (d.kind === "ramme" && d.fraVaelg && !d.moved && tool !== "multi") d.kind = "tap";
    if (d.kind === "flere" && d.moved) { const n = temp, v = d.valgt; temp = null; if (n && commit(() => n) && v) flere = v; draw(); return; }
    if (d.kind === "ramme" && d.moved) { const n = VA.slip(); if (d.fraVaelg && !n && !flere.size) setTool("select"); draw(); return; }
    if (d.kind === "fk" && d.moved) { if (VA.fk()?.op === "straek" && !VA.omr()) VA.slip(); draw(); return; }
    if (d.moved) {
      if (d.kind === "pan") { // planen glider lidt videre, når man slipper i fart
        if (!roligt && fart && ev.timeStamp - fart.t < 60 && Math.hypot(fart.vx, fart.vy) > 0.25) { let f = fart, t0 = performance.now(); const sk = (nu) => { const dt = Math.min(40, nu - t0); t0 = nu; const st = pxToMm(); vb = { ...vb, x: vb.x - f.vx * dt * st, y: vb.y - f.vy * dt * st }; const g = Math.exp(-dt / 160); f = { vx: f.vx * g, vy: f.vy * g }; draw(); svaev = Math.hypot(f.vx, f.vy) > 0.03 && host.isConnected ? requestAnimationFrame(sk) : 0; }; svaev = requestAnimationFrame(sk); }
        return; }
      if (temp) { const n = d.raa || temp; if (d.kind === "open") { const o = n.walls[d.i].openings[d.j]; n.walls[d.i].openings.sort((a, b) => a.pos - b.pos); selected = { open: { i: d.i, j: n.walls[d.i].openings.indexOf(o) } }; }
        if (d.kind === "grip") selected = { wall: d.ny ?? d.i }; commit(() => n); if (!glidId) draw(); } else draw();
      return;
    }
    const raw = toModel(ev), nu = performance.now(), dob = sidsteTap && nu - sidsteTap.t < 330 && Math.hypot(ev.clientX - sidsteTap.x, ev.clientY - sidsteTap.y) < 26; sidsteTap = dob ? null : { t: nu, x: ev.clientX, y: ev.clientY };
    // Panelet kan dukke op lige under fingeren: det klik, der følger efter trykket, må ikke ramme en knap i det (fx Slet)
    if (ev.pointerType !== "mouse") { const sluk = (c) => { if (c.target.closest?.(".pe-props")) { c.stopPropagation(); c.preventDefault(); } }; document.addEventListener("click", sluk, { capture: true, once: true }); setTimeout(() => document.removeEventListener("click", sluk, { capture: true }), 350); }
    if (dob && tool === "select" && !d.target.closest?.("[data-item],[data-op]")) return zoomRum(raw);
    tap({ target: d.target, mus: ev.pointerType === "mouse" }, raw);
  };
  flade.addEventListener("pointerup", up);
  flade.addEventListener("pointercancel", (ev) => { ptrs.delete(ev.pointerId); clearTimeout(holdT); clearTimeout(holdM); VA.afbryd(); cancelAnimationFrame(billede); cancelAnimationFrame(rul); cancelAnimationFrame(penBillede); billede = rul = penBillede = 0; penPts = null; drag = null; temp = null; flash(""); onDrag?.(null); draw(); });
  flade.addEventListener("pointerleave", (ev) => { if (ev.pointerType === "mouse" && !drag) { cursor = null; draw(); } });
  flade.addEventListener("dblclick", () => { start = null; chainStart = null; kaede = null; setPrompt(); draw(); });
  flade.addEventListener("wheel", (ev) => {
    ev.preventDefault();
    const [mx, my] = toModel(ev), k = Math.exp(ev.deltaY * 0.0015);
    const nw = Math.min(Math.max(vb.w * k, 1500), 250000), f = nw / vb.w;
    vb = { x: mx - (mx - vb.x) * f, y: -my - (-my - vb.y) * f, w: nw, h: vb.h * f };
    draw();
  }, { passive: false });

  // ---------------- kommandolinje ----------------
  $(".pe-cmdline", host).addEventListener("submit", (ev) => {
    ev.preventDefault();
    const text = cmd.value; cmd.value = ""; if (VA.kommando(text)) return;
    const dir = start && cursor ? [cursor[0] - start[0], cursor[1] - start[1]] : [1, 0];
    const orthoDir = start && lige() ? (Math.abs(dir[0]) >= Math.abs(dir[1]) ? [Math.sign(dir[0]) || 1, 0] : [0, Math.sign(dir[1]) || 1]) : start && cursor ? ((q) => [q[0] - start[0], q[1] - start[1]])(constrain(cursor)) : dir;
    const r = E.parseCommand(text, { start, dir: orthoDir });
    if (r.kind === "tool") return setTool(r.tool);
    if (r.kind === "undo" || r.kind === "redo" || r.kind === "fit") return act(r.kind);
    if (r.kind === "gennem") return AF.gennemgang();
    if (r.kind === "cancel") { start = null; chainStart = null; selected = null; setPrompt(); return draw(); }
    if (r.kind === "dimclear") return commit((mm) => E.removeDims(mm), "Mållinjer slettet");
    if (r.kind === "close" && tool === "area") return closeArea();
    if (r.kind === "close" && tool === "skrav") return lukSkrav();
    if (r.kind === "close" && tool === "linje" && kaede) { const e = get().detalje.find((q) => q.id === kaede); if (e) { commit((mm) => DET.forlaeng(mm, kaede, e.pts[0])); start = null; kaede = null; setPrompt(); draw(); } return; }
    if (r.kind === "close") { if (start && chainStart && (tool === "ext" || tool === "int")) placePoint(chainStart); return; }
    if (r.kind === "point") {
      if ((tool === "rect" || tool === "frekt") && start) {
        if (r.length) return placePoint([start[0] + r.length, start[1] + r.length]);           // kun ét tal → kvadrat
        if (!r.rel) return placePoint([start[0] + r.p[0], start[1] + r.p[1]]);                 // "6000,4000" = bredde,højde
      }
      if (tool === "select" || tool === "pan" || tool === "erase") setTool("ext");
      return placePoint(r.p, { praecis: true });
    }
    if (r.kind === "length" && selected?.wall != null) { const m = get(), w = m.walls[selected.wall], g = wallGeom(w); return commit((mm) => E.moveEndpoint(mm, selected.wall, 2, [w.x1 + g.ux * r.value, w.y1 + g.uy * r.value], { orthoLock: orthoOn })); }
    if (r.kind === "edit" && selected?.det) { const id = selected.det, g = (fn) => { commit(fn); draw(); };
      if (r.op === "offset") return g((mm) => { const q = DET.parallel(mm, id, r.d); selected = { det: q.id }; return q.m; }); if (r.op === "copy") return g((mm) => { const q = DET.kopierDetalje(mm, id, r.d); selected = { det: q.id }; return q.m; });
      if (r.op === "rotate") return g((mm) => DET.drejDetalje(mm, id)); if (r.op === "mirror") return g((mm) => DET.spejl(mm, id, r.axis)); if (r.op === "array") return g((mm) => DET.raekke(mm, id, r.count, r.d, 0).m); return toast("Den kommando virker ikke på det, du har valgt"); }
    if (r.kind === "edit") { if (selected?.wall == null) return toast("Vælg først en væg (tryk på den)"); return editOp(r.op, selected.wall, r); }
    if (r.kind === "move" && selected?.wall != null) { const g = wallGeom(get().walls[selected.wall]); return commit((mm) => E.moveWall(mm, selected.wall, g.nx * r.d, g.ny * r.d)); }
    if (r.kind === "set" && selected?.wall != null) { if (r.key === "len") { const w = get().walls[selected.wall], g = wallGeom(w); return commit((mm) => E.moveEndpoint(mm, selected.wall, 2, [w.x1 + g.ux * r.value, w.y1 + g.uy * r.value], { orthoLock: orthoOn })); } return commit((mm) => E.updateWall(mm, selected.wall, { thickness: r.value })); }
    if (r.kind === "vtype") { const W = selected?.wall != null ? [selected.wall] : [...flere].filter((k) => k[0] === "w").map((k) => +k.slice(1)); if (W.length) return vaelgTil(W); if (!["ext", "int", "rect"].includes(tool)) setTool("ext"); return $(".vt-tegn [data-tv]", host)?.click(); }
    if (r.kind === "error") toast(r.text);
  });
  // Tryk på et bogstav eller tal hvor som helst (uden fokus i et felt) → kommandolinjen, som i AutoCAD
  const onKey = (ev) => {
    if (!host.isConnected) return document.removeEventListener("keydown", onKey);
    if (ev.key === " " && !ev.target.closest?.("input,textarea,select,button")) { mellemrum = true; return ev.preventDefault(); }
    if (ev.target.closest?.("input,textarea,select")) { if (ev.key === "Escape") { cmd.blur(); start = null; setPrompt(); draw(); } return; }
    if (tool === "multi" && host.getBoundingClientRect().height) {
      if (VA.fk()) { if (ev.key === "Escape") { ev.preventDefault(); VA.slut(); return draw(); } if (ev.key === "Enter") { ev.preventDefault(); return VA.udfoer(); } if (/^(Delete|Backspace|Arrow)/.test(ev.key)) return; }
      if (ev.key === "Escape") { ev.preventDefault(); return setTool("select"); }
      if (flere.size && (ev.key === "Delete" || ev.key === "Backspace")) { ev.preventDefault(); return flereSlet(); }
      if (flere.size && /^Arrow/.test(ev.key)) { ev.preventDefault(); const st = ev.shiftKey ? 10 : trin; return flereSkub({ ArrowLeft: -st, ArrowRight: st }[ev.key] || 0, { ArrowUp: st, ArrowDown: -st }[ev.key] || 0); }
      if (flere.size && (ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "d") { ev.preventDefault(); return flereKopi(); }
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "a" && (tool === "select" || tool === "multi") && host.getBoundingClientRect().height) { ev.preventDefault(); setTool("multi"); flere = FL.alle(get(), "alt"); return draw(); }
    if (ev.key === "Tab" && start && layers.naeste && alleForslag().length && host.getBoundingClientRect().height) { ev.preventDefault(); return brugForslag(alleForslag()[0].id); }   // som autofuldførelse: Tab bruger forslaget, mens man tegner
    if (ev.key === "Escape") { start = null; chainStart = null; kaede = null; skPts = []; measureLine = null; selected = null; setPrompt(); draw(); return; }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z") { ev.preventDefault(); act(ev.shiftKey ? "redo" : "undo"); return; }
    if (ev.key === "F3") { ev.preventDefault(); toggle("snap"); return; }
    if (ev.key === "F8") { ev.preventDefault(); toggle("ortho"); return; }
    if ((ev.key === "r" || ev.key === "R") && !ev.ctrlKey && !ev.metaKey && (selected?.item || (tool === "komp" && komp))) {
      ev.preventDefault();
      if (selected?.item) commit((mm) => DYN.drej90(mm, selected.item).m); else { placeRot = (placeRot + 90) % 360; flash(`Drejning ${placeRot}°`); setTimeout(() => flash(""), 700); }
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "d" && selected?.item) { ev.preventDefault(); return kopier(); }
    // Piletaster skubber det valgte møbel 5 cm (med Shift 1 cm)
    if (/^Arrow/.test(ev.key) && selected?.item && host.getBoundingClientRect().height) { ev.preventDefault(); const st = ev.shiftKey ? 10 : 50, t = get().items.find((x) => x.id === selected.item); if (t) commit((mm) => IT.moveItem(mm, t.id, [t.x + ({ ArrowLeft: -st, ArrowRight: st }[ev.key] || 0), t.y + ({ ArrowUp: st, ArrowDown: -st }[ev.key] || 0)])); return; }
    if ((ev.key === "Delete" || ev.key === "Backspace") && (selected?.ting || selected?.udhus != null || selected?.site)) { ev.preventDefault(); const q = selected; selected = null; return commit((mm) => (q.site ? removeSiteById(mm, q.site) : UP.sletUde(mm, q)), "Slettet"); }
    if ((ev.key === "Delete" || ev.key === "Backspace") && selected?.item) { ev.preventDefault(); commit((mm) => IT.removeItem(mm, selected.item), "Møbel slettet"); selected = null; draw(); return; }
    if ((ev.key === "Delete" || ev.key === "Backspace") && selected) {
      ev.preventDefault();
      if (selected.det) commit((mm) => DET.sletDetalje(mm, selected.det), "Slettet");
      else if (selected.wall != null) commit((mm) => (mm.walls[selected.wall].bue ? BV.sletBue(mm, mm.walls[selected.wall].bue.id) : E.deleteWall(mm, selected.wall)), "Væg slettet");
      else if (selected.open) commit((mm) => E.removeOpening(mm, selected.open.i, selected.open.j), "Åbning fjernet");
      else if (selected.label != null) commit((mm) => E.removeLabel(mm, selected.label));
      selected = null; draw(); return;
    }
    if (ev.key.length === 1 && /[\wæøå@<,.\-+]/i.test(ev.key) && !ev.ctrlKey && !ev.metaKey && host.getBoundingClientRect().height) { const wr = $(".pe-wrap", host); if (!wr.classList.contains("cmd-on")) { wr.classList.add("cmd-on"); cmd.addEventListener("blur", () => wr.classList.remove("cmd-on"), { once: true }); } cmd.focus(); }   // er kommandolinjen skjult, vises den, mens der skrives
  };
  document.addEventListener("keydown", onKey); const opKey = (ev) => { if (!host.isConnected) return document.removeEventListener("keyup", opKey); if (ev.key === " ") mellemrum = false; }; document.addEventListener("keyup", opKey);

  VA = mountValg({ host, canvas: $(".pe-canvas", host), get, commit, draw: () => draw(), valgt: () => flere, saet: (v) => { flere = v; }, px: pxToMm, lige: () => orthoOn, toast, setTool: (t) => setTool(t), tool: () => tool, hud: (t) => flash(t), spoerg: (t) => setPrompt(t), enkelt: () => selected?.wall != null,
    /** Panelet må ikke dække det, man arbejder på: flyt planen, så midten c er midt i det, der er frit. */
    vis: (c) => { const b = $(".pe-props", host).getBoundingClientRect(), q = svg.getBoundingClientRect(); if (!b.height || b.width < q.width * 0.8) return; const px = q.top + ((-c[1] - vb.y) / vb.h) * q.height, op = q.top + 70, ned = b.top - 40; if (px < op || px > ned) flyv({ ...vb, y: vb.y + (px - (op + ned) / 2) * pxToMm() }); } });
  const lastIn = GROUPS.map((g) => g[1][0]);
  let sidstVaeg = "ext";   // skrå og buede vægge bliver samme slags som den, man sidst tegnede
  function setTool(t) {
    if (t === "item") { setTool("select"); return onMoebler?.(); }   // Møbler åbner den samme vælger som ＋ (cad-drop-ui.js)
    if (t === "ext" || t === "int") sidstVaeg = t;
    skriver()?.blur(); if (t === "komp") komp = null; const valgt = t; skraa = t === "skraa"; if (skraa) { t = sidstVaeg; toast(`Skrå ${t === "int" ? "indervæg" : "ydervæg"}: tryk start og slut. Den låser hver 15°`); }
    const foerT = tool; if (t !== "afst") AF.ryd(); tool = t; start = null; chainStart = null; measureLine = null; areaPts = []; areaDone = null; kaede = null; skPts = []; foersteDet = null; flash(""); if (tool !== "select") selected = null; VA.ryd(); if (t !== "multi" || foerT === "multi") flere = new Set(); if (t === "multi") fuld = false;
    host.querySelectorAll("[data-tool]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.tool === valgt)));
    const gi = GROUPS.findIndex((g) => g[1].includes(t)); lastIn[gi] = t;
    host.querySelectorAll(".pe-gb").forEach((x) => x.setAttribute("aria-pressed", String(+x.dataset.g === gi)));
    { const sp = host.querySelector(`.pe-gb[data-g="${gi}"] span`); if (sp) sp.textContent = t === "select" ? "Vælg" : TOOLS.find((x) => x[0] === t)[1].split(" ")[0]; }
    host.querySelectorAll(".pe-gb").forEach((x) => { if (+x.dataset.g !== gi) x.querySelector("span").textContent = GROUPS[+x.dataset.g][0]; });
    svg.dataset.tool = t; setPrompt(); draw(); if (((t === "afst") !== (foerT === "afst") || ((t === "multi") !== (foerT === "multi") && !drag)) && host.clientWidth && host.clientWidth < 700) { const nu = { ...vb }; fit(); const til = vb; vb = nu; if ((t !== "afst" && t !== "multi" && foerT !== "multi") || nu.w > til.w * 0.6) flyv(til); }
  }
  function toggle(k) {
    if ((k === "ark" && !layers.ark && !(get().site?.grundPts?.length > 2)) || (k === "photo" && !layers.photo && !(get().site?.frame || get().site?.fotoFrame))) { toast(k === "ark" ? "Tegningen har ingen grund endnu – skriv adressen først" : "Tegningen har intet luftfoto endnu – skriv adressen først"); return onAdresse?.(); }
    if (k === "snap") snapOn = !snapOn; else if (k === "ortho") orthoOn = !orthoOn; else layers[k] = !layers[k];
    const on = k === "snap" ? snapOn : k === "ortho" ? orthoOn : layers[k];
    host.querySelector(`[data-tg="${k}"]`)?.classList.toggle("on", on);
    if (k === "naeste" || k === "spor" || k === "pen" || k === "saml") { state.settings[{ naeste: "cadNaeste", spor: "cadSpor", pen: "cadPen", saml: "cadSaml" }[k]] = layers[k]; save("settings"); if (k === "naeste") { skjulte.clear(); if (layers.naeste) state.settings.cadVaner = {}; planNaeste(); } }
    if (LAGV.LAG.includes(k)) { state.settings.cadLagvisNu = null; save("settings"); visLagvis(); if (k === "items") planNaeste(); }   // selv ændret: ingen fast visning er valgt
    if (k === "ark" || k === "photo") { state.settings.cadVis = { ark: layers.ark, foto: layers.photo }; save("settings"); if (k === "ark") { focusBox = null; fit(); } }
    flash(`${({ snap: "Fang", ortho: "Lige streger", photo: "Luftfoto", ark: "Tegn på grunden", naeste: "Forslag til næste skridt", spor: "Flugt med hjørner", pen: "Pennen tegner frit", saml: "Nye vægge samler sig selv", vt: "Vægtyper", text: "Tekster", axes: "Akser", tags: "Mærker", build: "Lag og isolering", dims: "Målkæder", rooms: "Rum", items: "Møbler", grid: "Gitter" })[k] || k} ${on ? "til" : "fra"}`); setTimeout(() => flash(""), 900);
    draw();
  }
  function act(a) {
    if (a === "fit") { focusBox = null; inde = false; const nu = { ...vb }; fit(); const til = vb; vb = nu; return flyv(til); }
    if (a === "full") {
      const on = !host.classList.contains("pe-full");
      host.classList.toggle("pe-full", on); document.body.classList.toggle("pe-lock", on);
      setTimeout(() => { fit(); draw(); }, 30); return;
    }
    const m = a === "undo" ? hist.undo() : hist.redo();
    if (!m) return;
    const fra = model(); set(m); selected = null; start = null; glid(fra, m); sidste = null; aiForslag = []; planNaeste();
  }
  host.querySelectorAll("[data-tool].pe-tb").forEach((b) => (b.onclick = () => { closeFly(); setTool(b.dataset.tool); }));
  host.querySelectorAll(".pe-gb").forEach((b) => (b.onclick = () => {
    const fly = b.nextElementSibling, was = !fly.hidden, gi = +b.dataset.g; closeFly();
    if (!GROUPS[gi][1].includes(tool) && lastIn[gi] !== "item") setTool(lastIn[gi]);
    if (!was) { fly.hidden = false; b.setAttribute("aria-expanded", "true"); }
  }));
  flade.addEventListener("pointerdown", () => { closeFly(); const d = host.querySelector(".pe-show[open]"); if (d) d.open = false; }, true);
  host.querySelector("[data-done]").onclick = () => { if (tool === "skrav" && skPts.length >= 3) return lukSkrav(); if (tool === "linje" && start) { start = null; kaede = null; setPrompt(); return draw(); } setTool("select"); };
  host.querySelector(".pe-show").addEventListener("toggle", (e) => { if (e.target.open) { lagMenu(); visLagvis(); } });
  // Luk-knap i egenskabspanelet (samme sted på alle skærme)
  $(".pe-props", host).addEventListener("click", (e) => { if (e.target.closest("[data-close]")) { if (tool === "komp" || tool === "afst" || FRI[tool]) setTool("select"); else { flere.clear(); selected = null; draw(); } } });
  host.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => act(b.dataset.act)));
  host.querySelectorAll("[data-tg]").forEach((b) => (b.onclick = () => toggle(b.dataset.tg)));
  // Kommandolinjen: altid synlig på computer, slås til på mobil (sparer plads og undgår tastaturet)
  const wrap = $(".pe-wrap", host), kb = $("[data-cmdtg]", host);
  try { if (localStorage.getItem("jarvis_pe_cmd") === "1") wrap.classList.add("cmd-on"); } catch {}
  kb.classList.toggle("on", wrap.classList.contains("cmd-on"));
  kb.onclick = () => { const on = wrap.classList.toggle("cmd-on"); kb.classList.toggle("on", on); try { localStorage.setItem("jarvis_pe_cmd", on ? "1" : "0"); } catch {} if (on) $(".pe-cmd", host)?.focus(); };
  // iPad drejet, delt skærm eller sidemenu åbnet/lukket: tilpas tegningen til den nye bredde
  // (venter, til bredden er faldet til ro – sidemenuen glider ind i små trin)
  let fitted = null, settle = 0;
  new ResizeObserver(() => {
    if (!host.isConnected) return;
    draw(); clearTimeout(settle);
    settle = setTimeout(() => {
      const r = svg.getBoundingClientRect(); if (!r.width || !host.isConnected) return;
      const v = svg.viewBox.baseVal, skaev = !fitted && v?.height && Math.abs(r.width / r.height - v.width / v.height) > 0.05;   // drejet, før den første måling nåede at falde til ro
      if (skaev || (fitted && (Math.abs(r.width - fitted[0]) > 8 || Math.abs(r.height - fitted[1]) > 8))) { fit(); draw(); }
      fitted = [r.width, r.height];
    }, 140);
  }).observe(svg);

  setTool("select");
  if (state.settings.cadLagvisNu && LAGV.alle(egneVis()).some((v) => v.id === state.settings.cadLagvisNu)) brugLagvis(state.settings.cadLagvisNu, { stille: true }); else visLagvis();   // den valgte lagvisning huskes
  return {
    /** Kaldes når modellen ændres udefra (AI, demohus, JSON): bliver et fortrydeligt trin. */
    external(m) { if (m !== hist.present) hist.push(m); fit(); selected = null; temp = null; draw(); },
    /** Skift til en anden tegning (fx en anden etage): fortryd-historikken starter forfra, så man ikke kan fortryde sig over i den forrige. */
    load(m) { hist = new E.History(m); selected = null; temp = null; forslag = []; aiForslag = []; nsFokus = null; fit(); draw(); planNaeste(); },   // en anden etage: forslagene til den forrige passer ikke her
    redraw: draw, vaerktoej: setTool,
    /** Møblér tagetagen, som har skråvægge og derfor sine egne regler. */
    moeblerLoft() { commit((mm) => IT.autoFurnish(mm, detectRooms(mm)), "Møbleret. Træk møblerne på plads"); },
    fit() { fit(); draw(); },
    /** Til træk og slip udefra (cad-drop-ui.js): tegnefladen, punktet under en skærmposition (mm) og valg af et møbel. */
    surface: flade,
    pointAt(cx, cy) { const r = svg.getBoundingClientRect(); return cx < r.left || cx > r.right || cy < r.top || cy > r.bottom ? null : toModel({ clientX: cx, clientY: cy }); },
    selectItem(id) { selected = id ? { item: id } : null; draw(); },
    /** Vis en tegning, som den ville se ud (mens noget trækkes) – null rydder. Gemmer intet. */
    preview(m) { stopGlid(); temp = m || null; draw(); },
    /** Læg en ændring udefra ind som ét fortrydeligt trin – uden at zoome planen tilbage. */
    apply(m, behold = false) { if (!behold) selected = null; return commit(() => m); },
    select(v) { selected = v; draw(); },
    /** Det valgte, som chatten forstår det. */
    chatValg() { const v = selected; return v?.open ? { aabning: [v.open.i, v.open.j] } : v?.wall != null ? { vaeg: v.wall } : v?.item ? { moebel: v.item } : null; },
    valgteVaegge() { return tool === "multi" ? [...flere].filter((k) => k[0] === "w").map((k) => +k.slice(1)) : selected?.wall != null ? [selected.wall] : []; },
    /** Jarvis går planen igennem og viser rettelserne (fra tale og skrivefeltet). */
    gennemgang() { return AF.gennemgang(); }, valgt: () => noegle(selected) || null, visAfstand(k) { if (!k?.length) return; if (k.length === 2) { setTool("afst"); AF.start(k[0]); AF.til(k[1]); } draw(); },
    sat(v) { sidstSat = v; planNaeste(); },
    undo() { act("undo"); }, canUndo: () => hist.canUndo,
    screenAt(x, y) { const p = svg.createSVGPoint(); p.x = x; p.y = -y; const q = p.matrixTransform(svg.getScreenCTM()); return [q.x, q.y]; },
    /** Zoom ind på et udsnit { minX, minY, w, d } (mm) og vis en markering (funktion af skalaen → SVG) i nogle sekunder. */
    // Tegn på grunden / luftfoto til eller fra (fra "Fra adresse")
    /** Skift lagvisning udefra (fx fra Find eller tale): "alt", "myndighed", "arbejde", "indretning", "rent" eller en egen. */
    lagvis(id) { brugLagvis(id); },
    vis({ ark, foto } = {}) { if (ark != null) layers.ark = ark; if (foto != null) layers.photo = foto; for (const k of ["ark", "photo"]) host.querySelector(`[data-tg="${k}"]`)?.classList.toggle("on", !!layers[k]); focusBox = null; fit(); draw(); },
    focus(box, mark = null, ms = 7000) { focusBox = box || null; focusMark = mark; fit(); draw(); clearTimeout(flashT); flashT = setTimeout(() => { focusMark = null; focusBox = null; if (host.isConnected) draw(); }, ms); },
  };
}
