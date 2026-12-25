// Forslag til en bedre planløsning: Jarvis ser på huset, som det er tegnet, og finder ændringer, der typisk
// gør en bolig bedre – åbent køkken, større bad, mere dagslys, et rigtigt soveværelse. Hvert forslag er en række
// små ændringer (cad-ops.js), så det kan vises før/efter og bruges med ét tryk. Rene funktioner (ingen DOM).
import { applyOps, namedRooms as findRooms, findRoom, roomGlass, outerSides, doorBetween, outerDoor } from "./cad-ops.js";
import { validateModel } from "./cad.js";

// Rummene i en tegning findes ved at fylde planen ud – det er det tungeste regnestykke her, så svaret huskes pr. tegning (tegninger ændres aldrig på stedet)
const RUM = new WeakMap(), namedRooms = (m) => { if (!m || typeof m !== "object") return findRooms(m); let r = RUM.get(m); if (!r) { r = findRooms(m); RUM.set(m, r); } return r; };
const dk = (v) => String(Math.round(v * 10) / 10).replace(".", ",");
const LIVING = /stue|alrum|spisestue|opholds/i, KITCHEN = /køkken|koekken/i, BED = /værelse|vaerelse|sove|kammer/i, BATH = /^bad|badeværelse|toilet/i, HALL = /gang|entr|forstue|fordeling|hall/i, HABIT = /stue|alrum|værelse|vaerelse|sove|køkken|koekken|kontor|kammer/i;
const adjacent = (a, b) => { const ox = Math.min(a.bbox.x1, b.bbox.x1) - Math.max(a.bbox.x0, b.bbox.x0), oy = Math.min(a.bbox.y1, b.bbox.y1) - Math.max(a.bbox.y0, b.bbox.y0);
  if (oy > 600 && Math.abs(a.bbox.x1 - b.bbox.x0) < 500) return "øst"; if (oy > 600 && Math.abs(b.bbox.x1 - a.bbox.x0) < 500) return "vest"; if (ox > 600 && Math.abs(a.bbox.y1 - b.bbox.y0) < 500) return "nord"; if (ox > 600 && Math.abs(b.bbox.y1 - a.bbox.y0) < 500) return "syd"; return null; };

const areaOf = (m, navn) => findRoom(namedRooms(m), navn)?.area ?? null;
const valid = (m) => { try { return validateModel(m).ok; } catch { return false; } };
// Kerneændringerne skal lykkes; tilvalg tages med, hvis de kan lade sig gøre
function build(m, core, extras = []) {
  const a = applyOps(m, core); if (!a.changed || a.fejl.length || !valid(a.m)) return null;
  let cur = a.m; const gjort = [...a.gjort], ops = [...core];
  for (const op of extras) { const b = applyOps(cur, [typeof op === "function" ? op(cur) : op].filter(Boolean)); if (b.changed && !b.fejl.length && valid(b.m)) { cur = b.m; gjort.push(...b.gjort); ops.push(op); } }
  return { m: cur, gjort, ops };
}
const labelsIn = (m, r) => (m.labels || []).filter((l) => l.x >= r.bbox.x0 && l.x <= r.bbox.x1 && l.y >= r.bbox.y0 && l.y <= r.bbox.y1).map((l) => l.text);

/**
 * Moderne-tjek: hvor godt følger huset de greb, nye boliger indrettes efter?
 * Returnerer { score (0-100), punkter: [{ id, navn, ok, tekst }] }.
 */
export function modernScore(m) {
  if (!m?.walls?.length) return { score: 0, punkter: [] };
  const rooms = namedRooms(m), total = rooms.reduce((a, r) => a + r.area, 0) || 1, P = [];
  const kit = rooms.filter((r) => KITCHEN.test(r.name) || labelsIn(m, r).some((t) => KITCHEN.test(t))), liv = rooms.filter((r) => LIVING.test(r.name) || labelsIn(m, r).some((t) => LIVING.test(t)));
  const open = kit.some((k) => labelsIn(m, k).some((t) => LIVING.test(t)) || k.area >= 28);
  P.push({ id: "alrum", navn: "Åbent køkken-alrum", ok: open, tekst: open ? "Køkken og ophold er ét rum." : "Køkkenet er lukket af fra opholdsrummene." });
  const have = [...kit, ...liv].some((r) => outerDoor(m, r));
  P.push({ id: "have", navn: "Direkte udgang til haven", ok: have, tekst: have ? "Der er dør ud fra et opholdsrum." : "Ingen dør fra stue eller køkken til det fri." });
  const beds = rooms.filter((r) => BED.test(r.name)), baths = rooms.filter((r) => ["bad", "wc"].includes(roleOf(r.name)));
  const suite = beds.some((b) => baths.some((t) => doorBetween(m, b, t)));
  P.push({ id: "suite", navn: "Forældreafdeling med eget bad", ok: suite, tekst: suite ? "Et soveværelse har direkte adgang til bad." : "Alle bade nås kun fra gangen." });
  const br = rooms.find((r) => /bryggers/i.test(r.name)), brOk = !!br && outerDoor(m, br);
  P.push({ id: "bryggers", navn: "Bryggers med egen indgang", ok: brOk, tekst: !br ? "Huset har intet bryggers." : brOk ? "Bryggerset har dør til det fri." : "Bryggerset har ingen dør ud." });
  const dark = rooms.filter((r) => HABIT.test(r.name) && outerSides(m, r).length && roomGlass(m, r) < r.area * 0.1);
  P.push({ id: "lys", navn: "Godt dagslys i alle opholdsrum", ok: !dark.length, tekst: dark.length ? `For lidt glas i ${dark.map((r) => r.navn).slice(0, 3).join(", ")}.` : "Alle opholdsrum har glas svarende til mindst 10 % af gulvet." });
  const hall = rooms.filter((r) => HALL.test(r.name)).reduce((a, r) => a + r.area, 0), hp = Math.round((hall / total) * 100);
  P.push({ id: "gang", navn: "Lidt gangareal", ok: hp <= 10, tekst: `${hp} % af boligen er gang og entré${hp <= 10 ? "." : " – nye huse ligger typisk under 10 %."}` });
  const kontor = rooms.some((r) => /kontor|arbejds/i.test(r.name));
  P.push({ id: "kontor", navn: "Hjemmekontor", ok: kontor, tekst: kontor ? "Der er et rum til hjemmearbejde." : "Intet rum er indrettet til hjemmearbejde." });
  P.push({ id: "bade", navn: "To toiletter", ok: baths.length >= 2, tekst: baths.length >= 2 ? "Der er bad og ekstra toilet." : "Kun ét toilet i huset." });
  return { score: Math.round((P.filter((p) => p.ok).length / P.length) * 100), punkter: P };
}

/**
 * Forslag bygget som hele indretningsgreb (ikke enkeltjusteringer).
 * Hvert: { id, kategori, titel, princip, hvorfor, gevinst[], gjort[], m (huset efter), tal[], score: { foer, efter } }.
 */
export function improvements(m) {
  if (!m?.walls?.length) return [];
  const rooms = namedRooms(m), out = [], s0 = modernScore(m).score;
  const add = (id, kategori, titel, princip, hvorfor, gevinst, res, watch = []) => { if (!res || out.some((o) => o.id === id)) return;
    out.push({ id, kategori, titel, princip, hvorfor, gevinst, ops: res.ops, gjort: res.gjort, m: res.m, tal: watch.map((navn) => ({ navn, foer: areaOf(m, navn), efter: areaOf(res.m, navn) })).filter((t) => t.foer != null && t.efter != null), score: { foer: s0, efter: modernScore(res.m).score } }); };
  const kit = rooms.find((r) => KITCHEN.test(r.name)), livs = rooms.filter((r) => LIVING.test(r.name)), beds = rooms.filter((r) => BED.test(r.name)).sort((p, q) => q.area - p.area);
  const terrasse = (navn) => (cur) => { const r = findRoom(namedRooms(cur), navn) || namedRooms(cur).find((x) => labelsIn(cur, x).includes(navn)); if (!r || outerDoor(cur, r)) return null; const side = outerSides(cur, r).find((sd) => sd === "syd" || sd === "vest") || outerSides(cur, r)[0]; return side ? { op: "doer", rum: r.navn, side, bredde: 1800 } : null; };

  // 1) Køkken-alrum som husets hjerte
  if (kit) { const nb = livs.filter((l) => adjacent(kit, l)).sort((p, q) => q.area - p.area)[0];
    if (nb) add("alrum", "ophold", "Køkken-alrum som husets hjerte", "I nye huse er køkken, spiseplads og ophold ét stort rum – det er dér, familien er.", `Væggen mellem ${kit.navn.toLowerCase()} og ${nb.navn.toLowerCase()} fjernes, så I får ét rum på ca. ${dk(kit.area + nb.area)} m² med plads til køkkenø og langbord.`,
      ["Den der laver mad, er med i samværet", "Lys fra flere sider og kig gennem huset", "Tjek først med en ingeniør, om væggen er bærende"], build(m, [{ op: "fjern_vaeg", mellem: [kit.navn, nb.navn] }], [terrasse(nb.name), (cur) => { const r = namedRooms(cur).find((x) => labelsIn(cur, x).some((t) => KITCHEN.test(t))); return r ? { op: "moebel", rum: r.navn, type: "spisebord" } : null; }])); }
  // 2) Forældreafdeling: soveværelse med eget bad og garderobe
  { const baths = rooms.filter((r) => BATH.test(r.name)), bed = beds.find((b) => baths.some((t) => adjacent(b, t) && !doorBetween(m, b, t))), bath = bed && baths.find((t) => adjacent(bed, t) && !doorBetween(m, bed, t));
    if (bed && bath) add("suite", "sove", "Forældreafdeling med eget bad", "Moderne huse deles i en voksenafdeling og en børneafdeling, så man kan trække sig tilbage.", `${bed.navn} (${dk(bed.area)} m²) ligger op ad ${bath.navn.toLowerCase()}. Med en dør imellem og garderobeskabe bliver det et soveværelse med eget bad.`,
      ["Privat zone væk fra børneværelser og stue", "Garderobe i soveværelset frigør plads i resten af huset", "Kræver, at badets indretning passer til en dør i den væg"], build(m, [{ op: "doer", mellem: [bed.navn, bath.navn] }], [{ op: "moebel", rum: bed.navn, type: "garderobe" }, { op: "omdoeb", rum: bed.navn, til: "Soveværelse" }]));
    else { const small = beds.filter((b) => b.area < 11.5); let done = false; for (const a of small) for (const b of small) { if (done || a === b || !adjacent(a, b)) continue; const res = build(m, [{ op: "fjern_vaeg", mellem: [a.navn, b.navn] }], [{ op: "moebel", rum: a.navn, type: "garderobe" }]); if (!res) continue; done = true;
      add("suite", "sove", "Ét rigtigt soveværelse af to små værelser", "Et soveværelse med plads til dobbeltseng, garderobe og luft omkring sengen er standard i nye huse.", `${a.navn} og ${b.navn} er ${dk(a.area)} og ${dk(b.area)} m². Sammen bliver de ca. ${dk(a.area + b.area)} m².`, ["Plads til walk-in eller arbejdsplads", "Huset får ét værelse færre – det kan betyde noget ved salg"], res); } } }
  // 3) Hjemmekontor
  if (beds.length >= 3 && !rooms.some((r) => /kontor/i.test(r.name))) { const k = beds[beds.length - 1];
    add("kontor", "fleks", "Hjemmekontor i det mindste værelse", "Et fast sted til hjemmearbejde er blevet en selvfølge – og rummet kan stadig bruges som gæsteværelse.", `${k.navn} (${dk(k.area)} m²) indrettes med skrivebord og reol og omdøbes til kontor.`, ["Arbejde og fritid adskilles", "Kan blive børneværelse igen uden ombygning"], build(m, [{ op: "omdoeb", rum: k.navn, til: "Kontor" }], [{ op: "ryd_moebler", rum: "Kontor" }, { op: "moebel", rum: "Kontor", type: "skrivebord" }, { op: "moebel", rum: "Kontor", type: "reol" }])); }
  // 4) Bryggers som husets praktiske indgang
  { const br = rooms.find((r) => /bryggers/i.test(r.name)); if (br) { const core = [], ex = [];
      const side = outerSides(m, br)[0]; if (!outerDoor(m, br) && side) core.push({ op: "doer", rum: br.navn, side, bredde: 1000 });
      if (kit && adjacent(kit, br) && !doorBetween(m, kit, br)) (core.length ? ex : core).push({ op: "doer", mellem: [kit.navn, br.navn] });
      if (core.length) add("bryggers", "praktisk", "Bryggers som den praktiske indgang", "I nye huse kommer man ind med sko, indkøb og vasketøj gennem bryggerset – entréen holdes pæn til gæster.", `${br.navn} får ${core.concat(ex).some((o) => o.rum) ? "egen dør til det fri" : "dør"}${core.concat(ex).some((o) => o.mellem) ? " og direkte dør til køkkenet" : ""}.`, ["Kort vej fra bil til køkken", "Snavs og overtøj bliver i bryggerset", "Ny yderdør kræver hul i facaden"], build(m, core, ex)); } }
  // 5) Glas fra gulv til loft mod haven
  { const core = []; for (const l of [...livs].sort((p, q) => q.area - p.area).slice(0, 2)) for (const side of outerSides(m, l).filter((sd) => sd !== "nord").slice(0, 1)) core.push({ op: "vindue", rum: l.navn, side, bredde: 2400, hoejde: 2100, bryst: 50 });
    const dark = rooms.filter((r) => HABIT.test(r.name) && !LIVING.test(r.name) && outerSides(m, r).length && roomGlass(m, r) < r.area * 0.1).map((r) => ({ op: "vindue", rum: r.navn, side: outerSides(m, r)[0], bredde: Math.max(900, Math.min(2400, Math.ceil(((r.area * 0.1 - roomGlass(m, r)) / 1.2) * 10) * 100)) }));
    for (let k = 0; k < core.length; k++) { const res = build(m, [core[k]], [...core.slice(k + 1), ...dark]); if (res) { add("lys", "lys", "Glas fra gulv til loft mod haven", "Store glaspartier, der trækker haven ind i huset, er det mest genkendelige træk ved nyere huse.", `Opholdsrummene får glaspartier på 2,4 m i fuld højde${dark.length ? ", og rum med for lidt dagslys får større vinduer" : ""}.`, ["Mere dagslys dybt ind i rummet", "Udsyn til haven fra sofa og spisebord", "Store glasflader mod syd og vest bør have solafskærmning"], res); break; } } }
  // 6) Badeværelse med bruseniche
  for (const b of rooms.filter((r) => BATH.test(r.name) && r.area < 9)) { let hit = null;
    for (const n of rooms.filter((r) => r !== b && adjacent(b, r) && (HALL.test(r.name) || BED.test(r.name) || /depot/i.test(r.name))).sort((p, q) => q.area - p.area)) { const side = adjacent(b, n);
      for (const mm of [800, 600, 400]) { const res = build(m, [{ op: "flyt_vaeg", rum: b.navn, side, mm }], [{ op: "moebel", rum: b.navn, type: "bruser" }]); if (!res) continue; const na = areaOf(res.m, n.navn); if (na == null || na < (BED.test(n.name) ? 7 : 2.5) || na < n.area * 0.7) continue; hit = { res, n, mm }; break; } if (hit) break; }
    if (hit) { add("bad-" + b.navn, "bad", `Større ${b.navn.toLowerCase()} med bruseniche`, "Nye badeværelser har bruseniche i gulvniveau og plads til to ved vasken.", `${b.navn} er ${dk(b.area)} m². Væggen mod ${hit.n.navn.toLowerCase()} flyttes ${hit.mm / 10} cm.`, ["Plads til bruseniche og dobbeltvask", `${hit.n.navn} bliver ${dk(hit.n.area - areaOf(hit.res.m, hit.n.navn))} m² mindre`, "Flytning af vådrumsvæg kræver ny vådrumssikring"], hit.res, [b.navn, hit.n.navn]); break; } }
  // 7) Gæstetoilet bliver til gæstebad
  { const wc = rooms.find((r) => /^wc|toilet/i.test(r.name) && r.area < 3.4); if (wc) for (const n of rooms.filter((r) => r !== wc && adjacent(wc, r) && (HALL.test(r.name) || /depot|bryggers/i.test(r.name))).sort((p, q) => q.area - p.area)) { const side = adjacent(wc, n), res = build(m, [{ op: "flyt_vaeg", rum: wc.navn, side, mm: 700 }], [{ op: "moebel", rum: wc.navn, type: "bruser" }, { op: "omdoeb", rum: wc.navn, til: "Gæstebad" }]); if (!res) continue;
      add("gaestebad", "bad", "Gæstetoilettet bliver til gæstebad", "To bade – ét til voksne og ét til børn og gæster – er normen i nye familiehuse.", `${wc.navn} (${dk(wc.area)} m²) udvides 70 cm mod ${n.navn.toLowerCase()}, så der bliver plads til en bruser.`, ["Ingen kø om badet om morgenen", "Løfter husets værdi", "Kræver afløb til bruser og vådrumssikring"], res); break; } }
  // 8) Stuen åbnes mod terrassen (hvis ikke køkken-alrummet allerede gør det)
  { const l = livs.filter((r) => outerSides(m, r).length && !outerDoor(m, r)).sort((p, q) => q.area - p.area)[0]; const op = l && terrasse(l.name)(m);
    if (op) add("terrasse", "ophold", `Dobbelt terrassedør fra ${l.navn.toLowerCase()}`, "Ude og inde skal hænge sammen – terrassen er et ekstra rum om sommeren.", `${l.navn} har ingen dør til haven. En dobbeltdør mod ${op.side} giver direkte udgang.`, ["Stue og terrasse bliver ét om sommeren", "Kræver hul i ydervæggen og en overligger"], build(m, [op])); }
  return out.sort((p, q) => q.score.efter - p.score.efter);
}

/** Alle forslag, der kan forenes, lagt oven i hinanden (i rækkefølge). Returnerer { m, brugt: [titler], score }. */
export function applyAll(m, list) {
  let cur = m; const brugt = [];
  for (const p of list) { const res = applyOps(cur, p.ops.map((o) => (typeof o === "function" ? o(cur) : o)).filter(Boolean)); if (res.changed && valid(res.m)) { cur = res.m; brugt.push(p.titel); } }
  return { m: cur, brugt, score: modernScore(cur).score };
}

export const KATEGORIER = { ophold: "Ophold", sove: "Soveafdeling", bad: "Bad", lys: "Lys", praktisk: "Praktisk", fleks: "Fleksibilitet" };

/** Hvad er forskellen på to huse? Vægge, åbninger, møbler og rumnavne – med plads, så det kan markeres på tegningen. */
export function diffModel(a, b) {
  const wk = (w) => [w.x1, w.y1, w.x2, w.y2].map((v) => Math.round(v / 20)).join(","), rk = (w) => [w.x2, w.y2, w.x1, w.y1].map((v) => Math.round(v / 20)).join(",");
  const A = new Set((a?.walls || []).flatMap((w) => [wk(w), rk(w)])), B = new Set((b?.walls || []).flatMap((w) => [wk(w), rk(w)]));
  const at = (w, o) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1; return [w.x1 + ((w.x2 - w.x1) / L) * o.pos, w.y1 + ((w.y2 - w.y1) / L) * o.pos]; };
  const ops = (m) => (m?.walls || []).flatMap((w) => (w.openings || []).map((o) => { const [x, y] = at(w, o); return { x, y, type: o.type, width: o.width, w }; }));
  const near = (list, p, tol = 250) => list.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < tol && q.type === p.type && Math.abs(q.width - p.width) < 60);
  const oa = ops(a), ob = ops(b), ik = (t) => `${t.type}@${Math.round(t.x / 100)},${Math.round(t.y / 100)},${t.rot || 0}`, IA = new Set((a?.items || []).map(ik)), lk = (l) => `${l.text}@${Math.round(l.x / 300)},${Math.round(l.y / 300)}`, LA = new Set((a?.labels || []).map(lk));
  return { nyeVaegge: (b?.walls || []).filter((w) => !A.has(wk(w))), vaekVaegge: (a?.walls || []).filter((w) => !B.has(wk(w))), nyeAabninger: ob.filter((o) => !near(oa, o)), vaekAabninger: oa.filter((o) => !near(ob, o)),
    nyeMoebler: (b?.items || []).filter((t) => !IA.has(ik(t))), nyeNavne: (b?.labels || []).filter((l) => !LA.has(lk(l))) };
}

/** Lille plantegning (SVG) til før/efter – vægge, åbninger og rumnavne. */
export function miniPlan(m, { w = 300, mark = [], diff = null } = {}) {
  if (!m?.walls?.length) return "";
  const xs = m.walls.flatMap((q) => [q.x1, q.x2]), ys = m.walls.flatMap((q) => [q.y1, q.y2]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), pad = 500, W = x1 - x0 + pad * 2, H = y1 - y0 + pad * 2;
  const X = (x) => x - x0 + pad, Y = (y) => y1 - y + pad, esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const walls = m.walls.map((q) => { const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) || 1, ux = (q.x2 - q.x1) / L, uy = (q.y2 - q.y1) / L, t = q.type === "int" ? 110 : 300;
    const ops = (q.openings || []).map((o) => { const a = o.pos - o.width / 2, b = o.pos + o.width / 2; return `<line x1="${X(q.x1 + ux * a)}" y1="${Y(q.y1 + uy * a)}" x2="${X(q.x1 + ux * b)}" y2="${Y(q.y1 + uy * b)}" stroke="${o.type === "door" ? "var(--mp-bg, #10151d)" : "#40c8ff"}" stroke-width="${o.type === "door" ? t + 40 : t * 0.5}"/>`; }).join("");
    return `<line x1="${X(q.x1)}" y1="${Y(q.y1)}" x2="${X(q.x2)}" y2="${Y(q.y2)}" stroke="${q.type === "int" ? "#9aa7b8" : "#e9eef5"}" stroke-width="${t}" stroke-linecap="square"/>${ops}`; }).join("");
  const rooms = namedRooms(m), fs = Math.max(260, Math.min(520, W / 26));
  const fills = rooms.filter((r) => mark.includes(r.navn)).map((r) => `<rect x="${X(r.bbox.x0)}" y="${Y(r.bbox.y1)}" width="${r.bbox.x1 - r.bbox.x0}" height="${r.bbox.y1 - r.bbox.y0}" fill="rgba(64,224,255,.22)"/>`).join("");
  const labels = (m.labels || []).map((l) => `<text x="${X(l.x)}" y="${Y(l.y)}" font-size="${fs}" fill="#cfd8e3" text-anchor="middle" font-family="Inter, system-ui, sans-serif">${esc(l.text.length > 9 ? l.text.slice(0, 8) + "." : l.text)}</text>`).join("");
  // Ændringerne tegnes oven på: nye vægge grønne, fjernede røde og stiplede, nye døre/vinduer og møbler med ring, nye rumnavne fremhævet
  let dz = "";
  if (diff) { const ring = (x, y, c) => `<circle cx="${X(x)}" cy="${Y(y)}" r="${Math.max(420, W / 34)}" fill="${c}" fill-opacity=".22" stroke="${c}" stroke-width="${Math.max(70, W / 190)}"/>`;
    dz += diff.vaekVaegge.map((q) => `<line x1="${X(q.x1)}" y1="${Y(q.y1)}" x2="${X(q.x2)}" y2="${Y(q.y2)}" stroke="#ff6b6b" stroke-width="150" stroke-dasharray="320 220"/>`).join("");
    dz += diff.nyeVaegge.map((q) => `<line x1="${X(q.x1)}" y1="${Y(q.y1)}" x2="${X(q.x2)}" y2="${Y(q.y2)}" stroke="#4ade80" stroke-width="${q.type === "int" ? 210 : 360}" stroke-linecap="square"/>`).join("");
    dz += diff.nyeAabninger.map((o) => ring(o.x, o.y, o.type === "door" ? "#fbbf24" : "#40c8ff")).join("") + diff.nyeMoebler.map((t) => `<rect x="${X(t.x) - 260}" y="${Y(t.y) - 260}" width="520" height="520" rx="90" fill="#c084fc" fill-opacity=".85"/>`).join("");
    dz += diff.nyeNavne.map((l) => `<text x="${X(l.x)}" y="${Y(l.y)}" font-size="${fs * 1.25}" font-weight="700" fill="#4ade80" text-anchor="middle" font-family="Inter, system-ui, sans-serif" stroke="#10151d" stroke-width="${fs * 0.22}" paint-order="stroke">${esc(l.text)}</text>`).join(""); }
  return `<svg viewBox="0 0 ${W} ${H}" width="${w}" role="img" aria-label="Plantegning" style="max-width:100%;height:auto;display:block">${fills}${walls}${labels}${dz}</svg>`;
}

// =====================================================================================================
// STORE FORSLAG: hele nye planløsninger inden for husets ydervægge.
// Huset lægges i et net af celler (alle væglinjer er netlinjer). En planløsning er: hvilket rum hører hver celle til.
// Ydervægge og deres åbninger bliver stående; indervægge, døre, lys og møbler bygges op fra rumfordelingen.
// Vådrum bliver, hvor de er (de kan vokse ind i naborum). Rene funktioner.
// =====================================================================================================
import { estimate } from "./cad.js";
import { PRICES } from "./cad-build.js";
import { autoFurnish, addItem, CATALOG } from "./cad-items.js";
import { clearances, roomFit, clearanceSVG } from "./finishes.js";

