// Proaktiv brief: Jarvis kigger selv på dagens opgaver, vagter og fakturaer
// og siger til – uden at man skal spørge. Alt beregnes lokalt, så det er øjeblikkeligt.
import { state } from "./core.js";
const esc = (s) => String(s ?? "").replace(/[&<>]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[m]));

export function proactiveBrief() {
  const now = new Date(), today = now.toISOString().slice(0, 10), hour = now.getHours();
  const hej = hour < 10 ? "Godmorgen" : hour < 18 ? "Goddag" : "Godaften";
  const name = (state.settings.profile?.navn || "").split(" ")[0];
  const tasks = state.tasks || [];
  const overdue = tasks.filter((t) => !t.done && t.due && t.due.slice(0, 10) < today);
  const dueToday = tasks.filter((t) => !t.done && t.due && t.due.slice(0, 10) === today);
  const b = state.business || {};
  const jobsToday = (b.jobs || []).filter((j) => (j.dato || "") === today && j.status !== "faktureret");
  const unpaid = (b.invoices || []).filter((i) => i.status !== "betalt");
  const unpaidSum = unpaid.reduce((s, i) => s + (i.linjer || []).reduce((a, l) => a + (+l.antal || 0) * (+l.pris || 0), 0) * 1.25, 0);
  const items = [];
  if (overdue.length) items.push({ t: "warn", txt: `${overdue.length} opgave${overdue.length > 1 ? "r" : ""} er overskredet` });
  if (dueToday.length) items.push({ t: "acc", txt: `${dueToday.length} opgave${dueToday.length > 1 ? "r" : ""} forfalder i dag` });
  if (jobsToday.length) items.push({ t: "acc", txt: `${jobsToday.length} vagt/opgave i kalenderen i dag` });
  if (unpaid.length) items.push({ t: "warn", txt: `${unpaid.length} ubetalt faktura${unpaid.length > 1 ? "er" : ""}${unpaidSum ? ` – ${Math.round(unpaidSum).toLocaleString("da-DK")} kr.` : ""}` });
  return { hej, name, items };
}

export function briefCardHTML() {
  const { hej, name, items } = proactiveBrief();
  if (!items.length) return "";
  return `<div class="brief" id="brief">
    <div class="brief-head"><b>${hej}${name ? ", " + esc(name) : ""} — her er dagen</b><button class="x" id="briefX" aria-label="Luk">✕</button></div>
    <div class="brief-items">${items.map((i) => `<div class="brief-item ${i.t}">${esc(i.txt)}</div>`).join("")}</div>
  </div>`;
}
