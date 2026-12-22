// Installationer: el-plan (stik, lampeudtag, afbrydere, faste tilslutninger, grupper og tavle) og ventilation (luftmængder
// efter BR18's niveauer, anlægstype efter byggeår, indblæsning/udsugning). Vejledende projektforslag – el skal udføres af
// autoriseret elinstallatør og ventilation dimensioneres endeligt af en VVS-/ventilationsmontør. Rene funktioner.

const K = (n) => String(n || "").toLowerCase();
const kind = (n) => (/alrum/.test(K(n)) ? "alrum" : /^køkken|^koekken/.test(K(n)) ? "koekken" : /stue|ophold|spise/.test(K(n)) ? "stue" : /sove/.test(K(n)) ? "sove" : /værelse|vaerelse|kontor/.test(K(n)) ? "vaer" : /bad/.test(K(n)) ? "bad" : /toilet|wc/.test(K(n)) ? "toilet" : /bryggers|vask|teknik/.test(K(n)) ? "bryggers" : /entr|gang|fordeling/.test(K(n)) ? "gang" : "andet");
const roomsOf = (m) => { const rs = (m.meta?.rum || []).map((r) => ({ ...r, kind: kind(r.name), w: r.bbox.x1 - r.bbox.x0, d: r.bbox.y1 - r.bbox.y0 })), harK = rs.some((r) => r.kind === "koekken");
  return harK ? rs.map((r) => (r.kind === "alrum" ? { ...r, kind: "stue" } : r)) : rs; }; // særskilt køkken ⇒ alrummet er opholdsstue

/** El-plan. Returnerer { rum:[{navn, stik, lamper, afbrydere, faste[]}], punkter:[{type,x,y}], grupper:[{navn, sikring}], tavle:{x,y,rum}, total }. */
export function elPlan(m) {
  const rooms = roomsOf(m), punkter = [], rum = [], grupper = [];
  const perim = (r, n, inset = 160) => { // n punkter jævnt fordelt langs rummets vægge
    const x0 = r.bbox.x0 + inset, x1 = r.bbox.x1 - inset, y0 = r.bbox.y0 + inset, y1 = r.bbox.y1 - inset, W = x1 - x0, D = y1 - y0, P = 2 * (W + D), out = [];
    for (let i = 0; i < n; i++) { let t = ((i + 0.5) / n) * P; if (t < W) out.push([x0 + t, y0]); else if ((t -= W) < D) out.push([x1, y0 + t]); else if ((t -= D) < W) out.push([x1 - t, y1]); else out.push([x0, y1 - (t - W)]); }
    return out;
  };
  for (const r of rooms) {
    const A = r.areal, k = r.kind; let stik, lamper, faste = [];
    if (k === "stue") { stik = Math.max(4, Math.ceil(A / 4)); lamper = Math.max(1, Math.round(A / 14)); }
    else if (k === "alrum") { stik = Math.max(8, Math.ceil(A / 4) + 4); lamper = Math.max(2, Math.round(A / 12)); faste = ["Komfur/kogeplade (400 V)", "Ovn", "Opvaskemaskine", "Køl/frys", "Emhætte"]; }
    else if (k === "koekken") { stik = 6; lamper = Math.max(1, Math.round(A / 8)); faste = ["Komfur/kogeplade (400 V)", "Ovn", "Opvaskemaskine", "Køl/frys", "Emhætte"]; }
    else if (k === "sove") { stik = 4; lamper = 1; } else if (k === "vaer") { stik = Math.max(3, Math.ceil(A / 3.5)); lamper = 1; }
    else if (k === "bad") { stik = 1; lamper = Math.max(1, Math.round(A / 5)); faste = ["Gulvvarme-termostat/ventilator"]; }
    else if (k === "toilet") { stik = 1; lamper = 1; } else if (k === "bryggers") { stik = 3; lamper = 1; faste = ["Vaskemaskine", "Tørretumbler"]; }
    else { stik = Math.max(1, Math.round(A / 8)); lamper = Math.max(1, Math.round(A / 7)); }
    const afbrydere = Math.max(1, Math.min(3, lamper + (k === "stue" || k === "alrum" || k === "gang" ? 1 : 0)));
    rum.push({ navn: r.name, areal: A, stik, lamper, afbrydere, faste });
    for (const [x, y] of perim(r, stik)) punkter.push({ type: "stik", x, y });
    const nx = Math.ceil(Math.sqrt(lamper * (r.w / Math.max(1, r.d)))), ny = Math.ceil(lamper / Math.max(1, nx));
    for (let i = 0; i < lamper; i++) punkter.push({ type: "lampe", x: r.bbox.x0 + (r.w * ((i % nx) + 0.5)) / nx, y: r.bbox.y0 + (r.d * (Math.floor(i / nx) + 0.5)) / ny });
    punkter.push({ type: "afbryder", x: r.bbox.x0 + 260, y: r.bbox.y0 + 260 });
  }
  const tot = { stik: rum.reduce((q, r) => q + r.stik, 0), lamper: rum.reduce((q, r) => q + r.lamper, 0), afbrydere: rum.reduce((q, r) => q + r.afbrydere, 0) };
  const faste = rum.flatMap((r) => r.faste.filter((f) => !/termostat/i.test(f)));
  const nStik = Math.max(2, Math.ceil(tot.stik / 12)), nLys = Math.max(1, Math.ceil(tot.lamper / 12));
  for (let i = 0; i < nLys; i++) grupper.push({ navn: `Lys ${i + 1}`, sikring: "10 A" });
  for (let i = 0; i < nStik; i++) grupper.push({ navn: `Stikkontakter ${i + 1}`, sikring: "13 A" });
  for (const f of faste) grupper.push({ navn: f, sikring: /400/.test(f) ? "3×16 A" : /ovn|vask|tumbler|opvask/i.test(f) ? "13 A (egen gruppe)" : "10 A" });
  const tr = rooms.find((r) => r.kind === "bryggers") || rooms.find((r) => r.kind === "gang") || rooms[0];
  const tavle = tr ? { x: tr.bbox.x0 + 300, y: tr.bbox.y1 - 300, rum: tr.name } : null;
  if (tavle) punkter.push({ type: "tavle", x: tavle.x, y: tavle.y });
  return { rum, punkter, grupper, tavle, total: { ...tot, grupper: grupper.length, hpfi: grupper.length > 12 ? 2 : 1 } };
}