const clone = (x) => JSON.parse(JSON.stringify(x));
const TOL = 90, INT_T = 108;
const ROLES = [[/udhus|garage|carport|skur|redskab|overdæk|udestue|vinterhave|drivhus/i, "ude"], [/alrum/i, "alrum"], [/køkken|koekken/i, "koekken"], [/^wc|toilet/i, "wc"], [/^bad|badevær|bruse|gæstebad|børnebad/i, "bad"], [/spise/i, "spise"], [/stue|ophold/i, "stue"],
  [/sove|forældre/i, "sove"], [/kontor|arbejds/i, "kontor"], [/værelse|vaerelse|kammer|børne/i, "vaer"], [/entr|forstue|vindfang|hall/i, "entre"], [/gang|fordeling|korridor/i, "gang"], [/bryggers|vaskerum|grovkøkken|teknik/i, "bryggers"], [/walk|garderobe|depot|pulter|skab/i, "depot"]];
export const roleOf = (name) => (ROLES.find(([re]) => re.test(String(name || "").trim())) || [0, "andet"])[1];
const CIRC = new Set(["entre", "gang"]), LIVE = new Set(["alrum", "stue", "koekken", "spise"]), HAB = new Set(["alrum", "stue", "koekken", "spise", "sove", "vaer", "kontor"]);
const MIN_M2 = { vaer: 7.5, sove: 9.5, kontor: 5.5, bad: 3.4, wc: 1.5, depot: 2.2, gang: 1.5, entre: 2.5, alrum: 22, stue: 9, koekken: 6, spise: 5, bryggers: 3 };
const MIN_W = { vaer: 2300, sove: 2700, kontor: 1900, bad: 1300, wc: 850, depot: 1100, gang: 950, entre: 1200, alrum: 3000, stue: 2800, koekken: 1900, spise: 1900, bryggers: 1300 };
const FURN = { sove: "Soveværelse", vaer: "Værelse", kontor: "Kontor", bad: "Bad", wc: "Toilet", bryggers: "Bryggers", koekken: "Køkken", spise: "Spiseplads", stue: "Stue" };   // "Spiseplads": autoFurnish læser "spisestue" som en stue

// ---------------- Gør tegningen klar: små unøjagtigheder må ikke koste alle forslag ----------------
const KLAR = new WeakMap();
const GAET = { koekken: "Køkken", bad: "Bad", wc: "Wc", vaer: "Værelse", stue: "Stue", spise: "Spisestue", bryggers: "Bryggers", kontor: "Kontor", gang: "Gang", depot: "Depot", entre: "Entré" };
const midtAf = (r) => [r.lx ?? r.x, r.ly ?? r.y];
/**
 * Tegningen, som forslagene regnes ud fra: næsten lige vægge rettes ind, vægge der slutter lidt for kort føres hen til naboen, skrå indervægge tages ud,
 * rum uden navn får et gættet navn (ud fra inventar, størrelse og form), og et køkken, der allerede er åbent mod opholdsrummet, kaldes køkken-alrum.
 * Den gemte tegning røres ikke. { m, noter: [tekst], gaet: [navne] } – er der intet at rette, er m den samme tegning.
 */
export function klargoer(m0) {
  if (!m0?.walls?.length) return { m: m0, noter: [], gaet: [] }; if (KLAR.has(m0)) return KLAR.get(m0);
  const m = JSON.parse(JSON.stringify(m0)), noter = []; let lige = 0, forl = 0, skraa = 0;
  for (const w of m.walls) { const dx = Math.abs(w.x1 - w.x2), dy = Math.abs(w.y1 - w.y2), lille = Math.min(dx, dy), L = Math.max(dx, dy); if (lille <= 5 || lille > Math.max(60, L * 0.06)) continue; lige++; if (dx < dy) w.x1 = w.x2 = Math.round((w.x1 + w.x2) / 2); else w.y1 = w.y2 = Math.round((w.y1 + w.y2) / 2); }
  const erV = (w) => Math.abs(w.x1 - w.x2) <= 5, erH = (w) => Math.abs(w.y1 - w.y2) <= 5, f0 = m.walls.length; m.walls = m.walls.filter((w) => w.type !== "int" || erV(w) || erH(w)); skraa = f0 - m.walls.length;
  // Vægender, der stopper op til 40 cm før den væg, de skulle ramme
  for (const w of m.walls) { const v = erV(w); if (!v && !erH(w)) continue; if (Math.hypot(w.x1 - w.x2, w.y1 - w.y2) < 300) continue; const [a, b] = v ? ["y1", "y2"] : ["x1", "x2"], k = v ? w.x1 : w.y1;
    for (const [e, o] of [[a, b], [b, a]]) { const ud = Math.sign(w[e] - w[o]); let naer = null, rammer = false;
      for (const x of m.walls) { if (x === w || (v ? !erH(x) : !erV(x))) continue; const lo = Math.min(v ? x.x1 : x.y1, v ? x.x2 : x.y2) - 200, hi = Math.max(v ? x.x1 : x.y1, v ? x.x2 : x.y2) + 200; if (k < lo || k > hi) continue; const d = ((v ? x.y1 : x.x1) - w[e]) * ud; if (Math.abs(d) <= TOL) { rammer = true; break; } if (d > 0 && d <= 400 && (naer == null || d < naer)) naer = d; }
      if (rammer || naer == null) continue; w[e] += ud * naer; if (e === a) for (const q of w.openings || []) q.pos = Math.round(q.pos + naer); forl++; } }
  if (lige) noter.push(`${lige} ${lige === 1 ? "væg, der var lidt skæv, er regnet som lige" : "vægge, der var lidt skæve, er regnet som lige"}.`);
  if (forl) noter.push(`${forl} ${forl === 1 ? "vægende, der sluttede" : "vægender, der sluttede"} lidt for kort, er ført hen til næste væg.`);
  if (skraa) noter.push(`${skraa} ${skraa === 1 ? "skrå indervæg er" : "skrå indervægge er"} ikke taget med – forslagene bruger kun lige vægge.`);
  // Rumnavne
  const gaet = [], labels = (m.labels ||= []), inde = (r, x, y) => x >= r.bbox.x0 && x <= r.bbox.x1 && y >= r.bbox.y0 && y <= r.bbox.y1 && (!r.rects?.length || r.rects.some((q) => x >= q.x0 - 60 && x <= q.x1 + 60 && y >= q.y0 - 60 && y <= q.y1 + 60));
  const rum = findRooms(m), tom = (r) => /^(rum|room|unavngivet|\?+)?\s*\d*$/i.test(String(r.name || "").trim()) || (/^gang$/i.test(r.name) && !labels.some((l) => inde(r, l.x, l.y))), ting = (r) => new Set((m.items || []).filter((t) => inde(r, t.x, t.y)).map((t) => t.type)), roller = rum.filter((r) => !tom(r)).map((r) => roleOf(r.name));
  const yder = (r) => m.walls.some((w) => w.type !== "int" && (erV(w) ? (Math.abs(w.x1 - r.bbox.x0) < 400 || Math.abs(w.x1 - r.bbox.x1) < 400) && Math.min(Math.max(w.y1, w.y2), r.bbox.y1) - Math.max(Math.min(w.y1, w.y2), r.bbox.y0) > 1000 : (Math.abs(w.y1 - r.bbox.y0) < 400 || Math.abs(w.y1 - r.bbox.y1) < 400) && Math.min(Math.max(w.x1, w.x2), r.bbox.x1) - Math.max(Math.min(w.x1, w.x2), r.bbox.x0) > 1000));
  const navngiv = (r, rolle) => { const [x, y] = midtAf(r), text = GAET[rolle]; m.labels = m.labels.filter((l) => !inde(r, l.x, l.y)); m.labels.push({ x: Math.round(x), y: Math.round(y), text }); const nyt = r.name !== text; r.name = text; r.gaettet = rolle; roller.push(rolle); if (nyt) gaet.push(text); };
  const uden = rum.filter(tom);
  for (const r of uden) { const t = ting(r), h = (...x) => x.some((k) => t.has(k)), rolle = h("koekken", "komfur", "koekkenoe") ? "koekken" : h("bruser", "badekar") ? "bad" : h("toilet") ? "wc" : h("seng1", "seng2") ? "vaer" : h("sofa", "tvbord") ? "stue" : h("spisebord") ? "spise" : h("vask", "tumbler", "teknik") ? "bryggers" : h("skrivebord") ? "kontor" : null; if (rolle) navngiv(r, rolle); }
  const rest = () => uden.filter((r) => !r.gaettet), sider = (r) => [r.bbox.x1 - r.bbox.x0, r.bbox.y1 - r.bbox.y0].sort((a, b) => a - b);
  for (const r of rest()) { const [k, l] = sider(r); if ((l / k > 2.8 && k < 2000) || (!yder(r) && r.area > 3)) navngiv(r, "gang"); }
  if (!roller.some((x) => x === "stue" || x === "alrum")) { const r = rest().filter((q) => yder(q) && q.area >= 11).sort((a, b) => b.area - a.area)[0]; if (r) navngiv(r, "stue"); }
  if (!roller.some((x) => x === "koekken" || x === "alrum")) { const S = rum.filter((r) => ["stue", "spise"].includes(roleOf(r.name))), nabo = (r) => S.some((q) => !(q.bbox.x0 > r.bbox.x1 + 500 || r.bbox.x0 > q.bbox.x1 + 500 || q.bbox.y0 > r.bbox.y1 + 500 || r.bbox.y0 > q.bbox.y1 + 500)); const r = rest().filter((q) => yder(q) && q.area >= 6).sort((a, b) => nabo(b) - nabo(a) || Math.abs(a.area - 12) - Math.abs(b.area - 12))[0]; if (r) navngiv(r, "koekken"); }
  for (const r of rest().sort((a, b) => b.area - a.area)) navngiv(r, r.area < 2.8 ? (roller.includes("wc") ? "depot" : "wc") : r.area < 6.5 || sider(r)[0] < 2000 ? (!roller.includes("bad") ? "bad" : !roller.includes("bryggers") ? "bryggers" : "depot") : "vaer");
  if (gaet.length) noter.push(`${gaet.length} rum havde intet navn. Jarvis har gættet: ${[...new Set(gaet)].map((g) => { const n = gaet.filter((x) => x === g).length; return n > 1 ? `${n} × ${g.toLowerCase()}` : g.toLowerCase(); }).join(", ")}. Passer det ikke, så ret navnene i Plan.`);
  // Åbent køkken i forvejen: rummet har både køkken og ophold
  if (!rum.some((r) => ["koekken", "alrum"].includes(roleOf(r.name)))) { const r = rum.filter((q) => LIVE.has(roleOf(q.name))).find((q) => ting(q).has("koekken") || m.labels.some((l) => roleOf(l.text) === "koekken" && inde(q, l.x, l.y))); if (r) { const [x, y] = midtAf(r); m.labels = m.labels.filter((l) => !inde(r, l.x, l.y)); m.labels.push({ x: Math.round(x), y: Math.round(y), text: "Køkken-alrum" }); noter.push(`${r.name} har køkken i forvejen og regnes som køkken-alrum.`); } }
  const ud = noter.length || uden.length ? { m, noter, gaet } : { m: m0, noter, gaet }; KLAR.set(m0, ud); if (ud.m !== m0) KLAR.set(m, { m, noter, gaet }); return ud;
}

// ---------------- Nettet ----------------
function gridOf(m, addX = [], addY = []) {
  const W = (m.walls || []).filter((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 50);
  if (!W.length || W.some((w) => Math.abs(w.x1 - w.x2) > 5 && Math.abs(w.y1 - w.y2) > 5)) return null;   // skråvægge kan nettet ikke klare
  const cl = (vals) => { const out = []; for (const v of [...vals].sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] > TOL) out.push(v); return out; };
  const xs = cl([...W.flatMap((w) => [w.x1, w.x2]), ...addX]), ys = cl([...W.flatMap((w) => [w.y1, w.y2]), ...addY]), nx = xs.length - 1, ny = ys.length - 1;
  if (nx < 1 || ny < 1) return null;
  const V = new Uint8Array((nx + 1) * ny), H = new Uint8Array(nx * (ny + 1));
  const near = (arr, v) => { let b = 0; for (let i = 1; i < arr.length; i++) if (Math.abs(arr[i] - v) < Math.abs(arr[b] - v)) b = i; return b; };
  for (const w of W) { const t = w.type === "int" ? 1 : 2;
    if (Math.abs(w.x1 - w.x2) <= 5) { const i = near(xs, w.x1), a = Math.min(w.y1, w.y2), b = Math.max(w.y1, w.y2); for (let j = 0; j < ny; j++) if (Math.min(b, ys[j + 1]) - Math.max(a, ys[j]) >= (ys[j + 1] - ys[j]) * 0.5) V[j * (nx + 1) + i] = Math.max(V[j * (nx + 1) + i], t); }
    else { const j = near(ys, w.y1), a = Math.min(w.x1, w.x2), b = Math.max(w.x1, w.x2); for (let i = 0; i < nx; i++) if (Math.min(b, xs[i + 1]) - Math.max(a, xs[i]) >= (xs[i + 1] - xs[i]) * 0.5) H[j * nx + i] = Math.max(H[j * nx + i], t); } }
  return { xs, ys, nx, ny, V, H };
}
const cellAt = (g, x, y) => { let i = -1, j = -1; for (let k = 0; k < g.nx; k++) if (x >= g.xs[k] && x < g.xs[k + 1]) i = k; for (let k = 0; k < g.ny; k++) if (y >= g.ys[k] && y < g.ys[k + 1]) j = k; return i < 0 || j < 0 ? -1 : j * g.nx + i; };
const roomAt = (Q, x, y) => { const k = cellAt(Q.g, x, y); return k < 0 ? -1 : Q.cell[k]; };

/** Huset som celler og rum: { m, g, cell[], rooms[{ id, navn, name, role, net }] } – eller null, hvis huset ikke kan lægges i et net. */
export function basePlan(m, { modul = 0 } = {}) {
  let g = gridOf(m); if (!g) return null;
  // Ekstra netlinjer i faste moduler, så en væg kan stå, hvor der ingen væglinje er i dag (mindst et halvt modul fra en eksisterende linje)
  const ex = [], ey = []; if (modul >= 300) { for (const [arr, out] of [[g.xs, ex], [g.ys, ey]]) for (let i = 0; i < arr.length - 1; i++) for (let v = arr[i] + modul; v <= arr[i + 1] - modul * 0.5; v += modul) out.push(Math.round(v)); g = gridOf(m, ex, ey); }
  const { nx, ny, V, H } = g, n = nx * ny, cell = new Int16Array(n).fill(-2), st = [];
  const nb = (k) => { const i = k % nx, j = (k - i) / nx, out = []; if (i > 0 && !V[j * (nx + 1) + i]) out.push(k - 1); if (i < nx - 1 && !V[j * (nx + 1) + i + 1]) out.push(k + 1); if (j > 0 && !H[j * nx + i]) out.push(k - nx); if (j < ny - 1 && !H[(j + 1) * nx + i]) out.push(k + nx); return out; };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const open = (i === 0 && !V[j * (nx + 1)]) || (i === nx - 1 && !V[j * (nx + 1) + nx]) || (j === 0 && !H[i]) || (j === ny - 1 && !H[ny * nx + i]); if (open && cell[j * nx + i] === -2) { cell[j * nx + i] = -1; st.push(j * nx + i); } }
  while (st.length) for (const q of nb(st.pop())) if (cell[q] === -2) { cell[q] = -1; st.push(q); }
  let id = 0; for (let k = 0; k < n; k++) if (cell[k] === -2) { cell[k] = id; st.push(k); while (st.length) for (const q of nb(st.pop())) if (cell[q] === -2) { cell[q] = id; st.push(q); } id++; }
  const rooms = Array.from({ length: id }, (_, i) => ({ id: i, navn: "Rum", name: "Rum", role: "andet", net: 0 })), Q = { m, g, cell, rooms, ex, ey };
  for (const r of namedRooms(m)) { let k = roomAt(Q, r.lx ?? r.x, r.ly ?? r.y); if (k < 0) k = roomAt(Q, (r.bbox.x0 + r.bbox.x1) / 2, (r.bbox.y0 + r.bbox.y1) / 2); if (k >= 0 && rooms[k].navn === "Rum") Object.assign(rooms[k], { navn: r.navn, name: r.name, role: roleOf(r.name), net: r.area }); }
  return Q;
}
const fork = (Q) => ({ ...Q, cell: Q.cell.slice(), rooms: Q.rooms.map((r) => ({ ...r })), ex: [...Q.ex], ey: [...Q.ey], facts: clone(Q.facts || {}) });
/** Læg en ny netlinje ind (eller brug en, der ligger tæt på). Returnerer den koordinat, der gælder. */
function line(Q, axis, v) {
  const arr = axis === "x" ? Q.g.xs : Q.g.ys, hit = arr.find((a) => Math.abs(a - v) <= 250); if (hit != null) return hit;
  (axis === "x" ? Q.ex : Q.ey).push(v); const g2 = gridOf(Q.m, Q.ex, Q.ey), c2 = new Int16Array(g2.nx * g2.ny);
  for (let j = 0; j < g2.ny; j++) for (let i = 0; i < g2.nx; i++) c2[j * g2.nx + i] = roomAt(Q, (g2.xs[i] + g2.xs[i + 1]) / 2, (g2.ys[j] + g2.ys[j + 1]) / 2);
  Q.g = g2; Q.cell = c2; return v;
}
const eachCell = (Q, id, fn) => { const { nx, ny, xs, ys } = Q.g; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (Q.cell[j * nx + i] === id) fn(i, j, xs[i], ys[j], xs[i + 1], ys[j + 1]); };
const bboxOf = (Q, id) => { let b = null; eachCell(Q, id, (i, j, x0, y0, x1, y1) => { b = b ? { x0: Math.min(b.x0, x0), y0: Math.min(b.y0, y0), x1: Math.max(b.x1, x1), y1: Math.max(b.y1, y1) } : { x0, y0, x1, y1 }; }); return b; };
const grossOf = (Q, id) => { let a = 0; eachCell(Q, id, (i, j, x0, y0, x1, y1) => { a += (x1 - x0) * (y1 - y0); }); return a / 1e6; };
const liveRooms = (Q) => Q.rooms.filter((r) => Q.cell.includes(r.id));
/** Mal alle celler i firkanten om til rummet `to` (kun celler fra rummene i `from`, hvis angivet). Returnerer antal celler. */
function paint(Q, r, to, from = null) { const { nx, ny, xs, ys } = Q.g; let n = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2, c = Q.cell[j * nx + i]; if (c < 0 || c === to || cx < r.x0 || cx > r.x1 || cy < r.y0 || cy > r.y1 || (from && !from.includes(c))) continue; Q.cell[j * nx + i] = to; n++; }
  return n; }
const addRoom = (Q, navn, role, extra = {}) => { const id = Q.rooms.length; Q.rooms.push({ id, navn, name: navn, role, net: 0, ny: true, ...extra }); return id; };
/** Største firkant af hele celler i rummet. */
function bigRect(Q, id, minShort = 0) { const { nx, ny, xs, ys } = Q.g; let best = null;
  for (let i0 = 0; i0 < nx; i0++) for (let j0 = 0; j0 < ny; j0++) { if (Q.cell[j0 * nx + i0] !== id) continue; let iMax = nx;
    for (let j1 = j0; j1 < ny; j1++) { let i1 = i0; while (i1 < iMax && Q.cell[j1 * nx + i1] === id) i1++; iMax = i1; if (iMax === i0) break; const a = (xs[iMax] - xs[i0]) * (ys[j1 + 1] - ys[j0]); if (Math.min(xs[iMax] - xs[i0], ys[j1 + 1] - ys[j0]) < minShort) continue; if (!best || a > best.a) best = { a, x0: xs[i0], y0: ys[j0], x1: xs[iMax], y1: ys[j1 + 1] }; } }
  return best; }
/** Alle kanter mellem celler, samlet til stykker: { v (lodret), k, a, b, p (rum vest/syd), q (rum øst/nord), t (2 = ydervæg) }. */
function edgeRuns(Q) {
  const { xs, ys, nx, ny, V, H } = Q.g, c = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny ? -1 : Q.cell[j * nx + i]), out = [];
  const push = (cur, v, k, a, b, p, q, t0) => { if (p < 0 && q < 0) return null; const t = p >= 0 && q >= 0 && t0 !== 2 ? 0 : t0; if (cur && cur.p === p && cur.q === q && cur.t === t && Math.abs(cur.b - a) < 1) { cur.b = b; return cur; } const e = { v, k, a, b, p, q, t }; out.push(e); return e; };
  for (let i = 0; i <= nx; i++) { let cur = null; for (let j = 0; j < ny; j++) cur = push(cur, true, xs[i], ys[j], ys[j + 1], c(i - 1, j), c(i, j), V[j * (nx + 1) + i]); }
  for (let j = 0; j <= ny; j++) { let cur = null; for (let i = 0; i < nx; i++) cur = push(cur, false, ys[j], xs[i], xs[i + 1], c(i, j - 1), c(i, j), H[j * nx + i]); }
  return out;
}
const sharedSegs = (E, a, b) => E.filter((e) => e.t !== 2 && ((e.p === a && e.q === b) || (e.p === b && e.q === a))).sort((p, q) => (q.b - q.a) - (p.b - p.a));
const maxShared = (E, a, b) => { const s = sharedSegs(E, a, b)[0]; return s ? s.b - s.a : 0; };
const extRunsOf = (E, id) => E.filter((e) => e.t === 2 && ((e.p === id && e.q < 0) || (e.q === id && e.p < 0))).map((e) => ({ ...e, side: e.v ? (e.p === id ? "e" : "w") : e.p === id ? "n" : "s" }));
/** Holder rummet som rum? Sammenhængende, stort og bredt nok, og med ydervæg, hvis det er et opholdsrum. */
function roomOk(Q, r, E, skipExt = false) {
  const a = grossOf(Q, r.id); if (!a) return true; if (r.role === "ude" || r.role === "andet") return true;
  if (a < (MIN_M2[r.role] || 2)) return false;
  const br = (LIVE.has(r.role) && bigRect(Q, r.id, MIN_W[r.role])) || bigRect(Q, r.id), short = Math.min(br.x1 - br.x0, br.y1 - br.y0); if (short < (MIN_W[r.role] || 1000)) return false;
  if (!LIVE.has(r.role) && !CIRC.has(r.role) && br.a / 1e6 < a * 0.72) return false;
  if (!skipExt && HAB.has(r.role) && !extRunsOf(E, r.id).some((e) => e.b - e.a >= 1200)) return false;
  // sammenhængende?
  const { nx, ny } = Q.g, seen = new Set(), st = []; let first = -1, cnt = 0; for (let k = 0; k < nx * ny; k++) if (Q.cell[k] === r.id) { cnt++; if (first < 0) first = k; }
  st.push(first); seen.add(first); while (st.length) { const k = st.pop(), i = k % nx, j = (k - i) / nx; for (const q of [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, j > 0 ? k - nx : -1, j < ny - 1 ? k + nx : -1]) if (q >= 0 && Q.cell[q] === r.id && !seen.has(q)) { seen.add(q); st.push(q); } }
  return seen.size === cnt;
}

// ---------------- Køkken-alrummet indrettes i zoner: køkken (med ø eller halvø), spiseplads og sofagruppe ----------------
const KFIX = new Set(["koekken", "koeleskab", "koekkenoe", "komfur", "opvask"]), ROT = { n: 0, w: 90, s: 180, e: 270 }, SIDE_ROT = { 0: "n", 90: "w", 180: "s", 270: "e" };
const boxOf = (t) => { const q = (((t.rot || 0) % 180) + 180) % 180 === 90, w = q ? t.d : t.w, d = q ? t.w : t.d; return { x0: t.x - w / 2, y0: t.y - d / 2, x1: t.x + w / 2, y1: t.y + d / 2 }; };
const insetR = (b) => ({ x0: b.x0 + 170, y0: b.y0 + 170, x1: b.x1 - 170, y1: b.y1 - 170 });
/**
 * zones: de gamle rum, alrummet er sat sammen af: [{ oid, role, rect }]. Køkkenet bliver stående, hvis det ikke flyttes;
 * ellers stilles det op i det rum, det flyttes til, så tæt på det gamle køkken som muligt (korteste rørføring).
 * Returnerer { m, fakes (zoner til autoFurnish), oe: "ø" | "halvø" | null, zoner: [navne] }.
 */
