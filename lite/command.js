// Kontrolcenteret (rene funktioner): samler rigtige tal fra serveren, AI-motoren, enheden og appens egne data
// til ét overblik. Intet her finder på tal – mangler en kilde, siges det som "ikke tilgængelig".

/** Tilstande for kernen i midten (fra pulsen) + fejl, hvis serveren eller AI'en er nede. */
export const CORE_TEXT = {
  idle: "Klar", thinking: "Tænker", streaming: "Svarer", listening: "Lytter", speaking: "Taler",
  acting: "Udfører", waiting: "Venter på dig", error: "Offline",
};
export function coreState(pulseState, { serverDown = false, aiDown = false } = {}) {
  if (pulseState && pulseState !== "idle") return pulseState;
  return serverDown || aiDown ? "error" : "idle";
}

const pct = (a, b) => (b > 0 ? Math.max(0, Math.min(100, Math.round((a / b) * 100))) : null);

/**
 * Målere til systemmonitoren – kun det, der faktisk kan måles.
 * env: { latencyMs, storage:{usage,quota}, deviceMemory, cores, heap:{used,limit}, net:{type,downlink,rtt}, online }
 * → [{id, label, value, pct|null, sub, tone}]
 */
export function monitorRows(env = {}) {
  const out = [];
  const L = env.latencyMs;
  out.push({ id: "latency", label: "Server", value: L == null ? "—" : `${Math.round(L)} ms`, pct: L == null ? null : Math.min(100, Math.round(L / 20)),
    sub: L == null ? "Ikke målt" : L < 400 ? "Svartid · hurtig" : L < 1500 ? "Svartid · normal" : "Svartid · langsom", tone: L == null ? "idle" : L < 400 ? "ok" : L < 1500 ? "warn" : "bad" });
  const s = env.storage;
  const sp = s ? pct(s.usage, s.quota) : null;
  out.push({ id: "storage", label: "Lager", value: sp == null ? "—" : `${sp}%`, pct: sp,
    sub: s ? `${mb(s.usage)} af ${mb(s.quota)} på enheden` : "Ikke tilgængelig i denne browser", tone: sp == null ? "idle" : sp < 80 ? "ok" : "warn" });
  const h = env.heap;
  const hp = h ? pct(h.used, h.limit) : null;
  out.push({ id: "memory", label: "RAM", value: hp == null ? (env.deviceMemory ? `${env.deviceMemory} GB` : "—") : `${hp}%`, pct: hp,
    sub: hp != null ? `Appens hukommelse · ${mb(h.used)}` : env.deviceMemory ? `Enheden har ca. ${env.deviceMemory} GB · forbrug kan ikke ses her` : "Ikke tilgængelig i denne browser", tone: hp == null ? "idle" : hp < 75 ? "ok" : "warn" });
  const n = env.net;
  out.push({ id: "net", label: "Netværk", value: env.online === false ? "Offline" : n?.downlink ? `${n.downlink} Mb/s` : env.online ? "Online" : "—", pct: env.online === false ? 0 : n?.downlink ? Math.min(100, Math.round(n.downlink * 5)) : null,
    sub: env.online === false ? "Ingen forbindelse" : n?.type ? `${String(n.type).toUpperCase()}${n.rtt ? ` · ${n.rtt} ms` : ""}` : "Hastighed kan ikke ses i denne browser", tone: env.online === false ? "bad" : "ok" });
  out.push({ id: "cpu", label: "CPU", value: env.cores ? `${env.cores} kerner` : "—", pct: null,
    sub: "Belastning kan ikke måles fra en browser – se Jarvis til Mac eller egen AI-server", tone: "idle" });
  return out;
}
const mb = (b) => (b == null ? "?" : b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);

/**
 * Agentoversigten: hver agent med status ud fra de opgaver, der kører lige nu.
 * agents: [{key,name,description,enabled,calls,icon}] fra /api/agents · snap: /api/jobs/live
 */
