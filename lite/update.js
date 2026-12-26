// Selvopdatering uden service worker. iPhone-appen (WKWebView) kører ingen service worker, så den kan blive hængende
// på gamle filer fra telefonens mellemlager. Her sammenlignes den udgivne version med den, enheden sidst hentede;
// er der en ny, hentes alle appens filer frisk (uden om mellemlageret), og appen genindlæses.
const KEY = "jarvis_shell_v";

export const versionOf = (swText) => { const m = /jarvis-lite-v(\d+)/.exec(swText || ""); return m ? +m[1] : null; };
export function shellOf(swText) {
  try { return [...String(swText || "").matchAll(/const SHELL(?:_[A-Z]+)? = (\[[^\]]*\])/g)].flatMap((m) => JSON.parse(m[1])).filter((f) => typeof f === "string" && !/\.(png|webmanifest)$/.test(f)); } catch { return []; }
}
/** Hvad skal der ske? stored: versionen enheden sidst hentede · net: den udgivne · native: iPhone-appen (ingen service worker). Ren funktion. */
export function decide(stored, net, { native = false, triedFor = null } = {}) {
  if (!net) return "none";
  if (triedFor === net) return stored === net ? "none" : "remember";   // højst ét forsøg pr. version – ingen genindlæsnings-løkke
  if (stored == null) return native ? "refresh" : "remember";
  return net > stored ? "refresh" : "none";
}
export const runningVersion = (store = globalThis.localStorage) => { try { return +store.getItem(KEY) || null; } catch { return null; } };

/** Tjekker og opdaterer. canReload(): false mens Jarvis er midt i et svar. Returnerer hvad der skete. */
export async function checkUpdate({ native = false, canReload = () => true, onStart = () => {}, fetchFn = fetch, store = localStorage, session = sessionStorage, reload = () => location.reload() } = {}) {
  let text = "";
  try { const r = await fetchFn(`sw.js?t=${Date.now()}`, { cache: "no-store" }); if (!r.ok) return "none"; text = await r.text(); } catch { return "none"; }
  const net = versionOf(text), stored = runningVersion(store);
  let tried = null; try { tried = +session.getItem(KEY + "_tried") || null; } catch {}
  const what = decide(stored, net, { native, triedFor: tried });
  if (what === "remember") { try { store.setItem(KEY, String(net)); } catch {} return what; }
  if (what !== "refresh") return what;
  try { session.setItem(KEY + "_tried", String(net)); } catch {}
  onStart(net);
  const files = shellOf(text);
  let i = 0;
  const worker = async () => { while (i < files.length) { const f = files[i++]; try { await fetchFn(f, { cache: "reload" }); } catch {} } };
  await Promise.all(Array.from({ length: 8 }, worker));
  try { store.setItem(KEY, String(net)); } catch {}
  const go = () => (canReload() ? reload() : setTimeout(go, 1500)); go();
  return "refresh";
}

/** Ny kode med gammelt udseende fra mellemlageret giver en ødelagt side. Mangler elementets egne farver (mark), hentes appens stilark frisk – én gang. */
let styled = false;
export async function freshStyles(el, mark = "--rx-cool", fetchFn = fetch) {
  if (styled || !el?.isConnected || getComputedStyle(el).getPropertyValue(mark).trim()) return false;
  const links = [...document.querySelectorAll('link[rel="stylesheet"]')].filter((l) => new URL(l.href).origin === location.origin);
  if (links.some((l) => !l.sheet)) { setTimeout(() => freshStyles(el, mark, fetchFn), 1500); return false; }   // stilarket er stadig på vej
  styled = true;
  await Promise.all(links.map(async (l) => { const u = l.href.split("?")[0]; try { await fetchFn(u, { cache: "reload" }); } catch { return; }
    const n = l.cloneNode(); n.href = `${u}?frisk=${Date.now()}`; await new Promise((ok) => { n.onload = () => { l.remove(); ok(); }; n.onerror = () => { n.remove(); ok(); }; l.after(n); }); }));
  window.dispatchEvent(new Event("resize")); document.dispatchEvent(new CustomEvent("theme-changed"));   // kuglen måler sig selv og sin farve om
  return true;
}