function indretAlrum(m, Q, r, zones, opt, fraPt, E, oldOf) {
  const id = r.id, moved = Q.facts?.koekkenFlyt, inR = (x, y) => roomAt(Q, x, y) === id;
  const doors = m.walls.flatMap((w) => (w.openings || []).filter((o) => o.type === "door" || (o.sill || 0) < 500).map((o) => ({ ...openingAt(w, o), width: o.width })));
  const P = (side, k, t, dist) => { const dir = side === "n" || side === "e" ? -1 : 1; return side === "e" || side === "w" ? [k + dir * dist, t] : [t, k + dir * dist]; };
  const clear = (b, pad) => [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1], [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]].every(([x, y]) => inR(x, y)) && !(m.items || []).some((t) => { const c = boxOf(t); return c.x0 < b.x1 + pad && c.x1 > b.x0 - pad && c.y0 < b.y1 + pad && c.y1 > b.y0 - pad; }) && !doors.some((d) => d.x > b.x0 - 800 && d.x < b.x1 + 800 && d.y > b.y0 - 800 && d.y < b.y1 + 800);
  const kz = zones.find((z) => (moved ? z.oid === moved.tilOid : z.role === "koekken")) || zones.find((z) => z.role === "alrum") || null; let row = null;
  const kit = (m.items || []).filter((t) => t.type === "koekken" && !t.vinkel && inR(t.x, t.y)).sort((p, q) => q.w - p.w)[0];
  if (kit) { const side = SIDE_ROT[(((kit.rot || 0) % 360) + 360) % 360] || "n", v = side === "e" || side === "w", dir = side === "n" || side === "e" ? 1 : -1, arr = v ? Q.g.xs : Q.g.ys; let k = v ? kit.x : kit.y, n = 0; while (n++ < 40 && inR(v ? k : kit.x, v ? kit.y : k)) k += dir * 50;
    k = arr.reduce((p, q) => (Math.abs(q - k) < Math.abs(p - k) ? q : p)); row = { side, k, a: (v ? kit.y : kit.x) - kit.w / 2, b: (v ? kit.y : kit.x) + kit.w / 2 }; }
  else if (kz) { // Køkkenrækken stilles op ad en væg i det rum, køkkenet flyttes til – så tæt på det gamle køkken som muligt (kortest rørføring), helst ikke foran en ydervæg
    const c0 = fraPt || [(kz.rect.x0 + kz.rect.x1) / 2, (kz.rect.y0 + kz.rect.y1) / 2], L = 3000; let best = null;
    const lines = new Map();   // vægstykker i samme flugt lægges sammen, selv om der ligger forskellige rum bag væggen
    for (const e of E) { if ((e.p === id) === (e.q === id)) continue; const side = e.v ? (e.p === id ? "e" : "w") : e.p === id ? "n" : "s", v = e.v, k = e.k, ext = e.p < 0 || e.q < 0, key = side + "|" + k; if (!lines.has(key)) lines.set(key, { side, k, v, ts: [], ext: false }); const ln = lines.get(key);
      for (let t = Math.ceil((e.a + 150) / 100) * 100; t <= e.b - 150; t += 100) { const [x, y] = P(side, k, t, 250); if (oldOf(x, y) === kz.oid && !doors.some((d) => Math.abs((v ? d.x : d.y) - k) < 220 && Math.abs((v ? d.y : d.x) - t) < d.width / 2 + 250)) { ln.ts.push(t); if (ext) ln.ext = true; } } }
    for (const { side, k, v, ts, ext } of lines.values()) { ts.sort((p, q) => p - q); const runs = []; let s0 = null, prev = null; for (const t of ts) { if (s0 == null) s0 = t; else if (t - prev > 400) { runs.push([s0, prev]); s0 = t; } prev = t; } if (s0 != null) runs.push([s0, prev]);
      for (const [st, en] of runs) { if (en - st < L - 100) continue; const want = (v ? c0[1] : c0[0]) - L / 2, a = Math.max(st, Math.min(en - L, want)), [cx, cy] = P(side, k, a + L / 2, 560), cost = Math.hypot(cx - c0[0], cy - c0[1]) + (ext ? 2500 : 0); if (!best || cost < best.cost) best = { cost, side, k, a }; } }
    if (best) { m = addItem(m, "koekken", P(best.side, best.k, best.a + 1200, 560), { rot: ROT[best.side] }); m = addItem(m, "koeleskab", P(best.side, best.k, best.a + 2400 + 325, 585), { rot: ROT[best.side] }); row = { side: best.side, k: best.k, a: best.a, b: best.a + 2400, ny: true }; } }
  if (row) { const v = row.side === "e" || row.side === "w", dir = row.side === "n" || row.side === "e" ? -1 : 1; let free = Infinity;
    for (const t of [row.a + 150, (row.a + row.b) / 2, row.b - 150]) { let d = 0; while (d < 9000 && inR(...(v ? [row.k + dir * (d + 60), t] : [t, row.k + dir * (d + 60)]))) d += 100; free = Math.min(free, d); } row.free = free; }
  const base = m, harOe = (m.items || []).some((t) => t.type === "koekkenoe" && inR(t.x, t.y));
  const norm = (a, b) => ({ x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) });
  const cut = (R, K) => [{ ...R, x1: Math.min(R.x1, K.x0) }, { ...R, x0: Math.max(R.x0, K.x1) }, { ...R, y1: Math.min(R.y1, K.y0) }, { ...R, y0: Math.max(R.y0, K.y1) }].filter((q) => q.x1 - q.x0 > 0 && q.y1 - q.y0 > 0).sort((p, q) => (q.x1 - q.x0) * (q.y1 - q.y0) - (p.x1 - p.x0) * (p.y1 - p.y0))[0];
  const wd = (q) => q.x1 - q.x0, dp = (q) => q.y1 - q.y0, short = (q) => Math.min(wd(q), dp(q)), long = (q) => Math.max(wd(q), dp(q)), bb = bboxOf(Q, id), hv = opt.haveside;
  const mod = (q) => (hv === "n" ? Math.abs(q.y1 - bb.y1) < 200 : hv === "s" ? Math.abs(q.y0 - bb.y0) < 200 : hv === "e" ? Math.abs(q.x1 - bb.x1) < 200 : hv === "w" ? Math.abs(q.x0 - bb.x0) < 200 : false);
  const tryAdd = (list, pad = 120) => { let n = m; const boxes = []; for (const [type, pt, rot, over] of list) { const c = CATALOG[type], b = boxOf({ x: pt[0], y: pt[1], w: over?.w || c.w, d: c.d, rot }); if (!clear(b, pad) || boxes.some((o) => o.x0 < b.x1 + 100 && o.x1 > b.x0 - 100 && o.y0 < b.y1 + 100 && o.y1 > b.y0 - 100)) return false; boxes.push(b); n = addItem(n, type, pt, { rot, ...(over || {}) }); } m = n; return true; };
  // Én opstilling: køkkenø (række 60 + gang 110 + ø 90 + passage 90 cm), ellers halvø for enden af rækken; spiseplads nærmest køkkenet; sofagruppe længst væk, helst mod haven
  const stil = (medOe) => { m = base; let oe = harOe ? "ø" : null; const zoner = [], rw = row && { ...row };
    let vinkel = false;
    if (rw && opt.vinkel && !harOe) { const lod = rw.side === "e" || rw.side === "w";   // vinkelben langs væggen for enden af rækken (højst 90 cm fra rækkens ende)
      for (const [end, sg] of [[rw.a, -1], [rw.b, 1]]) { let g = -1; for (let d = 100; d <= 950; d += 50) { const [ox, oy] = P(rw.side, rw.k, end + sg * d, 500); if (!inR(ox, oy)) { g = d - 50; break; } } if (g < 0) continue;
        if (tryAdd([["koekken", P(rw.side, rw.k, end + sg * (g - 380), 290 + 600 + 900), lod ? (sg < 0 ? 180 : 0) : sg < 0 ? 90 : 270, { w: 1800, vinkel: true }]], 20)) { vinkel = true; break; } } }
    if (rw && medOe && !harOe && !vinkel) { const rot = ROT[rw.side];
      if (rw.free >= 3500) for (const dt of [0, 500, -500, 1000, -1000]) if (tryAdd([["koekkenoe", P(rw.side, rw.k, (rw.a + rw.b) / 2 + dt, 2410), rot]], 250)) { oe = "ø"; break; }
      if (!oe && rw.free >= 2700) { const L = Math.max(1200, Math.min(1800, Math.round((rw.free - 260 - 900) / 100) * 100)); for (const t of [rw.b + 490, rw.a - 490]) if (tryAdd([["koekkenoe", P(rw.side, rw.k, t, 290 + L / 2), (rot + 90) % 360, { w: L, halvoe: true }]], 20)) { oe = "halvø"; rw[t > rw.b ? "b" : "a"] = t + (t > rw.b ? 450 : -450); break; } } }
    let free = [];
    for (const z of zones) { if (z !== kz || !rw) { free.push(z.rect); continue; } const K = norm(P(rw.side, rw.k, rw.a - 400, 0), P(rw.side, rw.k, rw.b + 400, oe === "ø" ? 3900 : 2400)), rest = cut(z.rect, K); if (rest) free.push(rest); }
    free = free.flatMap((q) => (long(q) >= 6700 && short(q) >= 2800 ? (wd(q) >= dp(q) ? [{ ...q, x1: q.x0 + wd(q) / 2 }, { ...q, x0: q.x0 + wd(q) / 2 }] : [{ ...q, y1: q.y0 + dp(q) / 2 }, { ...q, y0: q.y0 + dp(q) / 2 }]) : [q]));
    const kc = rw ? P(rw.side, rw.k, (rw.a + rw.b) / 2, 600) : [(bb.x0 + bb.x1) / 2, (bb.y0 + bb.y1) / 2], dist = (q) => Math.hypot((q.x0 + q.x1) / 2 - kc[0], (q.y0 + q.y1) / 2 - kc[1]);
    const canDine = free.filter((q) => short(q) >= 2300 && long(q) >= 2800).sort((p, q) => dist(p) - dist(q)), canSofa = free.filter((q) => short(q) >= 3350).sort((p, q) => mod(q) - mod(p) || dist(q) - dist(p));
    let sofa = null, dine = null;
    if (canSofa.length === 1 && canDine.length >= 2) { sofa = canSofa[0]; dine = canDine.find((q) => q !== sofa); } else { dine = canDine[0] || null; sofa = canSofa.find((q) => q !== dine) || null; }
    if (dine) { const q = insetR(dine), cx = (q.x0 + q.x1) / 2, cy = (q.y0 + q.y1) / 2, rot = wd(q) >= dp(q) ? 0 : 90; let ok = false; for (const [dx, dy] of [[0, 0], [400, 0], [-400, 0], [0, 400], [0, -400], [800, 0], [-800, 0], [0, 800], [0, -800]]) if ((ok = tryAdd([["spisebord", [cx + dx, cy + dy], rot]]) || tryAdd([["spisebord", [cx + dx, cy + dy], 90 - rot]]))) break; if (ok) zoner.push("spiseplads"); }
    if (sofa) { const q = insetR(sofa), opp = { n: "s", s: "n", e: "w", w: "e" }; let ok = false;
      const sides = ["n", "s", "e", "w"].map((sd) => { const v = sd === "e" || sd === "w", k = sd === "n" ? q.y1 : sd === "s" ? q.y0 : sd === "e" ? q.x1 : q.x0, mid = v ? (q.y0 + q.y1) / 2 : (q.x0 + q.x1) / 2, depth = v ? wd(q) : dp(q), out = sd === "n" || sd === "e" ? 1 : -1, wall = !inR(...(v ? [k + out * 400, mid] : [mid, k + out * 400])); return { sd, k, mid, depth, wall }; }).sort((p, q2) => q2.wall - p.wall || q2.depth - p.depth);
      for (const full of [true, false]) { for (const z of sides) { const dS = Math.min(z.depth - 470, 3300); for (const dt of [0, 400, -400, 800, -800]) { const list = [["sofa", P(z.sd, z.k, z.mid + dt, dS), ROT[opp[z.sd]]], ["sofabord", P(z.sd, z.k, z.mid + dt, dS - 1050), ROT[z.sd] % 180]]; if (full) list.push(["tvbord", P(z.sd, z.k, z.mid + dt, 220), ROT[z.sd]]); if ((ok = tryAdd(list))) break; } if (ok) break; } if (ok) break; }
      if (ok) zoner.push("sofagruppe"); }
    // En zone, der bliver til overs, får to lænestole (læsekrog), så den ikke står tom
    for (const q of free) { if (q === dine || q === sofa || short(q) < 2200 || long(q) < 2600) continue; const cx = (q.x0 + q.x1) / 2, cy = (q.y0 + q.y1) / 2, lx = wd(q) >= dp(q); let n = 0; for (const sg of [-1, 1]) if (tryAdd([["lænestol", lx ? [cx + sg * 700, cy] : [cx, cy + sg * 700], lx ? (sg < 0 ? 270 : 90) : sg < 0 ? 0 : 180]], 100)) n++; if (n) { zoner.push("læsekrog"); break; } }
    return { m, oe: vinkel ? "vinkel" : oe, zoner, vinkelIkke: !!opt.vinkel && !vinkel && !harOe }; };
  let res = stil(true); if (!res.zoner.includes("spiseplads") && res.oe && !harOe) { const uden = stil(false); if (uden.zoner.includes("spiseplads")) res = uden; }
  return { m: res.m, fakes: [], oe: res.oe, zoner: res.zoner, row, vinkelIkke: res.vinkelIkke };
}

// ---------------- Fra rumfordeling til hus ----------------
const openingAt = (w, o) => { const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1; return { x: w.x1 + ((w.x2 - w.x1) / L) * o.pos, y: w.y1 + ((w.y2 - w.y1) / L) * o.pos }; };
/**
 * Byg huset ud fra rumfordelingen. Q0 er huset før (til møbler og genbrug af døre).
 * Returnerer { m, rum: [{ id, navn, role, m2 }] } – eller null, hvis det ikke bliver et gyldigt hus.
 */
function toModel(Q, Q0, opt = {}) {
  const m0 = Q.m, E = edgeRuns(Q), live = liveRooms(Q), R = (id) => Q.rooms[id];
  for (const e of E) if (e.t === 2 && e.p >= 0 && e.p === e.q) return null;           // et rum må ikke gå gennem en ydervæg
  // Kun rum, forslaget ændrer, skal leve op til mindstemålene: et lille bad eller værelse, der står, som det altid har gjort, må ikke koste hele forslaget
  const urort = (r) => { const o = Q0.rooms[r.id]; return !!o && o.role === r.role && !r.omdannet && Math.abs(grossOf(Q, r.id) - grossOf(Q0, r.id)) < 0.05; };
  for (const r of live) if (!urort(r) && !roomOk(Q, r, E)) return null;
  // Indervægge: hvor to forskellige rum mødes (og indervægge, der står i husets yderkant)
  const need = E.filter((e) => (e.p >= 0 && e.q >= 0 && e.p !== e.q && e.t !== 2) || ((e.p < 0 || e.q < 0) && e.t === 1)).sort((p, q) => p.v - q.v || p.k - q.k || p.a - q.a), segs = [];
  for (const e of need) { const l = segs[segs.length - 1]; if (l && l.v === e.v && l.k === e.k && e.a <= l.b + 1) l.b = Math.max(l.b, e.b); else segs.push({ v: e.v, k: e.k, a: e.a, b: e.b }); }
  const tInt = m0.walls.find((w) => w.type === "int")?.thickness || INT_T;
  // Hvad sker der med de gamle rum? cover: gammelt rum → nye rum, inv: nyt rum → gamle rum
  const cover = {}, inv = {}; { const { nx, ny, xs, ys } = Q.g; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = Q.cell[j * nx + i]; if (c < 0) continue; const o = roomAt(Q0, (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2); if (o >= 0) { (cover[o] ||= new Set()).add(c); (inv[c] ||= new Set()).add(o); } } }
  const same = (o, r) => o.role === r.role || (r.role === "alrum" && LIVE.has(o.role)), stays = (oid) => { const cs = cover[oid]; if (!cs || cs.size !== 1) return false; const r = R([...cs][0]), o = Q0.rooms[oid]; if (o.role === "ude" || o.role === "andet") return true; if (!same(o, r)) return false; return inv[r.id].size === 1 && Math.abs(grossOf(Q, r.id) - grossOf(Q0, oid)) < 0.3; };
  // Køkkenet bliver stående i et nyt køkken-alrum (vand og afløb røres ikke) – medmindre forslaget flytter det
  const fixStays = (oid, t) => { const cs = cover[oid]; return !Q.facts?.koekkenFlyt && KFIX.has(t.type) && cs?.size === 1 && R([...cs][0]).role === "alrum" && ["koekken", "alrum"].includes(Q0.rooms[oid].role); };
  const kept = (m0.items || []).filter((t) => { const o = roomAt(Q0, t.x, t.y); return o < 0 || stays(o) || fixStays(o, t); }), fixBoxes = kept.filter((t) => KFIX.has(t.type)).map(boxOf);
  const walls = m0.walls.filter((w) => w.type !== "int").map(clone), ints = segs.map((s) => ({ s, w: s.v ? { x1: s.k, y1: s.a, x2: s.k, y2: s.b, thickness: tInt, type: "int", openings: [] } : { x1: s.a, y1: s.k, x2: s.b, y2: s.k, thickness: tInt, type: "int", openings: [] } }));
  // Døre
  const old = []; for (const w of m0.walls) if (w.type === "int") for (const o of w.openings || []) if (o.type === "door") old.push({ ...openingAt(w, o), width: o.width, v: Math.abs(w.x1 - w.x2) <= 5 });
  const blocked = (s, c, width) => fixBoxes.some((b) => (s.v ? b.x0 < s.k + 500 && b.x1 > s.k - 500 && b.y0 < c + width / 2 + 150 && b.y1 > c - width / 2 - 150 : b.y0 < s.k + 500 && b.y1 > s.k - 500 && b.x0 < c + width / 2 + 150 && b.x1 > c - width / 2 - 150));
  const free = (iw, c, width) => c - width / 2 >= iw.s.a + 120 && c + width / 2 <= iw.s.b - 120 && iw.w.openings.every((o) => Math.abs(o.pos - (c - iw.s.a)) >= (o.width + width) / 2 + 150);
  const put = (seg, c, width, extra = {}) => { const iw = ints.find((x) => x.s.v === seg.v && x.s.k === seg.k && x.s.a <= seg.a + 1 && x.s.b >= seg.b - 1); if (!iw || !free(iw, c, width) || (extra.ny && blocked(iw.s, c, width))) return false; iw.w.openings.push({ type: "door", width, height: 2100, sill: 0, pos: Math.round(c - iw.s.a), ...extra }); iw.w.openings.sort((p, q) => p.pos - q.pos); return true; };
  const links = new Set(), linked = (a, b) => links.has(Math.min(a, b) + ":" + Math.max(a, b));
  const door = (a, b) => { if (linked(a, b)) return true; const ra = R(a), rb = R(b), both = LIVE.has(ra.role) && LIVE.has(rb.role) && ra.role !== "koekken" && rb.role !== "koekken", width = both ? 1800 : [ra.role, rb.role].some((x) => x === "bad" || x === "wc" || x === "depot") ? 800 : 900, sg = sharedSegs(E, a, b), bb = bboxOf(Q, b), tx = (bb.x0 + bb.x1) / 2, ty = (bb.y0 + bb.y1) / 2;
    for (const s of sg) for (const d of old) { if (d.used || d.v !== s.v || Math.abs((s.v ? d.x : d.y) - s.k) > TOL) continue; const c0 = s.v ? d.y : d.x; if (c0 < s.a || c0 > s.b) continue; let c = c0, wd = both ? d.width : Math.min(d.width, width + 100); if (c0 - d.width / 2 < s.a + 100 || c0 + d.width / 2 > s.b - 100) { if (s.b - s.a > 1500) continue; wd = Math.min(wd, s.b - s.a - 260); if (wd < 600) continue; c = Math.max(s.a + 130 + wd / 2, Math.min(s.b - 130 - wd / 2, c0)); }   /* en dør i en kort væg (skab, lille bad) beholdes */ if (put(s, c, wd)) { d.used = true; links.add(Math.min(a, b) + ":" + Math.max(a, b)); return true; } }
    for (const s of sg) { const L = s.b - s.a, wd = Math.min(width, L - 360); if (wd < 700) continue; const cs = [s.a + 300 + wd / 2, s.b - 300 - wd / 2, (s.a + s.b) / 2].filter((c) => c - wd / 2 >= s.a + 150 && c + wd / 2 <= s.b - 150).sort((p, q) => Math.abs(p - (s.v ? ty : tx)) - Math.abs(q - (s.v ? ty : tx)));
      for (const c of cs.length ? cs : [(s.a + s.b) / 2]) if (put(s, c, wd, { ny: true })) { links.add(Math.min(a, b) + ":" + Math.max(a, b)); return true; } }
    return false; };
  const inner = live.filter((r) => r.role !== "ude"), root = inner.find((r) => r.role === "entre") || inner.find((r) => r.role === "gang") || [...inner].sort((p, q) => grossOf(Q, q.id) - grossOf(Q, p.id)).find((r) => LIVE.has(r.role)) || inner[0];
  if (!root) return null; const reached = new Set([root.id]);
  const noDoor = new Set(), sideAf = (d) => [roomAt(Q, d.x - (d.v ? 200 : 0), d.y - (d.v ? 0 : 200)), roomAt(Q, d.x + (d.v ? 200 : 0), d.y + (d.v ? 0 : 200))];
  const glDoer = (a, b) => old.some((d) => { const [p, q] = sideAf(d); return (p === a && q === b) || (p === b && q === a); });   // står der allerede en dør mellem de to, er væggen lang nok
  const grow = (okRoom, okParent) => { for (;;) { let best = null; for (const r of inner) { if (reached.has(r.id) || !okRoom(r)) continue; for (const pid of reached) { const p = R(pid); if (!okParent(r, p) || noDoor.has(r.id + ":" + pid)) continue; const len = maxShared(E, r.id, pid); if (len < 1060 && !glDoer(r.id, pid)) continue; const sc = (CIRC.has(p.role) ? 100 : LIVE.has(p.role) ? 50 : 10) + Math.min(len, 3000) / 100; if (!best || sc > best.sc) best = { r, p, sc }; } }
      if (!best) return; if (!door(best.r.id, best.p.id)) { noDoor.add(best.r.id + ":" + best.p.id); continue; } reached.add(best.r.id); } };
  grow((r) => CIRC.has(r.role), (r, p) => CIRC.has(p.role));
  grow((r) => CIRC.has(r.role) || LIVE.has(r.role), (r, p) => CIRC.has(p.role) || LIVE.has(p.role));
  for (let pass = 0; pass < 3; pass++) { grow((r) => r.via == null, (r, p) => CIRC.has(p.role)); grow((r) => r.via != null, (r, p) => p.id === r.via); }
  grow((r) => r.via == null && r.role !== "bad", (r, p) => LIVE.has(p.role));
  grow((r) => r.via != null, (r, p) => p.id === r.via);
  // Sidste udvej: et rum, der kun ligger op ad et andet værelse, får dør derfra (gennemgang – som det ofte er i ældre huse)
  const foerGennem = new Set(reached); grow((r) => r.via == null, (r, p) => !["bad", "wc", "ude", "depot"].includes(p.role)); const gennemgang = inner.filter((r) => !foerGennem.has(r.id) && reached.has(r.id)).map((r) => r.id);
  // Et rum, der heller ikke har dør på tegningen i dag (et skab, en skakt), og som ikke røres, må gerne stå uden
  if (inner.some((r) => !reached.has(r.id) && !(urort(r) && !old.some((d) => sideAf(d).includes(r.id))))) return null;
  // Ekstra døre: gang/entré direkte ind i opholdsrummet, og bryggers til køkkenet
  for (const r of inner) for (const p of inner) { if (r.id >= p.id && !(r.role === "bryggers")) continue; const pair = (CIRC.has(r.role) && (p.role === "alrum" || p.role === "stue")) || (CIRC.has(p.role) && (r.role === "alrum" || r.role === "stue")) || (r.role === "bryggers" && (p.role === "alrum" || p.role === "koekken")); if (pair && !linked(r.id, p.id) && maxShared(E, r.id, p.id) >= 1200) door(r.id, p.id); }
  // Udhus, garage o.l. beholder deres døre
  for (const d of old) { if (d.used) continue; const a = roomAt(Q, d.x - (d.v ? 200 : 0), d.y - (d.v ? 0 : 200)), b = roomAt(Q, d.x + (d.v ? 200 : 0), d.y + (d.v ? 0 : 200)); if (a < 0 || b < 0 || a === b || (R(a).role !== "ude" && R(b).role !== "ude")) continue; const s = sharedSegs(E, a, b).find((x) => x.v === d.v && Math.abs(x.k - (d.v ? d.x : d.y)) <= TOL && (d.v ? d.y : d.x) > x.a && (d.v ? d.y : d.x) < x.b); if (s && put(s, d.v ? d.y : d.x, d.width)) d.used = true; }
  walls.push(...ints.map((x) => x.w));

  // Lys: opholdsrum skal have glas svarende til ca. 10 % af gulvet; det store opholdsrum får dør til haven
  const extW = walls.filter((w) => w.type !== "int"), onLine = (run) => extW.filter((w) => (Math.abs(w.x1 - w.x2) <= 5) === run.v && Math.abs((run.v ? w.x1 : w.y1) - run.k) <= TOL);
  const cOf = (w, o) => { const p = openingAt(w, o); return Math.abs(w.x1 - w.x2) <= 5 ? p.y : p.x; };
  const inRun = (run) => onLine(run).flatMap((w) => (w.openings || []).map((o) => ({ w, o, c: cOf(w, o) }))).filter((x) => x.c > run.a && x.c < run.b);
  const spot = (run, width) => { const occ = onLine(run).flatMap((w) => (w.openings || []).map((o) => { const c = cOf(w, o); return [c - o.width / 2 - 350, c + o.width / 2 + 350]; })).sort((p, q) => p[0] - q[0]); let best = null, cur = run.a + 450; for (const [a0, b] of [...occ, [run.b - 450, Infinity]]) { const a = Math.min(a0, run.b - 450); if (a - cur >= width && (!best || a - cur > best[1] - best[0])) best = [cur, a]; cur = Math.max(cur, b); } return best ? (best[0] + best[1]) / 2 : null; };
  const addExt = (run, c, o) => { const w = onLine(run).find((x) => { const a = Math.min(run.v ? x.y1 : x.x1, run.v ? x.y2 : x.x2), b = Math.max(run.v ? x.y1 : x.x1, run.v ? x.y2 : x.x2); return c - o.width / 2 >= a + 150 && c + o.width / 2 <= b - 150; }); if (!w) return false; const s = run.v ? w.y1 : w.x1, dir = (run.v ? w.y2 - w.y1 : w.x2 - w.x1) >= 0 ? 1 : -1; (w.openings ||= []).push({ ...o, pos: Math.round((c - s) * dir), ny: true }); w.openings.sort((p, q) => p.pos - q.pos); return true; };
  const entrSide = extRunsOf(E, root.id)[0]?.side, glassOf = (o) => (o.width * (o.type === "door" ? (o.glas ? o.height * 0.7 : 0) : o.height)) / 1e6;
  const onHave = (r) => !!opt.haveside && extRunsOf(E, r.id).some((e) => e.side === opt.haveside && e.b - e.a >= 1200);
  const main = [...inner].filter((r) => LIVE.has(r.role)).sort((p, q) => (q.role === "alrum") - (p.role === "alrum") || onHave(q) - onHave(p) || grossOf(Q, q.id) - grossOf(Q, p.id))[0];
  for (const r of inner) { if (!HAB.has(r.role)) continue; const runs = extRunsOf(E, r.id).sort((p, q) => (q.b - q.a) - (p.b - p.a)), area = grossOf(Q, r.id) * 0.92;
    if (r.ny || r.omdannet) for (const run of runs) for (const x of inRun(run)) if (x.o.type !== "door" && x.o.width < 800 && x.c - 600 >= run.a + 300 && x.c + 600 <= run.b - 300 && inRun(run).every((y) => y === x || y.o === x.o || Math.abs(y.c - x.c) >= (y.o.width + 1200) / 2 + 300)) Object.assign(x.o, { width: 1200, height: 1200, sill: 900, ny: true });
    if (main && r.id === main.id && opt.have !== false) { const hv = opt.haveside || null, doorOn = (run) => inRun(run).some((x) => x.o.type === "door"), any = runs.some(doorOn), gRuns = runs.filter((run) => run.side === hv);
      const tryDoor = (list) => { for (const run of list) { const c = spot(run, 1800); if (c != null && addExt(run, c, { type: "door", width: 1800, height: 2100, sill: 0, style: "skyde", glas: true })) return true; } return false; };
      const tryWin = (list) => { const win = list.flatMap((run) => inRun(run)).filter((x) => x.o.type !== "door" && x.o.width >= 1100).sort((p, q) => q.o.width - p.o.width)[0]; if (!win) return false; Object.assign(win.o, { type: "door", height: 2100, sill: 0, style: "terrasse", glas: true, ny: true }); return true; };
      const rest = [...runs].sort((p, q) => (p.side === entrSide) - (q.side === entrSide) || (q.b - q.a) - (p.b - p.a)), notEntr = rest.filter((run) => run.side !== entrSide);
      if (hv && gRuns.length && !gRuns.some(doorOn) && (!any || opt.haveSikker)) { if (!(tryDoor(gRuns) || tryWin(gRuns)) && !any) tryDoor(rest) || tryWin(notEntr); }
      else if (!any) tryDoor(rest) || tryWin(notEntr); }
    let glas = runs.reduce((s, run) => s + inRun(run).reduce((q, x) => q + glassOf(x.o), 0), 0), tries = 0;
    while (glas < area * (LIVE.has(r.role) ? opt.glasMaal || 0.1 : 0.1) && tries++ < 4) { let done = false; for (const run of runs) { const wd = run.b - run.a > 3600 ? 1500 : 1200, c = spot(run, wd); if (c != null && addExt(run, c, { type: "window", width: wd, height: 1200, sill: 900 })) { glas += (wd * 1200) / 1e6; done = true; break; } } if (!done) break; }
  }
  if (opt.bryggersDoer) for (const r of inner.filter((x) => x.role === "bryggers")) { const runs = extRunsOf(E, r.id); if (runs.some((run) => inRun(run).some((x) => x.o.type === "door"))) continue; for (const run of runs) { const c = spot(run, 900); if (c != null && addExt(run, c, { type: "door", width: 900, height: 2100, sill: 0, style: "glas" })) break; } }

  // Rumnavne
  const labels = live.map((r) => { const b = bboxOf(Q, r.id), br = bigRect(Q, r.id), c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2], p = roomAt(Q, c[0], c[1]) === r.id ? c : [(br.x0 + br.x1) / 2, (br.y0 + br.y1) / 2]; return { x: Math.round(p[0]), y: Math.round(p[1]), text: r.name }; });
  // Møbler: det, der står i uændrede rum, bliver stående; resten indrettes efter rummets nye brug
  let m = { ...clone({ ...m0, walls: [], labels: [], items: [] }), walls, labels, items: kept.map(clone) };
  delete m.rooms; delete m.plan; delete m.program; if (m.meta?.rum) delete m.meta.rum;
  const oldAt = (k) => { const i = k % Q.g.nx, j = (k - i) / Q.g.nx; return roomAt(Q0, (Q.g.xs[i] + Q.g.xs[i + 1]) / 2, (Q.g.ys[j] + Q.g.ys[j + 1]) / 2); };
  const inset = insetR, fakes = [], indret = {};
  for (const r of inner) {
    if (r.role === "alrum" || (r.role === "stue" && r.ny && r.samlet)) { if ([...(inv[r.id] || [])].every(stays)) continue; const zones = [];
      for (const oid of inv[r.id] || []) { const T = { ...Q, cell: Q.cell.map((c, k) => (c === r.id && oldAt(k) === oid ? r.id : -1)) }, br = bigRect(T, r.id); if (br && br.a >= 4e6) zones.push({ oid, role: Q0.rooms[oid].role, rect: br }); }
      const K0 = Q0.rooms.find((o) => o.role === "koekken"), kOld = K0 && (m0.items || []).find((t) => t.type === "koekken" && roomAt(Q0, t.x, t.y) === K0.id), kb = K0 && bboxOf(Q0, K0.id);
      const res = indretAlrum(m, Q, r, zones, opt, kOld ? [kOld.x, kOld.y] : kb ? [(kb.x0 + kb.x1) / 2, (kb.y0 + kb.y1) / 2] : null, E, (x, y) => roomAt(Q0, x, y)); if (r.role === "alrum" && Q.facts?.koekkenFlyt && !res.row) return null; m = res.m; fakes.push(...res.fakes); if (r.role === "alrum") Object.assign(indret, { oe: res.oe, zoner: res.zoner, vinkelIkke: res.vinkelIkke }); else indret.stue = res.zoner;
      continue; }
    if ([...(inv[r.id] || [])].some(stays)) continue;
    const br = bigRect(Q, r.id); if (!br) continue;
    if (r.walkin) { const b = inset(br), lx = b.x1 - b.x0 >= b.y1 - b.y0; for (const f of [0.28, 0.72]) m = addItem(m, "garderobe", lx ? [b.x0 + (b.x1 - b.x0) * f, b.y1 - 320] : [b.x0 + 320, b.y0 + (b.y1 - b.y0) * f], { rot: lx ? 0 : 90 }); continue; }
    if (FURN[r.role]) fakes.push({ name: FURN[r.role], bbox: inset(br) });
  }
  m = autoFurnish(m, fakes);
  for (const r of inner.filter((x) => x.kontor)) { const b = inset(bigRect(Q, r.id)); m = addItem(m, "reol", [b.x0 + 450, (b.y0 + b.y1) / 2], { rot: 90 }); if (r.gaest && b.x1 - b.x0 > 2600 && b.y1 - b.y0 > 2600) m = addItem(m, "seng1", [b.x1 - 520, b.y0 + 1050]); }
  for (const r of inner.filter((x) => x.role === "sove")) { const b = inset(bigRect(Q, r.id)); if (!Q.rooms.some((x) => x.walkin && x.via === r.id && grossOf(Q, x.id)) && !m.items.some((t) => t.type === "garderobe" && roomAt(Q, t.x, t.y) === r.id)) m = addItem(m, "garderobe", b.x1 - b.x0 >= b.y1 - b.y0 ? [b.x0 + 350, (b.y0 + b.y1) / 2] : [(b.x0 + b.x1) / 2, b.y0 + 350], { rot: b.x1 - b.x0 >= b.y1 - b.y0 ? 90 : 0 }); }
  try { if (!validateModel(m).ok) return null; } catch { return null; }
  const nr = namedRooms(m); if (nr.length !== live.length) return null;
  const rum = live.map((r) => { const hit = nr.find((x) => roomAt(Q, x.lx ?? x.x, x.ly ?? x.y) === r.id); return { id: r.id, navn: hit?.navn || r.navn, role: r.role, m2: hit?.area ?? Math.round(grossOf(Q, r.id) * 9) / 10, ny: !!r.ny || !!r.omdannet, sider: new Set(extRunsOf(E, r.id).map((e) => e.side)).size, bbox: bboxOf(Q, r.id) }; });
  return { m, rum, indret, gennemgang };
}

