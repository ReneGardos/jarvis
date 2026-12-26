// Solens position (NOAA-tilnærmelse, ±0,5°) og retning i husets koordinater – til solstudie og skygger i 3D.
// Rene funktioner. Tid er dansk lokaltid (vintertid UTC+1, sommertid UTC+2 fra sidste søndag i marts til sidste søndag i oktober).

const rad = Math.PI / 180;
const lastSunday = (y, mo) => { const d = new Date(Date.UTC(y, mo + 1, 0)); return d.getUTCDate() - d.getUTCDay(); };
/** Er det dansk sommertid på dagen (måned 0-11)? */
export function isDST(year, month, day) {
  if (month < 2 || month > 9) return false; if (month > 2 && month < 9) return true;
  return month === 2 ? day >= lastSunday(year, 2) : day < lastSunday(year, 9);
}
/** Dag i året (1-365) → [måned 0-11, dag]. */
export function dateOfDay(n, year = 2026) { const d = new Date(Date.UTC(year, 0, n)); return [d.getUTCMonth(), d.getUTCDate()]; }
export const dayOfYear = (month, day, year = 2026) => Math.round((Date.UTC(year, month, day) - Date.UTC(year, 0, 0)) / 864e5);

/** Solhøjde og azimut (grader, azimut fra nord med uret) for dag n, lokal klokketid hour, bredde lat og længde lon. */
export function sunPosition({ n, hour, lat = 56, lon = 9.5, year = 2026 }) {
  const [mo, da] = dateOfDay(n, year), utc = hour - (isDST(year, mo, da) ? 2 : 1);
  const g = ((2 * Math.PI) / 365) * (n - 1 + (utc - 12) / 24);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const tst = utc * 60 + eqt + 4 * lon, ha = (tst / 4 - 180) * rad, phi = lat * rad;
  const cosZ = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha), zen = Math.acos(Math.max(-1, Math.min(1, cosZ)));
  let az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) / rad + 180;
  az = ((az % 360) + 360) % 360;
  return { alt: 90 - zen / rad, az };
}

/** Bredde/længde ud fra UTM32-koordinater (m). God nok til solberegning (±0,1°). */
export function latLonOfUtm(e, nth) {
  const lat = nth / 111132.95 + 0.0 * e, lon = 9 + (e - 500000) / (111320 * Math.cos(lat * rad));
  return { lat, lon };
}

/** Nord i modellens koordinater (enhedsvektor i plan). Modellen er drejet -theta i forhold til UTM. */
export const northOf = (m) => { const t = m?.site?.frame?.theta || 0; return [Math.sin(t), Math.cos(t)]; };

/** Retning mod solen i modellen: [x, y, z-op]. */
export function sunDir(alt, az, north = [0, 1]) {
  const [nx, ny] = north, ex = ny, ey = -nx, a = az * rad, h = Math.cos(alt * rad);
  return [h * (Math.sin(a) * ex + Math.cos(a) * nx), h * (Math.sin(a) * ey + Math.cos(a) * ny), Math.sin(alt * rad)];
}

/** Kompasretning i ord. */
export const compass = (az) => ["N", "NØ", "Ø", "SØ", "S", "SV", "V", "NV"][Math.round(az / 45) % 8];

// ---------------- Soltimer: skygge fra huset, udhuse og hæk ----------------
/** Højdekort (mm) over planen: højeste flade i hver celle. tris = [[x,y,z],[x,y,z],[x,y,z]] i model-mm. */
export function rasterHeights(tris, box, cell = 250) {
  const nx = Math.max(1, Math.ceil((box.x1 - box.x0) / cell)), ny = Math.max(1, Math.ceil((box.y1 - box.y0) / cell)), h = new Float32Array(nx * ny).fill(-1e9); // tom celle = intet der skygger
  let max = -1e9;
  for (const [a, b, c] of tris) {
    const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0], c[0]) - box.x0) / cell)), i1 = Math.min(nx - 1, Math.floor((Math.max(a[0], b[0], c[0]) - box.x0) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1], c[1]) - box.y0) / cell)), j1 = Math.min(ny - 1, Math.floor((Math.max(a[1], b[1], c[1]) - box.y0) / cell));
    const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    const zTop = Math.max(a[2], b[2], c[2]);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = box.x0 + (i + 0.5) * cell, py = box.y0 + (j + 0.5) * cell;
      let z;
      if (Math.abs(d) < 1e-6) { // lodret flade (væg): dækker cellen hvis linjen går gennem den
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || Math.hypot(c[0] - a[0], c[1] - a[1]); if (!L) continue;
        const [p, q] = Math.hypot(b[0] - a[0], b[1] - a[1]) > 1 ? [a, b] : [a, c], dx = q[0] - p[0], dy = q[1] - p[1], L2 = dx * dx + dy * dy, t = Math.max(0, Math.min(1, ((px - p[0]) * dx + (py - p[1]) * dy) / L2));
        if (Math.hypot(px - p[0] - t * dx, py - p[1] - t * dy) > cell * 0.71) continue; z = zTop;
      } else {
        const l1 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / d, l2 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / d, l3 = 1 - l1 - l2;
        if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue; z = l1 * a[2] + l2 * b[2] + l3 * c[2];
      }
      const k = j * nx + i; if (z > h[k]) { h[k] = z; if (z > max) max = z; }
    }
  }
  return { nx, ny, cell, x0: box.x0, y0: box.y0, h, max };
}
const hAt = (hf, x, y) => { const i = Math.floor((x - hf.x0) / hf.cell), j = Math.floor((y - hf.y0) / hf.cell); return i < 0 || j < 0 || i >= hf.nx || j >= hf.ny ? null : hf.h[j * hf.nx + i]; };
/** Ligger punktet (x,y,z) i skygge for solretningen d = [dx,dy,dz]? Går mod solen gennem højdekortet. */
export function inShadow(hf, x, y, z, d) {
  const hor = Math.hypot(d[0], d[1]); if (d[2] <= 0) return true; if (hor < 1e-6) return false;
  const ux = d[0] / hor, uy = d[1] / hor, rise = d[2] / hor, step = hf.cell * 0.7;
  for (let t = step; ; t += step) {
    const zr = z + t * rise; if (zr > hf.max) return false;
    const hh = hAt(hf, x + ux * t, y + uy * t); if (hh == null) return false;
    if (hh > zr) return true;
  }
}
/** Timer med direkte sol for hvert punkt på dag n (hvert kvarter). pts = [[x,y,z]]. */
export function sunHours(hf, pts, { n, lat = 56, lon = 9.5, north = [0, 1], step = 0.25, mindst = 1 } = {}) {
  const dirs = [];
  for (let h = 0; h < 24; h += step) { const p = sunPosition({ n, hour: h + step / 2, lat, lon }); if (p.alt > mindst) dirs.push(sunDir(p.alt, p.az, north)); }
  return { hours: pts.map(([x, y, z]) => dirs.reduce((s, d) => s + (inShadow(hf, x, y, z, d) ? 0 : step), 0)), dayLength: dirs.length * step };
}
