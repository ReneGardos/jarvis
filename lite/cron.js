// Oversætter mellem "hver hverdag kl. 7" og cron-udtryk (serveren bruger standard 5-felts cron, dansk tid).
const WD = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];
const pad = (n) => String(n).padStart(2, "0");

export const FREQS = { daily: "Hver dag", weekdays: "Hverdage", weekly: "En gang om ugen", hourly: "Hver time", webhook: "Kun når den kaldes udefra" };

/** { freq, time:"07:30", weekday:1 } → "30 7 * * 1-5" */
export function cronFrom({ freq = "daily", time = "07:00", weekday = 1 } = {}) {
  const [h, m] = String(time).split(":").map((x) => Math.max(0, parseInt(x, 10) || 0));
  const H = Math.min(h, 23), M = Math.min(m, 59);
  if (freq === "webhook") return "webhook";                  // serveren planlægger den ikke; den startes via sin webhook
  if (freq === "hourly") return `${M} * * * *`;
  if (freq === "weekdays") return `${M} ${H} * * 1-5`;
  if (freq === "weekly") return `${M} ${H} * * ${Math.min(6, Math.max(0, +weekday || 0))}`;
  return `${M} ${H} * * *`;
}

/** Cron → dansk tekst for de mønstre appen selv laver; andet vises som det er. */
export function describeCron(expr) {
  if (expr === "webhook") return "Kun når den kaldes udefra (webhook)";
  const p = String(expr || "").trim().split(/\s+/);
  if (p.length !== 5) return expr || "";
  const [m, h, dom, mon, dow] = p;
  if (dom !== "*" || mon !== "*" || !/^\d+$/.test(m)) return expr;
  if (h === "*" && dow === "*") return `Hver time (minut ${m})`;
  if (!/^\d+$/.test(h)) return expr;
  const at = `kl. ${pad(h)}:${pad(m)}`;
  if (dow === "*") return `Hver dag ${at}`;
  if (dow === "1-5") return `Hverdage ${at}`;
  if (/^\d$/.test(dow)) return `Hver ${WD[+dow % 7]} ${at}`;
  return expr;
}

/** { freq, time, weekday } ud fra et cron-udtryk appen har lavet (til redigering). */
export function parseCron(expr) {
  const p = String(expr || "").trim().split(/\s+/);
  if (p.length !== 5) return null;
  const [m, h, , , dow] = p;
  const time = `${pad(h === "*" ? 0 : h)}:${pad(m)}`;
  if (h === "*") return { freq: "hourly", time, weekday: 1 };
  if (dow === "1-5") return { freq: "weekdays", time, weekday: 1 };
  if (/^\d$/.test(dow)) return { freq: "weekly", time, weekday: +dow };
  return { freq: "daily", time, weekday: 1 };
}
