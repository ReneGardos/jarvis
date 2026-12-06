// Skycomputer: Jarvis' egen virtuelle computer i skyen (serveren starter en isoleret desktop med Chrome hos E2B).
// Renés computer behøver ikke være tændt. Han kan se skærmen live og selv tage over (fx for at logge ind).
// Køb, betaling, afsendelse, sletning og tilmelding stopper og spørger først; adgangskoder og kortdata skriver Jarvis aldrig.
import { esc } from "./core.js";

const SLOW = { timeoutMs: 290000 };
const STATUS_TXT = { faerdig: "Færdig", godkend: "Venter på dit ja", spoergsmaal: "Har et spørgsmål", pause: "Holder pause", klar: "Klar", arbejder: "Arbejder" };

export function resultHtml(r) {
  const steps = (r.trin || []).filter((t) => t.beskrivelse).slice(-8);
  return `${r.billede ? `<img class="cmp-shot" src="${esc(r.billede)}" alt="Skycomputerens skærm"/>` : ""}
    ${r.side?.url ? `<p class="muted" style="font-size:12px;margin:4px 0">${esc(r.side.titel || "")} – ${esc(r.side.url)}</p>` : ""}
    ${steps.length ? `<details><summary>${steps.length} trin</summary><ol style="font-size:12.5px">${steps.map((t) => `<li>${esc(t.beskrivelse)} <span class="muted">→ ${esc(t.resultat || "")}</span></li>`).join("")}</ol></details>` : ""}
    <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">
      ${r.status === "godkend" ? `<button class="btn sm" data-skypc="ja" type="button">Ja, gør det</button><button class="btn sub sm" data-skypc="nej" type="button">Nej</button>` : ""}
      ${r.view_url ? `<button class="btn sub sm" data-skyview="${esc(r.view_url)}" type="button">Se skærmen live</button>` : ""}
      ${r.live_url ? `<a class="btn ghost sm" href="${esc(r.live_url)}" target="_blank" rel="noopener">Tag over selv</a>` : ""}
      ${["pause"].includes(r.status) ? `<button class="btn sub sm" data-skypc="fortsaet" type="button">Fortsæt</button>` : ""}
      <button class="btn ghost sm" data-skypc="stop" type="button">Sluk</button></div>
    ${r.tid_tilbage_min != null ? `<p class="muted" style="font-size:11.5px">Maskinen slukker af sig selv om ca. ${r.tid_tilbage_min} min. Den har ingen af dine filer eller logins.</p>` : ""}`;
}

export async function runCloudPc(a, api) {
  if (a.stop) { const r = await api.post("/api/cloudpc/stop", {}); return { ok: true, text: r.tekst || "Slukket" }; }
  const body = { opgave: a.opgave ? String(a.opgave) : null, godkend: typeof a.godkend === "boolean" ? a.godkend : null, ny: !!a.ny };
  let r;
  try { r = await api.post("/api/cloudpc/run", body, SLOW); }
  catch (e) { return { ok: false, text: /E2B/i.test(e.message || "") ? e.message : `Skycomputeren svarede ikke: ${e.message}` }; }
  return { ok: true, text: `${STATUS_TXT[r.status] || r.status}: ${r.tekst || ""}`, html: resultHtml(r) };
}

function openViewer(url) {
  const ov = document.createElement("div");
  ov.className = "plan-viewer"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", "Skycomputerens skærm");
  ov.innerHTML = `<button class="btn sub sm plan-close" type="button">Luk</button><iframe src="${esc(url)}" title="Skycomputer live" style="width:100%;height:100%;border:0;background:#000" allow="clipboard-read; clipboard-write"></iframe>`;
  const close = () => { ov.remove(); document.removeEventListener("keydown", key); };
  const key = (e) => { if (e.key === "Escape") close(); };
  ov.querySelector(".plan-close").onclick = close; document.addEventListener("keydown", key);
  document.body.appendChild(ov);
}

if (typeof document !== "undefined") document.addEventListener("click", async (e) => {
  const v = e.target.closest?.("[data-skyview]");
  if (v) return openViewer(v.dataset.skyview);
  const b = e.target.closest?.("[data-skypc]"); if (!b) return;
  const { api } = await import("./account.js");
  const post = (p, body, o) => api(p, { method: "POST", body, ...o });
  const kind = b.dataset.skypc, box = b.closest(".ctl-res, .content, .action") || b.parentElement;
  b.disabled = true; const old = b.textContent; b.textContent = "Arbejder…";
  try {
    const r = await runCloudPc(kind === "stop" ? { stop: true } : kind === "fortsaet" ? {} : { godkend: kind === "ja" }, { post });
    const holder = document.createElement("div"); holder.className = "skypc-res";
    holder.innerHTML = `<p style="font-size:13px">${esc(r.text)}</p>${r.html || ""}`;
    box.appendChild(holder);
  } catch (err) { b.textContent = "⚠️ " + (err.message || "Fejl"); return; }
  b.textContent = old; b.disabled = false;
});
