// Rummene indefra: loftlister, spots og en samlet overkant på væggene, så huset også er færdigt, når taget er slået fra. Pynt følger rummets type og står ikke på tegningerne.
import { samler } from "./cad-detaljer.js";

/** Hvor sidder der spots i et rum? Jævnt fordelt, højst 1,5 m imellem og aldrig tæt på en væg. b = { x0, y0, x1, y1 } i mm. Ren funktion. */
export function spotPladser(b, { mellem = 1500, max = 12 } = {}) {
  const w = b.x1 - b.x0, d = b.y1 - b.y0; if (!(w > 600 && d > 600)) return []; let nx = Math.max(1, Math.round(w / mellem)), ny = Math.max(1, Math.round(d / mellem)); while (nx * ny > max) { if (nx >= ny) nx--; else ny--; }
  const ud = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) ud.push([b.x0 + (w * (i + 0.5)) / nx, b.y0 + (d * (j + 0.5)) / ny]); return ud;
}
/** Skal rummet have spots? Vådrum, bryggers, entré, gang og køkken. */
export const harSpots = (type, navn = "") => ["vaad", "brygg", "gang"].includes(type) || /køkken|kitchen/i.test(navn);

/** Lister og spots under loftet. rum = [{ navn, type, b, skins }] (skins fra wallSkins), H0 = loftets højde i mm. faldAf(r) = hvor meget rummets eget loft hænger ned (Troldtekt, lameller), så lister og spots følger med. */
export function loftDele(THREE, rum, H0, mat, faldAf = () => 0) {
  const K = samler(THREE), hvid = mat(0xf6f4ef, { roughness: 0.6 }), ring = mat(0xe9e9e6, { roughness: 0.35 }), lys = mat(0xfff6e4, { roughness: 1, emissive: 0xffe9c4, emissiveIntensity: 2.2 }), M = new THREE.Matrix4(), R = new THREE.Matrix4(), g = new THREE.Group();
  for (const r of rum) { const H = H0 - faldAf(r);
    for (const k of r.skins) {
      if (k.z1 < H0 - 30) continue; const L = k.b - k.a, c = (k.a + k.b) / 2; let x, y, n;
      if (k.side === "skraa") { x = k.p[0] + k.u[0] * c; y = k.p[1] + k.u[1] * c; n = k.n; } else { n = { n: [0, -1], s: [0, 1], e: [-1, 0], w: [1, 0] }[k.side]; x = k.side === "e" || k.side === "w" ? k.fast : c; y = k.side === "e" || k.side === "w" ? c : k.fast; }
      // lokalt: x langs væggen, y op, z ind i rummet
      R.makeBasis(new THREE.Vector3(-n[1], 0, -n[0]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(n[0], 0, -n[1])); M.copy(R).setPosition(x, H, -y);
      K.kasse(M, L, 58, 16, hvid, 0, -29, 8, { kast: false }); K.kasse(M, L, 20, 40, hvid, 0, -10, 20, { kast: false });
    }
    if (harSpots(r.type, r.navn)) for (const [x, y] of spotPladser(r.b)) { M.makeTranslation(x, H, -y); K.cyl(M, 46, 6, ring, 0, -7, 0, { n: 28, kast: false }); K.cyl(M, 34, 3, lys, 0, -10.5, 0, { n: 24, kast: false }); }
  }
  for (const o of K.meshes()) { o.userData.deco = true; g.add(o); } return g;
}

/** Forlæng en væg i hver ende, hvor en anden vægs ende møder den, så hjørnet er helt udfyldt. Returnerer [start, slut] i mm. Ren funktion. */
export function hjoerneUd(walls, w, tol = 30) {
  return [[w.x1, w.y1], [w.x2, w.y2]].map((p) => { let ud = 0; const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1; for (const q of walls) { if (q === w || (q.z0 || 0) !== (w.z0 || 0)) continue; const l = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) || 1; if (Math.abs(((w.x2 - w.x1) * (q.x2 - q.x1) + (w.y2 - w.y1) * (q.y2 - q.y1)) / (L * l)) > 0.05) continue; for (const e of [[q.x1, q.y1], [q.x2, q.y2]]) if (Math.hypot(e[0] - p[0], e[1] - p[1]) < tol) ud = Math.max(ud, (q.thickness || 108) / 2); } return ud; });
}
/** Overkanten af alle vægge i én farve uden samlinger. Skjult af loft og tag, men gør huset helt, når man kigger ned i det. */
export function vaegkrone(THREE, walls, H, mt) {
  const P = [];
  for (const w of walls) {
    const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (L < 1) continue; const u = [(w.x2 - w.x1) / L, (w.y2 - w.y1) / L], t = (w.thickness || (w.type === "int" ? 108 : 300)) / 2, [a, b] = hjoerneUd(walls, w), z = (w.z0 || 0) + (w.h || H) + 3;
    const p = (s, k) => [w.x1 + u[0] * s - u[1] * k, z, -(w.y1 + u[1] * s + u[0] * k)], A = p(-a, -t), B = p(L + b, -t), C = p(L + b, t), D = p(-a, t); P.push(...A, ...B, ...C, ...A, ...C, ...D);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); const o = new THREE.Mesh(g, mt); o.receiveShadow = true; o.userData.udenStreg = true; return o;
}
