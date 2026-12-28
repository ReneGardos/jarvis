// Sæt en adresse på en tegning, der er tegnet op fra et billede: grunden, udhuse og garage hentes fra kortet
// (samme opslag som "tegn huset på adressen") og lægges om det hus, der allerede er tegnet.
// Tegningen fra billedet har ingen verdenshjørner, så kortets hus lægges oven på det tegnede: samme midte,
// og drejet en kvart omgang, hvis det ellers ville ligge på tværs. Rene funktioner (ingen DOM).
import { houseFromDossier } from "./ejendom.js";
import { bounds } from "./cad.js";
import { planForm, rammeAf } from "./plan-paa-foto.js";

const mid = (b) => [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];

/**
 * Læg grund og udhuse fra et adresseopslag (d) om modellen m. plads = { x, y, v }: hvor planen ligger på kortet (plan-paa-foto.js). Uden den
 * lægges midte på midte. Returnerer { m, tekst, noter } eller { fejl }.
 */
export function attachSite(m, d, plads = null) {
  if (!m?.walls?.length) return { fejl: "Der er ingen tegning at sætte adressen på." };
  if (m.meta?.objekt) return saetObjekt(m, d);
  let src; try { src = houseFromDossier(d); } catch (e) { return { fejl: "Adressen kunne ikke bruges: " + e.message }; }
  const s = src?.model?.site; if (!s || (!s.grundPts?.length && !s.udhuse?.length)) return { fejl: "Kortet har hverken grund eller udhuse for den adresse – husets form kunne ikke findes på kortet." };
  const A = bounds(src.model), B = bounds(m), [ax, ay] = mid(A), [bx, by] = mid(B);
  const ny = plads && s.frame ? rammeAf(planForm(m), plads) : null, turn = !ny && A.w >= A.d !== B.w >= B.d;   // kortets hus ligger på tværs af det tegnede → drej 90°
  // Med en kendt plads: kortets tegning → UTM → denne tegning. Så passer foto, grund og nord på centimeter
  const rundt = ([x, y], f, til) => { const c = Math.cos(til ? -f.theta : f.theta), q = Math.sin(til ? -f.theta : f.theta); if (til) { const a = (x - f.cx) * 1000, b = (y - f.cy) * 1000; return [Math.round(a * c - b * q - f.sx), Math.round(a * q + b * c - f.sy)]; } const a = (x + f.sx) / 1000, b = (y + f.sy) / 1000; return [f.cx + a * c - b * q, f.cy + a * q + b * c]; };
  const T = ny ? (p) => rundt(rundt(p, s.frame), ny, true) : ([x, y]) => { const dx = x - ax, dy = y - ay; return turn ? [Math.round(bx - dy), Math.round(by + dx)] : [Math.round(bx + dx), Math.round(by + dy)]; };
  const site = { ...(m.site || {}), adresse: s.adresse || d?.adresse?.adresse || "", grund: s.grund ?? null, byggeret: s.byggeret ?? null };
  if (m.site?.adresse && m.site.adresse !== site.adresse) for (const k of ["terraen", "gulvkote", "graenser", "skeltyper"]) delete site[k];   // en anden adresse: terræn og lokalplan følger ikke med
  if (s.grundPts?.length) { site.grundPts = s.grundPts.map(T); if (m.site?.grundPts?.length !== s.grundPts.length) delete site.skeltyper; }
  // Kun bygninger PÅ grunden er husets udhuse. Kortet giver alle bygninger i nærheden – også naboernes.
  //  · kendes skellet: bygningens midte skal ligge inden for det
  //  · kendes skellet ikke: kun bygninger tæt på huset (højst 10 m fra facaden), og højst tre – resten er sandsynligvis naboens
  const inside = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b2 = poly[j]; if (a[1] > pt[1] !== b2[1] > pt[1] && pt[0] < ((b2[0] - a[0]) * (pt[1] - a[1])) / (b2[1] - a[1]) + a[0]) c = !c; } return c; };
  const all = (s.udhuse || []).map((u) => { const pts = (u.pts || []).map(T), cx = pts.reduce((a, p) => a + p[0], 0) / (pts.length || 1), cy = pts.reduce((a, p) => a + p[1], 0) / (pts.length || 1);
    const gap = Math.max(B.minX - cx, cx - B.maxX, B.minY - cy, cy - B.maxY, 0); return { ...u, pts, _c: [cx, cy], _gap: gap }; }).filter((u) => u.pts.length >= 3);
  const kept = site.grundPts ? all.filter((u) => inside(u._c, site.grundPts)) : all.filter((u) => u._gap <= 10000).sort((p, q) => p._gap - q._gap).slice(0, 3);
  const fravalgt = all.length - kept.length;
  // Kortet kalder ofte alt "Anneks" eller "Bygning". Giv et bedre navn ud fra størrelsen – og nummerér, hvis flere hedder det samme.
  const named = kept.map(({ _c, _gap, ...u }) => ({ ...u, type: buildingName(u) })), count = {};
  for (const u of named) count[u.type] = (count[u.type] || 0) + 1; const seen = {};
  site.udhuse = named.map((u) => (count[u.type] > 1 ? { ...u, type: `${u.type} ${(seen[u.type] = (seen[u.type] || 0) + 1)}` } : u));
  if (s.addrPt) site.addrPt = T(s.addrPt);
  // Verdenshjørner kan kun føres med, når tegningen ikke er drejet (ellers ville nordpil og sol pege forkert)
  if (!site.grundPts && !site.udhuse.length) return { m: { ...m, site: { ...(m.site || {}), adresse: site.adresse } }, tekst: `${site.adresse || "Adressen"} er sat på tegningen.`, noter: ["Der ligger ingen udhuse tæt på huset på kortet.", skelNote(d)] };
  if (ny) site.frame = ny; else if (!turn && s.frame) site.frame = { ...s.frame, sx: s.frame.sx + ax - bx, sy: s.frame.sy + ay - by }; else delete site.frame;
  // Luftfotoet kan godt drejes med, så det passer under grunden – også når nord ikke loves
  if (turn && s.frame) site.fotoFrame = { ...s.frame, theta: s.frame.theta - Math.PI / 2, sx: -(s.frame.sy + ay) - bx, sy: s.frame.sx + ax - by }; else delete site.fotoFrame;
  const kvart = ny ? Math.abs(Math.round((ny.theta - s.frame.theta) / (Math.PI / 2))) % 2 === 1 : turn, afvig = Math.round(Math.max(Math.abs(A.w - (kvart ? B.d : B.w)), Math.abs(A.d - (kvart ? B.w : B.d))) / 100) / 10;
  const dele = [site.grundPts ? `grunden${site.grund ? ` (${site.grund} m²)` : ""}` : null, site.udhuse.length ? `${site.udhuse.length} udhus/garage (${site.udhuse.map((u) => u.type).join(", ")})` : null].filter(Boolean);
  const noter = [!site.grundPts ? skelNote(d) + " Kun bygninger tæt på huset er taget med." : null,
    fravalgt ? `${fravalgt} bygning${fravalgt > 1 ? "er" : ""} i nærheden er udeladt, fordi ${site.grundPts ? "de ligger uden for skellet" : "de sandsynligvis er naboens"}.` : null,
    turn ? "Tegningen lå på tværs af kortets hus, så det hele er drejet en kvart omgang, og nord kendes ikke." : null,
    afvig > 1.5 ? `Kortets hus er ${String(afvig).replace(".", ",")} m anderledes i ydermål end din tegning – tjek, at grunden ligger rigtigt om huset.` : null,
    ny ? "Ligger planen forkert på huset? Tryk på nålen igen, og flyt eller drej den på fotoet." : "Ligger det forkert om huset? Sig eller skriv “spejlvend grunden”, “drej grunden 90 grader” eller “fjern skur 2”."].filter(Boolean);
  return { m: { ...m, site }, tekst: `${site.adresse || "Adressen"}: ${dele.join(" og ")} er lagt om huset.`, noter };
}