// ---------------- Greb: de træk, en planløsning sættes sammen af ----------------
const firstOf = (Q, ...roles) => liveRooms(Q).filter((r) => roles.includes(r.role)).sort((p, q) => grossOf(Q, q.id) - grossOf(Q, p.id))[0];
const repaint = (Q, from, to) => { for (let k = 0; k < Q.cell.length; k++) if (Q.cell[k] === from) Q.cell[k] = to; };
const netOf = (Q, r) => r.net || Math.round(grossOf(Q, r.id) * 9) / 10;
const adopt = (Q, T) => Object.assign(Q, { g: T.g, cell: T.cell, rooms: T.rooms, ex: T.ex, ey: T.ey, facts: T.facts });
const isRect = (Q, id) => { const b = bboxOf(Q, id); return !!b && Math.abs(((b.x1 - b.x0) * (b.y1 - b.y0)) / 1e6 - grossOf(Q, id)) < 0.05; };
// Må en ny væg ende her? Ikke midt i et vindue eller en yderdør.
const hitsOpening = (Q, v, k, a, b) => Q.m.walls.some((w) => w.type !== "int" && (Math.abs(w.x1 - w.x2) <= 5) !== v && [a, b].some((e) => Math.abs((v ? w.y1 : w.x1) - e) <= TOL) && (w.openings || []).some((o) => { const p = openingAt(w, o); return Math.abs((v ? p.x : p.y) - k) < o.width / 2 + 250; }));
const strip = (bb, side, d) => (side === "e" ? { x0: bb.x1, x1: bb.x1 + d, y0: bb.y0, y1: bb.y1 } : side === "w" ? { x0: bb.x0 - d, x1: bb.x0, y0: bb.y0, y1: bb.y1 } : side === "n" ? { x0: bb.x0, x1: bb.x1, y0: bb.y1, y1: bb.y1 + d } : { x0: bb.x0, x1: bb.x1, y0: bb.y0 - d, y1: bb.y0 });
/** Læg netlinjen ved stribens yderkant og ret striben til. Returnerer null, hvis væggen ville ende i et vindue. */
function cutStrip(T, bb, side, d) { const r = strip(bb, side, d), v = side === "e" || side === "w", want = side === "e" ? r.x1 : side === "w" ? r.x0 : side === "n" ? r.y1 : r.y0, k = line(T, v ? "x" : "y", want);
  if (side === "e") r.x1 = k; else if (side === "w") r.x0 = k; else if (side === "n") r.y1 = k; else r.y0 = k;
  return hitsOpening(T, v, k, v ? r.y0 : r.x0, v ? r.y1 : r.x1) ? null : r; }
const roomsIn = (Q, r) => { const { nx, ny, xs, ys } = Q.g, out = new Set(); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2; if (cx > r.x0 && cx < r.x1 && cy > r.y0 && cy < r.y1) out.add(Q.cell[j * nx + i]); } return [...out]; };

/** Køkken-alrum: køkkenet og opholdsrummene op ad det bliver ét rum. mode: "direct" (alle naboer), "big" (kun den største), "wing" (også rum i næste led). */
const gAlrum = (mode = "direct") => (Q) => {
  const K = firstOf(Q, "koekken") || firstOf(Q, "alrum"); if (!K) return false;
  const E = edgeRuns(Q), cand = (set) => liveRooms(Q).filter((r) => !set.includes(r) && LIVE.has(r.role) && set.some((s) => maxShared(E, s.id, r.id) >= 1200)).sort((p, q) => grossOf(Q, q.id) - grossOf(Q, p.id));
  let group = [K, ...cand([K])]; if (mode === "big") group = group.slice(0, 2); if (mode === "wing") group.push(...cand(group));
  if (group.length < 2) return K.role === "alrum" ? undefined : false;   // huset har køkken-alrum i forvejen: resten af grebene kan stadig bruges
  const id = addRoom(Q, "Køkken-alrum", "alrum"); Q.facts.alrum = { mode, af: group.map((r) => ({ navn: r.navn, m2: netOf(Q, r) })), koekken: K.navn, koekkenM2: netOf(Q, K) };
  for (const r of group) repaint(Q, r.id, id);
};
/** Forældreafdeling: værelset op ad badet bliver soveværelse med dør til badet – evt. med walk-in taget fra opholdsrummet ved siden af. */
const gSuite = (pick = 0, walkin = false) => (Q) => {
  const B = firstOf(Q, "bad"); if (!B) return false; const E = edgeRuns(Q);
  const bed = liveRooms(Q).filter((r) => (r.role === "vaer" || r.role === "sove") && maxShared(E, r.id, B.id) >= 1200).sort((p, q) => grossOf(Q, q.id) - grossOf(Q, p.id))[pick]; if (!bed) return false;
  Q.facts.suite = { bed: bed.navn, m2: netOf(Q, bed), bad: B.navn }; Object.assign(bed, { name: "Soveværelse", navn: "Soveværelse", role: "sove", omdannet: true }); B.via = bed.id;
  for (const r of liveRooms(Q)) if (r !== bed && r.role === "sove") Object.assign(r, { name: "Værelse", navn: "Værelse", role: "vaer", omdannet: true });   // kun ét soveværelse
  if (!walkin) return;
  const bb = bboxOf(Q, bed.id); if (!isRect(Q, bed.id)) return false;
  for (const d of [1500, 1300, 1800]) for (const side of ["e", "w", "n", "s"]) { const T = fork(Q), r = cutStrip(T, bb, side, d); if (!r) continue; const ids = roomsIn(T, r); if (!ids.length || ids.some((c) => c < 0 || !LIVE.has(T.rooms[c].role))) continue;
    const wid = addRoom(T, "Walk-in", "depot", { walkin: true, via: bed.id }); paint(T, r, wid); const E2 = edgeRuns(T); if (![wid, ...ids].every((c) => roomOk(T, T.rooms[c], E2)) || maxShared(E2, wid, bed.id) < 1060) continue;
    T.facts.suite.walkin = { fra: Q.rooms[ids[0]].navn }; adopt(Q, T); return; }
  return false;
};
// Går en yderdør (hoveddøren) ind i rummet?
const yderDoer = (Q, id) => Q.m.walls.some((w) => w.type !== "int" && (w.openings || []).some((o) => { if (o.type !== "door") return false; const p = openingAt(w, o), v = Math.abs(w.x1 - w.x2) <= 5; return [250, -250].some((d) => roomAt(Q, p.x + (v ? d : 0), p.y + (v ? 0 : d)) === id); }));
/** Wc'et vokser ind i naborummet og bliver et bad med bruser. */
const gBad2 = (navn = "Børnebad") => (Q) => {
  const W = liveRooms(Q).filter((r) => r.role === "wc").sort((p, q) => grossOf(Q, p.id) - grossOf(Q, q.id))[0]; if (!W) return false;
  const bb = bboxOf(Q, W.id), OK = ["gang", "entre", "vaer", "sove", "depot", "kontor", "bryggers"]; let best = null;
  for (const side of ["n", "s", "e", "w"]) { const v = side === "e" || side === "w", arr = v ? Q.g.xs : Q.g.ys, edge = side === "e" ? bb.x1 : side === "w" ? bb.x0 : side === "n" ? bb.y1 : bb.y0, sg = side === "e" || side === "n" ? 1 : -1;
    for (const d of [...new Set([...arr.map((a) => (a - edge) * sg).filter((x) => x >= 500 && x <= 1800), 1200])]) { const T = fork(Q), r = cutStrip(T, bb, side, d); if (!r) continue; const ids = roomsIn(T, r); if (!ids.length || ids.some((c) => c < 0 || !OK.includes(T.rooms[c].role))) continue;
      const before = Object.fromEntries(ids.map((c) => [c, grossOf(T, c)])); paint(T, r, W.id); Object.assign(T.rooms[W.id], { name: navn, navn, role: "bad", omdannet: true }); const E2 = edgeRuns(T), g = grossOf(T, W.id);
      if (g < 3.9 || ids.some((c) => grossOf(T, c) < 0.5) || yderDoer(T, W.id) || E2.some((e) => e.t === 2 && e.p === W.id && e.q === W.id) || ![W.id, ...ids].every((c) => roomOk(T, T.rooms[c], E2))) continue;
      const pen = ids.reduce((s, c) => s + (before[c] - grossOf(T, c)) * (CIRC.has(T.rooms[c].role) ? 1 : 3), 0) + Math.abs(g - 4.6);
      if (!best || pen < best.pen) { T.facts.bad2 = { fra: W.navn, foer: netOf(Q, W), navn, af: ids.map((c) => Q.rooms[c].navn) }; best = { pen, T }; } } }
  if (!best) return false; adopt(Q, best.T);
};
/** Badet har kun dør fra et værelse: gangen forlænges gennem naboværelset, så badet får dør fra gangen. */
const gGangBad = () => (Q) => {
  const B = firstOf(Q, "bad"); if (!B) return false; const E = edgeRuns(Q); if (liveRooms(Q).some((r) => CIRC.has(r.role) && maxShared(E, r.id, B.id) >= 1060)) return;
  for (const H of liveRooms(Q).filter((r) => r.role === "gang" && isRect(Q, r.id))) { const hb = bboxOf(Q, H.id), hz = hb.x1 - hb.x0 >= hb.y1 - hb.y0;
    for (const dir of [-1, 1]) { const nid = hz ? roomAt(Q, dir < 0 ? hb.x0 - 300 : hb.x1 + 300, (hb.y0 + hb.y1) / 2) : roomAt(Q, (hb.x0 + hb.x1) / 2, dir < 0 ? hb.y0 - 300 : hb.y1 + 300); if (nid < 0 || !["vaer", "sove", "kontor", "depot"].includes(Q.rooms[nid].role)) continue;
      const nb = bboxOf(Q, nid), r = hz ? { x0: dir < 0 ? nb.x0 : hb.x1, x1: dir < 0 ? hb.x0 : nb.x1, y0: hb.y0, y1: hb.y1 } : { x0: hb.x0, x1: hb.x1, y0: dir < 0 ? nb.y0 : hb.y1, y1: dir < 0 ? hb.y0 : nb.y1 };
      const T = fork(Q); if (!paint(T, r, H.id, [nid])) continue; const E2 = edgeRuns(T); if (maxShared(E2, H.id, B.id) < 1060 || !roomOk(T, T.rooms[nid], E2)) continue;
      T.facts.gangbad = { fra: Q.rooms[nid].navn, m2: netOf(Q, Q.rooms[nid]), bad: B.navn }; adopt(Q, T); return; } }
  return false;
};
const others = (Q) => liveRooms(Q).filter((r) => (r.role === "stue" || r.role === "spise") ).sort((p, q) => grossOf(Q, q.id) - grossOf(Q, p.id));
const conv = (Q, r, navn, role, extra = {}) => { (Q.facts.konv ||= []).push({ fra: r.navn, m2: netOf(Q, r), til: navn }); Object.assign(r, { fraNavn: r.navn, name: navn, navn, role, omdannet: true, ...extra }); };
/** Bryggerset må ikke miste sin adgang: har det hverken gang eller opholdsrum som nabo, lægges det lille omdannede naborum til, så det får dør fra gangen. */
const gBryggers = () => (Q) => { const E = edgeRuns(Q), adg = (id) => liveRooms(Q).some((h) => (CIRC.has(h.role) || LIVE.has(h.role)) && maxShared(E, id, h.id) >= 1060);
  for (const B of liveRooms(Q).filter((r) => r.role === "bryggers")) { if (adg(B.id)) continue; const N = liveRooms(Q).find((r) => r.omdannet && r.fraNavn && ["kontor", "vaer"].includes(r.role) && grossOf(Q, r.id) < 9 && maxShared(E, B.id, r.id) >= 1200 && adg(r.id)); if (!N) return false;
    Q.facts.konv = (Q.facts.konv || []).filter((k) => k.fra !== N.fraNavn); Q.facts.bryggers = { af: N.fraNavn, m2: Math.round((grossOf(Q, N.id) + grossOf(Q, B.id)) * 9) / 10 }; if (Q.facts.gang) for (const g of Q.facts.gang) if (g.tilId === N.id) { g.tilId = B.id; g.bryggers = true; } repaint(Q, N.id, B.id); B.omdannet = true; } };
/** Opholdsrum uden for alrummet lukkes af som værelser (eller kontor, hvis de er små). */
const gFlereVaer = () => (Q) => { const l = others(Q); if (!l.length) return false; Q.facts.flere = true; for (const r of l) if (netOf(Q, r) >= 8) conv(Q, r, "Værelse", "vaer"); else conv(Q, r, "Kontor", "kontor", { kontor: true }); };
/** Et opholdsrum uden for alrummet bliver kontor / gæsteværelse. hvilket: "stor" | "lille" | "alle". */
const gKontor = (hvilket = "stor", navn = "Kontor") => (Q) => { const l = others(Q); if (!l.length) return false; Q.facts.kontorAf = hvilket; const pick = hvilket === "alle" ? l : [hvilket === "stor" ? l[0] : l[l.length - 1]];
  for (const r of pick) if (navn === "Kontor") conv(Q, r, "Kontor", "kontor", { kontor: true }); else conv(Q, r, navn, netOf(Q, r) >= 7.5 ? "vaer" : "kontor", { gaest: true }); };
/** Det mindste værelse får ny brug (gæsteværelse eller kontor). */
const gVaerTil = (navn, role = "vaer") => (Q) => { const b = liveRooms(Q).filter((r) => r.role === "vaer" && !r.omdannet).sort((p, q) => grossOf(Q, p.id) - grossOf(Q, q.id))[0]; if (!b) return false; conv(Q, b, navn, role, role === "kontor" ? { kontor: true } : { gaest: true }); };
/** Værelset op ad opholdsrummet lægges ind i det. */
const gOpslug = () => (Q) => { const A = firstOf(Q, "alrum"); if (!A) return false; const E = edgeRuns(Q), beds = liveRooms(Q).filter((r) => r.role === "vaer" || r.role === "sove");
  const b = beds.filter((r) => maxShared(E, A.id, r.id) >= 2000).sort((p, q) => maxShared(E, A.id, q.id) - maxShared(E, A.id, p.id))[0]; if (!b || beds.length < 2) return false;
  Q.facts.opslugt = { navn: b.navn, m2: netOf(Q, b) }; repaint(Q, b.id, A.id); };
const circAdj = (Q, E, id) => liveRooms(Q).some((h) => CIRC.has(h.role) && maxShared(E, id, h.id) >= 1060);
const r100 = (v) => Math.round(v / 100) * 100;
/**
 * Et stort opholdsrum deles med en ny væg (ca. 60/40 eller et fast værelsesmål): den lille del bliver et værelse.
 * Væggen står, hvor der ingen væglinje er i dag. Værelset skal have ydervæg (så det kan få vindue); helst dør fra gangen.
 */
