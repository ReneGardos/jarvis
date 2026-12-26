// Udvidet skærm: fjernsynet ligger "ved siden af" denne enhed.
//  · Træk et billede, en fil, et link eller markeret tekst ud til kanten → det vises på fjernsynet (telefon, tablet og computer).
//  · På en computer glider musen over kanten og ind på fjernsynet, og tastaturet følger med – som en ekstra skærm.
// Selve fjernsynet kører appen (skaerm-tv.js); her sendes kun, hvad der skal vises, og hvor musen er.
import { toast } from "./core.js";
import { api, isConnected } from "./account.js";
import { deviceName } from "./styring-core.js";
import { EDGES, dropKind, edgeEnter, edgeMove, imageMsgs } from "./skaerm-core.js";
import { Link } from "./skaerm-link.js";

const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const NAME = deviceName(navigator.userAgent, navigator.maxTouchPoints);
const KEYS = ["Enter", "Backspace", "Delete", "Tab", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"];
const TEXT = { right: "Fjernsyn →", left: "← Fjernsyn", top: "↑ Fjernsyn" };

export const edge = () => (EDGES[LS.get("jarvis_tv_edge")] ? LS.get("jarvis_tv_edge") : "right");
export const enabled = () => isConnected() && LS.get("jarvis_tv_has") === "1" && LS.get("jarvis_tv_udvid") !== "0" && !LS.get("jarvis_tv");

let zone = null, strip = null, veil = null, link = null, linkId = 0, pos = null, tv = { w: 1920, h: 1080 }, armed = false, idleT = null, started = false;
const win = () => ({ w: innerWidth, h: innerHeight });

async function tvId() {
  const want = +LS.get("jarvis_tv_cur");
  if (want) return want;
  const list = await api("/api/tv"); LS.set("jarvis_tv_has", list.length ? "1" : "");
  if (!list.length) throw new Error("Intet fjernsyn er forbundet");
  LS.set("jarvis_tv_cur", String(list[0].id)); return list[0].id;
}

/** Send uden en stående forbindelse (til det, der bliver sluppet på kanten). */
async function post(msgs) {
  const send = async (id) => { for (let i = 0; i < msgs.length; i += 40) await api(`/api/tv/${id}/send`, { method: "POST", body: { to: "tv", msgs: msgs.slice(i, i + 40) } }); };
  try { await send(await tvId()); }
  catch (e) { if (![404, 410].includes(e.status)) throw e; LS.set("jarvis_tv_cur", ""); await send(await tvId()); }   // det huskede fjernsyn er afbrudt: brug et andet
}

// ---------------------------------------------------------------- træk og slip på kanten
function toJpeg(src, max = 1600) {
  return new Promise((ok, no) => {
    const img = new Image(), url = typeof src === "string" ? src : URL.createObjectURL(src), done = () => { if (typeof src !== "string") URL.revokeObjectURL(url); };
    if (typeof src === "string" && !src.startsWith("data:") && !src.startsWith("blob:")) img.crossOrigin = "anonymous";
    img.onerror = () => { done(); no(new Error("Billedet kan ikke hentes")); };
    img.onload = () => {
      try {
        const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        ok(c.toDataURL("image/jpeg", 0.8));
      } catch (e) { no(e); } finally { done(); }
    };
    img.src = url;
  });
}

/** Vis det, der blev sluppet, på fjernsynet. Returnerer en kort tekst om, hvad der skete. */
export async function throwDrop(data) {
  const d = dropKind(data);
  if (!d) throw new Error("Det kan ikke vises på fjernsynet. Træk et billede, et link eller markeret tekst.");
  if (d.kind === "text") { await post([{ k: "show", kind: "text", v: d.text }]); return "Teksten vises på fjernsynet"; }
  let jpg = null;
  try { jpg = await toJpeg(d.kind === "file" ? d.file : d.src); } catch {}
  const msgs = jpg ? imageMsgs(jpg, "board") : [];
  if (!msgs.length) {                                           // et billede fra et andet websted, som browseren ikke må læse: vis adressen
    if (d.kind === "img" && /^https?:/.test(d.src)) { await post([{ k: "show", kind: "text", v: d.src }]); return "Billedet kan ikke hentes herfra – adressen vises på fjernsynet"; }
    throw new Error("Billedet kan ikke læses");
  }
  await post(msgs); return "Billedet vises på fjernsynet";
}

function hideZone() { zone?.classList.remove("on", "over"); }
function showZone() {
  if (!enabled()) return;
  if (!zone) {
    zone = document.createElement("div"); zone.className = "udv-drop"; zone.innerHTML = "<span>Slip her<br>Vises på fjernsynet</span>";
    zone.addEventListener("dragover", (e) => { e.preventDefault(); try { e.dataTransfer.dropEffect = "copy"; } catch {} zone.classList.add("over"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("over"));
    zone.addEventListener("drop", async (e) => {
      e.preventDefault(); e.stopPropagation(); hideZone();
      const dt = e.dataTransfer, get = (t) => { try { return dt.getData(t) || ""; } catch { return ""; } };
      try { toast(await throwDrop({ files: [...(dt.files || [])], html: get("text/html"), uri: get("text/uri-list"), text: get("text/plain") })); }
      catch (x) { toast(x.message || "Kunne ikke nå fjernsynet", 5000); }
    });
    document.body.append(zone);
  }
  zone.dataset.edge = edge(); zone.classList.add("on");
}

// ---------------------------------------------------------------- mus og tastatur over kanten (computer)
function ensureLink(id) {
  clearTimeout(idleT);
  if (link && linkId === id) return;
  link?.stop(); linkId = id;
  link = new Link({ id, role: "ctl", on: (m) => { if (m.k === "state" && m.w > 100 && m.h > 100) { if (pos) pos = { x: (pos.x * m.w) / tv.w, y: (pos.y * m.h) / tv.h }; tv = { w: m.w, h: m.h }; } },
    status: (s, why) => { if (s === "closed") { link = null; LS.set("jarvis_tv_cur", ""); if (document.pointerLockElement === veil) document.exitPointerLock(); toast(why || "Fjernsynet er afbrudt"); } } }).start();
  link.send({ k: "hello", name: NAME });
}
const rest = () => { clearTimeout(idleT); idleT = setTimeout(() => { link?.stop(); link = null; }, 60000); };   // slip forbindelsen, når musen har været hjemme et minut

async function enter(p) {
  if (!enabled() || document.pointerLockElement) return;
  if (document.body.dataset.tab === "skaerm") return;          // på siden Fjernsyn styrer pegepladen
  let id; try { id = await tvId(); } catch (e) { return toast(e.message); }
  ensureLink(id);
  pos = (p && edgeEnter(edge(), p, win(), tv)) || { x: tv.w / 2, y: tv.h / 2 };
  try { await veil.requestPointerLock(); armed = true; }
  catch { armed = false; rest(); toast("Klik på kanten mod fjernsynet for at flytte musen derover"); }
}

function onLock() {
  const on = document.pointerLockElement === veil;
  document.body.classList.toggle("udv-on", on);
  if (on) link?.send({ k: "at", x: pos.x / (tv.w - 1), y: pos.y / (tv.h - 1) });
  else { link?.send({ k: "up" }); rest(); }
}

function wireMouse() {
  veil = document.createElement("div"); veil.className = "udv-veil"; veil.innerHTML = `<p><b>Du styrer fjernsynet</b>Mus og tastatur er på fjernsynet nu.<br>Før musen tilbage over kanten, eller tryk Esc.</p>`;
  strip = document.createElement("button"); strip.type = "button"; strip.className = "udv-edge"; strip.setAttribute("aria-label", "Flyt mus og tastatur over på fjernsynet");
  strip.innerHTML = "<span></span>"; strip.onclick = (e) => enter({ right: { x: innerWidth, y: e.clientY }, left: { x: 0, y: e.clientY }, top: { x: e.clientX, y: 0 } }[edge()]);   // et klik på kanten tæller som at gå over den
  document.body.append(veil, strip);
  document.addEventListener("pointerlockchange", onLock);
  const locked = () => document.pointerLockElement === veil;
  document.addEventListener("mousemove", (e) => {
    if (locked()) {
      const r = edgeMove(edge(), pos, e.movementX || 0, e.movementY || 0, win(), tv);
      if (r.back) return document.exitPointerLock();
      pos = r.pos; link?.send({ k: "at", x: +(pos.x / (tv.w - 1)).toFixed(4), y: +(pos.y / (tv.h - 1)).toFixed(4) }); return;
    }
    if (!armed || e.buttons || !enabled()) return;             // første gang kræver browseren et klik (på kanten); derefter glider musen selv over
    const out = { right: e.movementX > 0, left: e.movementX < 0, top: e.movementY < 0 }[edge()];
    if (out && edgeEnter(edge(), { x: e.clientX, y: e.clientY }, win(), tv)) enter({ x: e.clientX, y: e.clientY });
  }, true);
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  document.addEventListener("mousedown", (e) => { if (!locked()) return; stop(e); if (e.button === 0) link?.send({ k: "down" }); else if (e.button === 2) link?.send({ k: "tap", b: "right" }); }, true);
  document.addEventListener("mouseup", (e) => { if (!locked()) return; stop(e); if (e.button === 0) link?.send({ k: "up", click: true, n: e.detail >= 2 ? 2 : 1 }); }, true);
  document.addEventListener("contextmenu", (e) => { if (locked()) stop(e); }, true);
  document.addEventListener("wheel", (e) => { if (!locked()) return; stop(e); const u = e.deltaMode ? 40 : 1; link?.send({ k: "scroll", dx: e.deltaX * u, dy: e.deltaY * u }); }, { capture: true, passive: false });
  document.addEventListener("keydown", (e) => {
    if (!locked() || e.key === "Escape") return;                // Esc ejer browseren: den slipper musen fri
    stop(e);
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) link?.send({ k: "text", v: e.key });
    else if (KEYS.includes(e.key)) link?.send({ k: "key", v: e.key, shift: e.shiftKey });
    else if (e.key.length === 1) link?.send({ k: "key", v: e.key.toLowerCase(), ctrl: true });
  }, true);
}

function refresh() {
  if (!strip) return;
  const on = enabled();
  strip.hidden = !on; strip.dataset.edge = edge(); strip.firstChild.textContent = TEXT[edge()];
  if (!on && document.pointerLockElement === veil) document.exitPointerLock();
}

/** Start én gang efter opstart (ikke på selve fjernsynet). */
export function startUdvid() {
  if (started || LS.get("jarvis_tv")) return; started = true;
  document.addEventListener("dragstart", showZone, true);
  addEventListener("dragenter", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) showZone(); });      // en fil trukket ind udefra
  addEventListener("dragend", hideZone, true); addEventListener("drop", hideZone);
  addEventListener("dragleave", (e) => { if (!e.relatedTarget && (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth || e.clientY >= innerHeight)) hideZone(); });
  addEventListener("dragover", (e) => { if (zone?.classList.contains("on") && [...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault(); });   // ellers åbner browseren filen, hvis man slipper ved siden af
  if (matchMedia("(pointer: fine)").matches) { wireMouse(); refresh(); document.addEventListener("jarvis:tv", refresh); addEventListener("jarvis:loggedout", refresh); }
}