const UDSUG = { koekken: 20, alrum: 20, bad: 15, toilet: 10, bryggers: 10 };
/** Ventilation. year = byggeår. Returnerer { areal, grund_ls, udsug_ls, krav_ls, system, begrundelse, punkter, kanal_m, aggregat }. */
export function ventPlan(m, { year = 1975 } = {}) {
  const rooms = roomsOf(m), areal = Math.round(rooms.reduce((q, r) => q + r.areal, 0) * 10) / 10, grund = Math.round(areal * 0.3 * 10) / 10;
  const ud = rooms.filter((r) => UDSUG[r.kind]).map((r) => ({ type: "udsug", navn: r.name, ls: UDSUG[r.kind], x: (r.bbox.x0 + r.bbox.x1) / 2, y: (r.bbox.y0 + r.bbox.y1) / 2 }));
  const udsug = ud.reduce((q, p) => q + p.ls, 0), krav = Math.max(grund, udsug);
  const op = rooms.filter((r) => ["stue", "sove", "vaer"].includes(r.kind) || (r.kind === "alrum" && r.areal > 25)), opA = op.reduce((q, r) => q + r.areal, 0) || 1;
  const ind = op.map((r) => ({ type: "indbl", navn: r.name, ls: Math.round((krav * r.areal) / opA), x: r.bbox.x0 + (r.bbox.x1 - r.bbox.x0) * 0.5, y: r.bbox.y0 + (r.bbox.y1 - r.bbox.y0) * 0.3 }));
  // udsugningen skaleres op, så den balancerer med kravet
  const f = udsug ? krav / udsug : 1; for (const p of ud) p.ls = Math.round(p.ls * f);
  const system = year >= 2010 ? "Balanceret ventilation med varmegenvinding" : year >= 1980 ? "Mekanisk udsugning med friskluftventiler" : "Naturlig ventilation (aftrækskanaler og friskluftventiler)";
  const begrundelse = year >= 2010 ? "Huse fra 2010 og frem er normalt født med balanceret ventilation med varmegenvinding." : `Huse fra ${year} har typisk ${year >= 1980 ? "udsugning i køkken og bad" : "naturligt aftræk"}. Ved en større renovering anbefales balanceret ventilation med varmegenvinding (genvinder 80-90 % af varmen).`;
  const tr = rooms.find((r) => r.kind === "bryggers") || rooms.find((r) => r.kind === "gang") || rooms[0];
  const aggregat = tr ? { x: tr.bbox.x1 - 400, y: tr.bbox.y1 - 400, rum: tr.name } : null;
  const pts = [...ud, ...ind], kanal = aggregat ? Math.round((pts.reduce((q, p) => q + Math.abs(p.x - aggregat.x) + Math.abs(p.y - aggregat.y), 0) / 1000) * 0.7 + 6) : 0;
  return { areal, grund_ls: grund, udsug_ls: udsug, krav_ls: Math.round(krav * 10) / 10, m3h: Math.round(krav * 3.6), system, begrundelse, punkter: pts, kanal_m: kanal, aggregat };
}