const gNytVaer = (navn = "Værelse", role = "vaer") => (Q) => {
  const E0 = edgeRuns(Q); let best = null;
  for (const L of liveRooms(Q).filter((r) => ["stue", "spise", "alrum"].includes(r.role) && isRect(Q, r.id) && grossOf(Q, r.id) >= 22)) { const bb = bboxOf(Q, L.id);
    for (const side of ["w", "e", "s", "n"]) { const v = side === "w" || side === "e", len = v ? bb.x1 - bb.x0 : bb.y1 - bb.y0;
      for (const d of [...new Set([r100(len * 0.4), 3000, 2700, 3300, 3600, 2400, 2500, 2900, 3100, 3500])].filter((x) => x >= 2400 && x <= len - 2800)) { const T = fork(Q), rr = side === "w" ? { ...bb, x1: bb.x0 + d } : side === "e" ? { ...bb, x0: bb.x1 - d } : side === "s" ? { ...bb, y1: bb.y0 + d } : { ...bb, y0: bb.y1 - d }, k = line(T, v ? "x" : "y", side === "w" ? rr.x1 : side === "e" ? rr.x0 : side === "s" ? rr.y1 : rr.y0);
        if (side === "w") rr.x1 = k; else if (side === "e") rr.x0 = k; else if (side === "s") rr.y1 = k; else rr.y0 = k; if (hitsOpening(T, v, k, v ? rr.y0 : rr.x0, v ? rr.y1 : rr.x1)) continue;
        const id = addRoom(T, navn, role, role === "kontor" ? { kontor: true } : {}); if (!paint(T, rr, id, [L.id])) continue; const E2 = edgeRuns(T);
        if (!roomOk(T, T.rooms[id], E2) || !roomOk(T, T.rooms[L.id], E2, true) || grossOf(T, L.id) < 13) continue;
        const circ = circAdj(T, E2, id), restExt = extRunsOf(E2, L.id).some((e) => e.b - e.a >= 1200), haveTabt = !!Q.have && extRunsOf(E0, L.id).some((e) => e.side === Q.have) && !extRunsOf(E2, L.id).some((e) => e.side === Q.have);
        const real = v ? rr.x1 - rr.x0 : rr.y1 - rr.y0, sc = (circ ? 100 : 0) + (restExt ? 30 : 0) - (haveTabt ? 40 : 0) - Math.abs(grossOf(T, id) - 11) * 2;
        if (!best || sc > best.sc) { T.facts.nyt = { navn, fra: L.navn, m2: Math.round(grossOf(T, id) * 9) / 10, andel: Math.round((real / len) * 100), viaGang: circ, id }; best = { sc, T }; } } } }
  if (!best) return false; adopt(Q, best.T);
};
/** Flyt en væg 0,5–1,5 m: rummet S vokser ind i ét naborum. maal(a1, n1, N) giver en straf – mindst vinder. */
function rykVaeg(Q, S, okRoles, maal, key) {
  if (!S) return false; const a0 = grossOf(Q, S.id), bb = isRect(Q, S.id) ? bboxOf(Q, S.id) : bigRect(Q, S.id); if (!bb || ((bb.x1 - bb.x0) * (bb.y1 - bb.y0)) / 1e6 < a0 * 0.8) return false; let best = null;
  for (const side of ["e", "w", "n", "s"]) for (const d of [500, 700, 900, 1100, 1300, 1500]) { const T = fork(Q), r = cutStrip(T, bb, side, d); if (!r) continue; const real = side === "e" || side === "w" ? r.x1 - r.x0 : r.y1 - r.y0; if (real < 450 || real > 1600) continue;
    const ids = roomsIn(T, r); if (ids.length !== 1 || ids[0] < 0) continue; const N = T.rooms[ids[0]]; if (!okRoles.includes(N.role) || N.walkin) continue; const n0 = grossOf(T, N.id);
    paint(T, r, S.id); const E2 = edgeRuns(T), a1 = grossOf(T, S.id), n1 = grossOf(T, N.id); if (!roomOk(T, T.rooms[S.id], E2) || !roomOk(T, N, E2) || n1 < n0 * 0.7) continue;
    const pen = maal(a1, n1, N); if (pen == null) continue; if (!best || pen < best.pen) { T.facts[key] = { id: S.id, rum: S.navn, mm: Math.round(real / 50) * 50, fra: N.navn, foer: S.net || Math.round(a0 * 9) / 10, efter: Math.round(a1 * 9) / 10 }; best = { pen, T }; } }
  if (!best) return false; adopt(Q, best.T);
}
/** Soveværelset bliver stort: væggen mod opholdsrummet rykkes. */
const gRykSove = () => (Q) => rykVaeg(Q, liveRooms(Q).find((r) => r.role === "sove"), ["stue", "spise", "alrum"], (a1) => (a1 < 14.5 ? null : Math.abs(a1 - 17)), "ryk");
/** Det mindste værelse får plads fra naboværelset, så de bliver nogenlunde lige store. */
const gUdlign = () => (Q) => { const S = liveRooms(Q).filter((r) => r.role === "vaer" && !r.omdannet).sort((p, q) => grossOf(Q, p.id) - grossOf(Q, q.id))[0]; if (!S || grossOf(Q, S.id) >= 10.5) return false;
  return rykVaeg(Q, S, ["vaer", "sove"], (a1, n1) => (n1 < 9.6 || a1 < 9.6 ? null : Math.abs(a1 - n1)), "udlign"); };
/**
 * Køkkenet flyttes til et andet rum (helst mod haven) og bliver til køkken-alrum sammen med opholdsrummene ved siden af.
 * Det gamle køkken bliver værelse, kontor eller bryggers. Kræver nye vand- og afløbsføringer – det siges og prissættes.
 */
const gKoekkenFlyt = (mode = "direct", til = "vaer") => (Q) => {
  const K = firstOf(Q, "koekken"); if (!K) return false; const E = edgeRuns(Q), hv = Q.have, ext = (r) => extRunsOf(E, r.id).filter((e) => e.b - e.a >= 1200), facing = (r) => !!hv && ext(r).some((e) => e.side === hv);
  const liv = liveRooms(Q).filter((r) => r.id !== K.id && (r.role === "stue" || r.role === "spise")), nbs = (r, set = liv) => set.filter((x) => x !== r && maxShared(E, x.id, r.id) >= 1200), g = (r) => grossOf(Q, r.id);
  const sc = (r) => g(r) + (facing(r) ? 12 : 0) + (nbs(r).some(facing) ? 6 : 0);
  const T = liv.filter((r) => { const br = bigRect(Q, r.id); return g(r) >= 13 && ext(r).length && Math.min(br.x1 - br.x0, br.y1 - br.y0) >= 3000 && Math.max(br.x1 - br.x0, br.y1 - br.y0) >= 3700; }).sort((p, q) => sc(q) - sc(p))[0]; if (!T) return false;
  let group = [T, ...nbs(T).sort((p, q) => facing(q) - facing(p) || g(q) - g(p))]; if (mode === "big") group = group.slice(0, 2); if (mode === "wing") group.push(...liv.filter((x) => !group.includes(x) && group.some((y) => maxShared(E, x.id, y.id) >= 1200)));
  if (group.reduce((a, r) => a + g(r), 0) < 24) return false;
  if (facing(K) && !group.some(facing)) return false;   // køkkenet ligger allerede mod haven – det flyttes ikke væk fra den
  Q.facts.koekkenFlyt = { tilRolle: til, fra: K.navn, m2: netOf(Q, K), til: T.navn, tilM2: netOf(Q, T), tilOid: T.id, modHave: group.some(facing) };
  const id = addRoom(Q, "Køkken-alrum", "alrum"); Q.facts.alrum = { mode, af: group.map((r) => ({ navn: r.navn, m2: netOf(Q, r) })), koekken: T.navn, koekkenM2: netOf(Q, T), flyttet: true };
  for (const r of group) repaint(Q, r.id, id);
  const br = bigRect(Q, K.id), okV = g(K) >= 7.5 && Math.min(br.x1 - br.x0, br.y1 - br.y0) >= 2300 && ext(K).length > 0, set = (navn, role, extra = {}) => { Q.facts.koekkenFlyt.bliver = navn; Object.assign(K, { name: navn, navn, role, omdannet: true, ...extra }); };
  if (til === "bryggers" && !liveRooms(Q).some((r) => r.role === "bryggers")) set("Bryggers", "bryggers"); else if (til === "kontor" || !okV) set("Kontor", "kontor", { kontor: true }); else set("Værelse", "vaer");
};
/**
 * Gangen forlænges eller drejes, så nye og omdannede værelser får dør fra gang/fordeling i stedet for fra alrummet.
 * Gangen må kun gå gennem opholdsrum og rum, forslaget selv har lavet om – og ingen rum må blive delt i to. Kan det ikke lade sig gøre, sker der intet.
 */
const gGang = () => (Q) => {
  const todo = liveRooms(Q).filter((r) => ["vaer", "sove", "kontor"].includes(r.role) && (r.ny || r.omdannet)).map((r) => r.id);
  for (const tid of todo) { const E = edgeRuns(Q), t = Q.rooms[tid]; if (circAdj(Q, E, tid)) continue; const tb = bboxOf(Q, tid); let best = null;
    const okDonor = (S, c) => c >= 0 && (LIVE.has(S.rooms[c].role) || S.rooms[c].omdannet || S.rooms[c].ny) && !S.rooms[c].walkin && !["bad", "wc", "ude"].includes(S.rooms[c].role);
    const tryStrip = (H, r, turn) => { if (r.x1 - r.x0 < 900 || r.y1 - r.y0 < 900) return; if (roomsIn(Q, r).some((c) => c !== H.id && !okDonor(Q, c))) return; const T = fork(Q); r = { x0: line(T, "x", r.x0), x1: line(T, "x", r.x1), y0: line(T, "y", r.y0), y1: line(T, "y", r.y1) }; if (r.x1 - r.x0 < 900 || r.y1 - r.y0 < 900) return;
      const ids = roomsIn(T, r).filter((c) => c !== H.id); if (!ids.length || ids.some((c) => c < 0 || !(LIVE.has(T.rooms[c].role) || T.rooms[c].omdannet || T.rooms[c].ny) || T.rooms[c].walkin || ["bad", "wc", "ude"].includes(T.rooms[c].role))) return;
      const lx = r.x1 - r.x0 >= r.y1 - r.y0; if (lx ? hitsOpening(T, false, r.y0, r.x0, r.x1) || hitsOpening(T, false, r.y1, r.x0, r.x1) : hitsOpening(T, true, r.x0, r.y0, r.y1) || hitsOpening(T, true, r.x1, r.y0, r.y1)) return;
      const a0 = grossOf(T, H.id); if (!paint(T, r, H.id, ids)) return; const E2 = edgeRuns(T), taget = grossOf(T, H.id) - a0;
      if (taget > 5.5 || maxShared(E2, H.id, tid) < 1060 || ![H.id, ...ids].every((c) => roomOk(T, T.rooms[c], E2))) return;
      const cost = taget + (turn ? 1.5 : 0) + (ids.includes(tid) ? 2 : 0); if (!best || cost < best.cost) { (T.facts.gang ||= []).push({ tilId: tid, til: t.navn, gennem: ids.filter((c) => c !== tid).map((c) => Q.rooms[c].navn), m2: Math.round(taget * 10) / 10, drejet: turn }); best = { cost, T }; } };
    for (const H of liveRooms(Q).filter((r) => CIRC.has(r.role))) { const hb = bigRect(Q, H.id); if (!hb) continue; const hz = hb.x1 - hb.x0 >= hb.y1 - hb.y0, w = Math.max(1000, Math.min(1300, hz ? hb.y1 - hb.y0 : hb.x1 - hb.x0));
      const ends = (arr, lo, hi, extra) => [...new Set([...arr, ...extra])].filter((v) => v > lo && v < hi);
      if (hz) { for (const e of ends(Q.g.xs, hb.x1 + 800, hb.x1 + 9000, [tb.x0 + 1100, tb.x1])) tryStrip(H, { x0: hb.x1, x1: e, y0: hb.y0, y1: hb.y1 }, false); for (const e of ends(Q.g.xs, hb.x0 - 9000, hb.x0 - 800, [tb.x1 - 1100, tb.x0])) tryStrip(H, { x0: e, x1: hb.x0, y0: hb.y0, y1: hb.y1 }, false);
        for (const p of [hb.x0, hb.x1 - w, tb.x0 - w, tb.x1, tb.x0, tb.x1 - w].filter((v) => v >= hb.x0 - 1 && v + w <= hb.x1 + 1)) { for (const e of ends(Q.g.ys, hb.y1 + 800, hb.y1 + 7000, [tb.y0 + 1100, tb.y1])) tryStrip(H, { x0: p, x1: p + w, y0: hb.y1, y1: e }, true); for (const e of ends(Q.g.ys, hb.y0 - 7000, hb.y0 - 800, [tb.y1 - 1100, tb.y0])) tryStrip(H, { x0: p, x1: p + w, y0: e, y1: hb.y0 }, true); } }
      else { for (const e of ends(Q.g.ys, hb.y1 + 800, hb.y1 + 9000, [tb.y0 + 1100, tb.y1])) tryStrip(H, { x0: hb.x0, x1: hb.x1, y0: hb.y1, y1: e }, false); for (const e of ends(Q.g.ys, hb.y0 - 9000, hb.y0 - 800, [tb.y1 - 1100, tb.y0])) tryStrip(H, { x0: hb.x0, x1: hb.x1, y0: e, y1: hb.y0 }, false);
        for (const p of [hb.y0, hb.y1 - w, tb.y0 - w, tb.y1, tb.y0, tb.y1 - w].filter((v) => v >= hb.y0 - 1 && v + w <= hb.y1 + 1)) { for (const e of ends(Q.g.xs, hb.x1 + 800, hb.x1 + 7000, [tb.x0 + 1100, tb.x1])) tryStrip(H, { x0: hb.x1, x1: e, y0: p, y1: p + w }, true); for (const e of ends(Q.g.xs, hb.x0 - 7000, hb.x0 - 800, [tb.x1 - 1100, tb.x0])) tryStrip(H, { x0: e, x1: hb.x0, y0: p, y1: p + w }, true); } } }
    if (best) adopt(Q, best.T); else (Q.facts.viaAlrum ||= []).push(tid); }
};

// ---------------- Hvad er ændret, og hvad koster det ----------------
function intIntervals(m) { const map = new Map();
  for (const w of m?.walls || []) { if (w.type !== "int") continue; const v = Math.abs(w.x1 - w.x2) <= 5; if (!v && Math.abs(w.y1 - w.y2) > 5) continue; const key = (v ? "v" : "h") + Math.round((v ? w.x1 : w.y1) / 50) * 50, a = Math.min(v ? w.y1 : w.x1, v ? w.y2 : w.x2), b = Math.max(v ? w.y1 : w.x1, v ? w.y2 : w.x2); if (!map.has(key)) map.set(key, []); map.get(key).push([a, b]); }
  for (const [k, l] of map) { l.sort((p, q) => p[0] - q[0]); const out = []; for (const s of l) { const t = out[out.length - 1]; if (t && s[0] <= t[1] + 60) t[1] = Math.max(t[1], s[1]); else out.push([...s]); } map.set(k, out); }
  return map; }
const minus = (A, B) => { const out = []; for (const [a, b] of A) { let cur = a; for (const [c, d] of B) { if (d <= cur || c >= b) continue; if (c > cur) out.push([cur, c]); cur = Math.max(cur, d); } if (cur < b) out.push([cur, b]); } return out.filter(([a, b]) => b - a >= 250); };
const asWalls = (map, other) => [...map].flatMap(([key, l]) => minus(l, other.get(key) || []).map(([a, b]) => { const v = key[0] === "v", k = +key.slice(1); return v ? { x1: k, y1: a, x2: k, y2: b, type: "int", len: b - a } : { x1: a, y1: k, x2: b, y2: k, type: "int", len: b - a }; }));
/** Hvor forskellige er to planløsninger? { m: meter indervæg, der ikke er fælles, navne: rumnavne, der står et andet sted, koekken: køkkenet står et andet sted }. */
export function forskel(a, b) { const A = intIntervals(a), B = intIntervals(b), len = (l) => l.reduce((s, w) => s + w.len, 0), lk = (l) => `${l.text.replace(/\s*\d+$/, "")}@${Math.round(l.x / 600)},${Math.round(l.y / 600)}`, LA = new Set((a?.labels || []).map(lk));
  return { m: Math.round((len(asWalls(A, B)) + len(asWalls(B, A))) / 100) / 10, navne: (b?.labels || []).filter((l) => !LA.has(lk(l))).length, koekken: !!koekkenFlyt(a, b) }; }
/** Ligner to planløsninger hinanden så meget, at kun den ene skal vises? Under 2 m væg til forskel, og køkkenet står samme sted. */
export const lignerHinanden = (a, b) => { const f = forskel(a, b); return f.m < 2 && !f.koekken; };
/**
 * Forskellen på to huse, målt på selve væglinjerne (en væg, der kun er blevet kortere, tæller kun med det stykke, der er væk).
 * { vaek, nye (indervægsstykker), nyeDoere, lukkedeDoere, nytGlas, nyeYderdoere (begge med udvidet: true, hvis hullet fandtes i forvejen), koekken ({ fra, til, m } hvis køkkenet er flyttet), nyeMoebler, nyeNavne }
 */
const kitOf = (m) => (m?.items || []).filter((t) => t.type === "koekken" && !t.vinkel);
/** Er køkkenet flyttet? { fra, til, m (rørføring målt langs væggene) } eller null. */
export function koekkenFlyt(a, b) { const A = kitOf(a), B = kitOf(b); if (!A.length || !B.length || B.some((t) => A.some((q) => Math.hypot(q.x - t.x, q.y - t.y) < 600))) return null; const f = A[0], t = B[0]; return { fra: { x: f.x, y: f.y }, til: { x: t.x, y: t.y }, m: Math.round((Math.abs(f.x - t.x) + Math.abs(f.y - t.y)) / 100) / 10 }; }
export function planDiff(a, b) {
  const A = intIntervals(a), B = intIntervals(b), ops = (m, ext) => (m?.walls || []).filter((w) => (w.type !== "int") === ext).flatMap((w) => (w.openings || []).map((o) => ({ ...openingAt(w, o), type: o.type === "door" ? "door" : "window", width: o.width, height: o.height, glas: !!o.glas })));
  const near = (l, p) => l.some((q) => q.type === p.type && Math.hypot(q.x - p.x, q.y - p.y) < 200 && Math.abs(q.width - p.width) < 90), onWall = (map, p) => [...map].some(([key, l]) => { const v = key[0] === "v", k = +key.slice(1); return Math.abs((v ? p.x : p.y) - k) < 80 && l.some(([s, e]) => (v ? p.y : p.x) > s && (v ? p.y : p.x) < e); });
  const ia = ops(a, false), ib = ops(b, false), ea = ops(a, true), eb = ops(b, true), d = diffModel(a, b), nyExt = eb.filter((o) => !near(ea, o)).map((o) => ({ ...o, udvidet: ea.some((q) => Math.hypot(q.x - o.x, q.y - o.y) < Math.max(700, (q.width + o.width) / 2)) }));
  return { vaek: asWalls(A, B), nye: asWalls(B, A), nyeDoere: ib.filter((o) => !near(ia, o)), lukkedeDoere: ia.filter((o) => !near(ib, o) && onWall(B, o)), nytGlas: nyExt.filter((o) => o.type !== "door"), nyeYderdoere: nyExt.filter((o) => o.type === "door"), koekken: koekkenFlyt(a, b), nyeMoebler: d.nyeMoebler, nyeNavne: d.nyeNavne };
}

/**
 * Vejledende enhedspriser for ombygning, kr. inkl. moms [lav, høj]. GROFT OVERSLAG – ikke et tilbud.
 * Kilder (slået op 23. dec. 2026):
 *  - Bolius, "Gipsvægge" (ajourført maj 2023): gipsvæg med stålskelet, 2 lag gips og isolering ca. 1.000 kr./m² inkl. moms. https://www.bolius.dk/indvendige-vaegge-af-gips-18952
 *  - Bolius, "Hvor meget koster et nyt badeværelse?" (ajourført maj 2025): bad i eksisterende hus 30.000–40.000 kr./m². https://www.bolius.dk/hvor-meget-koster-et-nyt-badevaerelse-17458
 *  - Handyhand (bud på brugeropgaver, 2025 – tyndt grundlag, moms ikke oplyst): nedrivning af ikke-bærende væg på 10 m² 5.000–12.000 kr.; hul i mur til dørparti (2 m²) 7.200–8.000 kr.
 *    https://handyhand.dk/nedrivning/hvad-koster-nedrivning-af-ikke-baerende-vaeg/pris-data · https://handyhand.dk/murer/hvad-koster-hul-i-mur-til-nyt-doerparti/pris-data
 *  - Appens egne materialepriser (cad-build.js PRICES, ekskl. moms): dør 9.500 kr./stk., vindue 4.200 kr./m² – her lagt 25 % moms på.
 *  - Handyhand (bud på brugeropgaver, feb. 2025 – tyndt grundlag, moms ikke oplyst), slået op 23. dec. 2026:
 *    flytning af køkken og afløb / vandrør til nyt køkken: lignende opgaver 4.100–30.000 kr. https://handyhand.dk/vvs-arbejde/vand/hvad-koster-at-flytte-vandroer-til-nyt-koekken/pris-data
 *    udskæring i mur, så 3 eksisterende vinduer kan blive større: 5.000–11.400 kr. (ca. 1.700–3.800 kr. pr. hul). https://handyhand.dk/murer/hvad-koster-udskaering-til-3-vinduer-i-mur/pris-data
 *  - "skøn" = ingen sikker kilde fundet; sat bredt.
 */
export const OMBYG_PRISER = {
  nedriv_m2: { pris: [500, 1200], kilde: "Handyhand 2025" },
  reparation_lbm: { pris: [800, 2000], kilde: "skøn" },
  gipsvaeg_m2: { pris: [1000, 1500], kilde: "Bolius 2023 (ca. 1.000 kr./m²) + tillæg" },
  doer_stk: { pris: [Math.round(PRICES.doer_stk * 1.25 * 0.5), Math.round(PRICES.doer_stk * 1.25)], kilde: "appens dørpris + moms" },
  lukdoer_stk: { pris: [2500, 5000], kilde: "skøn" },
  glas_m2: { pris: [Math.round(PRICES.vindue_m2 * 1.25 + 3600), 15000], kilde: "appens vinduespris + moms, Handyhand (hul i mur)" },
  glas_stk: { pris: [3500, 9000], kilde: "Handyhand 2025 (hul i mur til dørparti 7.200–8.000 kr.) – tyndt grundlag" },
  glas_udvid_stk: { pris: [1700, 3800], kilde: "Handyhand 2025 (udskæring til 3 større vinduer 5.000–11.400 kr.)" },
  koekken_vvs: { pris: [4100, 30000], kilde: "Handyhand 2025 (bud på flytning af vand og afløb til køkken) – tyndt grundlag" },
  koekken_roer_m: { pris: [800, 2000], kilde: "skøn" }, koekken_el: { pris: [6000, 15000], kilde: "skøn" }, koekken_montage: { pris: [8000, 25000], kilde: "skøn" },
  vaadrum_m2: { pris: [30000, 40000], kilde: "Bolius 2025" },
  baerende_stk: { pris: [25000, 70000], kilde: "skøn" }, ingenioer: { pris: [8000, 20000], kilde: "skøn" },
  finish_m2: { pris: [400, 900], kilde: "skøn" }, uforudset: { pris: [0.1, 0.15], kilde: "Bolius anbefaler ca. 10 %" },
};
export const PRISKILDER = [["Bolius: gipsvægge", "https://www.bolius.dk/indvendige-vaegge-af-gips-18952"], ["Bolius: pris på nyt badeværelse", "https://www.bolius.dk/hvor-meget-koster-et-nyt-badevaerelse-17458"], ["Handyhand: nedrivning af væg", "https://handyhand.dk/nedrivning/hvad-koster-nedrivning-af-ikke-baerende-vaeg/pris-data"], ["Handyhand: hul i mur til dør", "https://handyhand.dk/murer/hvad-koster-hul-i-mur-til-nyt-doerparti/pris-data"], ["Handyhand: udskæring til større vinduer", "https://handyhand.dk/murer/hvad-koster-udskaering-til-3-vinduer-i-mur/pris-data"], ["Handyhand: vand og afløb til nyt køkken", "https://handyhand.dk/vvs-arbejde/vand/hvad-koster-at-flytte-vandroer-til-nyt-koekken/pris-data"]];

/**
 * Omfang og groft prisinterval for at komme fra hus a til hus b.
 * { vaegVaek, vaegNy (m), doere, lukkede, glas (stk), glasM2, yderdoere, vaadrum: [{ navn, m2 }], vaadFlyttet, koekkenFlyttet, baerende: [{ len, grund }],
 *   poster: [{ post, maengde, enhed, lav, hoej, kilde, kunHvis }], lav, hoej, grad: "let" | "mellem" | "stor", noter[] }
 */
