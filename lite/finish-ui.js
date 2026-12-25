// Fanen Indretning: stil, gulve og vægge pr. rum, møblering i rigtige mål, fri plads omkring møblerne og mængder.
// Regnearbejdet ligger i finishes.js; her er kun skærmen. Tegningen her er lys (som en salgsopstilling), så materialerne kan ses.
import * as F from "./finishes.js";
import { CATALOG, symbolSVG } from "./cad-items.js";
import { bounds, doorSwing } from "./cad.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const dk = (v, n = 1) => v.toFixed(n).replace(".", ","), hex = (n) => "#" + n.toString(16).padStart(6, "0");
const CSS = `
.in-h { margin: 0 0 4px; font-size: 19px; } .in-sub { margin: 0 0 12px; font-size: 13.5px; line-height: 1.45; color: var(--muted); }
.in-stil { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; margin: 0 -2px 12px; padding: 2px; } .in-stil::-webkit-scrollbar { display: none; }
.in-stil button { flex: 0 0 150px; text-align: left; padding: 9px 11px; border-radius: 14px; border: 1px solid var(--line); background: var(--panel2); color: var(--text); font: inherit; cursor: pointer; }
.in-stil button b { display: block; font-size: 14px; margin-top: 6px; } .in-stil button small { display: block; color: var(--muted); font-size: 11.5px; line-height: 1.3; white-space: normal; }
.in-stil button[aria-selected="true"] { border-color: var(--accent); background: rgba(64, 224, 255, .12); box-shadow: 0 0 0 1px rgba(64, 224, 255, .25); }
.in-sw { display: flex; height: 22px; border-radius: 6px; overflow: hidden; } .in-sw i { flex: 1; }
.in-acts { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; margin-bottom: 12px; }
.in-acts button { padding: 11px 8px; border-radius: 12px; border: 1px solid var(--line); background: var(--panel2); color: var(--text); font: 650 14px Inter, system-ui, sans-serif; cursor: pointer; }
.in-acts button.pri { background: var(--accent); color: #04121a; border-color: transparent; }
.in-plan { margin: 0 0 6px; padding: 6px; border-radius: 14px; background: #f4f2ed; border: 1px solid var(--line); } .in-plan svg { display: block; width: 100%; height: auto; max-height: 62vh; }
.in-it { fill: #fff; fill-opacity: .92; stroke: #3a3f46; } .in-it .soft { fill: #e3e8ec; }
.in-leg { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12px; color: var(--muted); margin: 0 2px 14px; } .in-leg i { display: inline-block; width: 16px; height: 3px; border-radius: 2px; vertical-align: middle; margin-right: 5px; }
.in-card { border: 1px solid var(--line); border-radius: 16px; padding: 12px; margin-bottom: 12px; background: var(--panel2); } .in-card h4 { margin: 0 0 8px; font-size: 15.5px; }
.in-rum { padding: 10px 0; border-top: 1px solid var(--line); } .in-rum:first-of-type { border-top: 0; padding-top: 0; }
.in-rum header { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; } .in-rum header b { font-size: 14.5px; } .in-rum header span { font-size: 12.5px; color: var(--muted); white-space: nowrap; }
.in-rum .in-sel { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 7px; } .in-rum label { display: block; font-size: 11px; letter-spacing: .05em; text-transform: uppercase; color: var(--muted); }
.in-rum select { width: 100%; margin-top: 3px; padding: 8px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel); color: var(--text); font: inherit; font-size: 13.5px; }
.in-fit { margin: 7px 0 0; font-size: 12.5px; line-height: 1.35; } .in-fit.ok { color: #3ecf8e; } .in-fit.smal { color: #ffb020; } .in-fit.trang { color: #ff6b6b; } .in-fit.tom { color: var(--muted); }
.in-list { margin: 0; padding: 0; list-style: none; font-size: 13.5px; } .in-list li { display: flex; justify-content: space-between; gap: 10px; padding: 7px 0; border-top: 1px solid var(--line); } .in-list li:first-child { border-top: 0; }
.in-list li span { color: var(--muted); text-align: right; white-space: nowrap; } .in-list small { display: block; color: var(--muted); font-size: 12px; }
.in-note { font-size: 12px; color: var(--muted); line-height: 1.45; margin: 8px 0 0; }
.in-say { display: flex; gap: 8px; align-items: center; } .in-say p { flex: 1; margin: 0; font-size: 13px; color: var(--muted); line-height: 1.4; } .in-say button { flex: 0 0 auto; padding: 10px 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--panel); color: var(--text); font: 650 14px Inter, system-ui, sans-serif; cursor: pointer; }
`;
let cssIn = false;

