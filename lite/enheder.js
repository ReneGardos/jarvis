// Enheder på hjemmenetværket (TV, radio, højttalere, hvidevarer …). Rene funktioner – ingen DOM, ingen netværk.
// Selve søgningen og styringen sker på hjemmebasen (en computer, der står derhjemme – se mac/jarvis_mac/net.py);
// appen når den gennem Jarvis-serveren, så det virker også, når telefonen ikke er på hjemmets wifi.

export const KIND_ICON = { tv: "image", speaker: "volume", appliance: "box", hub: "home", printer: "file", light: "bulb", computer: "cpu", smart: "bolt", other: "grid",
  phone: "chat", tablet: "book", camera: "eye", router: "globe", nas: "layers", console: "play", plug: "bolt", thermostat: "weather", sensor: "spark",
  lock: "lock", alarm: "shield", cover: "home" };

/** Knapper på en enhed, ud fra hvad hjemmebasen siger den kan. */
export function buttonsFor(dev) {
  const can = new Set(dev?.can || []);
  const out = [];
  if (can.has("on")) out.push({ id: "on", label: "Tænd", command: "on" });
  if (can.has("off")) out.push({ id: "off", label: "Sluk", command: "off" });
  if (can.has("play")) out.push({ id: "play", label: "Afspil", command: "play" });
  if (can.has("pause")) out.push({ id: "pause", label: "Pause", command: "pause" });
  if (can.has("stop")) out.push({ id: "stop", label: "Stop", command: "stop" });
  if (can.has("volume") || can.has("volume_step")) {
    out.push({ id: "down", label: "Lyd −", command: "volume_down" });
    out.push({ id: "up", label: "Lyd +", command: "volume_up" });
  }
  if (can.has("mute")) out.push({ id: "mute", label: "Lydløs", command: "mute" });
  if (can.has("key")) out.push({ id: "home", label: "Hjem", command: "key", value: "home" }, { id: "back", label: "Tilbage", command: "key", value: "back" });
  if (can.has("mirror")) out.push({ id: "mirror", label: "Del Mac-skærm", action: "net_mirror" });
  return out;
}

export const canPlay = (dev) => (dev?.can || []).includes("play_url");
export const isUsable = (dev) => (dev?.can || []).some((c) => c !== "via_ha");

/** Det brugeren skrev i afspil-feltet: en adresse eller navnet på en radiokanal. */
export function playArgs(device, text) {
  const t = String(text || "").trim();
  if (!t) return null;
  if (/^https?:\/\/\S+$/i.test(t)) return { device, url: t };
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return null;            // file:, javascript: osv. – aldrig
  return { device, radio: t.slice(0, 60) };
}

/** Chat-værktøjets "goer" → handling på hjemmebasen. Returnerer {action, args} eller {error}. */
export function chatCommand(a = {}) {
  const device = String(a.enhed || a.device || "").trim().slice(0, 80);
  const raw = String(a.goer || a["gør"] || a.kommando || a.command || "").trim().toLowerCase();
  const value = a.vaerdi ?? a["værdi"] ?? a.value;
  if (!device) return { error: "Hvilken enhed?" };
  const MAP = { "tænd": "on", taend: "on", on: "on", sluk: "off", off: "off", afspil: "play", play: "play", start: "play", pause: "pause", stop: "stop",
    "næste": "next", naeste: "next", next: "next", forrige: "previous", previous: "previous", lydstyrke: "volume", volume: "volume", lyd: "volume",
    "skru op": "volume_up", op: "volume_up", volume_up: "volume_up", "skru ned": "volume_down", ned: "volume_down", volume_down: "volume_down",
    "lydløs": "mute", mute: "mute", "lyd til": "unmute", unmute: "unmute", status: "status", knap: "key", key: "key" };
  if (["radio", "kanal"].includes(raw)) return value ? { action: "net_play", args: { device, radio: String(value).slice(0, 60) } } : { error: "Hvilken radiokanal?" };
  if (["stream", "vis", "afspil adresse", "url", "cast"].includes(raw) || (raw === "afspil" && value)) {
    const p = playArgs(device, value);
    return p ? { action: "net_play", args: p } : { error: "Hvad skal afspilles? Giv en adresse (https://…) eller navnet på en radiokanal." };
  }
  if (["del skærm", "del_skaerm", "skærmdeling", "skaermdeling", "mirror", "del skaerm"].includes(raw)) return { action: "net_mirror", args: { device } };
  const command = MAP[raw];
  if (!command) return { error: `Jeg kender ikke “${raw}”. Prøv: tænd, sluk, afspil, pause, stop, lydstyrke, skru op, skru ned, lydløs, radio, stream, del skærm.` };
  if (command === "volume") {
    const n = Number(String(value ?? "").replace(",", ".").replace("%", ""));
    if (!Number.isFinite(n) || String(value ?? "").trim() === "") return { error: "Hvilken lydstyrke (0–100)?" };
    return { action: "net_control", args: { device, command, value: Math.max(0, Math.min(100, Math.round(n))) } };
  }
  if (command === "key") return { action: "net_control", args: { device, command, value: String(value || "").toLowerCase() } };
  return { action: "net_control", args: { device, command } };
}

