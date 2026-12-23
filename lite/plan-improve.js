// Forslag til en bedre planløsning: Jarvis ser på huset, som det er tegnet, og finder ændringer, der typisk
// gør en bolig bedre – åbent køkken, større bad, mere dagslys, et rigtigt soveværelse. Hvert forslag er en række
// små ændringer (cad-ops.js), så det kan vises før/efter og bruges med ét tryk. Rene funktioner (ingen DOM).
import { applyOps, namedRooms, findRoom, roomGlass, outerSides, doorBetween, outerDoor } from "./cad-ops.js";
import { validateModel } from "./cad.js";

const dk = (v) => String(Math.round(v * 10) / 10).replace(".", ",");
const LIVING = /stue|alrum|spisestue|opholds/i, KITCHEN = /køkken|koekken/i, BED = /værelse|vaerelse|sove|kammer/i, BATH = /^bad|badeværelse|toilet/i, HALL = /gang|entr|forstue|fordeling|hall/i, HABIT = /stue|alrum|værelse|vaerelse|sove|køkken|koekken|kontor|kammer/i;
const adjacent = (a, b) => { const ox = Math.min(a.bbox.x1, b.bbox.x1) - Math.max(a.bbox.x0, b.bbox.x0), oy = Math.min(a.bbox.y1, b.bbox.y1) - Math.max(a.bbox.y0, b.bbox.y0);
  if (oy > 600 && Math.abs(a.bbox.x1 - b.bbox.x0) < 500) return "øst"; if (oy > 600 && Math.abs(b.bbox.x1 - a.bbox.x0) < 500) return "vest"; if (ox > 600 && Math.abs(a.bbox.y1 - b.bbox.y0) < 500) return "nord"; if (ox > 600 && Math.abs(b.bbox.y1 - a.bbox.y0) < 500) return "syd"; return null; };

// Prøv en række ændringer; forslaget gælder kun, hvis alt lykkes og huset stadig er gyldigt
function attempt(m, ops) { const out = applyOps(m, ops); if (!out.changed || out.fejl.length) return null; try { if (!validateModel(out.m).ok) return null; } catch { return null; } return out; }
const areaOf = (m, navn) => findRoom(namedRooms(m), navn)?.area ?? null;

/**
 * Alle forslag til huset. Hvert: { id, titel, hvorfor, gevinst: [..], ops, m (huset efter), tal: [{ navn, foer, efter }] }.
 */
