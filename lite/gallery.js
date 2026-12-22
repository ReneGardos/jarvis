// Billeder Jarvis har lavet: gemmes KUN på enheden (IndexedDB "jarvis-gallery"), aldrig i samtalen,
// så de ikke sendes rundt med synkroniseringen. Chatten viser dem via pladsholdere <div data-gal="id">.
const DB = "jarvis-gallery", STORE = "images";
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction(STORE, mode); const out = fn(t.objectStore(STORE)); t.oncomplete = () => res(out?.result ?? out); t.onerror = () => rej(t.error); }); };

export const newId = () => "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** Gem et billede (data-URL eller adresse). Returnerer id. */
export async function saveImage(image, meta = {}) {
  const id = newId();
  await tx("readwrite", (s) => s.put({ id, image, ts: Date.now(), prompt: String(meta.prompt || "").slice(0, 500), source: meta.source || "" }));
  return id;
}
export const getImage = (id) => tx("readonly", (s) => s.get(id)).catch(() => null);
export async function listImages(limit = 60) {
  const all = await tx("readonly", (s) => s.getAll()).catch(() => []);
  return (all || []).sort((a, b) => b.ts - a.ts).slice(0, limit);
}
export const deleteImage = (id) => tx("readwrite", (s) => s.delete(id));

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** HTML til et billede i chatten (fyldes ud af fillGallerySlots). Ren funktion. */
export const slotHtml = (id) => `<div class="gen-slot" data-gal="${esc(id)}"></div>`;

export function fillGallerySlots(root = document) {
  root.querySelectorAll?.("[data-gal]:not([data-filled])").forEach(async (el) => {
    el.dataset.filled = "1";
    const g = await getImage(el.dataset.gal);
    if (!g) { el.innerHTML = `<div class="muted" style="font-size:12.5px">Billedet findes kun på den enhed, det blev lavet på.</div>`; return; }
    el.innerHTML = `<img class="gen-img" src="${esc(g.image)}" alt="${esc(g.prompt || "Billede lavet af Jarvis")}" loading="lazy">
      <div class="row gen-acts"><button class="btn sub sm" type="button" data-gal-save="${esc(g.id)}">Gem</button>
      <button class="btn sub sm" type="button" data-gal-edit="${esc(g.id)}">Redigér</button>
      ${navigator.canShare ? `<button class="btn sub sm" type="button" data-gal-share="${esc(g.id)}">Del</button>` : ""}
      <span class="muted gen-src">${esc(g.source)}</span></div>`;
  });
}

async function asFile(g) {
  const blob = await (await fetch(g.image)).blob();
  const ext = (blob.type.split("/")[1] || "jpg").replace("jpeg", "jpg");
  return new File([blob], `jarvis-billede-${new Date(g.ts).toISOString().slice(0, 10)}.${ext}`, { type: blob.type || "image/jpeg" });
}

let inited = false;
export function initGallery() {
  if (inited || typeof document === "undefined") return; inited = true;
  // Capture-fasen: billedet lægges klar i Billeder, før appens egen klik-håndtering skifter side
  document.addEventListener("click", async (e) => {
    const ed = e.target.closest?.("[data-gal-edit]");
    if (ed) { const g = await getImage(ed.dataset.galEdit); if (g) { (await import("./imgedit-ui.js")).setStudioImage(g.image, "jarvis-billede"); dispatchEvent(new CustomEvent("jarvis:go", { detail: "images" })); } return; }
    const sv = e.target.closest?.("[data-gal-save]"), sh = e.target.closest?.("[data-gal-share]");
    if (!sv && !sh) return;
    const g = await getImage((sv || sh).dataset.galSave || (sv || sh).dataset.galShare); if (!g) return;
    try {
      const f = await asFile(g);
      if (sh && navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f] }).catch(() => {}); return; }
      const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch { window.open(g.image, "_blank"); }
  }, true);
  let queued = false;
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; fillGallerySlots(); }); } }).observe(document.body, { childList: true, subtree: true });
  fillGallerySlots();
}
