// SUCCESS MARKETING: kalenderen. Måned eller uge, dagens indhold ved siden af, og alt kan trækkes til en ny dag. Ren tegning og rene datofunktioner.
import { esc } from "./core.js";
import { CONTENT_TONE, monthGrid, plat } from "./marketing.js";

export const SLOTS = [["09:00", "Morgen"], ["12:00", "Middag"], ["16:00", "Eftermiddag"], ["19:00", "Aften"]];
const EDIT = ["draft", "changes", "reviewed", "awaiting", "failed"];
const pad = (n) => String(n).padStart(2, "0");
export const dkey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const noon = (key) => new Date(`${key}T12:00:00`);
export const shift = (key, days) => { const d = noon(key); d.setDate(d.getDate() + days); return dkey(d); };
export const monday = (key) => shift(key, -((noon(key).getDay() + 6) % 7));
export const movable = (c) => EDIT.includes(c.status) || c.status === "scheduled";
const time = (c) => { const t = c.published_at || c.scheduled_at; return t ? new Date(t).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" }).replace(".", ":") : ""; };
export const slotOf = (hhmm) => SLOTS.reduce((a, [t]) => (hhmm >= t ? t : a), SLOTS[0][0]);

/** Hvor havner det, når det slippes? Ugens felter har et tidspunkt; månedens dage beholder klokkeslættet (ellers kl. 9). → ISO, eller null for "uden dato". */
export function dropTime(c, day, slot = "") {
  if (!day) return null;
  return new Date(`${day}T${slot || time(c) || "09:00"}:00`).toISOString();
}
/** ISO-ugenummer. */
export function weekNo(key) { const d = noon(key); d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); const f = new Date(d.getFullYear(), 0, 4, 12); return 1 + Math.round(((d - f) / 864e5 - 3 + ((f.getDay() + 6) % 7)) / 7); }

const LETTER = { facebook: "f", instagram: "ig", linkedin: "in", wordpress: "w" };
export const badge = (p) => `<i class="mk-pf ${esc(p || "none")}" aria-hidden="true">${LETTER[p] || "·"}</i>`;
const chip = (c, tone = CONTENT_TONE[c.status]) => `<button type="button" class="mk-chip ${tone}" data-key="c${c.id}" data-do="content" data-id="${c.id}" ${movable(c) ? 'data-drag data-kind="cal"' : ""} title="${esc(c.status_name)}">${badge(c.platform)}<span><b>${esc(time(c))}</b> ${esc((c.title || c.body).slice(0, 60))}</span><em class="mk-sr">${esc(plat(c.platform))}, ${esc(c.status_name)}</em></button>`;

