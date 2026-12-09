// Bro til iOS-appen (ios/ – bygges med xtool). I almindelig browser/PWA er alt her en no-op.
// iOS-appen indsætter window.jarvisNative = { platform:"ios", call(cmd, args) → Promise } før siden starter.

export const native = () => (typeof window !== "undefined" && window.jarvisNative?.call ? window.jarvisNative : null);
export const isNative = () => !!native();

/** Sider som Siri/widget må åbne (jarvis://open/<side>). Alt andet ender på forsiden. */
export const OPENABLE = new Set(["home", "chat", "voice", "tasks", "meeting", "agents", "shortcuts", "know", "account", "reply", "routines", "improve", "computer", "mail", "pages", "forbind", "status"]);

/** Ikke-fuldførte opgaver med frist i fremtiden → det iOS skal planlægge som lokale påmindelser. Ren funktion. */
export function reminderPayload(tasks, now = Date.now()) {
  return (tasks || [])
    .filter((t) => t && !t.done && t.due && Date.parse(t.due) > now)
    .sort((a, b) => Date.parse(a.due) - Date.parse(b.due))
    .slice(0, 60)
    .map((t) => ({ id: String(t.id), title: String(t.title || "Opgave").slice(0, 200), due: new Date(Date.parse(t.due)).toISOString() }));
}

/** Oversætter en besked fra iOS (Siri, widget, jarvis://-link) til en handling i appen. Ren funktion. */
export function routeInbox(msg) {
  if (!msg || typeof msg !== "object") return null;
  const text = String(msg.text || "").trim().slice(0, 2000);
  if (msg.type === "open") return { go: OPENABLE.has(text) ? text : "home" };
  if (msg.type === "reply") return { go: "reply", reply: text };
  if ((msg.type === "ask" || msg.type === "command") && text) return { go: "chat", send: text };
  return null;
}

let _remTimer = null;
/** Synkroniserer påmindelser til iOS (debounced). Gør intet uden for appen. */
export function syncReminders(tasks) {
  const n = native(); if (!n) return;
  clearTimeout(_remTimer);
  _remTimer = setTimeout(() => { n.call("reminders", { tasks: reminderPayload(tasks) }).catch(() => {}); }, 800);
}

/** Lytter via iOS' talegenkendelse på enheden. Løser til tekst ("" hvis intet blev sagt). */
export const nativeListen = (lang) => native().call("listen", { lang });
export const nativeStopListening = () => native()?.call("stopListening").catch(() => {});
export const nativeSpeak = (text, lang) => native().call("speak", { text, lang });
export const nativeStopSpeaking = () => native()?.call("stopSpeaking").catch(() => {});

/** Registrerer modtageren som iOS-appen leverer Siri/widget-beskeder til. */
export function installNativeInbox({ go, send, reply }) {
  if (typeof window === "undefined") return;
  window.jarvisNativeInbox = (msg) => {
    const r = routeInbox(msg);
    if (!r) return;
    if (r.reply != null && reply) return reply(r.reply);
    go(r.go);
    if (r.send) setTimeout(() => send(r.send), 60);
  };
  if (isNative()) document.documentElement.classList.add("native-ios");
}

/** Et lille "bank" i hånden: iPhone-appen (haptik), ellers telefonens vibration hvis den findes. */
export function haptic(style = "medium") {
  try { if (native()) return void native().call("haptic", { style }).catch(() => {}); navigator.vibrate?.(style === "light" ? 6 : 12); } catch {}
}
