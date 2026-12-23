// Forslag til en bedre planløsning: Jarvis ser på huset, som det er tegnet, og finder ændringer, der typisk
// gør en bolig bedre – åbent køkken, større bad, mere dagslys, et rigtigt soveværelse. Hvert forslag er en række
// små ændringer (cad-ops.js), så det kan vises før/efter og bruges med ét tryk. Rene funktioner (ingen DOM).
import { applyOps, namedRooms, findRoom, roomGlass, outerSides, doorBetween, outerDoor } from "./cad-ops.js";
import { validateModel } from "./cad.js";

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
  const beds = rooms.filter((r) => BED.test(r.name)), baths = rooms.filter((r) => BATH.test(r.name) || /gæstebad|wc/i.test(r.name));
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
import { autoFurnish, addItem } from "./cad-items.js";

const clone = (x) => JSON.parse(JSON.stringify(x));
const TOL = 90, INT_T = 108;
const ROLES = [[/udhus|garage|carport|skur|redskab|overdæk|udestue|vinterhave|drivhus/i, "ude"], [/alrum/i, "alrum"], [/køkken|koekken/i, "koekken"], [/^wc|toilet/i, "wc"], [/^bad|badevær|bruse|gæstebad|børnebad/i, "bad"], [/spise/i, "spise"], [/stue|ophold/i, "stue"],
  [/sove|forældre/i, "sove"], [/kontor|arbejds/i, "kontor"], [/værelse|vaerelse|kammer|børne/i, "vaer"], [/entr|forstue|vindfang|hall/i, "entre"], [/gang|fordeling|korridor/i, "gang"], [/bryggers|vaskerum|grovkøkken|teknik/i, "bryggers"], [/walk|garderobe|depot|pulter|skab/i, "depot"]];
