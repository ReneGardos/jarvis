// Streng validator for ISO 10303-21 (STEP) med IFC4-regler for de entiteter Jarvis skriver.
// Bruges af testene i stedet for IfcOpenShell (som ikke kan installeres her). Tjekker:
//  * filstruktur (HEADER/DATA/END), entydige id'er og at alle #referencer peger på noget
//  * antal attributter pr. entitet efter IFC4 ADD2 TC1 (inkl. arvede)
//  * kun ASCII i filen (æ/ø/å skal kodes som \X2\…\X0\)
//  * REAL-værdier skrives med decimalpunktum
//  * 2D/3D-konsistens i placeringer og profiler
//  * GlobalId: 22 tegn i IFC-base64, første tegn 0–3, unikke

// Antal direkte attributter (inkl. arvede) i IFC4.
export const IFC4_ATTRS = {
  IFCCARTESIANPOINT: 1, IFCDIRECTION: 1, IFCAXIS2PLACEMENT2D: 2, IFCAXIS2PLACEMENT3D: 3, IFCLOCALPLACEMENT: 2,
  IFCPERSON: 8, IFCORGANIZATION: 5, IFCPERSONANDORGANIZATION: 3, IFCAPPLICATION: 4, IFCOWNERHISTORY: 8,
  IFCSIUNIT: 4, IFCUNITASSIGNMENT: 1, IFCGEOMETRICREPRESENTATIONCONTEXT: 6, IFCGEOMETRICREPRESENTATIONSUBCONTEXT: 10,
  IFCPROJECT: 9, IFCSITE: 14, IFCBUILDING: 12, IFCBUILDINGSTOREY: 10,
  IFCRELAGGREGATES: 6, IFCRELCONTAINEDINSPATIALSTRUCTURE: 6, IFCRELVOIDSELEMENT: 6, IFCRELFILLSELEMENT: 6,
  IFCRECTANGLEPROFILEDEF: 5, IFCEXTRUDEDAREASOLID: 4, IFCSHAPEREPRESENTATION: 4, IFCPRODUCTDEFINITIONSHAPE: 3,
  IFCROOF: 9, IFCFOOTING: 9, IFCFURNITURE: 9, IFCSPACE: 11, IFCPOSTALADDRESS: 10,
  IFCPROPERTYSET: 5, IFCPROPERTYSINGLEVALUE: 4, IFCRELDEFINESBYPROPERTIES: 6, IFCELEMENTQUANTITY: 6, IFCQUANTITYLENGTH: 5, IFCQUANTITYAREA: 5, IFCQUANTITYVOLUME: 5,
  IFCMATERIAL: 3, IFCMATERIALLAYER: 7, IFCMATERIALLAYERSET: 3, IFCMATERIALLAYERSETUSAGE: 5, IFCRELASSOCIATESMATERIAL: 6,
  IFCCLASSIFICATION: 7, IFCCLASSIFICATIONREFERENCE: 6, IFCRELASSOCIATESCLASSIFICATION: 6,
  IFCPOLYLINE: 1, IFCCARTESIANPOINTLIST3D: 1, IFCPOLYGONALFACESET: 4, IFCINDEXEDPOLYGONALFACE: 1, IFCCOLOURRGB: 4, IFCSURFACESTYLE: 3, IFCSURFACESTYLESHADING: 2, IFCSTYLEDITEM: 3,
  IFCWALL: 9, IFCSLAB: 9, IFCOPENINGELEMENT: 9, IFCWINDOW: 13, IFCDOOR: 13,
};
const GUID_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";

/** Splitter en STEP-attributliste på øverste niveau (respekterer strenge og parenteser). */
export function splitArgs(s) {
  const out = []; let depth = 0, inStr = false, cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) { cur += c; if (c === "'") { if (s[i + 1] === "'") { cur += "'"; i++; } else inStr = false; } continue; }
    if (c === "'") { inStr = true; cur += c; continue; }
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && depth === 0) { out.push(cur.trim()); cur = ""; continue; }
    cur += c;
  }
  if (cur.trim() || out.length) out.push(cur.trim());
  return out;
}
const list = (a) => (a.startsWith("(") && a.endsWith(")") ? splitArgs(a.slice(1, -1)) : null);
const isReal = (t) => /^-?\d+\.\d*(E[+-]?\d+)?$/.test(t);

