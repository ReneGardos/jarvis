// Ret tegningen med ord eller tale: AI'en svarer med små ændringer ("flyt badets østvæg 50 cm"),
// og de udføres her på den rigtige model. Før skulle AI'en skrive HELE huset om for hver ændring –
// det går galt på rigtige huse (40 vægge kan ikke være i svaret), og resten af tegningen blev ødelagt.
// Rene funktioner (ingen DOM).
import { flytFoto } from "./site-attach.js";
import { detectRooms } from "./cad-plan.js";
import { CATALOG, addItem, autoFurnish } from "./cad-items.js";
import * as F from "./finishes.js";
import { LOFTE, loftOrd } from "./lofte.js";
import { lagOrd } from "./moebel-lag.js";
import { brugBud, egneI, indretHus, rumForslag } from "./indret-auto.js";
import { levelView } from "./levels.js";
import { saetTagetage, tagetage } from "./tagetage.js";
import { foreslaaLoft, saetPaaTag } from "./loft.js";
import { skiftEtager } from "./nyetage.js";
import { komponer } from "./vinduer.js";
import { iSkabelon } from "./drej-hus.js";
import { fjernUdearealer, foelgHuset, lavUdearealer, skiftUdemat } from "./udeareal.js";
import { lignerVaeg, udfoerVaeg, vaegOps, vaegPrompt } from "./vaegtype-ret.js";
import { addSiteElement, removeSiteElement } from "./site-elements.js";

const clone = (x) => JSON.parse(JSON.stringify(x));
const len = (w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
const isV = (w) => Math.abs(w.x1 - w.x2) < 5, isH = (w) => Math.abs(w.y1 - w.y2) < 5;
const dk = (v) => String(Math.round(v * 10) / 10).replace(".", ",");

const SIDES = { nord: "n", op: "n", top: "n", øverst: "n", oeverst: "n", n: "n", syd: "s", ned: "s", bund: "s", nederst: "s", s: "s", øst: "e", oest: "e", højre: "e", hoejre: "e", e: "e", ø: "e", vest: "w", venstre: "w", w: "w", v: "w" };
export const sideOf = (s) => SIDES[String(s || "").toLowerCase().replace(/væg(gen)?|side(n)?|[^a-zæøå]/g, "")] || null;
const SIDE_NAME = { n: "nord", s: "syd", e: "øst", w: "vest" };

/** Møblér efter rummenes navne. Et drejet hus møbleres, som skabelonen ville være blevet, og vendes med. */
const moebler = (m, kun) => iSkabelon(m, (x) => ({ m: autoFurnish(x, namedRooms(x).filter((r) => !kun || r.navn === kun)) })).m;
/** Rummene med entydige navne ("Værelse 1/2/3" fra vest mod øst, nord mod syd). */
export function namedRooms(m) {
  let rooms = []; try { rooms = detectRooms(m); } catch {}
  const by = {}; for (const r of rooms) (by[r.name || "Rum"] ||= []).push(r);
  const out = [];
  for (const [name, list] of Object.entries(by)) {
    list.sort((a, b) => b.bbox.y1 - a.bbox.y1 || a.bbox.x0 - b.bbox.x0);
    list.forEach((r, i) => out.push({ ...r, navn: list.length > 1 ? `${name} ${i + 1}` : name }));
  }
  return out;
}
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-zæøå0-9]/g, "");
export function findRoom(rooms, name) {
  const n = norm(name); if (!n) return null;
  return rooms.find((r) => norm(r.navn) === n) || rooms.find((r) => norm(r.name) === n) || rooms.find((r) => norm(r.navn).startsWith(n) || n.startsWith(norm(r.name))) || rooms.find((r) => norm(r.navn).includes(n)) || null;
}

// Væggene på én side af et rum (akseparallelle vægge på rummets kant, som overlapper rummets udstrækning)
function wallsOnSide(m, r, side, tol = 260) {
  const b = r.bbox, v = side === "e" || side === "w", k = side === "e" ? b.x1 : side === "w" ? b.x0 : side === "n" ? b.y1 : b.y0, a = v ? b.y0 : b.x0, z = v ? b.y1 : b.x1;
  return m.walls.map((w, i) => ({ w, i })).filter(({ w }) => {
    if (v ? !isV(w) : !isH(w)) return false;
    const wk = v ? w.x1 : w.y1, w0 = Math.min(v ? w.y1 : w.x1, v ? w.y2 : w.x2), w1 = Math.max(v ? w.y1 : w.x1, v ? w.y2 : w.x2);
    return Math.abs(wk - k) <= tol && Math.min(w1, z) - Math.max(w0, a) > 300;
  });
}
// Hvor på væggen (afstand fra vægstart) ligger midten af rummets kant?
function posOnWall(w, r) { const cx = (r.bbox.x0 + r.bbox.x1) / 2, cy = (r.bbox.y0 + r.bbox.y1) / 2, L = len(w), ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L; return Math.max(0, Math.min(L, (cx - w.x1) * ux + (cy - w.y1) * uy)); }
function span(w, r) { const v = isV(w), a = v ? r.bbox.y0 : r.bbox.x0, z = v ? r.bbox.y1 : r.bbox.x1, s = v ? w.y1 : w.x1, e = v ? w.y2 : w.x2, d = e >= s ? 1 : -1; const p = [(a - s) * d, (z - s) * d].sort((x, y) => x - y); return [Math.max(0, p[0]), Math.min(len(w), p[1])]; }
function fits(w, pos, width) { return pos - width / 2 >= 100 && pos + width / 2 <= len(w) - 100 && !(w.openings || []).some((o) => Math.abs(o.pos - pos) < (o.width + width) / 2 + 100); }
function addOpening(w, r, o) {
  const [a, z] = span(w, r), mid = posOnWall(w, r), width = Math.min(o.width, z - a - 300, len(w) - 300); if (width < 500) return false;
  for (const off of [0, -600, 600, -1200, 1200, -1800, 1800, -2400, 2400]) { const pos = mid + off; if (pos - width / 2 < a + 60 || pos + width / 2 > z - 60) continue; if (fits(w, pos, width)) { (w.openings ||= []).push({ ...o, width, pos: Math.round(pos) }); w.openings.sort((p, q) => p.pos - q.pos); return true; } }
  return false;
}

// Flyt en væglinje (og alle vægender, der står på den), så huset stadig hænger sammen
function moveLine(m, vertical, k, a, z, delta) {
  const on = (x, y) => (vertical ? Math.abs(x - k) < 8 && y >= a - 8 && y <= z + 8 : Math.abs(y - k) < 8 && x >= a - 8 && x <= z + 8);
  for (const w of m.walls) {
    const L = len(w) || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, m1 = on(w.x1, w.y1), m2 = on(w.x2, w.y2);
    if (m1) { if (vertical) w.x1 += delta; else w.y1 += delta; const along = vertical ? ux * delta : uy * delta; if (!m2 && Math.abs(along) > 0.5) for (const o of w.openings || []) o.pos = Math.round(o.pos - along); }
    if (m2) { if (vertical) w.x2 += delta; else w.y2 += delta; }
  }
  for (const l of m.labels || []) { /* rumnavne bliver stående */ void l; }
}

const KINDS = { doer: "door", dør: "door", door: "door", vindue: "window", window: "window" };

/**
 * Udfør én ændring. Returnerer { m, tekst } eller { fejl }.
 * Ændringer: flyt_vaeg, doer, vindue, fjern_aabning, fjern_vaeg, omdoeb, moebel, fjern_moebel, tag, etager, vaeghoejde.
 */