export function improvements(m) {
  if (!m?.walls?.length) return [];
  const rooms = namedRooms(m), out = [], add = (p) => { if (p && !out.some((o) => o.id === p.id)) out.push(p); };
  const pack = (id, titel, hvorfor, gevinst, ops, res, watch) => ({ id, titel, hvorfor, gevinst, ops, m: res.m, gjort: res.gjort, tal: watch.map((navn) => ({ navn, foer: areaOf(m, navn), efter: areaOf(res.m, navn) })).filter((t) => t.foer != null) });

  // 1) Åbent køkken-alrum
  for (const k of rooms.filter((r) => KITCHEN.test(r.name))) for (const l of rooms.filter((r) => LIVING.test(r.name) && adjacent(k, r))) {
    const res = attempt(m, [{ op: "fjern_vaeg", mellem: [k.navn, l.navn] }]); if (!res) continue;
    add(pack("aabent-" + k.navn + l.navn, `Åbn køkkenet mod ${l.navn.toLowerCase()}`, `Væggen mellem ${k.navn.toLowerCase()} og ${l.navn.toLowerCase()} fjernes, så I får ét samlet køkken-alrum på ${dk(k.area + l.area)} m².`, ["Mere lys og bedre kontakt mellem køkken og ophold", "Rummet opleves større", "Tjek først, om væggen er bærende – det skal en ingeniør bekræfte"], [{ op: "fjern_vaeg", mellem: [k.navn, l.navn] }], res, [])); break;
  }
  // 2) Større badeværelse (tager plads fra gang/værelse, hvis naboen kan undvære den)
  for (const b of rooms.filter((r) => BATH.test(r.name) && r.area < 9)) {
    const cands = rooms.filter((r) => r !== b && adjacent(b, r) && (HALL.test(r.name) || BED.test(r.name) || /bryggers|depot/i.test(r.name))).sort((p, q) => q.area - p.area);
    for (const n of cands) { const side = adjacent(b, n); let ok = null;
      for (const mm of [800, 600, 400]) { const res = attempt(m, [{ op: "flyt_vaeg", rum: b.navn, side, mm }]); if (!res) continue; const na = areaOf(res.m, n.navn), min = BED.test(n.name) ? 7 : HALL.test(n.name) ? Math.min(n.area, 3) : 2.5; if (na == null || na < min || na < n.area * 0.7) continue; ok = { res, mm }; break; }
      if (!ok) continue; const ny = areaOf(ok.res.m, b.navn);
      add(pack("bad-" + b.navn, `Større ${b.navn.toLowerCase()} (+${dk(ny - b.area)} m²)`, `${b.navn} er ${dk(b.area)} m². Væggen mod ${n.navn.toLowerCase()} flyttes ${ok.mm / 10} cm, så der bliver plads til både bruser og ordentlig vendeplads.`, ["Plads til bruseniche eller vaskesøjle", `${n.navn} bliver ${dk(n.area - areaOf(ok.res.m, n.navn))} m² mindre`, "Flytning af vådrumsvæg kræver ny vådrumssikring"], [{ op: "flyt_vaeg", rum: b.navn, side, mm: ok.mm }], ok.res, [b.navn, n.navn])); break; }
  }
  // 3) Mere dagslys (glasareal under 10 % af gulvet)
  { const ops = [], navne = [];
    for (const r of rooms.filter((x) => HABIT.test(x.name))) { const glas = roomGlass(m, r), need = r.area * 0.1; if (glas >= need) continue; const sides = outerSides(m, r); if (!sides.length) continue;
      const bredde = Math.max(900, Math.min(2400, Math.ceil(((need - glas) / 1.2) * 10) * 100)); ops.push({ op: "vindue", rum: r.navn, side: sides[0], bredde }); navne.push(r.navn); }
    if (ops.length) { const res = applyOps(m, ops); if (res.changed) { let ok = true; try { ok = validateModel(res.m).ok; } catch { ok = false; } if (ok) add({ id: "dagslys", titel: `Mere dagslys i ${res.gjort.length} rum`, hvorfor: `${navne.slice(0, 4).join(", ")}${navne.length > 4 ? " m.fl." : ""} har mindre glas end 10 % af gulvarealet, som er tommelfingerreglen for godt dagslys.`, gevinst: ["Lysere opholdsrum", "Nye vinduer sættes i ydervæggen – tjek placeringen mod naboskel og facade"], ops, m: res.m, gjort: res.gjort, tal: [] }); } } }
  // 4) Ét stort soveværelse af to små
  { const beds = rooms.filter((r) => BED.test(r.name) && r.area < 11.5); let done = false;
    for (const a of beds) { for (const b of beds) { if (a === b || done || !adjacent(a, b)) continue; const res = attempt(m, [{ op: "fjern_vaeg", mellem: [a.navn, b.navn] }]); if (!res) continue;
      add(pack("sove-" + a.navn + b.navn, `Slå ${a.navn.toLowerCase()} og ${b.navn.toLowerCase()} sammen`, `De to værelser er små (${dk(a.area)} og ${dk(b.area)} m²). Sammen bliver de ét soveværelse på ca. ${dk(a.area + b.area)} m² med plads til dobbeltseng og garderobe.`, ["Plads til walk-in eller arbejdsplads", "Huset får ét værelse færre – det kan betyde noget ved salg"], [{ op: "fjern_vaeg", mellem: [a.navn, b.navn] }], res, [])); done = true; } } }
  // 5) Gør det mindste værelse brugbart
  { const beds = rooms.filter((r) => BED.test(r.name)).sort((p, q) => p.area - q.area), s = beds[0];
    if (s && s.area < 9.5) for (const n of rooms.filter((r) => r !== s && adjacent(s, r) && r.area > 12 && (BED.test(r.name) || LIVING.test(r.name))).sort((p, q) => q.area - p.area)) {
      const side = adjacent(s, n), res = attempt(m, [{ op: "flyt_vaeg", rum: s.navn, side, mm: 500 }]); if (!res) continue; const ny = areaOf(res.m, s.navn); if (ny == null || ny <= s.area) continue;
      add(pack("lille-" + s.navn, `Gør ${s.navn.toLowerCase()} større (+${dk(ny - s.area)} m²)`, `${s.navn} er ${dk(s.area)} m² – under de ca. 8 m², der skal til for seng, skab og skrivebord. Væggen mod ${n.navn.toLowerCase()} flyttes 50 cm.`, [`${n.navn} er stadig ${dk(areaOf(res.m, n.navn))} m²`, "Let skillevæg er billig at flytte"], [{ op: "flyt_vaeg", rum: s.navn, side, mm: 500 }], res, [s.navn, n.navn])); break; } }
  // 6) Bad direkte fra soveværelset
  { const bed = rooms.filter((r) => BED.test(r.name)).sort((p, q) => q.area - p.area)[0], bath = bed && rooms.find((r) => BATH.test(r.name) && adjacent(bed, r) && !doorBetween(m, bed, r));
    if (bed && bath) { const res = attempt(m, [{ op: "doer", mellem: [bed.navn, bath.navn] }]); if (res) add(pack("ensuite-" + bed.navn, `Bad direkte fra ${bed.navn.toLowerCase()}`, `${bed.navn} (${dk(bed.area)} m²) ligger op ad ${bath.navn.toLowerCase()}. En dør imellem giver et soveværelse med eget bad.`, ["Mere privat end bad fra gangen", "Kræver, at der ikke står badekar eller installationer på den væg"], [{ op: "doer", mellem: [bed.navn, bath.navn] }], res, [])); } }
  // 7) Dør fra køkken til bryggers
  { const k = rooms.find((r) => KITCHEN.test(r.name)), br = k && rooms.find((r) => /bryggers/i.test(r.name) && adjacent(k, r) && !doorBetween(m, k, r));
    if (k && br) { const res = attempt(m, [{ op: "doer", mellem: [k.navn, br.navn] }]); if (res) add(pack("bryggers", "Dør fra køkken til bryggers", "Indkøb, affald og vasketøj kan gå direkte mellem køkken og bryggers i stedet for gennem gangen.", ["Kortere vej i hverdagen", "Tager lidt vægplads i køkkenet"], [{ op: "doer", mellem: [k.navn, br.navn] }], res, [])); } }
  // 8) Terrassedør fra stuen
  { const l = rooms.filter((r) => LIVING.test(r.name) && outerSides(m, r).length && !outerDoor(m, r)).sort((p, q) => q.area - p.area)[0];
    if (l) for (const side of outerSides(m, l)) { const res = attempt(m, [{ op: "doer", rum: l.navn, side, bredde: 1800 }]); if (!res) continue;
      add(pack("terrasse-" + l.navn, `Terrassedør fra ${l.navn.toLowerCase()}`, `${l.navn} har ingen dør ud til haven. En dobbelt terrassedør mod ${side} giver direkte udgang og mere lys.`, ["Stue og terrasse hænger sammen om sommeren", "Kræver hul i ydervæggen og en overligger"], [{ op: "doer", rum: l.navn, side, bredde: 1800 }], res, [])); break; } }
  return out;
}

