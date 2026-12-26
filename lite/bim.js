// BIM: hele bygningen som IFC4 – etager, vægge med lag, vinduer, døre, dæk, fundament, tag, rum, inventar, mængder og klassifikation –
// og indlæsning af IFC igen. Jarvis' egen model ligger med i filen, så intet går tabt; er væggene flyttet i et andet program, vinder filens geometri.
import { annexRects, bounds, floorsOf, ifcGuid, isAnnexWall, plateSolids, stacked, stepReal, stepString, wallGeom, DECK } from "./cad.js";
import { applyBuild, constructionOf, layersOf, outwardSign, thicknessOf, uOf, vaegLag, vaegU } from "./cad-build.js";
import { typeAf } from "./vaegtyper.js";
import { detectRooms } from "./cad-plan.js";
import { friLoop, polyAreal } from "./fri-form.js";
import { CATALOG } from "./cad-items.js";
import { dele, FAM, farveAf, MATERIALER, valgAf } from "./familier.js";
import { coverOf, facadeOf, windowU } from "./design.js";
import { foundation, FUND } from "./konstruktion.js";
import { deckPlates, itemsOn, levelName, levelView } from "./levels.js";
import { slabRects } from "./roof3d.js";

const ref = (n) => `#${n}`, refs = (a) => `(${a.map(ref).join(",")})`, R = stepReal, S = stepString;
/** Samme element får samme GlobalId ved hver eksport (vigtigt, når andre arbejder videre på filen). */
function guidOf(seed) {
  const A = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$"; let a = 0x811c9dc5, b = 0x9e3779b9, out = "";
  for (const c of seed) { a = Math.imul(a ^ c.codePointAt(0), 16777619) >>> 0; b = Math.imul(b ^ a, 2654435761) >>> 0; }
  for (let i = 0; i < 22; i++) { a = Math.imul(a ^ (a >>> 15), 2246822519) >>> 0; b = (Math.imul(b ^ (b >>> 13), 3266489917) + a) >>> 0; out += A[(a ^ b) >>> 7 & (i ? 63 : 3)]; }
  return out;
}
const near = (a, b, t = 5) => Math.abs(a - b) < t;
/** Vægkroppe, der mødes rent i hjørnerne: { fra, til } langs midterlinjen (mm). Midterlinjen selv gemmes som "Axis". */
export function wallBody(w, i, walls) {
  const g = wallGeom(w), t2 = (o) => (o.thickness || (o.type === "int" ? 108 : 300)) / 2, adj = (x, y) => {
    for (let k = 0; k < walls.length; k++) {
      if (k === i) continue; const o = walls[k]; let h; try { h = wallGeom(o); } catch { continue; } if (Math.abs(g.ux * h.ux + g.uy * h.uy) > 0.99) continue;
      const u = (x - o.x1) * h.ux + (y - o.y1) * h.uy, d = Math.abs((x - o.x1) * h.nx + (y - o.y1) * h.ny); if (d > 5 || u < -5 || u > h.len + 5) continue;
      const ende = u < 5 || u > h.len - 5; if (!ende || (o.type !== "int" && w.type === "int")) return -t2(o); if (o.type === w.type || w.type !== "int" && o.type === "int") { if (o.type !== w.type) continue; return i < k ? t2(o) : -t2(o); }
    } return 0; };
  return { fra: -adj(w.x1, w.y1), til: g.len + adj(w.x2, w.y2) };
}

