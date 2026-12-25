// Fanen Planløsning: hele nye planløsninger til huset – idé for idé, med flere varianter, før/efter-tegninger,
// 3D-forhåndsvisning (uden at røre tegningen), pris og omfang. Regnearbejdet ligger i plan-improve.js; her er kun skærmen.
import { modernScore, improvements, storeForslag, planSvg, planDiff, scopeOf, roomRects, haveside, medHaveside, HAVESIDER, GRAD, FARVER, PRISKILDER, bygSelv, afOensker, harOensker, medOensker, STD_OENSKER, planStil, medStil, STILE, VALG, DANSKE, pladsAf, klargoer, hvorforIngen } from "./plan-improve.js";
import { mesh3d } from "./cad.js";
import { CATALOG } from "./cad-items.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const dk = (v) => String(Math.round(v * 10) / 10).replace(".", ","), kr = (n) => Math.round(n).toLocaleString("da-DK");
const CSS = `
.pl-score { border: 1px solid var(--line); border-radius: 14px; margin-bottom: 14px; background: var(--panel2); }
.pl-score > summary { display: flex; align-items: center; gap: 12px; padding: 10px 12px; cursor: pointer; list-style: none; } .pl-score > summary::-webkit-details-marker { display: none; }
.pl-score .pi-ring { flex: 0 0 52px; height: 52px; } .pl-score .pi-ring b { font-size: 17px; } .pl-score .pi-ring small { display: none; }
.pl-score summary div { flex: 1; min-width: 0; } .pl-score summary b { display: block; font-size: 14.5px; } .pl-score summary small { color: var(--muted); font-size: 12.5px; } .pl-score summary i { font-style: normal; color: var(--accent); font-size: 12.5px; font-weight: 600; }
.pl-score .pi-check { margin: 0 10px 10px; }
.pl-h { margin: 0 0 4px; font-size: 19px; } .pl-sub { margin: 0 0 12px; font-size: 13.5px; line-height: 1.45; color: var(--muted); }
.pl-ideer { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; margin: 0 -2px 12px; padding: 2px; } .pl-ideer::-webkit-scrollbar { display: none; }
.pl-ideer button { flex: 0 0 auto; text-align: left; padding: 9px 13px; border-radius: 14px; border: 1px solid var(--line); background: var(--panel2); color: var(--text); font: inherit; cursor: pointer; min-width: 128px; }
.pl-ideer button b { display: block; font-size: 14px; } .pl-ideer button small { color: var(--muted); font-size: 11.5px; }
.pl-ideer button[aria-selected="true"] { border-color: var(--accent); background: rgba(64, 224, 255, .12); box-shadow: 0 0 0 1px rgba(64, 224, 255, .25); }
.pl-card { border: 1px solid var(--line); border-radius: 18px; padding: 14px; margin-bottom: 14px; background: var(--panel2); }
.pl-card h4 { margin: 0 0 2px; font-size: 18px; } .pl-card .pl-ide { margin: 0 0 10px; font-size: 13.5px; color: var(--muted); line-height: 1.4; }
.pl-var { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; margin-bottom: 10px; } .pl-var::-webkit-scrollbar { display: none; }
.pl-var button { flex: 0 0 auto; display: flex; align-items: center; gap: 7px; padding: 7px 12px 7px 7px; border-radius: 999px; border: 1px solid var(--line); background: none; color: var(--muted); font: 600 12.5px Inter, system-ui, sans-serif; cursor: pointer; }
.pl-var button span { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, .08); font-size: 12px; }
.pl-var button[aria-selected="true"] { color: var(--text); border-color: var(--accent); background: rgba(64, 224, 255, .12); } .pl-var button[aria-selected="true"] span { background: var(--accent); color: #04121a; }
.pl-fit { border-left: 3px solid var(--accent); padding: 2px 0 2px 10px; margin: 0 0 12px; } .pl-fit b { display: block; font-size: 11.5px; letter-spacing: .06em; text-transform: uppercase; color: var(--accent); margin-bottom: 2px; } .pl-fit p { margin: 0; font-size: 13.5px; line-height: 1.5; }
.pl-vis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; margin-bottom: 8px; }
.pl-vis button { padding: 9px 4px; border: 0; background: none; color: var(--muted); font: 650 13.5px Inter, system-ui, sans-serif; cursor: pointer; } .pl-vis button + button { border-left: 1px solid var(--line); }
.pl-vis button[aria-selected="true"] { background: var(--accent); color: #04121a; }
.pl-plans figure { margin: 0; padding: 6px; border-radius: 14px; background: #10151d; border: 1px solid var(--line); position: relative; cursor: pointer; }
.pl-plans figure.efter { border-color: var(--accent); } .pl-plans figcaption { position: absolute; left: 10px; top: 8px; padding: 3px 9px; border-radius: 999px; background: rgba(16, 21, 29, .85); font-size: 11px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; color: #cfd8e3; }
.pl-plans .efter figcaption { background: var(--accent); color: #04121a; } .pl-plans svg { width: 100%; }
.pl-plans[data-vis="efter"] .foer, .pl-plans[data-vis="foer"] .efter, .pl-plans[data-vis="3d"] figure { display: none; }
.pl-tip { margin: 4px 0 0; text-align: center; font-size: 11.5px; color: var(--muted); }
.pl-mark { animation: plPulse 1.6s ease-in-out infinite; } @keyframes plPulse { 50% { opacity: .45; } }
.pl-3d { display: none; position: relative; border-radius: 14px; overflow: hidden; border: 1px solid var(--line); background: linear-gradient(#1a2330, #0d1219); touch-action: none; } .pl-plans[data-vis="3d"] + .pl-3d { display: block; }
.pl-3d canvas { display: block; width: 100%; height: 320px; } .pl-3d .pl-3dbar { position: absolute; left: 8px; right: 8px; bottom: 8px; display: flex; gap: 6px; justify-content: center; flex-wrap: wrap; }
.pl-3d .pl-3dbar button { padding: 7px 13px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, .25); background: rgba(16, 21, 29, .8); color: #e9eef5; font: 600 12.5px Inter, system-ui, sans-serif; cursor: pointer; } .pl-3d .pl-3dbar button[aria-pressed="true"] { background: var(--accent); color: #04121a; border-color: var(--accent); }
.pl-3d .pl-3dmsg { padding: 40px 16px; text-align: center; color: var(--muted); font-size: 13px; }
.pl-legend { display: flex; flex-wrap: wrap; gap: 5px 12px; margin: 8px 0 12px; font-size: 11.5px; color: var(--muted); } .pl-legend span { display: inline-flex; align-items: center; gap: 5px; } .pl-legend i { width: 11px; height: 11px; border-radius: 3px; display: inline-block; border: 1px solid rgba(255, 255, 255, .25); } .pl-legend i.r { border-radius: 50%; } .pl-legend b { color: var(--text); font-weight: 650; }
.pl-pkt { margin: 0 0 12px; padding-left: 18px; display: grid; gap: 5px; font-size: 13.5px; line-height: 1.45; }
.pl-pris { border: 1px solid var(--line); border-radius: 14px; padding: 12px; margin-bottom: 12px; background: rgba(255, 255, 255, .02); }
.pl-pris header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; } .pl-pris header b { font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
.pl-grad { padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; } .pl-grad.let { background: rgba(63, 185, 80, .2); color: #5fd47a; } .pl-grad.mellem { background: rgba(227, 161, 60, .2); color: #f1cf95; } .pl-grad.stor { background: rgba(255, 93, 93, .18); color: #ff9c9c; }
.pl-kr { font-size: 22px; font-weight: 700; letter-spacing: -.02em; margin: 2px 0; font-variant-numeric: tabular-nums; } .pl-kr small { font-size: 12.5px; font-weight: 500; color: var(--muted); }
.pl-groft { margin: 0 0 8px; font-size: 12px; color: var(--muted); line-height: 1.4; }
.pl-omf { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; } .pl-omf span { padding: 4px 9px; border-radius: 8px; background: rgba(255, 255, 255, .06); font-size: 12.5px; } .pl-omf span.adv { background: rgba(255, 93, 93, .14); color: #ffb3b3; }
.pl-det { font-size: 13px; margin-top: 6px; } .pl-det summary { cursor: pointer; color: var(--accent); font-weight: 600; padding: 4px 0; }
.pl-tab { width: 100%; border-collapse: collapse; font-size: 12.5px; margin: 6px 0; } .pl-tab td, .pl-tab th { padding: 5px 4px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; } .pl-tab td:last-child, .pl-tab th:last-child { text-align: right; white-space: nowrap; } .pl-tab small { color: var(--muted); display: block; }
.pl-noter { margin: 6px 0 0; padding-left: 18px; font-size: 12.5px; color: var(--muted); display: grid; gap: 4px; line-height: 1.4; } .pl-kilder { font-size: 11.5px; color: var(--muted); margin: 8px 0 0; } .pl-kilder a { color: var(--accent); }
.pl-rum { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 14px; font-size: 12.5px; margin: 6px 0; } .pl-rum div { display: flex; justify-content: space-between; gap: 6px; border-bottom: 1px solid var(--line); padding: 3px 0; } .pl-rum .ny { color: #4ade80; font-weight: 650; } .pl-rum h5 { grid-column: span 1; margin: 0 0 2px; font-size: 11.5px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
.pl-act { display: grid; grid-template-columns: 1fr; gap: 8px; } .pl-act .btn { width: 100%; justify-content: center; } .pl-act .two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.pl-ret { border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; margin: 0 0 12px; font-size: 13px; line-height: 1.45; } .pl-ret ul { margin: 4px 0; padding-left: 18px; } .pl-ret small { color: var(--muted); }
.pl-smaa { margin-bottom: 14px; } .pl-smaa > summary { cursor: pointer; font-weight: 650; font-size: 15px; padding: 8px 0; } .pl-lille { display: flex; gap: 10px; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--line); } .pl-lille div { flex: 1; min-width: 0; } .pl-lille b { display: block; font-size: 14px; } .pl-lille small { color: var(--muted); font-size: 12.5px; line-height: 1.35; display: block; }
.pl-have { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; margin: 0 0 12px; padding: 9px 11px; border: 1px solid var(--line); border-radius: 14px; background: var(--panel2); font-size: 13px; }
.pl-have > b { font-size: 13.5px; } .pl-have .seg { display: inline-grid; grid-template-columns: repeat(4, auto); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
.pl-have .seg button { padding: 7px 12px; border: 0; background: none; color: var(--muted); font: 650 13px Inter, system-ui, sans-serif; cursor: pointer; } .pl-have .seg button + button { border-left: 1px solid var(--line); } .pl-have .seg button[aria-pressed="true"] { background: #6ee7a0; color: #04121a; }
.pl-have small { flex: 1 1 180px; color: var(--muted); font-size: 12px; line-height: 1.35; }
.pl-tjek { margin: 0 0 12px; padding: 9px 11px; border-radius: 12px; background: rgba(255, 255, 255, .04); font-size: 12.5px; line-height: 1.5; } .pl-tjek b { font-size: 13.5px; margin-right: 6px; } .pl-tjek .op { color: #5fd47a; display: inline-block; margin-right: 8px; } .pl-tjek .ned { color: #ffb3b3; display: inline-block; margin-right: 8px; }
.pl-tjek p { margin: 5px 0 0; color: var(--muted); } .pl-tjek.fald { background: rgba(227, 161, 60, .12); border: 1px solid rgba(227, 161, 60, .35); }
.pl-have + .pl-have { margin-top: -4px; } .pl-have .seg.s4 { grid-template-columns: repeat(4, auto); }
.pl-boks { border: 1px solid var(--line); border-radius: 14px; margin: 0 0 12px; background: var(--panel2); } .pl-boks > summary { cursor: pointer; padding: 10px 12px; font-weight: 650; font-size: 14px; list-style: none; display: flex; justify-content: space-between; gap: 8px; } .pl-boks > summary::-webkit-details-marker { display: none; } .pl-boks > summary i { font-style: normal; color: var(--accent); font-size: 12.5px; font-weight: 600; }
.pl-boks .ind { padding: 0 12px 12px; display: grid; gap: 9px; } .pl-felt { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 13.5px; } .pl-felt select { min-height: 40px; max-width: 58%; padding: 6px 8px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel); color: var(--text); font: inherit; }
.pl-felt input[type=checkbox] { width: 22px; height: 22px; accent-color: var(--accent); flex: 0 0 auto; } label.pl-felt { cursor: pointer; min-height: 40px; }
.pl-boks p { margin: 0; font-size: 12.5px; color: var(--muted); line-height: 1.45; } .pl-boks ul { margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.45; display: grid; gap: 4px; } .pl-boks ul small { color: var(--muted); } .pl-boks a { color: var(--accent); }
.pl-ikke { margin: 0 0 12px; padding: 9px 11px; border-radius: 12px; background: rgba(255, 93, 93, .12); border: 1px solid rgba(255, 93, 93, .35); font-size: 13px; line-height: 1.45; }
.pl-opf { margin: 0 0 12px; font-size: 13px; line-height: 1.5; } .pl-opf .op { color: #5fd47a; margin-right: 8px; display: inline-block; } .pl-opf .ned { color: #ffb3b3; margin-right: 8px; display: inline-block; }
.pl-plads { display: grid; gap: 0; font-size: 12.5px; margin: 6px 0; } .pl-plads div { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; padding: 6px 0; border-bottom: 1px solid var(--line); } .pl-plads b { font-weight: 650; } .pl-plads span { color: var(--muted); white-space: nowrap; } .pl-plads small { grid-column: 1 / -1; color: var(--muted); line-height: 1.35; } .pl-plads .smal small { color: #f1cf95; } .pl-plads .trang small { color: #ffb3b3; }
.pl-act .tre { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; } .pl-prv { margin: 0 0 12px; padding: 10px 12px; border-radius: 14px; background: rgba(110, 231, 160, .12); border: 1px solid rgba(110, 231, 160, .4); font-size: 13.5px; line-height: 1.45; } .pl-prv .row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
#plProeve { position: fixed; z-index: 40; left: 50%; transform: translateX(-50%); max-width: calc(100vw - 16px); display: flex; align-items: center; gap: 6px; padding: 6px 8px 6px 12px; border-radius: 999px; background: rgba(13, 36, 26, .96); border: 1px solid #6ee7a0; box-shadow: 0 8px 28px rgba(0, 0, 0, .45); color: #e9eef5; font: 600 12.5px Inter, system-ui, sans-serif; }
#plProeve span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; } #plProeve button { flex: 0 0 auto; min-height: 36px; padding: 0 11px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, .25); background: none; color: inherit; font: inherit; cursor: pointer; } #plProeve button.ok { background: #6ee7a0; color: #04121a; border-color: #6ee7a0; }
.pl-blink { animation: plBlink .55s ease-in-out infinite alternate; } @keyframes plBlink { from { opacity: 1; } to { opacity: .15; } }
@media (min-width: 760px) { .pl-plans { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; } .pl-plans[data-vis] figure { display: block !important; } .pl-vis { display: none; } .pl-3d { display: block; margin-top: 10px; } .pl-3d canvas { height: 420px; } .pl-tip { display: none; } .pl-act { grid-template-columns: 1.3fr 1fr; } }
@media (prefers-reduced-motion: reduce) { .pl-mark, .pl-blink { animation: none; } }`;