export function agentCards(agents = [], snap = null, limit = 6) {
  const busy = new Map();
  for (const j of snap?.active || []) {
    const k = j.agent; if (!k) continue;
    const cur = busy.get(k);
    if (!cur || rank(j.status) > rank(cur.status)) busy.set(k, j);
  }
  const rows = agents.map((a) => {
    const j = busy.get(a.key);
    const status = !a.enabled ? "disabled" : j ? (j.status === "waiting_approval" ? "waiting" : j.status === "queued" ? "planning" : "working") : "standby";
    return { key: a.key, name: a.name || a.key, icon: a.icon || "", status, task: taskLabel(j?.goal), calls: a.calls || 0, model: j?.model || "" };
  });
  const order = { working: 0, waiting: 1, planning: 2, standby: 3, disabled: 4 };
  rows.sort((a, b) => order[a.status] - order[b.status] || b.calls - a.calls);
  return rows.slice(0, limit);
}
const rank = (s) => ({ running: 3, reviewing: 3, retrying: 3, waiting_steps: 2, waiting_approval: 2, queued: 1 }[s] || 0);
export const AGENT_STATUS = { working: "Arbejder", waiting: "Venter på dig", planning: "I kø", standby: "Klar", disabled: "Slået fra" };

/**
 * Dagens tidslinje: kalenderaftaler og opgaver med frist i dag, sorteret efter tid.
 * tasks: appens opgaver [{title,due,done}] · events: [{title|summary, start}] · now: Date
 */
export function timeline(tasks = [], events = [], now = new Date()) {
  const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const today = day(now), out = [];
  for (const e of events || []) {
    const raw = e.start?.dateTime || e.start?.date || e.start;
    const t = raw ? new Date(raw) : null;
    if (!t || isNaN(t) || day(t) !== today) continue;
    const allDay = typeof raw === "string" && raw.length <= 10;
    out.push({ kind: "event", title: e.title || e.summary || "Aftale", at: t, time: allDay ? "Hele dagen" : hm(t), state: !allDay && t < now ? "done" : "next" });
  }
  for (const t of tasks || []) {
    if (t.done || !t.due) continue;
    const d = String(t.due);
    if (d.slice(0, 10) > today) continue;
    const at = d.length > 10 ? new Date(d) : null;
    out.push({ kind: "task", title: t.title || t.text || "Opgave", at: at || new Date(today + "T23:59"), time: d.slice(0, 10) < today ? "Forsinket" : at ? hm(at) : "I dag", state: d.slice(0, 10) < today ? "late" : "todo" });
  }
  out.sort((a, b) => (a.state === "late") - (b.state === "late") || a.at - b.at);
  return out.slice(0, 8);
}
const hm = (d) => `${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}`;

/** Den levende strøm: notifikationer, opgaver der venter på dig, fejlede opgaver og systemadvarsler – nyeste først. */
export function feedItems({ notifications = [], snap = null, systemRows = [], approvals = [], skipDown = false } = {}) {
  const out = [];
  // Når forbindelsen er nede, står det ÉT sted (statuslinjen øverst) – ikke også som fejl her
  if (skipDown) systemRows = systemRows.filter((r) => r.tone !== "bad");
  // Handlinger, en agent vil udføre, og som venter på dit ja – de kan besvares direkte i strømmen
  for (const a of approvals) out.push({ level: "warn", title: a.summary || `${a.agent || "En agent"} vil bruge ${a.tool || "et værktøj"}`, sub: a.reason || "", approve: a.id, go: "", ts: a.created_at || "" });
  for (const r of systemRows) if (r.tone === "bad" || r.tone === "warn") out.push({ level: r.tone === "bad" ? "error" : "warn", title: `${r.name}: ${r.text}`, sub: r.hint || "", go: "system", ts: "" });
  for (const j of snap?.active || []) if (j.status === "waiting_approval" && !approvals.length) out.push({ level: "warn", title: "Venter på dit ja", sub: j.goal, go: "live", ts: j.created_at || "" });
  for (const j of (snap?.recent || []).slice(0, 4)) if (j.error && j.status !== "cancelled") out.push({ level: "error", title: `Fejlede: ${j.name || j.agent}`, sub: j.goal, go: "live", ts: j.finished_at || "" });
  for (const n of notifications.slice(0, 8)) out.push({ level: n.level === "error" ? "error" : n.level === "warning" || n.level === "warn" ? "warn" : "info", title: n.title, sub: n.body || "", go: n.link || "", ts: n.ts || "", read: n.read });
  return out.slice(0, 7);
}

