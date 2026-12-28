// Mønstergenkendelse: Jarvis lægger mærke til dine vaner og foreslår at automatisere dem.
// Alt beregnes på enheden ud fra en lokal aktivitetslog (synkroniseres ikke). Kan slås fra og slettes.
// Forslagene gør aldrig noget selv – du trykker "Slå til", og så oprettes en rutine på serveren.

export const MAX_EVENTS = 2000;
const DAY = 86400000;
const WD = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];
const VIEW_NAME = { tasks: "Opgaver", home: "Overblik", voice: "Tale", meeting: "Møder", know: "Viden", chat: "Chat", agents: "Agenter" };
const BRIEF_VIEWS = new Set(["tasks", "home"]);

/** Normaliserer en tekst så små forskelle ("Hvad skal jeg i dag?" / "hvad skal jeg i dag") tæller som det samme. */
export const norm = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
const dayKey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const weekKey = (ts) => Math.floor((ts - 4 * DAY) / (7 * DAY));        // uger starter mandag (1.1.1970 var torsdag)
const pad = (n) => String(n).padStart(2, "0");

/** Tilføjer en hændelse til loggen (muterer og returnerer listen; ældste smides ud). */
export function record(log, kind, key, at = Date.now()) {
  if (!key) return log;
  log.push({ t: at, k: kind, v: String(key).slice(0, 160) });
  if (log.length > MAX_EVENTS) log.splice(0, log.length - MAX_EVENTS);
  return log;
}

/** 5 minutter før et tidspunkt i minutter efter midnat → [time, minut]. */
function before(mins, lead = 5) { const m = (mins - lead + 1440) % 1440; return [Math.floor(m / 60), m % 60]; }

/** Typisk tidspunkt (minutter efter midnat): medianen, så én sen dag ikke trækker skævt. */
function typical(stamps) {
  const ms = stamps.map((t) => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); }).sort((a, b) => a - b);
  return ms[Math.floor(ms.length / 2)];
}
const clock = (mins) => `${Math.floor(mins / 60)}:${pad(mins % 60)}`;
const onlyWeekdays = (stamps) => stamps.every((t) => { const d = new Date(t).getDay(); return d >= 1 && d <= 5; });