export function toBIM(m, meta = {}) {
  if (!m?.walls?.length) throw new Error("Der er ingen vægge at eksportere");
  let id = 1; const lines = [], E = (t, ...a) => { lines.push(`#${id}=${t}(${a.join(",")});`); return id++; }, seed = m.projekt?.id || meta.id || `${m.projekt?.navn || ""}|${m.projekt?.adresse || m.site?.adresse || ""}|jarvis`, brugt = new Set();
  const G = (k) => { let s = guidOf(`${seed}:${k}`), n = 0; while (brugt.has(s)) s = ++n > 9 ? ifcGuid() : guidOf(`${seed}:${k}:${n}`); brugt.add(s); return `'${s}'`; };
  const tup = (...v) => `(${v.map(R).join(",")})`, p3 = (x, y, z) => E("IFCCARTESIANPOINT", tup(x, y, z)), p2 = (x, y) => E("IFCCARTESIANPOINT", tup(x, y)), d3 = (...v) => E("IFCDIRECTION", tup(...v));
  const O = p3(0, 0, 0), Z = d3(0, 0, 1), X = d3(1, 0, 0), ax3 = (p = O, x = X) => E("IFCAXIS2PLACEMENT3D", ref(p), ref(Z), ref(x)), AX = ax3(), X2 = E("IFCDIRECTION", tup(1, 0)), pl = (rel, ax = AX) => E("IFCLOCALPLACEMENT", rel ? ref(rel) : "$", ref(ax));
  const P = m.projekt || {}, now = meta.date || new Date(), ts = Math.floor(now / 1000), pers = E("IFCPERSON", "$", S(P.tegner || meta.author || "Jarvis"), "$", "$", "$", "$", "$", "$"), org = E("IFCORGANIZATION", "$", S("Jarvis"), "$", "$", "$"), po = E("IFCPERSONANDORGANIZATION", ref(pers), ref(org), "$"), app = E("IFCAPPLICATION", ref(org), S("4.0"), S("Jarvis CAD"), S("JARVIS")), OWN = ref(E("IFCOWNERHISTORY", ref(po), ref(app), "$", ".ADDED.", String(ts), ref(po), ref(app), String(ts)));
  const units = E("IFCUNITASSIGNMENT", refs([["LENGTHUNIT", "METRE"], ["AREAUNIT", "SQUARE_METRE"], ["VOLUMEUNIT", "CUBIC_METRE"], ["PLANEANGLEUNIT", "RADIAN"]].map(([t, u]) => E("IFCSIUNIT", "*", `.${t}.`, "$", `.${u}.`))));
  const ctx = E("IFCGEOMETRICREPRESENTATIONCONTEXT", "$", S("Model"), "3", "1.E-05", ref(AX), "$"), sub = (n, v) => E("IFCGEOMETRICREPRESENTATIONSUBCONTEXT", S(n), S("Model"), "*", "*", "*", "*", ref(ctx), "$", `.${v}.`, "$"), body = sub("Body", "MODEL_VIEW"), axis = sub("Axis", "GRAPH_VIEW");
  // ---- geometri ----
  const extr = (cx, cy, w, d, h, z = 0) => E("IFCEXTRUDEDAREASOLID", ref(E("IFCRECTANGLEPROFILEDEF", ".AREA.", "$", ref(E("IFCAXIS2PLACEMENT2D", ref(p2(cx, cy)), ref(X2))), R(w), R(d))), ref(z ? ax3(p3(0, 0, z)) : AX), ref(Z), R(h));
  const prisme = (P, h, z = 0) => E("IFCEXTRUDEDAREASOLID", ref(E("IFCARBITRARYCLOSEDPROFILEDEF", ".AREA.", "$", ref(E("IFCPOLYLINE", refs([...P, P[0]].map((p) => p2(p[0] / 1000, p[1] / 1000))))))), ref(z ? ax3(p3(0, 0, z)) : AX), ref(Z), R(h));   // plader og rum med skrå sider
  const shape = (items, type = "SweptSolid", extra = []) => E("IFCPRODUCTDEFINITIONSHAPE", "$", "$", refs([...extra, E("IFCSHAPEREPRESENTATION", ref(body), S("Body"), S(type), refs(items))]));
  const prism = (s) => { const pts = E("IFCCARTESIANPOINTLIST3D", `(${s.pts.map((p) => tup(p[0] / 1000, p[1] / 1000, p[2] / 1000)).join(",")})`); const mid = s.pts.reduce((a, p) => a.map((v, i) => v + p[i] / s.pts.length), [0, 0, 0]);
    const F = s.faces.map((f) => { let n = [0, 0, 0], c = [0, 0, 0]; f.forEach((i, k) => { const a = s.pts[i], b = s.pts[f[(k + 1) % f.length]]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); c = c.map((v, q) => v + a[q] / f.length); }); const ud = n[0] * (c[0] - mid[0]) + n[1] * (c[1] - mid[1]) + n[2] * (c[2] - mid[2]) >= 0; return E("IFCINDEXEDPOLYGONALFACE", `(${(ud ? f : [...f].reverse()).map((i) => i + 1).join(",")})`); });
    return E("IFCPOLYGONALFACESET", ref(pts), ".T.", refs(F), "$"); };
  const stil = new Map(), farve = (item, hex, alpha = 0) => { const k = hex + alpha; if (!stil.has(k)) { const v = parseInt(hex.slice(1), 16), c = E("IFCCOLOURRGB", "$", ...[16, 8, 0].map((q) => R(((v >> q) & 255) / 255))); stil.set(k, E("IFCSURFACESTYLE", S(hex), ".BOTH.", refs([E("IFCSURFACESTYLESHADING", ref(c), R(alpha))]))); } E("IFCSTYLEDITEM", ref(item), refs([stil.get(k)]), "$"); return item; };
  // ---- egenskaber, mængder, materialer, klasser ----
  const val = (v) => (typeof v === "boolean" ? `IFCBOOLEAN(${v ? ".T." : ".F."})` : typeof v === "number" ? (Number.isInteger(v) ? `IFCINTEGER(${v})` : `IFCREAL(${R(v)})`) : Array.isArray(v) ? `${v[0]}(${typeof v[1] === "number" ? R(v[1]) : S(v[1])})` : `IFCLABEL(${S(String(v).slice(0, 250))})`);
  const pset = (els, navn, o) => { const p = Object.entries(o).filter(([, v]) => v != null && v !== "").map(([k, v]) => E("IFCPROPERTYSINGLEVALUE", S(k), "$", val(v), "$")); if (p.length) E("IFCRELDEFINESBYPROPERTIES", G(`rp${navn}${els[0]}`), OWN, "$", "$", refs(els), ref(E("IFCPROPERTYSET", G(`ps${navn}${els[0]}`), OWN, S(navn), "$", refs(p)))); };
  const qto = (el, navn, o) => { const p = Object.entries(o).filter(([, v]) => Number.isFinite(v[1])).map(([k, [t, v]]) => E(`IFCQUANTITY${t}`, S(k), "$", "$", R(v), "$")); if (p.length) E("IFCRELDEFINESBYPROPERTIES", G(`rq${navn}${el}`), OWN, "$", "$", refs([el]), ref(E("IFCELEMENTQUANTITY", G(`eq${navn}${el}`), OWN, S(navn), "$", S("Jarvis, beregnet af geometrien"), refs(p)))); };
  const mats = new Map(), mat = (n) => { if (!mats.has(n)) mats.set(n, E("IFCMATERIAL", S(n), "$", "$")); return mats.get(n); }, lagsaet = (part, w) => E("IFCMATERIALLAYERSET", refs((w ? vaegLag(m, w) : layersOf(m.build, part)).map((l) => E("IFCMATERIALLAYER", ref(mat(l.navn)), R(l.d / 1000), l.vent ? ".T." : ".F.", S(l.navn), "$", "$", "$"))), S(w ? typeAf(m, w.vt).navn : constructionOf(m.build, part).navn), "$"), relMat = (els, x, k) => els.length && E("IFCRELASSOCIATESMATERIAL", G(`rm${k}`), OWN, "$", "$", refs(els), ref(x));
  const sfb = E("IFCCLASSIFICATION", "$", "$", "$", S("SfB"), "$", "$", "$"), kl = {}; const klasse = (nr, navn, el) => ((kl[nr] ||= { navn, els: [] }).els.push(el));
  // ---- projekt, grund, bygning, etager ----
  const navn = P.navn || meta.name || "Jarvis-projekt", proj = E("IFCPROJECT", G("projekt"), OWN, S(navn), P.beskrivelse ? S(P.beskrivelse) : "$", "$", "$", P.fase ? S(P.fase) : "$", refs([ctx]), ref(units)), sPl = pl(null), adr = P.adresse || m.site?.adresse;
  const post = adr ? ref(E("IFCPOSTALADDRESS", ".SITE.", "$", "$", "$", `(${S(adr)})`, "$", "$", "$", "$", S("DK"))) : "$", site = E("IFCSITE", G("grund"), OWN, S("Grund"), "$", "$", ref(sPl), "$", "$", ".ELEMENT.", "$", "$", "$", "$", post), bPl = pl(sPl), bld = E("IFCBUILDING", G("bygning"), OWN, S(navn), "$", "$", ref(bPl), "$", "$", ".ELEMENT.", "$", "$", post);
  const n = floorsOf(m), H = m.wallHeight || 2600, step = H + DECK, et = Array.from({ length: n }, (_, k) => { const p = pl(bPl, k ? ax3(p3(0, 0, (step * k) / 1000)) : AX); return { k, pl: p, id: E("IFCBUILDINGSTOREY", G(`etage${k}`), OWN, S(k ? levelName(k) : "Stueplan"), "$", "$", ref(p), "$", "$", ".ELEMENT.", R((step * k) / 1000)), el: [], rum: [] }; });
  E("IFCRELAGGREGATES", G("a1"), OWN, "$", "$", ref(proj), refs([site])); E("IFCRELAGGREGATES", G("a2"), OWN, "$", "$", ref(site), refs([bld])); E("IFCRELAGGREGATES", G("a3"), OWN, "$", "$", ref(bld), refs(et.map((e) => e.id)));
  const fac = facadeOf(m)?.color || "#c9c4ba", ax = annexRects(m), harLag = !!m.build, uV = harLag ? uOf(m.build, "ext").U : null, lagX = harLag ? { ext: lagsaet("ext"), int: lagsaet("int") } : null, st = stacked(m), brug = [], egneLag = {};
  // Komponenter med valgbare mål: alle dele med form, farve og materiale. Ens ting deler én type (Revit: Family/Type) og én geometri
  const typer = new Map(), komponent = (it, k, i, e) => {
    const D = dele(it), v = valgAf(it), F = FAM[it.fam], navn = it.navn || F.navn, nk = JSON.stringify([it.fam, navn, it.w, it.d, it.h, v]), M = MATERIALER[v.farve][0]; if (!D.length) return;
    if (!typer.has(nk)) { const krop = E("IFCSHAPEREPRESENTATION", ref(body), S("Body"), S("SweptSolid"), refs(D.map((q) => farve(extr(q.x / 1000, -q.y / 1000, q.w / 1000, q.d / 1000, q.h / 1000, q.z / 1000), "#" + farveAf(it, q.m).toString(16).padStart(6, "0"), q.m === "glas" ? 0.6 : 0)))), kort = E("IFCREPRESENTATIONMAP", ref(AX), ref(krop));
      const type = E("IFCFURNITURETYPE", G(`ktype${typer.size}`), OWN, S(`${navn} ${it.w} x ${it.d} x ${it.h}`), S(F.navn), "$", "$", refs([kort]), "$", S(F.navn), ".NOTDEFINED.", ".USERDEFINED."); typer.set(nk, { type, kort, els: [], M, navn }); }
    const T = typer.get(nk), a = ((it.rot || 0) * Math.PI) / 180, map = E("IFCMAPPEDITEM", ref(T.kort), ref(E("IFCCARTESIANTRANSFORMATIONOPERATOR3D", "$", "$", ref(O), "$", "$"))), f = E("IFCFURNITURE", G(`inv${k}-${i}`), OWN, S(navn), "$", S(`${F.navn} ${it.w} x ${it.d} x ${it.h}`), ref(pl(e.pl, ax3(p3(it.x / 1000, it.y / 1000, 0), d3(Math.cos(a), Math.sin(a), 0)))), ref(shape([map], "MappedRepresentation")), "$", ".USERDEFINED.");
    T.els.push(f); e.el.push(f); klasse("(7-)", "Inventar", f);
    pset([f], "Jarvis_Komponent", { Slags: F.navn, Bredde: ["IFCLENGTHMEASURE", it.w / 1000], Dybde: ["IFCLENGTHMEASURE", it.d / 1000], Hoejde: ["IFCLENGTHMEASURE", it.h / 1000], Materiale: M, ...Object.fromEntries(F.valg.map((q) => [q.navn, q.ja ? !!v[q.k] : q.ord ? q.ord[v[q.k]] : v[q.k]])) });
  };
  for (const e of et) {
    const k = e.k, mv = k ? levelView(m, k) : m; let W = (mv.walls || []).map((w, i) => ({ ...w, _i: i })); if (k) { W = W.filter((w) => !isAnnexWall(m, w, ax)); for (const f of st.walls || []) if (f.facade && k === 1) W.push({ ...f, type: "ext", h: f.h, _f: true }); }
    W.forEach((w, i) => {
      let g; try { g = wallGeom(w); } catch { return; } const t = w.thickness || (w.type === "int" ? 108 : 300), ext = w.type !== "int", b = wallBody(w, i, W), L = b.til - b.fra; if (L < 20) return; const h = w._f ? w.h : H;
      const wp = pl(e.pl, ax3(p3(w.x1 / 1000, w.y1 / 1000, 0), d3(g.ux, g.uy, 0))), akse = E("IFCSHAPEREPRESENTATION", ref(axis), S("Axis"), S("Curve2D"), refs([E("IFCPOLYLINE", refs([p2(0, 0), p2(g.len / 1000, 0)]))])), sol = farve(extr((b.fra + b.til) / 2000, 0, L / 1000, t / 1000, h / 1000), ext ? fac : "#eeeae2");
      const el = E("IFCWALL", G(`vaeg${k}-${i}`), OWN, S(ext ? "Ydervæg" : "Indervæg"), "$", w.phase === "ny" ? S("Ny") : "$", ref(wp), ref(shape([sol], "SweptSolid", [akse])), S(`${ext ? "Y" : "I"}${k}.${i + 1}`), ext ? ".SOLIDWALL." : ".PARTITIONING."); e.el.push(el); klasse(ext ? "(21)" : "(22)", ext ? "Ydervægge" : "Indervægge", el);
      let ab = 0; (w.openings || []).forEach((o, j) => {
        const ow = (o.width || 900) / 1000, oh = (o.height || 2100) / 1000, dor = o.type === "door", op = pl(wp, ax3(p3(o.pos / 1000, 0, (o.sill || 0) / 1000))), aab = E("IFCOPENINGELEMENT", G(`hul${k}-${i}-${j}`), OWN, S(o.open ? "Åben passage" : dor ? "Døråbning" : "Vinduesåbning"), "$", "$", ref(op), ref(shape([extr(0, 0, ow, t / 1000 + 0.04, oh)])), "$", ".OPENING."); ab += ow * oh;
        E("IFCRELVOIDSELEMENT", G(`v${k}-${i}-${j}`), OWN, "$", "$", ref(el), ref(aab)); if (o.open) return;
        const fy = shape([farve(extr(0, 0, ow, Math.min(dor ? 0.05 : 0.07, t / 1000), oh), dor ? "#7a6a58" : "#a9cbe0", dor ? 0 : 0.5)]), f = dor ? E("IFCDOOR", G(`d${k}-${i}-${j}`), OWN, S("Dør"), "$", o.style ? S(o.style) : "$", ref(pl(op)), ref(fy), "$", R(oh), R(ow), ".DOOR.", ".SINGLE_SWING_LEFT.", "$") : E("IFCWINDOW", G(`d${k}-${i}-${j}`), OWN, S("Vindue"), "$", o.style ? S(o.style) : "$", ref(pl(op)), ref(fy), "$", R(oh), R(ow), ".WINDOW.", ".SINGLE_PANEL.", "$");
        E("IFCRELFILLSELEMENT", G(`f${k}-${i}-${j}`), OWN, "$", "$", ref(aab), ref(f)); e.el.push(f); klasse(ext ? "(31)" : "(32)", ext ? "Vinduer og døre i ydervægge" : "Døre i indervægge", f);
        pset([f], dor ? "Pset_DoorCommon" : "Pset_WindowCommon", { IsExternal: ext, ...(dor || !harLag ? {} : { ThermalTransmittance: ["IFCTHERMALTRANSMITTANCEMEASURE", windowU(m)] }) }); qto(f, dor ? "Qto_DoorBaseQuantities" : "Qto_WindowBaseQuantities", { Width: ["LENGTH", ow], Height: ["LENGTH", oh], Area: ["AREA", ow * oh] });
      });
      const A = (L * h) / 1e6; qto(el, "Qto_WallBaseQuantities", { Length: ["LENGTH", L / 1000], Width: ["LENGTH", t / 1000], Height: ["LENGTH", h / 1000], GrossSideArea: ["AREA", A], NetSideArea: ["AREA", A - ab], NetVolume: ["VOLUME", ((A - ab) * t) / 1000] });
      pset([el], "Pset_WallCommon", { IsExternal: ext, ...(w.baerende ? { LoadBearing: w.baerende === "ja" } : {}), ...(ext && uV ? { ThermalTransmittance: ["IFCTHERMALTRANSMITTANCEMEASURE", w.vt ? vaegU(m, w) : uV] } : {}) });
      if (harLag) { const vt = typeAf(m, w.vt), lag = vaegLag(m, w); pset([el], "Jarvis_Vaeg", { Konstruktion: vt?.navn || constructionOf(m.build, ext ? "ext" : "int").navn, Isolering_mm: lag.find((l) => l.ins)?.d || 0, Facade: ext ? facadeOf(m)?.navn : null, X1: ["IFCLENGTHMEASURE", w.x1 / 1000], Y1: ["IFCLENGTHMEASURE", w.y1 / 1000], X2: ["IFCLENGTHMEASURE", w.x2 / 1000], Y2: ["IFCLENGTHMEASURE", w.y2 / 1000] }); const ud = ext ? outwardSign(w, m) : w.vende ? -1 : 1, key = `${ext ? "ext" : "int"}${ud}${vt ? vt.id : ""}`; (brug[key] ||= { ud, t: thicknessOf(lag), ls: vt ? (egneLag[vt.id] ||= lagsaet(null, w)) : ext ? lagX.ext : lagX.int, els: [] }).els.push(el); }
    });
    // Rum
    const rum = (() => { try { return detectRooms(mv); } catch { return []; } })();
    rum.forEach((r, i) => { const qs = (r.rects?.length ? r.rects : [r.bbox]).filter((q) => q.x1 - q.x0 > 10 && q.y1 - q.y0 > 10), sp = E("IFCSPACE", G(`rum${k}-${i}`), OWN, S(String(i + 1).padStart(2, "0")), "$", "$", ref(pl(e.pl)), ref(shape(r.poly ? [prisme(r.poly, H / 1000)] : qs.map((q) => extr((q.x0 + q.x1) / 2000, (q.y0 + q.y1) / 2000, (q.x1 - q.x0) / 1000, (q.y1 - q.y0) / 1000, H / 1000)))), S(r.name), ".ELEMENT.", ".INTERNAL.", "$"); e.rum.push(sp); qto(sp, "Qto_SpaceBaseQuantities", { NetFloorArea: ["AREA", r.area], Height: ["LENGTH", H / 1000], NetVolume: ["VOLUME", (r.area * H) / 1000] }); });
    // Inventar og trapper
    itemsOn(m, k).forEach((it, i) => { const c = { ...CATALOG[it.type], ...it }; if (!(c.w > 0 && c.d > 0)) return; if (it.fam && FAM[it.fam]) return komponent(it, k, i, e); const a = ((it.rot || 0) * Math.PI) / 180, f = E("IFCFURNITURE", G(`inv${k}-${i}`), OWN, S(CATALOG[it.type]?.navn || it.type), "$", S(it.type), ref(pl(e.pl, ax3(p3(it.x / 1000, it.y / 1000, 0), d3(Math.cos(a), Math.sin(a), 0)))), ref(shape([extr(0, 0, c.w / 1000, c.d / 1000, Math.max(20, c.h || 800) / 1000)])), "$", ".USERDEFINED."); e.el.push(f); });
  }
  let tn = 0; for (const T of typer.values()) { E("IFCRELDEFINESBYTYPE", G(`ktr${tn}`), OWN, "$", "$", refs(T.els), ref(T.type)); relMat(T.els, mat(T.M), `komp${tn++}`); }
  for (const [k, b] of Object.entries(brug)) relMat(b.els, E("IFCMATERIALLAYERSETUSAGE", ref(b.ls), ".AXIS2.", b.ud > 0 ? ".NEGATIVE." : ".POSITIVE.", R(((b.ud > 0 ? 1 : -1) * b.t) / 2000), "$"), k);
  // Gulv, etagedæk, fundament, tag
  const bb = bounds(m), gulv = [], fri = friLoop(m); if (m.slab !== false) for (const [i, r] of (fri ? [{ poly: fri.pts }] : slabRects(m) || [{ x0: bb.minX, y0: bb.minY, x1: bb.maxX, y1: bb.maxY }]).entries()) { const s = E("IFCSLAB", G(`gulv${i}`), OWN, S("Terrændæk"), "$", "$", ref(pl(et[0].pl)), ref(shape([r.poly ? prisme(r.poly, 0.1, -0.1) : extr((r.x0 + r.x1) / 2000, (r.y0 + r.y1) / 2000, (r.x1 - r.x0) / 1000, (r.y1 - r.y0) / 1000, 0.1, -0.1)])), "$", ".BASESLAB."); gulv.push(s); et[0].el.push(s); klasse("(13)", "Terrændæk", s); qto(s, "Qto_SlabBaseQuantities", { NetArea: ["AREA", r.poly ? polyAreal(r.poly) / 1e6 : ((r.x1 - r.x0) * (r.y1 - r.y0)) / 1e6] }); }
  if (harLag) relMat(gulv, lagsaet("floor"), "gulv");
  for (const d of deckPlates(m)) { const s = E("IFCSLAB", G(`daek${d.k}`), OWN, S("Etagedæk"), "$", "$", ref(pl(bPl)), ref(shape(d.rects.map((r) => extr((r.x0 + r.x1) / 2000, (r.y0 + r.y1) / 2000, (r.x1 - r.x0) / 1000, (r.y1 - r.y0) / 1000, (d.z1 - d.z0) / 1000, d.z0 / 1000)))), "$", ".FLOOR."); et[d.k].el.push(s); klasse("(23)", "Dæk", s); }
  foundation(m).forEach((f, i) => { const g = wallGeom(f), L = g.len / 1000, s = E("IFCFOOTING", G(`fund${i}`), OWN, S("Stribefundament"), "$", "$", ref(pl(et[0].pl, ax3(p3(f.x1 / 1000, f.y1 / 1000, 0), d3(g.ux, g.uy, 0)))), ref(shape([extr(L / 2, 0, L, f.bredde / 1000, (f.top - f.bund) / 1000, f.bund / 1000), extr(L / 2, 0, L, f.sokkel / 1000, (FUND.sokkelTop - f.top) / 1000, f.top / 1000)])), "$", ".STRIP_FOOTING."); et[0].el.push(s); klasse("(16)", "Fundamenter", s); qto(s, "Qto_FootingBaseQuantities", { Length: ["LENGTH", L], Width: ["LENGTH", f.bredde / 1000], NetVolume: ["VOLUME", (L * f.bredde * (f.top - f.bund)) / 1e6] }); });
  const top = et[n - 1], solids = plateSolids(st), cov = coverOf(m)?.color || "#55585c", tagEl = [];
  solids.filter((s) => s.kind === "roof").forEach((s, i) => tagEl.push(E("IFCSLAB", G(`tagflade${i}`), OWN, S(`Tagflade ${i + 1}`), "$", "$", ref(pl(bPl)), ref(shape([farve(prism(s), cov)], "Tessellation")), "$", ".ROOF.")));
  if (tagEl.length) { const tag = E("IFCROOF", G("tag"), OWN, S("Tag"), "$", "$", ref(pl(bPl)), "$", "$", `.${{ gable: "GABLE_ROOF", hip: "HIP_ROOF", mono: "SHED_ROOF", flat: "FLAT_ROOF" }[m.roof?.type || "flat"] || "NOTDEFINED"}.`); top.el.push(tag); klasse("(27)", "Tage", tag); E("IFCRELAGGREGATES", G("a4"), OWN, "$", "$", ref(tag), refs(tagEl)); pset([tag], "Jarvis_Tag", { Haeldning_grader: ["IFCREAL", m.roof?.type === "flat" ? 0 : m.roof?.pitch ?? 30], Udhaeng_mm: Math.round(m.roof?.overhang ?? 400), Tagdaekning: coverOf(m)?.navn }); if (harLag) relMat(tagEl, lagsaet("roof"), "tag"); }
  solids.filter((s) => s.kind === "gable").forEach((s, i) => { const g = E("IFCWALL", G(`gavl${i}`), OWN, S("Gavltrekant"), "$", S("Gavl"), ref(pl(bPl)), ref(shape([farve(prism(s), fac)], "Tessellation")), "$", ".NOTDEFINED."); top.el.push(g); klasse("(21)", "Ydervægge", g); });
  for (const e of et) { if (e.el.length) E("IFCRELCONTAINEDINSPATIALSTRUCTURE", G(`c${e.k}`), OWN, "$", "$", refs(e.el), ref(e.id)); if (e.rum.length) E("IFCRELAGGREGATES", G(`r${e.k}`), OWN, "$", "$", ref(e.id), refs(e.rum)); }
  for (const [nr, x] of Object.entries(kl)) E("IFCRELASSOCIATESCLASSIFICATION", G(`k${nr}`), OWN, "$", "$", refs(x.els), ref(E("IFCCLASSIFICATIONREFERENCE", "$", S(nr), S(x.navn), ref(sfb), "$", "$")));
  pset([bld], "Jarvis_Projekt", { Bygherre: P.bygherre, Sagsnummer: P.nr, Revision: P.revisioner?.at(-1)?.rev, Status: "Foreløbig – ikke eftervist" }); pset([bld], "Jarvis_Model", { Format: "jarvis-model-1", Data: ["IFCTEXT", JSON.stringify(m)] });
  const stamp = now.toISOString().slice(0, 19), fn = navn.replace(/[^A-Za-z0-9 _-]/g, "_").slice(0, 60);
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition [DesignTransferView_V1.0]'),'2;1');\nFILE_NAME(${S(fn + ".ifc")},'${stamp}',(${S(P.tegner || meta.author || "Jarvis")}),(${S("Jarvis")}),'Jarvis CAD 4.0','Jarvis','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join("\n")}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

