// Styring – rene funktioner (testes i node): billedpakker, koordinater, taster, talte ordrer, installation og visning.

/** 4 byte længde + JSON + JPEG → { meta, jpeg }. Samme form som serveren og hjælperen. */
export function unpack(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8.length < 6) throw new Error("For kort pakke");
  const n = new DataView(u8.buffer, u8.byteOffset).getUint32(0);
  if (n > 4000 || 4 + n > u8.length) throw new Error("Ugyldig pakke");
  return { meta: JSON.parse(new TextDecoder().decode(u8.subarray(4, 4 + n))), jpeg: u8.subarray(4 + n) };
}

/** Punkt på siden → 0–1 af computerens skærm. view = { z: zoom, x, y: forskydning i px }, box = lærredets kasse uden zoom. */
export function toScreen(px, py, box, view = { z: 1, x: 0, y: 0 }) {
  const x = (px - box.left - view.x) / (box.width * view.z), y = (py - box.top - view.y) / (box.height * view.z);
  return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)), inside: x >= 0 && x <= 1 && y >= 0 && y <= 1 };
}

/** Hold billedet inden for rammen ved zoom og panorering. */
export function clampView(v, box) {
  const z = Math.min(5, Math.max(1, v.z)), lim = (p, size) => Math.min(0, Math.max(size - size * z, p));
  return { z, x: lim(v.x, box.width), y: lim(v.y, box.height) };
}

/** Zoom om et punkt (fingrenes midte), så det bliver liggende under fingrene. */
export function zoomAt(v, factor, cx, cy, box) {
  const z = Math.min(5, Math.max(1, v.z * factor)), k = z / v.z;
  return clampView({ z, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }, box);
}

const NAMED = { Enter: "return", Escape: "esc", Tab: "tab", Backspace: "backspace", Delete: "delete", ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up",
  ArrowDown: "down", Home: "home", End: "end", PageUp: "pageup", PageDown: "pagedown", Insert: "insert", " ": "space" };

/** Et tastetryk i browseren → hændelse til computeren (eller null). Tegn sendes som tekst, så æøå og alle tastaturer virker. */
export function keyEvent(e) {
  const k = e.key;
  if (!k || ["Shift", "Control", "Alt", "Meta", "Dead", "Process", "AltGraph", "CapsLock", "Unidentified"].includes(k)) return null;
  const altgr = e.getModifierState?.("AltGraph") || (e.ctrlKey && e.altKey && k.length === 1);      // @ og € på dansk Windows-tastatur
  const combo = (e.ctrlKey || e.metaKey) && !altgr;
  if (k.length === 1 && !combo) return { k: "text", v: k };
  const key = NAMED[k] || (/^F([1-9]|1[0-2])$/.test(k) ? k.toLowerCase() : k.length === 1 ? k.toLowerCase() : null);
  if (!key) return null;
  // ⌘ og Ctrl betyder begge "genvejstasten" på den anden computer (cmd → ⌘ på Mac, Ctrl på Windows/Linux)
  return { k: "key", v: [combo && "cmd", e.altKey && !altgr && "alt", e.shiftKey && "shift", key].filter(Boolean).join("+") };
}

const APPNAME = /^(?:åbn|start)(?: programmet| appen)? (.{2,40}?)[.!]*$/i;
const KEYWORD = { enter: "return", retur: "return", return: "return", escape: "esc", esc: "esc", tab: "tab", tabulator: "tab", mellemrum: "space", slet: "backspace", "pil op": "up",
  "pil ned": "down", "pil højre": "right", "pil venstre": "left" };

