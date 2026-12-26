// Design-fanen: vælg stil, tagform, tagdækning, facade, vægtype, isolering, vinduer, døre og gulv med ét tryk.
// Alt opdaterer tegning, 3D, facader, snit, U-værdier og pris med det samme.
import { esc, toast } from "./core.js";
import { estimate } from "./cad.js";
import { applyBuild, buildSummary, CONSTRUCTIONS } from "./cad-build.js";
import * as D from "./design.js";
import { prisPro, raad } from "./design-pro.js";
import * as PU from "./design-pro-ui.js";

const kr = (n) => Math.round(n).toLocaleString("da-DK") + " kr";
const dk = (v, d = 2) => Number(v).toFixed(d).replace(".", ",");
let n = 0;
let SEC = PU.PRO_SEK.forslag; // det valgte afsnit (huskes mellem genopbygninger)
const sw = (inner, w = 64, h = 44) => `<svg viewBox="0 0 ${w * 20} ${h * 20}" width="${w}" height="${h}" aria-hidden="true">${inner}</svg>`;

function facadeSwatch(f) { const id = "dsf" + n++; return sw(`<defs>${D.facadePattern(id, f)}</defs><rect width="1280" height="880" fill="url(#${id})"/>`); }
function coverSwatch(c) { const id = "dsc" + n++; return sw(`<defs>${D.coverPattern(id, c)}</defs><rect width="1280" height="880" fill="url(#${id})"/>`); }
function roofIcon(t) {
  const p = { flat: "M8 30h48v4H8z M12 34h40v18H12z", mono: "M8 34 56 18v4L12 36z M12 36h40v16H12z", gable: "M6 32 32 12l26 20-3 3L32 17 9 35z M12 33h40v19H12z", hip: "M6 32l14-16h24l14 16-3 3H9z M12 33h40v19H12z" }[t];
  return `<svg viewBox="0 0 64 56" width="58" height="50" aria-hidden="true"><path d="${p}" fill="currentColor" fill-rule="evenodd"/></svg>`;
}
function windowIcon(k, color = "#f4f4f2") {
  const s = D.WINDOWS[k], w = s.tall ? 1100 : s.high ? 2400 : k === "fag3" ? 2000 : k === "fag1" || k === "tophaengt" ? 800 : 1300, h = s.tall ? 2200 : s.high ? 700 : 1300;
  const panes = D.windowPanes(k, 0, 0, w, h, 90, 60), sc = 52 / Math.max(w, h);
  const r = (x, y, ww, hh, f) => `<rect x="${(x * sc + 4).toFixed(1)}" y="${((h - y - hh) * sc + 4).toFixed(1)}" width="${(ww * sc).toFixed(1)}" height="${(hh * sc).toFixed(1)}" fill="${f}" stroke="#1d1d1d" stroke-width=".8"/>`;
  let o = r(0, 0, w, h, color) + panes.map((p) => r(p.x, p.z, p.w, p.h, "#bcd7ea")).join("");
  if (s.bars) o += panes.map((p) => `<line x1="${((p.x + p.w / 2) * sc + 4).toFixed(1)}" y1="${((h - p.z - p.h) * sc + 4).toFixed(1)}" x2="${((p.x + p.w / 2) * sc + 4).toFixed(1)}" y2="${((h - p.z) * sc + 4).toFixed(1)}" stroke="${color}" stroke-width="1.6"/>`).join("");
  return `<svg viewBox="0 0 60 60" width="52" height="52" aria-hidden="true">${o}</svg>`;
}
function doorIcon(k) {
  const s = D.DOORS[k], leaves = s.leaves, lw = 36 / leaves; let o = "";
  for (let i = 0; i < leaves; i++) { const x = 12 + i * lw; o += `<rect x="${x}" y="6" width="${lw}" height="46" fill="${s.glass > 0.6 ? "#f4f4f2" : "#6b5139"}" stroke="#1d1d1d" stroke-width="1"/>`; if (s.glass) o += `<rect x="${x + 3}" y="${s.glass > 0.6 ? 9 : 11}" width="${lw - 6}" height="${46 * s.glass}" fill="#bcd7ea" stroke="#1d1d1d" stroke-width=".7"/>`; if (s.panels) for (let k2 = 1; k2 < 5; k2++) o += `<line x1="${x}" x2="${x + lw}" y1="${6 + k2 * 9.2}" y2="${6 + k2 * 9.2}" stroke="#1d1d1d" stroke-width=".8"/>`; }
  return `<svg viewBox="0 0 60 58" width="52" height="50" aria-hidden="true">${o}</svg>`;
}