/** Lille plantegning (SVG) til før/efter – vægge, åbninger og rumnavne. */
export function miniPlan(m, { w = 300, mark = [] } = {}) {
  if (!m?.walls?.length) return "";
  const xs = m.walls.flatMap((q) => [q.x1, q.x2]), ys = m.walls.flatMap((q) => [q.y1, q.y2]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), pad = 500, W = x1 - x0 + pad * 2, H = y1 - y0 + pad * 2;
  const X = (x) => x - x0 + pad, Y = (y) => y1 - y + pad, esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const walls = m.walls.map((q) => { const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) || 1, ux = (q.x2 - q.x1) / L, uy = (q.y2 - q.y1) / L, t = q.type === "int" ? 110 : 300;
    const ops = (q.openings || []).map((o) => { const a = o.pos - o.width / 2, b = o.pos + o.width / 2; return `<line x1="${X(q.x1 + ux * a)}" y1="${Y(q.y1 + uy * a)}" x2="${X(q.x1 + ux * b)}" y2="${Y(q.y1 + uy * b)}" stroke="${o.type === "door" ? "var(--mp-bg, #10151d)" : "#40c8ff"}" stroke-width="${o.type === "door" ? t + 40 : t * 0.5}"/>`; }).join("");
    return `<line x1="${X(q.x1)}" y1="${Y(q.y1)}" x2="${X(q.x2)}" y2="${Y(q.y2)}" stroke="${q.type === "int" ? "#9aa7b8" : "#e9eef5"}" stroke-width="${t}" stroke-linecap="square"/>${ops}`; }).join("");
  const rooms = namedRooms(m), fs = Math.max(260, Math.min(520, W / 26));
  const fills = rooms.filter((r) => mark.includes(r.navn)).map((r) => `<rect x="${X(r.bbox.x0)}" y="${Y(r.bbox.y1)}" width="${r.bbox.x1 - r.bbox.x0}" height="${r.bbox.y1 - r.bbox.y0}" fill="rgba(64,224,255,.22)"/>`).join("");
  const labels = (m.labels || []).map((l) => `<text x="${X(l.x)}" y="${Y(l.y)}" font-size="${fs}" fill="#cfd8e3" text-anchor="middle" font-family="Inter, system-ui, sans-serif">${esc(l.text.length > 9 ? l.text.slice(0, 8) + "." : l.text)}</text>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" width="${w}" role="img" aria-label="Plantegning" style="max-width:100%;height:auto;display:block">${fills}${walls}${labels}</svg>`;
}
