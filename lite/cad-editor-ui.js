// Interaktiv 2D-plan-editor (SVG): tegn vægge med snap og ortho, sæt døre/vinduer, rumtekster, mål,
// vælg og redigér, slet, lag, fortryd/gentag. Al geometri ligger i cad-edit.js (testet).
import { $, esc, toast } from "./core.js";
import { bounds, plan2d, wallGeom } from "./cad.js";
import * as E from "./cad-edit.js";

const TOOLS = [
  ["select", "Vælg"], ["ext", "Ydervæg"], ["int", "Indervæg"], ["window", "Vindue"], ["door", "Dør"],
  ["label", "Tekst"], ["measure", "Mål"], ["erase", "Slet"],
];

export function mountPlanEditor(host, { get, set }) {
  let tool = "select", start = null, cursor = null, selected = null, measureLine = null, vb = null;
  const layers = { dims: true, text: true, openings: true, grid: true };
  let snapOn = true;
  const hist = new E.History(get());

  host.innerHTML = `
    <div class="pe-bar" role="toolbar" aria-label="Tegneværktøjer">
      <div class="pe-tools">${TOOLS.map(([k, n]) => `<button data-tool="${k}" aria-pressed="${k === tool}">${n}</button>`).join("")}</div>
      <div class="pe-tools">
        <button data-act="undo" title="Fortryd (Ctrl+Z)">Fortryd</button><button data-act="redo" title="Gentag (Ctrl+Shift+Z)">Gentag</button>
        <button data-act="fit">Tilpas</button>
      </div>
    </div>
    <div class="pe-layers">
      <label><input type="checkbox" data-layer="grid" checked> Gitter</label>
      <label><input type="checkbox" data-layer="openings" checked> Åbninger</label>
      <label><input type="checkbox" data-layer="dims" checked> Mål</label>
      <label><input type="checkbox" data-layer="text" checked> Tekster</label>
      <label><input type="checkbox" id="peSnap" checked> Snap</label>
      <span id="peReadout" class="pe-readout" aria-live="polite"></span>
    </div>
    <svg id="peSvg" class="pe-svg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Plantegning"></svg>
    <div id="peProps"></div>`;
  const svg = $("#peSvg", host);

  const fit = () => {
    const m = get();
    const b = m.walls?.length ? bounds(m) : { minX: 0, minY: 0, w: 10000, d: 8000 };
    const pad = 1600;
    vb = { x: b.minX - pad, y: -(b.minY + b.d) - pad, w: b.w + pad * 2, h: b.d + pad * 2 };
  };
  fit();

  // Skærm → model (mm). Modellen har y opad; SVG har y nedad, så vi tegner med y spejlet.
  const toModel = (ev) => {
    const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [p.x, -p.y];
  };
  const snapped = (p) => {
    const s = E.snap(p, get(), { grid: snapOn ? 100 : 0, tol: snapOn ? 250 : 0 });
    return [s.x, s.y, s.kind];
  };
  const commit = (fn, msg) => {
    try {
      const n = fn(get());
      hist.push(n); set(n); draw();
      if (n._removed) toast(`${n._removed} åbning(er) passede ikke længere og blev fjernet`);
      else if (msg) toast(msg);
      return true;
    } catch (e) { toast(e.message); return false; }
  };

  function draw() {
    const m = get();
    const L = m.walls?.length ? plan2d(m) : { walls: [], openings: [], doors: [], windows: [], dims: [], text: [] };
    const s = vb.w / 900;                                  // ~1 px på en 900 px bred flade
    const P = (p) => `${p[0].toFixed(1)},${(-p[1]).toFixed(1)}`;
    const poly = (arr, cls) => arr.map((g) => `<polyline class="${cls}" points="${g.map(P).join(" ")}"/>`).join("");
    let grid = "";
    if (layers.grid) {
      const step = vb.w > 30000 ? 5000 : 1000;
      for (let x = Math.ceil(vb.x / step) * step; x < vb.x + vb.w; x += step) grid += `<line class="pe-grid" x1="${x}" y1="${vb.y}" x2="${x}" y2="${vb.y + vb.h}"/>`;
      for (let y = Math.ceil(vb.y / step) * step; y < vb.y + vb.h; y += step) grid += `<line class="pe-grid" x1="${vb.x}" y1="${y}" x2="${vb.x + vb.w}" y2="${y}"/>`;
    }
    // Usynlige "fang"-linjer pr. væg, så de er lette at ramme på en touchskærm
    const hits = (m.walls || []).map((w, i) => `<line class="pe-hit ${selected?.wall === i ? "sel" : ""}" data-wall="${i}" x1="${w.x1}" y1="${-w.y1}" x2="${w.x2}" y2="${-w.y2}" stroke-width="${Math.max(w.thickness || 300, 14 * s)}"/>`).join("");
    const labels = layers.text ? (m.labels || []).map((l, k) => `<text class="pe-label ${selected?.label === k ? "sel" : ""}" data-label="${k}" x="${l.x}" y="${-l.y}" font-size="${13 * s}" text-anchor="middle">${esc(l.text)}</text>`).join("") : "";
    const dims = layers.dims ? L.dims.map((d) => `<line class="pe-dim" x1="${d.p0[0]}" y1="${-d.p0[1]}" x2="${d.p1[0]}" y2="${-d.p1[1]}"/><text class="pe-dimtxt" x="${d.mid[0]}" y="${-d.mid[1] + (d.dir === "h" ? 16 * s : 0)}" font-size="${12 * s}" text-anchor="middle">${d.txt}</text>`).join("") : "";
    let preview = "";
    if (start && cursor && (tool === "ext" || tool === "int")) {
      const [x2, y2] = E.ortho(start, cursor);
      const len = Math.hypot(x2 - start[0], y2 - start[1]);
      preview = `<line class="pe-preview" x1="${start[0]}" y1="${-start[1]}" x2="${x2}" y2="${-y2}" stroke-width="${tool === "ext" ? 300 : 108}"/>`;
      readout(`${(len / 1000).toFixed(2).replace(".", ",")} m`);
    }
    if (start && cursor && tool === "measure") {
      const r = E.measure(start, cursor);
      preview = `<line class="pe-measure" x1="${start[0]}" y1="${-start[1]}" x2="${cursor[0]}" y2="${-cursor[1]}"/>`;
      readout(`${(r.length / 1000).toFixed(3).replace(".", ",")} m  (Δx ${r.dx} · Δy ${r.dy} mm)`);
    }
    if (measureLine && tool === "measure" && !start) {
      preview = `<line class="pe-measure" x1="${measureLine[0][0]}" y1="${-measureLine[0][1]}" x2="${measureLine[1][0]}" y2="${-measureLine[1][1]}"/>`;
    }
    const cur = cursor && tool !== "select" ? `<circle class="pe-cursor" cx="${cursor[0]}" cy="${-cursor[1]}" r="${5 * s}"/>` : "";
    svg.setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    svg.style.setProperty("--s", s);
    svg.innerHTML = `<rect x="${vb.x}" y="${vb.y}" width="${vb.w}" height="${vb.h}" class="pe-bg"/>${grid}
      ${poly(L.walls, "pe-wall")}${layers.openings ? poly(L.openings, "pe-open") + poly(L.windows, "pe-win") + poly(L.doors, "pe-door") : ""}
      ${dims}${labels}${hits}${preview}${cur}`;
    props();
    host.querySelectorAll("[data-act=undo]").forEach((b) => (b.disabled = !hist.canUndo));
    host.querySelectorAll("[data-act=redo]").forEach((b) => (b.disabled = !hist.canRedo));
  }
  const readout = (t) => { const el = $("#peReadout", host); if (el) el.textContent = t; };

  function props() {
    const box = $("#peProps", host), m = get();
    if (selected?.wall != null && m.walls[selected.wall]) {
      const i = selected.wall, w = m.walls[i];
      let len = 0; try { len = wallGeom(w).len; } catch {}
      box.innerHTML = `<div class="pe-props">
        <div class="row"><b class="grow">Væg ${i + 1}</b><button class="btn danger sm" data-p="del">Slet væg</button></div>
        <div class="grid2">
          <label>Type<select data-f="type"><option value="ext"${w.type === "ext" ? " selected" : ""}>Ydervæg</option><option value="int"${w.type === "int" ? " selected" : ""}>Indervæg</option></select></label>
          <label>Tykkelse (mm)<input data-f="thickness" type="number" min="50" max="1000" value="${w.thickness}"></label>
          <label>Længde (mm)<input data-f="len" type="number" min="${E.MIN_WALL}" step="10" value="${Math.round(len)}"></label>
        </div>
        ${(w.openings || []).length ? `<div class="sub" style="margin-top:10px">Åbninger</div>${w.openings.map((o, j) => `
          <div class="pe-open-row" data-j="${j}"><span>${o.type === "door" ? "Dør" : "Vindue"}</span>
            <label>Midte<input data-o="pos" type="number" step="10" value="${Math.round(o.pos)}"></label>
            <label>Bredde<input data-o="width" type="number" step="10" value="${o.width}"></label>
            <label>Højde<input data-o="height" type="number" step="10" value="${o.height}"></label>
            <button class="x" data-p="delopen" aria-label="Fjern åbning">✕</button></div>`).join("")}` : ""}
      </div>`;
      box.querySelectorAll("[data-f]").forEach((inp) => (inp.onchange = () => {
        const f = inp.dataset.f;
        commit((mm) => {
          if (f === "len") {
            const g = wallGeom(mm.walls[i]), L2 = +inp.value;
            return E.updateWall(mm, i, { x2: mm.walls[i].x1 + g.ux * L2, y2: mm.walls[i].y1 + g.uy * L2 });
          }
          return E.updateWall(mm, i, { [f]: f === "type" ? inp.value : +inp.value });
        });
      }));
      box.querySelectorAll("[data-o]").forEach((inp) => (inp.onchange = () => {
        const j = +inp.closest("[data-j]").dataset.j;
        commit((mm) => {
          const n = E.removeOpening(mm, i, j), o = mm.walls[i].openings[j];
          return E.addOpening(n, i, inp.dataset.o === "pos" ? +inp.value : o.pos, o.type, { ...o, [inp.dataset.o]: +inp.value });
        });
      }));
      box.querySelector("[data-p=del]").onclick = () => { if (commit((mm) => E.deleteWall(mm, i), "Væg slettet")) { selected = null; draw(); } };
      box.querySelectorAll("[data-p=delopen]").forEach((b) => (b.onclick = () => commit((mm) => E.removeOpening(mm, i, +b.closest("[data-j]").dataset.j))));
    } else if (selected?.label != null && m.labels?.[selected.label]) {
      const k = selected.label;
      box.innerHTML = `<div class="pe-props"><div class="row"><label class="grow">Tekst<input data-t value="${esc(m.labels[k].text)}" maxlength="60"></label>
        <button class="btn danger sm" data-p="dellabel">Slet</button></div></div>`;
      box.querySelector("[data-t]").onchange = (e) => commit((mm) => E.addLabel(E.removeLabel(mm, k), [mm.labels[k].x, mm.labels[k].y], e.target.value));
      box.querySelector("[data-p=dellabel]").onclick = () => { if (commit((mm) => E.removeLabel(mm, k))) { selected = null; draw(); } };
    } else {
      box.innerHTML = `<p class="muted pe-hint">${HINT[tool]}</p>`;
    }
  }

  const HINT = {
    select: "Tryk på en væg eller tekst for at redigere den.",
    ext: "Tryk for at starte væggen, tryk igen for at afslutte. Næste væg fortsætter fra slutpunktet. Esc eller dobbelttryk stopper.",
    int: "Tryk for at starte indervæggen, tryk igen for at afslutte. Esc stopper.",
    window: "Tryk på en væg for at indsætte et vindue (1,2 × 1,2 m, brystning 0,9 m).",
    door: "Tryk på en væg for at indsætte en dør (1,0 × 2,1 m).",
    label: "Tryk hvor rummet skal have en tekst.",
    measure: "Tryk på to punkter for at måle afstanden.",
    erase: "Tryk på en væg, åbning eller tekst for at slette den.",
  };

  // ---------------- input ----------------
  svg.addEventListener("pointermove", (ev) => {
    const [x, y] = snapped(toModel(ev));
    cursor = start && (tool === "ext" || tool === "int") ? E.ortho(start, [x, y]) : [x, y];
    if (tool !== "select") draw();
  });
  svg.addEventListener("pointerleave", () => { cursor = null; if (tool !== "select") draw(); });
  svg.addEventListener("click", (ev) => {
    const raw = toModel(ev), [x, y] = snapped(raw), m = get();
    const wallEl = ev.target.closest?.("[data-wall]"), labelEl = ev.target.closest?.("[data-label]");
    if (tool === "select") {
      selected = wallEl ? { wall: +wallEl.dataset.wall } : labelEl ? { label: +labelEl.dataset.label } : null;
      draw(); return;
    }
    if (tool === "ext" || tool === "int") {
      if (!start) { start = [x, y]; draw(); return; }
      const end = E.ortho(start, [x, y]);
      if (commit((mm) => E.addWall(mm, start, end, tool))) start = end;
      return;
    }
    if (tool === "window" || tool === "door") {
      const hit = E.nearestWall(m, raw, vb.w / 40);
      if (!hit) return toast("Tryk tættere på en væg");
      commit((mm) => E.addOpening(mm, hit.index, hit.pos, tool), tool === "door" ? "Dør indsat" : "Vindue indsat");
      return;
    }
    if (tool === "label") {
      const t = prompt("Rummets navn (fx Stue, Bad, Værelse 1):");
      if (t) commit((mm) => E.addLabel(mm, [x, y], t));
      return;
    }
    if (tool === "measure") {
      if (!start) { start = [x, y]; measureLine = null; }
      else { measureLine = [start, [x, y]]; start = null; }
      draw(); return;
    }
    if (tool === "erase") {
      if (labelEl) return commit((mm) => E.removeLabel(mm, +labelEl.dataset.label), "Tekst slettet");
      const hit = E.nearestWall(m, raw, vb.w / 40);
      if (!hit) return;
      const w = m.walls[hit.index];
      const j = (w.openings || []).findIndex((o) => Math.abs(o.pos - hit.pos) <= o.width / 2);
      if (j >= 0) return commit((mm) => E.removeOpening(mm, hit.index, j), "Åbning fjernet");
      commit((mm) => E.deleteWall(mm, hit.index), "Væg slettet");
    }
  });
  svg.addEventListener("dblclick", () => { start = null; draw(); });
  // Zoom med hjul / knib (trackpad)
  svg.addEventListener("wheel", (ev) => {
    ev.preventDefault();
    const [mx, my] = toModel(ev), k = Math.exp(ev.deltaY * 0.0015);
    const nw = Math.min(Math.max(vb.w * k, 2000), 200000), f = nw / vb.w;
    vb = { x: mx - (mx - vb.x) * f, y: -my - (-my - vb.y) * f, w: nw, h: vb.h * f };
    draw();
  }, { passive: false });

  const onKey = (ev) => {
    if (!host.isConnected) return document.removeEventListener("keydown", onKey);
    if (ev.target.closest?.("input,textarea,select")) return;
    if (ev.key === "Escape") { start = null; measureLine = null; selected = null; draw(); }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z") { ev.preventDefault(); act(ev.shiftKey ? "redo" : "undo"); }
    if ((ev.key === "Delete" || ev.key === "Backspace") && selected?.wall != null) {
      if (commit((mm) => E.deleteWall(mm, selected.wall), "Væg slettet")) { selected = null; draw(); }
    }
  };
  document.addEventListener("keydown", onKey);

  function act(a) {
    if (a === "fit") { fit(); return draw(); }
    const m = a === "undo" ? hist.undo() : hist.redo();
    if (!m) return;
    set(m); selected = null; start = null; draw();
  }
  host.querySelectorAll("[data-tool]").forEach((b) => (b.onclick = () => {
    tool = b.dataset.tool; start = null; measureLine = null; if (tool !== "select") selected = null;
    host.querySelectorAll("[data-tool]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    readout(""); draw();
  }));
  host.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => act(b.dataset.act)));
  host.querySelectorAll("[data-layer]").forEach((c) => (c.onchange = () => { layers[c.dataset.layer] = c.checked; draw(); }));
  $("#peSnap", host).onchange = (e) => { snapOn = e.target.checked; };

  draw();
  return {
    /** Kaldes når modellen ændres udefra (AI, demohus, JSON): bliver et fortrydeligt trin. */
    external(m) { if (m !== hist.present) hist.push(m); fit(); selected = null; draw(); },
    redraw: draw,
  };
}