/** Kort tekst til chatten efter en handling. */
export function resultText(action, args, r = {}) {
  const name = r.device || args.device;
  if (action === "net_play") return `${name} afspiller nu ${r.playing || args.radio || args.url}${r.note ? ` (${r.note})` : ""}`;
  if (action === "net_mirror") return `Mac'ens skærm deles til ${name}${r.result ? `: ${String(r.result).slice(0, 160)}` : ""}`;
  if (args.command === "status") {
    const bits = [r.playing && `afspiller ${r.playing}`, r.state && `tilstand ${r.state}`, r.volume != null && `lydstyrke ${r.volume}`, r.muted && "lydløs"].filter(Boolean);
    return `${name}: ${bits.join(", ") || "ingen oplysninger"}`;
  }
  const said = { on: "er tændt", off: "er slukket", play: "afspiller", pause: "er sat på pause", stop: "er stoppet", next: "næste", previous: "forrige",
    volume: `lydstyrke ${r.volume ?? args.value}`, volume_up: `lyden er skruet op${r.volume != null ? ` (${r.volume})` : ""}`,
    volume_down: `lyden er skruet ned${r.volume != null ? ` (${r.volume})` : ""}`, mute: "er lydløs", unmute: "har lyd igen", key: `knap: ${args.value}` }[args.command] || "udført";
  return `${name}: ${said}${r.note ? ` – ${r.note}` : ""}`;
}

/** Fejl fra hjemmebasen → en besked, man kan handle på. */
export function friendlyError(msg) {
  const m = String(msg || "");
  if (/Ukendt handling: net_|slået fra på denne/i.test(m)) return "Hjemmebasen kører en ældre version. Kør kommandoen fra “Tilføj hjemmebase” igen på computeren derhjemme – så opdaterer den sig selv.";
  if (/expired|Ikke hentet|offline/i.test(m)) return "Hjemmebasen svarer ikke. Computeren derhjemme skal være tændt og på nettet.";
  return m || "Det lykkedes ikke";
}

/** Vælg hjemmebase: den, der er online – helst en, der har meldt, at den kan finde enheder. */
export function pickHub(devices = []) {
  const act = devices.filter((d) => d.status === "active");
  const net = (d) => (d.capabilities || []).includes("net_scan");
  return act.find((d) => d.online && net(d)) || act.find((d) => d.online) || act.find(net) || act[0] || null;
}

/** Kommandoen til en hjemmebase, der ikke er en Mac (Raspberry Pi, Linux). */
export const hubCommand = (code) => `curl -fsSL https://raw.githubusercontent.com/ReneGardos/jarvis/main/mac/hub.sh | bash -s -- ${code}`;

/** Gruppér til visning: det, der kan styres, først. */
export function groupDevices(list = []) {
  const order = ["tv", "speaker", "appliance", "hub", "light", "smart", "printer", "computer", "other"];
  const title = { tv: "TV og streaming", speaker: "Radio og højttalere", appliance: "Hvidevarer", hub: "Smarthjem", light: "Lys", smart: "Smarte enheder",
    printer: "Printere", computer: "Computere", other: "Andet på netværket" };
  return order.map((k) => ({ kind: k, title: title[k], items: list.filter((d) => (order.includes(d.kind) ? d.kind : "other") === k) })).filter((g) => g.items.length);
}

/** Linjer til chatten: hvilke enheder kender Jarvis (så modellen bruger de rigtige navne). */
export function devicesCtx(list = []) {
  const usable = list.filter(isUsable).slice(0, 14);
  return usable.length ? `Enheder derhjemme: ${usable.map((d) => `${d.name} (${d.kind_label || d.kind})`).join(", ")}` : "";
}