/** Når grunden flyttes under tegningen, følger det, der er fundet på fotoet, med. drej = grader, spejl = hækkens retning vendes. */
export function flytFoto(m, T, drej = 0, spejl = false) {
  const E = m.site?.elementer, O = m.omg; return {
    elementer: E?.some((e) => e.foto) ? E.map((e) => { if (!e.foto) return e; const a = T([e.x0, e.y0]), b = T([e.x1, e.y1]); return { ...e, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) }; }) : null,
    omg: O?.ting?.some?.((t) => t.foto) ? { ...O, ting: O.ting.map((t) => { if (!t.foto) return t; const [x, y] = T([t.x, t.y]); return { ...t, x, y, r: (((spejl ? -(t.r || 0) : t.r || 0) + drej) % 360 + 360) % 360 }; }) } : null };
}
/** Hvorfor skellet mangler – den rigtige grund, ikke et gæt. */
export function skelNote(d) {
  const f = String(d?.fejl?.mat || "");
  if (/HTTP 40[13]/.test(f)) return "Grundens skel mangler: Datafordeleren afviste nøglen. Tjek den under Konto → Nøgler.";
  if (/kræver adgang|nøgle/i.test(f)) return "Grundens skel mangler, fordi Jarvis ikke har en nøgle til Datafordeleren. API-nøglen er gratis på datafordeler.dk og sættes ind under Konto → Nøgler.";
  return f ? "Grundens skel kunne ikke hentes lige nu – prøv igen om lidt." : "Kortet har ikke grundens skel for den adresse.";
}
const ramme = (P) => ({ minX: Math.min(...P.map((p) => p[0])), maxX: Math.max(...P.map((p) => p[0])), minY: Math.min(...P.map((p) => p[1])), maxY: Math.max(...P.map((p) => p[1])) });
const iPoly = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if (a[1] > pt[1] !== b[1] > pt[1] && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
export const SIDER = { oest: "Højre", vest: "Venstre", syd: "Nedenfor", nord: "Ovenfor" };   // set på tegningen: op, ned, højre, venstre

/** Tegningen er en carport, et skur eller et rum: det rigtige hus på adressen hentes ind som bygning, og tegningen stilles ved siden af det. */
function saetObjekt(m, d) {
  const adresse = d?.adresse?.adresse || "", navn = m.meta.objekt.navn || "Bygningen", kun = (...noter) => ({ m: { ...m, site: { ...(m.site || {}), adresse } }, tekst: `${adresse || "Adressen"} er sat på tegningen.`, noter });
  if (m.meta.objekt.slags === "inde") return kun("Et rum eller en lejlighed har ingen grund, så kun adressen er sat på.");
  let s; try { s = houseFromDossier(d).model.site; } catch { return kun("Huset kunne ikke hentes fra kortet."); }
  const valgt = d?.omrids_manuelt?.length >= 3;   /* bygningerne er valgt på luftfotoet: tag dem alle */
  if (!(valgt || d?.fodaftryk?.hus?.ring?.length >= 3) || !(s.husPts?.length >= 3)) return kun("Kortet har intet hus på den adresse, så der er ikke tegnet noget om bygningen.", skelNote(d));
  const h = ramme(s.husPts), taet = (u) => { const r = ramme(u.pts); return Math.max(h.minX - r.maxX, r.minX - h.maxX, h.minY - r.maxY, r.minY - h.maxY, 0); }, mid2 = (P) => [P.reduce((a, p) => a + p[0], 0) / P.length, P.reduce((a, p) => a + p[1], 0) / P.length];
  const andre = (s.udhuse || []).filter((u) => u.pts?.length >= 3 && (valgt || (s.grundPts ? iPoly(mid2(u.pts), s.grundPts) : taet(u) <= 6000))).sort((a, b) => taet(a) - taet(b)).slice(0, valgt || s.grundPts ? 8 : 3).map((u) => ({ ...u, type: buildingName(u) }));
  const site = { adresse, grund: s.grund ?? null, byggeret: s.byggeret ?? null, udhuse: [{ type: "Huset", hus: true, areal: Math.round(Math.abs(s.husPts.reduce((a, p, i) => { const q = s.husPts[(i + 1) % s.husPts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2e6), pts: s.husPts }, ...andre], ...(s.grundPts ? { grundPts: s.grundPts } : {}), ...(s.addrPt ? { addrPt: s.addrPt } : {}), ...(s.frame ? { frame: s.frame } : {}) };
  const r = stilVed({ ...m, site });
  return { m: r.m, valg: true, tekst: `${navn} er stillet ved huset på ${adresse || "adressen"}.`, noter: [r.tekst, andre.length ? `Også med: ${andre.map((u) => u.type).join(", ")}.` : null, s.grundPts ? null : skelNote(d), "Huset er tegnet efter kortets omrids og vises som en klods. Tjek afstandene på stedet, før du bygger."].filter(Boolean) };
}
/**
 * Stil den tegnede bygning på en side af huset, 1 m fra facaden. Bygningen bliver liggende, og grunden flyttes under den, så vægge og mål ikke røres.
 * Uden side vælges den, der er plads på: inde på grunden, fri af andre bygninger og nærmest vejen.
 */
export function stilVed(m, side = "", afstand = 1000) {
  const s = m.site || {}, hus = (s.udhuse || []).find((u) => u.hus); if (!hus) throw new Error("Huset er ikke hentet fra kortet endnu – sæt adressen på først.");
  const t = (m.walls[0]?.thickness || 100) / 2, b = bounds(m), B = { minX: b.minX - t, maxX: b.maxX + t, minY: b.minY - t, maxY: b.maxY + t }, H = ramme(hus.pts), W = B.maxX - B.minX, D = B.maxY - B.minY, vej = s.addrPt || [(H.minX + H.maxX) / 2, H.minY];
  const foran = vej[1] <= (H.minY + H.maxY) / 2, hoejre = vej[0] >= (H.minX + H.maxX) / 2, y0 = foran ? H.minY : H.maxY - D, x0 = hoejre ? H.maxX - W : H.minX;
  const P = { oest: [H.maxX + afstand, y0], vest: [H.minX - afstand - W, y0], syd: [x0, H.minY - afstand - D], nord: [x0, H.maxY + afstand] };
  const point = (k) => { const [x, y] = P[k], r = { minX: x, maxX: x + W, minY: y, maxY: y + D }; let p = Math.hypot(x + W / 2 - vej[0], y + D / 2 - vej[1]) / 1000; for (const u of s.udhuse) if (u !== hus) { const q = ramme(u.pts); if (q.minX < r.maxX && q.maxX > r.minX && q.minY < r.maxY && q.maxY > r.minY) p += 500; } if (s.grundPts) p += 1000 * [[x, y], [x + W, y], [x + W, y + D], [x, y + D]].filter((c) => !iPoly(c, s.grundPts)).length; if (k === "syd" || k === "nord") p += 4; return p; };
  const k = P[side] ? side : Object.keys(P).sort((a, c) => point(a) - point(c))[0], dx = B.minX - P[k][0], dy = B.minY - P[k][1], T = ([x, y]) => [Math.round(x + dx), Math.round(y + dy)];
  const site = { ...s, side: k, udhuse: s.udhuse.map((u) => ({ ...u, pts: u.pts.map(T) })) }; if (s.grundPts) site.grundPts = s.grundPts.map(T); if (s.addrPt) site.addrPt = T(s.addrPt); const F = flytFoto(m, T); if (F.elementer) site.elementer = F.elementer; if (s.frame) site.frame = { ...s.frame, sx: s.frame.sx - dx, sy: s.frame.sy - dy };
  const ord = { oest: "til højre for", vest: "til venstre for", syd: "neden for", nord: "oven for" }[k], kant = point(k);
  return { m: { ...m, site, ...(F.omg ? { omg: F.omg } : {}) }, side: k, tekst: `Den står ${ord} huset på tegningen, ${String(afstand / 1000).replace(".", ",")} m fra facaden.${s.grundPts && kant >= 1000 ? " Her går den ud over skellet." : ""}${kant % 1000 >= 500 ? " Her står der allerede en bygning." : ""}` };
}

/** Navn til en bygning på grunden: kortets eget navn, hvis det siger noget – ellers et gæt ud fra areal og form. */
export function buildingName(u) {
  const t = String(u?.type || "").trim(); if (/garage|carport|skur|drivhus|udestue|vinterhave|redskab|værksted|stald|lade/i.test(t)) return t.charAt(0).toUpperCase() + t.slice(1);
  const xs = (u?.pts || []).map((p) => p[0]), ys = (u?.pts || []).map((p) => p[1]), w = xs.length ? (Math.max(...xs) - Math.min(...xs)) / 1000 : 0, d = ys.length ? (Math.max(...ys) - Math.min(...ys)) / 1000 : 0, a = +u?.areal || w * d;
  if (a && a < 12) return "Skur"; if (a < 22) return "Udhus"; if (a <= 48 && Math.min(w, d) >= 2.8 && Math.max(w, d) >= 5) return "Garage"; if (a <= 48) return "Udhus"; return "Anneks";
}

/** Et udhus fra kortet som sin egen lille plantegning (vægge langs omridset, port/dør og navn). */
export function outbuildingModel(u, n = 1) {
  const pts = (u?.pts || []).filter((p) => Array.isArray(p)); if (pts.length < 3) return null;
  const x0 = Math.min(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1])), P = pts.map(([x, y]) => [Math.round(x - x0), Math.round(y - y0)]);
  const walls = P.map((a, i) => { const b = P[(i + 1) % P.length]; return { x1: a[0], y1: a[1], x2: b[0], y2: b[1], thickness: 150, type: "ext", openings: [] }; }).filter((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 300);
  if (walls.length < 3) return null;
  const navn = u.type || "Udhus", garage = /garage|carport/i.test(navn), long = [...walls].sort((p, q) => Math.hypot(q.x2 - q.x1, q.y2 - q.y1) - Math.hypot(p.x2 - p.x1, p.y2 - p.y1)), w = garage ? long[long.length - 1] : long[0], L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
  const bredde = Math.min(garage ? 2400 : 900, L - 400); if (bredde >= 700) w.openings.push({ type: "door", width: Math.round(bredde), height: garage ? 2100 : 2000, sill: 0, pos: Math.round(L / 2) });
  const cx = P.reduce((a, p) => a + p[0], 0) / P.length, cy = P.reduce((a, p) => a + p[1], 0) / P.length;
  return { walls, labels: [{ x: Math.round(cx), y: Math.round(cy), text: navn }], items: [], wallHeight: 2300, slab: true, roof: { type: "mono", pitch: 8, overhang: 200 }, meta: { kilde: "Udhus fra kortet", navn: `${navn} ${n}`, areal: u.areal ?? null } };
}
