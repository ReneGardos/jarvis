// SUCCESS MARKETING: logoet. Et S foldet af ét guldbånd, hvis øverste ende bliver til en stigende pil.
// Ringen har 15 punkter, ét for hver medarbejder; de lyser, når medarbejderen arbejder. Rene funktioner uden DOM.
const poly = (pts) => "M" + pts.map((p) => p.join(",")).join("L") + "Z";
const grad = (id, [x1, y1, x2, y2], stops) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}"${a === undefined ? "" : ` stop-opacity="${a}"`}/>`).join("")}</linearGradient>`;

/** Ét bånd fra venstre (x1,y1) til højre (x2,y2), t højt, delt på langs i en lys og en mørk facet. */
const band = (x1, y1, x2, y2, t, top, low) => `<path d="${poly([[x1, y1], [x2, y2], [x2, y2 + t / 2], [x1, y1 + t / 2]])}" fill="${top}"/><path d="${poly([[x1, y1 + t / 2], [x2, y2 + t / 2], [x2, y2 + t], [x1, y1 + t]])}" fill="${low}"/>`;

/** Selve symbolet i et felt på 100 × 100. id skal være unikt på siden (farveforløbene deles ellers). */
export function mark(id) {
  const u = (n) => `url(#${id}${n})`;
  return `<defs>
    ${grad(`${id}a`, [18, 40, 72, 20], [[0, "#c79a2b"], [0.45, "#ecca62"], [1, "#fff1bd"]])}${grad(`${id}b`, [18, 48, 72, 28], [[0, "#8f6a17"], [0.5, "#c69a2c"], [1, "#e6c35a"]])}
    ${grad(`${id}c`, [18, 38, 82, 66], [[0, "#4a370b"], [0.3, "#8a6a1c"], [0.7, "#745713"], [1, "#33260a"]])}${grad(`${id}d`, [18, 46, 82, 74], [[0, "#33260a"], [0.4, "#5f4812"], [1, "#241b07"]])}
    ${grad(`${id}e`, [82, 60, 18, 84], [[0, "#c79a2b"], [0.4, "#ecca62"], [1, "#fff1bd"]])}${grad(`${id}f`, [82, 68, 18, 92], [[0, "#8f6a17"], [0.5, "#c69a2c"], [1, "#e6c35a"]])}
    ${grad(`${id}g`, [62, 26, 92, 6], [[0, "#f0d06a"], [1, "#fffbe6"]])}${grad(`${id}h`, [62, 40, 92, 10], [[0, "#a67c1e"], [1, "#ecca62"]])}</defs>
    <g class="mk-l2">${band(18, 35, 82, 58, 17, u("c"), u("d"))}</g>
    <g class="mk-l1"><path d="${poly([[18, 35], [61.4, 19.45], [64.4, 26.9], [18, 43.5]])}" fill="${u("a")}"/><path d="${poly([[18, 43.5], [64.1, 27], [66.9, 34.5], [18, 52]])}" fill="${u("b")}"/><path d="${poly([[64, 6.5], [92, 16.7], [64, 26.9]])}" transform="rotate(-20 64 26.7)" fill="${u("g")}"/><path d="${poly([[64, 26.9], [92, 16.7], [64, 47]])}" transform="rotate(-20 64 26.7)" fill="${u("h")}"/></g>
    <g class="mk-l3">${band(18, 81, 82, 58, 17, u("e"), u("f"))}</g>
    <path d="M18,35L61.4,19.450M82,58L18,81" stroke="#fffbe6" stroke-width=".8" fill="none" opacity=".9"/>`;
}

/** Ringen: 15 punkter og buerne imellem. on = numrene på dem, der arbejder. */
export function ring(on = [], r = 56) {
  const p = (deg, q = r) => { const a = (deg - 90) * Math.PI / 180; return `${(70 + q * Math.cos(a)).toFixed(2)},${(70 + q * Math.sin(a)).toFixed(2)}`; };
  let h = "";
  for (let k = 0; k < 15; k++) {
    const lit = on.includes(k), [x, y] = p(k * 24).split(",");
    h += `<path d="M${p(k * 24 + 5)}A${r},${r} 0 0 1 ${p(k * 24 + 19)}" fill="none" stroke="#b8962e" stroke-width="1" opacity=".6"/><circle class="${lit ? "on" : ""}" cx="${x}" cy="${y}" r="${lit ? 3.4 : 2.2}" fill="${lit ? "#fff3c4" : "#d4af37"}"/>`;
  }
  return `<g class="mk-ring">${h}</g>`;
}

/** Små størrelser får kun symbolet, større får ringen med. */
export function logo(size = 40, id = "mk", { on = [], full = size >= 56, live = false } = {}) {
  const inner = full ? `${ring(on)}<g transform="translate(70 70) scale(.82) translate(-54 -53)">${mark(id)}</g>` : mark(id);
  return `<svg class="mk-logo${live ? " live" : ""}" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${full ? "0 0 140 140" : "12 4 86 98"}" role="img" aria-label="SUCCESS MARKETING">${inner}</svg>`;
}