// ====================================================================== Universal Device Manager 2.0 (registret i skyen)
export const CAT_ORDER = ["tv", "speaker", "light", "plug", "thermostat", "cover", "appliance", "camera", "sensor", "lock", "alarm", "hub", "smart",
  "printer", "computer", "nas", "router", "console", "phone", "tablet", "other"];
export const CAT_TITLE = { tv: "TV og streaming", speaker: "Radio og højttalere", light: "Lys", plug: "Kontakter og stik", thermostat: "Varme",
  cover: "Porte og gardiner", appliance: "Hvidevarer", camera: "Kameraer", sensor: "Sensorer", lock: "Låse", alarm: "Alarmer", hub: "Smarthjem",
  smart: "Smarte enheder", printer: "Printere", computer: "Computere", nas: "Lager (NAS)", router: "Netværk", console: "Spillekonsoller",
  phone: "Telefoner", tablet: "Tablets", other: "Ukendte enheder" };
export const LEVEL = { 1: "Søgning", 2: "Læse", 3: "Styre", 4: "Følsom", 5: "Kritisk" };

/** Søg og filtrér i registret. Ren funktion. */
export function filterDevices(list = [], { q = "", category = "", status = "", bridge = "" } = {}) {
  const ql = String(q).trim().toLowerCase();
  return list.filter((d) => (!category || d.category === category) && (!bridge || String(d.bridge_id) === String(bridge))
    && (!status || (status === "online" ? d.online : status === "offline" ? !d.online : status === "styrbar" ? d.controllable : status === "ukendt" ? d.category === "other" : true))
    && (!ql || [d.name, d.discovered_name, d.ip, d.hostname, d.manufacturer, d.model, d.category_label, d.mac, d.bridge].join(" ").toLowerCase().includes(ql)));
}

/** Gruppér registret efter kategori i fast rækkefølge. */
export function groupByCategory(list = []) {
  return CAT_ORDER.map((k) => ({ kind: k, title: CAT_TITLE[k], items: list.filter((d) => (CAT_ORDER.includes(d.category) ? d.category : "other") === k) }))
    .filter((g) => g.items.length);
}

/** Netværkskort: hver bro i midten af sin egen "ø", enhederne i en ring om den (kun den relation vi faktisk kender). */
export function mapLayout(bridges = [], devices = [], { w = 720, h = 420 } = {}) {
  const n = Math.max(1, bridges.length), nodes = [], links = [];
  bridges.forEach((b, i) => {
    const cx = Math.round((w / n) * (i + 0.5)), cy = Math.round(h / 2);
    nodes.push({ id: `b${b.id}`, kind: "bridge", x: cx, y: cy, label: b.name, online: !!b.online });
    const mine = devices.filter((d) => d.bridge_id === b.id).sort((x, y) => CAT_ORDER.indexOf(x.category) - CAT_ORDER.indexOf(y.category));
    const per = 14, rings = Math.ceil(mine.length / per) || 1;
    const maxR = Math.min(w / n / 2 - 24, h / 2 - 24);
    mine.forEach((d, j) => {
      const ring = Math.floor(j / per), inRing = Math.min(per, mine.length - ring * per);
      const r = Math.max(48, maxR * ((ring + 1) / rings)), a = (2 * Math.PI * (j % per)) / inRing - Math.PI / 2 + ring * 0.3;
      const x = Math.round(cx + r * Math.cos(a)), y = Math.round(cy + r * Math.sin(a));
      nodes.push({ id: `d${d.id}`, kind: d.category, x, y, label: d.name, online: !!d.online, device: d.id });
      links.push({ from: `b${b.id}`, to: `d${d.id}`, online: !!d.online && !!b.online });
    });
  });
  return { nodes, links, w, h };
}