// ================= Indlæsning =================
const unStr = (s) => s.replace(/''/g, "'").replace(/\\X2\\([0-9A-Fa-f]*)\\X0\\|\\X\\([0-9A-Fa-f]{2})|\\S\\(.)|\\\\/g, (a, x2, x1, sc) => (x2 != null ? (x2.match(/.{4}/g) || []).map((h) => String.fromCharCode(parseInt(h, 16))).join("") : x1 ? String.fromCharCode(parseInt(x1, 16)) : sc ? String.fromCharCode(sc.charCodeAt(0) + 128) : "\\"));
/** STEP-fil → Map(id → { t, a }). Referencer er { r: id }, enums { e }, typede værdier { v, y }. */
export function parseSTEP(txt) {
  const D = new Map(), i0 = txt.indexOf("DATA;"); if (!/^\s*ISO-10303-21/.test(txt) || i0 < 0) throw new Error("Det er ikke en IFC-fil (mangler ISO-10303-21)");
  let i = i0 + 5; const N = txt.length, ws = () => { for (;;) { while (i < N && txt.charCodeAt(i) <= 32) i++; if (txt[i] === "/" && txt[i + 1] === "*") { const e = txt.indexOf("*/", i + 2); i = e < 0 ? N : e + 2; } else return; } };
  const liste = () => { const o = []; i++; ws(); while (i < N && txt[i] !== ")") { o.push(vaerdi()); ws(); if (txt[i] === ",") i++; ws(); } i++; return o; };
  const vaerdi = () => { ws(); const c = txt[i]; if (c === "(") return liste(); if (c === "'") { let j = i + 1; for (;;) { j = txt.indexOf("'", j); if (j < 0) throw new Error("Filen er afbrudt midt i en tekst"); if (txt[j + 1] === "'") { j += 2; continue; } break; } const s = unStr(txt.slice(i + 1, j)); i = j + 1; return s; } if (c === "$" || c === "*") { i++; return null; } if (c === "#") { let j = ++i; while (txt.charCodeAt(j) >= 48 && txt.charCodeAt(j) <= 57) j++; const r = +txt.slice(i, j); i = j; return { r }; } if (c === ".") { const j = txt.indexOf(".", i + 1), e = txt.slice(i + 1, j); i = j + 1; return e === "T" ? true : e === "F" ? false : { e }; } if (c === '"') { const j = txt.indexOf('"', i + 1); i = j + 1; return null; }
    let j = i; while (j < N && !/[\s,()]/.test(txt[j])) j++; const w = txt.slice(i, j); i = j; if (/^[A-Za-z]/.test(w)) { ws(); if (txt[i] === "(") return { y: w.toUpperCase(), v: liste()[0] }; return w; } if (!w) { i++; return null; } return Number(w); };
  while (i < N) { ws(); if (txt[i] !== "#") { if (txt.startsWith("ENDSEC", i) || i >= N) break; i++; continue; } let j = ++i; while (/\d/.test(txt[j])) j++; const id = +txt.slice(i, j); i = j; ws(); if (txt[i] !== "=") continue; i++; ws(); j = i; while (/[\w]/.test(txt[j])) j++; const t = txt.slice(i, j).toUpperCase(); i = j; ws(); if (txt[i] === "(") D.set(id, { id, t, a: liste() }); ws(); if (txt[i] === ";") i++; }
  return D;
}
const mulM = (A, B) => { const C = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) C.push(A[r * 4] * B[c] + A[r * 4 + 1] * B[4 + c] + A[r * 4 + 2] * B[8 + c] + (c === 3 ? A[r * 4 + 3] : 0)); return C; }, I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], ap = (M, p) => [0, 1, 2].map((r) => M[r * 4] * p[0] + M[r * 4 + 1] * p[1] + M[r * 4 + 2] * (p[2] || 0) + M[r * 4 + 3]);
const nrm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); }, crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * IFC → Jarvis-model. Læser vægge, åbninger, etager, rum og tag fra geometrien (også fra Revit, ArchiCAD m.fl.).
 * Er filen lavet af Jarvis, kommer resten (design, konstruktion, møbler, grund, projektdata) fra den indlejrede model.
 * Returnerer { m, info: { program, skema, vaegge, aabninger, etager, rum, kilde }, noter: [tekst] }.
 */