const opt = (attr, key, sel, label, extra = "", icon = "") => `<button type="button" class="ds-opt${sel ? " on" : ""}" ${attr}="${esc(key)}" aria-pressed="${sel}">${icon}<span class="ds-l">${esc(label)}</span>${extra ? `<small>${extra}</small>` : ""}</button>`;

export function designHTML(m) {
  const d = D.designOf(m), roof = m.roof || { type: "flat", pitch: 2 }, b = m.build || {}, q = (() => { try { return estimate(m); } catch { return null; } })();
  const cost = q ? prisPro(m, q) : null, sum = buildSummary(m.build, m), checks = [...D.designChecks(m), ...raad(m)], uw = D.windowU(m);
  const pitch = roof.type === "flat" ? (roof.pitch ?? 2) : roof.pitch ?? 30;
  const groups = (cat, attr, cur, swatch) => { const g = {}; for (const [k, v] of Object.entries(cat)) (g[v.group || ""] ||= []).push([k, v]); return Object.entries(g).map(([gn, items]) => `${gn ? `<div class="ds-gl">${esc(gn)}</div>` : ""}<div class="ds-grid sw">${items.map(([k, v]) => opt(attr, k, cur === k, v.navn, v.kr ? `${v.kr} kr/m²` : "", swatch(v))).join("")}</div>`).join(""); };
  const names = [], sec = (t, body) => names.push(t) && `<section class="ds-sec" data-sec-name="${esc(t)}"${t === SEC ? "" : " hidden"}><div class="ds-body">${body}</div></section>`;
  // Kun det valgte afsnit tegnes – facadetegningerne er tunge, når der er mange
  const doven = (t, f) => sec(t, t === SEC ? f() : "");
  const secs = `${doven(PU.PRO_SEK.forslag, () => PU.forslagHTML(m))}${doven(PU.PRO_SEK.ideer, () => PU.MERE.ideer(m))}${doven(PU.PRO_SEK.vurder, () => PU.MERE.vurder(m))}${doven(PU.PRO_SEK.sammen, () => PU.MERE.sammen(m))}${sec("Stil – alt på én gang", `<div class="ds-grid styles">${Object.entries(D.STYLES).map(([k, s]) => `<button type="button" class="ds-style${d.style === k ? " on" : ""}" data-style="${k}"><span class="ds-chips"><i style="background:${D.FACADES[s.design.facade].color}"></i><i style="background:${D.COVERS[s.design.cover].color}"></i><i style="background:${D.FRAME_COLORS[s.design.window.color].color}"></i></span><b>${esc(s.navn)}</b><small>${esc(s.tekst)}</small></button>`).join("")}</div>`)}
    ${sec("Tag", `<div class="ds-grid">${Object.entries(D.ROOFS).map(([k, r]) => opt("data-roof", k, (roof.type || "flat") === k, r.navn, "", roofIcon(k))).join("")}</div>
      <div class="ds-sliders"><label>Hældning <b>${pitch}°</b><input type="range" data-pitch min="${roof.type === "flat" ? 1 : 5}" max="${roof.type === "flat" ? 5 : 60}" value="${pitch}"></label>
        <label>Udhæng <b>${roof.overhang ?? 400} mm</b><input type="range" data-oh min="0" max="900" step="50" value="${roof.overhang ?? 400}"></label></div>
      <div class="ds-gl">Tagdækning</div><div class="ds-grid sw">${Object.entries(D.COVERS).map(([k, c]) => opt("data-cover", k, d.cover === k, c.navn, pitch < c.pitch[0] || pitch > c.pitch[1] ? `⚠ ${c.pitch[0]}–${c.pitch[1]}°` : `${c.kr} kr/m²`, coverSwatch(c))).join("")}</div>
      <div class="ds-gl">Tagopbygning</div><div class="ds-grid chips">${Object.entries(CONSTRUCTIONS.roof).map(([k, c]) => opt("data-part-roof", k, (b.roof || "koldtloft") === k, c.navn)).join("")}</div>`)}
    ${sec("Facade og vægge", `${SEC === "Facade og vægge" ? PU.visning(m) : ""}${groups(D.FACADES, "data-facade", d.facade, facadeSwatch)}
      ${SEC === "Facade og vægge" ? PU.facadeHTML(m) : ""}
      <div class="ds-gl">Ydervæg (opbygning)</div><div class="ds-grid chips">${Object.entries(CONSTRUCTIONS.ext).map(([k, c]) => opt("data-part-ext", k, (b.ext || "hulmur") === k, c.navn)).join("")}</div>
      <div class="ds-gl">Indervægge</div><div class="ds-grid chips">${Object.entries(CONSTRUCTIONS.int).map(([k, c]) => opt("data-part-int", k, (b.int || "let") === k, c.navn)).join("")}</div>`)}
    ${doven(PU.PRO_SEK.detaljer, () => PU.detaljerHTML(m))}${doven(PU.PRO_SEK.farver, () => PU.farverHTML(m))}${doven(PU.PRO_SEK.udstyr, () => PU.MERE.udstyr(m))}
    ${sec("Isolering", `<div class="ds-grid chips">${Object.entries(D.INSULATION).map(([k, v]) => opt("data-ins", k, d.insMat === k, v.navn, `λ ${String(v.lambda).replace(".", ",")} · ${v.co2 < 0 ? "lagrer CO₂" : v.co2 + " kg CO₂/m³"}`)).join("")}</div>
      <div class="ds-sliders">${sum.filter((x) => x.part !== "int" && x.layers.some((l) => l.ins)).map((x) => { const main = x.layers.find((l) => l.ins); return `<label>${{ ext: "Ydervæg", roof: "Tag/loft", floor: "Gulv" }[x.part]} <b>${main.d} mm</b> <span class="badge ${x.ok ? "ok" : "bad"}">U ${dk(x.U, 3)}</span><input type="range" data-thick="${x.part}" min="50" max="${x.part === "roof" ? 600 : 450}" step="10" value="${main.d}"></label>`; }).join("")}</div>`)}
    ${sec("Vinduer", `${SEC === "Vinduer" ? PU.aabningHTML(m) : ""}<div class="ds-gl">Alle vinduer på huset</div><div class="ds-grid">${Object.entries(D.WINDOWS).map(([k, w]) => opt("data-win", k, d.window.style === k, w.navn, "", windowIcon(k, D.FRAME_COLORS[d.window.color]?.color))).join("")}</div>
      <div class="ds-gl">Ramme</div><div class="ds-grid chips">${Object.entries(D.FRAMES).map(([k, f]) => opt("data-frame", k, d.window.frame === k, f.navn)).join("")}</div>
      <div class="ds-gl">Farve</div><div class="ds-grid chips">${Object.entries(D.FRAME_COLORS).map(([k, c]) => opt("data-wcol", k, d.window.color === k, c.navn, "", `<i class="ds-dot" style="background:${c.color}"></i>`)).join("")}</div>
      <div class="ds-gl">Glas</div><div class="ds-grid chips">${Object.entries(D.GLASS).map(([k, g]) => opt("data-glass", k, d.window.glass === k, g.navn, `U ${dk(g.u)}`)).join("")}</div>`)}
    ${sec("Døre", `<div class="ds-grid">${Object.entries(D.DOORS).map(([k, x]) => opt("data-door", k, d.door === k, x.navn, "", doorIcon(k))).join("")}</div>`)}
    ${sec("Tilvalg – sæt på huset", `<div class="ds-grid addons">${Object.entries(D.ADDONS).map(([k, a]) => { const cur = D.addonsOf(m).find((x) => x.type === k); return `<div class="ds-addon${cur ? " on" : ""}"><button type="button" class="ds-opt${cur ? " on" : ""}" data-addon="${k}" aria-pressed="${!!cur}"><span class="ds-aic">${a.ikon}</span><span class="ds-l">${esc(a.navn)}</span><small>${esc(a.tekst)}</small></button>${cur && a.max > a.min ? `<label class="ds-an">${cur.n} ${a.unit}<input type="range" data-addn="${k}" min="${a.min}" max="${a.max}" value="${cur.n}"></label>` : ""}</div>`; }).join("")}</div>`)}
    ${sec("Gulv", `<div class="ds-grid chips">${Object.entries(CONSTRUCTIONS.floor).map(([k, c]) => opt("data-part-floor", k, (b.floor || "terraen") === k, c.navn)).join("")}</div>`)}
    ${cost ? sec("Pris for valgene", `<div class="cad-take"><table><tbody>${cost.rows.map((r) => `<tr><td>${esc(r.post)}</td><td class="n">${String(r.mængde ?? "").replace(".", ",")} ${r.enhed}</td><td class="n">${kr(r.beløb)}</td></tr>`).join("")}<tr><td><b>I alt ekskl. moms</b></td><td></td><td class="n"><b>${kr(cost.total)}</b></td></tr></tbody></table></div><p class="muted" style="font-size:12px">Vejledende priser inkl. montage – få altid tilbud.</p>`) : ""}
`;
  const cur = names.includes(SEC) || SEC === "Teknik" ? SEC : names[0], short = (t) => t.split(" – ")[0].replace(" og vægge", "").replace(" for valgene", "").replace(" til dit hus", "").replace(" på facaden", "");
  return `<div class="ds-wrap" data-cur="${esc(cur)}">
    <div class="ds-head"><div class="ds-cost">${cost ? `<b>${kr(cost.total)}</b><span>facade, tag, vinduer og døre ekskl. moms</span>` : "<b>Design</b>"}</div>
      <div class="ds-kpis">${sum.filter((x) => x.krav).map((x) => `<span class="ds-u ${x.ok ? "ok" : "bad"}" title="U-værdi – ${x.ok ? "opfylder" : "opfylder ikke"} BR18">${{ ext: "Væg", roof: "Tag", floor: "Gulv" }[x.part]} <b>${dk(x.U, 2)}</b></span>`).join("")}<span class="ds-u" title="U-værdi for vinduer">Vindue <b>${dk(uw)}</b></span></div></div>
    <nav class="ds-nav" role="tablist" aria-label="Hvad vil du ændre?">${[...names, "Teknik"].map((t) => `<button type="button" role="tab" data-jump="${esc(t)}" aria-selected="${t === cur}">${esc(short(t))}</button>`).join("")}</nav>
    ${checks.length ? `<ul class="ds-checks">${checks.map((c) => `<li class="${c.level}">${esc(c.text)}</li>`).join("")}</ul>` : ""}
    <div class="ds-secs">${secs}</div></div>`;
}