const st = { m: null, F: [], smaa: [], sc: null, ide: 0, vari: {}, vis: "efter", egen: null, aaben: {} };
let v3 = null;   // den ene 3D-flade, fanen bruger (telefoner har kun få)

/** Markeringer til Plan-fanen lige efter "Brug forslaget" (mm, y nedad, s = mm pr. skærmpunkt). */
export function changeMarks(d, s = 20) {
  const sw = Math.max(170, 6 * s), r = Math.max(520, 20 * s), ln = (q, c, w, dash = "") => `<line class="pl-blink" x1="${q.x1}" y1="${-q.y1}" x2="${q.x2}" y2="${-q.y2}" stroke="${c}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ""} pointer-events="none"/>`, ring = (o, c) => `<circle class="pl-blink" cx="${o.x}" cy="${-o.y}" r="${Math.max(r, o.width * 0.65)}" fill="${c}" fill-opacity=".2" stroke="${c}" stroke-width="${3 * s}" pointer-events="none"/>`;
  return d.vaek.map((q) => ln(q, "#ff5d5d", sw * 0.6, `${12 * s} ${8 * s}`)).join("") + d.nye.map((q) => ln(q, "#4ade80", sw)).join("") + d.nyeDoere.map((o) => ring(o, "#fbbf24")).join("") + [...d.nytGlas, ...d.nyeYderdoere].map((o) => ring(o, "#40c8ff")).join("");
}
const houseBox = (m) => { const xs = m.walls.flatMap((w) => [w.x1, w.x2]), ys = m.walls.flatMap((w) => [w.y1, w.y2]), x0 = Math.min(...xs), y0 = Math.min(...ys); return { minX: x0, minY: y0, w: Math.max(...xs) - x0, d: Math.max(...ys) - y0 }; };
const antal = (d) => d.vaek.length + d.nye.length + d.nyeDoere.length + d.nytGlas.length + d.nyeYderdoere.length;