export function parseStep(text) {
  const errors = [];
  if (!text.startsWith("ISO-10303-21;")) errors.push("mangler ISO-10303-21-header");
  if (!/\nEND-ISO-10303-21;\n?$/.test(text)) errors.push("mangler END-ISO-10303-21");
  const data = text.split("\nDATA;\n")[1]?.split("\nENDSEC;")[0];
  if (!data) return { errors: [...errors, "mangler DATA-sektion"], ents: new Map() };
  const ents = new Map();
  for (const line of data.split("\n")) {
    const m = line.match(/^#(\d+)=([A-Z0-9]+)\((.*)\);$/);
    if (!m) { errors.push("ugyldig linje: " + line.slice(0, 80)); continue; }
    if (ents.has(+m[1])) errors.push(`#${m[1]} er defineret to gange`);
    ents.set(+m[1], { id: +m[1], type: m[2], args: splitArgs(m[3]), raw: line });
  }
  return { errors, ents };
}

export function validateIFC4(text) {
  const { errors, ents } = parseStep(text);
  if (!/FILE_SCHEMA\(\('IFC4'\)\)/.test(text)) errors.push("FILE_SCHEMA er ikke IFC4");
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); if (c !== 10 && (c < 32 || c > 126)) { errors.push(`ikke-ASCII tegn på position ${i} (${text[i]})`); break; } }
  const guids = new Set();
  const get = (r) => ents.get(+String(r).replace("#", ""));
  for (const e of ents.values()) {
    const want = IFC4_ATTRS[e.type];
    if (want === undefined) errors.push(`#${e.id}: ukendt/ikke-tjekket entitet ${e.type}`);
    else if (e.args.length !== want) errors.push(`#${e.id} ${e.type}: ${e.args.length} attributter, IFC4 kræver ${want}`);
    for (const r of e.raw.matchAll(/#(\d+)/g)) if (+r[1] !== e.id && !ents.has(+r[1])) errors.push(`#${e.id} refererer til ukendt #${r[1]}`);
    if (e.type === "IFCCARTESIANPOINT" || e.type === "IFCDIRECTION") {
      const xs = list(e.args[0]) || [];
      if (xs.length < 2 || xs.length > 3 || !xs.every(isReal)) errors.push(`#${e.id} ${e.type}: koordinater skal være 2–3 REAL-værdier (${e.args[0]})`);
    }
    if (e.type === "IFCAXIS2PLACEMENT2D" || e.type === "IFCAXIS2PLACEMENT3D") {
      const dim = e.type.endsWith("2D") ? 2 : 3;
      for (const a of e.args) { if (a === "$") continue; const t = get(a); const n = (list(t?.args[0]) || []).length; if (n !== dim) errors.push(`#${e.id} ${e.type}: refererer til ${n}D-element (${a})`); }
    }
    if (e.type === "IFCRECTANGLEPROFILEDEF") {
      if (get(e.args[2])?.type !== "IFCAXIS2PLACEMENT2D") errors.push(`#${e.id}: profilens Position skal være IFCAXIS2PLACEMENT2D`);
      if (!isReal(e.args[3]) || !isReal(e.args[4])) errors.push(`#${e.id}: XDim/YDim skal være REAL`);
      if (!(parseFloat(e.args[3]) > 0 && parseFloat(e.args[4]) > 0)) errors.push(`#${e.id}: XDim/YDim skal være > 0`);
    }
    if (e.type === "IFCEXTRUDEDAREASOLID" && !(isReal(e.args[3]) && parseFloat(e.args[3]) > 0)) errors.push(`#${e.id}: Depth skal være en positiv REAL`);
    if ((e.type === "IFCWINDOW" || e.type === "IFCDOOR") && !(isReal(e.args[8]) && isReal(e.args[9]))) errors.push(`#${e.id}: OverallHeight/OverallWidth skal være REAL`);
    // IfcRoot-entiteter: GlobalId er første attribut
    if (/^(IFCPROJECT|IFCSITE|IFCBUILDING|IFCBUILDINGSTOREY|IFCREL\w+|IFCWALL|IFCSLAB|IFCOPENINGELEMENT|IFCWINDOW|IFCDOOR|IFCROOF|IFCFOOTING|IFCFURNITURE|IFCSPACE|IFCPROPERTYSET|IFCELEMENTQUANTITY)$/.test(e.type)) {
      const g = e.args[0].replace(/^'|'$/g, "");
      if (g.length !== 22 || ![...g].every((c) => GUID_CHARS.includes(c)) || !"0123".includes(g[0])) errors.push(`#${e.id}: ugyldig GlobalId '${g}'`);
      if (guids.has(g)) errors.push(`#${e.id}: GlobalId '${g}' er ikke unik`);
      guids.add(g);
    }
  }
  return { ok: errors.length === 0, errors, ents };
}

/** Afkoder en STEP-streng (\X2\…\X0\ og '') tilbage til Unicode. */
export function decodeStepString(s) {
  return s.replace(/^'|'$/g, "").replace(/''/g, "'").replace(/\\X2\\([0-9A-F]+)\\X0\\/g, (_, hex) => hex.match(/.{4}/g).map((h) => String.fromCharCode(parseInt(h, 16))).join("")).replace(/\\\\/g, "\\");
}
