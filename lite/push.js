// Notifikationer på denne enhed: morgenbrief og påmindelser, også når appen er lukket.
// iPhone/iPad: virker kun når Jarvis er føjet til hjemmeskærmen (Del → Føj til hjemmeskærm), iOS 16.4 eller nyere.
import { api } from "./account.js";

const b64uToBytes = (s) => {
  const b = atob((s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

export function support() {
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return { ok: false, why: ios && !standalone ? "Føj Jarvis til hjemmeskærmen først (Del → Føj til hjemmeskærm), og åbn appen derfra." : "Denne browser understøtter ikke notifikationer." };
  }
  if (Notification.permission === "denied") return { ok: false, why: "Notifikationer er blokeret for Jarvis i enhedens indstillinger." };
  return { ok: true };
}

async function registration() {
  const reg = await navigator.serviceWorker.ready;
  return reg;
}

export async function currentSubscription() {
  if (!support().ok) return null;
  return (await registration()).pushManager.getSubscription();
}

export async function enable() {
  const s = support();
  if (!s.ok) throw new Error(s.why);
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Du sagde nej til notifikationer. Det kan ændres i enhedens indstillinger.");
  const { key } = await api("/api/push/key");
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(key) });
  const j = sub.toJSON();
  const device = /iPhone/.test(navigator.userAgent) ? "iPhone" : /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? "iPad"
    : /Android/.test(navigator.userAgent) ? "Android" : /Mac/.test(navigator.userAgent) ? "Mac" : "Computer";
  await api("/api/push/subscribe", { method: "POST", body: { endpoint: j.endpoint, keys: j.keys, device } });
  return sub;
}

export async function disable() {
  const sub = await currentSubscription();
  if (!sub) return;
  try { await api("/api/push/unsubscribe", { method: "POST", body: { endpoint: sub.endpoint } }); } catch {}
  await sub.unsubscribe();
}

export const test = () => api("/api/push/test", { method: "POST" });
export const prefs = (p) => api("/api/push/prefs", { method: "PUT", body: p });
export const serverStatus = () => api("/api/push/status");
