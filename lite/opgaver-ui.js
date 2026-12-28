// Siden Opgaver: det, der venter på dit ja, øverst, og dine egne opgaver under.
import { approvals, isConnected } from "./account.js";
import { approvalText, fristTekst, hurtigFrist, PRIO, prioNavn } from "./opgaver.js";

export function renderOpgaver(host, { state, save, uid, esc, ic, toast, emailsInText, openComposer, download, ics, isActive }) {
  let venter = [], svarer = new Set(), prio = 2, frist = "", egen = "", tekst = "", aaben = false;
  const lokal = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  const kort = (a) => `<article class="op-ja" data-appr="${esc(a.id)}"><p>${esc(approvalText(a))}</p>
    <div class="op-ja-b"><button class="btn sub" type="button" data-svar="nej" ${svarer.has(a.id) ? "disabled" : ""}>Afvis</button><button class="btn" type="button" data-svar="ja" ${svarer.has(a.id) ? "disabled" : ""}>Godkend</button></div></article>`;
  const venterHTML = () => (venter.length ? `<section class="op-venter"><h3>Venter på dit ja <span>${venter.length}</span></h3>${venter.map(kort).join("")}</section>` : "");

  const linje = (t) => {
    const sen = !t.done && t.due && new Date(t.due) < new Date(), post = !t.done ? emailsInText(t.title) : [];
    const under = [+t.priority !== 2 && !t.done ? `<span class="${+t.priority === 1 ? "hoej" : ""}">${prioNavn(t.priority)} prioritet</span>` : "",
      t.due ? `<span class="${sen ? "sen" : ""}">${sen ? "Overskredet: " : ""}${esc(fristTekst(t.due))}</span>` : ""].filter(Boolean).join(" · ");
    return `<li class="op-l${t.done ? " faerdig" : ""}" data-id="${esc(t.id)}"><label class="op-tjek"><input type="checkbox" ${t.done ? "checked" : ""} aria-label="Udført: ${esc(t.title)}" /></label>
      <div class="op-t"><b>${esc(t.title)}</b>${under ? `<small>${under}</small>` : ""}</div>
      ${post.length ? `<button class="op-i" type="button" data-mailto aria-label="Skriv mail til ${esc(post.join(", "))}">${ic("mail", 18)}</button>` : ""}
      ${t.due && !t.done ? `<button class="op-i" type="button" data-ics aria-label="Læg i kalender">${ic("calendar", 18)}</button>` : ""}
      <button class="op-i" type="button" data-del aria-label="Slet opgaven">${ic("trash", 18)}</button></li>`;
  };

  const draw = () => {
    const aabne = state.tasks.filter((t) => !t.done).sort((a, b) => (a.priority - b.priority) || ((a.due || "9") > (b.due || "9") ? 1 : -1));
    const faerdige = state.tasks.filter((t) => t.done).slice(0, 20);
    const chip = (v, navn) => `<button type="button" data-frist="${v}" aria-pressed="${frist === v}">${navn}</button>`;
    host.innerHTML = `<div class="opg"><h2>Opgaver</h2><div id="opVenter">${venterHTML()}</div>
      <form class="op-ny${aaben ? " aaben" : ""}" id="opNy"><input id="tTitle" placeholder="Hvad skal gøres?" aria-label="Ny opgave" enterkeyhint="done" autocomplete="off" value="${esc(tekst)}" />
        <fieldset><legend>Frist</legend><div class="op-valg">${chip("", "Ingen")}${chip("idag", "I dag")}${chip("imorgen", "I morgen")}${chip("uge", "Om en uge")}${chip("egen", "Vælg tid")}</div>
          ${frist === "egen" ? `<input type="datetime-local" id="tDue" aria-label="Dato og tid" value="${esc(egen)}" />` : ""}</fieldset>
        <fieldset><legend>Prioritet</legend><div class="op-valg lige">${PRIO.map(([n, navn]) => `<button type="button" data-prio="${n}" aria-pressed="${prio === n}">${navn}</button>`).join("")}</div></fieldset>
        <button class="btn" id="tAdd" type="submit">Tilføj opgave</button></form>
      <h3>Dine opgaver</h3>${aabne.length ? `<ul class="op-liste">${aabne.map(linje).join("")}</ul>` : `<p class="op-tom">Du har ingen åbne opgaver.</p>`}
      ${faerdige.length ? `<details class="op-faerdige"><summary>Udført (${faerdige.length})</summary><ul class="op-liste">${faerdige.map(linje).join("")}</ul></details>` : ""}
      <p class="op-note">Opgaver med frist giver en påmindelse. Er appen lukket, kræver det, at notifikationer er slået til under Konto, og den kan komme op til en halv time senere.</p></div>`;
  };

  const tegnVenter = () => { const el = host.querySelector("#opVenter"); if (el) el.innerHTML = venterHTML(); };
  const hent = async () => {
    if (!isConnected()) return;
    try {
      const r = await approvals.list(); if (!isActive()) return;
      venter = (Array.isArray(r) ? r : []).filter((a) => !a.status || a.status === "pending"); tegnVenter();
    } catch (e) { console.warn("godkendelser:", e); }
  };
  const svar = async (id, ja) => {
    if (svarer.has(id)) return;
    svarer.add(id); tegnVenter();
    try {
      if (ja) { const r = await approvals.approve(id); toast(r?.ok === false ? "Godkendt, men det lykkedes ikke: " + (r.error || "ukendt fejl") : "Godkendt og udført"); }
      else { await approvals.reject(id); toast("Afvist"); }
      venter = venter.filter((a) => a.id !== id);
    } catch (e) { toast(e.message || "Det lykkedes ikke. Prøv igen."); }
    svarer.delete(id); if (isActive()) tegnVenter();
  };

  draw(); hent();
  host.addEventListener("focusin", (e) => { if (e.target.id === "tTitle" && !aaben) { aaben = true; host.querySelector("#opNy").classList.add("aaben"); } });   // frist og prioritet vises først, når man skriver
  host.oninput = (e) => { if (e.target.id === "tTitle") tekst = e.target.value; if (e.target.id === "tDue") egen = e.target.value; };
  host.onsubmit = (e) => {
    e.preventDefault();
    const title = tekst.trim(); if (!title) { host.querySelector("#tTitle").focus(); return; }
    if (frist === "egen" && !egen) { toast("Vælg dato og tid"); return; }
    const d = frist === "egen" ? new Date(egen) : hurtigFrist(frist);
    state.tasks.unshift({ id: uid(), title, priority: prio, due: d ? d.toISOString() : null, done: false, createdAt: Date.now() });
    save("tasks"); tekst = egen = frist = ""; prio = 2; aaben = false; draw();
    try { if (d && Notification.permission === "default") Notification.requestPermission(); } catch { /* ingen notifikationer her */ }
  };
  host.onclick = (e) => {
    const b = e.target.closest("button"), ap = e.target.closest("[data-appr]");
    if (ap && b?.dataset.svar) { const a = venter.find((x) => String(x.id) === ap.dataset.appr); if (a) svar(a.id, b.dataset.svar === "ja"); return; }
    if (b?.dataset.frist !== undefined) { frist = b.dataset.frist; if (frist === "egen" && !egen) egen = lokal(hurtigFrist("imorgen")); draw(); return; }
    if (b?.dataset.prio) { prio = +b.dataset.prio; draw(); return; }
    const t = state.tasks.find((x) => x.id === e.target.closest("[data-id]")?.dataset.id); if (!t) return;
    if (e.target.matches("input[type=checkbox]")) { t.done = e.target.checked; t.doneAt = Date.now(); save("tasks"); draw(); }
    else if (b?.matches("[data-del]")) { state.tasks = state.tasks.filter((x) => x.id !== t.id); save("tasks"); draw(); }
    else if (b?.matches("[data-ics]")) download(`${t.title.slice(0, 30)}.ics`, ics(t), "text/calendar");
    else if (b?.matches("[data-mailto]")) openComposer({ to: emailsInText(t.title), subject: t.title.replace(/\S+@\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 120) });
  };
}