/** Én samlet besked, når noget grundlæggende er nede (serveren eller AI-motoren) – ellers null. Ren funktion. */
export function outage({ online = true, logged = false, backend = null, gateway = null, rows = [] } = {}) {
  if (online === false) return { text: "Du er offline", sub: "Jarvis viser det, der ligger på telefonen, og henter resten, når nettet er tilbage." };
  const bad = (rows || []).filter((r) => r.tone === "bad");
  const server = (logged && !!backend?.error) || bad.some((r) => /server/i.test(r.name || "")),
    ai = (!!gateway && !gateway.ok && gateway.reason !== "old") || bad.some((r) => /AI|chat/i.test(r.name || ""));
  if (server && ai) return { text: "Jarvis kan ikke nå serveren og AI-motoren", sub: "Prøver igen af sig selv hvert minut." };
  if (server) return { text: "Serveren svarer ikke", sub: "Agenter, mail og synkronisering venter. Prøver igen af sig selv hvert minut." };
  if (ai) return { text: "AI-motoren svarer ikke", sub: "Chatten kan være langsom eller fejle. Prøver igen af sig selv." };
  if (bad.length) return { text: `${bad[0].name}: ${bad[0].text}`, sub: bad[0].hint || "Se System for detaljer." };
  return null;
}

/** Hukommelsen i tal: i alt, pr. type, og hvor mange der venter på godkendelse. */
export function memorySummary(stats) {
  if (!stats?.groups) return null;
  const by = {};
  let total = 0;
  for (const g of stats.groups) { by[g.kind] = (by[g.kind] || 0) + g.count; total += g.count; }
  const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 4);
  return { total, top, pending: stats.pending || 0 };
}

/** Kernelisten øverst til venstre. */
export function coreRows({ pulseState = "idle", memTotal = null, voice = "off", agentsWorking = 0, aiReady = null, aiTotal = null, system = null } = {}) {
  return [
    { id: "core", label: "AI-kerne", value: CORE_TEXT[pulseState] || "Klar", tone: pulseState === "error" ? "bad" : "ok", go: "live" },
    { id: "memory", label: "Hukommelse", value: memTotal == null ? "Ikke tilgængelig" : `${memTotal.toLocaleString("da-DK")} gemt`, tone: memTotal == null ? "idle" : "ok", go: "know" },
    { id: "voice", label: "Stemme", value: voice === "off" ? "Klar" : voice === "listening" || voice === "hearing" ? "Lytter" : voice === "speaking" ? "Taler" : "Tænker", tone: "ok", go: "voice" },
    { id: "agents", label: "Agenter", value: `${agentsWorking} arbejder`, tone: agentsWorking ? "busy" : "ok", go: "agents" },
    { id: "llm", label: "AI-modeller", value: aiTotal == null ? "Tjekker…" : `${aiReady} af ${aiTotal} klar`, tone: aiTotal == null ? "idle" : aiReady ? "ok" : "bad", go: "more" },
    { id: "system", label: "System", value: system?.text || "Tjekker…", tone: system?.tone || "idle", go: "system" },
  ];
}

/** Hurtige kommandoer – hver én udfører noget rigtigt. */
export const QUICK = [
  { id: "task", label: "Ny opgave", icon: "plus", go: "tasks" },
  { id: "voice", label: "Start stemmechat", icon: "mic", go: "voice" },
  { id: "plan", label: "Analysér mit projekt", icon: "spark", ask: "Analysér mit projekt Jarvis: hvad virker, hvad fejler, og hvad bør jeg gøre som det næste? Lav en plan." },
  { id: "perf", label: "Tjek systemets ydelse", icon: "pulse", go: "system" },
  { id: "routine", label: "Kør en rutine", icon: "repeat", go: "routines" },
  { id: "agent", label: "Opret en agent", icon: "bot", go: "agents" },
];