/** Talt eller skrevet ordre → { do, … }. Det, der ikke er en lille ting, er en hel opgave til computeren. null = tomt. */
export function commandOf(text) {
  const t = String(text || "").trim().replace(/^(?:hej |ok(?:ay)? )?jarvis[,: ]+/i, "").replace(/\s+/g, " ");
  if (!t) return null;
  const l = t.toLowerCase().replace(/[.!?]+$/, "");
  let m;
  if (/^(nødstop|stop alt|stop det hele|stop alting|afbryd alt)$/.test(l)) return { do: "stopall" };
  if (/^(ophæv|slå .*fra|fjern) nødstop(pet)?$|^nødstop fra$/.test(l)) return { do: "release" };
  if (/^(stop|stands|afbryd)( opgaven| den| det)?$/.test(l)) return { do: "stop" };
  if (/^(pause|sæt .*på pause|vent( lidt)?|hold pause)$/.test(l)) return { do: "pause" };
  if (/^(fortsæt|forsæt|kør videre|bare fortsæt)( opgaven)?$/.test(l)) return { do: "resume" };
  if (/^(vis|se|åbn)( mig)? (min |computerens |mac'?ens |live )?skærm(en)?( live)?$/.test(l)) return { do: "live" };
  if (/^(luk|sluk) (for )?(skærmen|fjernstyringen|live)$/.test(l)) return { do: "unlive" };
  if (/^(tag|giv mig|overtag) styringen$/.test(l)) return { do: "take" };
  if ((m = l.match(/^(?:tryk|tast)(?: på)? (.+)$/)) && KEYWORD[m[1]]) return { do: "input", ev: [{ k: "key", v: KEYWORD[m[1]] }] };
  if ((m = l.match(/^(?:rul|scroll)( langt)? (op|ned)$/))) return { do: "input", ev: [{ k: "wheel", dy: (m[1] ? 20 : 6) * (m[2] === "op" ? 1 : -1) }] };
  if ((m = t.match(/^(?:skriv|tast ind|indtast)[: ]+["“”]?(.+?)["“”]?$/i)) && !/\b(brev|mail|dokument|besked til|opslag|rapport|og (gem|send|tryk|søg))\b/i.test(t)) return { do: "input", ev: [{ k: "text", v: m[1] }] };
  if ((m = t.match(/^(?:klik|tryk)(?: på)? ["“]?(.{1,60}?)["”]?[.!]*$/i)) && !/ og /i.test(m[1])) return { do: "action", action: "click", args: { text: m[1] } };
  if ((m = l.match(/^(?:åbn|gå til|gå ind på) ((?:https?:\/\/)?[a-zæøå0-9-]+(?:\.[a-zæøå0-9-]+)*(?:\.| punktum )(?:dk|com|org|net|io|eu|de|se|no|uk)(?:\/\S*)?)$/)))
    return { do: "action", action: "open_url", args: { url: (/^http/.test(m[1]) ? "" : "https://") + m[1].replace(" punktum ", ".") } };
  if ((m = t.match(APPNAME)) && !/ og | på | i |side|mail|fil|mappe|dokument/i.test(m[1])) return { do: "action", action: "open_app", args: { name: m[1] } };
  return t.length < 3 ? null : { do: "task", task: t };
}

export const SYSTEMS = { mac: "Mac", windows: "Windows", linux: "Linux", cloud: "Server i skyen" };
const RAW = "https://raw.githubusercontent.com/ReneGardos/jarvis/main/mac/";
/** Linjen, der installerer og parrer hjælperen på hvert system. */
export function installCommand(system, code) {
  const c = String(code || "").replace(/[^A-Za-z0-9]/g, "");
  if (system === "windows") return `& ([scriptblock]::Create((irm ${RAW}get.ps1))) ${c}`;
  return `curl -fsSL ${RAW}get.sh | bash -s -- ${c}${system === "cloud" ? " --virtuel-skaerm" : ""}`;
}
export const WHERE = { mac: "Åbn Terminal på Mac'en (⌘ + mellemrum, skriv “Terminal”).", windows: "Åbn PowerShell på Windows-computeren (Start → skriv “PowerShell”). Ikke som administrator.",
  linux: "Åbn en terminal på Linux-computeren.", cloud: "Log ind på serveren (Ubuntu/Debian) med SSH." };
export const AFTER = { mac: "Slå python til under Skærmoptagelse og Tilgængelighed, når macOS spørger.", windows: "Windows kan spørge, om du vil installere Python og Tesseract – svar ja.",
  linux: "Skærmstyring kræver X11. Bruger du Wayland, så vælg “… på Xorg”, når du logger ind.", cloud: "Serveren får sin egen virtuelle skærm med en browser, som du kan se og styre herfra." };

/** Denne enheds navn, som de andre enheder ser det. */
export function deviceName(ua = "", touch = 0) {
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return "iPad";
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Android-telefon" : "Android-tablet";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows-computer";
  return /Linux|CrOS/.test(ua) ? "Linux-computer" : "Browser";
}

export const TASK_STATUS = { queued: ["Venter på computeren", ""], running: ["Arbejder", "acc"], awaiting: ["Venter på dig", "warn"], done: ["Færdig", "ok"], failed: ["Mislykkedes", "bad"],
  expired: ["Blev ikke hentet", "warn"], cancelled: ["Stoppet", ""] };
export const isOpen = (t) => ["queued", "running", "awaiting"].includes(t.status);
/** Kort linje om, hvad en opgave laver lige nu. */
export function taskLine(t) {
  if (t.status === "running" && t.control === "pause") return "På pause – fortsætter, når du trykker Fortsæt";
  const last = (t.progress || []).at(-1)?.text;
  if (isOpen(t)) return last || (t.status === "queued" ? "Venter på, at computeren henter opgaven" : "I gang");
  const r = t.result || {};
  return t.error || String(r.result || r.text || r.opened || r.path || "").slice(0, 300) || last || "";
}
export const size = (n) => (n == null ? "" : n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1).replace(".", ",")} MB`);
/** Mappens fulde sti + navn (Windows bruger \). */
export const join = (dir, name) => dir + (dir.includes("\\") && !dir.includes("/") ? "\\" : "/") + name;
