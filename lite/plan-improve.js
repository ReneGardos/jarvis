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