/** Finder vaner og returnerer forslag. events: [{t,k,v}], tasks: state.tasks, opts.shortcuts/dismissed. */
export function analyze(events = [], tasks = [], { now = Date.now(), dismissed = [], windowDays = 28 } = {}) {
  const since = now - windowDays * DAY;
  const recent = events.filter((e) => e.t >= since && e.t <= now);
  const out = [];
  const skip = new Set(dismissed);

  // 1) Samme side åbnet omkring samme tid på mindst 4 forskellige dage → tilbyd et overblik lige før
  const views = new Map();
  for (const e of recent.filter((e) => e.k === "view" && BRIEF_VIEWS.has(e.v))) {
    const h = new Date(e.t).getHours();
    const key = `${h}`;
    (views.get(key) || views.set(key, []).get(key)).push(e.t);
  }
  for (const [, stamps] of views) {
    const days = new Set(stamps.map(dayKey));
    if (days.size < 4) continue;
    const tm = typical(stamps), h = Math.floor(tm / 60), [bh, bm] = before(tm);
    const wk = onlyWeekdays(stamps);
    const id = `brief:${h}:${wk ? "wd" : "all"}`;
    if (skip.has(id)) continue;
    out.push({
      id, type: "routine", strength: days.size,
      text: `Du tjekker ofte dine opgaver omkring kl. ${clock(tm)}${wk ? " på hverdage" : ""}. Skal Jarvis sende dig et overblik kl. ${bh}:${pad(bm)}?`,
      automation: { name: "Morgenoverblik", kind: "daily_report", cron: `${bm} ${bh} * * ${wk ? "1-5" : "*"}`, config: {} },
    });
    break;   // ét overbliks-forslag er nok
  }

  // 2) Samme spørgsmål i chatten på mindst 3 forskellige dage → svaret kan komme automatisk
  const asks = new Map();
  for (const e of recent.filter((e) => e.k === "ask")) {
    const n = norm(e.v);
    if (n.length < 6 || n.split(" ").length > 14) continue;
    (asks.get(n) || asks.set(n, { text: e.v, stamps: [] }).get(n)).stamps.push(e.t);
  }
  for (const [n, { text, stamps }] of [...asks].sort((a, b) => b[1].stamps.length - a[1].stamps.length)) {
    const days = new Set(stamps.map(dayKey));
    if (days.size < 3) continue;
    const id = `ask:${n}`;
    if (skip.has(id)) continue;
    const tm = typical(stamps), [bh, bm] = before(tm), wk = onlyWeekdays(stamps);
    out.push({
      id, type: "routine", strength: days.size,
      text: `Du spørger ofte “${text.slice(0, 60)}” omkring kl. ${clock(tm)}. Skal Jarvis sende svaret automatisk kl. ${bh}:${pad(bm)}${wk ? " på hverdage" : ""}?`,
      automation: { name: text.slice(0, 60), kind: "agent_prompt", cron: `${bm} ${bh} * * ${wk ? "1-5" : "*"}`, config: { prompt: text } },
    });
    if (out.filter((s) => s.id.startsWith("ask:")).length >= 2) break;
  }

  // 3) Samme opgave oprettet samme ugedag i mindst 3 forskellige uger → fast ugentlig påmindelse
  const byTitle = new Map();
  for (const t of tasks || []) {
    if (!t?.createdAt || t.createdAt < now - 12 * 7 * DAY) continue;
    const n = norm(t.title);
    if (n.length < 3) continue;
    (byTitle.get(n) || byTitle.set(n, { title: t.title, stamps: [] }).get(n)).stamps.push(t.createdAt);
  }
  for (const [n, { title, stamps }] of byTitle) {
    const wds = stamps.map((t) => new Date(t).getDay());
    const wd = wds.sort((a, b) => wds.filter((x) => x === a).length - wds.filter((x) => x === b).length).pop();
    const weeks = new Set(stamps.filter((t) => new Date(t).getDay() === wd).map(weekKey));
    if (weeks.size < 3) continue;
    const id = `task:${n}`;
    if (skip.has(id)) continue;
    out.push({
      id, type: "routine", strength: weeks.size,
      text: `Du opretter “${title.slice(0, 60)}” hver ${WD[wd]}. Skal Jarvis minde dig om det automatisk kl. 8?`,
      automation: { name: `Husk: ${title.slice(0, 50)}`, kind: "notify", cron: `0 8 * * ${wd}`, config: { message: title } },
    });
  }
  return out.sort((a, b) => b.strength - a.strength).slice(0, 6);
}

/** Overblik til visning: hvornår og hvad du bruger Jarvis mest til. */
export function insights(events = [], now = Date.now(), windowDays = 28) {
  const recent = events.filter((e) => e.t >= now - windowDays * DAY);
  const hours = new Array(24).fill(0);
  const views = {};
  for (const e of recent) {
    hours[new Date(e.t).getHours()]++;
    if (e.k === "view") views[e.v] = (views[e.v] || 0) + 1;
  }
  const peak = hours.indexOf(Math.max(...hours));
  const top = Object.entries(views).filter(([k]) => k !== "home").sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([k, n]) => ({ view: k, name: VIEW_NAME[k] || k, count: n }));
  return { events: recent.length, activeDays: new Set(recent.map((e) => dayKey(e.t))).size,
    peakHour: recent.length ? peak : null, top, hours };
}

/**
 * De steder, du bruger mest og senest. events = aktivitetsloggen ({ t, k: "view"|"tool", v: sted }).
 * Nye besøg vejer tungest; ét enkelt besøg tæller ikke, så rækkefølgen ikke hopper rundt.
 * → [{ key, n, last, score }]. Ren funktion.
 */
export function topPlaces(events = [], { now = Date.now(), n = 6, skip = ["home"], days = 30 } = {}) {
  const m = new Map();
  for (const e of events || []) {
    if ((e.k !== "view" && e.k !== "tool") || skip.includes(e.v)) continue;
    const age = (now - e.t) / 864e5; if (!(age >= 0 && age <= days)) continue;
    const x = m.get(e.v) || { key: e.v, n: 0, last: 0, score: 0 };
    x.n++; x.last = Math.max(x.last, e.t); x.score += age < 1 ? 4 : age < 3 ? 2.5 : age < 7 ? 1.5 : 1; m.set(e.v, x);
  }
  return [...m.values()].filter((x) => x.n >= 2).sort((a, b) => b.score - a.score || b.last - a.last).slice(0, n);
}
