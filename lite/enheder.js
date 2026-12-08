// Enheder på hjemmenetværket (TV, radio, højttalere, hvidevarer …). Rene funktioner – ingen DOM, ingen netværk.
// Selve søgningen og styringen sker på hjemmebasen (en computer, der står derhjemme – se mac/jarvis_mac/net.py);
// appen når den gennem Jarvis-serveren, så det virker også, når telefonen ikke er på hjemmets wifi.

export const KIND_ICON = { tv: "image", speaker: "volume", appliance: "box", hub: "home", printer: "file", light: "bulb", computer: "cpu", smart: "bolt", other: "grid" };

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