/** Lys plantegning med gulve i rigtigt mål, møbler og de steder, hvor der er smalt. */
export function finishPlan(m, rooms, cl, { w = 720 } = {}) {
  const b = bounds({ walls: m.walls }), pad = 450, vw = b.w + 2 * pad, vh = b.d + 2 * pad, px = vw / w;
  const fl = F.floorsSVG(m, rooms, { px, cls: "in-fl", uid: "inp" });
  const walls = (m.walls || []).map((wl) => {
    const len = Math.hypot(wl.x2 - wl.x1, wl.y2 - wl.y1) || 1, ux = (wl.x2 - wl.x1) / len, uy = (wl.y2 - wl.y1) / len, t = wl.thickness || (wl.type === "int" ? 108 : 300);
    const ops = (wl.openings || []).map((o) => { const a = [wl.x1 + ux * (o.pos - o.width / 2), wl.y1 + uy * (o.pos - o.width / 2)], e = [wl.x1 + ux * (o.pos + o.width / 2), wl.y1 + uy * (o.pos + o.width / 2)];
      return `<line x1="${a[0]}" y1="${-a[1]}" x2="${e[0]}" y2="${-e[1]}" stroke="#f4f2ed" stroke-width="${t + 20}"/>${o.type === "door" ? `${o.open || o.style === "garage" ? "" : doorSwing(o, a, e, { ux, uy, nx: -uy, ny: ux }).map((g) => `<polyline points="${g.map((p) => `${p[0].toFixed(0)},${(-p[1]).toFixed(0)}`).join(" ")}" fill="none" stroke="#6b7078" stroke-width="${px}"/>`).join("")}` : `<line x1="${a[0]}" y1="${-a[1]}" x2="${e[0]}" y2="${-e[1]}" stroke="#4d9bd6" stroke-width="${Math.max(px * 2, 50)}"/>`}`; }).join("");
    return `<line x1="${wl.x1}" y1="${-wl.y1}" x2="${wl.x2}" y2="${-wl.y2}" stroke="#23262b" stroke-width="${t}" stroke-linecap="square"/>${ops}`;
  }).join("");
  const items = (m.items || []).filter((t) => CATALOG[t.type]).sort((a, c) => (a.type === "taeppe" ? -1 : 0) - (c.type === "taeppe" ? -1 : 0)).map((t) => symbolSVG(t, { sw: px * 1.1, cls: "in-it" })).join("");
  const fs = 12.5 * px, names = rooms.map((r) => { const cx = (r.bbox.x0 + r.bbox.x1) / 2, cy = -(r.bbox.y0 + r.bbox.y1) / 2, rw = r.bbox.x1 - r.bbox.x0, small = rw < esc(r.name).length * fs * 0.62;
    const f1 = small ? fs * 0.8 : fs; return `<g font-family="Inter, system-ui, sans-serif" text-anchor="middle" paint-order="stroke" stroke="#f4f2ed" stroke-width="${f1 * 0.28}" stroke-opacity=".85"><text x="${cx}" y="${cy}" font-size="${f1}" font-weight="700" fill="#1b1d21">${esc(r.name)}</text><text x="${cx}" y="${cy + f1 * 1.15}" font-size="${f1 * 0.82}" fill="#3d4148">${dk((r.bbox.x1 - r.bbox.x0) / 1000, 2)} × ${dk((r.bbox.y1 - r.bbox.y0) / 1000, 2)} m</text></g>`; }).join("");
  return `<svg viewBox="${b.minX - pad} ${-(b.maxY + pad)} ${vw} ${vh}" role="img" aria-label="Plantegning med gulve, møbler og fri plads">${fl.defs}${fl.rects}${items}${walls}${names}${F.clearanceSVG(cl, { px })}</svg>`;
}