export function scopeOf(a, b, d = planDiff(a, b)) {
  const H = (estimate(a).floorHeight || estimate(a).wallHeight || 2.5), P = OMBYG_PRISER, m1 = (l) => Math.round(l.reduce((s, w) => s + w.len, 0) / 100) / 10;
  const vaegVaek = m1(d.vaek), vaegNy = m1(d.nye);
  // Bærende? Lange vægge på langs midt i huset bærer ofte loft og tag; en væg i flugt med en ydervæg kan være en gammel ydermur.
  const ext = a.walls.filter((w) => w.type !== "int"), xs = ext.flatMap((w) => [w.x1, w.x2]), ys = ext.flatMap((w) => [w.y1, w.y2]), X0 = Math.min(...xs), X1 = Math.max(...xs), Y0 = Math.min(...ys), Y1 = Math.max(...ys), ridgeX = a.roof?.ridgeAxis ? a.roof.ridgeAxis === "x" : X1 - X0 >= Y1 - Y0, A = intIntervals(a);
  const baerende = d.vaek.filter((w) => w.len >= 1200).map((w) => { const v = w.x1 === w.x2, k = v ? w.x1 : w.y1, tot = (A.get((v ? "v" : "h") + Math.round(k / 50) * 50) || []).reduce((s, [p, q]) => s + q - p, 0), span = v ? Y1 - Y0 : X1 - X0, pos = v ? (k - X0) / (X1 - X0) : (k - Y0) / (Y1 - Y0);
    const flugt = ext.some((e) => (Math.abs(e.x1 - e.x2) <= 5) === v && Math.abs((v ? e.x1 : e.y1) - k) < 120);
    if (flugt) return { len: w.len, w, grund: "ligger i flugt med en ydervæg og kan være en oprindelig ydermur" };
    if (v !== ridgeX && tot >= span * 0.5 && pos > 0.2 && pos < 0.8) return { len: w.len, w, grund: "er en del af den lange væg midt i huset, som ofte bærer loft og tag" };
    return null; }).filter(Boolean);
  // Vådrum: et bad, der er nyt eller har fået andre mål, skal bygges om (gulv, afløb, vådrumssikring)
  const ra = namedRooms(a), rb = namedRooms(b), wet = (r) => /^bad|badevær|wc|toilet|gæstebad|børnebad/i.test(r.name), inB = (r, p) => p.x > r.bbox.x0 && p.x < r.bbox.x1 && p.y > r.bbox.y0 && p.y < r.bbox.y1;
  const vaadrum = [], gamle = ra.filter(wet); let vaadFlyttet = false;
  for (const r of rb.filter(wet)) { const o = gamle.find((q) => inB(q, { x: (r.bbox.x0 + r.bbox.x1) / 2, y: (r.bbox.y0 + r.bbox.y1) / 2 })); if (!o) { vaadFlyttet = true; vaadrum.push({ navn: r.navn, m2: r.area, nyt: true }); } else if (Math.abs(o.area - r.area) > 0.4) vaadrum.push({ navn: r.navn, m2: r.area, foer: o.area }); }
  const kf = d.koekken === undefined ? koekkenFlyt(a, b) : d.koekken, koekkenFlyttet = !!kf, ydre = [...d.nytGlas, ...d.nyeYderdoere], udvidede = ydre.filter((o) => o.udvidet).length, nyeHuller = ydre.length - udvidede;
  // Berørt gulvareal: rum, der ikke findes magen til i det gamle hus
  const sameRoom = (r) => ra.some((q) => q.name === r.name && Math.abs(q.area - r.area) < 0.3 && Math.abs(q.bbox.x0 - r.bbox.x0) < 150 && Math.abs(q.bbox.y0 - r.bbox.y0) < 150), beroert = Math.round(rb.filter((r) => !sameRoom(r)).reduce((s, r) => s + r.area, 0));
  const glasM2 = Math.round([...d.nytGlas, ...d.nyeYderdoere].reduce((s, o) => s + (o.width * o.height) / 1e6, 0) * 10) / 10, glasN = d.nytGlas.length + d.nyeYderdoere.length;
  const poster = [], add = (post, maengde, enhed, key, extra = {}) => { if (!(maengde > 0)) return; const [lo, hi] = P[key].pris; poster.push({ post, maengde: Math.round(maengde * 10) / 10, enhed, lav: Math.round(maengde * lo), hoej: Math.round(maengde * hi), kilde: P[key].kilde, ...extra }); };
  add("Indervægge rives ned", vaegVaek * H, "m²", "nedriv_m2"); add("Gulv, loft og vægender lukkes efter fjernede vægge", vaegVaek, "m", "reparation_lbm");
  add("Nye indervægge (gips, isoleret)", vaegNy * H, "m²", "gipsvaeg_m2"); add("Nye indvendige døre", d.nyeDoere.length, "stk.", "doer_stk"); add("Døråbninger lukkes", d.lukkedeDoere.length, "stk.", "lukdoer_stk");
  add("Nye vinduer, glaspartier og yderdøre", glasM2, "m²", "glas_m2"); add("Nyt hul i ydermur, overligger og tilslutning", nyeHuller, "stk.", "glas_stk"); add("Eksisterende vindueshul gøres større", udvidede, "stk.", "glas_udvid_stk");
  if (kf) { add("Køkkenet flyttes: nyt vand og afløb (VVS)", 1, "stk.", "koekken_vvs"); add("Rørføring i gulv eller loft fra det gamle køkken", Math.max(2, kf.m), "m", "koekken_roer_m"); add("El til det nye køkken (komfur, stik, evt. ny gruppe)", 1, "stk.", "koekken_el"); add("Køkkenet tages ned og sættes op igen", 1, "stk.", "koekken_montage"); }
  add("Vådrum bygges om", vaadrum.reduce((s, r) => s + r.m2, 0), "m²", "vaadrum_m2");
  if (baerende.length) { add("Stålbjælke/understøtning, hvis væggen er bærende", baerende.length, "stk.", "baerende_stk", { kunHvis: true }); add("Ingeniør (statisk beregning)", 1, "stk.", "ingenioer", { kunHvis: true }); }
  add("Maling, el og gulv i de berørte rum", beroert, "m²", "finish_m2");
  const sum = (k, alle) => poster.filter((p) => alle || !p.kunHvis).reduce((s, p) => s + p[k], 0), r5 = (v) => Math.round(v / 5000) * 5000;
  const lav = r5(sum("lav", false) * (1 + P.uforudset.pris[0])), hoej = r5(sum("hoej", true) * (1 + P.uforudset.pris[1]));
  const grad = (baerende.length && vaadrum.length) || (kf && (baerende.length || vaadrum.length)) || hoej >= 450000 || vaegVaek + vaegNy >= 18 ? "stor" : !baerende.length && !vaadrum.length && !kf && hoej < 200000 ? "let" : "mellem";
  const noter = [];
  if (baerende.length) noter.push(`${baerende.length} af de fjernede vægstykker ${baerende.length > 1 ? "kan være" : "kan være"} bærende (${[...new Set(baerende.map((x) => x.grund))].join("; ")}). Få en ingeniør til at se på det, før noget rives ned – den høje pris regner med stålbjælke.`);
  if (vaadrum.length) noter.push(`${vaadrum.map((r) => r.navn).join(" og ")} bygges om med nyt gulv, afløb og vådrumssikring – det er den dyreste post pr. m².`);
  noter.push(vaadFlyttet ? "Et vådrum flytter plads – det kræver nye afløb i gulvet." : "Bad og wc bliver liggende, hvor afløbene er.");
  noter.push(kf ? `Køkkenet flytter ca. ${String(kf.m).replace(".", ",")} m. Det kræver nye vand- og afløbsføringer (afløbet skal have fald hen til den eksisterende ledning) og ny el. Posterne er sat ud fra få bud og skøn – få en VVS-installatør til at se på afløb og gulvopbygning, før I beslutter det. Nyt køkkeninventar er ikke med i prisen.` : "Køkkenet bliver stående, hvor vand og afløb er. Nyt køkkeninventar er ikke med i prisen.");
  if (nyeHuller) noter.push(`${nyeHuller} ${nyeHuller === 1 ? "nyt hul" : "nye huller"} i ydermuren til vindue eller dør: kræver overligger over hullet, og ændringer i facaden kan kræve byggetilladelse – spørg kommunen.`);
  return { vaegVaek, vaegNy, doere: d.nyeDoere.length, lukkede: d.lukkedeDoere.length, glas: glasN, glasM2, nyeHuller, udvidede, yderdoere: d.nyeYderdoere.length, vaadrum, vaadFlyttet, koekkenFlyttet, koekken: kf, baerende, beroert, poster, lav, hoej, grad, noter };
}
/** Det danske husejere typisk gør, når de bygger om (Bolius) – og hvor det findes i fanen. */
export const DANSKE = { kilder: [["Bolius: Typiske ombygninger", "https://www.bolius.dk/typiske-ombygninger-17536"], ["Bolius: Sådan får du en bedre planløsning", "https://www.bolius.dk/saadan-faar-du-en-bedre-planloesning-i-din-bolig-30066"]],
  punkter: [["Køkkenet lægges sammen med stue eller spisestue til køkken-alrum", "Familiehuset, Det åbne hus"], ["Stuen åbnes mod haven med større vinduer og havedør", "havesiden + terrassedør i alle forslag"], ["Gæstetoilettet bygges om til et ekstra bad", "valget “Wc'et bliver et ekstra bad”"], ["Børneværelser slås sammen, eller et stort værelse deles", "Flest værelser, “Del et stort værelse i to”"],
    ["Køkken-alrum og stue lægges helst mod syd og haven", "havesiden styrer, hvor køkkenet flyttes hen"], ["En dør eller skydedør, så der kan lukkes for støj og mados", "Rum for sig"], ["Værelser ved siden af hinanden kan senere slås sammen", "Lige store værelser"], ["Er væggen bærende, kræver det ingeniør og dyrere konstruktion", "advarslen ⚠ og den høje pris"]] };
export const GRAD = { let: "Let ombygning", mellem: "Mellem ombygning", stor: "Stor ombygning" };

// ---------------- Havesiden ----------------
export const HAVESIDER = [["n", "Nord"], ["s", "Syd"], ["e", "Øst"], ["w", "Vest"]];
const SIDE_DK = { n: "nord", s: "syd", e: "øst", w: "vest" };
export const sideNavn = (s) => SIDE_DK[s] || "";
/** Gem brugerens valg af haveside i tegningen (m.meta.haveside = "n" | "s" | "e" | "w"; nord = større y). */
export const medHaveside = (m, side) => ({ ...m, meta: { ...(m.meta || {}), haveside: SIDE_DK[side] ? side : undefined } });
/**
 * Hvor ligger haven? { side, kilde: "valgt" (brugeren har sagt det) | "grund" (siden med mest grund) | "gæt" (siden med mest glas i opholdsrummene), navn }.
 */
