// Fjernsyn som skærm – rene funktioner (testes i node): koder, markørens bevægelse, tekstredigering, beskeder og vejledning pr. enhed.

/** Gemmes på FJERNSYNET, når det er forbundet: { id, name, phone }. Findes den, kører appen som skærm. */
export const TV_KEY = "jarvis_tv";
/** Koden fra et QR-link (#tv=KODE), indtil telefonen har sagt ja eller nej. */
export const CODE_KEY = "jarvis_tv_code";

export const normCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
/** "ABC DEF" – let at læse højt og taste. */
export const fmtCode = (c) => normCode(c).replace(/^(.{3})(.+)$/, "$1 $2");
export const codeFromHash = (hash) => (String(hash || "").match(/^#tv=([A-Za-z0-9]{6})$/) || [])[1]?.toUpperCase() || null;
/** tv.html#s=12.jtv_… – en skærm, telefonen selv har startet (Cast). */
export function castFromHash(hash) {
  const m = String(hash || "").match(/^#s=(\d{1,12})\.(jtv_[A-Za-z0-9_-]{20,80})$/);
  return m ? { id: +m[1], secret: m[2] } : null;
}
export const appBase = (loc = globalThis.location) => (loc ? loc.origin + loc.pathname.replace(/[^/]*$/, "") : "https://renegardos.github.io/jarvis/");
export const tvUrl = (loc) => appBase(loc) + "tv.html";
/** Adressen, som den skrives på fjernsynets fjernbetjening (uden https://). */
export const tvAddress = (loc) => tvUrl(loc).replace(/^https?:\/\//, "");

/** Sider, man kan springe til fra telefonen. */
export const PAGES = [["home", "Hjem"], ["chat", "Chat"], ["code", "Webstudie"], ["dev", "Udvikling"], ["tegning", "Tegning"], ["lab", "Lab"], ["dag", "Din dag"], ["computer", "Styring"]];
export const pageName = (p) => (PAGES.find(([k]) => k === p) || [])[1] || (p ? p[0].toUpperCase() + p.slice(1) : "");

/** Fingeren på pladen → markøren på fjernsynet. Hurtige strøg flytter længere (som en bærbars pegeplade). */
export function movePointer(pos, dx, dy, size, speed = 1) {
  const v = Math.hypot(dx, dy), gain = (1.5 + Math.min(2.5, v / 10)) * speed;
  return { x: Math.min(size.w - 1, Math.max(0, pos.x + dx * gain)), y: Math.min(size.h - 1, Math.max(0, pos.y + dy * gain)) };
}

/** Læg ens bevægelser sammen, så en langsom forbindelse ikke kommer bagud. */
export function coalesce(list, msg) {
  const last = list[list.length - 1];
  if (last && last.k === msg.k && (msg.k === "move" || msg.k === "scroll")) { last.dx = (last.dx || 0) + (msg.dx || 0); last.dy = (last.dy || 0) + (msg.dy || 0); }
  else if (last && last.k === "at" && msg.k === "at") list[list.length - 1] = msg;
  else list.push(msg);
  return list;
}

const lineStart = (v, i) => v.lastIndexOf("\n", i - 1) + 1;
const lineEnd = (v, i) => { const n = v.indexOf("\n", i); return n < 0 ? v.length : n; };

/** Et skrivefelt { value, start, end } + tekst eller tast → det nye felt. Samme regler som et almindeligt tastatur. */
export function editText(f, op) {
  const value = String(f.value ?? ""), a = Math.max(0, Math.min(value.length, f.start ?? value.length)), b = Math.max(a, Math.min(value.length, f.end ?? a));
  const put = (text, s = a, e = b) => ({ value: value.slice(0, s) + text + value.slice(e), start: s + text.length, end: s + text.length });
  const at = (i) => ({ value, start: i, end: i });
  if (op.text != null) return put(String(op.text));
  switch (op.key) {
    case "Backspace": return a !== b ? put("") : a ? put("", a - 1, a) : at(0);
    case "Delete": return a !== b ? put("") : a < value.length ? put("", a, a + 1) : at(a);
    case "ArrowLeft": return at(a !== b ? a : Math.max(0, a - 1));
    case "ArrowRight": return at(a !== b ? b : Math.min(value.length, b + 1));
    case "Home": return at(lineStart(value, a));
    case "End": return at(lineEnd(value, b));
    case "ArrowUp": { const s = lineStart(value, a); if (!s) return at(0); const ps = lineStart(value, s - 1); return at(Math.min(ps + (a - s), s - 1)); }
    case "ArrowDown": { const e = lineEnd(value, b); if (e >= value.length) return at(value.length); const col = b - lineStart(value, b); return at(Math.min(e + 1 + col, lineEnd(value, e + 1))); }
    default: return { value, start: a, end: b };
  }
}

/** Telefonens skrivefelt før og efter → det, fjernsynet skal gøre (slet n tegn, skriv tekst). Virker også med diktering og autokorrektur. */
export function typed(before, after) {
  const A = Array.from(String(before)), B = Array.from(String(after));
  let i = 0; while (i < A.length && i < B.length && A[i] === B[i]) i++;
  const out = [];
  for (let n = A.length - i; n > 0; n--) out.push({ k: "key", v: "Backspace" });
  if (B.length > i) out.push({ k: "text", v: B.slice(i).join("") });
  return out;
}

const KINDS = new Set(["hello", "bye", "ping", "state", "move", "at", "tap", "down", "up", "scroll", "text", "key", "go", "zoom", "cam", "snap", "mic", "rtc", "show", "part"]);
const KEYS = new Set(["Enter", "Backspace", "Delete", "Tab", "Escape", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown", " "]);
/** En besked udefra → en sikker besked eller null. Fjernsynet gør kun det, der står her. */
export function cleanMsg(m) {
  if (!m || typeof m !== "object" || !KINDS.has(m.k)) return null;
  const num = (v, lim) => (Number.isFinite(+v) ? Math.max(-lim, Math.min(lim, +v)) : 0), str = (v, n) => String(v ?? "").slice(0, n);
  switch (m.k) {
    case "move": case "scroll": return { k: m.k, dx: num(m.dx, 4000), dy: num(m.dy, 4000) };
    case "at": return { k: "at", x: Math.abs(num(m.x, 1)), y: Math.abs(num(m.y, 1)) };
    case "tap": return { k: "tap", b: m.b === "right" ? "right" : "left", n: m.n === 2 ? 2 : 1 };
    case "up": return { k: "up", click: !!m.click, n: m.n === 2 ? 2 : 1 };
    case "text": return m.v ? { k: "text", v: str(m.v, 4000) } : null;
    case "key": { const v = str(m.v, 12); return KEYS.has(v) || /^[a-zæøå0-9]$/i.test(v) ? { k: "key", v, shift: !!m.shift, ctrl: !!m.ctrl } : null; }
    case "go": return /^[a-z0-9-]{2,30}$/.test(m.page || "") ? { k: "go", page: m.page } : null;
    case "zoom": return { k: "zoom", v: Math.max(0.8, Math.min(2, +m.v || 1)) };
    case "cam": return { k: "cam", on: !!m.on };
    case "hello": return { k: "hello", name: str(m.name, 60), c: str(m.c, 12) };
    case "ping": return { k: "ping", c: str(m.c, 12) };
    case "show": return { k: "show", kind: ["text", "img", "clear"].includes(m.kind) ? m.kind : "clear", v: str(m.v, 4000), id: str(m.id, 20), to: m.to === "chat" ? "chat" : "board" };
    case "part": return /^[a-z0-9]{4,20}$/.test(m.id || "") ? { k: "part", id: m.id, i: Math.abs(num(m.i, 400)) | 0, n: Math.abs(num(m.n, 400)) | 0, d: str(m.d, PART) } : null;
    case "rtc": return { k: "rtc", t: m.t === "answer" ? "answer" : "offer", n: num(m.n, 1e6), c: str(m.c, 12), sdp: str(m.sdp, 20000) };
    case "state": return { k: "state", page: str(m.page, 30), w: num(m.w, 20000), h: num(m.h, 20000), edit: !!m.edit, label: str(m.label, 80), cam: !!m.cam, camErr: str(m.camErr, 160), voice: !!m.voice,
      zoom: +m.zoom || 1, note: str(m.note, 200), board: !!m.board };
    default: return { k: m.k };
  }
}

export const LINK_TEXT = { connecting: "Forbinder …", direct: "Direkte forbindelse", relay: "Via serveren (lidt langsommere)", offline: "Fjernsynet svarer ikke", closed: "Afbrudt" };

/** Hvad denne enhed selv kan, når hele appen skal op på et fjernsyn. Bruges til at vise den rigtige vejledning øverst. */
export function ways(ua = "", { presentation = false, touch = 0 } = {}) {
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1), mac = /Macintosh/.test(ua) && !ios, android = /Android/.test(ua);
  const chrome = /Chrome\//.test(ua) && !/Edg\//.test(ua);
  const list = [{ k: "kode", title: "Smart-TV, Google TV eller computer ved fjernsynet", best: !ios && !mac }];
  list.push({ k: "airplay", title: "Apple TV eller fjernsyn med AirPlay", best: ios || mac, own: ios ? "Kontrolcenter → Skærmdublering" : mac ? "Kontrolcenter → Skærmdublering" : "" });
  list.push({ k: "cast", title: "Chromecast", button: chrome, own: android ? "Chromes menu ⋮ → Cast, eller Google Home → Cast skærm" : "" });
  return list.sort((a, b) => (b.best ? 1 : 0) - (a.best ? 1 : 0));
}

/** Kort, ærlig forklaring, når kameraet ved fjernsynet ikke kan bruges. */
export function camError(name = "") {
  if (/NotAllowed|Security/.test(name)) return "Fjernsynets browser har ikke fået lov til at bruge kameraet. Sig ja på fjernsynet, når den spørger.";
  if (/NotFound|Overconstrained/.test(name)) return "Der er ikke noget kamera på den enhed, der viser Jarvis på fjernsynet.";
  if (/NotReadable|Abort/.test(name)) return "Kameraet bruges af et andet program på den enhed.";
  return "Kameraet kan ikke bruges i denne browser.";
}

// ---------- kast noget op: et billede deles i stykker, der kan gå gennem både den direkte forbindelse og postkassen
export const PART = 12000;
export const MAX_IMG = 3_000_000;
/** Et billede (data-URL) → beskeder: stykkerne og til sidst "vis". to = "board" (hele skærmen) eller "chat" (vedhæftet til Jarvis). */
export function imageMsgs(dataUrl, to = "board", id = Math.random().toString(36).slice(2, 10)) {
  const d = String(dataUrl || "");
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(d) || d.length > MAX_IMG) return [];
  const n = Math.ceil(d.length / PART), out = [];
  for (let i = 0; i < n; i++) out.push({ k: "part", id, i, n, d: d.slice(i * PART, (i + 1) * PART) });
  return [...out, { k: "show", kind: "img", id, to }];
}
/** Saml stykkerne igen på fjernsynet. store = Map. Returnerer billedet, når det sidste stykke er kommet – ellers null. */
export function takePart(store, m) {
  if (m.n < 1 || m.i >= m.n) return null;
  if (!store.has(m.id)) { if (store.size >= 3) store.delete(store.keys().next().value); store.set(m.id, { n: m.n, got: new Map() }); }
  const e = store.get(m.id); if (e.n !== m.n) return null;
  e.got.set(m.i, m.d);
  if (e.got.size < e.n) return null;
  const d = Array.from({ length: e.n }, (_, i) => e.got.get(i)).join("");
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(d) && d.length <= MAX_IMG ? d : null;
}

// ---------- hænderne foran telefonens kamera som mus: pegefingeren flytter markøren, knib = klik, knib og flyt = træk
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/** Ét kamerabillede videre. hands = MediaPipes håndpunkter (0–1, ikke spejlvendt). Returnerer { st, msgs } til fjernsynet. Ren funktion. */
export function handPointer(st = {}, hands = [], t = 0) {
  const lm = hands[0], msgs = [];
  if (!lm || lm.length < 21) {
    if (st.pinch && t - (st.seen || 0) > 400) { msgs.push({ k: "up" }); return { st: { seen: st.seen }, msgs }; }   // hånden forsvandt midt i et træk: slip
    return { st, msgs };
  }
  const size = Math.max(1e-6, dist(lm[0], lm[9])), gap = dist(lm[4], lm[8]) / size;
  const pinch = st.pinch ? gap < 0.5 : gap < 0.32;                                   // to tærskler, så et knib ikke flimrer
  // Midten af billedet (15 % kant) svarer til hele skærmen, så man ikke skal række helt ud. Spejlvendt som i et spejl.
  const p = pinch || st.pinch ? { x: (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 } : lm[8];
  const nx = Math.min(1, Math.max(0, (1 - p.x - 0.15) / 0.7)), ny = Math.min(1, Math.max(0, (p.y - 0.15) / 0.7));
  const k = st.x == null ? 1 : pinch ? 0.25 : 0.4;                                    // blød bevægelse; ekstra rolig under knib
  const x = st.x == null ? nx : st.x + (nx - st.x) * k, y = st.y == null ? ny : st.y + (ny - st.y) * k;
  const next = { x, y, pinch, seen: t, since: st.since, sx: st.sx, sy: st.sy, drag: st.drag };
  if (pinch && !st.pinch) { next.since = t; next.sx = x; next.sy = y; next.drag = false; }
  if (pinch && !next.drag && (t - next.since > 350 || Math.hypot(x - next.sx, y - next.sy) > 0.04)) { next.drag = true; msgs.push({ k: "at", x: next.sx, y: next.sy }, { k: "down" }); }
  if (!pinch || next.drag) { if (st.x == null || Math.hypot(x - (st.ox ?? -1), y - (st.oy ?? -1)) > 0.002) { msgs.push({ k: "at", x: +x.toFixed(4), y: +y.toFixed(4) }); next.ox = x; next.oy = y; } else { next.ox = st.ox; next.oy = st.oy; } }
  else { next.ox = st.ox; next.oy = st.oy; }
  if (!pinch && st.pinch) msgs.push(st.drag ? { k: "up" } : { k: "tap" });
  return { st: next, msgs };
}

// ---------- udvidet skærm: computerens mus glider over kanten og ind på fjernsynet, som en ekstra skærm ved siden af
export const EDGES = { right: "til højre", left: "til venstre", top: "over" };
/** Musen rammer kanten mod fjernsynet → hvor på fjernsynet den kommer ind. p = { x, y } i vinduet, win/tv = { w, h }. null = ikke ved kanten. */
export function edgeEnter(edge, p, win, tv) {
  if (edge === "right" && p.x >= win.w - 1) return { x: 0, y: (p.y / win.h) * tv.h };
  if (edge === "left" && p.x <= 0) return { x: tv.w - 1, y: (p.y / win.h) * tv.h };
  if (edge === "top" && p.y <= 0) return { x: (p.x / win.w) * tv.w, y: tv.h - 1 };
  return null;
}
/** Et museryk på fjernsynet. Returnerer { pos } eller { back: { x, y } }, når musen er trukket tilbage over kanten til computeren. Ren funktion. */
export function edgeMove(edge, pos, dx, dy, win, tv, speed = 1.5) {
  const x = pos.x + dx * speed, y = pos.y + dy * speed, slack = 12;
  if (edge === "right" && x < -slack) return { back: { x: win.w - 3, y: (Math.min(tv.h, Math.max(0, y)) / tv.h) * win.h } };
  if (edge === "left" && x > tv.w + slack) return { back: { x: 2, y: (Math.min(tv.h, Math.max(0, y)) / tv.h) * win.h } };
  if (edge === "top" && y > tv.h + slack) return { back: { x: (Math.min(tv.w, Math.max(0, x)) / tv.w) * win.w, y: 2 } };
  return { pos: { x: Math.min(tv.w - 1, Math.max(0, x)), y: Math.min(tv.h - 1, Math.max(0, y)) } };
}
/** Det, der bliver trukket (DataTransfer-lignende: { files, html, uri, text }) → hvad fjernsynet skal vise. Ren funktion. */
export function dropKind(d) {
  const img = (d.files || []).find((f) => /^image\//.test(f.type || ""));
  if (img) return { kind: "file", file: img };
  const src = (String(d.html || "").match(/<img[^>]+src=["']([^"']+)["']/i) || [])[1] || (/\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(d.uri || "") ? d.uri : "") || (/^data:image\//.test(d.uri || "") ? d.uri : "");
  if (src) return { kind: "img", src };
  const text = String(d.text || d.uri || "").trim();
  return text ? { kind: "text", text: text.slice(0, 4000) } : null;
}