/** Tegn fanen. api: { setModel, refresh, setPane, toast, talk, walk } */
export function renderIndret(host, m, api) {
  if (!host) return;
  if (!cssIn) { cssIn = true; const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st); }
  if (!m?.walls?.length) { host.innerHTML = `<div class="empty">Tegn eller hent et hus først – så kan det indrettes.</div>`; return; }
  const rooms = F.roomsOf(m), cl = F.clearances(m, rooms), fit = F.roomFit(m, rooms, cl), stil = F.stilOf(m), list = F.materialList(m, rooms), bad = cl.filter((c) => c.status !== "ok");
  const opt = (table, cur) => Object.entries(table).map(([k, v]) => `<option value="${k}"${k === cur ? " selected" : ""}>${esc(v.navn)}</option>`).join("");
  const moebler = (m.items || []).filter((t) => t.type !== "trappe").length;
  host.innerHTML = `
    <h3 class="in-h">Indretning</h3>
    <p class="in-sub">Vælg stil, gulve og vægge, og sæt møbler ind i rigtige mål. Tegningen viser, hvor der er god plads, og hvor det bliver trangt. Det samme ses i 3D.</p>
    <div class="in-stil" role="tablist" aria-label="Stil">${Object.entries(F.STILE).map(([k, s]) => `<button type="button" role="tab" data-stil="${k}" aria-selected="${k === stil}"><span class="in-sw">${[F.GULVE[s.gulv.bo].farve, s.pal.trae, s.pal.stof, F.GULVE[s.gulv.vaad].farve, F.VAEGGE[s.vaeg.bo].farve].map((c) => `<i style="background:${hex(c)}"></i>`).join("")}</span><b>${esc(s.navn)}</b><small>${esc(s.tekst)}</small></button>`).join("")}</div>
    <div class="in-acts"><button type="button" class="pri" data-a="indret">${moebler ? "Indret om i denne stil" : "Indret hele huset"}</button><button type="button" data-a="3d">Se det i 3D</button><button type="button" data-a="walk">Gå rundt og mål</button><button type="button" data-a="ryd"${moebler ? "" : " disabled"}>Ryd møblerne</button></div>
    <figure class="in-plan">${finishPlan(m, rooms, cl)}</figure>
    <div class="in-leg"><span><i style="background:#ff5d5d"></i>Trangt</span><span><i style="background:#ffb020"></i>Smalt</span><span>Gulvene er tegnet i rigtigt mål – zoom ind på planen for at se brædder og klinker.</span></div>
    <div class="in-card"><h4>Plads omkring møblerne</h4>${!moebler ? `<p class="in-note" style="margin:0">Der står ingen møbler endnu. Tryk "Indret hele huset" – eller sæt dem selv ind under Plan.</p>` : bad.length ? `<ul class="in-list">${bad.slice(0, 8).map((c) => `<li><div><b>${esc(c.rum)}</b>: ${esc(c.ting.toLowerCase())} mod ${esc(c.mod)}<small>${c.hvorfor && c.hvorfor !== "gennemgang" ? esc(c.hvorfor) + " – " : ""}sigt efter mindst ${F.cm(c.krav)}</small></div><span style="color:${c.status === "trang" ? "#ff6b6b" : "#ffb020"}"><b>${F.cm(c.mm)}</b></span></li>`).join("")}</ul>` : `<p class="in-fit ok" style="margin:0">Der er god plads omkring alle møbler.</p>`}
      <p class="in-note">Målene er almindelige tommelfingerregler for indretning (fx 80 cm bag en spisestol og 110 cm foran et køkken), ikke lovkrav. Flyt et møbel under Plan, eller sig "flyt spisebordet 30 cm mod øst".</p></div>
    <div class="in-card"><h4>Rum for rum</h4>${rooms.map((r) => { const f = F.finishOf(m, r.name), q = fit[r.name] || { status: "tom", tekst: "" }; return `<div class="in-rum" data-rum="${esc(r.name)}"><header><b>${esc(r.name)}</b><span>${dk((r.bbox.x1 - r.bbox.x0) / 1000, 2)} × ${dk((r.bbox.y1 - r.bbox.y0) / 1000, 2)} m · ${dk(r.area > 500 ? r.area / 1e6 : r.area)} m²</span></header>
      <div class="in-sel"><label>Gulv<select data-k="gulv">${opt(F.GULVE, f.gulv)}</select></label><label>Vægge<select data-k="vaeg">${opt(F.VAEGGE, f.vaeg)}</select></label></div><p class="in-fit ${q.status}">${esc(q.tekst)}</p></div>`; }).join("")}</div>
    <div class="in-card"><h4>Materialer</h4><ul class="in-list">${list.filter((x) => x.art !== "maling").map((x) => `<li><div><b>${esc(x.navn)}</b><small>${x.slags === "gulv" ? "Gulv" : "Væg"} i ${esc(x.rum.join(", "))}</small></div><span>${dk(x.m2)} m²${x.spild ? `<small>køb ca. ${dk(x.koeb)} m²${x.stk ? ` · ${x.stk} stk.` : ""}</small>` : ""}</span></li>`).join("")}
      ${list.filter((x) => x.art === "maling").map((x) => `<li><div><b>Maling: ${esc(x.navn.toLowerCase())}</b><small>Vægge i ${esc(x.rum.slice(0, 6).join(", "))}${x.rum.length > 6 ? " m.fl." : ""}</small></div><span>${dk(x.m2)} m²</span></li>`).join("")}</ul>
      <p class="in-note">Arealerne er målt på tegningen: gulv inden for væggene, vægge fratrukket døre og vinduer. "Køb ca." har spild lagt til (8 % ved lige lægning, 10-12 % ved forbandt og sildeben). Formaterne er typiske handelsmål – har du valgt et bestemt produkt, så regn efter dets mål.</p></div>
    <div class="in-card in-say"><p>Sig eller skriv det: "klinker i badet", "sildeben i stuen", "mal værelse 1 grøn", "indret huset i dansk design".</p><button type="button" data-a="talk">🎙 Tal</button></div>`;
  const set = (n, msg) => { api.setModel(n); api.refresh?.(); renderIndret(host, n, api); if (msg) api.toast?.(msg); };
  host.querySelectorAll("[data-stil]").forEach((b) => (b.onclick = () => set(F.setStil(m, b.dataset.stil), `Stil: ${F.STILE[b.dataset.stil].navn}`)));
  host.querySelectorAll("select[data-k]").forEach((s) => (s.onchange = () => set(F.setFinish(m, [s.closest("[data-rum]").dataset.rum], { [s.dataset.k]: s.value }))));
  host.querySelector('[data-a="indret"]').onclick = () => { const out = F.furnish(m, { stil, ryd: true }), q = Object.values(F.roomFit(out.m)).filter((x) => x.status === "trang" || x.status === "smal").length; set(out.m, `Huset er indrettet med ${out.m.items.length} ting${q ? ` – ${q} rum har et smalt sted` : ""}`); };
  host.querySelector('[data-a="ryd"]').onclick = () => set({ ...m, items: (m.items || []).filter((t) => t.type === "trappe") }, "Møblerne er fjernet – fortryd under Plan");
  host.querySelector('[data-a="3d"]').onclick = () => api.setPane?.("3d");
  host.querySelector('[data-a="walk"]').onclick = () => api.walk?.();
  host.querySelector('[data-a="talk"]').onclick = () => api.talk?.();
}