function legend(d) {
  const ch = [[d.koekken ? 1 : 0, "#fb923c", "køkkenet flyttes – nyt vand og afløb", "r"], [d.nye.length, "#4ade80", "ny væg", ""], [d.vaek.length, "#ff5d5d", "væg væk", ""], [d.nyeDoere.length, "#fbbf24", d.nyeDoere.length === 1 ? "ny dør" : "nye døre", "r"], [d.nytGlas.length + d.nyeYderdoere.length, "#40c8ff", "nyt glas / dør ud", "r"]].filter((x) => x[0]);
  return `<div class="pl-legend">${ch.map(([n, c, t, k]) => `<span><i class="${k}" style="background:${c}"></i>${t.startsWith("køkkenet") ? "" : `<b>${n}</b> `}${t}</span>`).join("")}${FARVER.slice(0, 4).map((f) => `<span><i style="background:${f.farve}"></i>${f.navn}</span>`).join("")}</div>`;
}
/** Moderne-tjekket for varianten – og hvorfor, hvis den mister punkter eller ender lavere end i dag. */
function tjekHtml(sc, flest) {
  const tabt = sc.tabt || [], vundet = sc.vundet || [], fald = sc.efter < sc.foer;
  const hvorfor = tabt.length ? `${fald ? "Lavere end i dag, fordi" : "Mister point, fordi"} ${tabt.map((t) => `${t.fordi || t.navn.toLowerCase()} (${t.navn.toLowerCase()}: ${t.tekst.replace(/\.$/, "").toLowerCase()})`).join("; ")}.${flest ? " Det er prisen for flere værelser – tjekket måler moderne indretning, ikke antal rum." : ""}` : "";
  return `<div class="pl-tjek${fald ? " fald" : ""}"><b>Moderne-tjek ${sc.foer}&nbsp;→&nbsp;${sc.efter}</b> ${vundet.map((n) => `<span class="op">+ ${esc(n)}</span>`).join(" ")} ${tabt.map((t) => `<span class="ned">− ${esc(t.navn)}</span>`).join(" ")}${hvorfor ? `<p>${esc(hvorfor)}</p>` : ""}</div>`;
}
function prisHtml(o) {
  const omf = [o.vaegVaek && `${dk(o.vaegVaek)} m indervæg væk`, o.vaegNy && `${dk(o.vaegNy)} m ny indervæg`, o.doere && `${o.doere} ${o.doere === 1 ? "ny dør" : "nye døre"}`, o.lukkede && `${o.lukkede} dør${o.lukkede === 1 ? "" : "e"} lukkes`, o.glas && `${o.glas} ${o.glas === 1 ? "nyt vindue/glasdør" : "nye vinduer/glasdøre"} (${dk(o.glasM2)} m²)`, o.nyeHuller && `${o.nyeHuller} ${o.nyeHuller === 1 ? "nyt hul" : "nye huller"} i ydermur`, o.udvidede && `${o.udvidede} vindueshul${o.udvidede === 1 ? "" : "ler"} gøres større`, o.vaadrum.length ? `Vådrum bygges om: ${o.vaadrum.map((r) => `${r.navn} ${dk(r.m2)} m²`).join(", ")}` : "Vådrum røres ikke"].filter(Boolean);
  return `<section class="pl-pris"><header><b>Pris og omfang</b><span class="pl-grad ${o.grad}">${GRAD[o.grad]}</span></header>
    <div class="pl-kr">${o.hoej ? `${kr(o.lav)}–${kr(o.hoej)} kr. <small>inkl. moms</small>` : "Ingen byggearbejde"}</div>
    <p class="pl-groft">Groft overslag ud fra tegningens mål og vejledende enhedspriser – ikke et tilbud. Få mindst to tilbud, før du beslutter noget.</p>
    <div class="pl-omf">${omf.map((x) => `<span>${esc(x)}</span>`).join("")}${o.koekken ? `<span class="adv">⚠ Køkkenet flyttes ca. ${dk(o.koekken.m)} m – nyt vand, afløb og el er med i prisen</span>` : ""}${o.baerende.length ? `<span class="adv">⚠ ${o.baerende.length} væg${o.baerende.length === 1 ? "" : "stykker"} kan være bærende</span>` : ""}</div>
    <details class="pl-det"><summary>Sådan er prisen regnet</summary>
      <table class="pl-tab"><tr><th>Post</th><th>Mængde</th><th>Kr.</th></tr>${o.poster.map((p) => `<tr><td>${esc(p.post)}${p.kunHvis ? " <small>kun i den høje pris</small>" : ""}<small>${esc(p.kilde)}</small></td><td>${dk(p.maengde)} ${p.enhed}</td><td>${kr(p.lav)}–${kr(p.hoej)}</td></tr>`).join("")}
      <tr><td>Uforudset</td><td>10–15 %</td><td></td></tr></table>
      <ul class="pl-noter">${o.noter.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
      <p class="pl-kilder">Kilder: ${PRISKILDER.map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(t)}</a>`).join(" · ")} · appens egne materialepriser. Poster mærket “skøn” har ingen sikker kilde.</p></details></section>`;
}
/** Hvor meget plads er der i forslaget: rummenes indvendige mål og det trangeste sted omkring møblerne. */
function pladsHtml(v) {
  let p; try { p = pladsAf(v.m); } catch { return ""; } if (!p.rum.length) return ""; const m1 = (mm) => (mm / 1000).toFixed(1).replace(".", ",");
  return `<details class="pl-det"><summary>Hvor meget plads er der? ${p.smalle ? `(${p.smalle} ${p.smalle === 1 ? "smalt sted" : "smalle steder"})` : "(god plads)"}</summary><div class="pl-plads">${[...p.rum].sort((a, b) => b.m2 - a.m2).map((r) => `<div class="${r.status}"><b>${esc(r.navn)}</b><span>${r.b ? `${m1(r.b)} × ${m1(r.d)} m · ` : "vinklet · "}${dk(r.m2)} m²</span>${r.tekst && r.status !== "tom" ? `<small>${esc(r.tekst)}</small>` : ""}</div>`).join("")}</div>
    <p class="pl-groft">Målene er indvendige og afrundede. Røde og gule mållinjer på tegningen viser, hvor der er smalt. Sæt forslaget ind i 3D for at gå rundt og måle selv.</p></details>`;
}
function rumHtml(v) {
  const col = (l, title) => `<div style="display:block;border:0;padding:0"><h5>${title}</h5>${l.map((r) => `<div${r.ny ? ' class="ny"' : ""}><span>${esc(r.navn)}</span><span>${dk(r.m2)} m²</span></div>`).join("")}</div>`, ord = (l) => [...l].sort((p, q) => q.m2 - p.m2);
  return `<details class="pl-det"><summary>Rummene før og efter</summary><div class="pl-rum">${col(ord(v.foer), "I dag")}${col(ord(v.rum), "Forslaget")}</div></details>`;
}

// ---------------- Prøv forslaget i den rigtige tegning (Plan og 3D) – og gå tilbage til huset, som det var ----------------
const FOER = "jarvis_plan_foer"; let foer = null, barT = 0, barApi = null;
const hentFoer = () => { if (foer) return foer; try { const j = JSON.parse(localStorage.getItem(FOER) || "null"); if (j?.walls?.length) foer = j; } catch {} return foer; };
const glemFoer = () => { foer = null; try { localStorage.removeItem(FOER); } catch {} };
const udenFlag = (m) => { const n = { ...m, meta: { ...(m.meta || {}) } }; delete n.meta.planProeve; return n; };
/** I 3D tages taget af, så man ser ned i rummene (kan slås til igen under Vis). */
const tagAf = () => setTimeout(() => { try { document.querySelector('.v3d-laymenu [data-v="roof"][aria-pressed="true"]')?.click(); } catch {} }, 500);
function fjernBar() { clearInterval(barT); barT = 0; document.getElementById("plProeve")?.remove(); }
/** Den lille bjælke, der følger med rundt i Plan og 3D, mens et forslag prøves. */
function visBar(navn, api) {
  barApi = api; let bar = document.getElementById("plProeve");
  if (!bar) { bar = document.createElement("div"); bar.id = "plProeve"; bar.setAttribute("role", "status"); document.body.appendChild(bar); }
  bar.innerHTML = `<span>Prøver: ${esc(navn)}</span><button type="button" data-b="plan">Plan</button><button type="button" data-b="3d">3D</button><button type="button" data-b="tilbage">Tilbage</button><button type="button" class="ok" data-b="behold">Behold</button>`;
  bar.querySelector('[data-b="plan"]').onclick = () => barApi.setPane("plan"); bar.querySelector('[data-b="3d"]').onclick = () => { barApi.setPane("3d"); tagAf(); };
  bar.querySelector('[data-b="tilbage"]').onclick = () => tilbage(barApi); bar.querySelector('[data-b="behold"]').onclick = () => behold(barApi);
  const place = () => { const b = document.getElementById("plProeve"); if (!b) return clearInterval(barT); const hostEl = document.querySelector(".ws-host"); if (!hostEl || !hostEl.getBoundingClientRect().height) return fjernBar();   // Tegning er lukket
    const m = barApi.getModel?.(); if (m && !m.meta?.planProeve) return fjernBar();                                                                                        // fortrudt eller erstattet et andet sted
    const bund = [".ws-top", ".ws-modes", ".ws-sub"].map((q) => document.querySelector(q)).filter((e) => e && e.getBoundingClientRect().height).reduce((y, e) => Math.max(y, e.getBoundingClientRect().bottom), 0); b.style.top = Math.round(bund + 8) + "px"; };
  place(); clearInterval(barT); barT = setInterval(place, 700);
}
function tilbage(api) { const f = hentFoer(); fjernBar(); if (!f) { api.toast("Huset fra før kunne ikke findes – brug ↶ Fortryd i Plan."); return; } api.setModel(f); glemFoer(); api.refresh(); api.setPane("forbedr"); api.toast("Du er tilbage ved dit hus, som det var."); }
function behold(api) { const m = api.getModel?.(); fjernBar(); glemFoer(); if (m?.meta?.planProeve) { api.setModel(udenFlag(m)); api.refresh(); } api.toast("✓ Forslaget er nu din tegning. Fortryd med ↶."); }

/** Tegn fanen. api: { setModel, refresh, setPane, toast, focusPlan(box, markFn), ask(), talk(), threeUrl }. */
export function renderImprove(host, m, api) {
  if (!host) return;
  if (!document.getElementById("plCss")) { const s = document.createElement("style"); s.id = "plCss"; s.textContent = CSS; document.head.appendChild(s); }
  stop3d();
  // Prøves et forslag i tegningen lige nu, regnes forslagene stadig ud fra huset, som det var
  const prv = m?.meta?.planProeve || null, live = m; if (prv) { const f = hentFoer(); if (f) m = f; visBar(prv, api); } else if (document.getElementById("plProeve")) fjernBar();
  if (!m?.walls?.length) { host.innerHTML = `<div class="empty">Tegn eller hent et hus først – så foreslår Jarvis nye planløsninger.</div>`; return; }
  if (st.m !== m) { st.m = m; st.vari = {}; st.vis = "efter"; try { st.hv = haveside(klargoer(m).m); } catch { st.hv = {}; } try { st.sc = modernScore(m); } catch { st.sc = { score: 0, punkter: [] }; } try { st.F = storeForslag(m); } catch (e) { console.warn("planløsning", e); st.F = []; } try { st.smaa = improvements(m); } catch { st.smaa = []; } try { st.stil = planStil(m); } catch { st.stil = { id: null }; }
    // Dit eget forslag følger med, når tegningen kun har fået nyt valg (haveside, stil, ønsker)
    const key = m.walls.length + "|" + (m.labels || []).map((l) => l.text).join(); if (key !== st.key) st.egen = null; st.key = key;
    if (st.egen) { try { const r = bygSelv(m, st.egen.valg); st.egen = r.v ? { ...r, valg: st.egen.valg } : null; } catch { st.egen = null; } }
    const o = m.meta?.planOensker; st.oensk = harOensker(o) ? { ...STD_OENSKER, ...o } : null; st.match = st.oensk ? afOensker(st.F, st.oensk).slice(0, 6) : [];
    if (st.ide >= st.F.length + 2) st.ide = 0; }
  // Fanerne: dine ønsker først (hvis du har sat nogen), så idéerne, og til sidst dit eget forslag
  const hv = st.hv || {}, stil = st.stil || {}, sc = st.sc, smaa = st.smaa, F = [];
  if (st.oensk && st.match.length) F.push({ id: "oensker", titel: "Dine ønsker", ide: `De forslag, der passer bedst til det, du har valgt${st.match.some((x) => x.alle) ? "" : " – ingen opfylder det hele"}.`, varianter: st.match.map((x) => ({ ...x.v, navn: `${x.ide.titel}: ${x.v.navn}`, opf: x })) });
  F.push(...st.F); if (st.egen?.v) F.push({ id: "egen", titel: "Dit eget", ide: "Sat sammen af dine egne valg under “Ret forslaget”.", varianter: [st.egen.v] });
  if (st.ide >= F.length) st.ide = 0;
  const I = F[st.ide], vi = I ? Math.min(st.vari[I.id] || 0, I.varianter.length - 1) : 0, v = I?.varianter[vi];
  /** Sæt forslaget ind i den rigtige tegning og vis det i Plan (2D) eller 3D. Huset fra før gemmes, så man kan gå tilbage. */
  const proev = (mm, titel, d, pane) => { if (!hentFoer() || !prv) { foer = m; try { localStorage.setItem(FOER, JSON.stringify(m)); } catch {} }
    api.setModel({ ...mm, meta: { ...(mm.meta || {}), planProeve: titel } }); api.refresh(); api.setPane(pane); visBar(titel, api); if (pane === "3d") tagAf();
    if (pane === "plan") { try { api.focusPlan?.(houseBox(mm), (s) => changeMarks(d, s)); } catch (e) { console.warn(e); } }
    api.toast(pane === "3d" ? `${titel} står nu i 3D uden tag – drej huset, eller tryk “Gå ind” og “Mål”. “Tilbage” øverst giver dig dit hus igen.` : `${titel} er sat ind i Plan med møbler og mål. “Tilbage” øverst giver dig dit hus igen.`); };
  const use = (mm, titel, d) => { fjernBar(); glemFoer(); api.setModel(mm); api.refresh(); api.setPane("plan"); const n = antal(d); try { api.focusPlan?.(houseBox(mm), (s) => changeMarks(d, s)); } catch (e) { console.warn(e); } api.toast(`✓ ${titel} er tegnet ind${n ? ` – ${n} ændringer blinker på planen` : ""}. Fortryd med ↶.`); };
  host.innerHTML = `<div class="plw">
  <details class="pl-score"><summary><div class="pi-ring" style="--p:${sc.score}"><b>${sc.score}</b><small>af 100</small></div><div><b>Moderne-tjek: ${sc.score} af 100</b><small>${sc.punkter.filter((p) => p.ok).length} af ${sc.punkter.length} punkter er opfyldt i dag</small></div><i>Se punkter</i></summary>
    <ul class="pi-check">${sc.punkter.map((p) => `<li class="${p.ok ? "ok" : "no"}"><i>${p.ok ? "✓" : "✕"}</i><div><b>${esc(p.navn)}</b><small>${esc(p.tekst)}</small></div></li>`).join("")}</ul></details>
  ${prv ? `<div class="pl-prv"><b>Du prøver “${esc(prv)}” i tegningen.</b> Plan og 3D viser forslaget med møbler og mål. Forslagene herunder er stadig regnet ud fra dit hus, som det var.<div class="row"><button class="btn" type="button" data-pl-prv="plan">Se i Plan</button><button class="btn" type="button" data-pl-prv="3d">Se i 3D</button><button class="btn" type="button" data-pl-prv="tilbage">Tilbage til mit hus</button><button class="btn primary" type="button" data-pl-prv="behold">Behold forslaget</button></div></div>` : ""}
  ${I ? `<h3 class="pl-h">Nye planløsninger til dit hus</h3><p class="pl-sub">${st.F.length} idéer og ${st.F.reduce((n, x) => n + x.varianter.length, 0)} forslag, der er tydeligt forskellige. Bad og wc bliver, hvor de er. Vægge må stå nye steder, og nogle varianter flytter køkkenet eller sætter et nyt vindue i ydervæggen – det står på varianten og er med i prisen.</p>
  ${(() => { let n = []; try { n = klargoer(m).noter; } catch {} return n.length ? `<div class="pl-ret"><b>Regnet ud fra din tegning med små rettelser</b><ul>${n.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><small>Din egen tegning er ikke ændret.</small></div>` : ""; })()}
  <div class="pl-have" role="group" aria-label="Havesiden"><b>Haven ligger mod</b><span class="seg">${HAVESIDER.map(([k, t]) => `<button type="button" data-pl-have="${k}" aria-pressed="${hv.side === k}">${t}</button>`).join("")}</span><small>${hv.kilde === "valgt" ? "Valgt af dig. Terrassedør og opholdsrum lægges mod haven." : hv.kilde === "grund" ? "Gættet ud fra grunden (siden med mest grund). Ret den, hvis det er forkert." : hv.side ? "Gættet ud fra de største vinduer. Vælg den rigtige side, så retter forslagene sig efter den." : "Vælg siden, så lægger forslagene terrassedør og opholdsrum mod haven."} Nord er op på tegningen.</small></div>
  <div class="pl-have" role="group" aria-label="Stil"><b>Din stil</b><span class="seg s4">${Object.entries(STILE).map(([k, x]) => `<button type="button" data-pl-stil="${k}" aria-pressed="${stil.id === k}">${x.navn}</button>`).join("")}<button type="button" data-pl-stil="" aria-pressed="${!stil.id}">Ingen</button></span><small>${stil.id ? `${esc(STILE[stil.id].tekst)} ${stil.kilde === "indretning" ? "Taget fra din stil under Design → Indretning." : stil.kilde === "design" ? "Gættet ud fra husets design – ret den, hvis det er forkert." : ""} De forslag, der passer bedst, står først.` : "Vælg en stil, så står de forslag, der passer bedst til den, først – og hvert forslag siger hvorfor."}</small></div>
  <details class="pl-boks" data-boks="oensk"${st.aaben.oensk ? " open" : ""}><summary>Dine ønsker <i>${st.oensk ? "Ret" : "Vælg selv"}</i></summary><div class="ind">
    <div class="pl-felt"><span>Værelser (mindst)</span><select data-pl-o="vaer">${[[0, "Ligegyldigt"], [2, "2"], [3, "3"], [4, "4"], [5, "5"]].map(([k, t]) => `<option value="${k}"${(st.oensk?.vaer || 0) === k ? " selected" : ""}>${t}</option>`).join("")}</select></div>
    ${[["kontor", "Kontor med dør"], ["bad2", "To bade"], ["suite", "Soveværelse med eget bad"]].map(([k, t]) => `<label class="pl-felt"><span>${t}</span><input type="checkbox" data-pl-o="${k}"${st.oensk?.[k] ? " checked" : ""}></label>`).join("")}
    <div class="pl-felt"><span>Køkkenet</span><select data-pl-o="koekken">${[["lige", "Må gerne flyttes"], ["bliv", "Skal blive, hvor det er"], ["flyt", "Skal flyttes"]].map(([k, t]) => `<option value="${k}"${(st.oensk?.koekken || "lige") === k ? " selected" : ""}>${t}</option>`).join("")}</select></div>
    <div class="pl-felt"><span>Højst (den høje pris)</span><select data-pl-o="maxPris">${[[0, "Ingen grænse"], [200000, "200.000 kr."], [350000, "350.000 kr."], [500000, "500.000 kr."], [750000, "750.000 kr."], [1000000, "1 mio. kr."]].map(([k, t]) => `<option value="${k}"${(st.oensk?.maxPris || 0) === k ? " selected" : ""}>${t}</option>`).join("")}</select></div>
    <p>${st.oensk ? (st.match.length ? `${st.match.filter((x) => x.alle).length} forslag opfylder det hele. De bedste står under fanen “Dine ønsker”.` : "Ingen forslag at vise.") : "Vælg, hvad forslaget skal kunne – så samles de forslag, der passer bedst, i en fane for sig."}</p></div></details>
  <details class="pl-boks" data-boks="dansk"${st.aaben.dansk ? " open" : ""}><summary>Det gør danske husejere typisk <i>Se</i></summary><div class="ind"><ul>${DANSKE.punkter.map(([a, b]) => `<li>${esc(a)} <small>→ ${esc(b)}</small></li>`).join("")}</ul><p>Kilder: ${DANSKE.kilder.map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(t)}</a>`).join(" · ")}. Bolius nævner også at nedlægge gang, vindfang eller bryggers og lægge bad og gæstetoilet sammen – det kan fanen ikke endnu.</p></div></details>
  <div class="pl-ideer" role="tablist">${F.map((x, i) => `<button type="button" role="tab" data-pl-ide="${i}" aria-selected="${i === st.ide}"><b>${esc(x.titel)}</b><small>${x.varianter.length} variant${x.varianter.length === 1 ? "" : "er"}</small></button>`).join("")}</div>
  <article class="pl-card" data-pl-id="${v.id}">
    <h4>${esc(I.titel)}</h4><p class="pl-ide">${esc(I.ide)}</p>
    <div class="pl-var" role="tablist" aria-label="Varianter">${I.varianter.map((x, i) => `<button type="button" role="tab" data-pl-var="${i}" aria-selected="${i === vi}"><span>${i + 1}</span>${esc(x.navn)}</button>`).join("")}</div>
    ${v.opf ? `<div class="pl-opf">${v.opf.opfyldt.map((x) => `<span class="op">✓ ${esc(x)}</span>`).join(" ")} ${v.opf.mangler.map((x) => `<span class="ned">✕ ${esc(x)}</span>`).join(" ")}</div>` : ""}
    ${I.id === "egen" && st.egen.ikke.length ? `<div class="pl-ikke"><b>Kunne ikke lade sig gøre i dette hus:</b> ${esc(st.egen.ikke.join("; "))}.</div>` : ""}
    <div class="pl-fit"><b>Derfor passer det til dit hus</b><p>${esc(v.passer)}</p></div>
    <div class="pl-vis" role="tablist" aria-label="Visning">${[["foer", "I dag"], ["efter", "Forslaget"], ["3d", "3D"]].map(([k, t]) => `<button type="button" role="tab" data-pl-vis="${k}" aria-selected="${st.vis === k}">${t}</button>`).join("")}</div>
    <div class="pl-plans" data-vis="${st.vis}"><figure class="foer" data-pl-flip="efter">${planSvg(m, { diff: v.diff, side: "foer", have: hv.side })}<figcaption>I dag</figcaption></figure><figure class="efter" data-pl-flip="foer">${planSvg(v.m, { diff: v.diff, have: hv.side, plads: true })}<figcaption>Forslaget</figcaption></figure></div>
    <div class="pl-3d"><div class="pl-3dmsg">Henter 3D …</div></div>
    <p class="pl-tip">Tryk på tegningen for at skifte mellem i dag og forslaget</p>
    ${legend(v.diff)}
    <ul class="pl-pkt">${v.punkter.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
    ${v.stil?.id ? `<div class="pl-tjek"><b>${esc(STILE[v.stil.id].navn)} stil ${v.stil.point}&nbsp;af&nbsp;5</b> ${v.stil.fordi.map((x) => `<span class="op">+ ${esc(x)}</span>`).join(" ")} ${v.stil.imod.map((x) => `<span class="ned">− ${esc(x)}</span>`).join(" ")}</div>` : ""}
    ${tjekHtml(v.score, I.id === "flest")}
    ${v.valg ? `<details class="pl-boks" data-boks="ret"${st.aaben.ret ? " open" : ""}><summary>Ret forslaget <i>Slå greb til og fra</i></summary><div class="ind">
      ${VALG.filter((x) => !x.kun || x.kun(v.valg)).map((x) => x.type === "ja" ? `<label class="pl-felt"><span>${esc(x.navn)}</span><input type="checkbox" data-pl-valg="${x.id}"${v.valg[x.id] ? " checked" : ""}></label>` : `<div class="pl-felt"><span>${esc(x.navn)}</span><select data-pl-valg="${x.id}">${x.muligheder.map(([k, t]) => `<option value="${k}"${String(v.valg[x.id] || "") === k ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></div>`).join("")}
      <p>Hver ændring bygger huset om med det samme og lægger resultatet i fanen “Dit eget”. Bad og wc flyttes ikke. Vil du rykke en bestemt væg, så brug forslaget og ret i Plan – eller sig det til Jarvis.</p></div></details>` : ""}
    ${pladsHtml(v)}
    ${rumHtml(v)}
    ${prisHtml(v.omfang)}
    <div class="pl-act"><div class="tre"><button class="btn primary" type="button" id="plPlan">Sæt ind i Plan (2D)</button><button class="btn primary" type="button" id="plTre">Sæt ind i 3D</button></div><div class="two"><button class="btn" type="button" id="plUse">Brug forslaget</button><button class="btn" type="button" id="plHolo">◈ Hologram</button></div></div>
    <p class="pl-tip" style="display:block">“Sæt ind” viser forslaget i den rigtige tegning med møbler, så du kan gå rundt og måle – og du kan altid gå tilbage til dit hus.</p>
  </article>` : `<div class="card"><h3 style="margin-top:0">Ingen hele planløsninger til dette hus</h3><p class="muted">${esc((() => { try { return hvorforIngen(m); } catch { return "Jarvis kunne ikke læse tegningen."; } })())}</p></div>`}
  ${smaa.length ? `<details class="pl-smaa"${I ? "" : " open"}><summary>Enkelte små greb (${smaa.length})</summary>${smaa.map((p, i) => `<div class="pl-lille"><div><b>${esc(p.titel)}</b><small>${esc(p.hvorfor)}</small></div><button class="btn" type="button" data-pl-lille="${i}">Brug</button></div>`).join("")}</details>` : ""}
  <div class="card pi-ask"><h4>Har du selv en idé?</h4><p class="muted">Skriv eller sig den, så tegner Jarvis den ind – fx “gør badet 3 meter bredt”, “del stuen” eller “fjern væggen mellem køkken og stue”.</p><div class="row"><button class="btn" type="button" id="piAsk">✦ Skriv en ændring</button><button class="btn" type="button" id="piTalk">🎙 Sig det</button></div></div></div>`;
  const q = (s) => host.querySelector(s), again = () => renderImprove(host, m, api);
  host.querySelectorAll("[data-pl-ide]").forEach((b) => (b.onclick = () => { st.ide = +b.dataset.plIde; again(); }));
  host.querySelectorAll("[data-pl-have]").forEach((b) => (b.onclick = () => { if (b.getAttribute("aria-pressed") === "true" && hv.kilde === "valgt") return; const mm = medHaveside(m, b.dataset.plHave); api.setModel(mm); api.toast(`Haven ligger mod ${b.textContent.toLowerCase()} – forslagene er regnet om.`); api.refresh(); }));
  host.querySelectorAll("[data-pl-prv]").forEach((b) => (b.onclick = () => { const k = b.dataset.plPrv; if (k === "tilbage") tilbage(api); else if (k === "behold") behold(api); else { api.setPane(k); if (k === "3d") tagAf(); } }));
  const gem = (mm, tekst) => { api.setModel(mm); api.toast(tekst); api.refresh(); };
  host.querySelectorAll("details[data-boks]").forEach((d) => (d.ontoggle = () => { st.aaben[d.dataset.boks] = d.open; }));
  host.querySelectorAll("[data-pl-stil]").forEach((b) => (b.onclick = () => { if (b.getAttribute("aria-pressed") === "true" && stil.kilde === "valgt") return; st.ide = 0; gem(medStil(m, b.dataset.plStil), b.dataset.plStil ? `${b.textContent} stil – de forslag, der passer bedst, står først.` : "Ingen stil valgt."); }));
  host.querySelectorAll("[data-pl-o]").forEach((el) => (el.onchange = () => { const o = { ...STD_OENSKER, ...(st.oensk || {}) }, k = el.dataset.plO; o[k] = el.type === "checkbox" ? el.checked : k === "koekken" ? el.value : +el.value; st.aaben.oensk = true; st.ide = 0; gem(medOensker(m, o), harOensker(o) ? "Dine ønsker er gemt – de bedste forslag står først." : "Ønskerne er nulstillet."); }));
  host.querySelectorAll("[data-pl-valg]").forEach((el) => (el.onchange = () => { const valg = { ...v.valg, [el.dataset.plValg]: el.type === "checkbox" ? el.checked : el.value }; let r; try { r = bygSelv(m, valg); } catch (e) { r = { v: null, ikke: [e.message] }; }
    st.aaben.ret = true; if (!r.v) { api.toast("⚠️ " + r.ikke[r.ikke.length - 1]); el.type === "checkbox" ? (el.checked = !el.checked) : (el.value = String(v.valg[el.dataset.plValg] || "")); return; }
    st.egen = { ...r, valg }; st.ide = F.findIndex((x) => x.id === "egen"); if (st.ide < 0) st.ide = F.length; st.vari.egen = 0; again(); if (r.ikke.length) api.toast("Bygget om – men ikke alt kunne lade sig gøre. Se øverst på kortet."); }));
  host.querySelectorAll("[data-pl-var]").forEach((b) => (b.onclick = () => { st.vari[I.id] = +b.dataset.plVar; again(); }));
  const setVis = (k) => { st.vis = k; q(".pl-plans").dataset.vis = k; host.querySelectorAll("[data-pl-vis]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.plVis === k))); q(".pl-tip").hidden = k === "3d"; if (k === "3d") start3d(q(".pl-3d"), m, v, api); else if (!wide()) stop3d(); };
  const wide = () => matchMedia("(min-width: 760px)").matches;
  host.querySelectorAll("[data-pl-vis]").forEach((b) => (b.onclick = () => setVis(b.dataset.plVis)));
  host.querySelectorAll("[data-pl-flip]").forEach((f) => (f.onclick = () => { if (!wide()) setVis(f.dataset.plFlip); }));
  host.querySelectorAll("[data-pl-lille]").forEach((b) => (b.onclick = () => { const p = smaa[+b.dataset.plLille]; if (p) use(p.m, p.titel, planDiff(m, p.m)); }));
  if (v) {
    q("#plUse").onclick = () => use(v.m, `${I.titel} (${v.navn})`, v.diff);
    q("#plPlan").onclick = () => proev(v.m, `${I.titel} – ${v.navn}`, v.diff, "plan"); q("#plTre").onclick = () => proev(v.m, `${I.titel} – ${v.navn}`, v.diff, "3d");
    q("#plHolo").onclick = () => import("./holo-cad.js").then((Hc) => Hc.openHologram({ model: m, compare: { m: v.m, titel: `${I.titel} – ${v.navn}`, onUse: (mm) => use(mm, I.titel, planDiff(m, mm)) } })).catch((e) => api.toast("⚠️ Hologrammet kunne ikke åbnes: " + e.message));
    if (st.vis === "3d" || wide()) start3d(q(".pl-3d"), m, v, api);
  }
  if (q("#piAsk")) { q("#piAsk").onclick = () => api.ask?.(); q("#piTalk").onclick = () => api.talk?.(); }
}

// ---------------- 3D-forhåndsvisning: hele huset uden tag, så man ser ned i rummene. Tegningen røres ikke. ----------------
const FLOOR = { live: 0xcbb489, bed: 0x9fb0d4, wet: 0x6fa3dc, hall: 0xb9bcc2, out: 0x9fc4a8, store: 0xb79ad6, other: 0xc4c4c4 };
function stop3d() { if (!v3) return; cancelAnimationFrame(v3.raf); v3.off?.abort(); try { v3.renderer.dispose(); v3.renderer.forceContextLoss?.(); } catch {} v3 = null; }
async function start3d(box, m0, v, api) {
  stop3d(); if (!box) return; let THREE;
  try { THREE = await import(api.threeUrl || "./vendor/three.module.min.js"); } catch { box.innerHTML = `<div class="pl-3dmsg">3D kan ikke hentes lige nu.</div>`; return; }
  if (!box.isConnected) return;
  let renderer; try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch { box.innerHTML = `<div class="pl-3dmsg">3D kan ikke vises på denne enhed – brug tegningerne ovenfor.</div>`; return; }
  box.innerHTML = `<div class="pl-3dbar"><button type="button" data-s="foer" aria-pressed="false">I dag</button><button type="button" data-s="efter" aria-pressed="true">Forslaget</button><button type="button" data-tag aria-pressed="false">Tag</button></div>`;
  const cv = renderer.domElement; box.prepend(cv); renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(36, 1, 100, 400000), off = new AbortController(), on = { signal: off.signal };
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.15)); const sun = new THREE.DirectionalLight(0xfff2dd, 1.5); sun.position.set(-9000, 16000, 7000); scene.add(sun);
  const geomOf = (mesh, group) => { const pos = []; for (const fi of mesh.groups[group] || []) { const p = mesh.faces[fi].v.map((i) => mesh.vertices[i]), tri = (a, c, d) => { for (const t of [a, c, d]) pos.push(t[0], t[2], -t[1]); }; tri(p[0], p[1], p[2]); if (p.length === 4 && p[2] !== p[3]) tri(p[0], p[2], p[3]); } const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g; };
  const mat = (color, o = {}) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, ...o });
  const build = (m, d, side) => { const g = new THREE.Group(), H = m.wallHeight || 2500, ext = m.walls.filter((w) => w.type !== "int"), int = m.walls.filter((w) => w.type === "int"), flat = { type: "flat", overhang: 0 };
    try { g.add(new THREE.Mesh(geomOf(mesh3d({ ...m, walls: ext, slab: false, roof: flat, floors: 1, levels: undefined }), "wall"), mat(0xe9e4da))); if (int.length) g.add(new THREE.Mesh(geomOf(mesh3d({ ...m, walls: int, slab: false, roof: flat, floors: 1, levels: undefined }), "wall"), mat(0xf7f5f1))); } catch (e) { console.warn("3d-vægge", e); }
    try { const roof = new THREE.Mesh(geomOf(mesh3d({ ...m, floors: 1, levels: undefined }), "roof"), mat(0x5a524e, { transparent: true, opacity: 0.92 })); roof.name = "tag"; roof.visible = false; g.add(roof); } catch {}
    for (const r of roomRects(m)) for (const c of r.rects) { const f = new THREE.Mesh(new THREE.PlaneGeometry(c.x1 - c.x0, c.y1 - c.y0), mat(FLOOR[r.kind] || FLOOR.other)); f.rotation.x = -Math.PI / 2; f.position.set((c.x0 + c.x1) / 2, 8, -(c.y0 + c.y1) / 2); g.add(f); }
    for (const t of m.items || []) { const c = CATALOG[t.type]; if (!c || t.type === "loftslem") continue; const b = new THREE.Mesh(new THREE.BoxGeometry(t.w || c.w, c.h, t.d || c.d), mat(c.color)); b.position.set(t.x, c.h / 2 + 10, -t.y); b.rotation.y = ((t.rot || 0) * Math.PI) / 180; g.add(b); }
    // Ændringerne lyser: nye vægge grønne i forslaget, vægge der forsvinder røde i huset i dag
    for (const q of side === "efter" ? d.nye : d.vaek) { const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1), b = new THREE.Mesh(new THREE.BoxGeometry(q.x1 === q.x2 ? 190 : L, H + 60, q.x1 === q.x2 ? L : 190), new THREE.MeshBasicMaterial({ color: side === "efter" ? 0x4ade80 : 0xff5d5d, transparent: true, opacity: 0.6 })); b.position.set((q.x1 + q.x2) / 2, H / 2, -(q.y1 + q.y2) / 2); g.add(b); }
    return g; };
  const G = { foer: build(m0, v.diff, "foer"), efter: build(v.m, v.diff, "efter") }; G.foer.visible = false; scene.add(G.foer, G.efter);
  const hb = houseBox(v.m), cx = hb.minX + hb.w / 2, cz = -(hb.minY + hb.d / 2), R = Math.max(hb.w, hb.d);
  const S = { az: -0.55, el: 0.95, dist: R * 1.75, drag: null, auto: true, raf: 0 };
  const size = () => { const w = box.clientWidth || 340, h = cv.clientHeight || 320; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  const frame = () => { if (!box.isConnected) return stop3d(); if (S.auto) S.az += 0.0028; cam.position.set(cx + S.dist * Math.cos(S.el) * Math.sin(S.az), S.dist * Math.sin(S.el), cz + S.dist * Math.cos(S.el) * Math.cos(S.az)); cam.lookAt(cx, 600, cz); renderer.render(scene, cam); v3.raf = requestAnimationFrame(frame); };
  cv.addEventListener("pointerdown", (e) => { S.drag = [e.clientX, e.clientY]; S.auto = false; cv.setPointerCapture?.(e.pointerId); }, on);
  cv.addEventListener("pointermove", (e) => { if (!S.drag) return; S.az -= (e.clientX - S.drag[0]) * 0.008; S.el = Math.max(0.25, Math.min(1.45, S.el + (e.clientY - S.drag[1]) * 0.006)); S.drag = [e.clientX, e.clientY]; }, on);
  for (const ev of ["pointerup", "pointercancel"]) cv.addEventListener(ev, () => (S.drag = null), on);
  cv.addEventListener("wheel", (e) => { e.preventDefault(); S.dist = Math.max(R * 0.7, Math.min(R * 3.5, S.dist * (e.deltaY > 0 ? 1.1 : 0.9))); }, { ...on, passive: false });
  box.querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => { for (const k of ["foer", "efter"]) G[k].visible = k === b.dataset.s; box.querySelectorAll("[data-s]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); }));
  box.querySelector("[data-tag]").onclick = (e) => { const b = e.currentTarget, onNow = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", String(onNow)); for (const k of ["foer", "efter"]) { const t = G[k].getObjectByName("tag"); if (t) t.visible = onNow; } };
  v3 = { renderer, off, raf: 0, scene, cam }; addEventListener("resize", size, on); size(); S.dist = (R * 2.3) / Math.max(0.6, Math.min(1.3, cam.aspect)); frame();   // på en smal telefon skal kameraet længere væk, så hele huset er med
}