export function fromIFC(txt) {
  const D = parseSTEP(txt), g = (x) => (x?.r ? D.get(x.r) : null), by = {}, noter = []; for (const e of D.values()) (by[e.t] ||= []).push(e); const all = (...t) => t.flatMap((x) => by[x] || []);
  const skema = /FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i.exec(txt)?.[1] || "?", program = all("IFCAPPLICATION")[0]?.a[2] || "ukendt program";
  let U = 1; for (const u of all("IFCSIUNIT")) if (u.a[1]?.e === "LENGTHUNIT") U = { MILLI: 0.001, CENTI: 0.01, DECI: 0.1 }[u.a[2]?.e] || 1; for (const u of all("IFCCONVERSIONBASEDUNIT")) if (u.a[1]?.e === "LENGTHUNIT") { const mw = g(u.a[3]), f = mw?.a[0]?.v ?? mw?.a[0]; if (f > 0) U = f * U; }
  const mm = U * 1000;
  const place3 = (x) => { const e = g(x); if (!e) return I4; const p = g(e.a[0])?.a[0] || [0, 0, 0]; if (e.t === "IFCAXIS2PLACEMENT2D") { const d = nrm([...(g(e.a[1])?.a[0] || [1, 0]), 0]); return [d[0], -d[1], 0, p[0], d[1], d[0], 0, p[1], 0, 0, 1, 0]; } const z = nrm(g(e.a[1])?.a[0] || [0, 0, 1]), xr = g(e.a[2])?.a[0] || (Math.abs(z[0]) > 0.99 ? [0, 0, 1] : [1, 0, 0]), dt = xr[0] * z[0] + xr[1] * z[1] + xr[2] * z[2], xx = nrm(xr.map((v, i) => v - dt * z[i])), y = crs(z, xx); return [xx[0], y[0], z[0], p[0], xx[1], y[1], z[1], p[1], xx[2], y[2], z[2], p[2] || 0]; };
  const memo = new Map(), plac = (x, d = 0) => { if (!x?.r || d > 40) return I4; if (memo.has(x.r)) return memo.get(x.r); const e = g(x); if (e?.t !== "IFCLOCALPLACEMENT") return I4; const M = mulM(plac(e.a[0], d + 1), place3(e.a[1])); memo.set(x.r, M); return M; };
  const kurve = (c) => { const e = g(c); if (!e) return []; if (e.t === "IFCPOLYLINE") return e.a[0].map((p) => g(p).a[0]); if (e.t === "IFCINDEXEDPOLYCURVE") return g(e.a[0])?.a[0] || []; if (e.t === "IFCCOMPOSITECURVE") return e.a[0].flatMap((s) => kurve(g(s)?.a[2])); if (e.t === "IFCTRIMMEDCURVE") return [...(e.a[1] || []), ...(e.a[2] || [])].map((p) => g(p)?.a?.[0]).filter(Array.isArray); return []; };
  /** Legemets hjørner i elementets eget system. */
  const hjoerner = (x, M = I4, d = 0) => { const e = g(x); if (!e || d > 12) return []; const a = e.a;
    if (e.t === "IFCEXTRUDEDAREASOLID") { const pr = g(a[0]), Q = mulM(M, place3(a[1])), dir = nrm(g(a[2])?.a[0] || [0, 0, 1]), h = a[3]; let P = []; if (/^IFCRECTANGLE(HOLLOW)?PROFILEDEF$|ROUNDEDRECTANGLEPROFILEDEF/.test(pr?.t)) { const T = place3(pr.a[2]), w = pr.a[3] / 2, b = pr.a[4] / 2; P = [[-w, -b], [w, -b], [w, b], [-w, b]].map((p) => ap(T, p)); } else if (/ARBITRARY/.test(pr?.t || "")) P = kurve(pr.a[2]); return P.flatMap((p) => [ap(Q, [p[0], p[1], 0]), ap(Q, [p[0] + dir[0] * h, p[1] + dir[1] * h, dir[2] * h])]); }
    if (/BOOLEAN/.test(e.t)) return hjoerner(a[1], M, d + 1); if (e.t === "IFCMAPPEDITEM") { const s = g(a[0]), t = g(a[1]), o = g(t?.a[2])?.a[0] || [0, 0, 0], T = [1, 0, 0, o[0], 0, 1, 0, o[1], 0, 0, 1, o[2] || 0]; return (g(s?.a[1])?.a[3] || []).flatMap((q) => hjoerner(q, mulM(M, T), d + 1)); }
    if (/^IFC(POLYGONALFACESET|TRIANGULATEDFACESET)$/.test(e.t)) return (g(a[0])?.a[0] || []).map((p) => ap(M, p)); if (/BREP$/.test(e.t)) return (g(a[0])?.a[0] || []).flatMap((f) => (g(f)?.a[0] || []).flatMap((b) => (g(g(b)?.a[0])?.a[0] || []).map((p) => ap(M, g(p)?.a[0] || [0, 0, 0])))); return []; };
  const reps = (e) => (g(e.a[6])?.a[2] || []).map(g).filter(Boolean), krop = (e) => reps(e).filter((r) => r.a[1] !== "Axis" && r.a[1] !== "FootPrint" && r.a[1] !== "Box").flatMap((r) => (r.a[3] || []).flatMap((q) => hjoerner(q)));
  // Egenskaber
  const props = new Map(); for (const r of all("IFCRELDEFINESBYPROPERTIES")) { const s = g(r.a[5]); if (s?.t !== "IFCPROPERTYSET") continue; const o = {}; for (const p of s.a[4] || []) { const q = g(p); if (q?.t === "IFCPROPERTYSINGLEVALUE") o[q.a[0]] = q.a[2]?.v ?? q.a[2]; } for (const x of r.a[4] || []) { const k = props.get(x.r) || {}; k[s.a[2]] = o; props.set(x.r, k); } }
  const ps = (e, s) => props.get(e.id)?.[s] || {};
  // Etager
  const rel = new Map(); for (const r of all("IFCRELCONTAINEDINSPATIALSTRUCTURE")) for (const x of r.a[4] || []) rel.set(x.r, r.a[5]?.r); for (const r of all("IFCRELAGGREGATES")) for (const x of r.a[5] || []) if (!rel.has(x.r)) rel.set(x.r, r.a[4]?.r);
  const etid = (e) => { let i = e.id; for (let k = 0; k < 6 && i; k++) { if (D.get(i)?.t === "IFCBUILDINGSTOREY") return i; i = rel.get(i); } return null; };
  const huller = new Map(), fyld = new Map(); for (const r of all("IFCRELVOIDSELEMENT")) { const k = r.a[4]?.r; huller.set(k, [...(huller.get(k) || []), r.a[5]?.r]); } for (const r of all("IFCRELFILLSELEMENT")) fyld.set(r.a[4]?.r, g(r.a[5]));
  // Vægge
  const V = []; let sprunget = 0, runde = 0;
  for (const e of all("IFCWALL", "IFCWALLSTANDARDCASE", "IFCWALLELEMENTEDCASE")) {
    if (e.a[4] === "Gavl") continue; const M = plac(e.a[5]), K = krop(e); if (K.length < 4) { sprunget++; continue; }
    const xs = K.map((p) => p[0]), ys = K.map((p) => p[1]), zs = K.map((p) => p[2]); let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), swap = y1 - y0 > x1 - x0; const z0 = Math.min(...zs), z1 = Math.max(...zs), th = swap ? x1 - x0 : y1 - y0, c = swap ? (x0 + x1) / 2 : (y0 + y1) / 2; let a0 = swap ? y0 : x0, a1 = swap ? y1 : x1;
    const akse = reps(e).find((r) => r.a[1] === "Axis"), ap0 = akse ? (akse.a[3] || []).flatMap(kurve) : [], jv = ps(e, "Jarvis_Vaeg"), rettet = ap0.length === 2 && !swap && ap0.every((p) => Array.isArray(p)); if (rettet) { a0 = Math.min(ap0[0][0], ap0[1][0]); a1 = Math.max(ap0[0][0], ap0[1][0]); }
    if (ap0.length > 2) runde++;
    const pt = (u) => ap(M, swap ? [c, u, z0] : [u, c, z0]), A = pt(a0), B = pt(a1), L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L * mm < 50) { sprunget++; continue; }
    const ux = (B[0] - A[0]) / L, uy = (B[1] - A[1]) / L, w = { e: etid(e), z: A[2] * mm, h: (z1 - z0) * mm, akse: rettet, x1: A[0] * mm, y1: A[1] * mm, x2: B[0] * mm, y2: B[1] * mm, thickness: Math.round(th * mm), openings: [], ext: ps(e, "Pset_WallCommon").IsExternal, ny: e.a[4] === "Ny", jv: jv.X1 != null };
    for (const h of huller.get(e.id) || []) { const o = D.get(h); if (!o) continue; const OM = plac(o.a[5]), P = krop(o).map((p) => ap(OM, p)); if (!P.length) { sprunget++; continue; } const us = P.map((p) => (p[0] - A[0]) * ux + (p[1] - A[1]) * uy), hz = P.map((p) => p[2]), u0 = Math.min(...us), u1 = Math.max(...us), f = fyld.get(h), dor = f ? /DOOR/.test(f.t) : Math.min(...hz) * mm - w.z < 100; w.openings.push({ pos: Math.round(((u0 + u1) / 2) * mm), width: Math.round((u1 - u0) * mm), height: Math.round((Math.max(...hz) - Math.min(...hz)) * mm), sill: Math.max(0, Math.round(Math.min(...hz) * mm - w.z)), type: dor ? "door" : "window", ...(f ? {} : { open: true }), ...(f?.a[4] && typeof f.a[4] === "string" ? { style: f.a[4] } : {}) }); }
    w.openings.sort((p, q) => p.pos - q.pos); V.push(w);
  }
  if (!V.length) throw new Error("Der er ingen vægge i filen, som kan læses");
  if (sprunget) noter.push(`${sprunget} væg(ge)/åbning(er) havde en form, der ikke kan læses – de er sprunget over`); if (runde) noter.push(`${runde} buet væg(ge) er lagt ind som lige vægge`);
  const ty = V.map((w) => w.thickness).sort((a, b) => a - b), graense = Math.max(180, ty[Math.floor(ty.length / 2)]);
  if (V.some((w) => w.ext == null)) noter.push("Nogle vægge var ikke mærket ude/inde – de er delt efter tykkelse");
  // Etager efter højde
  const zk = (w) => { const s = D.get(w.e); return s && typeof s.a[9] === "number" ? s.a[9] * mm : w.z; }, niv = [...new Set(V.map((w) => Math.round(zk(w) / 100) * 100))].sort((a, b) => a - b).filter((z, i, A) => !i || z - A[i - 1] > 1500), lag = (z) => { let k = 0; niv.forEach((n, i) => { if (z > n - 800) k = i; }); return k; }; if (niv.length > 3) noter.push(`Filen har ${niv.length} etager – de tre nederste er læst`);
  const rund = (v) => Math.round(v * 10) / 10, ren = (w) => ({ x1: rund(w.x1), y1: rund(w.y1), x2: rund(w.x2), y2: rund(w.y2), thickness: w.thickness, type: (w.ext ?? w.thickness >= graense) ? "ext" : "int", openings: w.openings, ...(w.ny ? { phase: "ny" } : {}) });
  const E0 = Array.from({ length: Math.min(3, niv.length) }, (_, k) => V.filter((w) => lag(zk(w)) === k && w.z >= niv[k] - 800).map(ren)), W0 = E0[0]; const ext0 = W0.filter((w) => w.type === "ext"), int0 = W0.filter((w) => w.type === "int");
  // Uden midterlinjer i filen: forlæng ydervæggene, så hjørnerne mødes
  if (V.some((w) => !w.akse)) for (const w of ext0) for (const q of ext0) { if (w === q) continue; const vw = Math.abs(w.x1 - w.x2) < 5, vq = Math.abs(q.x1 - q.x2) < 5; if (vw === vq) continue; for (const e of [1, 2]) { const x = w[`x${e}`], y = w[`y${e}`], d = vw ? q.y1 - y : q.x1 - x, on = vw ? x > Math.min(q.x1, q.x2) - q.thickness && x < Math.max(q.x1, q.x2) + q.thickness : y > Math.min(q.y1, q.y2) - q.thickness && y < Math.max(q.y1, q.y2) + q.thickness; if (on && Math.abs(d) > 0.05 && Math.abs(d) <= q.thickness * 0.6) { const L0 = w[`x${1}`], M0 = w[`y${1}`]; if (vw) w[`y${e}`] = q.y1; else w[`x${e}`] = q.x1; if (e === 1) { const sk = (L0 - w.x1) * Math.sign(w.x2 - w.x1 || 0) + (M0 - w.y1) * Math.sign(w.y2 - w.y1 || 0); w.openings.forEach((o) => (o.pos = Math.round(o.pos + sk))); } } } }
  const h0 = V.filter((w) => lag(zk(w)) === 0).map((w) => w.h).sort((a, b) => a - b), rumAlle = all("IFCSPACE").map((s) => { const K = krop(s).map((p) => ap(plac(s.a[5]), p)); return K.length ? { navn: s.a[7] || s.a[2] || "Rum", x: ((Math.min(...K.map((p) => p[0])) + Math.max(...K.map((p) => p[0]))) / 2) * mm, y: ((Math.min(...K.map((p) => p[1])) + Math.max(...K.map((p) => p[1]))) / 2) * mm, k: lag(Math.min(...K.map((p) => p[2])) * mm) } : null; }).filter(Boolean), labels = (k) => rumAlle.filter((r) => r.k === k).map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), text: String(r.navn) }));
  const rf = all("IFCROOF")[0], jt = rf ? ps(rf, "Jarvis_Tag") : {}, rt = { GABLE_ROOF: "gable", HIP_ROOF: "hip", SHED_ROOF: "mono", FLAT_ROOF: "flat" }[rf?.a[8]?.e]; if (!rt) noter.push("Tagformen står ikke i filen – der er sat et sadeltag på 25°, som du kan ændre"); else if (jt.Haeldning_grader == null && rt !== "flat") noter.push("Taghældningen står ikke i filen – sat til 25°");
  let m = { units: "mm", wallHeight: Math.round(h0[h0.length >> 1] || 2600), slab: !!all("IFCSLAB").length, walls: [...ext0, ...int0], labels: labels(0), roof: { type: rt || "gable", pitch: Math.round(jt.Haeldning_grader ?? 25), overhang: jt.Udhaeng_mm ?? 400 } };
  if (E0.length > 1) { m.floors = E0.length; m.levels = {}; for (let k = 1; k < E0.length; k++) { const ek = E0[k].filter((w) => w.type === "ext"); m.levels[k] = { ext: ext0.map((w) => { const mt = ek.find((q) => ligger(w, q)); return mt ? retning(w, mt).openings : []; }), walls: E0[k].filter((w) => w.type === "int"), labels: labels(k), items: [] }; } }
  // Indlejret Jarvis-model: samme vægge → brug den helt; ændrede vægge → filens vægge og resten fra modellen
  const bld = all("IFCBUILDING")[0], raw = bld && ps(bld, "Jarvis_Model").Data; let kilde = "geometri";
  if (raw) try { const j = JSON.parse(raw); if (ens(j, m)) { m = j; kilde = "Jarvis-model (uden tab)"; } else { const { walls, labels: lb, levels, floors, wallHeight, program: _p, ...rest } = j; void walls; void lb; void levels; void floors; void wallHeight; void _p; m = { ...rest, ...m, roof: { ...j.roof, type: m.roof.type, pitch: m.roof.pitch }, ...(j.build ? { build: j.build } : {}) }; kilde = "geometri + Jarvis-data"; noter.push("Væggene er ændret siden eksporten – filens vægge er brugt, og design, møbler og projektdata er beholdt"); } } catch { noter.push("Den indlejrede Jarvis-model kunne ikke læses"); }
  else { const nv = projektnavn(all("IFCPROJECT")[0]); const a = g(bld?.a[11])?.a[4]?.[0]; m.projekt = { navn: nv, adresse: typeof a === "string" ? a : "" }; m = { ...m, build: applyBuild(m, {}).build }; noter.push("Konstruktionen er sat til standardopbygning – vægtykkelserne er filens egne"); }
  const alleV = [...m.walls, ...Object.values(m.levels || {}).flatMap((l) => l.walls || [])]; return { m, info: { program, skema, vaegge: V.length, aabninger: alleV.reduce((s, w) => s + (w.openings || []).length, 0), etager: floorsOf(m), rum: rumAlle.length, kilde }, noter };
}
const projektnavn = (p) => (p && typeof p.a[2] === "string" ? p.a[2] : "") || (p && typeof p.a[5] === "string" ? p.a[5] : "") || "Importeret bygning";
const ligger = (a, b, t = 60) => (near(a.x1, b.x1, t) && near(a.y1, b.y1, t) && near(a.x2, b.x2, t) && near(a.y2, b.y2, t)) || (near(a.x1, b.x2, t) && near(a.y1, b.y2, t) && near(a.x2, b.x1, t) && near(a.y2, b.y1, t));
/** Vend b, så den løber samme vej som a. */
const retning = (a, b) => { if (near(a.x1, b.x1, 60) && near(a.y1, b.y1, 60)) return b; const L = Math.hypot(b.x2 - b.x1, b.y2 - b.y1); return { ...b, openings: b.openings.map((o) => ({ ...o, pos: Math.round(L - o.pos) })).sort((p, q) => p.pos - q.pos) }; };
/** Er stueplanets vægge og åbninger de samme (inden for 2 mm)? */
function ens(j, m) {
  if ((j.walls || []).length !== m.walls.length || floorsOf(j) !== floorsOf(m) || !near(j.wallHeight || 2600, m.wallHeight, 2)) return false; const rest = [...m.walls];
  const vægge = j.walls.every((w) => { const i = rest.findIndex((q) => ligger(w, q, 2) && near(w.thickness || (w.type === "int" ? 108 : 300), q.thickness, 2)); if (i < 0) return false; const q = retning(w, rest.splice(i, 1)[0]), A = [...(w.openings || [])].sort((a, b) => a.pos - b.pos); return A.length === q.openings.length && A.every((o, k) => near(o.pos, q.openings[k].pos, 2) && near(o.width || 900, q.openings[k].width, 2) && near(o.height || 2100, q.openings[k].height, 2) && near(o.sill || 0, q.openings[k].sill, 2)); });
  if (!vægge) return false;
  for (let k = 1; k < floorsOf(j); k++) { const A = levelView(j, k).walls.filter((w) => w.type === "int"), B = m.levels?.[k]?.walls || []; if (A.length !== B.length || !A.every((w) => B.some((q) => ligger(w, q, 2)))) return false; }
  return true;
}