export function haveside(m) {
  if (!m?.walls?.length) return { side: null, kilde: null, navn: "" };
  const valgt = String(m.meta?.haveside || "").toLowerCase(); if (SIDE_DK[valgt]) return { side: valgt, kilde: "valgt", navn: SIDE_DK[valgt] };
  const W = m.walls.filter((w) => w.type !== "int"), xs = W.flatMap((w) => [w.x1, w.x2]), ys = W.flatMap((w) => [w.y1, w.y2]), X0 = Math.min(...xs), X1 = Math.max(...xs), Y0 = Math.min(...ys), Y1 = Math.max(...ys), g = m.site?.grundPts;
  if (g?.length >= 3) { const clip = (ax, val, sg) => { const out = []; for (let i = 0; i < g.length; i++) { const a = g[i], b = g[(i + 1) % g.length], ia = (a[ax] - val) * sg >= 0, ib = (b[ax] - val) * sg >= 0; if (ia) out.push(a); if (ia !== ib) { const t = (val - a[ax]) / (b[ax] - a[ax]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } return Math.abs(out.reduce((s, a, i) => { const b = out[(i + 1) % out.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2e6; };
    const A = { n: clip(1, Y1, 1), s: clip(1, Y0, -1), e: clip(0, X1, 1), w: clip(0, X0, -1) }, side = Object.keys(A).sort((p, q) => A[q] - A[p])[0]; if (A[side] > 0) return { side, kilde: "grund", navn: SIDE_DK[side], m2: Math.round(A[side]) }; }
  let Q = null; try { Q = basePlan(m); } catch {} if (!Q) return { side: null, kilde: null, navn: "" };
  const G = { n: 0, s: 0, e: 0, w: 0 };
  for (const w of W) { const v = Math.abs(w.x1 - w.x2) <= 5; for (const o of w.openings || []) { const p = openingAt(w, o); for (const sg of [-1, 1]) { const id = roomAt(Q, p.x + (v ? sg * 250 : 0), p.y + (v ? 0 : sg * 250)); if (id >= 0 && LIVE.has(Q.rooms[id].role)) G[v ? (sg < 0 ? "e" : "w") : sg < 0 ? "n" : "s"] += (o.width * (o.type === "door" ? 2100 : o.height || 1200)) / 1e6 + (o.type === "door" ? 2 : 0); } } }
  const side = Object.keys(G).sort((p, q) => G[q] - G[p])[0]; return G[side] > 0 ? { side, kilde: "gæt", navn: SIDE_DK[side] } : { side: null, kilde: null, navn: "" };
}

// ---------------- Idéerne ----------------
// Varianterne står i prioriteret rækkefølge. Dem, der ligner en variant, der allerede er med, sorteres fra (lignerHinanden), og der vises højst fire pr. idé.
/** Rum for sig: opholdsrummene (uden køkkenet) lægges sammen til én stor stue – væggene imellem fjernes, køkkenet beholder sin dør. */
const gStue = () => (Q) => { const E = edgeRuns(Q), l = others(Q); if (l.length < 2) return false; let group = [l[0]]; for (let n = 0; n < 4; n++) for (const r of l) if (!group.includes(r) && group.some((x) => maxShared(E, x.id, r.id) >= 1200)) group.push(r);
  if (group.length < 2 || group.reduce((a, r) => a + grossOf(Q, r.id), 0) < 20) return false; const id = addRoom(Q, "Stue", "stue", { samlet: true }); Q.facts.stue = { af: group.map((r) => ({ navn: r.navn, m2: netOf(Q, r) })) }; for (const r of group) repaint(Q, r.id, id); };
/** Et stort værelse (mindst ca. 15 m²) deles i to med en ny væg – begge skal have ydervæg og dør fra gang eller opholdsrum. */
const gDelVaer = () => (Q) => { let best = null;
  for (const L of liveRooms(Q).filter((r) => ["vaer", "sove"].includes(r.role) && isRect(Q, r.id) && grossOf(Q, r.id) >= 16.5)) { const bb = bboxOf(Q, L.id);
    for (const v of [true, false]) { const len = v ? bb.x1 - bb.x0 : bb.y1 - bb.y0; for (const f of [0.5, 0.45, 0.55]) { const T = fork(Q), k = line(T, v ? "x" : "y", r100((v ? bb.x0 : bb.y0) + len * f)), rr = v ? { ...bb, x1: k } : { ...bb, y1: k }; if (hitsOpening(T, v, k, v ? bb.y0 : bb.x0, v ? bb.y1 : bb.x1)) continue;
        const id = addRoom(T, "Værelse", "vaer"); if (!paint(T, rr, id, [L.id])) continue; const E2 = edgeRuns(T), adg = (x) => liveRooms(T).some((h) => (CIRC.has(h.role) || LIVE.has(h.role)) && maxShared(E2, x, h.id) >= 1060);
        if (!roomOk(T, T.rooms[id], E2) || !roomOk(T, T.rooms[L.id], E2) || !adg(id) || !adg(L.id)) continue; const sc = -Math.abs(grossOf(T, id) - grossOf(T, L.id)); if (!best || sc > best.sc) { T.facts.delt = { fra: L.navn, m2: netOf(Q, L), id }; best = { sc, T }; } } } }
  if (!best) return false; adopt(Q, best.T); };

/** To værelser ved siden af hinanden lægges sammen til ét stort soveværelse. */
const gSlaaSammen = () => (Q) => { const E = edgeRuns(Q), beds = liveRooms(Q).filter((r) => ["vaer", "sove"].includes(r.role) && !r.ny); if (beds.length < 3) return false; const bad = firstOf(Q, "bad"); let best = null;
  for (const a of beds) for (const b of beds) { if (a.id >= b.id || maxShared(E, a.id, b.id) < 2000) continue; const g = grossOf(Q, a.id) + grossOf(Q, b.id); if (g < 14 || g > 32) continue;
    const ved = bad && [a, b].some((r) => maxShared(E, r.id, bad.id) >= 1200), sc = (ved ? 10 : 0) - Math.abs(g - 20) + ([a, b].some((r) => r.role === "sove") ? 3 : 0); if (!best || sc > best.sc) best = { sc, a, b, g }; }
  if (!best) return false; const { a, b } = best; Q.facts.slaa = { af: [a.navn, b.navn], id: a.id }; repaint(Q, b.id, a.id); Object.assign(a, { name: "Soveværelse", navn: "Soveværelse", role: "sove", omdannet: true, net: 0 });
  for (const r of liveRooms(Q)) if (r !== a && r.role === "sove") Object.assign(r, { name: "Værelse", navn: "Værelse", role: "vaer", omdannet: true }); };
/** Den lange gang kortes af: det stykke, ingen værelser har brug for, lægges til opholdsrummet ved siden af. */
const gKortGang = () => (Q) => { let best = null;
  for (const H of liveRooms(Q).filter((r) => r.role === "gang" && isRect(Q, r.id))) { const hb = bboxOf(Q, H.id), hz = hb.x1 - hb.x0 >= hb.y1 - hb.y0, len = hz ? hb.x1 - hb.x0 : hb.y1 - hb.y0; if (len < 5000) continue;
    for (const ende of [1, -1]) for (let d = Math.floor((len - 2500) / 100) * 100; d >= 1500; d -= 300) { const T = fork(Q), kant = hz ? (ende > 0 ? hb.x1 - d : hb.x0 + d) : ende > 0 ? hb.y1 - d : hb.y0 + d, k = line(T, hz ? "x" : "y", kant), r = hz ? { ...hb, ...(ende > 0 ? { x0: k } : { x1: k }) } : { ...hb, ...(ende > 0 ? { y0: k } : { y1: k }) }, stk = hz ? r.x1 - r.x0 : r.y1 - r.y0; if (stk < 1400) continue;
      const E = edgeRuns(T), L = liveRooms(T).filter((x) => LIVE.has(x.role) && x.role !== "koekken").map((x) => ({ x, l: Math.max(0, ...sharedSegs(E, x.id, H.id).filter((q) => q.v !== hz).map((q) => Math.min(q.b, hz ? r.x1 : r.y1) - Math.max(q.a, hz ? r.x0 : r.y0))) })).sort((p, q) => q.l - p.l)[0]; if (!L || L.l < stk - 400) continue;
      const foer = liveRooms(T).filter((x) => x.id !== H.id && x.id !== L.x.id && maxShared(E, x.id, H.id) >= 1060).map((x) => x.id); paint(T, r, L.x.id, [H.id]); const E2 = edgeRuns(T);
      if (foer.some((id) => maxShared(E2, id, H.id) < 1060) || maxShared(E2, L.x.id, H.id) < 900 || !roomOk(T, T.rooms[H.id], E2) || !roomOk(T, T.rooms[L.x.id], E2)) continue;
      const m2 = (stk * (hz ? hb.y1 - hb.y0 : hb.x1 - hb.x0)) / 1e6; if (!best || m2 > best.m2) { T.rooms[L.x.id].omdannet = true; T.rooms[L.x.id].net = 0; T.facts.kortgang = { m2: Math.round(m2 * 9) / 10, til: L.x.navn }; best = { m2, T }; } break; } }
  if (!best) return false; adopt(Q, best.T); };

// Et greb, der gerne må mislykkes (huset har fx intet værelse op ad badet): så springes det over. foerste: det første greb, der lykkes.
const foerste = (...gs) => (Q) => { for (const g of gs) { const T = fork(Q); if (g(T) !== false) { adopt(Q, T); return; } } };
const valgfri = foerste;
const IDEER = [
  { id: "familie", titel: "Familiehuset", ide: "Stort køkken-alrum, forældreafdeling med eget bad og børnene for sig.", opt: { bryggersDoer: true },
    varianter: [["Walk-in og børnebad", [gAlrum("direct"), foerste(gSuite(0, true), gSuite(0)), valgfri(gBad2("Børnebad"))]], ["Køkkenet flyttes mod haven", [gKoekkenFlyt("direct", "vaer"), valgfri(gSuite(0)), valgfri(gBad2("Børnebad")), gGang()]], ["Stort soveværelse", [gAlrum("direct"), gSuite(0), gRykSove(), valgfri(gBad2("Børnebad"))]], ["Stuen med i alrummet", [gAlrum("wing"), foerste(gSuite(0, true), gSuite(0)), valgfri(gBad2("Børnebad"))]],
      ["Forældre i den anden ende", [gAlrum("wing"), gSuite(1), valgfri(gBad2("Børnebad"))]], ["Uden walk-in", [gAlrum("direct"), valgfri(gSuite(0)), valgfri(gBad2("Børnebad"))]], ["Kun køkken-alrum og børnebad", [gAlrum("big"), valgfri(gSuite(0)), gBad2("Børnebad")]], ["Delt værelse – ét værelse mere", [gAlrum("direct"), gDelVaer(), valgfri(gBad2("Børnebad"))]], ["Kompakt alrum, stort soveværelse", [gAlrum("big"), gSuite(0), gRykSove()]], ["Stort soveværelse af to værelser", [gAlrum("direct"), gSlaaSammen(), valgfri(gBad2("Børnebad"))]], ["Kortere gang, større opholdsrum", [gAlrum("direct"), gKortGang(), valgfri(gSuite(0))]], ["Nyt værelse af opholdsrummet", [gNytVaer(), valgfri(gSuite(0)), valgfri(gBad2("Børnebad"))]]] },
  { id: "aaben", titel: "Det åbne hus", ide: "Ét stort oplevelsesrum med køkken, spiseplads og stue – og færre, større værelser.", opt: {},
    varianter: [["Ét stort rum", [gAlrum("wing"), gOpslug(), valgfri(gSuite(0))]], ["Køkkenet flyttes mod haven", [gKoekkenFlyt("wing", "vaer"), valgfri(gSuite(0)), gGang()]], ["Stuen for sig", [gAlrum("direct"), gOpslug(), valgfri(gSuite(0))]], ["Stort soveværelse", [gAlrum("wing"), gSuite(0), gRykSove()]], ["Med gæstebad", [gAlrum("wing"), gOpslug(), valgfri(gSuite(0)), gBad2("Gæstebad")]], ["Alle værelser bevares", [gAlrum("wing"), valgfri(gSuite(0))]], ["Kompakt alrum", [gAlrum("big"), valgfri(gSuite(0))]], ["Gangen lægges til rummet", [gAlrum("wing"), gKortGang()]], ["Færre, større værelser", [gAlrum("wing"), gSlaaSammen()]], ["Gangen med og færre værelser", [gAlrum("wing"), gSlaaSammen(), gKortGang()]]] },
  { id: "flest", titel: "Flest værelser", ide: "Kompakt køkken-alrum og så mange rum med dør som muligt.", opt: {},
    varianter: [["Køkkenet flyttes – alle rum fra gangen", [gKoekkenFlyt("big", "vaer"), valgfri(gFlereVaer()), gGang(), gBryggers(), gGangBad(), valgfri(gBad2("Børnebad"))]], ["Nyt værelse af spisestuen", [gNytVaer(), gAlrum("direct"), gGangBad(), valgfri(gBad2("Børnebad")), gGang()]], ["Stuen bliver værelse", [gAlrum("big"), gGangBad(), valgfri(gBad2("Børnebad")), gFlereVaer(), gGang()]], ["Lige store værelser", [gAlrum("big"), valgfri(gSuite(0)), gUdlign(), valgfri(gFlereVaer()), gGang()]],
      ["Større alrum", [gAlrum("direct"), gGangBad(), valgfri(gBad2("Børnebad")), gFlereVaer(), gGang()]], ["Uden nyt bad", [gAlrum("big"), gGangBad(), gFlereVaer(), gGang()]], ["Nyt værelse af stuen", [gNytVaer(), gAlrum("big"), gGangBad(), gGang()]], ["Soveværelse med eget bad", [gAlrum("big"), gSuite(0), valgfri(gBad2("Børnebad")), gFlereVaer(), gGang()]], ["Stort værelse deles", [gAlrum("big"), gDelVaer(), valgfri(gFlereVaer()), gGang()]], ["Nyt værelse, alrummet bliver", [gNytVaer(), valgfri(gBad2("Børnebad"))]], ["Nyt værelse og kontor", [gNytVaer(), gVaerTil("Kontor", "kontor")]]] },
  { id: "koekken", titel: "Køkkenet flytter", ide: "Køkkenet rykker ind i opholdsrummet – og det gamle køkken bliver et ekstra rum. Vand og afløb skal føres med, og det er prissat.", opt: {},
    varianter: [["Ekstra værelse", [gKoekkenFlyt("direct", "vaer"), gGangBad(), valgfri(gBad2("Børnebad")), gGang()]], ["Kompakt alrum", [gKoekkenFlyt("big", "vaer"), valgfri(gSuite(0)), gGang(), gBryggers()]], ["Kontor i det gamle køkken", [gKoekkenFlyt("direct", "kontor"), valgfri(gSuite(0)), valgfri(gBad2("Gæstebad")), gGang()]], ["Kun køkkenet", [gKoekkenFlyt("direct", "vaer"), valgfri(gSuite(0)), gGang()]], ["Stuen med i alrummet", [gKoekkenFlyt("wing", "vaer"), valgfri(gSuite(0)), valgfri(gBad2("Børnebad")), gGang()]]] },
  { id: "klassisk", titel: "Rum for sig", ide: "Køkkenet for sig med dør og én stor stue – ro, og støj og mados kan lukkes ude.", opt: {},
    varianter: [["Én stor stue", [gStue(), valgfri(gSuite(0)), valgfri(gBad2("Børnebad"))]], ["Stor stue og nyt værelse", [gNytVaer(), gStue(), valgfri(gSuite(0)), gGang()]], ["Stor stue, stort soveværelse", [gStue(), gSuite(0), gRykSove()]], ["Kun væggene i stuen", [gStue()]], ["Stor stue med walk-in", [gStue(), gSuite(0, true)]], ["Stuen får gangen med", [valgfri(gStue()), gKortGang(), valgfri(gSuite(0))]], ["Stort soveværelse af to værelser", [valgfri(gStue()), gSlaaSammen()]]] },
  { id: "hjemme", titel: "Hjemmearbejde", ide: "Et rigtigt kontor med dør – og et gæsteværelse med eget bad tæt ved.", opt: {},
    varianter: [["Kontor i det største rum", [gAlrum("direct"), gKontor("stor"), valgfri(gSuite(0)), valgfri(gVaerTil("Gæsteværelse")), valgfri(gBad2("Gæstebad")), gGang()]], ["Kontor i det gamle køkken", [gKoekkenFlyt("direct", "kontor"), valgfri(gSuite(0)), valgfri(gVaerTil("Gæsteværelse")), valgfri(gBad2("Gæstebad")), gGang()]], ["Kontor ved køkkenet", [gAlrum("big"), gKontor("lille"), valgfri(gSuite(0)), valgfri(gVaerTil("Gæsteværelse")), valgfri(gBad2("Gæstebad")), gGang()]], ["Nyt kontor af spisestuen", [gNytVaer("Kontor", "kontor"), gAlrum("direct"), valgfri(gSuite(0)), gGang()]],
      ["Kontor i det mindste værelse", [gAlrum("direct"), gVaerTil("Kontor", "kontor"), valgfri(gSuite(0)), valgfri(gBad2("Gæstebad"))]], ["Gæsteværelse mod haven", [gAlrum("direct"), gKontor("stor", "Gæsteværelse"), gVaerTil("Kontor", "kontor"), valgfri(gSuite(0)), valgfri(gBad2("Gæstebad")), gGang()]], ["Kontor skåret af opholdsrummet", [gNytVaer("Kontor", "kontor"), valgfri(gSuite(0))]], ["To arbejdspladser", [gAlrum("big"), gKontor("alle"), valgfri(gSuite(0)), valgfri(gBad2("Gæstebad")), gGang()]]] },
];
// ---------------- Byg selv / ret et forslag: de samme greb som til/fra-valg ----------------
/** Valgene, brugeren kan slå til og fra. type "valg" har faste muligheder, "ja" er til/fra. */
export const VALG = [
  { id: "koekken", navn: "Køkkenet", type: "valg", muligheder: [["bliv", "Bliver hvor det er"], ["flyt", "Flyttes til opholdsrummet"]] },
  { id: "alrum", navn: "Køkken-alrum", type: "valg", muligheder: [["ingen", "Nej – køkkenet for sig"], ["big", "Kompakt"], ["direct", "Mellem"], ["wing", "Størst muligt"]] },
  { id: "gamle", navn: "Det gamle køkken bliver", type: "valg", muligheder: [["vaer", "Værelse"], ["kontor", "Kontor"]], kun: (v) => v.koekken === "flyt" },
  { id: "stue", navn: "Fjern væggene mellem stue og spisestue (én stor stue)", type: "ja", kun: (v) => v.alrum === "ingen" && v.koekken !== "flyt" },
  { id: "vinkel", navn: "Vinkelkøkken i stedet for køkkenø", type: "ja" },
  { id: "nyt", navn: "Del det største opholdsrum (ca. 60/40)", type: "valg", muligheder: [["", "Nej"], ["vaer", "Nyt værelse"], ["kontor", "Nyt kontor"]] },
  { id: "ophold", navn: "Opholdsrum uden for alrummet", type: "valg", muligheder: [["bliv", "Bliver stue/spisestue"], ["vaer", "Bliver værelser"], ["kontor", "Det største bliver kontor"]] },
  { id: "opslug", navn: "Læg værelset ved siden af ind i alrummet", type: "ja" },
  { id: "suite", navn: "Soveværelse med egen dør til badet", type: "ja" },
  { id: "walkin", navn: "Walk-in til soveværelset", type: "ja", kun: (v) => v.suite },
  { id: "ryk", navn: "Større soveværelse (væggen rykkes 0,5–1,5 m)", type: "ja", kun: (v) => v.suite },
  { id: "udlign", navn: "Lige store børneværelser (væggen rykkes)", type: "ja" },
  { id: "delVaer", navn: "Del et stort værelse i to", type: "ja" },
  { id: "slaa", navn: "Læg to værelser sammen til ét stort soveværelse", type: "ja" },
  { id: "kortgang", navn: "Kort gangen af og læg den til opholdsrummet", type: "ja" },
  { id: "gangbad", navn: "Dør til badet fra gangen", type: "ja" },
  { id: "bad2", navn: "Wc'et bliver et ekstra bad", type: "ja" },
];
export const STD_VALG = { koekken: "bliv", alrum: "direct", gamle: "vaer", stue: false, vinkel: false, nyt: "", ophold: "bliv", opslug: false, suite: false, walkin: false, ryk: false, udlign: false, delVaer: false, slaa: false, kortgang: false, gangbad: false, bad2: false };
/** Valgene bag et forslag, aflæst af det, grebene faktisk gjorde. */
const valgAf = (f, opt = {}) => ({ ...STD_VALG, koekken: f.koekkenFlyt ? "flyt" : "bliv", alrum: f.alrum ? f.alrum.mode || "direct" : "ingen", gamle: f.koekkenFlyt?.tilRolle === "kontor" ? "kontor" : "vaer", stue: !!f.stue, vinkel: !!opt.vinkel, nyt: f.nyt ? (f.nyt.navn === "Kontor" ? "kontor" : "vaer") : "",
  ophold: f.flere ? "vaer" : f.kontorAf ? "kontor" : "bliv", opslug: !!f.opslugt, suite: !!f.suite, walkin: !!f.suite?.walkin, ryk: !!f.ryk, udlign: !!f.udlign, delVaer: !!f.delt, slaa: !!f.slaa, kortgang: !!f.kortgang, gangbad: !!f.gangbad, bad2: !!f.bad2 });
/** Grebene for et sæt valg, i den rækkefølge de skal udføres: [[navn, greb, skalLykkes]]. */
function trinAf(v) { const T = [], add = (navn, g) => T.push([navn, g]);
  if (v.nyt) add(v.nyt === "kontor" ? "Nyt kontor af det største opholdsrum" : "Nyt værelse af det største opholdsrum", gNytVaer(v.nyt === "kontor" ? "Kontor" : "Værelse", v.nyt === "kontor" ? "kontor" : "vaer"));
  if (v.koekken === "flyt") add("Køkkenet flyttes", gKoekkenFlyt(v.alrum === "ingen" ? "direct" : v.alrum, v.gamle)); else if (v.alrum !== "ingen") add("Køkken-alrum", gAlrum(v.alrum));
  if (v.stue && v.alrum === "ingen" && v.koekken !== "flyt") add("Én stor stue", gStue());
  if (v.opslug) add("Værelse lægges ind i alrummet", gOpslug());
  if (v.slaa) add("To værelser lægges sammen", gSlaaSammen());
  if (v.suite) add(v.walkin ? "Soveværelse med dør til bad og walk-in" : "Soveværelse med dør til bad", v.walkin ? gSuite(0, true) : gSuite(0));
  if (v.suite && v.ryk) add("Større soveværelse", gRykSove());
  if (v.delVaer) add("Stort værelse deles i to", gDelVaer());
  if (v.udlign) add("Lige store værelser", gUdlign());
  if (v.ophold === "vaer") add("Opholdsrum bliver værelser", gFlereVaer()); else if (v.ophold === "kontor") add("Opholdsrum bliver kontor", gKontor("stor"));
  if (v.gangbad && !v.suite) add("Dør til badet fra gangen", gGangBad());
  if (v.kortgang) add("Kortere gang", gKortGang());
  if (v.bad2) add("Wc bliver bad", gBad2("Børnebad"));
  return T; }

const dkn = (v) => String(Math.round(v * 10) / 10).replace(".", ","), og = (l) => (l.length > 1 ? l.slice(0, -1).join(", ") + " og " + l[l.length - 1] : l[0] || "");
function tekster(id, f, res, m, diff, hv) {
  const A = res.rum.find((r) => r.role === "alrum"), sov = res.rum.filter((r) => r.role === "sove" || r.role === "vaer").length, sov0 = namedRooms(m).filter((r) => ["sove", "vaer"].includes(roleOf(r.name))).length, kontor = res.rum.filter((r) => r.role === "kontor").length, P = [], lc = (s) => s.toLowerCase(), kf = f.koekkenFlyt, km = diff.koekken?.m;
  const rumVed = (o) => { const hit = res.rum.map((r) => ({ r, d: Math.max(r.bbox.x0 - o.x, o.x - r.bbox.x1, r.bbox.y0 - o.y, o.y - r.bbox.y1, 0) })).filter((x) => x.d < 300 && x.r.role !== "ude").sort((p, q) => p.d - q.d)[0]?.r; if (!hit) return null; const b = hit.bbox, e = [["n", Math.abs(o.y - b.y1)], ["s", Math.abs(o.y - b.y0)], ["e", Math.abs(o.x - b.x1)], ["w", Math.abs(o.x - b.x0)]].sort((p, q) => p[1] - q[1])[0][0]; return { navn: hit.navn, side: e }; };
  const mod = (s) => `mod ${SIDE_DK[s]}${hv?.side === s ? " (haven)" : ""}`;
  if (kf) P.push(`Køkkenet flyttes fra ${lc(kf.fra)} til ${lc(kf.til)}${kf.modHave && hv?.side ? `, så køkken-alrummet ligger ud mod haven (${SIDE_DK[hv.side]})` : ""}. Det kræver nye vand- og afløbsføringer${km ? ` – ca. ${dkn(km)} m rør fra det gamle køkken` : ""} – og er prissat nedenfor.`);
  const m2Af = (rid, alt) => res.rum.find((r) => r.id === rid)?.m2 ?? alt, nytNavn = f.nyt ? (f.nyt.navn === "Kontor" ? "det nye kontor" : "det nye værelse") : "";
  if (f.nyt) P.push(`${f.nyt.fra} deles med en ny væg (${100 - f.nyt.andel}/${f.nyt.andel}): ${f.nyt.navn === "Kontor" ? "et nyt kontor" : "et nyt værelse"} på ${dkn(m2Af(f.nyt.id, f.nyt.m2))} m². Væggen står, hvor der ingen væg er i dag.`);
  if (f.alrum && A) P.push(kf ? `${og(f.alrum.af.map((r) => r.navn))} bliver ét køkken-alrum på ${dkn(A.m2)} m².` : `Væggene mellem ${og(f.alrum.af.map((r) => lc(r.navn)))} fjernes – køkken-alrum på ${dkn(A.m2)} m².`);
  if (kf) P.push(`Det gamle køkken (${dkn(kf.m2)} m²) bliver ${lc(kf.bliver)}.`);
  if (res.indret?.zoner && (res.indret.zoner.length || res.indret.oe)) P.push(`Køkken-alrummet indrettes i zoner: køkken${res.indret.oe === "vinkel" ? " i vinkel" : res.indret.oe ? ` med ${res.indret.oe === "ø" ? "køkkenø" : "halvø"}` : " (ikke bredt nok til køkkenø)"}${res.indret.zoner.length ? ", " + og(res.indret.zoner) : ""}.`);
  if (f.stue) { const S = res.rum.find((r) => r.role === "stue" && r.ny); P.push(`Væggene mellem ${og(f.stue.af.map((r) => lc(r.navn)))} fjernes – én stue på ${dkn(S?.m2 || 0)} m²${res.indret?.stue?.length ? ` med ${og(res.indret.stue)}` : ""}. Køkkenet beholder sin dør, så støj og mados kan lukkes ude.`); }
  if (f.delt) P.push(`${f.delt.fra} (${dkn(f.delt.m2)} m²) deles i to værelser med en ny væg.`);
  if (res.indret?.oe === "vinkel") P.push("Køkkenet får et vinkelben i hjørnet (vinkelkøkken).");
  if (f.opslugt) P.push(`${f.opslugt.navn} (${dkn(f.opslugt.m2)} m²) lægges ind i opholdsrummet.`);
  if (f.suite) P.push(`${f.suite.bed} bliver soveværelse med egen dør til ${lc(f.suite.bad)}${f.suite.walkin ? ` og walk-in (taget fra ${lc(f.suite.walkin.fra)})` : " og garderobeskabe"}.`);
  if (f.ryk) P.push(`Væggen mellem ${lc(f.ryk.rum)} og ${lc(f.ryk.fra)} rykkes ${dkn(f.ryk.mm / 1000)} m: soveværelset går fra ${dkn(f.ryk.foer)} til ${dkn(m2Af(f.ryk.id, f.ryk.efter))} m².`);
  if (f.slaa) P.push(`${og(f.slaa.af)} lægges sammen til ét soveværelse på ${dkn(m2Af(f.slaa.id, 0))} m².`);
  if (f.kortgang) P.push(`Gangen kortes af: ${dkn(f.kortgang.m2)} m² gang, som ingen værelser bruger, lægges til ${lc(f.kortgang.til)}.`);
  if (f.udlign) P.push(`Væggen mellem ${lc(f.udlign.rum)} og ${lc(f.udlign.fra)} rykkes ${dkn(f.udlign.mm / 1000)} m, så det mindste værelse går fra ${dkn(f.udlign.foer)} til ${dkn(m2Af(f.udlign.id, f.udlign.efter))} m².`);
  if (f.gangbad) P.push(`Gangen forlænges gennem ${lc(f.gangbad.fra)}, så ${lc(f.gangbad.bad)} får dør fra gangen.`);
  const navnAf = (rid) => (f.nyt?.id === rid ? nytNavn.replace(/^d/, "D") : res.rum.find((r) => r.id === rid)?.navn);
  for (const g of f.gang || []) { const til = navnAf(g.tilId) || g.til; P.push(`Gangen ${g.drejet ? "drejes" : "forlænges"}${g.gennem.length ? ` gennem ${og(g.gennem.map((x) => (kf && x === kf.bliver ? "det gamle køkken" : lc(x))))}` : ""} (${dkn(g.m2)} m² mere gang), så ${lc(til)} får dør fra gangen${g.bryggers ? "" : " i stedet for fra alrummet"}.`); }
  if (f.bryggers) P.push(`${f.bryggers.af} lægges til bryggerset (${dkn(f.bryggers.m2)} m²), så det stadig har sin egen dør.`);
  { const via = (f.viaAlrum || []).filter((x) => !(res.gennemgang || []).includes(x)).map(navnAf).filter(Boolean); if (via.length) P.push(`${og(via)} nås fra opholdsrummet – gangen kan ikke føres derhen uden at dele et rum i to.`); }
  { const gg = (res.gennemgang || []).map(navnAf).filter(Boolean); if (gg.length) P.push(`${og(gg)} har kun et andet værelse som nabo og nås gennem det.`); }
  if (f.bad2) { const b = res.rum.find((r) => r.navn === f.bad2.navn || r.navn.startsWith(f.bad2.navn)); P.push(`${f.bad2.fra} (${dkn(f.bad2.foer)} m²) udvides til ${lc(f.bad2.navn)} på ${dkn(b?.m2 || 4)} m² med bruser.`); }
  for (const k of f.konv || []) P.push(`${k.fra} (${dkn(k.m2)} m²) bliver ${lc(k.til)}.`);
  for (const o of diff.nyeYderdoere) { const r = rumVed(o); if (r) P.push(`${o.udvidet ? "Vinduet" : "Ydervæggen"} i ${lc(r.navn)} ${mod(r.side)} ${o.udvidet ? "bliver til terrassedør" : `får en ny ${o.width >= 1500 ? "terrassedør" : "dør"} (nyt hul i ydermuren)`}.`); }
  const vin = {}; for (const o of diff.nytGlas) { const r = rumVed(o); if (r) (vin[`${r.navn}|${r.side}|${o.udvidet ? 1 : 0}`] ||= []).push(o); }
  for (const [k, l] of Object.entries(vin)) { const [navn, side, udv] = k.split("|"); P.push(+udv ? `${navn} får større vindue ${mod(side)} (hullet i ydermuren udvides).` : `${navn} får ${l.length > 1 ? l.length + " nye vinduer" : "nyt vindue"} ${mod(side)} (nyt hul i ydermuren) – ellers får rummet ikke lys nok.`); }
  const kk = kf ? `${kf.til} (${dkn(kf.tilM2)} m²) er husets største opholdsrum${kf.modHave && hv?.side ? ` og ligger mod haven (${SIDE_DK[hv.side]})` : ""}. Flyttes køkkenet dertil, bliver køkken, spiseplads og stue ét rum på ${dkn(A?.m2 || 0)} m², og det gamle køkken bliver ${lc(kf.bliver || "værelse")}. Det kræver nye vand- og afløbsføringer${km ? ` (ca. ${dkn(km)} m)` : ""}, som er med i prisen`
    : f.alrum ? `${f.alrum.koekken} (${dkn(f.alrum.koekkenM2)} m²) ligger allerede op ad ${og(f.alrum.af.slice(1).map((r) => lc(r.navn)))}` : "";
  const uden = kf ? "" : ` kan laves uden at flytte vand og afløb`;
  const passer = {
    familie: `${kk}${kf ? "" : `, så et køkken-alrum på ${dkn(A?.m2 || 0)} m²${uden}`}. ${f.suite ? `${f.suite.bad} ligger væg i væg med ${lc(f.suite.bed)}, så forældreafdelingen ${f.suite.walkin ? "kun kræver en dør og et walk-in" : f.ryk ? `kun kræver en dør – og væggen mod ${lc(f.ryk.fra)} kan rykkes ${dkn(f.ryk.mm / 1000)} m, fordi der er plads at tage af` : "kun kræver en dør"}` : ""}${f.bad2 ? `, og ${lc(f.bad2.fra)} kan vokse til et børnebad, hvor afløbet allerede er.` : "."}`,
    aaben: `${kk}${f.opslugt ? `, og ${lc(f.opslugt.navn)} ligger lige ved siden af` : ""}. ${kf ? "" : `Samlet giver det ét rum på ${dkn(A?.m2 || 0)} m² med lys fra ${A?.sider || 2} sider – `}${sov === sov0 ? `${kf ? "A" : "og a"}lle ${sov} værelser bevares` : `${kf ? "Huset får" : "og"} ${sov} værelse${sov === 1 ? "" : "r"} i stedet for ${sov0}`}.`,
    flest: `Huset har ${sov0} værelser i dag. ${kf ? `${kk}. ` : ""}${f.nyt ? `${f.nyt.fra} er stor nok til at blive delt ${100 - f.nyt.andel}/${f.nyt.andel} med en ny væg${f.nyt.viaGang ? ", og det nye værelse får dør fra gangen" : ""}` : f.konv?.length ? `${og(f.konv.map((k) => k.fra))} har egne vinduer og kan lukkes af med en dør uden at røre ydervæggene` : kf ? "Det gamle køkken har eget vindue og ligger ved gangen" : "Værelserne kan få en bedre fordeling"} – så bliver der ${sov} værelser${kontor ? ` og ${kontor === 1 ? "et kontor" : kontor + " kontorer"}` : ""}.${f.gangbad ? ` ${f.gangbad.bad} har i dag kun dør fra et værelse; med en længere gang kan alle bruge det.` : ""}`,
    koekken: kf ? `${kk}. Det gamle køkken (${dkn(kf.m2)} m²) har allerede vindue${f.gang?.length ? ", og gangen kan forlænges gennem det" : " og ligger ved gang og entré"}, så det kan bruges som ${lc(kf.bliver || "værelse")} uden at røre ydervæggene.` : "",
    hjemme: `${kf ? `${kk}. ` : ""}${f.nyt ? `${f.nyt.fra} er stor nok til at blive delt ${100 - f.nyt.andel}/${f.nyt.andel}: den lille del får eget vindue og dør og kan bruges som kontor eller gæsteværelse` : f.konv?.[0] ? `${f.konv[0].fra} (${dkn(f.konv[0].m2)} m²) har eget vindue og ligger væk fra soveværelserne – det kan lukkes af som ${lc(f.konv[0].til)}` : ""}${f.konv?.[f.nyt ? 0 : 1] ? `, og ${lc(f.konv[f.nyt ? 0 : 1].fra)} bliver ${lc(f.konv[f.nyt ? 0 : 1].til)}` : ""}.${f.bad2 ? ` ${f.bad2.fra} ved entréen udvides til gæstebad, så gæster ikke skal gennem familiens bad.` : ""}`,
    klassisk: f.stue ? `${og(f.stue.af.map((r) => r.navn))} ligger op ad hinanden, så væggene imellem kan fjernes uden at røre køkken, bad eller ydervægge. Køkkenet bliver et rum for sig – det er den klassiske løsning, hvor man kan lukke døren for støj og mados.${f.suite ? ` ${f.suite.bad} ligger væg i væg med ${lc(f.suite.bed)}, som får egen dør til badet.` : ""}` : "",
  }[id];
 // Uden køkkengreb (huset har køkken-alrum i forvejen, eller køkkenet lades være) passer standardteksterne ikke
  const gang0 = Math.round(namedRooms(m).filter((r) => CIRC.has(roleOf(r.name))).reduce((s, r) => s + r.area, 0)), egen = !f.alrum && !kf && ["familie", "aaben"].includes(id) || f.slaa || f.kortgang ? `${!f.alrum && !kf && A ? `Huset har køkken-alrum i forvejen (${dkn(A.m2)} m² i forslaget), så pengene kan bruges på resten. ` : f.alrum ? `${kk}. ` : ""}${f.kortgang ? `I dag er ${gang0} m² gang og entré – en del af den bruges ikke af noget værelse. ` : ""}${f.slaa ? `${og(f.slaa.af)} ligger væg i væg, så de kan blive ét rum. Huset får ${sov} værelser i stedet for ${sov0}. ` : ""}${f.suite ? `${f.suite.bad} ligger op ad ${lc(f.suite.bed)}, som får egen dør til badet. ` : ""}${f.nyt ? `${f.nyt.fra} er stor nok til at blive delt. ` : ""}${f.bad2 ? `${f.bad2.fra} kan vokse, hvor afløbet allerede er.` : ""}` : "";
  return { punkter: P, passer: (egen.trim() || passer || P.slice(0, 2).join(" ")).replace(/^[,. ]+/, "").replace(/\.\s*\./g, ".").replace(/\s+/g, " ").trim() };
}
const signatur = (m) => [...intIntervals(m)].map(([k, l]) => k + ":" + l.map((s) => s.map((v) => Math.round(v / 100)).join("-")).join("|")).sort().join(";") + "#" + (m.labels || []).map((l) => l.text + "@" + Math.round(l.x / 500) + "," + Math.round(l.y / 500)).sort().join(",");
// Hvorfor et punkt i moderne-tjekket går tabt – sagt som det valg, forslaget træffer
const TABT = { gang: "flere rum med egen dør kræver mere gang", suite: "soveværelset har ikke længere egen dør til badet", alrum: "køkken og ophold er ikke længere ét rum", have: "opholdsrummet har ikke længere dør til det fri", lys: "et rum får for lidt dagslys", kontor: "kontoret er blevet til værelse", bade: "der er kun ét toilet", bryggers: "bryggerset har ikke egen indgang" };

// ---------------- Stil: hvad en planløsning skal kunne for at passe til den måde, man bor på ----------------
export const STILE = {
  nordisk: { navn: "Nordisk", tekst: "Lyst og åbent: ét stort køkken-alrum, store glaspartier og dør til haven, lidt gang.", glasMaal: 0.15 },
  klassisk: { navn: "Klassisk", tekst: "Rum for sig: køkken med dør, stue for sig, flere rum der kan lukkes af.", glasMaal: 0.1 },
  familie: { navn: "Familie", tekst: "Voksen- og børneafdeling, to bade og mange værelser med dør.", glasMaal: 0.1 },
};
/** Stilen for tegningen: valgt i fanen (m.meta.planStil), ellers den stil, der er valgt under Design → Indretning (m.finish.stil), ellers gættet ud fra husets design, ellers ingen. */
export function planStil(m) { const v = m?.meta?.planStil; if (STILE[v]) return { id: v, kilde: "valgt" }; const fs = m?.finish?.stil; if (fs === "dansk" || fs === "lys") return { id: "nordisk", kilde: "indretning" }; if (fs === "klassisk") return { id: "klassisk", kilde: "indretning" }; const w = m?.design?.window?.style, f = String(m?.design?.facade || "");
  if (/^trae_|puds_hvid/.test(f) || ["panorama", "fag1", "baand"].includes(w)) return { id: "nordisk", kilde: "design" }; if (["dannebrog", "sprosser"].includes(w)) return { id: "klassisk", kilde: "design" }; return { id: null, kilde: null }; }
export const medStil = (m, id) => ({ ...m, meta: { ...(m.meta || {}), planStil: STILE[id] ? id : undefined } });
/** Hvor godt passer en variant til stilen? { point (0–5), fordi: [..], imod: [..] } */
function stilPoint(v, id, m) { const fordi = [], imod = [], A = v.rum.find((r) => r.role === "alrum"), n = (role) => v.rum.filter((r) => role.includes(r.role)).length, gangM2 = v.rum.filter((r) => CIRC.has(r.role)).reduce((s, r) => s + r.m2, 0), tot = v.rum.filter((r) => r.role !== "ude").reduce((s, r) => s + r.m2, 0) || 1, gp = Math.round((gangM2 / tot) * 100);
  const ja = (ok, plus, minus) => { if (ok) fordi.push(plus); else if (minus) imod.push(minus); return ok ? 1 : 0; }; let p = 0;
  const ude = v.diff.nyeYderdoere.some((o) => o.glas) || modernScore(v.m).punkter.find((x) => x.id === "have")?.ok;
  if (id === "nordisk") { p += ja(!!A, "køkken og ophold er ét rum", "køkkenet er lukket af"); p += ja(A && A.m2 >= 35, `alrum på ${dkn(A?.m2 || 0)} m²`, A ? "alrummet er under 35 m²" : ""); p += ja(ude, "dør fra opholdsrummet til haven", "ingen dør til haven"); p += ja(gp <= 10, `kun ${gp} % gang`, `${gp} % gang`); p += ja((A?.sider || 0) >= 2 || v.omfang.glas >= 1, "lys fra flere sider", ""); }
  else if (id === "klassisk") { p += ja(!A, "køkkenet er et rum for sig", "køkkenet står åbent i opholdsrummet"); p += ja(n(["stue"]) >= 1, "stuen er et rum for sig", "ingen særskilt stue"); p += ja(!v.omfang.koekkenFlyttet, "køkkenet bliver, hvor det er", "køkkenet flyttes"); p += ja(n(["vaer", "sove", "kontor"]) >= 3, `${n(["vaer", "sove", "kontor"])} rum med dør`, ""); p += ja(v.omfang.vaegVaek <= 8, "få vægge rives ned", `${dkn(v.omfang.vaegVaek)} m væg rives ned`); }
  else if (id === "familie") { const sov = n(["vaer", "sove"]), sc = modernScore(v.m).punkter; p += ja(sov >= 4, `${sov} værelser`, `${sov} værelser`); p += ja(sc.find((x) => x.id === "suite")?.ok, "soveværelse med eget bad", "intet soveværelse med eget bad"); p += ja(n(["bad"]) >= 2, "to bade", "kun ét bad"); p += ja(!!A, "køkken-alrum", ""); p += ja(v.rum.filter((r) => r.role === "vaer").every((r) => r.m2 >= 8), "alle værelser mindst 8 m²", "et værelse er under 8 m²"); }
  return { id, point: p, fordi, imod }; }

// ---------------- Ønsker: hvad skal forslaget kunne? ----------------
export const STD_OENSKER = { vaer: 0, kontor: false, bad2: false, suite: false, koekken: "lige", maxPris: 0 };
/** Har brugeren sagt noget? */
export const harOensker = (o) => !!o && (o.vaer > 0 || o.kontor || o.bad2 || o.suite || (o.koekken && o.koekken !== "lige") || o.maxPris > 0);
export const medOensker = (m, o) => ({ ...m, meta: { ...(m.meta || {}), planOensker: harOensker(o) ? { ...STD_OENSKER, ...o } : undefined } });
/**
 * Alle varianter målt mod ønskerne, bedste først: [{ ide, v, opfyldt: [..], mangler: [..], alle: bool }].
 * o: { vaer (mindst så mange værelser), kontor, bad2, suite, koekken: "lige" | "bliv" | "flyt", maxPris (kr., høj pris) }
 */
export function afOensker(F, o = {}) { const out = [];
  for (const I of F) for (const v of I.varianter) { const op = [], ma = [], t = (ok, ja, nej) => (ok ? op : ma).push(ok ? ja : nej), n = (roles) => v.rum.filter((r) => roles.includes(r.role)).length, sov = n(["vaer", "sove"]), bade = n(["bad"]);
    if (o.vaer > 0) t(sov >= o.vaer, `${sov} værelser`, `kun ${sov} værelser`); if (o.kontor) t(n(["kontor"]) >= 1, "kontor", "intet kontor"); if (o.bad2) t(bade >= 2, "to bade", "kun ét bad");
    if (o.suite) { const ok = modernScore(v.m).punkter.find((x) => x.id === "suite")?.ok; t(ok, "soveværelse med eget bad", "intet soveværelse med eget bad"); }
    if (o.koekken === "bliv") t(!v.omfang.koekkenFlyttet, "køkkenet bliver stående", "køkkenet flyttes"); if (o.koekken === "flyt") t(v.omfang.koekkenFlyttet, "køkkenet flyttes", "køkkenet bliver stående");
    if (o.maxPris > 0) t(v.omfang.hoej <= o.maxPris, `højst ${Math.round(v.omfang.hoej / 1000)}.000 kr.`, `op til ${Math.round(v.omfang.hoej / 1000)}.000 kr.`);
    out.push({ ide: I, v, opfyldt: op, mangler: ma, alle: !ma.length }); }
  return out.sort((p, q) => p.mangler.length - q.mangler.length || (q.v.stil?.point || 0) - (p.v.stil?.point || 0) || p.v.omfang.hoej - q.v.omfang.hoej); }

/** Det fælles grundlag for alle forslag til et hus: net, haveside, stil og funktionen, der bygger én variant af en række greb. */
function kontekst(m, opt = {}) {
  let Q0 = null; try { Q0 = basePlan(m); } catch { return null; } if (!Q0 || liveRooms(Q0).length < 3) return null;
  const hv = SIDE_DK[opt.haveside] ? { side: opt.haveside, kilde: "valgt", navn: SIDE_DK[opt.haveside] } : haveside(m); Q0.have = hv.side;
  const stil = STILE[opt.stil] ? opt.stil : opt.stil === null ? null : planStil(m).id;
  const sc0 = modernScore(m), s0 = sc0.score, foer = namedRooms(m).map((r) => ({ navn: r.navn, m2: r.area, role: roleOf(r.name) })), seen = new Set([signatur(m)]);
  const scoreOf = (mm) => { const s = modernScore(mm), var0 = (p) => sc0.punkter.find((o) => o.id === p.id)?.ok; return { foer: s0, efter: s.score, vundet: s.punkter.filter((p) => p.ok && !var0(p)).map((p) => p.navn), tabt: s.punkter.filter((p) => !p.ok && var0(p)).map((p) => ({ id: p.id, navn: p.navn, tekst: p.tekst, fordi: TABT[p.id] || "" })) }; };
  const pak = (navn, mm, extra, diff = planDiff(m, mm), gentag = false) => { const sig = signatur(mm); if (seen.has(sig) && !gentag) return null; seen.add(sig); const v = { navn, m: mm, foer, diff, omfang: scopeOf(m, mm, diff), score: scoreOf(mm), vaegge: diff.vaek.length + diff.nye.length, ...extra }; v.stil = stil ? stilPoint(v, stil, m) : { id: null, point: 0, fordi: [], imod: [] }; return v; };
  /** steps: greb-funktioner, eller [[navn, greb]] når fejl skal meldes tilbage (så springes et greb, der ikke kan lade sig gøre, over). */
  const byg = (id, navn, steps, o = {}, meld = null) => { let res = null; try { const Q = fork(Q0); Q.facts = {};
      const ok = meld ? (steps.forEach(([n, g]) => { const T = fork(Q); if (g(T) === false) meld.push(n); else adopt(Q, T); }), true) : steps.every((s) => s(Q) !== false);
      if (ok) { res = toModel(Q, Q0, { ...o, haveside: hv.side, haveSikker: hv.kilde === "valgt" || hv.kilde === "grund", glasMaal: stil ? STILE[stil].glasMaal : 0.1 }); if (res) res.facts = Q.facts; } } catch (e) { if (opt.debug) console.warn(navn, e); res = null; }
    if (!res) return null; const visNavn = res.facts.koekkenFlyt && !res.facts.koekkenFlyt.modHave ? navn.replace("mod haven", "til det største rum") : navn, diff = planDiff(m, res.m);
    return pak(visNavn, res.m, { rum: res.rum.map((r) => ({ navn: r.navn, m2: r.m2, role: r.role, ny: r.ny, sider: r.sider })), indret: res.indret, valg: valgAf(res.facts, o), ...tekster(id, res.facts, res, m, diff, hv) }, diff, !!meld); };
  return { Q0, hv, stil, pak, byg };
}
/**
 * Byg selv, eller ret et forslag: valg er til/fra-valgene fra VALG. Returnerer { v (varianten, eller null hvis huset ikke hænger sammen), ikke: [greb, der ikke kunne lade sig gøre] }.
 */
export function bygSelv(m, valg = {}, opt = {}) {
  m = klargoer(m).m;
  const C = m?.walls?.length ? kontekst(m, opt) : null; if (!C) return { v: null, ikke: ["Huset kan ikke lægges om (skråvægge eller for få rum)."] };
  const w = { ...STD_VALG, ...valg }, ikke = [], v = C.byg("egen", "Dit eget forslag", [...trinAf(w), ["Gang til nye værelser", gGang()], ["Bryggersdør", foerste(gBryggers())]], { vinkel: !!w.vinkel, bryggersDoer: false }, ikke);
  if (!v) return { v: null, ikke: [...ikke, "Med de valg hænger huset ikke sammen: et rum ville stå uden dør eller uden vindue. Slå et valg fra, og prøv igen."] };
  if (w.vinkel && v.indret?.oe !== "vinkel") ikke.push("Vinkelkøkken (køkkenrækken står ikke i et hjørne)");
  return { v: { ...v, id: "egen-1", valg: { ...v.valg, vinkel: !!w.vinkel } }, ikke };
}

/**
 * Hele nye planløsninger: [{ id, titel, ide, varianter: [{ id, navn, m, passer, punkter[], rum[], foer[], diff, omfang, score: { foer, efter, vundet[], tabt[{ id, navn, tekst, fordi }] }, vaegge }] }].
 * Varianter, der ligner en anden i samme idé, er sorteret fra; højst fire pr. idé. opt.haveside overstyrer tegningens haveside.
 * Tom liste, hvis huset ikke kan lægges i et net (skråvægge) eller mangler køkken.
 */
export function storeForslag(m, opt = {}) {
  if (!m?.walls?.length) return [];
  m = klargoer(m).m;
  const C = kontekst(m, opt); if (!C) return [];
  const { Q0, hv, stil, pak } = C, out = [], alle = [], max = opt.max || 6;
  const tag = (vs, v, pre) => { if (!v || vs.length >= max || vs.some((x) => lignerHinanden(x.m, v.m)) || alle.some((x) => { const f = forskel(x.m, v.m); return f.m < 0.5 && f.navne < 2 && !f.koekken; })) return; const u = { ...v, id: pre + "-" + (vs.length + 1) }; vs.push(u); alle.push(u); };
  // Store ændringer først (mindst tre vægstykker). I aflange huse er væggene få og lange: dér tæller meter væg, og er der stadig få forslag, også nye rum og døre
  const reserve = new Map(), meter = (v) => v.omfang.vaegVaek + v.omfang.vaegNy;
  const bedste = new Map(); for (const I of IDEER) { const vs = []; bedste.set(I.id, vs); reserve.set(I.id, []);
    for (const [navn, steps] of I.varianter) { if (vs.length >= max) break; const v = C.byg(I.id, navn, steps, I.opt); if (!v) continue; if (v.vaegge >= 3 || (v.vaegge >= 1 && meter(v) >= 4)) tag(vs, v, I.id); else if (v.vaegge >= 1) reserve.get(I.id).push(v); } }
  if (alle.length < 14) for (const I of IDEER) for (const v of reserve.get(I.id)) tag(bedste.get(I.id), v, I.id);
  for (const I of IDEER) { const vs = bedste.get(I.id);
    if (stil) vs.sort((p, q) => q.stil.point - p.stil.point);
    if (vs.length) out.push({ id: I.id, titel: I.titel, ide: I.ide, varianter: vs.map((v, i) => ({ ...v, id: I.id + "-" + (i + 1) })) }); }
  if (stil) { const top = (I) => Math.max(...I.varianter.map((v) => v.stil.point)); out.sort((p, q) => top(q) - top(p)); }
  // Minimal ombygning: de små greb samlet – ingen rum flytter plads
  try { const list = improvements(m), vs = [], pick = (navn, f, passer) => { const l = list.filter(f); if (!l.length) return; const all = applyAll(m, l); if (!all.brugt.length) return; const rb = namedRooms(all.m);
      const v = pak(navn, all.m, { rum: rb.map((r) => ({ navn: r.navn, m2: r.area, role: roleOf(r.name) })), punkter: all.brugt.map((t) => t + "."), passer }); if (v) vs.push({ ...v, id: "minimal-" + (vs.length + 1) }); };
    pick("Uden at røre bad og wc", (p) => p.kategori !== "bad", "Rummene bliver, hvor de er. Jarvis har fundet de steder i netop dette hus, hvor en dør, en fjernet væg eller et større vindue gør mest – og vådrummene får lov at være.");
    pick("Alle små greb", () => true, "Som den første, men også med større bad – det er dét, der gør den dyr.");
    pick("Kun døre, lys og indretning", (p) => ["lys", "praktisk", "fleks"].includes(p.kategori) || p.id === "terrasse", "Ingen indervægge flyttes. Kun nye døre, større vinduer og ny brug af rummene.");
    pick("Kun køkken-alrum", (p) => p.id === "alrum", "Ét greb: væggen ved køkkenet fjernes.");
    if (vs.length) out.push({ id: "minimal", titel: "Minimal ombygning", ide: "De små greb samlet – ingen rum flytter plads.", varianter: vs }); } catch {}
  return out;
}

// ---------------- Stor plantegning til før/efter ----------------
const FILL = { live: "rgba(236,190,120,.30)", bed: "rgba(140,165,225,.26)", wet: "rgba(70,150,240,.42)", hall: "rgba(255,255,255,.07)", out: "rgba(110,200,150,.20)", store: "rgba(192,132,252,.26)", other: "rgba(255,255,255,.04)" };
export const kindOfRole = (role) => (LIVE.has(role) ? "live" : ["sove", "vaer", "kontor"].includes(role) ? "bed" : role === "bad" || role === "wc" || role === "bryggers" ? "wet" : CIRC.has(role) ? "hall" : role === "ude" ? "out" : role === "depot" ? "store" : "other");
export const FARVER = [["live", "Ophold og køkken"], ["bed", "Værelser"], ["wet", "Bad og bryggers"], ["hall", "Gang og entré"], ["store", "Garderobe"], ["out", "Udhus"]].map(([k, navn]) => ({ k, navn, farve: FILL[k] }));
/**
 * Plantegning som SVG med rumflader farvet efter type, møbler, døre med slag, vinduer og rumnavne med m².
 * diff (planDiff): ændringerne tegnes oven på. side: "foer" viser det, der forsvinder (rødt); "efter" det nye (grønt, ringe om nye døre og glas).
 */
/**
 * Hvor meget plads er der? Rummenes indvendige mål og det trangeste sted omkring møblerne (samme regler som Design → Indretning).
 * { rum: [{ navn, m2, b, d (mm, indvendigt ca.), status: "ok" | "smal" | "trang" | "tom", tekst }], steder (alle målte afstande), smalle: antal }
 */
export function pladsAf(m) {
  if (!m?.walls?.length) return { rum: [], steder: [], smalle: 0 };
  let steder = [], fit = {}; try { steder = clearances(m); fit = roomFit(m, undefined, steder); } catch {}
  const rum = namedRooms(m).filter((r) => roleOf(r.name) !== "ude").map((r) => { const f = fit[r.navn] || fit[r.name] || { status: "tom", tekst: "" }; const b = Math.max(0, Math.round((r.bbox.x1 - r.bbox.x0 - 110) / 10) * 10), d = Math.max(0, Math.round((r.bbox.y1 - r.bbox.y0 - 110) / 10) * 10), firkant = r.area >= (((r.bbox.x1 - r.bbox.x0) * (r.bbox.y1 - r.bbox.y0)) / 1e6) * 0.78;   // vinklede rum har ikke ét mål
    return { navn: r.navn, m2: r.area, b: firkant ? b : 0, d: firkant ? d : 0, status: f.status, tekst: f.tekst }; });
  return { rum, steder, smalle: steder.filter((c) => c.status !== "ok").length };
}
export function planSvg(m, { diff = null, side = "efter", w = 640, have = null, plads = false } = {}) {
  if (!m?.walls?.length) return "";
  const xs = m.walls.flatMap((q) => [q.x1, q.x2]), ys = m.walls.flatMap((q) => [q.y1, q.y2]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), pad = 420, W = x1 - x0 + pad * 2, H = y1 - y0 + pad * 2;
  const X = (x) => Math.round(x - x0 + pad), Y = (y) => Math.round(y1 - y + pad), esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  let fills = "", Q = null; try { Q = basePlan(m); } catch {}
  if (Q) for (const r of liveRooms(Q)) { let d = ""; eachCell(Q, r.id, (i, j, ax, ay, bx, by) => { d += `M${X(ax)} ${Y(by)}h${Math.round(bx - ax)}v${Math.round(by - ay)}h${-Math.round(bx - ax)}z`; }); fills += `<path d="${d}" fill="${FILL[kindOfRole(r.role)]}" shape-rendering="crispEdges"/>`; }
  const items = (m.items || []).map((t) => `<rect x="${-t.w / 2}" y="${-t.d / 2}" width="${t.w}" height="${t.d}" rx="40" transform="translate(${X(t.x)} ${Y(t.y)}) rotate(${-(t.rot || 0)})" fill="rgba(255,255,255,.07)" stroke="rgba(255,255,255,.42)" stroke-width="22"/>`).join("");
  let walls = "", ops = "";
  for (const q of m.walls) { const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) || 1, ux = (q.x2 - q.x1) / L, uy = (q.y2 - q.y1) / L, t = q.type === "int" ? 120 : 300, P = (d2, n = 0) => [X(q.x1 + ux * d2 - uy * n), Y(q.y1 + uy * d2 + ux * n)];
    walls += `<line x1="${X(q.x1)}" y1="${Y(q.y1)}" x2="${X(q.x2)}" y2="${Y(q.y2)}" stroke="${q.type === "int" ? "#aab6c6" : "#eef2f7"}" stroke-width="${t}" stroke-linecap="square"/>`;
    for (const o of q.openings || []) { const a = P(o.pos - o.width / 2), b = P(o.pos + o.width / 2);
      if (o.type === "door") { const n = P(o.pos - o.width / 2, o.width), big = o.width >= 1400; ops += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#10151d" stroke-width="${t + 50}"/>` + (big ? `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${q.type === "int" ? "#aab6c6" : "#40c8ff"}" stroke-width="40" stroke-dasharray="${q.type === "int" ? "120 90" : "none"}"/>` : `<path d="M${a[0]} ${a[1]}L${n[0]} ${n[1]}A${o.width} ${o.width} 0 0 ${(b[0] - a[0]) * (n[1] - a[1]) - (b[1] - a[1]) * (n[0] - a[0]) > 0 ? 0 : 1} ${b[0]} ${b[1]}" fill="none" stroke="#cfd8e3" stroke-width="30"/>`); }
      else ops += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#10151d" stroke-width="${t + 20}"/><line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#40c8ff" stroke-width="${t * 0.42}"/>`; } }
  const rooms = namedRooms(m), short = (s, n) => (s.length > n ? s.slice(0, n - 1) + "." : s), maal = (mm) => (Math.round(mm / 100) / 10).toFixed(1).replace(".", ",");
  // Fri plads: mållinjer, hvor der er smalt eller trangt omkring møblerne (røde/gule), som i Indretning
  let pl = ""; if (plads) { try { pl = `<g transform="translate(${pad - x0} ${y1 + pad})">${clearanceSVG(clearances(m), { px: 22 })}</g>`; } catch {} }
  const labels = rooms.map((r) => { const bw = r.bbox.x1 - r.bbox.x0, bh = r.bbox.y1 - r.bbox.y0, fs = Math.max(230, Math.min(430, Math.min(bw / 5.2, bh / 3))), lx = r.lx ?? r.x, ly = r.ly ?? r.y, name = short(r.name, Math.max(4, Math.floor(bw / (fs * 0.56))));
    return `<g font-family="Inter, system-ui, sans-serif" text-anchor="middle" paint-order="stroke" stroke="#10151d" stroke-width="${fs * 0.2}" stroke-linejoin="round"><text x="${X(lx)}" y="${Y(ly)}" font-size="${fs}" font-weight="650" fill="#f2f5f9">${esc(name)}</text><text x="${X(lx)}" y="${Y(ly) + fs * 1.1}" font-size="${fs * 0.8}" fill="#b9c4d2">${String(r.area).replace(".", ",")} m²</text>${plads && bw > 2200 && bh > 2400 && r.area >= ((bw * bh) / 1e6) * 0.78 ? `<text x="${X(lx)}" y="${Y(ly) + fs * 1.95}" font-size="${fs * 0.66}" fill="#8f9bab">${maal(bw - 110)} × ${maal(bh - 110)} m</text>` : ""}</g>`; }).join("");
  let dz = "";
  if (diff) { const ring = (o, c) => `<circle class="pi-mark" cx="${X(o.x)}" cy="${Y(o.y)}" r="${Math.max(520, o.width * 0.62)}" fill="${c}" fill-opacity=".18" stroke="${c}" stroke-width="80"/>`, ln = (q, c, sw, dash = "") => `<line class="pi-mark" x1="${X(q.x1)}" y1="${Y(q.y1)}" x2="${X(q.x2)}" y2="${Y(q.y2)}" stroke="${c}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ""} stroke-linecap="butt"/>`;
    if (side === "foer") dz += diff.vaek.map((q) => ln(q, "#ff5d5d", 230, "300 170")).join("") + diff.lukkedeDoere.map((o) => ring(o, "#ff5d5d")).join("");
    const K = diff.koekken, kt = (x, y, t) => `<text x="${X(x)}" y="${Y(y)}" font-size="250" font-weight="700" fill="#fb923c" text-anchor="middle" font-family="Inter, system-ui, sans-serif" paint-order="stroke" stroke="#10151d" stroke-width="60">${t}</text>`;
    if (K && side === "foer") dz += `<circle class="pi-mark" cx="${X(K.fra.x)}" cy="${Y(K.fra.y)}" r="900" fill="#fb923c" fill-opacity=".16" stroke="#fb923c" stroke-width="70" stroke-dasharray="220 160"/>` + kt(K.fra.x, K.fra.y - 1250, "Køkkenet flyttes");
    if (K && side !== "foer") dz += `<path class="pi-mark" d="M${X(K.fra.x)} ${Y(K.fra.y)}L${X(K.fra.x)} ${Y(K.til.y)}L${X(K.til.x)} ${Y(K.til.y)}" fill="none" stroke="#fb923c" stroke-width="70" stroke-dasharray="220 160"/><circle cx="${X(K.fra.x)}" cy="${Y(K.fra.y)}" r="150" fill="#fb923c"/><circle class="pi-mark" cx="${X(K.til.x)}" cy="${Y(K.til.y)}" r="900" fill="#fb923c" fill-opacity=".16" stroke="#fb923c" stroke-width="70"/>`;
    if (side === "foer") {} else dz += diff.vaek.map((q) => ln(q, "#ff5d5d", 70, "260 200")).join("") + diff.nye.map((q) => ln(q, "#4ade80", 250)).join("") + diff.nyeDoere.map((o) => ring(o, "#fbbf24")).join("") + [...diff.nytGlas, ...diff.nyeYderdoere].map((o) => ring(o, "#40c8ff")).join(""); }
  // Havesiden skrives langs den side af huset, haven ligger mod (nord er op)
  let hv = ""; if (SIDE_DK[have]) { const [hx, hy, rot] = have === "n" ? [W / 2, 300, 0] : have === "s" ? [W / 2, H - 110, 0] : have === "e" ? [W - 110, H / 2, 90] : [300, H / 2, -90]; hv = `<text x="${hx}" y="${hy}" transform="rotate(${rot} ${hx} ${hy})" font-size="300" font-weight="700" letter-spacing="60" fill="#6ee7a0" text-anchor="middle" font-family="Inter, system-ui, sans-serif">HAVE</text>`; }
  return `<svg viewBox="0 0 ${W} ${H}" width="${w}" role="img" aria-label="${side === "foer" ? "Huset i dag" : "Forslaget"}" style="max-width:100%;height:auto;display:block">${fills}${items}${walls}${ops}${side === "efter" ? "" : dz}${labels}${side === "efter" ? dz : ""}${pl}${hv}</svg>`;
}

/** Rummene som firkanter (til 3D-forhåndsvisningen): [{ navn, role, kind, rects: [{ x0, y0, x1, y1 }] }]. */
export function roomRects(m) { let Q = null; try { Q = basePlan(m); } catch {} if (!Q) return [];
  return liveRooms(Q).map((r) => { const rects = []; eachCell(Q, r.id, (i, j, x0, y0, x1, y1) => rects.push({ x0, y0, x1, y1 })); return { navn: r.navn, role: r.role, kind: kindOfRole(r.role), rects }; }); }

/** Hvorfor får huset ingen hele planløsninger? En konkret forklaring, man kan gøre noget ved. */
export function hvorforIngen(m0) {
  if (!m0?.walls?.length) return "Der er ingen vægge på tegningen endnu.";
  const { m } = klargoer(m0), skraa = m.walls.filter((w) => w.type !== "int" && Math.abs(w.x1 - w.x2) > 5 && Math.abs(w.y1 - w.y2) > 5).length;
  if (skraa) return `Huset har ${skraa} ${skraa === 1 ? "skrå ydervæg" : "skrå ydervægge"}, og dem kan Jarvis ikke lægge rum op ad endnu.`;
  const Q = basePlan(m), n = Q ? liveRooms(Q).length : 0;
  if (n < 3) return n ? `Jarvis finder kun ${n} ${n === 1 ? "lukket" : "lukkede"} rum på tegningen. Der skal være mindst tre – tjek i Plan, at væggene når hinanden hele vejen rundt om rummene.` : "Jarvis finder ingen lukkede rum. Tjek i Plan, at ydervæggene når hinanden hele vejen rundt.";
  if (!liveRooms(Q).some((r) => LIVE.has(r.role))) return "Der er hverken stue eller køkken blandt rumnavnene. Sæt navne på i Plan, og prøv igen.";
  return "De planløsninger, Jarvis har prøvet, ville give et rum uden dør eller vindue. Prøv “Ret forslaget” eller de små greb nedenfor.";
}
