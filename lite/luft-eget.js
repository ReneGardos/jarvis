// Eget luftfoto uden nøgle: man tager et skærmbillede af et kort, lægger det oven på satellitfotoet, og så får det satellitfotoets
// placering og målestok. o = { x, y, k, w, h }: billedets øverste venstre hjørne og størrelse pr. billedpunkt, i fotoets pixels.
/** Læg billedet midt i det, man ser. midt = [x, y] og bred i fotoets pixels. */
export const laegMidt = (w, h, midt, bred) => { const k = bred / w; return { w, h, k, x: midt[0] - bred / 2, y: midt[1] - (h * k) / 2 }; };
export const flytEget = (o, dx, dy) => ({ ...o, x: o.x + dx, y: o.y + dy });
/** Større eller mindre om punktet p, som bliver stående. Målet holdes mellem 4 % og 20 gange fotoets bredde S. */
export const zoomEget = (o, f, p, S) => { const k = Math.max((S * 0.04) / o.w, Math.min((S * 20) / o.w, o.k * f)), g = k / o.k; return { ...o, k, x: p[0] + (o.x - p[0]) * g, y: p[1] + (o.y - p[1]) * g }; };
/** Saml de to til ét foto med satellitfotoets hjørner. Giver samme form som serverens svar. */
export function samlFoto(bund, billede, o, air, S, ud = 1600) {
  const c = document.createElement("canvas"); c.width = c.height = ud; const g = c.getContext("2d"), q = ud / S; g.imageSmoothingQuality = "high";
  g.drawImage(bund, 0, 0, ud, ud); g.drawImage(billede, o.x * q, o.y * q, o.w * o.k * q, o.h * o.k * q);
  return { bbox: [...air.bbox], size: ud, m_pr_px: (air.bbox[2] - air.bbox[0]) / ud, data: c.toDataURL("image/jpeg", 0.9), kilde: "Luftfoto: dit eget billede, lagt på i hånden", skarp: true, eget: true };
}