export const roleOf = (name) => (ROLES.find(([re]) => re.test(String(name || "").trim())) || [0, "andet"])[1];
const CIRC = new Set(["entre", "gang"]), LIVE = new Set(["alrum", "stue", "koekken", "spise"]), HAB = new Set(["alrum", "stue", "koekken", "spise", "sove", "vaer", "kontor"]);
const MIN_M2 = { vaer: 7.5, sove: 9.5, kontor: 5.5, bad: 3.4, wc: 1.5, depot: 2.2, gang: 1.5, entre: 2.5, alrum: 22, stue: 9, koekken: 6, spise: 5, bryggers: 3 };
const MIN_W = { vaer: 2300, sove: 2700, kontor: 1900, bad: 1300, wc: 850, depot: 1100, gang: 950, entre: 1200, alrum: 3000, stue: 2800, koekken: 1900, spise: 1900, bryggers: 1300 };
const FURN = { sove: "Soveværelse", vaer: "Værelse", kontor: "Kontor", bad: "Bad", wc: "Toilet", bryggers: "Bryggers", koekken: "Køkken", spise: "Spisestue", stue: "Stue" };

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
export function basePlan(m) {
  const g = gridOf(m); if (!g) return null;
  const { nx, ny, V, H } = g, n = nx * ny, cell = new Int16Array(n).fill(-2), st = [];
  const nb = (k) => { const i = k % nx, j = (k - i) / nx, out = []; if (i > 0 && !V[j * (nx + 1) + i]) out.push(k - 1); if (i < nx - 1 && !V[j * (nx + 1) + i + 1]) out.push(k + 1); if (j > 0 && !H[j * nx + i]) out.push(k - nx); if (j < ny - 1 && !H[(j + 1) * nx + i]) out.push(k + nx); return out; };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const open = (i === 0 && !V[j * (nx + 1)]) || (i === nx - 1 && !V[j * (nx + 1) + nx]) || (j === 0 && !H[i]) || (j === ny - 1 && !H[ny * nx + i]); if (open && cell[j * nx + i] === -2) { cell[j * nx + i] = -1; st.push(j * nx + i); } }
  while (st.length) for (const q of nb(st.pop())) if (cell[q] === -2) { cell[q] = -1; st.push(q); }
  let id = 0; for (let k = 0; k < n; k++) if (cell[k] === -2) { cell[k] = id; st.push(k); while (st.length) for (const q of nb(st.pop())) if (cell[q] === -2) { cell[q] = id; st.push(q); } id++; }
  const rooms = Array.from({ length: id }, (_, i) => ({ id: i, navn: "Rum", name: "Rum", role: "andet", net: 0 })), Q = { m, g, cell, rooms, ex: [], ey: [] };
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
function bigRect(Q, id) { const { nx, ny, xs, ys } = Q.g; let best = null;
  for (let i0 = 0; i0 < nx; i0++) for (let j0 = 0; j0 < ny; j0++) { if (Q.cell[j0 * nx + i0] !== id) continue; let iMax = nx;
    for (let j1 = j0; j1 < ny; j1++) { let i1 = i0; while (i1 < iMax && Q.cell[j1 * nx + i1] === id) i1++; iMax = i1; if (iMax === i0) break; const a = (xs[iMax] - xs[i0]) * (ys[j1 + 1] - ys[j0]); if (!best || a > best.a) best = { a, x0: xs[i0], y0: ys[j0], x1: xs[iMax], y1: ys[j1 + 1] }; } }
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
function roomOk(Q, r, E) {
  const a = grossOf(Q, r.id); if (!a) return true; if (r.role === "ude" || r.role === "andet") return true;
  if (a < (MIN_M2[r.role] || 2)) return false;
  const br = bigRect(Q, r.id), short = Math.min(br.x1 - br.x0, br.y1 - br.y0); if (short < (MIN_W[r.role] || 1000)) return false;
  if (!LIVE.has(r.role) && !CIRC.has(r.role) && br.a / 1e6 < a * 0.72) return false;
  if (HAB.has(r.role) && !extRunsOf(E, r.id).some((e) => e.b - e.a >= 1200)) return false;
  // sammenhængende?
  const { nx, ny } = Q.g, seen = new Set(), st = []; let first = -1, cnt = 0; for (let k = 0; k < nx * ny; k++) if (Q.cell[k] === r.id) { cnt++; if (first < 0) first = k; }
  st.push(first); seen.add(first); while (st.length) { const k = st.pop(), i = k % nx, j = (k - i) / nx; for (const q of [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, j > 0 ? k - nx : -1, j < ny - 1 ? k + nx : -1]) if (q >= 0 && Q.cell[q] === r.id && !seen.has(q)) { seen.add(q); st.push(q); } }
  return seen.size === cnt;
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
  for (const r of live) if (!roomOk(Q, r, E)) return null;
  // Indervægge: hvor to forskellige rum mødes (og indervægge, der står i husets yderkant)
  const need = E.filter((e) => (e.p >= 0 && e.q >= 0 && e.p !== e.q && e.t !== 2) || ((e.p < 0 || e.q < 0) && e.t === 1)).sort((p, q) => p.v - q.v || p.k - q.k || p.a - q.a), segs = [];
  for (const e of need) { const l = segs[segs.length - 1]; if (l && l.v === e.v && l.k === e.k && e.a <= l.b + 1) l.b = Math.max(l.b, e.b); else segs.push({ v: e.v, k: e.k, a: e.a, b: e.b }); }
  const tInt = m0.walls.find((w) => w.type === "int")?.thickness || INT_T;
  const walls = m0.walls.filter((w) => w.type !== "int").map(clone), ints = segs.map((s) => ({ s, w: s.v ? { x1: s.k, y1: s.a, x2: s.k, y2: s.b, thickness: tInt, type: "int", openings: [] } : { x1: s.a, y1: s.k, x2: s.b, y2: s.k, thickness: tInt, type: "int", openings: [] } }));
  // Døre
  const old = []; for (const w of m0.walls) if (w.type === "int") for (const o of w.openings || []) if (o.type === "door") old.push({ ...openingAt(w, o), width: o.width, v: Math.abs(w.x1 - w.x2) <= 5 });
  const free = (iw, c, width) => c - width / 2 >= iw.s.a + 120 && c + width / 2 <= iw.s.b - 120 && iw.w.openings.every((o) => Math.abs(o.pos - (c - iw.s.a)) >= (o.width + width) / 2 + 150);
  const put = (seg, c, width, extra = {}) => { const iw = ints.find((x) => x.s.v === seg.v && x.s.k === seg.k && x.s.a <= seg.a + 1 && x.s.b >= seg.b - 1); if (!iw || !free(iw, c, width)) return false; iw.w.openings.push({ type: "door", width, height: 2100, sill: 0, pos: Math.round(c - iw.s.a), ...extra }); iw.w.openings.sort((p, q) => p.pos - q.pos); return true; };
  const links = new Set(), linked = (a, b) => links.has(Math.min(a, b) + ":" + Math.max(a, b));
  const door = (a, b) => { if (linked(a, b)) return true; const ra = R(a), rb = R(b), both = LIVE.has(ra.role) && LIVE.has(rb.role), width = both ? 1800 : [ra.role, rb.role].some((x) => x === "bad" || x === "wc" || x === "depot") ? 800 : 900, sg = sharedSegs(E, a, b), bb = bboxOf(Q, b), tx = (bb.x0 + bb.x1) / 2, ty = (bb.y0 + bb.y1) / 2;
    for (const s of sg) for (const d of old) { if (d.used || d.v !== s.v || Math.abs((s.v ? d.x : d.y) - s.k) > TOL) continue; const c = s.v ? d.y : d.x; if (c - d.width / 2 < s.a + 100 || c + d.width / 2 > s.b - 100) continue; if (put(s, c, both ? d.width : Math.min(d.width, width + 100))) { d.used = true; links.add(Math.min(a, b) + ":" + Math.max(a, b)); return true; } }
    for (const s of sg) { const L = s.b - s.a, wd = Math.min(width, L - 360); if (wd < 700) continue; const cs = [s.a + 300 + wd / 2, s.b - 300 - wd / 2, (s.a + s.b) / 2].filter((c) => c - wd / 2 >= s.a + 150 && c + wd / 2 <= s.b - 150).sort((p, q) => Math.abs(p - (s.v ? ty : tx)) - Math.abs(q - (s.v ? ty : tx)));
      for (const c of cs.length ? cs : [(s.a + s.b) / 2]) if (put(s, c, wd, { ny: true })) { links.add(Math.min(a, b) + ":" + Math.max(a, b)); return true; } }
    return false; };
  const inner = live.filter((r) => r.role !== "ude"), root = inner.find((r) => r.role === "entre") || inner.find((r) => r.role === "gang") || [...inner].sort((p, q) => grossOf(Q, q.id) - grossOf(Q, p.id)).find((r) => LIVE.has(r.role)) || inner[0];
  if (!root) return null; const reached = new Set([root.id]);
  const grow = (okRoom, okParent) => { for (;;) { let best = null; for (const r of inner) { if (reached.has(r.id) || !okRoom(r)) continue; for (const pid of reached) { const p = R(pid); if (!okParent(r, p)) continue; const len = maxShared(E, r.id, pid); if (len < 1060) continue; const sc = (CIRC.has(p.role) ? 100 : LIVE.has(p.role) ? 50 : 10) + Math.min(len, 3000) / 100; if (!best || sc > best.sc) best = { r, p, sc }; } }
      if (!best) return; if (!door(best.r.id, best.p.id)) { best.r._fail = (best.r._fail || 0) + 1; if (best.r._fail > 3) return; continue; } reached.add(best.r.id); } };
  grow((r) => CIRC.has(r.role), (r, p) => CIRC.has(p.role));
  grow((r) => CIRC.has(r.role) || LIVE.has(r.role), (r, p) => CIRC.has(p.role) || LIVE.has(p.role));
  for (let pass = 0; pass < 3; pass++) { grow((r) => r.via == null, (r, p) => CIRC.has(p.role)); grow((r) => r.via != null, (r, p) => p.id === r.via); }
  grow((r) => r.via == null && r.role !== "bad", (r, p) => LIVE.has(p.role));
  grow((r) => r.via != null, (r, p) => p.id === r.via);
  if (inner.some((r) => !reached.has(r.id))) return null;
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
  const main = [...inner].filter((r) => LIVE.has(r.role)).sort((p, q) => (q.role === "alrum") - (p.role === "alrum") || grossOf(Q, q.id) - grossOf(Q, p.id))[0];
  for (const r of inner) { if (!HAB.has(r.role)) continue; const runs = extRunsOf(E, r.id).sort((p, q) => (q.b - q.a) - (p.b - p.a)), area = grossOf(Q, r.id) * 0.92;
    if (r.ny || r.omdannet) for (const run of runs) for (const x of inRun(run)) if (x.o.type !== "door" && x.o.width < 800 && x.c - 600 >= run.a + 300 && x.c + 600 <= run.b - 300 && inRun(run).every((y) => y === x || y.o === x.o || Math.abs(y.c - x.c) >= (y.o.width + 1200) / 2 + 300)) Object.assign(x.o, { width: 1200, height: 1200, sill: 900, ny: true });
    if (main && r.id === main.id && opt.have !== false && !runs.some((run) => inRun(run).some((x) => x.o.type === "door"))) for (const run of [...runs].sort((p, q) => (p.side === entrSide) - (q.side === entrSide) || (q.b - q.a) - (p.b - p.a))) { const c = spot(run, 1800); if (c != null && addExt(run, c, { type: "door", width: 1800, height: 2100, sill: 0, style: "skyde", glas: true })) break;  }
    if (main && r.id === main.id && opt.have !== false && !runs.some((run) => inRun(run).some((x) => x.o.type === "door"))) { const win = runs.filter((run) => run.side !== entrSide).flatMap((run) => inRun(run)).filter((x) => x.o.type !== "door" && x.o.width >= 1100).sort((p, q) => q.o.width - p.o.width)[0]; if (win) Object.assign(win.o, { type: "door", height: 2100, sill: 0, style: "terrasse", glas: true, ny: true }); }
    let glas = runs.reduce((s, run) => s + inRun(run).reduce((q, x) => q + glassOf(x.o), 0), 0), tries = 0;
    while (glas < area * 0.1 && tries++ < 4) { let done = false; for (const run of runs) { const wd = run.b - run.a > 3600 ? 1500 : 1200, c = spot(run, wd); if (c != null && addExt(run, c, { type: "window", width: wd, height: 1200, sill: 900 })) { glas += (wd * 1200) / 1e6; done = true; break; } } if (!done) break; }
  }
  if (opt.bryggersDoer) for (const r of inner.filter((x) => x.role === "bryggers")) { const runs = extRunsOf(E, r.id); if (runs.some((run) => inRun(run).some((x) => x.o.type === "door"))) continue; for (const run of runs) { const c = spot(run, 900); if (c != null && addExt(run, c, { type: "door", width: 900, height: 2100, sill: 0, style: "glas" })) break; } }

  // Rumnavne
  const labels = live.map((r) => { const b = bboxOf(Q, r.id), br = bigRect(Q, r.id), c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2], p = roomAt(Q, c[0], c[1]) === r.id ? c : [(br.x0 + br.x1) / 2, (br.y0 + br.y1) / 2]; return { x: Math.round(p[0]), y: Math.round(p[1]), text: r.name }; });
  // Møbler: det, der står i uændrede rum, bliver stående; resten indrettes efter rummets nye brug
  const cover = {}, inv = {}; { const { nx, ny, xs, ys } = Q.g; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = Q.cell[j * nx + i]; if (c < 0) continue; const o = roomAt(Q0, (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2); if (o >= 0) { (cover[o] ||= new Set()).add(c); (inv[c] ||= new Set()).add(o); } } }
  const same = (o, r) => o.role === r.role || (r.role === "alrum" && LIVE.has(o.role)), stays = (oid) => { if (Q.rooms.some((x) => x.koekkenFra === oid)) return false; const cs = cover[oid]; if (!cs || cs.size !== 1) return false; const r = R([...cs][0]), o = Q0.rooms[oid]; if (o.role === "ude" || o.role === "andet") return true; if (!same(o, r)) return false; return r.role === "alrum" || (inv[r.id].size === 1 && Math.abs(grossOf(Q, r.id) - grossOf(Q0, oid)) < 0.3); };
  let m = { ...clone({ ...m0, walls: [], labels: [], items: [] }), walls, labels, items: (m0.items || []).filter((t) => { const o = roomAt(Q0, t.x, t.y); return o < 0 || stays(o); }).map(clone) };
  delete m.rooms; delete m.plan; delete m.program; if (m.meta?.rum) delete m.meta.rum;
  const oldAt = (k) => { const i = k % Q.g.nx, j = (k - i) / Q.g.nx; return roomAt(Q0, (Q.g.xs[i] + Q.g.xs[i + 1]) / 2, (Q.g.ys[j] + Q.g.ys[j + 1]) / 2); };
  const inset = (b) => ({ x0: b.x0 + 170, y0: b.y0 + 170, x1: b.x1 - 170, y1: b.y1 - 170 }), fakes = [];
  for (const r of inner) {
    if (r.role === "alrum") { let spise = m.items.some((t) => t.type === "spisebord" && roomAt(Q, t.x, t.y) === r.id);
      for (const oid of inv[r.id] || []) { if (stays(oid)) continue; const o = Q0.rooms[oid], T = { ...Q, cell: Q.cell.map((c, k) => (c === r.id && oldAt(k) === oid ? r.id : -1)) }, br = bigRect(T, r.id); if (!br || br.a < 5e6) continue;
        if (oid === r.koekkenFra) { // køkkenrækken op ad væggen mod det gamle køkken, hvor vand og afløb er tættest på
          const sg = sharedSegs(E, r.id, r.koekkenVed).map((x) => ({ ...x, a: Math.max(x.a, x.v ? br.y0 : br.x0), b: Math.min(x.b, x.v ? br.y1 : br.x1) })).filter((x) => x.b - x.a >= 1500).sort((p, q) => (q.b - q.a) - (p.b - p.a))[0];
          if (sg) { const L = Math.min(3000, Math.floor((sg.b - sg.a - 300) / 100) * 100), sd = (sg.v ? (br.x0 + br.x1) / 2 : (br.y0 + br.y1) / 2) > sg.k ? 1 : -1, c = (sg.a + sg.b) / 2; m = addItem(m, "koekken", sg.v ? [sg.k + sd * 380, c] : [c, sg.k + sd * 380], { rot: sg.v ? 90 : 0, w: L }); continue; } }
        const name = LIVE.has(o.role) ? FURN[o.role] || "Stue" : spise ? "" : "Spisestue"; if (name === "Spisestue") spise = true; if (name) fakes.push({ name, bbox: inset(br) }); }
      continue; }
    if ([...(inv[r.id] || [])].some(stays)) continue;
    const br = bigRect(Q, r.id); if (!br) continue;
    if (r.walkin) { const b = inset(br), lx = b.x1 - b.x0 >= b.y1 - b.y0; for (const f of [0.28, 0.72]) m = addItem(m, "garderobe", lx ? [b.x0 + (b.x1 - b.x0) * f, b.y1 - 320] : [b.x0 + 320, b.y0 + (b.y1 - b.y0) * f], { rot: lx ? 0 : 90 }); continue; }
    if (FURN[r.role]) fakes.push({ name: FURN[r.role], bbox: inset(br) });
  }
  m = autoFurnish(m, fakes);
  // Køkken-alrum: køkkenø foran køkkenrækken (hvis der er 80 cm fri bag den) og et spisebord, hvis der ikke står et
  for (const r of inner.filter((x) => x.role === "alrum" && x.ny)) { const inA = (x, y) => roomAt(Q, x, y) === r.id, its = () => m.items.filter((t) => inA(t.x, t.y)), box = (t) => { const q = (t.rot || 0) % 180 === 90, hw = (q ? t.d : t.w) / 2, hd = (q ? t.w : t.d) / 2; return [t.x - hw, t.y - hd, t.x + hw, t.y + hd]; }, fri = (n, luft) => { const a = box(n); return its().every((t) => { const b = box(t); return a[0] - luft >= b[2] || a[2] + luft <= b[0] || a[1] - luft >= b[3] || a[3] + luft <= b[1]; }); };
    const k = its().find((t) => t.type === "koekken");
    if (k && !its().some((t) => t.type === "koekkenoe")) { const lod = (k.rot || 0) % 180 === 90; for (const sg of [1, -1]) { const at = (d) => (lod ? [k.x + sg * d, k.y] : [k.x, k.y + sg * d]), c = at(1650), far = at(2950); if ([at(900), c, far].every(([x, y]) => inA(x, y)) && fri({ x: c[0], y: c[1], w: 2000, d: 900, rot: k.rot || 0 }, 650)) { m = addItem(m, "koekkenoe", c, { rot: k.rot || 0 }); break; } } }
    if (!its().some((t) => t.type === "spisebord")) { const br = bigRect(Q, r.id), lx = br.x1 - br.x0 >= br.y1 - br.y0; let sat = false;
      for (const rot of lx ? [0, 90] : [90, 0]) for (const f of [0.5, 0.3, 0.7, 0.15, 0.85]) { if (sat) break; const c = lx ? [br.x0 + (br.x1 - br.x0) * f, (br.y0 + br.y1) / 2] : [(br.x0 + br.x1) / 2, br.y0 + (br.y1 - br.y0) * f], n = { x: c[0], y: c[1], w: 1800, d: 900, rot }, bx = box(n);
        if (fri(n, 450) && [[bx[0] - 650, bx[1] - 650], [bx[2] + 650, bx[1] - 650], [bx[0] - 650, bx[3] + 650], [bx[2] + 650, bx[3] + 650]].every(([x, y]) => inA(x, y))) { m = addItem(m, "spisebord", c, { rot }); sat = true; } } }
  }
  for (const r of inner.filter((x) => x.kontor)) { const b = inset(bigRect(Q, r.id)); m = addItem(m, "reol", [b.x0 + 450, (b.y0 + b.y1) / 2], { rot: 90 }); if (r.gaest && b.x1 - b.x0 > 2600 && b.y1 - b.y0 > 2600) m = addItem(m, "seng1", [b.x1 - 520, b.y0 + 1050]); }
  for (const r of inner.filter((x) => x.role === "sove")) { const b = inset(bigRect(Q, r.id)); if (!Q.rooms.some((x) => x.walkin && x.via === r.id && grossOf(Q, x.id)) && !m.items.some((t) => t.type === "garderobe" && roomAt(Q, t.x, t.y) === r.id)) m = addItem(m, "garderobe", b.x1 - b.x0 >= b.y1 - b.y0 ? [b.x0 + 350, (b.y0 + b.y1) / 2] : [(b.x0 + b.x1) / 2, b.y0 + 350], { rot: b.x1 - b.x0 >= b.y1 - b.y0 ? 90 : 0 }); }
  try { if (!validateModel(m).ok) return null; } catch { return null; }
  const nr = namedRooms(m); if (nr.length !== live.length) return null;
  const rum = live.map((r) => { const hit = nr.find((x) => roomAt(Q, x.lx ?? x.x, x.ly ?? x.y) === r.id); return { id: r.id, navn: hit?.navn || r.navn, role: r.role, m2: hit?.area ?? Math.round(grossOf(Q, r.id) * 9) / 10, ny: !!r.ny || !!r.omdannet, sider: new Set(extRunsOf(E, r.id).map((e) => e.side)).size, bbox: bboxOf(Q, r.id) }; });
  return { m, rum };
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
  if (group.length < 2) return false;
  const id = addRoom(Q, "Køkken-alrum", "alrum"); Q.facts.alrum = { af: group.map((r) => ({ navn: r.navn, m2: netOf(Q, r) })), koekken: K.navn, koekkenM2: netOf(Q, K) };
  for (const r of group) repaint(Q, r.id, id);
};
/** Køkkenet flytter gennem væggen ind i opholdsrummet ved siden af; det gamle køkken bliver et værelse eller kontor. */
const gFlytKoekken = (navn = "Værelse", mode = "direct") => (Q) => {
  const K = firstOf(Q, "koekken"); if (!K) return false;
  const E = edgeRuns(Q), cand = (set, skip) => liveRooms(Q).filter((r) => r !== skip && !set.includes(r) && LIVE.has(r.role) && set.some((s) => maxShared(E, s.id, r.id) >= 1200)), nb = cand([K], K); if (!nb.length) return false;
  // det nye køkken lægges i det mindste naborum, der har mindst 1,8 m væg mod det gamle (korte rør)
  const zone = nb.filter((r) => maxShared(E, K.id, r.id) >= 1800 && grossOf(Q, r.id) >= 6).sort((p, q) => grossOf(Q, p.id) - grossOf(Q, q.id))[0]; if (!zone) return false;
  const group = [...nb]; if (mode === "wing") group.push(...cand(group, K)); if (group.length < 2) return false;
  const id = addRoom(Q, "Køkken-alrum", "alrum", { koekkenFra: zone.id, koekkenVed: K.id });
  Q.facts.alrum = { af: group.map((r) => ({ navn: r.navn, m2: netOf(Q, r) })), koekken: zone.navn, koekkenM2: netOf(Q, zone), flyt: true }; Q.facts.flyt = { fra: K.navn, m2: netOf(Q, K), til: zone.navn, nyt: navn };
  for (const r of group) repaint(Q, r.id, id);
  Object.assign(K, { name: navn, navn, role: navn === "Kontor" ? "kontor" : "vaer", omdannet: true, ...(navn === "Kontor" ? { kontor: true } : {}) });
};
/** Forældreafdeling: værelset op ad badet bliver soveværelse med dør til badet – evt. med walk-in taget fra opholdsrummet ved siden af. */
const gSuite = (pick = 0, walkin = false) => (Q) => {
  const B = firstOf(Q, "bad"); if (!B) return false; const E = edgeRuns(Q);
  const bed = liveRooms(Q).filter((r) => (r.role === "vaer" || r.role === "sove") && maxShared(E, r.id, B.id) >= 1200).sort((p, q) => grossOf(Q, q.id) - grossOf(Q, p.id))[pick]; if (!bed) return false;
  Q.facts.suite = { bed: bed.navn, m2: netOf(Q, bed), bad: B.navn }; Object.assign(bed, { name: "Soveværelse", navn: "Soveværelse", role: "sove", omdannet: true }); B.via = bed.id;
  if (!walkin) return;
  const bb = bboxOf(Q, bed.id); if (!isRect(Q, bed.id)) return false;
  for (const d of [1500, 1300, 1800]) for (const side of ["e", "w", "n", "s"]) { const T = fork(Q), r = cutStrip(T, bb, side, d); if (!r) continue; const ids = roomsIn(T, r); if (!ids.length || ids.some((c) => c < 0 || !LIVE.has(T.rooms[c].role))) continue;
    const wid = addRoom(T, "Walk-in", "depot", { walkin: true, via: bed.id }); paint(T, r, wid); const E2 = edgeRuns(T); if (![wid, ...ids].every((c) => roomOk(T, T.rooms[c], E2)) || maxShared(E2, wid, bed.id) < 1060) continue;
    T.facts.suite.walkin = { fra: Q.rooms[ids[0]].navn }; adopt(Q, T); return; }
  return false;
};
/** Wc'et vokser ind i naborummet og bliver et bad med bruser. */
const gBad2 = (navn = "Børnebad") => (Q) => {
  const W = liveRooms(Q).filter((r) => r.role === "wc").sort((p, q) => grossOf(Q, p.id) - grossOf(Q, q.id))[0]; if (!W) return false;
  const bb = bboxOf(Q, W.id), OK = ["gang", "entre", "vaer", "sove", "depot", "kontor", "bryggers"]; let best = null;
  for (const side of ["n", "s", "e", "w"]) { const v = side === "e" || side === "w", arr = v ? Q.g.xs : Q.g.ys, edge = side === "e" ? bb.x1 : side === "w" ? bb.x0 : side === "n" ? bb.y1 : bb.y0, sg = side === "e" || side === "n" ? 1 : -1;
    for (const d of [...new Set([...arr.map((a) => (a - edge) * sg).filter((x) => x >= 500 && x <= 1800), 1200])]) { const T = fork(Q), r = cutStrip(T, bb, side, d); if (!r) continue; const ids = roomsIn(T, r); if (!ids.length || ids.some((c) => c < 0 || !OK.includes(T.rooms[c].role))) continue;
      const before = Object.fromEntries(ids.map((c) => [c, grossOf(T, c)])); paint(T, r, W.id); Object.assign(T.rooms[W.id], { name: navn, navn, role: "bad", omdannet: true }); const E2 = edgeRuns(T), g = grossOf(T, W.id);
      if (g < 3.9 || E2.some((e) => e.t === 2 && e.p === W.id && e.q === W.id) || ![W.id, ...ids].every((c) => roomOk(T, T.rooms[c], E2))) continue;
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
const conv = (Q, r, navn, role, extra = {}) => { (Q.facts.konv ||= []).push({ fra: r.navn, m2: netOf(Q, r), til: navn }); Object.assign(r, { name: navn, navn, role, omdannet: true, ...extra }); };
/** Opholdsrum uden for alrummet lukkes af som værelser (eller kontor, hvis de er små). */
const gFlereVaer = () => (Q) => { const l = others(Q); if (!l.length) return false; for (const r of l) if (netOf(Q, r) >= 8) conv(Q, r, "Værelse", "vaer"); else conv(Q, r, "Kontor", "kontor", { kontor: true }); };
/** Et opholdsrum uden for alrummet bliver kontor / gæsteværelse. hvilket: "stor" | "lille" | "alle". */
const gKontor = (hvilket = "stor", navn = "Kontor") => (Q) => { const l = others(Q); if (!l.length) return false; const pick = hvilket === "alle" ? l : [hvilket === "stor" ? l[0] : l[l.length - 1]];
  for (const r of pick) if (navn === "Kontor") conv(Q, r, "Kontor", "kontor", { kontor: true }); else conv(Q, r, navn, netOf(Q, r) >= 7.5 ? "vaer" : "kontor", { gaest: true }); };
/** Det mindste værelse får ny brug (gæsteværelse eller kontor). */
const gVaerTil = (navn, role = "vaer") => (Q) => { const b = liveRooms(Q).filter((r) => r.role === "vaer" && !r.omdannet).sort((p, q) => grossOf(Q, p.id) - grossOf(Q, q.id))[0]; if (!b) return false; conv(Q, b, navn, role, role === "kontor" ? { kontor: true } : { gaest: true }); };
/** Værelset op ad opholdsrummet lægges ind i det. */
const gOpslug = () => (Q) => { const A = firstOf(Q, "alrum"); if (!A) return false; const E = edgeRuns(Q), beds = liveRooms(Q).filter((r) => r.role === "vaer" || r.role === "sove");
  const b = beds.filter((r) => maxShared(E, A.id, r.id) >= 2000).sort((p, q) => maxShared(E, A.id, q.id) - maxShared(E, A.id, p.id))[0]; if (!b || beds.length < 2) return false;
  Q.facts.opslugt = { navn: b.navn, m2: netOf(Q, b) }; repaint(Q, b.id, A.id); };
/** Et nyt værelse skæres af enden på det største opholdsrum (kræver gang og ydervæg dér). */
const gNytVaer = () => (Q) => {
  for (const L of liveRooms(Q).filter((r) => ["stue", "spise", "alrum"].includes(r.role) && isRect(Q, r.id) && grossOf(Q, r.id) >= 26).sort((p, q) => grossOf(Q, q.id) - grossOf(Q, p.id))) { const bb = bboxOf(Q, L.id);
    for (const d of [3000, 2700, 3300]) for (const side of ["w", "e", "s", "n"]) { const T = fork(Q), rr = side === "w" ? { ...bb, x1: bb.x0 + d } : side === "e" ? { ...bb, x0: bb.x1 - d } : side === "s" ? { ...bb, y1: bb.y0 + d } : { ...bb, y0: bb.y1 - d }, v = side === "w" || side === "e", k = line(T, v ? "x" : "y", side === "w" ? rr.x1 : side === "e" ? rr.x0 : side === "s" ? rr.y1 : rr.y0);
      if (side === "w") rr.x1 = k; else if (side === "e") rr.x0 = k; else if (side === "s") rr.y1 = k; else rr.y0 = k; if (hitsOpening(T, v, k, v ? rr.y0 : rr.x0, v ? rr.y1 : rr.x1)) continue;
      const id = addRoom(T, "Værelse", "vaer"); if (!paint(T, rr, id, [L.id])) continue; const E2 = edgeRuns(T);
      if (!roomOk(T, T.rooms[id], E2) || !roomOk(T, T.rooms[L.id], E2) || grossOf(T, L.id) < 18 || !liveRooms(T).some((h) => CIRC.has(h.role) && maxShared(E2, id, h.id) >= 1060)) continue;
      T.facts.nyt = { fra: L.navn, m2: Math.round(grossOf(T, id) * 9) / 10 }; adopt(Q, T); return; } }
  return false;
};

// ---------------- Hvad er ændret, og hvad koster det ----------------
function intIntervals(m) { const map = new Map();
  for (const w of m?.walls || []) { if (w.type !== "int") continue; const v = Math.abs(w.x1 - w.x2) <= 5; if (!v && Math.abs(w.y1 - w.y2) > 5) continue; const key = (v ? "v" : "h") + Math.round((v ? w.x1 : w.y1) / 50) * 50, a = Math.min(v ? w.y1 : w.x1, v ? w.y2 : w.x2), b = Math.max(v ? w.y1 : w.x1, v ? w.y2 : w.x2); if (!map.has(key)) map.set(key, []); map.get(key).push([a, b]); }
  for (const [k, l] of map) { l.sort((p, q) => p[0] - q[0]); const out = []; for (const s of l) { const t = out[out.length - 1]; if (t && s[0] <= t[1] + 60) t[1] = Math.max(t[1], s[1]); else out.push([...s]); } map.set(k, out); }
  return map; }
const minus = (A, B) => { const out = []; for (const [a, b] of A) { let cur = a; for (const [c, d] of B) { if (d <= cur || c >= b) continue; if (c > cur) out.push([cur, c]); cur = Math.max(cur, d); } if (cur < b) out.push([cur, b]); } return out.filter(([a, b]) => b - a >= 250); };
const asWalls = (map, other) => [...map].flatMap(([key, l]) => minus(l, other.get(key) || []).map(([a, b]) => { const v = key[0] === "v", k = +key.slice(1); return v ? { x1: k, y1: a, x2: k, y2: b, type: "int", len: b - a } : { x1: a, y1: k, x2: b, y2: k, type: "int", len: b - a }; }));
/**
 * Forskellen på to huse, målt på selve væglinjerne (en væg, der kun er blevet kortere, tæller kun med det stykke, der er væk).
 * { vaek, nye (indervægsstykker), nyeDoere, lukkedeDoere, nytGlas, nyeYderdoere, nyeMoebler, nyeNavne }
 */
export function planDiff(a, b) {
  const A = intIntervals(a), B = intIntervals(b), ops = (m, ext) => (m?.walls || []).filter((w) => (w.type !== "int") === ext).flatMap((w) => (w.openings || []).map((o) => ({ ...openingAt(w, o), type: o.type === "door" ? "door" : "window", width: o.width, height: o.height, glas: !!o.glas })));
  const near = (l, p) => l.some((q) => q.type === p.type && Math.hypot(q.x - p.x, q.y - p.y) < 200 && Math.abs(q.width - p.width) < 90), onWall = (map, p) => [...map].some(([key, l]) => { const v = key[0] === "v", k = +key.slice(1); return Math.abs((v ? p.x : p.y) - k) < 80 && l.some(([s, e]) => (v ? p.y : p.x) > s && (v ? p.y : p.x) < e); });
  const ia = ops(a, false), ib = ops(b, false), ea = ops(a, true), eb = ops(b, true), d = diffModel(a, b), nyExt = eb.filter((o) => !near(ea, o));
  return { vaek: asWalls(A, B), nye: asWalls(B, A), nyeDoere: ib.filter((o) => !near(ia, o)), lukkedeDoere: ia.filter((o) => !near(ib, o) && onWall(B, o)), nytGlas: nyExt.filter((o) => o.type !== "door"), nyeYderdoere: nyExt.filter((o) => o.type === "door"), nyeMoebler: d.nyeMoebler, nyeNavne: d.nyeNavne };
}

/**
 * Vejledende enhedspriser for ombygning, kr. inkl. moms [lav, høj]. GROFT OVERSLAG – ikke et tilbud.
 * Kilder (slået op 23. dec. 2026):
 *  - Bolius, "Gipsvægge" (ajourført maj 2023): gipsvæg med stålskelet, 2 lag gips og isolering ca. 1.000 kr./m² inkl. moms. https://www.bolius.dk/indvendige-vaegge-af-gips-18952
 *  - Bolius, "Hvor meget koster et nyt badeværelse?" (ajourført maj 2025): bad i eksisterende hus 30.000–40.000 kr./m². https://www.bolius.dk/hvor-meget-koster-et-nyt-badevaerelse-17458
 *  - Handyhand (bud på brugeropgaver, 2025 – tyndt grundlag, moms ikke oplyst): nedrivning af ikke-bærende væg på 10 m² 5.000–12.000 kr.; hul i mur til dørparti (2 m²) 7.200–8.000 kr.
 *    https://handyhand.dk/nedrivning/hvad-koster-nedrivning-af-ikke-baerende-vaeg/pris-data · https://handyhand.dk/murer/hvad-koster-hul-i-mur-til-nyt-doerparti/pris-data
 *  - Appens egne materialepriser (cad-build.js PRICES, ekskl. moms): dør 9.500 kr./stk., vindue 4.200 kr./m² – her lagt 25 % moms på.
 *  - "skøn" = ingen sikker kilde fundet; sat bredt.
 */
export const OMBYG_PRISER = {
  nedriv_m2: { pris: [500, 1200], kilde: "Handyhand 2025" },
  reparation_lbm: { pris: [800, 2000], kilde: "skøn" },
  gipsvaeg_m2: { pris: [1000, 1500], kilde: "Bolius 2023 (ca. 1.000 kr./m²) + tillæg" },
  doer_stk: { pris: [Math.round(PRICES.doer_stk * 1.25 * 0.5), Math.round(PRICES.doer_stk * 1.25)], kilde: "appens dørpris + moms" },
  lukdoer_stk: { pris: [2500, 5000], kilde: "skøn" },
  glas_m2: { pris: [Math.round(PRICES.vindue_m2 * 1.25 + 3600), 15000], kilde: "appens vinduespris + moms, Handyhand (hul i mur)" },
  glas_stk: { pris: [3000, 8000], kilde: "skøn" },
  vaadrum_m2: { pris: [30000, 40000], kilde: "Bolius 2025" },
  baerende_stk: { pris: [25000, 70000], kilde: "skøn" }, ingenioer: { pris: [8000, 20000], kilde: "skøn" },
  koekkenflyt_stk: { pris: [25000, 60000], kilde: "skøn" },
  finish_m2: { pris: [400, 900], kilde: "skøn" }, uforudset: { pris: [0.1, 0.15], kilde: "Bolius anbefaler ca. 10 %" },
};
export const PRISKILDER = [["Bolius: gipsvægge", "https://www.bolius.dk/indvendige-vaegge-af-gips-18952"], ["Bolius: pris på nyt badeværelse", "https://www.bolius.dk/hvor-meget-koster-et-nyt-badevaerelse-17458"], ["Handyhand: nedrivning af væg", "https://handyhand.dk/nedrivning/hvad-koster-nedrivning-af-ikke-baerende-vaeg/pris-data"], ["Handyhand: hul i mur til dør", "https://handyhand.dk/murer/hvad-koster-hul-i-mur-til-nyt-doerparti/pris-data"]];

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
  const kit = (m) => (m.items || []).filter((t) => t.type === "koekken"), koekkenFlyttet = kit(a).length > 0 && kit(b).length > 0 && !kit(b).some((t) => kit(a).some((q) => Math.hypot(q.x - t.x, q.y - t.y) < 600));
  // Berørt gulvareal: rum, der ikke findes magen til i det gamle hus
  const sameRoom = (r) => ra.some((q) => q.name === r.name && Math.abs(q.area - r.area) < 0.3 && Math.abs(q.bbox.x0 - r.bbox.x0) < 150 && Math.abs(q.bbox.y0 - r.bbox.y0) < 150), beroert = Math.round(rb.filter((r) => !sameRoom(r)).reduce((s, r) => s + r.area, 0));
  const glasM2 = Math.round([...d.nytGlas, ...d.nyeYderdoere].reduce((s, o) => s + (o.width * o.height) / 1e6, 0) * 10) / 10, glasN = d.nytGlas.length + d.nyeYderdoere.length;
  const poster = [], add = (post, maengde, enhed, key, extra = {}) => { if (!(maengde > 0)) return; const [lo, hi] = P[key].pris; poster.push({ post, maengde: Math.round(maengde * 10) / 10, enhed, lav: Math.round(maengde * lo), hoej: Math.round(maengde * hi), kilde: P[key].kilde, ...extra }); };
  add("Indervægge rives ned", vaegVaek * H, "m²", "nedriv_m2"); add("Gulv, loft og vægender lukkes efter fjernede vægge", vaegVaek, "m", "reparation_lbm");
  add("Nye indervægge (gips, isoleret)", vaegNy * H, "m²", "gipsvaeg_m2"); add("Nye indvendige døre", d.nyeDoere.length, "stk.", "doer_stk"); add("Døråbninger lukkes", d.lukkedeDoere.length, "stk.", "lukdoer_stk");
  add("Nye vinduer, glaspartier og yderdøre", glasM2, "m²", "glas_m2"); add("Hul i ydermur, overligger og tilslutning", glasN, "stk.", "glas_stk");
  add("Vådrum bygges om", vaadrum.reduce((s, r) => s + r.m2, 0), "m²", "vaadrum_m2");
  if (baerende.length) { add("Stålbjælke/understøtning, hvis væggen er bærende", baerende.length, "stk.", "baerende_stk", { kunHvis: true }); add("Ingeniør (statisk beregning)", 1, "stk.", "ingenioer", { kunHvis: true }); }
  if (koekkenFlyttet) add("Køkkenet flyttes: vand, afløb og el føres hen til den nye plads", 1, "stk.", "koekkenflyt_stk");
  add("Maling, el og gulv i de berørte rum", beroert, "m²", "finish_m2");
  const sum = (k, alle) => poster.filter((p) => alle || !p.kunHvis).reduce((s, p) => s + p[k], 0), r5 = (v) => Math.round(v / 5000) * 5000;
  const lav = r5(sum("lav", false) * (1 + P.uforudset.pris[0])), hoej = r5(sum("hoej", true) * (1 + P.uforudset.pris[1]));
  const grad = (baerende.length && vaadrum.length) || hoej >= 450000 || vaegVaek + vaegNy >= 18 ? "stor" : !baerende.length && !vaadrum.length && hoej < 200000 ? "let" : "mellem";
  const noter = [];
  if (baerende.length) noter.push(`${baerende.length} af de fjernede vægstykker ${baerende.length > 1 ? "kan være" : "kan være"} bærende (${[...new Set(baerende.map((x) => x.grund))].join("; ")}). Få en ingeniør til at se på det, før noget rives ned – den høje pris regner med stålbjælke.`);
  if (vaadrum.length) noter.push(`${vaadrum.map((r) => r.navn).join(" og ")} bygges om med nyt gulv, afløb og vådrumssikring – det er den dyreste post pr. m².`);
  noter.push(vaadFlyttet ? "Et vådrum flytter plads – det kræver nye afløb i gulvet." : "Bad og wc bliver liggende, hvor afløbene er.");
  noter.push(koekkenFlyttet ? "Køkkenet flytter plads. Flytning af vand, afløb og el er med som et skøn – nyt køkkeninventar er ikke med." : "Køkkenet bliver stående, hvor vand og afløb er. Nyt køkkeninventar er ikke med i prisen.");
  return { vaegVaek, vaegNy, doere: d.nyeDoere.length, lukkede: d.lukkedeDoere.length, glas: glasN, glasM2, yderdoere: d.nyeYderdoere.length, vaadrum, vaadFlyttet, koekkenFlyttet, baerende, beroert, poster, lav, hoej, grad, noter };
}
export const GRAD = { let: "Let ombygning", mellem: "Mellem ombygning", stor: "Stor ombygning" };

// ---------------- De fem idéer ----------------
const IDEER = [
  { id: "familie", titel: "Familiehuset", ide: "Stort køkken-alrum, forældreafdeling med eget bad og børnene for sig.", opt: { bryggersDoer: true },
    varianter: [["Walk-in og børnebad", [gAlrum("direct"), gSuite(0, true), gBad2("Børnebad")]], ["Stuen med i alrummet", [gAlrum("wing"), gSuite(0, true), gBad2("Børnebad")]], ["Uden walk-in", [gAlrum("direct"), gSuite(0), gBad2("Børnebad")]], ["Forældre i den anden ende", [gAlrum("wing"), gSuite(1), gBad2("Børnebad")]]] },
  { id: "aaben", titel: "Det åbne hus", ide: "Ét stort oplevelsesrum med køkken, spiseplads og stue – og færre, større værelser.", opt: {},
    varianter: [["Ét stort rum", [gAlrum("wing"), gOpslug(), gSuite(0)]], ["Med gæstebad", [gAlrum("wing"), gOpslug(), gSuite(0), gBad2("Gæstebad")]], ["Stuen for sig", [gAlrum("direct"), gOpslug(), gSuite(0)]], ["Alle værelser bevares", [gAlrum("wing"), gSuite(0)]]] },
  { id: "flest", titel: "Flest værelser", ide: "Kompakt køkken-alrum og så mange rum med dør som muligt.", opt: {},
    varianter: [["Flest rum", [gAlrum("big"), gGangBad(), gBad2("Børnebad"), gFlereVaer()]], ["Større alrum", [gAlrum("direct"), gGangBad(), gBad2("Børnebad"), gFlereVaer()]], ["Uden nyt bad", [gAlrum("big"), gGangBad(), gFlereVaer()]], ["Nyt værelse af stuen", [gNytVaer(), gAlrum("direct"), gGangBad(), gBad2("Børnebad")]], ["Soveværelse med eget bad", [gAlrum("big"), gSuite(0), gBad2("Børnebad"), gFlereVaer()]]] },
  { id: "koekken", titel: "Køkkenet flytter", ide: "Køkkenet rykker ind i opholdsrummet ved siden af – og det gamle køkken bliver et ekstra rum.", opt: {},
    varianter: [["Ekstra værelse", [gFlytKoekken("Værelse"), gGangBad(), gBad2("Børnebad")]], ["Stuen med i alrummet", [gFlytKoekken("Værelse", "wing"), gSuite(0), gBad2("Børnebad")]], ["Kontor i det gamle køkken", [gFlytKoekken("Kontor"), gSuite(0), gBad2("Gæstebad")]], ["Kun køkkenet", [gFlytKoekken("Værelse"), gSuite(0)]]] },
  { id: "hjemme", titel: "Hjemmearbejde", ide: "Et rigtigt kontor med dør – og et gæsteværelse med eget bad tæt ved.", opt: {},
    varianter: [["Kontor i det største rum", [gAlrum("direct"), gKontor("stor"), gSuite(0), gVaerTil("Gæsteværelse"), gBad2("Gæstebad")]], ["Kontor ved køkkenet", [gAlrum("big"), gKontor("lille"), gSuite(0), gVaerTil("Gæsteværelse"), gBad2("Gæstebad")]], ["Gæsteværelse mod haven", [gAlrum("direct"), gKontor("stor", "Gæsteværelse"), gVaerTil("Kontor", "kontor"), gSuite(0), gBad2("Gæstebad")]], ["To arbejdspladser", [gAlrum("big"), gKontor("alle"), gSuite(0), gBad2("Gæstebad")]]] },
];
const dkn = (v) => String(Math.round(v * 10) / 10).replace(".", ","), og = (l) => (l.length > 1 ? l.slice(0, -1).join(", ") + " og " + l[l.length - 1] : l[0] || "");
function tekster(id, f, res, m) {
  const A = res.rum.find((r) => r.role === "alrum"), sov = res.rum.filter((r) => r.role === "sove" || r.role === "vaer").length, sov0 = namedRooms(m).filter((r) => ["sove", "vaer"].includes(roleOf(r.name))).length, kontor = res.rum.filter((r) => r.role === "kontor").length, P = [], lc = (s) => s.toLowerCase();
  if (f.nyt) P.push(`Et nyt værelse på ca. ${dkn(f.nyt.m2)} m² skæres af ${lc(f.nyt.fra)}.`);
  if (f.flyt) P.push(`Køkkenet flytter fra ${lc(f.flyt.fra)} ind i ${lc(f.flyt.til)}; det gamle køkken (${dkn(f.flyt.m2)} m²) bliver ${lc(f.flyt.nyt)}.`);
  if (f.alrum && A) P.push(`Væggene mellem ${og(f.alrum.af.map((r) => lc(r.navn)))} fjernes – køkken-alrum på ${dkn(A.m2)} m².`);
  if (f.opslugt) P.push(`${f.opslugt.navn} (${dkn(f.opslugt.m2)} m²) lægges ind i opholdsrummet.`);
  if (f.suite) P.push(`${f.suite.bed} bliver soveværelse med egen dør til ${lc(f.suite.bad)}${f.suite.walkin ? ` og walk-in (taget fra ${lc(f.suite.walkin.fra)})` : " og garderobeskabe"}.`);
  if (f.gangbad) P.push(`Gangen forlænges gennem ${lc(f.gangbad.fra)}, så ${lc(f.gangbad.bad)} får dør fra gangen.`);
  if (f.bad2) { const b = res.rum.find((r) => r.navn === f.bad2.navn || r.navn.startsWith(f.bad2.navn)); P.push(`${f.bad2.fra} (${dkn(f.bad2.foer)} m²) udvides til ${lc(f.bad2.navn)} på ${dkn(b?.m2 || 4)} m² med bruser.`); }
  for (const k of f.konv || []) P.push(`${k.fra} (${dkn(k.m2)} m²) bliver ${lc(k.til)}.`);
  const kk = f.alrum && !f.flyt ? `${f.alrum.koekken} (${dkn(f.alrum.koekkenM2)} m²) ligger allerede op ad ${og(f.alrum.af.slice(1).map((r) => lc(r.navn)))}` : "";
  const passer = {
    familie: `${kk}, så et køkken-alrum på ${dkn(A?.m2 || 0)} m² kan laves uden at flytte vand og afløb. ${f.suite ? `${f.suite.bad} ligger væg i væg med ${lc(f.suite.bed)}, så forældreafdelingen ${f.suite.walkin ? "kun kræver en dør og et walk-in" : "kun kræver en dør"}` : ""}${f.bad2 ? `, og ${lc(f.bad2.fra)} kan vokse til et børnebad, hvor afløbet allerede er.` : "."}`,
    aaben: `${kk}${f.opslugt ? `, og ${lc(f.opslugt.navn)} ligger lige ved siden af` : ""}. Samlet giver det ét rum på ${dkn(A?.m2 || 0)} m² med lys fra ${A?.sider || 2} sider – ${sov === sov0 ? `og alle ${sov} værelser bevares` : `og ${sov} værelse${sov === 1 ? "" : "r"} i stedet for ${sov0}`}.`,
    flest: `Huset har ${sov0} værelser i dag. ${f.konv?.length ? `${og(f.konv.map((k) => k.fra))} har egne vinduer og kan lukkes af med en dør uden at røre ydervæggene` : "Der kan skæres et værelse af stuen"} – så bliver der ${sov} værelser${kontor ? ` og ${kontor === 1 ? "et kontor" : kontor + " kontorer"}` : ""}.${f.gangbad ? ` ${f.gangbad.bad} har i dag kun dør fra et værelse; med en længere gang kan alle bruge det.` : ""}`,
    koekken: f.flyt ? `${f.flyt.til} ligger væg i væg med ${lc(f.flyt.fra)}, så køkkenet kan rykke gennem væggen med korte rør . Det gamle køkken (${dkn(f.flyt.m2)} m²) har allerede vindue og dør, så det kan bruges som ${lc(f.flyt.nyt)} uden at røre ydervæggene. Sammen med ${og(f.alrum.af.filter((r) => r.navn !== f.flyt.til).map((r) => lc(r.navn)))} bliver det nye køkken-alrum ${dkn(A?.m2 || 0)} m².` : "",
    hjemme: `${f.konv?.[0] ? `${f.konv[0].fra} (${dkn(f.konv[0].m2)} m²) har eget vindue og ligger væk fra soveværelserne – det kan lukkes af som ${lc(f.konv[0].til)}` : ""}${f.konv?.[1] ? `, og ${lc(f.konv[1].fra)} bliver ${lc(f.konv[1].til)}` : ""}.${f.bad2 ? ` ${f.bad2.fra} ved entréen udvides til gæstebad, så gæster ikke skal gennem familiens bad.` : ""}`,
  }[id];
  return { punkter: P, passer: (passer || "").replace(/^, /, "").replace(/\s+/g, " ").trim() };
}
const signatur = (m) => [...intIntervals(m)].map(([k, l]) => k + ":" + l.map((s) => s.map((v) => Math.round(v / 100)).join("-")).join("|")).sort().join(";") + "#" + (m.labels || []).map((l) => l.text + "@" + Math.round(l.x / 500) + "," + Math.round(l.y / 500)).sort().join(",");

/**
 * Hele nye planløsninger: [{ id, titel, ide, varianter: [{ id, navn, m, passer, punkter[], rum[], foer[], diff, omfang, score: { foer, efter }, vaegge }] }].
 * Tom liste, hvis huset ikke kan lægges i et net (skråvægge) eller mangler køkken.
 */
export function storeForslag(m) {
  if (!m?.walls?.length) return [];
  let Q0 = null; try { Q0 = basePlan(m); } catch { return []; } if (!Q0 || liveRooms(Q0).length < 4) return [];
  const s0 = modernScore(m).score, foer = namedRooms(m).map((r) => ({ navn: r.navn, m2: r.area, role: roleOf(r.name) })), out = [], seen = new Set([signatur(m)]);
  const pak = (navn, mm, extra) => { const sig = signatur(mm); if (seen.has(sig)) return null; seen.add(sig); const diff = planDiff(m, mm); return { navn, m: mm, foer, diff, omfang: scopeOf(m, mm, diff), score: { foer: s0, efter: modernScore(mm).score }, vaegge: diff.vaek.length + diff.nye.length, ...extra }; };
  for (const I of IDEER) { const vs = [];
    for (const [navn, steps] of I.varianter) { let res = null; try { const Q = fork(Q0); Q.facts = {}; if (steps.every((s) => s(Q) !== false)) { res = toModel(Q, Q0, I.opt); if (res) res.facts = Q.facts; } } catch { res = null; }
      if (!res) continue; const v = pak(navn, res.m, { rum: res.rum.map((r) => ({ navn: r.navn, m2: r.m2, role: r.role, ny: r.ny })), ...tekster(I.id, res.facts, res, m) }); if (v && v.vaegge >= 3) vs.push({ ...v, id: I.id + "-" + (vs.length + 1) }); }
    if (vs.length) out.push({ id: I.id, titel: I.titel, ide: I.ide, varianter: vs }); }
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
export function planSvg(m, { diff = null, side = "efter", w = 640 } = {}) {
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
  const rooms = namedRooms(m), short = (s, n) => (s.length > n ? s.slice(0, n - 1) + "." : s);
  const labels = rooms.map((r) => { const bw = r.bbox.x1 - r.bbox.x0, bh = r.bbox.y1 - r.bbox.y0, fs = Math.max(230, Math.min(430, Math.min(bw / 5.2, bh / 3))), lx = r.lx ?? r.x, ly = r.ly ?? r.y, name = short(r.name, Math.max(4, Math.floor(bw / (fs * 0.56))));
    return `<g font-family="Inter, system-ui, sans-serif" text-anchor="middle" paint-order="stroke" stroke="#10151d" stroke-width="${fs * 0.2}" stroke-linejoin="round"><text x="${X(lx)}" y="${Y(ly)}" font-size="${fs}" font-weight="650" fill="#f2f5f9">${esc(name)}</text><text x="${X(lx)}" y="${Y(ly) + fs * 1.1}" font-size="${fs * 0.8}" fill="#b9c4d2">${String(r.area).replace(".", ",")} m²</text></g>`; }).join("");
  let dz = "";
  if (diff) { const ring = (o, c) => `<circle class="pi-mark" cx="${X(o.x)}" cy="${Y(o.y)}" r="${Math.max(520, o.width * 0.62)}" fill="${c}" fill-opacity=".18" stroke="${c}" stroke-width="80"/>`, ln = (q, c, sw, dash = "") => `<line class="pi-mark" x1="${X(q.x1)}" y1="${Y(q.y1)}" x2="${X(q.x2)}" y2="${Y(q.y2)}" stroke="${c}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ""} stroke-linecap="butt"/>`;
    if (side === "foer") dz += diff.vaek.map((q) => ln(q, "#ff5d5d", 230, "300 170")).join("") + diff.lukkedeDoere.map((o) => ring(o, "#ff5d5d")).join("");
    else dz += diff.vaek.map((q) => ln(q, "#ff5d5d", 70, "260 200")).join("") + diff.nye.map((q) => ln(q, "#4ade80", 250)).join("") + diff.nyeDoere.map((o) => ring(o, "#fbbf24")).join("") + [...diff.nytGlas, ...diff.nyeYderdoere].map((o) => ring(o, "#40c8ff")).join(""); }
  return `<svg viewBox="0 0 ${W} ${H}" width="${w}" role="img" aria-label="${side === "foer" ? "Huset i dag" : "Forslaget"}" style="max-width:100%;height:auto;display:block">${fills}${items}${walls}${ops}${side === "efter" ? "" : dz}${labels}${side === "efter" ? dz : ""}</svg>`;
}

/** Rummene som firkanter (til 3D-forhåndsvisningen): [{ navn, role, kind, rects: [{ x0, y0, x1, y1 }] }]. */
export function roomRects(m) { let Q = null; try { Q = basePlan(m); } catch {} if (!Q) return [];
  return liveRooms(Q).map((r) => { const rects = []; eachCell(Q, r.id, (i, j, x0, y0, x1, y1) => rects.push({ x0, y0, x1, y1 })); return { navn: r.navn, role: r.role, kind: kindOfRole(r.role), rects }; }); }
