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