/** Panelerne i kontrolcenteret på forsiden – de kan flyttes og skjules. "cards" er skillet: dine egne kort står dér. */
export const PANELS = { orb: "Kernen", core: "AI-kerne", feed: "Live-strøm", agents: "Agenter", mon: "Systemmonitor", mem: "Hukommelse", llm: "AI-modeller", time: "Dagens tidslinje", quick: "Hurtige kommandoer" };
const CARDS = "cards";
// Standard (v2, dec. 2026): kernen og det der venter på dig øverst – så dine kort – så agenterne.
// Systemets tal (AI-kerne, systemmonitor, hukommelse, AI-modeller) bor på System-siden og kan hentes ind med ✎.
const DEFAULT_ORDER = ["orb", "feed", CARDS, "agents", "core", "mon", "mem", "llm", "time", "quick"];
const DEFAULT_HIDDEN = ["core", "mon", "mem", "llm", "time", "quick"];
/** Versionen af standardopstillingen. Gemte opstillinger fra før v2 erstattes én gang af den nye, kortere forside. */
export const LAYOUT_V = 2;
export const currentSaved = (saved) => (saved && saved.v === LAYOUT_V ? saved : null);
/** Gemt opstilling → gyldig rækkefølge, skjulte paneler, og hvad der står over/under dine kort. Ren funktion. */
export function panelLayout(saved) {
  const ids = [...Object.keys(PANELS), CARDS];
  let order = (saved?.order || DEFAULT_ORDER).filter((k) => ids.includes(k));
  // Ældre gemte opstillinger kendte ikke skillet: dine kort sættes ind efter kernen og live-strømmen
  if (!order.includes(CARDS)) { const at = Math.max(order.indexOf("orb"), order.indexOf("feed"), order.indexOf("agents")) + 1 || 3; order.splice(Math.min(at, order.length), 0, CARDS); }
  order = [...new Set([...order, ...DEFAULT_ORDER.filter((k) => ids.includes(k))])];
  const hidden = (saved ? saved.hidden || [] : DEFAULT_HIDDEN).filter((k) => k !== CARDS && ids.includes(k));
  const seq = order.filter((k) => !hidden.includes(k)), cut = seq.indexOf(CARDS);
  return { order, hidden, seq, shown: seq.filter((k) => k !== CARDS), top: seq.slice(0, cut), below: seq.slice(cut + 1) };
}
/** Flyt et panel ét trin (også forbi dine kort). dir: -1 op, +1 ned. Ren funktion. */
export function movePanel(layout, id, dir) {
  const seq = layout.seq, i = seq.indexOf(id), j = i + dir;
  if (id === CARDS || i < 0 || j < 0 || j >= seq.length) return layout;
  const s2 = [...seq]; [s2[i], s2[j]] = [s2[j], s2[i]];
  return panelLayout({ order: [...s2, ...layout.hidden], hidden: layout.hidden });
}
export const togglePanel = (layout, id, show) => panelLayout({ order: layout.order, hidden: show ? layout.hidden.filter((k) => k !== id) : [...new Set([...layout.hidden, id])] });

/** Kort, læsbar opgavetekst: "Tjek-ind som Sekretær. Dit mål: Hold …" → "Tjek-ind: Hold …" (første sætning). Ren funktion. */
export function taskLabel(goal) {
  let t = String(goal || "").replace(/\s+/g, " ").trim();
  const m = /^Tjek-ind som [^.]{1,40}\.\s*(?:Dit mål:\s*)?(.*)$/i.exec(t);
  if (m) t = "Tjek-ind: " + (m[1].split(/(?<=[.!?])\s/)[0] || "").trim();
  return t.length > 110 ? t.slice(0, 107).trimEnd() + "…" : t;
}
/** Agentens ikon: serveren sender et ikonnavn ("calendar"); egne agenter kan have en emoji. Ren funktion → {name} eller {text}. */
export function agentIcon(v) {
  const s = String(v || "").trim();
  if (!s) return { name: "bot" };
  if (/^[a-z][a-z0-9_-]*$/.test(s)) return { name: { sparkles: "spark", brain: "brain" }[s] || s };
  return { text: [...s].slice(0, 2).join("") };
}