export function applyOp(model, op) {
  const m = clone(model), rooms = namedRooms(m), kind = norm(op?.op).replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa");
  const room = (n) => findRoom(rooms, n), need = (n) => { const r = room(n); if (!r) throw new Error(`Jeg kan ikke finde rummet "${n}". Rummene hedder: ${rooms.map((x) => x.navn).join(", ")}.`); return r; };
  try {
    if (kind === "flytvaeg") {
      const r = need(op.rum), s = sideOf(op.side); if (!s) throw new Error("Hvilken væg? Sig nord, syd, øst eller vest.");
      const mm = Math.round(+op.mm || 0); if (!mm || Math.abs(mm) > 6000) throw new Error("Hvor langt skal væggen flyttes? (højst 6 m ad gangen)");
      const hits = wallsOnSide(m, r, s); if (!hits.length) throw new Error(`${r.navn} har ingen lige væg mod ${SIDE_NAME[s]}.`);
      const v = s === "e" || s === "w", delta = (s === "e" || s === "n" ? 1 : -1) * mm, w = hits[0].w, k = v ? w.x1 : w.y1;
      const lo = Math.min(...hits.map(({ w }) => Math.min(v ? w.y1 : w.x1, v ? w.y2 : w.x2))), hi = Math.max(...hits.map(({ w }) => Math.max(v ? w.y1 : w.x1, v ? w.y2 : w.x2)));
      const size = v ? r.bbox.x1 - r.bbox.x0 : r.bbox.y1 - r.bbox.y0; if (size + mm < 800) throw new Error(`Så bliver ${r.navn} under 80 cm – det går ikke.`);
      moveLine(m, v, k, lo, hi, delta);
      m.walls = m.walls.filter((x) => len(x) > 50);
      return { m, tekst: `${r.navn}: væggen mod ${SIDE_NAME[s]} er flyttet ${dk(Math.abs(mm) / 10)} cm ${mm > 0 ? "ud" : "ind"}.` };
    }
    if (kind === "doer" || kind === "vindue") {
      const isDoor = kind === "doer", o = isDoor ? { type: "door", width: Math.round(+op.bredde || 900), height: 2100, sill: 0 } : { type: "window", width: Math.round(+op.bredde || 1200), height: Math.round(+op.hoejde || 1200), sill: Math.round(op.bryst ?? 900) };
      if (Array.isArray(op.mellem) && op.mellem.length === 2) {
        const a = need(op.mellem[0]), b = need(op.mellem[1]);
        for (const s of ["n", "s", "e", "w"]) for (const { w } of wallsOnSide(m, a, s)) { const [p, q] = span(w, a), [p2, q2] = span(w, b); const near = s === "n" ? Math.abs(b.bbox.y0 - a.bbox.y1) : s === "s" ? Math.abs(a.bbox.y0 - b.bbox.y1) : s === "e" ? Math.abs(b.bbox.x0 - a.bbox.x1) : Math.abs(a.bbox.x0 - b.bbox.x1);
          if (near < 500 && Math.min(q, q2) - Math.max(p, p2) > o.width + 200) { const fake = { bbox: { x0: Math.max(a.bbox.x0, b.bbox.x0), x1: Math.min(a.bbox.x1, b.bbox.x1), y0: Math.max(a.bbox.y0, b.bbox.y0), y1: Math.min(a.bbox.y1, b.bbox.y1) } }; const vv = isV(w); if (vv) { fake.bbox.x0 = a.bbox.x0; fake.bbox.x1 = a.bbox.x1; } else { fake.bbox.y0 = a.bbox.y0; fake.bbox.y1 = a.bbox.y1; }
            if (addOpening(w, fake, o)) return { m, tekst: `${isDoor ? "Dør" : "Åbning"} sat ind mellem ${a.navn} og ${b.navn}.` }; } }
        throw new Error(`${a.navn} og ${b.navn} deler ikke en væg med plads til en ${isDoor ? "dør" : "åbning"}.`);
      }
      const r = need(op.rum), s = sideOf(op.side), sides = s ? [s] : ["s", "e", "w", "n"];
      for (const sd of sides) for (const { w } of wallsOnSide(m, r, sd).sort((x, y) => (y.w.type === "ext") - (x.w.type === "ext"))) { if (!isDoor && w.type !== "ext") continue; if (addOpening(w, r, o)) return { m, tekst: `${isDoor ? "Dør" : "Vindue"} sat i ${r.navn} mod ${SIDE_NAME[sd]}.` }; }
      throw new Error(`Der er ikke plads til ${isDoor ? "en dør" : "et vindue"} i ${r.navn}${s ? " mod " + SIDE_NAME[s] : ""}${isDoor ? "" : " (vinduer kræver en ydervæg)"}.`);
    }
    if (kind === "fjernaabning") {
      const r = need(op.rum), s = sideOf(op.side), want = KINDS[norm(op.type)] || null; let n = 0;
      for (const sd of s ? [s] : ["n", "s", "e", "w"]) for (const { w } of wallsOnSide(m, r, sd)) { const [a, z] = span(w, r), before = (w.openings || []).length; w.openings = (w.openings || []).filter((o) => !(o.pos >= a && o.pos <= z && (!want || (want === "door") === (o.type === "door")))); n += before - w.openings.length; if (n && !op.alle) break; }
      if (!n) throw new Error(`Jeg fandt ${want === "door" ? "ingen dør" : want ? "intet vindue" : "ingen åbning"} i ${r.navn}${s ? " mod " + SIDE_NAME[s] : ""}.`);
      return { m, tekst: `${n} ${want === "door" ? "dør" : want ? "vindue" : "åbning"}${n > 1 ? (want === "door" ? "e" : want ? "r" : "er") : ""} fjernet i ${r.navn}.` };
    }
    if (kind === "fjernvaeg") {
      const [na, nb] = op.mellem || []; const a = need(na), b = need(nb);
      for (const s of ["n", "s", "e", "w"]) for (const { w, i } of wallsOnSide(m, a, s)) {
        if (w.type !== "int") continue; const [p, q] = span(w, a), [p2, q2] = span(w, b), lo = Math.max(p, p2), hi = Math.min(q, q2);
        const near = s === "n" ? Math.abs(b.bbox.y0 - a.bbox.y1) : s === "s" ? Math.abs(a.bbox.y0 - b.bbox.y1) : s === "e" ? Math.abs(b.bbox.x0 - a.bbox.x1) : Math.abs(a.bbox.x0 - b.bbox.x1);
        if (near > 500 || hi - lo < 300) continue;
        const L = len(w), ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, parts = [];
        const piece = (d0, d1) => { if (d1 - d0 < 120) return; parts.push({ ...w, x1: Math.round(w.x1 + ux * d0), y1: Math.round(w.y1 + uy * d0), x2: Math.round(w.x1 + ux * d1), y2: Math.round(w.y1 + uy * d1), openings: (w.openings || []).filter((o) => o.pos - o.width / 2 >= d0 && o.pos + o.width / 2 <= d1).map((o) => ({ ...o, pos: Math.round(o.pos - d0) })) }); };
        piece(0, lo - 54); piece(hi + 54, L); m.walls.splice(i, 1, ...parts);
        return { m, tekst: `Væggen mellem ${a.navn} og ${b.navn} er fjernet – de er nu ét rum.` };
      }
      throw new Error(`Der er ingen indervæg mellem ${a.navn} og ${b.navn}.`);
    }
    if (kind === "omdoeb") {
      const r = need(op.rum), til = String(op.til || "").trim().slice(0, 30); if (!til) throw new Error("Hvad skal rummet hedde?");
      const l = (m.labels || []).map((x) => ({ x, d: Math.hypot(x.x - r.x, x.y - r.y) })).filter(({ x }) => x.x >= r.bbox.x0 && x.x <= r.bbox.x1 && x.y >= r.bbox.y0 && x.y <= r.bbox.y1).sort((p, q) => p.d - q.d)[0];
      if (l) l.x.text = til; else (m.labels ||= []).push({ x: Math.round(r.x), y: Math.round(r.y), text: til });
      F.renameFinish(m, r.navn, til);
      return { m, tekst: `${r.navn} hedder nu ${til}.` };
    }
    if (kind === "moebel") {
      const r = need(op.rum), type = Object.keys(CATALOG).find((k) => norm(k) === norm(op.type)) || Object.keys(CATALOG).find((k) => norm(CATALOG[k].navn || "") === norm(op.type)) || Object.keys(CATALOG).find((k) => norm(CATALOG[k].navn || "").includes(norm(op.type)) || norm(op.type).includes(norm(k)));
      if (!type) throw new Error(`"${op.type}" findes ikke i kataloget. Prøv fx: ${Object.keys(CATALOG).slice(0, 12).join(", ")}.`);
      return { m: addItem(m, type, [Math.round(r.x), Math.round(r.y)]), tekst: `${CATALOG[type].name || CATALOG[type].navn || type} sat i ${r.navn}.` };
    }
    if (kind === "fjernmoebel") {
      const r = need(op.rum), t = norm(op.type), before = (m.items || []).length;
      m.items = (m.items || []).filter((it) => !(it.x >= r.bbox.x0 && it.x <= r.bbox.x1 && it.y >= r.bbox.y0 && it.y <= r.bbox.y1 && (!t || norm(it.type) === t)));
      if (before === m.items.length) throw new Error(`Der står ikke ${op.type ? "sådan et møbel" : "noget"} i ${r.navn}.`);
      return { m, tekst: `${before - m.items.length} møbel${before - m.items.length > 1 ? "er" : ""} fjernet fra ${r.navn}.` };
    }
    if (kind === "stoerrelse") {
      // "gør badet 3 meter bredt": regnes om til at flytte en væg
      const r = need(op.rum), bw = +op.bredde || 0, bd = +op.dybde || 0; if (!bw && !bd) throw new Error("Hvor stort skal rummet være? Sig bredde eller dybde i meter.");
      let cur = m; const tekst = [];
      for (const [want, v] of [[bw, true], [bd, false]]) {
        if (!want) continue; const rr = findRoom(namedRooms(cur), r.navn) || r, now = v ? rr.bbox.x1 - rr.bbox.x0 : rr.bbox.y1 - rr.bbox.y0, mm = Math.round(want - now); if (Math.abs(mm) < 20) continue;
        const pref = sideOf(op.side), sides = v ? (pref === "w" ? ["w", "e"] : ["e", "w"]) : pref === "s" ? ["s", "n"] : ["n", "s"]; let done = null;
        for (const sd of sides) { const out = applyOp(cur, { op: "flyt_vaeg", rum: rr.navn, side: SIDE_NAME[sd], mm }); if (!out.fejl) { done = out; break; } }
        if (!done) throw new Error(`Jeg kunne ikke ændre ${v ? "bredden" : "dybden"} på ${r.navn}.`);
        cur = done.m; tekst.push(`${v ? "bredden" : "dybden"} er nu ${dk(want / 1000)} m`);
      }
      if (!tekst.length) throw new Error(`${r.navn} har allerede den størrelse.`);
      return { m: cur, tekst: `${r.navn}: ${tekst.join(" og ")}.` };
    }
    if (kind === "flytaabning" || kind === "aabningbredde") {
      const r = need(op.rum), s = sideOf(op.side), want = KINDS[norm(op.type)] || null, wide = kind === "aabningbredde";
      for (const sd of s ? [s] : ["n", "s", "e", "w"]) for (const { w } of wallsOnSide(m, r, sd)) {
        const [a, z] = span(w, r), o = (w.openings || []).find((x) => x.pos >= a && x.pos <= z && (!want || (want === "door") === (x.type === "door"))); if (!o) continue;
        const navn = o.type === "door" ? "Døren" : "Vinduet", rest = (w.openings || []).filter((x) => x !== o), ok = (pos, width) => pos - width / 2 >= 100 && pos + width / 2 <= len(w) - 100 && !rest.some((x) => Math.abs(x.pos - pos) < (x.width + width) / 2 + 100);
        if (wide) { const b = Math.round(+op.bredde || 0); if (b < 500 || b > 5000) throw new Error("Bredden skal være mellem 0,5 og 5 m."); if (!ok(o.pos, b)) throw new Error(`Der er ikke plads til ${dk(b / 10)} cm dér.`); o.width = b; return { m, tekst: `${navn} i ${r.navn} er nu ${dk(b / 10)} cm bred${o.type === "door" ? "" : "t"}.` }; }
        // retning: positiv = mod øst (vandrette vægge) eller mod nord (lodrette vægge)
        const mm = Math.round(+op.mm || 0); if (!mm) throw new Error("Hvor langt skal den flyttes?");
        const dir = isV(w) ? Math.sign(w.y2 - w.y1) : Math.sign(w.x2 - w.x1), pos = o.pos + mm * (dir || 1);
        if (!ok(pos, o.width)) throw new Error(`${navn} kan ikke flyttes ${dk(Math.abs(mm) / 10)} cm – så rammer den et hjørne eller en anden åbning.`);
        o.pos = Math.round(pos); w.openings.sort((p, q) => p.pos - q.pos);
        return { m, tekst: `${navn} i ${r.navn} er flyttet ${dk(Math.abs(mm) / 10)} cm mod ${isV(w) ? (mm > 0 ? "nord" : "syd") : mm > 0 ? "øst" : "vest"}.` };
      }
      throw new Error(`Jeg fandt ${want === "door" ? "ingen dør" : want ? "intet vindue" : "ingen åbning"} i ${r.navn}${s ? " mod " + SIDE_NAME[s] : ""}.`);
    }
    if (kind === "udskil") {
      // Et rum, der i virkeligheden er et skur/udhus/garage op ad huset: tag det ud af boligen og tegn det som bygning på grunden
      const r = need(op.rum), others = rooms.filter((o) => o !== r); if (!others.length) throw new Error("Det er husets eneste rum – det kan ikke skilles fra.");
      // Går rummet både ind i huset og ud i en fløj (ét stort rum), sættes der først en væg i husets facadelinje – så er det kun fløjen, der tages ud
      if (!op._delt) {
        // en facadelinje (ydervæg), der ender ved rummet og ville gå tværs igennem det, hvis den fortsatte: dér går husets kant
        const b0 = r.bbox, D = 1200, et = m.walls.find((w) => w.type !== "int")?.thickness || 300, rr = r.rects?.length ? r.rects : [b0];
        const inR = (x, y) => rr.some((q) => x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1), inAny = (x, y) => rooms.some((o) => (o.rects?.length ? o.rects : [o.bbox]).some((q) => x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1));
        let cut = null;
        for (const w of m.walls) {
          if (w.type === "int" || !(isV(w) || isH(w))) continue; const v = isV(w), k = v ? w.x1 : w.y1; if (v ? !(k > b0.x0 + D && k < b0.x1 - D) : !(k > b0.y0 + D && k < b0.y1 - D)) continue;
          const s0 = v ? w.y1 : w.x1, e0 = v ? w.y2 : w.x2, mid = (s0 + e0) / 2;
          for (const [end, dir] of [[s0, Math.sign(s0 - e0)], [e0, Math.sign(e0 - s0)]]) {
            const q = end + dir * (et / 2 + 250); if (!(v ? inR(k, q) : inR(q, k))) continue;
            const plus = v ? inAny(k + 600, mid) : inAny(mid, k + 600), minus = v ? inAny(k - 600, mid) : inAny(mid, k - 600); if (plus === minus) continue;
            cut = { v, k, sd: v ? (plus ? "w" : "e") : plus ? "s" : "n" }; break;
          }
          if (cut) break;
        }
        if (cut) {
          const { v, k, sd } = cut;
          const parts = rr.filter((q) => (v ? q.x0 < k - 100 && q.x1 > k + 100 : q.y0 < k - 100 && q.y1 > k + 100));
          const lo = Math.min(...parts.map((q) => (v ? q.y0 : q.x0))) - et / 2, hi = Math.max(...parts.map((q) => (v ? q.y1 : q.x1))) + et / 2;
          if (parts.length && hi - lo > 800) {
            m.walls.push(v ? { x1: k, y1: Math.round(lo), x2: k, y2: Math.round(hi), thickness: et, type: "ext", openings: [] } : { x1: Math.round(lo), y1: k, x2: Math.round(hi), y2: k, thickness: et, type: "ext", openings: [] });
            const out = (x, y) => (sd === "e" ? x > k : sd === "w" ? x < k : sd === "n" ? y > k : y < k), ob = { x0: sd === "e" ? k : b0.x0, x1: sd === "w" ? k : b0.x1, y0: sd === "n" ? k : b0.y0, y1: sd === "s" ? k : b0.y1 }, ib = { x0: sd === "w" ? k : b0.x0, x1: sd === "e" ? k : b0.x1, y0: sd === "s" ? k : b0.y0, y1: sd === "n" ? k : b0.y1 };
            for (const l of m.labels || []) if (l.x > b0.x0 && l.x < b0.x1 && l.y > b0.y0 && l.y < b0.y1 && out(l.x, l.y)) { l.x = Math.round((ib.x0 + ib.x1) / 2); l.y = Math.round((ib.y0 + ib.y1) / 2); }
            (m.labels ||= []).push({ x: Math.round((ob.x0 + ob.x1) / 2), y: Math.round((ob.y0 + ob.y1) / 2), text: "Udskilles" });
            const res = applyOp(m, { ...op, rum: "Udskilles", _delt: true });
            if (res.fejl) throw new Error(res.fejl);
            return { m: res.m, tekst: res.tekst.replace(/^Udskilles/, `Den del af ${r.navn}, der stikker ud fra huset,`) + ` Resten af ${r.navn} er stadig en del af boligen.` };
          }
        }
      }
      const B = r.bbox, inOther = (x, y) => others.some((o) => x > o.bbox.x0 - 60 && x < o.bbox.x1 + 60 && y > o.bbox.y0 - 60 && y < o.bbox.y1 + 60);
      const extT = m.walls.find((w) => w.type !== "int")?.thickness || 300, cuts = new Map(); let faelles = 0;
      const lineOf = (sd) => { const h = wallsOnSide(m, r, sd)[0]?.w; return h ? (isV(h) ? h.x1 : h.y1) : null; };
      for (const sd of ["n", "s", "e", "w"]) for (const { w } of wallsOnSide(m, r, sd)) {
        const v = isV(w), L = len(w), s0 = v ? w.y1 : w.x1, e0 = v ? w.y2 : w.x2, dir = e0 >= s0 ? 1 : -1;
        // skær præcis i hjørnerne: dér, hvor rummets tværvægge står (ellers ved rummets kant)
        const lo = lineOf(v ? "s" : "w") ?? (v ? B.y0 : B.x0), hi = lineOf(v ? "n" : "e") ?? (v ? B.y1 : B.x1);
        let [d0, d1] = [(lo - s0) * dir, (hi - s0) * dir].sort((a, b) => a - b); d0 = Math.max(0, d0); d1 = Math.min(L, d1); if (d0 < 350) d0 = 0; if (L - d1 < 350) d1 = L; if (d1 - d0 < 200) continue;
        const mid = s0 + dir * (d0 + d1) / 2, k = v ? w.x1 : w.y1, ud = sd === "n" || sd === "e" ? 700 : -700, shared = v ? inOther(k + ud, mid) : inOther(mid, k + ud);
        if (shared) faelles++;
        cuts.set(w, { d0, d1, shared });
      }
      if (!cuts.size) throw new Error(`Jeg kan ikke finde væggene omkring ${r.navn}.`);
      if (!faelles) throw new Error(`${r.navn} hænger ikke sammen med resten af huset.`);
      const piece = (w, a, z, over = {}) => { const L = len(w), ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L; return { ...w, ...over, x1: Math.round(w.x1 + ux * a), y1: Math.round(w.y1 + uy * a), x2: Math.round(w.x1 + ux * z), y2: Math.round(w.y1 + uy * z), openings: (w.openings || []).filter((o) => o.pos - o.width / 2 >= a - 20 && o.pos + o.width / 2 <= z + 20 && !(over.type === "ext" && o.type === "door")).map((o) => ({ ...o, pos: Math.round(o.pos - a) })) }; };
      const inside = (x, y, pad = 0) => x > B.x0 - pad && x < B.x1 + pad && y > B.y0 - pad && y < B.y1 + pad, walls = [];
      for (const w of m.walls) {
        const c = cuts.get(w); if (!c) { if (!(inside(w.x1, w.y1, -100) && inside(w.x2, w.y2, -100))) walls.push(w); continue; }
        const L = len(w); if (c.d0 > 100) walls.push(piece(w, 0, c.d0)); if (c.shared) walls.push(piece(w, c.d0, c.d1, { type: "ext", thickness: extT })); if (L - c.d1 > 100) walls.push(piece(w, c.d1, L));
      }
      m.walls = walls; m.labels = (m.labels || []).filter((l) => !inside(l.x, l.y) && !(inside(l.x, l.y, 700) && !inOther(l.x, l.y)));   // også tekster, der stod i døråbningen ind til rummet m.items = (m.items || []).filter((t) => !inside(t.x, t.y));
      if (m.roofParts) { m.roofParts = m.roofParts.filter((q) => !inside((q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2, 400)); if (m.roofParts.length < 2) delete m.roofParts; }
      const want = norm(op.type || op.til), type = /garage/.test(want) ? "Garage" : /carport/.test(want) ? "Carport" : /udhus/.test(want) ? "Udhus" : /anneks/.test(want) ? "Anneks" : r.area < 25 ? "Skur" : "Udhus", h = extT / 2;
      const nr = (m.site?.udhuse || []).filter((u) => String(u.type).startsWith(type)).length;
      m.site = { ...(m.site || {}), udhuse: [...(m.site?.udhuse || []), { type: nr ? `${type} ${nr + 1}` : type, areal: Math.round(r.area), fraHus: true, pts: [[B.x0 - h, B.y0 - h], [B.x1 + h, B.y0 - h], [B.x1 + h, B.y1 + h], [B.x0 - h, B.y1 + h]].map(([x, y]) => [Math.round(x), Math.round(y)]) }] };
      F.renameFinish(m, r.navn, "\u0000"); if (m.finish?.rum) delete m.finish.rum["\u0000"];
      return { m, tekst: `${r.navn} (${dk(r.area)} m²) er taget ud af boligen og står nu som ${type.toLowerCase()} på grunden. Væggen ind mod huset er nu ydervæg.` };
    }
    if (kind === "loft") {
      const key = LOFTE[op.materiale] ? op.materiale : loftOrd(op.materiale || op.type), alle = !op.rum || op.rum === "*" || /hele huset|alle/i.test(op.rum), hvor = alle ? rooms.filter((r) => key === "gips" || !["vaad", "tek"].includes(F.roomKind(r.navn))) : [need(op.rum)];
      if (!LOFTE[key]) throw new Error(`Det loft kender jeg ikke. Vælg fx ${Object.values(LOFTE).slice(0, 5).map((x) => x.navn.toLowerCase()).join(", ")}.`); if (!hvor.length) throw new Error("Der er ingen rum at sætte det i.");
      const n2 = F.setFinish(m, hvor.map((r) => r.navn), { loft: key }), lav = F.lavtLoft(n2).filter((x) => hvor.some((r) => r.navn === x.rum)); return { m: n2, tekst: `${alle ? "Hele huset (undtagen vådrum)" : hvor[0].navn} har fået ${LOFTE[key].navn.toLowerCase()} i loftet.${lav.length ? ` Bemærk: der bliver kun ${(lav[0].mm / 1000).toFixed(2).replace(".", ",")} m til loftet, og et beboelsesrum skal have mindst 2,3 m.` : ""}` };
    }
    if (kind === "gulv" || kind === "vaeg") {
      // Overflader: gulv (planker, sildeben, klinker …) eller væg (maling, fliser) i ét rum eller i hele huset
      const table = kind === "gulv" ? F.GULVE : F.VAEGGE, raw = String(op.materiale || op.farve || op.type || ""), key = table[raw] ? raw : (F.finishOps(`${kind === "gulv" ? "gulv" : "væg"} ${raw}`, m).find((o) => o.op === kind) || {}).materiale;
      if (!table[key]) throw new Error(`Det ${kind === "gulv" ? "gulv" : "vægmateriale"} kender jeg ikke. Vælg fx ${Object.values(table).slice(0, 6).map((x) => x.navn.toLowerCase()).join(", ")}.`);
      const alle = !op.rum || op.rum === "*" || /hele huset|alle/i.test(op.rum), hvor = alle ? rooms.filter((r) => kind === "vaeg" || table[key].art !== "planke" && table[key].art !== "sildeben" || F.roomKind(r.navn) !== "vaad") : [need(op.rum)];
      if (!hvor.length) throw new Error("Der er ingen rum at lægge det i.");
      if (!alle && kind === "gulv" && F.roomKind(hvor[0].navn) === "vaad" && /planke|sildeben/.test(table[key].art)) { const n2 = F.setFinish(m, hvor.map((r) => r.navn), { gulv: key }); return { m: n2, tekst: `${hvor[0].navn} har fået ${table[key].navn.toLowerCase()} – vær opmærksom på, at træ i et vådrum kræver en særlig opbygning.` }; }
      const n2 = F.setFinish(m, hvor.map((r) => r.navn), { [kind]: key });
      return { m: n2, tekst: `${alle ? (kind === "gulv" ? "Hele huset (undtagen vådrum ved trægulv)" : "Hele huset") : hvor[0].navn} har fået ${table[key].navn.toLowerCase()} ${kind === "gulv" ? "på gulvet" : "på væggene"}.` };
    }
    if (kind === "stil") {
      const k = F.STILE[op.stil] ? op.stil : (F.finishOps(String(op.stil || ""), m).find((o) => o.op === "stil") || {}).stil;
      if (!F.STILE[k]) throw new Error(`Vælg en stil: ${Object.values(F.STILE).map((x) => x.navn).join(", ")}.`);
      return { m: F.setStil(m, k, !!op.nulstil), tekst: `Stilen er nu ${F.STILE[k].navn}: ${F.STILE[k].tekst}` };
    }
    if (kind === "indret" && (op.stil || op.plus)) {
      // Indret med det hele (tæppe, lamper, skænk, planter) og evt. i en bestemt stil
      // Hele huset eller ét rum indrettes af motoren (indret-auto.js). Rum, nogen selv har møbleret, røres ikke, medmindre de er ryddet eller nævnt
      const r = op.rum ? need(op.rum) : null, alle = F.roomsOf(m), foer = (m.items || []).length, stil = F.STILE[op.stil] ? op.stil : F.stilOf(m); let n = m; if (F.STILE[op.stil]) n = F.setStil(n, op.stil);
      if (r) { const x = alle.find((q) => q.name === r.navn), b = x && (op.ryd || !egneI(n, x) ? rumForslag(n, r.navn, { stil, antal: 1 })[0] : null); if (b) n = brugBud(n, r.navn, b, { stil }); } else n = indretHus(n, { stil, behold: op.ryd ? [] : alle.filter((x) => egneI(n, x)).map((x) => x.name) }).m; const nye = (n.items || []).filter((t) => t.auto && !(m.items || []).some((q) => q.id === t.id)).length;
      const out = { m: n, antal: r ? (n.items || []).filter((t) => t.auto && t.x > r.bbox.x0 && t.x < r.bbox.x1 && t.y > r.bbox.y0 && t.y < r.bbox.y1).length : Math.max((n.items || []).length - foer, nye) };
      if (out.antal <= 0 && !op.stil) throw new Error(`${r ? r.navn : "Huset"} er allerede møbleret – sig "ryd møblerne" først, eller sig hvilke møbler der skal ind.`);
      const fit = F.roomFit(out.m), trang = Object.entries(fit).filter(([n, q]) => (q.status === "trang" || q.status === "smal") && (!r || n === r.navn));
      return { m: out.m, tekst: `${r ? r.navn : "Huset"} er indrettet${op.stil && F.STILE[op.stil] ? " i " + F.STILE[op.stil].navn.toLowerCase() : ""} med ${out.antal} nye ting.${trang.length ? " " + trang.slice(0, 2).map(([n, q]) => `${n}: ${q.tekst.toLowerCase()}`).join(". ") + "." : " Der er god plads omkring møblerne."}` };
    }
    if (kind === "indret" || kind === "rydmoebler") {
      const r = op.rum ? need(op.rum) : null, inside = (it) => !r || (it.x >= r.bbox.x0 && it.x <= r.bbox.x1 && it.y >= r.bbox.y0 && it.y <= r.bbox.y1), before = (m.items || []).length;
      m.items = (m.items || []).filter((it) => it.type === "trappe" || !inside(it));
      if (kind === "rydmoebler") { if (before === m.items.length) throw new Error("Der står ingen møbler dér."); return { m, tekst: `${before - m.items.length} møbler fjernet${r ? " fra " + r.navn : ""}.` }; }
      let out = moebler(m, r?.navn), n = (out.items || []).length - m.items.length;
      // Hele huset: også de øvre etager, der har deres egen plan
      if (!r) for (let k = 1; k < (m.floors || 1); k++) if (m.levels?.[k]?.walls) { const lv = moebler({ ...levelView(m, k), items: [] }).items || []; out = { ...out, levels: { ...out.levels, [k]: { ...out.levels[k], items: lv } } }; n += lv.length; }
      if (n <= 0) throw new Error(`Jeg ved ikke, hvordan ${r ? r.navn : "rummene"} skal indrettes – sig hvilke møbler der skal ind.`);
      return { m: out, tekst: `${r ? r.navn : "Huset"} er indrettet med ${n} møbler.` };
    }
    if (kind === "flytmoebel" || kind === "drejmoebel") {
      const r = need(op.rum), t = norm(op.type), it = (m.items || []).find((x) => x.x >= r.bbox.x0 && x.x <= r.bbox.x1 && x.y >= r.bbox.y0 && x.y <= r.bbox.y1 && (!t || norm(x.type) === t || norm(CATALOG[x.type]?.navn) === t));
      if (!it) throw new Error(`Jeg kan ikke finde ${op.type ? "“" + op.type + "”" : "et møbel"} i ${r.navn}.`);
      const navn = CATALOG[it.type]?.navn || it.type;
      if (kind === "drejmoebel") { it.rot = (((it.rot || 0) + (Math.round((+op.grader || 90) / 90) * 90)) % 360 + 360) % 360; return { m, tekst: `${navn} i ${r.navn} er drejet.` }; }
      const s = sideOf(op.retning || op.side), mm = Math.abs(Math.round(+op.mm || 500)); if (!s) throw new Error("Hvilken vej? Sig nord, syd, øst eller vest.");
      const c = CATALOG[it.type] || { w: 600, d: 600 }, q = ((it.rot || 0) % 180) === 90, hw = (q ? c.d : c.w) / 2, hd = (q ? c.w : c.d) / 2;
      it.x = Math.round(Math.max(r.bbox.x0 + hw + 60, Math.min(r.bbox.x1 - hw - 60, it.x + (s === "e" ? mm : s === "w" ? -mm : 0))));
      it.y = Math.round(Math.max(r.bbox.y0 + hd + 60, Math.min(r.bbox.y1 - hd - 60, it.y + (s === "n" ? mm : s === "s" ? -mm : 0))));
      return { m, tekst: `${navn} i ${r.navn} er flyttet mod ${SIDE_NAME[s]}.` };
    }
    if (kind === "udestue" || kind === "tilbygning") {
      // Gør rummet til en let tilbygning: glas fra gulv til tag i ydervæggene, tynde vægge, og markeret som tilbygning
      const r = need(op.rum); let n = 0;
      for (const sd of ["n", "s", "e", "w"]) for (const { w } of wallsOnSide(m, r, sd)) { if (w.type !== "ext") continue; const [a, z] = span(w, r), L = z - a; if (L < 900) continue;
        w.openings = (w.openings || []).filter((o) => o.type === "door" || o.pos < a || o.pos > z); const cnt = Math.max(1, Math.round(L / 1500)), bw = Math.floor((L - 300 - (cnt - 1) * 120) / cnt / 10) * 10;
        for (let k = 0; k < cnt; k++) { const pos = a + 150 + bw / 2 + k * (bw + 120); if (fits(w, pos, bw)) { w.openings.push({ type: "window", width: bw, height: 1900, sill: 200, glasvaeg: true, pos: Math.round(pos) }); n++; } } w.openings.sort((p, q) => p.pos - q.pos); }
      if (!n) throw new Error(`${r.navn} har ingen ydervæg med plads til glas.`);
      m.meta = { ...(m.meta || {}), tilbygning: [...new Set([...(m.meta?.tilbygning || []), r.name || r.navn])] };
      m.roofParts = [...(m.roofParts || []), { x0: r.bbox.x0, y0: r.bbox.y0, x1: r.bbox.x1, y1: r.bbox.y1, type: "flat", tilbyg: true }];
      return { m, tekst: `${r.navn} er nu en let tilbygning med glas fra gulv til tag (${n} glaspartier) og eget fladt tag.` };
    }
    if (kind === "delrum") {
      // Del et åbent, vinklet rum med en væg dér, hvor det knækker (fx stue | spisestue).
      // Knækket er et væghjørne inde i rummets omrids; hver mulig væg prøves, og den der giver præcis ét rum mere, bruges.
      const r = need(op.rum), b = r.bbox, n0 = rooms.length, pad = 300;
      const pts = new Map(); for (const w of m.walls) for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) if (x > b.x0 + pad && x < b.x1 - pad && y > b.y0 + pad && y < b.y1 - pad) pts.set(Math.round(x / 20) + "," + Math.round(y / 20), [x, y]);
      const corners = [...pts.values()]; if (!corners.length) throw new Error(`${r.navn} er en ren firkant – der er ikke noget knæk at dele ved.`);
      const hit = (v, dx, dy) => { let best = Infinity; for (const w of m.walls) { const vert = isV(w), hor = isH(w); if (dx && vert) { const t = (w.x1 - v[0]) * dx, lo = Math.min(w.y1, w.y2) - 80, hi = Math.max(w.y1, w.y2) + 80; if (t > 200 && v[1] >= lo && v[1] <= hi) best = Math.min(best, t); } if (dy && hor) { const t = (w.y1 - v[1]) * dy, lo = Math.min(w.x1, w.x2) - 80, hi = Math.max(w.x1, w.x2) + 80; if (t > 200 && v[0] >= lo && v[0] <= hi) best = Math.min(best, t); } } return best; };
      const want = /vand|øst|vest|tværs/i.test(op.retning || "") ? true : /lod|nord|syd/i.test(op.retning || "") ? false : null, cands = [];
      for (const v of corners) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { if (want != null && !!dx !== want) continue; const t = hit(v, dx, dy); if (!Number.isFinite(t) || t < 900) continue;
        const end = [v[0] + dx * t, v[1] + dy * t], wall = { x1: Math.round(v[0]), y1: Math.round(v[1]), x2: Math.round(end[0]), y2: Math.round(end[1]), thickness: 108, type: "int", openings: [] };
        const test = { ...m, walls: [...m.walls, wall] }, after = namedRooms(test); if (after.length !== n0 + 1) continue;
        const names = new Set(after.map((x) => x.name)), nye = [...names].filter((x) => !rooms.some((q) => q.name === x)).length;
        cands.push({ wall, len: t, toCorner: corners.some((c) => Math.hypot(c[0] - end[0], c[1] - end[1]) < 120), nye }); }
      const cut = cands.sort((p, q) => q.nye - p.nye || q.toCorner - p.toCorner || p.len - q.len)[0];
      if (!cut) throw new Error(`Jeg kunne ikke finde et sted at dele ${r.navn}.`);
      if (!op.aaben && cut.len >= 1400) cut.wall.openings.push({ type: "door", width: Math.min(Math.round(+op.bredde || 900), Math.round(cut.len - 400)), height: 2100, sill: 0, pos: Math.round(cut.len / 2) });
      m.walls.push(cut.wall);
      return { m, tekst: `${r.navn} er delt med en væg på ${dk(cut.len / 1000)} m${cut.wall.openings.length ? " med dør" : ""}.` };
    }
    if (kind === "drejgrund" || kind === "spejlgrund" || kind === "fjernudhus" || kind === "omdoebudhus") {
      // Grund og udhuse fra kortet: drej, spejlvend, fjern eller omdøb – når kortet ikke ligger rigtigt om det tegnede hus
      const site = m.site || {}, us = site.udhuse || []; if (!site.grundPts?.length && !us.length) throw new Error("Der er ingen grund eller udhuse på tegningen – sæt adressen på først (⋯ → Fra adresse).");
      if (kind === "fjernudhus" || kind === "omdoebudhus") {
        const want = norm(op.navn || op.udhus || op.rum), i = us.findIndex((u) => norm(u.type) === want) >= 0 ? us.findIndex((u) => norm(u.type) === want) : us.findIndex((u) => want && norm(u.type).includes(want));
        if (i < 0) throw new Error(`Jeg kan ikke finde "${op.navn || op.udhus || ""}". På grunden står: ${us.map((u) => u.type).join(", ") || "ingen udhuse"}.`);
        if (kind === "omdoebudhus") { const til = String(op.til || "").trim().slice(0, 30); if (!til) throw new Error("Hvad skal det hedde?"); const gl = us[i].type; us[i] = { ...us[i], type: til }; m.site = { ...site, udhuse: us }; return { m, tekst: `${gl} hedder nu ${til}.` }; }
        const gl = us[i].type; m.site = { ...site, udhuse: us.filter((_, k) => k !== i) }; return { m, tekst: `${gl} er fjernet fra grunden.` };
      }
      const xs = m.walls.flatMap((w) => [w.x1, w.x2]), ys = m.walls.flatMap((w) => [w.y1, w.y2]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      let T, tekst;
      if (kind === "drejgrund") { const k = ((Math.round((+op.grader || 90) / 90) % 4) + 4) % 4; if (!k) throw new Error("Hvor meget skal grunden drejes? Sig 90, 180 eller 270 grader.");
        T = ([x, y]) => { let dx = x - cx, dy = y - cy; for (let n = 0; n < k; n++) [dx, dy] = [-dy, dx]; return [Math.round(cx + dx), Math.round(cy + dy)]; }; tekst = `Grund og udhuse er drejet ${k * 90}° om huset.`; }
      else { const lodret = /nord|syd|op|ned|lodret|y/i.test(op.akse || op.retning || ""); T = ([x, y]) => (lodret ? [x, Math.round(2 * cy - y)] : [Math.round(2 * cx - x), y]); tekst = `Grund og udhuse er spejlvendt ${lodret ? "nord-syd" : "øst-vest"}.`; }
      const ny = { ...site, udhuse: us.map((u) => ({ ...u, pts: (u.pts || []).map(T) })) }; if (site.grundPts?.length) ny.grundPts = site.grundPts.map(T); if (site.addrPt) ny.addrPt = T(site.addrPt); if (site.terraen) ny.terraen = site.terraen.map(([x, y, z]) => [...T([x, y]), z]); delete ny.frame; delete ny.fotoFrame;
      const FF = flytFoto(m, T, kind === "drejgrund" ? Math.round((+op.grader || 90) / 90) * 90 : 0, kind === "spejlgrund"); if (FF.elementer) ny.elementer = FF.elementer; if (FF.omg) m.omg = FF.omg;
      m.site = ny; return { m, tekst: tekst + " Nord følger ikke længere kortet." };
    }
    if (kind === "indrettagetage") { const r = foreslaaLoft(m); if (r.fejl) throw new Error(r.fejl); return { m: r.m, tekst: r.tekst }; }
    if (kind === "paatag") { const r = saetPaaTag(m, { type: /kvist/.test(op.type || "") ? "kvist" : "tagvindue", rum: op.rum || "", antal: op.antal, side: String(op.side || "").toLowerCase() }); if (r.fejl) throw new Error(r.fejl); return r; }
    if (kind === "tagetage") {
      const v = norm(op.brug || op.status || "ny"), brug = /nej|ingen|fjern|ikke|slet/.test(v) ? "" : /findes|eksister|allerede/.test(v) ? "findes" : "ny", ny = saetTagetage(m, brug), T = brug ? tagetage(ny) : null; m.roof = ny.roof; if (brug && !T) throw new Error("Taget er for lavt til en tagetage. Vælg sadeltag med stejlere hældning, fx 45°.");
      return { m, tekst: brug ? `Tagetagen regnes nu med: ${String(T.areal).replace(".", ",")} m² efter 1,5 m-reglen, og ${String(T.staa).replace(".", ",")} m² har mindst 2,3 m under skråvæggen.` : "Tagetagen regnes ikke længere med." };
    }
    if (kind === "tag") {
      const T = { saddeltag: "gable", sadeltag: "gable", gable: "gable", valmtag: "hip", valm: "hip", hip: "hip", fladt: "flat", flat: "flat", fladttag: "flat", ensidig: "mono", mono: "mono" }, type = T[norm(op.type)] || m.roof?.type || "gable";
      const p = +op.haeldning; m.roof = { ...(m.roof || {}), type, ...(p >= 0 && p <= 60 && op.haeldning != null ? { pitch: Math.round(p) } : {}) };
      return { m, tekst: `Taget er nu ${{ gable: "sadeltag", hip: "valmtag", flat: "fladt", mono: "ensidigt" }[type]}${m.roof.pitch && type !== "flat" ? " med " + m.roof.pitch + "° hældning" : ""}.` };
    }
    if (kind === "terrasse" || kind === "indkoersel") {
      // Terrasse ud for et rum (eller midt på facaden) og indkørsel fra huset ud til skel
      const r0 = op.rum ? need(op.rum) : null, res = addSiteElement(m, kind, { side: op.side, bredde: op.bredde, dybde: op.dybde, ved: r0?.bbox, mat: op.materiale });
      if (res.fejl) throw new Error(res.fejl); return { m: res.m, tekst: res.tekst };
    }
    if (kind === "fjernterrasse" || kind === "fjernindkoersel") { const res = removeSiteElement(m, kind.replace("fjern", ""), op.side); if (res.fejl) throw new Error(res.fejl); return { m: res.m, tekst: res.tekst }; }
    if (kind === "udearealer") { const r = lavUdearealer(m, op); if (r.fejl) throw new Error(r.fejl); return { m: r.m, tekst: r.tekst }; }
    if (kind === "fjernudearealer") return { m: fjernUdearealer(m), tekst: "Udearealerne er fjernet." };
    if (kind === "udemateriale") { const r = skiftUdemat(m, op.hvad, op.materiale); if (r.fejl) throw new Error(r.fejl); return { m: r.m, tekst: r.tekst }; }
    if (kind === "facadearkitekt") { const r = komponer(m); if (!r.antal) throw new Error("Vinduerne sidder allerede på linje, og der er ikke plads til større."); return { m: r.m, tekst: r.tekst }; }
    if (kind === "etager") {
      const r = skiftEtager(m, op.antal, op); if (r.fejl) throw new Error(r.fejl); let ny = r.m;
      // Er stuen møbleret, møbleres den nye etage også
      if (r.ny && (ny.items || []).filter((t) => t.type !== "trappe").length > 2) { const v = levelView(ny, 1); ny = { ...ny, levels: { ...ny.levels, 1: { ...ny.levels[1], items: moebler(v).items || [] } } }; }
      return { m: ny, tekst: r.tekst };
    }
    if (["vaegtype", "nyvaeg", "autovaegtyper"].includes(kind)) return udfoerVaeg(m, { ...op, op: kind }, { need, wallsOnSide, sideOf });
    if (kind === "vaeghoejde") { const h = Math.round(+op.mm || 0); if (h < 2100 || h > 4000) throw new Error("Væghøjden skal være mellem 2,1 og 4 m."); m.wallHeight = h; return { m, tekst: `Væghøjden er nu ${dk(h / 1000)} m.` }; }
    throw new Error("Den ændring kan jeg ikke lave endnu.");
  } catch (e) { return { fejl: e.message }; }
}

/** Udfør en række ændringer efter hinanden; de der ikke kan lade sig gøre, forklares. */
export function applyOps(model, ops) {
  let m = model; const gjort = [], fejl = [];
  for (const op of (Array.isArray(ops) ? ops : []).slice(0, 12)) { const r = applyOp(m, op); if (r.fejl) fejl.push(r.fejl); else { m = r.m; gjort.push(r.tekst); } }
  if (gjort.length) m = foelgHuset(model, m);
  return { m, gjort, fejl, changed: gjort.length > 0 };
}

/** Huset kort beskrevet til AI'en: rum, størrelser og naboer – ikke 40 vægge med koordinater. */
export function describeModel(m) {
  const rooms = namedRooms(m);
  const nb = (r, s) => rooms.filter((o) => o !== r && (s === "n" ? Math.abs(o.bbox.y0 - r.bbox.y1) < 500 : s === "s" ? Math.abs(r.bbox.y0 - o.bbox.y1) < 500 : s === "e" ? Math.abs(o.bbox.x0 - r.bbox.x1) < 500 : Math.abs(r.bbox.x0 - o.bbox.x1) < 500) && (s === "n" || s === "s" ? Math.min(o.bbox.x1, r.bbox.x1) - Math.max(o.bbox.x0, r.bbox.x0) > 300 : Math.min(o.bbox.y1, r.bbox.y1) - Math.max(o.bbox.y0, r.bbox.y0) > 300)).map((o) => o.navn);
  // Åbninger og møbler pr. rum, så "flyt vinduet" og "drej sofaen" kan forstås
  const open = (r, s) => { const out = []; for (const { w } of wallsOnSide(m, r, s)) { const [a, z] = span(w, r); for (const o of w.openings || []) if (o.pos >= a && o.pos <= z) out.push(`${o.type === "door" ? "dør" : "vindue"} ${dk(o.width / 10)}cm`); } return out; };
  const things = (r) => (m.items || []).filter((it) => it.x >= r.bbox.x0 && it.x <= r.bbox.x1 && it.y >= r.bbox.y0 && it.y <= r.bbox.y1).map((it) => it.type);
  const lines = rooms.map((r) => `- ${r.navn}: ${dk((r.bbox.x1 - r.bbox.x0) / 1000)} × ${dk((r.bbox.y1 - r.bbox.y0) / 1000)} m (${dk(r.area)} m²). ` + ["n", "s", "e", "w"].map((s) => { const o = open(r, s); return `${SIDE_NAME[s]}: ${nb(r, s).join("+") || "ydervæg"}${o.length ? " [" + o.join(", ") + "]" : ""}`; }).join(", ") + (things(r).length ? `. Møbler: ${things(r).join(", ")}` : ""));
  return `Rum (bredde øst-vest × dybde nord-syd; nord er op på skærmen):\n${lines.join("\n")}${m.site?.udhuse?.length || m.site?.grundPts?.length ? `\nPå grunden (fra kortet): ${m.site.grundPts?.length ? "skel tegnet" : "skel mangler"}; bygninger: ${(m.site.udhuse || []).map((u) => u.type).join(", ") || "ingen"}.` : ""}\nTag: ${m.roof?.type || "gable"} ${m.roof?.pitch ?? ""}°. Etager: ${m.floors || 1}. Væghøjde: ${m.wallHeight || 2600} mm.`;
}

export const OPS_PROMPT = `Du retter en plantegning ud fra det, brugeren siger. Svar KUN med JSON: {"aendringer":[...],"svar":"kort sætning på dansk"}
Mulige ændringer (brug rummenes navne præcis som de står i listen):
{"op":"flyt_vaeg","rum":"Bad","side":"øst","mm":500}   // mm > 0 gør rummet STØRRE på den side, mm < 0 mindre
{"op":"doer","rum":"Stue","side":"syd","bredde":900}   eller  {"op":"doer","mellem":["Køkken","Gang"]}
{"op":"vindue","rum":"Stue","side":"syd","bredde":1500}
{"op":"fjern_aabning","rum":"Stue","side":"syd","type":"vindue"}   // type: "vindue" eller "doer"; "alle":true fjerner alle på den side
{"op":"fjern_vaeg","mellem":["Køkken","Spisestue"]}
{"op":"omdoeb","rum":"Værelse 2","til":"Kontor"}
{"op":"stoerrelse","rum":"Bad","bredde":3000,"dybde":2500}   // mål i mm; kun det der bliver nævnt. "side" hvis brugeren siger hvilken væg der skal flyttes
{"op":"flyt_aabning","rum":"Stue","side":"syd","type":"vindue","mm":400}   // mm > 0 = mod øst (på nord/syd-vægge) eller mod nord (på øst/vest-vægge)
{"op":"aabning_bredde","rum":"Stue","side":"syd","type":"vindue","bredde":1800}
{"op":"moebel","rum":"Stue","type":"sofa"}   {"op":"fjern_moebel","rum":"Stue","type":"sofa"}
{"op":"flyt_moebel","rum":"Stue","type":"sofa","retning":"nord","mm":500}   {"op":"drej_moebel","rum":"Stue","type":"sofa"}
{"op":"gulv","rum":"Bad","materiale":"klinke60"}   // gulv i et rum; uden "rum" = hele huset. Materialer: ${Object.entries(F.GULVE).map(([k, v]) => `${k} (${v.navn})`).join(", ")}
{"op":"vaeg","rum":"Bad","materiale":"flise_hvid"}   // maling eller fliser på væggene. Materialer: ${Object.entries(F.VAEGGE).map(([k, v]) => `${k} (${v.navn})`).join(", ")}
{"op":"loft","rum":"Stue","materiale":"trold_natur"}   // loft i et rum; uden "rum" = hele huset undtagen vådrum. Materialer: ${Object.entries(LOFTE).map(([k, v]) => `${k} (${v.navn})`).join(", ")}
{"op":"stil","stil":"dansk"}   // hele husets stil: ${Object.entries(F.STILE).map(([k, v]) => `${k} (${v.navn})`).join(", ")}
{"op":"indret","stil":"dansk","plus":true}   // indret med møbler, tæppe, lamper og planter i en stil; "rum" hvis kun ét rum; "ryd":true fjerner de gamle møbler først
{"op":"indret","rum":"Værelse 1"}   // møblér rummet efter dets type; uden "rum" = hele huset.   {"op":"ryd_moebler","rum":"Stue"}
Møbeltyper: ${Object.keys(CATALOG).join(", ")}
{"op":"del_rum","rum":"Stue"}   // sæt en væg (med dør) dér, hvor et åbent, vinklet rum knækker – fx mellem stue og spisestue. "aaben":true = uden dør
{"op":"udskil","rum":"Værelse 4","type":"skur"}   // rummet er i virkeligheden et skur/udhus/garage/carport bygget op ad huset og ikke en del af boligen: tag det ud af huset og tegn det som bygning på grunden
{"op":"udestue","rum":"Stue"}   // gør rummet til en let tilbygning/udestue med glasvægge og eget fladt tag
{"op":"terrasse","side":"syd","bredde":6000,"dybde":4000,"rum":"Stue"}   // terrasse på grunden op ad huset; "rum" = ud for det rum; mål og side kun hvis de bliver nævnt.   {"op":"fjern_terrasse"}
{"op":"indkoersel","side":"øst","bredde":3500}   // indkørsel fra huset ud til skel.   {"op":"fjern_indkoersel"}
{"op":"drej_grund","grader":90}   {"op":"spejl_grund","akse":"øst-vest|nord-syd"}   // når grund og udhuse fra kortet ligger forkert om huset
{"op":"fjern_udhus","navn":"Skur 2"}   {"op":"omdoeb_udhus","navn":"Udhus","til":"Carport"}   // bygninger på grunden (ikke rum i huset)
{"op":"tag","type":"saddeltag|valmtag|fladt|ensidig","haeldning":30}
{"op":"tagetage","brug":"ny|findes|nej"}   // loftet bruges til beboelse (1½-plan) – regnes med i arealet
{"op":"indret_tagetage"}   // forslag til rum, trappe, bad og vinduer i tagetagen
{"op":"paa_tag","type":"tagvindue|kvist","rum":"Værelse 1","antal":2,"side":"nord|syd|øst|vest"}
{"op":"etager","antal":2,"vaer":3,"bad":1}   // ny etage med trappe og egne rum; vaer og bad kan udelades   {"op":"vaeghoejde","mm":2500}
{"op":"udearealer"}   // tegn haven: terrasse, indkørsel, sti, bede og træer.   {"op":"udemateriale","hvad":"terrasse|indkoersel|sti","materiale":"laerk|haardttrae|fliser|skifer|tegl|sten|grus|asfalt"}
{"op":"facade_arkitekt"}   // gør facaden flottere: større vinduer i opholdsrum, vinduer på linje og over hinanden
${vaegPrompt()}
Regler: "en halv meter" = 500 mm, "20 cm" = 200. Siger brugeren "større"/"mindre" uden mål, så brug 500 mm. Er det uklart hvilket rum eller hvilken væg, så lav INGEN ændringer og stil ét kort spørgsmål i "svar". Find ikke på andre ændringer end dem, der bliver bedt om.`;

/** Læs AI'ens svar. Returnerer { ops, svar }. */
export function parseOps(raw) {
  let j = {}; try { j = JSON.parse(String(raw || "").match(/\{[\s\S]*\}/)?.[0] || "{}"); } catch {}
  const ops = Array.isArray(j.aendringer) ? j.aendringer : Array.isArray(j.ændringer) ? j.ændringer : Array.isArray(j.ops) ? j.ops : [];
  return { ops: ops.filter((o) => o && typeof o === "object" && o.op), svar: String(j.svar || "").trim().slice(0, 300) };
}

/** Glasareal (m²) i et rums ydervægge – til dagslystjek. */
export function roomGlass(m, r) {
  let a = 0; for (const s of ["n", "s", "e", "w"]) for (const { w } of wallsOnSide(m, r, s)) { if (w.type !== "ext") continue; const [p, q] = span(w, r); for (const o of w.openings || []) if (o.pos >= p && o.pos <= q) a += (o.width * (o.type === "door" ? (o.glas ? o.height * 0.7 : 0) : o.height)) / 1e6; }
  return Math.round(a * 100) / 100;
}
/** Sider af rummet, der vender mod det fri (har ydervæg). */
export function outerSides(m, r) { return ["s", "e", "w", "n"].filter((s) => wallsOnSide(m, r, s).some(({ w }) => w.type === "ext")).map((s) => SIDE_NAME[s]); }

/** Er der en dør i væggen mellem to rum? */
export function doorBetween(m, a, b) {
  for (const s of ["n", "s", "e", "w"]) for (const { w } of wallsOnSide(m, a, s)) { if (w.type !== "int") continue; const [p, q] = span(w, a), [p2, q2] = span(w, b), lo = Math.max(p, p2), hi = Math.min(q, q2);
    const near = s === "n" ? Math.abs(b.bbox.y0 - a.bbox.y1) : s === "s" ? Math.abs(a.bbox.y0 - b.bbox.y1) : s === "e" ? Math.abs(b.bbox.x0 - a.bbox.x1) : Math.abs(a.bbox.x0 - b.bbox.x1);
    if (near < 500 && hi > lo && (w.openings || []).some((o) => o.type === "door" && o.pos >= lo && o.pos <= hi)) return true; }
  return false;
}
/** Har rummet en dør direkte ud til det fri? */
export function outerDoor(m, r) { for (const s of ["n", "s", "e", "w"]) for (const { w } of wallsOnSide(m, r, s)) { if (w.type !== "ext") continue; const [p, q] = span(w, r); if ((w.openings || []).some((o) => o.type === "door" && o.pos >= p && o.pos <= q)) return true; } return false; }

/** Er beskeden en rettelse til den tegning, der allerede ligger i Tegning? (bruges af chatten og talen) */
export function looksLikeEdit(text, m) {
  const t = String(text || "").toLowerCase().trim(); if (!m?.walls?.length || t.length < 6 || t.length > 260) return false;
  if (/\b(adresse|matrikel|byggesag|ny tegning|tegn et (nyt )?hus|\d{4}\s+[a-zæøå])/i.test(t)) return false;   // nyt hus eller adresseopslag hører ikke til her
  const verb = /(^|\s)(mal|læg|vælg|flyt|ryk|sæt|indsæt|tilføj|fjern|slet|gør|lav|del|drej|vend|spejl|indret|møblér|ryd|omdøb|kald|skift|udvid|forstør|formindsk|åbn|luk|skær|byg|bøj|rund|afrund)/i.test(t);
  const names = [...new Set((m.labels || []).map((l) => String(l.text || "").toLowerCase()).filter((n) => n.length > 2))];
  if (SKUR_RE.test(t) && names.some((n) => t.includes(n))) return true;   // "depotet er et skur", "stue/alrum er ikke en del af huset"
  if (lignerVaeg(t, names)) return true;
  if ((m.items || []).length && (/(?:bedre|bedste) plads til |byt (?:om )?plads på /.test(t.toLowerCase()) || (/mere (?:gulv)?plads i /i.test(t) && names.some((n) => t.toLowerCase().includes(n.replace(/e$/, "")))))) return true;   // indret-levende.js
  if (/(?:gå|tænk)\s+(?:hele\s+)?(?:planen|plantegningen|tegningen)\s+igennem|skæve mål|^løsn .*(?:lås|binding)|^(?:hold|lås|løsn|fordel|stil|hvor langt|hvad er afstanden)\b.*(?:væg|vindue|dør|sofa|seng|bord|skab|møbl|skel)/.test(t)) return true;
  const thing = /tagetage|tagvindue|ovenlys|kvist|1½|karnap|hjørnet mod|buet|del af huset|del af boligen|gulv|klinker|fliser|parket|sildeben|planker|vægfarve|dansk design|nordisk|japandi|trold ?t[eæ]?[kg]t?|lameller|loftet|sommerhusstil|rumdeler|indret|grunden|skel|udhus|skur|garage|carport|anneks|spejlvend|væg|vindue|dør|taget|tagtype|sadeltag|valmtag|fladt tag|etage|udestue|tilbygning|terrasse|indkørsel|trappe|møbl|sofa|seng|skab|reol|kommode|skuffem|køkkenrække|køkkenø|vinkelkøkken|vaskem|brændeovn|pejseovn|højbed|plantekasse|natbord|tv-møbel|tv-bord|bænk|skænk|spisebord|skrivebord|badekar|bruser|pejs|kamin|hjemmebar|bardisk|barvogn|vinreol|billard|bordtennis|sauna|spabad|vildmarksbad|køleskab|lampe|lysekrone|billede|maleri|spejl|palme|oliventræ|vitrine|spisekammer|stol|akvarium|pergola|drivhus|trampolin|hængekøje|legetårn|klatrevæg|akustik|ventilator|bredere|smallere|større|mindre|rummet|på tegningen|i tegningen/i.test(t) || names.some((n) => t.includes(n) || t.includes(n.replace(/e$/, "")));
  return (verb && thing) || !!lagOrd(t, m);
}
/** Ret tegningen ud fra en sætning: AI'en oversætter til små ændringer, som udføres her. Returnerer { m, changed, tekst }. */
const SKUR_RE = /(?:(?:^|\s)er|(?:^|\s)til)\s+(?:bare\s+|kun\s+)?(?:et|en)\s+(skur|udhus|garage|carport|anneks)|ikke\s+(?:en\s+)?del\s+af\s+(?:huset|boligen)/i;
const STRUKTUR = /(^|\s)(flyt|ryk|fjern|slet|del|udvid|forstør|formindsk|omdøb|kald|drej|vend|spejl|åbn|luk)|dør|vindue|taget|etage|\bsal\b|terrasse|indkørsel|udestue|tilbygning/i;
export async function editWithAI(generate, m, text) {
  // Overflader og indretning forstås uden AI ("klinker i badet", "indret i dansk design") – hurtigt, og virker uden net
  // "X er et skur" / "gør X til et udhus" / "X er ikke en del af huset" forstås også uden AI
  const sk = SKUR_RE.exec(text);
  if (sk) { const navne = F.roomsInText(text, namedRooms(m).map((r) => r.navn)).filter((n) => n !== "*"); if (navne.length) { const o = applyOps(m, navne.map((n) => ({ op: "udskil", rum: n, type: sk[1] || "" }))); return { m: o.m, changed: o.changed, tekst: [...o.gjort.map((t) => "✓ " + t), ...o.fejl.map((t) => "⚠️ " + t)].join("\n") }; } }
  // Vægtyper og isolering i vægge ("skift ydervæggene til træskelet med 245 mm isolering") forstås uden AI
  try { const v = vaegOps(text, { rum: namedRooms(m).map((r) => r.navn) }); if (v.length) { const o = applyOps(m, v); return { m: o.m, changed: o.changed, tekst: [...o.gjort.map((t) => "✓ " + t), ...o.fejl.map((t) => "⚠️ " + t)].join("\n") }; } } catch (e) { console.warn("vægtype", e); }
  // "sæt et skab på 120 cm med 3 låger ind i entréen" – komponenter med valgbare mål
  // "skjul lamperne", "lås møblerne", "nyt forslag", "vis forslag B"
  try { const r = lagOrd(text, m); if (r) return r; } catch (e) { console.warn("møbellag:", e); }
  try { const S = await import("./skraa-ord.js"), r = S.skraaFraTekst(text, m); if (r) return r; } catch (e) { console.warn("skrå:", e); }
  // "sæt vinduet i stuen 90 cm fra væggen mod øst", "hvor langt er der fra sofaen til væggen mod syd", "gå planen igennem"
  try { const A = await import("./afstand-ord.js"), r = A.udfoerAfstand(text, m); if (r?.gennem) { const g = (await import("./plantaenk.js")).gennemgaa(m); return g.trin.length ? { m: g.m, changed: true, tekst: g.trin.map((t) => "✓ " + t.tekst).join("\n") } : { m, changed: false, tekst: "Jeg har gået planen igennem og fandt ingen skæve mål." }; } if (r) return { m: r.m, changed: r.changed, tekst: r.tekst }; } catch (e) { console.warn("afstand:", e); }
  // "Indret hele huset i eg", "lav stuen om til U-sofa i petrol", "lav et soveværelse på 12 m² mod nordvest"
  // Et helt ønske ("indret et hyggeligt hjem til to børn og en hund"), "hvad mangler der i stuen", "gør stuen bedre"
  // "flyt sofaen hen under vinduet", "vend sengen mod døren", "find en bedre plads til reolen", "giv mere plads i stuen"
  try { const L = await import("./indret-levende.js"), r = L.udfoerLevende(text, m); if (r) return { m, ...r }; } catch (e) { console.warn("levende:", e); }
  try { const Q = await import("./indret-smart.js"), r = Q.udfoerSmart(text, m); if (r) return { m, ...r }; } catch (e) { console.warn("smart:", e); }
  try { const O = await import("./omraade-ord.js"), r = O.udfoerOmraade(text, m); if (r) return { m, ...r }; } catch (e) { console.warn("område:", e); }
  try { const K = await import("./komponent-ord.js"), r = K.udfoerKomponent(text, m); if (r) return r; } catch (e) { console.warn("komponent:", e); }
  // "lav et kontor i stuen", "del stuen i to", "læg køkken og stue sammen"
  try { const D = await import("./del-rum.js"), r = D.rumOrd(text, m); if (r) return r; } catch (e) { console.warn("ruminddeling:", e); }
  const lokale = STRUKTUR.test(text) ? [] : F.finishOps(text, m);
  if (lokale.length) { const o = applyOps(m, lokale); if (o.changed) return { m: o.m, changed: true, tekst: [...o.gjort.map((t) => "✓ " + t), ...o.fejl.map((t) => "⚠️ " + t)].join("\n") }; }
  // Tilbygning, garage, facade og engelske sætninger forstås også uden AI
  try { const O = await import("./arkitekt-ord.js"); if (O.erEngelsk(text) || /tilbygning|garage|facade/i.test(text)) { const ops = O.forstaa(text, m), o = ops?.length ? O.udfoer(m, ops) : null; if (o?.changed) return { m: o.m, changed: true, tekst: [...o.gjort.map((t) => "✓ " + t), ...o.fejl.map((t) => "⚠️ " + t)].join("\n") }; } } catch (e) { console.warn("arkitekt-ord", e); }
  const raw = await generate([{ role: "system", content: OPS_PROMPT + "\n\nHUSET LIGE NU:\n" + describeModel(m) + "\n" + F.describeFinish(m) }, { role: "user", content: text }], { temperature: 0.1, max_tokens: 700, json: true });
  const { ops, svar } = parseOps(raw);
  if (!ops.length) return { m, changed: false, tekst: svar || "Det forstod jeg ikke helt. Sig fx “flyt badets østvæg 50 cm”, “klinker i badet”, “sildeben i stuen” eller “indret huset i dansk design”." };
  const out = applyOps(m, ops);
  return { m: out.m, changed: out.changed, tekst: [...out.gjort.map((t) => "✓ " + t), ...out.fejl.map((t) => "⚠️ " + t)].join("\n") };
}
