// Projekter i Tegning: flere tegninger side om side (adresse/navn, dato, miniature). Den aktuelle tegning gemmes
// automatisk i det valgte projekt. Rene funktioner + et lille ark til at åbne, omdøbe, kopiere og slette.
import { bounds } from "./cad.js";

const MAX = 40;
export const newId = () => "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** Et fornuftigt navn ud fra tegningen: adresse, tilbygning eller areal. */
export function projectName(m, date = new Date()) {
  const a = m?.site?.adresse || m?.meta?.adresse;
  if (a) return String(a).split(",")[0] + (m.annex ? " – tilbygning" : "");
  const ob = m?.meta?.objekt?.navn; if (ob) { let q = ""; try { const b = bounds(m), t = (m.walls[0]?.thickness || 0) * (m.meta.objekt.slags === "inde" && m.meta.objekt.type !== "lejlighed" ? 1 : -1); q = ` ${Math.round(((b.w - t) * (b.d - t)) / 1e5) / 10} m²`.replace(".", ","); } catch {} return `${ob}${q} · ${date.toLocaleDateString("da-DK", { day: "numeric", month: "short" })}`; }
  let area = 0; try { const b = bounds({ walls: (m?.walls || []).filter((w) => w.type !== "int") }); area = Math.round((b.w * b.d) / 1e6); } catch {}
  return `${area ? `Hus ${area} m²` : "Ny tegning"} · ${date.toLocaleDateString("da-DK", { day: "numeric", month: "short" })}`;
}

/** Gem/opdatér tegningen i listen (nyeste først, højst 40). Returnerer en ny liste. */
export function upsertProject(list = [], id, model, { name, now = Date.now() } = {}) {
  const old = list.find((p) => p.id === id);
  const p = { id, name: name || old?.name || projectName(model, new Date(now)), created: old?.created || now, updated: now, model };
  return [p, ...list.filter((x) => x.id !== id)].slice(0, MAX);
}
export const removeProject = (list = [], id) => list.filter((p) => p.id !== id);

/** Tegninger, som agenterne på serveren har lavet (synkroniseret i cadProjects med source "server"), lægges ind i
 *  Tegnings projektliste – én gang hver, så en slettet tegning ikke kommer igen. → {list, seen, added}. Ren funktion. */
export function importBuilt(list = [], built = [], seen = []) {
  const known = new Set([...seen, ...list.map((p) => p.id)]);
  const add = (built || []).filter((b) => b?.source === "server" && b.model?.walls?.length && !known.has(b.id))
    .map((b) => ({ id: b.id, name: String(b.request || "Tegning fra Jarvis").replace(/\s+/g, " ").slice(0, 60), created: b.createdAt || Date.now(),
      updated: b.createdAt || Date.now(), model: b.model, fromServer: true }));
  return { list: add.length ? [...add, ...list].slice(0, MAX) : list, seen: [...new Set([...seen, ...add.map((p) => p.id)])].slice(-200), added: add.length };
}
export function duplicateProject(list = [], id, now = Date.now()) {
  const p = list.find((x) => x.id === id); if (!p) return list;
  return [{ ...structuredClone(p), id: newId(), name: p.name + " (kopi)", created: now, updated: now }, ...list].slice(0, MAX);
}

/** Lille miniature af planen (ydervægge sort, indervægge grå, tilbygning rød). */
export function thumbSVG(m, size = 64) {
  const ws = m?.walls || [];
  if (!ws.length) return `<svg viewBox="0 0 10 10" width="${size}" height="${size}"><rect x="1" y="1" width="8" height="8" rx="1" fill="none" stroke="currentColor" stroke-dasharray="1 1" opacity=".4"/></svg>`;
  let b; try { b = bounds(m); } catch { return ""; }
  const pad = Math.max(b.w, b.d) * 0.08, s = Math.max(b.w, b.d) + pad * 2, lw = s / 40;
  const lines = ws.map((w) => `<line x1="${w.x1}" y1="${-w.y1}" x2="${w.x2}" y2="${-w.y2}" stroke="${w.phase === "ny" ? "#e0574f" : w.type === "int" ? "#8a93a3" : "currentColor"}" stroke-width="${w.type === "int" ? lw * 0.5 : lw}" stroke-linecap="square"/>`).join("");
  return `<svg viewBox="${b.minX - pad - (s - b.w - 2 * pad) / 2} ${-b.minY - b.d - pad - (s - b.d - 2 * pad) / 2} ${s} ${s}" width="${size}" height="${size}" aria-hidden="true">${lines}</svg>`;
}

const ago = (t, now = Date.now()) => {
  const m = Math.round((now - t) / 60000);
  if (m < 1) return "lige nu"; if (m < 60) return `${m} min siden`; const h = Math.round(m / 60); if (h < 24) return `${h} t siden`;
  return new Date(t).toLocaleDateString("da-DK", { day: "numeric", month: "short", year: "numeric" });
};

/** Arket med projekter. ctx: { list, currentId, open(id), create(), rename(id,name), duplicate(id), remove(id) } */
export function openProjectsSheet(ctx) {
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const ov = document.createElement("div"); ov.className = "cp-sheet"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", "Projekter");
  const draw = () => {
    const list = ctx.list();
    ov.innerHTML = `<div class="cp-panel"><div class="cp-head"><b>Projekter</b><span class="muted">${list.length}</span><span class="grow"></span><button class="btn sm" data-cp="new" type="button">＋ Nyt</button><button class="cp-x" data-cp="close" type="button" aria-label="Luk">✕</button></div>
      <div class="cp-list">${list.length ? list.map((p) => `<div class="cp-item${p.id === ctx.currentId() ? " cur" : ""}" data-id="${p.id}">
          <button class="cp-open" data-cp="open" type="button">${thumbSVG(p.model, 56)}<span class="cp-txt"><b>${esc(p.name)}</b><small>${p.id === ctx.currentId() ? "Åben nu · " : ""}${ago(p.updated)} · ${(p.model?.walls || []).length} vægge</small></span></button>
          <details class="cp-more"><summary aria-label="Flere handlinger for ${esc(p.name)}">⋯</summary><div class="cad-menu"><button type="button" data-cp="rename">Omdøb</button><button type="button" data-cp="dup">Lav en kopi</button><button type="button" data-cp="del">Slet</button></div></details></div>`).join("")
        : `<p class="muted" style="padding:16px">Ingen projekter endnu – din tegning gemmes automatisk her.</p>`}</div></div>`;
  };
  draw();
  ov.addEventListener("click", (e) => {
    if (e.target === ov) return close();
    const b = e.target.closest("[data-cp]"); if (!b) return;
    const id = b.closest("[data-id]")?.dataset.id, a = b.dataset.cp;
    if (a === "close") return close();
    if (a === "new") { ctx.create(); return close(); }
    if (a === "open") { ctx.open(id); return close(); }
    if (a === "rename") { const p = ctx.list().find((x) => x.id === id), n = prompt("Nyt navn", p?.name || ""); if (n?.trim()) ctx.rename(id, n.trim()); }
    if (a === "dup") ctx.duplicate(id);
    if (a === "del") { const p = ctx.list().find((x) => x.id === id); if (confirm(`Slet "${p?.name}"? Det kan ikke fortrydes.`)) ctx.remove(id); }
    draw();
  });
  const close = () => { ov.remove(); removeEventListener("keydown", key); };
  const key = (e) => { if (e.key === "Escape") close(); };
  addEventListener("keydown", key);
  document.body.appendChild(ov);
}
