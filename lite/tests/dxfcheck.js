// Strukturvalidator for ASCII-DXF R12 (AC1009). Bruges af tests/dxf.test.js.
const R12_ENTITIES = new Set(["LINE", "POINT", "CIRCLE", "ARC", "TRACE", "SOLID", "TEXT", "SHAPE", "BLOCK", "ENDBLK", "INSERT", "ATTDEF", "ATTRIB", "POLYLINE", "VERTEX", "SEQEND", "3DLINE", "3DFACE", "DIMENSION"]);

export function validateDXF(text) {
  const errors = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines.at(-1) === "") lines.pop();
  if (lines.length % 2) errors.push("ulige antal linjer – gruppekoder og værdier skal komme i par");
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim();
    if (!/^-?\d+$/.test(code)) { errors.push(`linje ${i + 1}: gruppekode "${code}" er ikke et heltal`); break; }
    pairs.push([+code, lines[i + 1]]);
  }
  const last = pairs.at(-1);
  if (!last || last[0] !== 0 || last[1].trim() !== "EOF") errors.push("mangler 0/EOF til sidst");
  let open = null; const sections = [], layersDefined = new Set(["0"]), layersUsed = new Set();
  let inLayerTable = false;
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i]; const val = v.trim();
    if (c === 0 && val === "SECTION") { if (open) errors.push("SECTION inde i SECTION"); open = pairs[i + 1]?.[1]?.trim(); sections.push(open); }
    if (c === 0 && val === "ENDSEC") { if (!open) errors.push("ENDSEC uden SECTION"); open = null; }
    if (c === 0 && val === "TABLE" && pairs[i + 1]?.[1]?.trim() === "LAYER") inLayerTable = true;
    if (c === 0 && val === "ENDTAB") inLayerTable = false;
    if (inLayerTable && c === 2 && pairs[i - 1]?.[1]?.trim() === "LAYER" && pairs[i - 1][0] === 0) layersDefined.add(val);
    if (open === "ENTITIES" && c === 8) layersUsed.add(val);
    if ([10, 20, 30, 11, 21, 31, 12, 22, 32, 13, 23, 33, 40].includes(c) && !Number.isFinite(Number(val))) errors.push(`gruppekode ${c}: "${val}" er ikke et tal`);
    if (/[^\x20-\x7e]/.test(v)) errors.push(`ikke-ASCII tekst i DXF: "${val.slice(0, 30)}"`);
    if (open === "ENTITIES" && c === 0 && !R12_ENTITIES.has(val) && val !== "ENDSEC" && val !== "SECTION") errors.push(`entiteten ${val} findes ikke i DXF R12 (AC1009)`);
  }
  if (open) errors.push(`sektionen ${open} er ikke lukket`);
  if (!sections.includes("ENTITIES")) errors.push("mangler ENTITIES-sektion");
  for (const l of layersUsed) if (!layersDefined.has(l)) errors.push(`laget "${l}" bruges men er ikke defineret i LAYER-tabellen`);
  return { ok: !errors.length, errors: [...new Set(errors)], sections, layersUsed: [...layersUsed] };
}