export function calendar(s, content) {
  const cal = s.cal, today = dkey(new Date()), shown = content.filter((c) => !cal.only || c.platform === cal.only), week = cal.view === "week", mon = monday(cal.day);
  const by = {}; for (const c of shown) { const t = c.published_at || c.scheduled_at; if (t) (by[dkey(new Date(t))] ||= []).push(c); }
  for (const k in by) by[k].sort((a, b) => time(a).localeCompare(time(b)));
  const free = shown.filter((c) => !c.scheduled_at && !c.published_at && EDIT.includes(c.status)), wd = ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"];
  const title = week ? `Uge ${weekNo(mon)}` : noon(`${cal.y}-${pad(cal.m + 1)}-15`).toLocaleDateString("da-DK", { month: "long", year: "numeric" });
  const head = (k, i) => `<button type="button" class="mk-dh ${k === today ? "today" : ""} ${k === cal.day ? "sel" : ""}" data-do="cal-day" data-id="${k}" aria-pressed="${k === cal.day}"><small>${wd[i]}</small>${noon(k).getDate()}</button>`;
  const days = [...Array(7)].map((_, i) => shift(mon, i));
  const grid = week
    ? `<div class="mk-week" data-key="w${mon}">${days.map((k, i) => `<div class="mk-wd ${k === cal.day ? "sel" : ""}">${head(k, i)}${SLOTS.map(([t, n]) => `<div class="mk-slotz" data-drop data-kind="cal" data-day="${k}" data-slot="${t}" aria-label="${n}"><small>${t}</small>${(by[k] || []).filter((c) => slotOf(time(c)) === t).map((c) => chip(c)).join("")}</div>`).join("")}</div>`).join("")}</div>`
    : `<div class="mk-month" data-key="m${cal.y}-${cal.m}">${wd.map((x) => `<span class="wd">${x}</span>`).join("")}${monthGrid(cal.y, cal.m, []).flat().map((x) => { const l = by[x.key] || []; return `<div class="mk-dayc ${x.inMonth ? "" : "out"} ${x.key === today ? "today" : ""} ${x.key === cal.day ? "sel" : ""}" data-key="d${x.key}" data-drop data-kind="cal" data-day="${x.key}"><button type="button" class="mk-dn" data-do="cal-day" data-id="${x.key}" aria-pressed="${x.key === cal.day}" aria-label="${noon(x.key).toLocaleDateString("da-DK", { day: "numeric", month: "long" })}, ${l.length} på dagen">${x.day}</button>${l.slice(0, 3).map((c) => chip(c)).join("")}${l.length > 3 ? `<small class="more">${l.length - 3} mere</small>` : ""}<span class="dots">${l.slice(0, 4).map((c) => `<i class="${CONTENT_TONE[c.status]}"></i>`).join("")}</span></div>`; }).join("")}</div>`;
  const list = by[cal.day] || [];
  return `<div class="mk-calbar"><div class="mk-row"><button type="button" class="mk-btn sq" data-do="cal" data-id="-1" aria-label="Forrige">‹</button><button type="button" class="mk-btn" data-do="cal-today">I dag</button><button type="button" class="mk-btn sq" data-do="cal" data-id="1" aria-label="Næste">›</button><b class="mk-month-t">${title}</b></div>
      <div class="mk-row"><div class="mk-seg" role="group" aria-label="Visning"><button type="button" data-do="cal-view" data-id="month" aria-pressed="${!week}">Måned</button><button type="button" data-do="cal-view" data-id="week" aria-pressed="${week}">Uge</button></div>
      <div class="mk-seg" role="group" aria-label="Vis kun">${[["", "Alle"], ["facebook", "Facebook"], ["instagram", "Instagram"], ["linkedin", "LinkedIn"], ["wordpress", "Hjemmeside"]].map(([k, n]) => `<button type="button" data-do="cal-only" data-id="${k}" aria-pressed="${cal.only === k}" aria-label="${n}">${k ? badge(k) : n}</button>`).join("")}</div></div></div>
    <div class="mk-calwrap"><div>${grid}<p class="mk-hint">Træk et opslag til en anden dag. På telefonen holder du det nede først.</p>
      <section class="mk-card" data-key="tray"><header><h3>Uden dato (${free.length})</h3><button type="button" class="mk-btn" data-do="cal-plan">Lad holdet planlægge ${week ? `uge ${weekNo(mon)}` : "ugen"}</button></header><div class="mk-tray" data-drop data-kind="cal" data-day="">${free.map((c) => chip(c)).join("") || `<p class="mk-empty">Alt har en dato.</p>`}</div></section></div>
      <aside class="mk-day" data-key="day"><h3>${noon(cal.day).toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" })}</h3>${list.length ? list.map((c) => chip(c)).join("") : `<p class="mk-empty">Intet på dagen endnu.</p>`}
        <form class="mk-form" data-form="quick" data-key="quick" data-id="${cal.day}"><div class="mk-pfs" role="group" aria-label="Platforme">${["facebook", "instagram", "linkedin"].map((p, i) => `<label><input type="checkbox" name="platform" value="${p}" ${cal.only ? (cal.only === p ? "checked" : "") : i ? "" : "checked"}>${badge(p)}<span>${plat(p)}</span></label>`).join("")}</div>
          <label class="mk-f"><span>Tekst eller idé</span><textarea name="body" rows="3" required minlength="3" placeholder="Skriv opslaget, eller skriv en idé og lad holdet gøre resten"></textarea></label>
          <label class="mk-f"><span>Klokken</span><input type="time" name="time" value="09:00" required></label>
          <div class="mk-row"><button class="mk-btn gold" name="how" value="save">Læg i kalenderen</button><button class="mk-btn" name="how" value="ai">Lad holdet skrive det</button></div></form></aside></div>`;
}
