// Selvkørende udvikling: Jarvis finder selv forbedringer (din ønskeliste, GitHub, nettet) og bygger dem.
// Kortet ligger øverst i Udvikling. Arbejdet sker på serveren, også når appen er lukket.
import { $, esc, toast } from "./core.js";
import { selfdev } from "./account.js";

let A = null, busy = false, open = false;

/** Én linje om, hvad der sker lige nu. */
export function autoLine(a) {
  if (!a) return "Henter…";
  if (a.current) return `Arbejder på: ${a.current.title}`;
  if (a.waiting?.length) return `${a.waiting.length} ${a.waiting.length === 1 ? "forbedring venter" : "forbedringer venter"} på dig`;
  if (!a.on) return "Slået fra";
  return a.publish ? "Til – udgiver selv små ændringer" : "Til – du godkender hver ændring";
}

/** "i dag kl. 14.05" / "24. dec. kl. 9.30" */
export function when(iso, now = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const t = `${d.getHours()}.${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === now.toDateString() ? `i dag kl. ${t}` : `${d.toLocaleDateString("da-DK", { day: "numeric", month: "short" })} kl. ${t}`;
}

export function autoHTML(a, isBusy = false) {
  if (!a) return `<p class="muted">Henter…</p>`;
  return `
    <label class="switch"><input type="checkbox" data-auto="on" ${a.on ? "checked" : ""}> <span>Jarvis udvikler sig selv<small class="muted">Højst én ny forbedring i døgnet. Finder idéer på din ønskeliste, GitHub og nettet.</small></span></label>
    <label class="switch"><input type="checkbox" data-auto="publish" ${a.publish ? "checked" : ""} ${a.on ? "" : "disabled"}> <span>Udgiv selv dine ønsker, når alle tests er grønne<small class="muted">Idéer fra GitHub og nettet og ændringer i sikkerhedsfiler venter altid på dit tryk.</small></span></label>
    ${(a.waiting || []).map((w) => `<div class="da-wait"><div><b>${esc(w.title)}</b><small class="muted">${esc(w.why || "Testene er grønne")}</small></div>
      <button class="btn sm" type="button" data-open="${esc(w.branch)}">Se og udgiv</button></div>`).join("")}
    <label class="da-lab">Hvad skal Jarvis blive bedre til?
      <textarea data-auto="goal" rows="2" maxlength="1500" placeholder="Fx: hurtigere tilbud til Success Cleaning og færre tryk på telefonen">${esc(a.goal || "")}</textarea></label>
    <div class="da-lab">Ønskeliste <small class="muted">laves først, én ad gangen</small>
      ${(a.wishes || []).map((w, i) => `<div class="da-wish"><span>${esc(w)}</span><button class="btn ghost sm" type="button" data-rmwish="${i}" aria-label="Fjern ønsket">Fjern</button></div>`).join("")}
      <form class="da-add"><input name="wish" maxlength="3000" placeholder="Skriv et ønske eller indsæt et GitHub-link" aria-label="Nyt ønske"><button class="btn sub sm" type="submit">Tilføj</button></form></div>
    <div class="row da-run"><button class="btn sm" type="button" data-run ${isBusy ? "disabled" : ""}>${isBusy ? "Arbejder… (kan tage et par minutter)" : a.current ? "Tag næste skridt nu" : "Find og byg en forbedring nu"}</button></div>
    ${a.log?.length ? `<details class="da-log"><summary>Hvad har Jarvis lavet?</summary>${a.log.slice(0, 12).map((l) => `<div><small class="muted">${esc(when(l.at))}</small> ${esc(l.text)}</div>`).join("")}</details>` : ""}`;
}

export async function mountAuto(slot, { openBranch }) {
  if (!slot) return;
  const paint = () => {
    if (!slot.isConnected) return;
    slot.innerHTML = `<details class="card da-card" ${open ? "open" : ""}><summary><b>Selvkørende udvikling</b><span class="muted">${esc(autoLine(A))}</span></summary><div class="da-body">${autoHTML(A, busy)}</div></details>`;
    slot.querySelector("details").ontoggle = (e) => { if (e.target === slot.querySelector(".da-card")) open = e.target.open; };
    slot.querySelectorAll("input[data-auto]").forEach((i) => (i.onchange = () => set({ [i.dataset.auto]: i.checked })));
    const goal = slot.querySelector("textarea[data-auto]");
    if (goal) goal.onchange = () => set({ goal: goal.value }, "Gemt");
    slot.querySelectorAll("[data-rmwish]").forEach((b) => (b.onclick = () => set({ remove_wish: +b.dataset.rmwish })));
    slot.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => openBranch(b.dataset.open)));
    const f = slot.querySelector(".da-add");
    if (f) f.onsubmit = (e) => { e.preventDefault(); const w = f.wish.value.trim(); if (w.length > 2) set({ wish: w }, "Ønsket er på listen"); };
    const run = slot.querySelector("[data-run]");
    if (run) run.onclick = async () => {
      busy = true; paint();
      try { const r = await selfdev.autoRun(); A = r.auto; toast(r.log || "Færdig", 6000); }
      catch (e) { toast(e.status ? e.message : "Jarvis arbejder videre på serveren. Se loggen om et par minutter.", 6000); }
      busy = false; paint();
    };
  };
  const set = async (body, msg) => {
    try { A = await selfdev.autoSet(body); if (msg) toast(msg); } catch (e) { toast(e.message, 5000); }
    paint();
  };
  paint();
  try { A = await selfdev.auto(); paint(); }
  catch (e) { if (slot.isConnected && !A) slot.innerHTML = ""; }
}
