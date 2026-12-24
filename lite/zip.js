// Lille ZIP-skriver (uden komprimering) – nok til en projektmappe med PDF/SVG/DXF/CSV/JSON. Ren JS, ingen afhængigheder.
const enc = new TextEncoder();
let TABLE = null;
function crcTable() {
  if (TABLE) return TABLE;
  TABLE = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; TABLE[n] = c >>> 0; }
  return TABLE;
}
export function crc32(bytes) {
  const t = crcTable(); let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const toBytes = (d) => (d instanceof Uint8Array ? d : d instanceof ArrayBuffer ? new Uint8Array(d) : enc.encode(String(d ?? "")));
function dosTime(d) {
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2), date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

/** files: [{ name: "mappe/fil.txt", data: string | Uint8Array | ArrayBuffer }] → Uint8Array (ZIP). Navne gemmes som UTF-8. */
export function makeZip(files, now = new Date()) {
  const { time, date } = dosTime(now), parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name.replace(/^\/+/, "")), data = toBytes(f.data), crc = f.pack ? f.crc : crc32(data), full = f.pack ? f.size : data.length, how = f.pack ? 8 : 0;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, how, true);
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, full, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, how, true);
    c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, full, true);
    c.setUint16(28, name.length, true); c.setUint16(30, 0, true); c.setUint16(32, 0, true); c.setUint16(34, 0, true); c.setUint16(36, 0, true); c.setUint32(38, 0, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)], out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

/** Pak store filer sammen først (når browseren kan): files → files til makeZip. */
export async function packFiles(files) {
  if (typeof CompressionStream === "undefined") return files;
  return Promise.all(files.map(async (f) => { const raw = toBytes(f.data); if (raw.length < 2000) return f; try { const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer()); return { name: f.name, data: z, pack: true, crc: crc32(raw), size: raw.length }; } catch { return f; } }));
}

/** Læs navnene i en ZIP (til test). */
export function zipNames(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), names = [];
  let o = 0; const dec = new TextDecoder();
  while (o + 30 <= bytes.length && dv.getUint32(o, true) === 0x04034b50) {
    const n = dv.getUint16(o + 26, true), sz = dv.getUint32(o + 18, true), x = dv.getUint16(o + 28, true);
    names.push(dec.decode(bytes.subarray(o + 30, o + 30 + n))); o += 30 + n + x + sz;
  }
  return names;
}