/** Installationsplan som SVG: vægge, rumnavne, el-symboler og ventilationspunkter. lag: { el, vent }. */
export function installSVG(m, el, vent, { lag = { el: true, vent: true }, title = "Installationer" } = {}) {
  const ws = m.walls || [], xs = ws.flatMap((w) => [w.x1, w.x2]), ys = ws.flatMap((w) => [w.y1, w.y2]); if (!xs.length) return "";
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), pad = 1400, W = x1 - x0 + 2 * pad, H = y1 - y0 + 2 * pad + 1300, X = (x) => x - x0 + pad, Y = (y) => y1 - y + pad + 700, fs = Math.max(200, Math.round(W / 60));
  const walls = ws.map((w) => `<line x1="${X(w.x1)}" y1="${Y(w.y1)}" x2="${X(w.x2)}" y2="${Y(w.y2)}" stroke="${w.type === "int" ? "#8a8a8a" : "#333"}" stroke-width="${w.thickness || (w.type === "int" ? 100 : 300)}" stroke-linecap="square"/>`).join("");
  const names = (m.meta?.rum || []).map((r) => `<text x="${X((r.bbox.x0 + r.bbox.x1) / 2)}" y="${Y(r.bbox.y1) + fs * 1.5}" font-size="${fs * 0.8}" text-anchor="middle" fill="#666">${r.name}</text>`).join("");
  const S = { stik: (x, y) => `<path d="M${x - 110} ${y} a110 110 0 0 1 220 0 Z" fill="#fff" stroke="#111" stroke-width="22"/><line x1="${x}" y1="${y - 110}" x2="${x}" y2="${y - 210}" stroke="#111" stroke-width="22"/>`,
    lampe: (x, y) => `<circle cx="${x}" cy="${y}" r="130" fill="#fff8d6" stroke="#111" stroke-width="22"/><path d="M${x - 92} ${y - 92} L${x + 92} ${y + 92} M${x + 92} ${y - 92} L${x - 92} ${y + 92}" stroke="#111" stroke-width="22"/>`,
    afbryder: (x, y) => `<circle cx="${x}" cy="${y}" r="70" fill="#111"/><line x1="${x}" y1="${y}" x2="${x + 190}" y2="${y - 190}" stroke="#111" stroke-width="22"/>`,
    tavle: (x, y) => `<rect x="${x - 220}" y="${y - 140}" width="440" height="280" fill="#111"/><text x="${x}" y="${y + 60}" font-size="170" fill="#fff" text-anchor="middle" font-weight="700">EL</text>` };
  const elS = lag.el && el ? el.punkter.map((p) => S[p.type]?.(Math.round(X(p.x)), Math.round(Y(p.y))) || "").join("") : "";
  const vS = lag.vent && vent ? vent.punkter.map((p) => { const c = p.type === "udsug" ? "#c0392b" : "#1d6fd6", x = Math.round(X(p.x)), y = Math.round(Y(p.y)); return `${vent.aggregat ? `<path d="M${X(vent.aggregat.x)} ${Y(vent.aggregat.y)} H${x} V${y}" fill="none" stroke="${c}" stroke-width="26" stroke-dasharray="120 90" opacity=".55"/>` : ""}<circle cx="${x}" cy="${y}" r="170" fill="#fff" stroke="${c}" stroke-width="34"/><path d="M${x - 90} ${y} H${x + 90} ${p.type === "udsug" ? "" : `M${x} ${y - 90} V${y + 90}`}" stroke="${c}" stroke-width="34"/><text x="${x}" y="${y + 170 + fs}" font-size="${fs * 0.75}" fill="${c}" text-anchor="middle" font-weight="600">${p.ls} l/s</text>`; }).join("") + (vent.aggregat ? `<rect x="${X(vent.aggregat.x) - 300}" y="${Y(vent.aggregat.y) - 300}" width="600" height="600" rx="60" fill="#e8f1fb" stroke="#1d6fd6" stroke-width="30"/><text x="${X(vent.aggregat.x)}" y="${Y(vent.aggregat.y) + 60}" font-size="170" text-anchor="middle" fill="#1d6fd6" font-weight="700">VENT</text>` : "") : "";
  const leg = [lag.el && "◐ stikkontakt   ⊗ lampeudtag   ● afbryder   ■ eltavle", lag.vent && "⊕ indblæsning (blå)   ⊖ udsugning (rød)"].filter(Boolean).join("      ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" class="cad-install" font-family="system-ui,-apple-system,Segoe UI,Helvetica,Arial,sans-serif" role="img" aria-label="${title}"><rect width="${W}" height="${H}" fill="#fff"/><text x="${pad * 0.5}" y="${fs * 2}" font-size="${fs * 1.3}" font-weight="700">${title}</text>${walls}${names}${vS}${elS}<text x="${pad * 0.5}" y="${H - 300}" font-size="${fs * 0.8}" fill="#333">${leg}</text></svg>`;
}