/** Midten, ikke toppen: knappen krymper et øjeblik, mens den trykkes ned, og så ville toppen være forkert. */
const mid = (el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };

/** Tegn Design-fanen i host og håndtér klik. get/set = model; after() kaldes efter hver ændring (opdater tegning/3D). */
export function mountDesign(host, { get, set, after = () => {}, preview = () => {} }) {
  let painted = null, raf = 0, hit = null, hitY = null; // hitY: hvor det trykkede stod, FØR tegning og 3D blev opdateret
  /** Tegner om på stedet. Det, man lige har trykket på, bliver stående præcis under fingeren. */
  const paint = (el = null) => {
    if (!host.isConnected) return;
    const key = el && [...el.attributes].find((a) => a.name.startsWith("data-")), sel = key ? `[${key.name}="${CSS.escape(key.value)}"]` : "", y0 = el === hit && hitY != null ? hitY : el ? mid(el) : 0, navX = host.querySelector(".ds-nav")?.scrollLeft || 0;
    hitY = null; painted = get(); PU.huskFoerste(painted);
    host.innerHTML = designHTML(painted); PU.efterTegning(host);
    const nav = host.querySelector(".ds-nav"); if (nav) nav.scrollLeft = navX;
    const again = sel && host.querySelector(sel);
    if (again) { again.focus({ preventScroll: true }); const pane = host.closest(".cad-pane"), dy = mid(again) - y0; if (Math.abs(dy) > 1) pane?.scrollBy({ top: dy, behavior: "instant" }); }
  };
  const jump = (name) => {
    SEC = name; host.parentElement?.classList.toggle("tek", name === "Teknik"); if (name !== "Teknik") paint();
    host.querySelectorAll(".ds-sec").forEach((x) => (x.hidden = x.dataset.secName !== name));
    host.querySelectorAll("[data-jump]").forEach((x) => { const on = x.dataset.jump === name; x.setAttribute("aria-selected", String(on)); if (on) x.scrollIntoView({ inline: "center", block: "nearest" }); });
    const sc = host.closest(".cad-pane"); if (sc) sc.scrollTop = 0;
  };
  /** Huset i 3D følger skyderen, mens man trækker – der gemmes først, når man slipper. */
  const live = (r) => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => preview(D.applyDesign(get(), { roof: r.dataset.pitch != null ? { pitch: +r.value } : { overhang: +r.value } }, { buildFn: applyBuild }))); };
  const apply = (patch) => { cancelAnimationFrame(raf); set(D.applyDesign(get(), patch, { buildFn: applyBuild })); after(); paint(hit); };
  const build = (part, key) => { const m = get(), ins = { ...(m.build?.ins || {}) }; delete ins[part]; set(applyBuild(m, { [part]: key, ins })); after(); paint(hit); };
  const ctx = { get, toast, tegn: () => paint(hit?.isConnected ? hit : null), brug: (m, el = hit) => { set(m); after(); paint(el); } };
  host.onsubmit = (e) => { if (e.target.matches?.("[data-dpord]")) { e.preventDefault(); hit = null; PU.proOrd(e.target, ctx, applyBuild); } };
  host.onclick = (e) => {
    { const b = e.target.closest("button"); if (b && host.contains(b)) { hit = b; hitY = mid(b); } else hit = null; if (PU.proKlik(e, ctx)) return; }
    const t = e.target.closest("button"); if (!t || !host.contains(t)) return;
    const ds = t.dataset; hit = t; hitY = mid(t);
    if (ds.jump) return jump(ds.jump);
    if (ds.style) return apply({ style: ds.style });
    if (ds.roof) return apply({ roof: { type: ds.roof } });
    if (ds.cover) return apply({ cover: ds.cover });
    if (ds.facade) return apply({ facade: ds.facade });
    if (ds.ins) return apply({ insMat: ds.ins });
    if (ds.win) return apply({ window: { style: ds.win } });
    if (ds.frame) return apply({ window: { frame: ds.frame } });
    if (ds.wcol) return apply({ window: { color: ds.wcol } });
    if (ds.glass) return apply({ window: { glass: ds.glass } });
    if (ds.door) return apply({ door: ds.door });
    if (ds.addon) { set(D.toggleAddon(get(), ds.addon)); after(); paint(t); return; }
    for (const part of ["roof", "ext", "int", "floor"]) if (ds["part" + part[0].toUpperCase() + part.slice(1)]) return build(part, ds["part" + part[0].toUpperCase() + part.slice(1)]);
  };
  host.oninput = (e) => { const r = e.target; if (PU.proTekst(r)) return; if (r.type === "range") { const b = r.closest("label")?.querySelector("b"); if (b) b.textContent = r.value + (r.dataset.pitch != null ? "°" : " mm"); if (r.dataset.addn) r.parentElement.firstChild.textContent = r.value + " " + D.ADDONS[r.dataset.addn].unit; if (r.dataset.pitch != null || r.dataset.oh != null) live(r); } };
  host.onchange = (e) => {
    const r = e.target; if (Object.keys(r.dataset).some((k) => /^d[pm]/.test(k))) { hit = r; hitY = mid(r); if (PU.proSkift(e, ctx)) return; }
    if (r.type !== "range") return; hit = r; hitY = mid(r);
    if (r.dataset.addn) { set(D.setAddon(get(), r.dataset.addn, +r.value)); after(); paint(r); return; }
    if (r.dataset.pitch != null) return apply({ roof: { pitch: +r.value } });
    if (r.dataset.oh != null) return apply({ roof: { overhang: +r.value } });
    if (r.dataset.thick) { const m = get(); set(applyBuild(m, { ins: { ...(m.build?.ins || {}), [r.dataset.thick]: +r.value } })); after(); paint(r); }
  };
  paint(); host.parentElement?.classList.toggle("tek", SEC === "Teknik");
  /** Kaldes, når tegningen er ændret et andet sted: tegner kun om, hvis noget faktisk er nyt. */
  return { host, sync: () => { if (get() !== painted) paint(); } };
}