/** Find enheden, brugeren mener ("stue-tv", "tv'et", "radioen", id). Returnerer {device} eller {error}. */
export function resolveDevice(list = [], want = "") {
  const w = String(want || "").trim().toLowerCase();
  if (!list.length) return { error: "Jeg kender ingen enheder endnu – bed mig finde enhederne først" };
  if (!w) return { error: "Hvilken enhed? " + list.slice(0, 10).map((d) => d.name).join(", ") };
  let hits = list.filter((d) => String(d.id) === w || d.name.toLowerCase() === w || (d.ip && d.ip === w));
  if (!hits.length) hits = list.filter((d) => d.name.toLowerCase().includes(w) || w.includes(d.name.toLowerCase()));
  if (!hits.length) {
    const KIND = { tv: "tv", "tv'et": "tv", fjernsyn: "tv", fjernsynet: "tv", radio: "speaker", radioen: "speaker", højttaler: "speaker",
      højttaleren: "speaker", højttalerne: "speaker", lys: "light", lyset: "light", lampe: "light", lampen: "light", printer: "printer",
      printeren: "printer", kamera: "camera", kameraet: "camera", termostat: "thermostat", ovn: "appliance", ovnen: "appliance" };
    const words = w.split(/[\s\-_]+/).filter((x) => x.length > 1);
    hits = list.filter((d) => words.some((x) => `${d.name} ${d.manufacturer || ""} ${d.model || ""}`.toLowerCase().includes(x)));
    if (!hits.length) { const kinds = new Set(words.map((x) => KIND[x]).filter(Boolean)); hits = list.filter((d) => kinds.has(d.category)); }
  }
  if (hits.length > 1) { const on = hits.filter((d) => d.controllable && d.online); if (on.length === 1) hits = on; }
  if (hits.length === 1) return { device: hits[0] };
  if (!hits.length) return { error: `Jeg kender ingen enhed, der hedder “${want}”. Jeg kender: ${list.slice(0, 10).map((d) => d.name).join(", ")}` };
  return { error: `Flere enheder passer: ${hits.slice(0, 8).map((d) => d.name).join(", ")}. Hvilken?` };
}

/** Chat-kommando (chatCommand) → kommando til skyens API. */
export function toServerCommand(c) {
  if (!c || c.error) return null;
  if (c.action === "net_mirror") return { command: "mirror" };
  if (c.action === "net_play") return { command: "play_url", ...(c.args.url ? { url: c.args.url } : {}), ...(c.args.radio ? { radio: c.args.radio } : {}) };
  return { command: c.args.command, ...(c.args.value !== undefined ? { value: c.args.value } : {}) };
}

/** Skyens svar på en kommando → ærlig tekst. Siger aldrig "udført" uden broens bekræftelse. */
export function commandOutcome(r = {}, name = "") {
  const n = r.device_name || name || "Enheden";
  if (r.request_status === "awaiting_approval" || (r.status === "awaiting" && r.approval === "pending"))
    return { ok: false, pending: true, text: `${n}: det er en følsom handling, så den venter på din godkendelse under Enheder → Godkendelser. Intet er gjort endnu.` };
  if (r.status === "done") {
    const res = r.result || {};
    return { ok: true, text: resultText(r.action, { ...(r.args || {}), device: n }, { ...res, device: n }) };
  }
  if (r.status === "failed") return { ok: false, text: `${n}: ${friendlyError(r.error)}` };
  if (r.status === "expired") return { ok: false, text: `${n}: broen hentede ikke kommandoen i tide. Er computeren derhjemme tændt?` };
  if (r.status === "cancelled") return { ok: false, text: `${n}: kommandoen blev annulleret` };
  return { ok: false, pending: true, text: `${n}: kommandoen er sendt, men broen har ikke bekræftet den endnu. Se resultatet under Enheder.` };
}

/** Kort tekst om registret til chatten (filter: online/offline/styrbare/printer …). */
export function registryText(list = [], filter = "") {
  const f = String(filter || "").toLowerCase();
  const items = f === "offline" ? list.filter((d) => !d.online) : f === "online" ? list.filter((d) => d.online)
    : /styr/.test(f) ? list.filter((d) => d.controllable) : CAT_ORDER.includes(f) ? list.filter((d) => d.category === f) : list;
  if (!items.length) return f ? `Ingen enheder passer (${f}).` : "Registret er tomt – bed mig finde enhederne først.";
  const nets = [...new Set(items.map((d) => d.bridge).filter(Boolean))];
  return `${items.length} enheder${f ? ` (${f})` : ""}${nets.length > 1 ? ` på ${nets.length} netværk` : ""}:\n` + items.slice(0, 30).map((d) =>
    `• ${d.name} – ${d.category_label}${d.manufacturer ? ` (${d.manufacturer}${d.model ? " " + d.model : ""})` : ""}${d.online ? "" : " · offline"}`
    + `${nets.length > 1 ? ` · ${d.bridge}` : ""}${d.controllable ? "" : " · kan kun ses"}`).join("\n") + (items.length > 30 ? `\n… og ${items.length - 30} mere` : "");
}

/** Engangsnøgle, så samme kommando aldrig sendes to gange (dobbelttryk, genforbindelse). */
export function idemKey(prefix = "app") {
  const r = (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9-]/g, "");
  return `${prefix}-${r}`.slice(0, 64);
}
