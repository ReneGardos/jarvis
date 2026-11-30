// Self-edit: Jarvis kan ændre sit eget UDSEENDE og sin OPFØRSEL live – på din enhed, med din godkendelse.
// CSS-ændringer lægges i et <style>; JS-ændringer køres i en try/catch. Alt gemmes lokalt (state.patches)
// og lægges på igen ved opstart. Permanent, delt på tværs af enheder kommer via GitHub-token (server) senere.
import { $, esc, generate, save, state, stripActions, toast, uid } from "./core.js";

const SYS = `Du er Jarvis' self-edit-motor. Brugeren beder om en ændring af appen (en PWA bygget med vanilla HTML/CSS/JS).
Returnér KUN gyldig JSON uden markdown: {"type":"css"|"js","code":"...","explain":"kort dansk forklaring"}.
Regler:
- Foretræk ALTID "css" til udseende: farver, størrelser, afstand, skrifttype, runding, skygger. Det er sikrest.
- Brug kun "css"-selektorer der findes i appen, fx: :root (variabler --accent, --bg, --text, --line), body, .btn, .msg, .msg.user, .msg.bot, .card, #tabs, .jorb, .chip. Du må gerne overskrive CSS-variabler, fx :root{--accent:#D4AF37}.
- Brug kun "js" hvis opførsel SKAL ændres. Hold det kort og sikkert. Rør ALDRIG sikkerhed, netværk, nøgler, brugerens data eller localStorage/IndexedDB. Slet aldrig noget. Ingen fetch til ukendte domæner.
- "code" skal være ren CSS (uden <style>) eller ren JS (uden <script>). "explain" er én kort dansk sætning.`;

let pending = null; // seneste forslag, der venter på godkendelse

export async function proposeSelfEdit(request) {
  const raw = await generate(
    [{ role: "system", content: SYS }, { role: "user", content: request }],
    { json: true, temperature: 0.2, max_tokens: 900 },
  );
  let obj;
  try { obj = JSON.parse(raw); } catch { const m = raw.match(/\{[\s\S]*\}/); obj = m ? JSON.parse(m[0]) : null; }
  if (!obj || !obj.code || (obj.type !== "css" && obj.type !== "js")) throw new Error("Kunne ikke lave en gyldig ændring – prøv at formulere det anderledes.");
  return { id: uid(), type: obj.type, code: String(obj.code).trim(), explain: String(obj.explain || "").trim(), ts: Date.now() };
}

// Byg (eller genopbyg) alle CSS-tilpasninger i ét <style>
function applyCSS() {
  let el = document.getElementById("jarvisPatch");
  if (!el) { el = document.createElement("style"); el.id = "jarvisPatch"; document.head.appendChild(el); }
  el.textContent = (state.patches || []).filter((p) => p.type === "css").map((p) => `/* ${p.id} */\n${p.code}`).join("\n\n");
}
// Kør én JS-tilpasning sikkert
function runJS(p) { try { new Function(p.code)(); } catch (e) { console.warn("self-edit JS fejl:", e); toast("En tilpasning fejlede og blev sprunget over"); } }

// Kaldes ved opstart: læg CSS på og kør JS-tilpasninger én gang
export function applyPatches() {
  applyCSS();
  (state.patches || []).filter((p) => p.type === "js").forEach(runJS);
}

export function acceptPatch(p) {
  state.patches = state.patches || [];
  state.patches.push(p); save("patches");
  if (p.type === "css") applyCSS(); else runJS(p);
}
export function removePatch(id) {
  state.patches = (state.patches || []).filter((p) => p.id !== id); save("patches");
  applyCSS(); // JS-ændringer forsvinder først ved næste genindlæsning (vi fjerner dem ikke midt i kørsel)
}
export function resetPatches() { state.patches = []; save("patches"); applyCSS(); }

// ---------------- UI (bruges i Indstillinger) ----------------
export function selfEditCardHTML() {
  return `<div class="card"><h3 style="margin-top:0">Selv-redigering (self-edit) <span class="badge acc">nu</span></h3>
    <p class="muted" style="font-size:12.5px">Bed Jarvis ændre sit eget udseende eller opførsel. Den viser ændringen – <b>du godkender</b>. Gemmes på din enhed, og du kan fortryde når som helst. (Permanent på tværs af enheder kommer med GitHub-token senere.)</p>
    <div class="row"><input id="seReq" class="grow" placeholder="fx 'gør accentfarven guld (#D4AF37)' eller 'større tekst i chatten'" /><button class="btn" id="seGo">Foreslå</button></div>
    <div id="sePrev" style="margin-top:8px"></div>
    <div id="seList" style="margin-top:8px"></div>
    <button class="btn sub" id="seReset" style="margin-top:8px">Nulstil alle tilpasninger</button></div>`;
}

export function wireSelfEdit() {
  const drawList = () => {
    const ps = state.patches || [];
    $("#seList").innerHTML = ps.length
      ? `<div class="sub" style="margin-bottom:4px">Aktive tilpasninger (${ps.length}):</div>` + ps.map((p) =>
        `<div class="item" data-id="${p.id}"><div class="body"><b>${p.type.toUpperCase()}</b> ${esc(p.explain || "")}
          <div class="sub" style="white-space:pre-wrap;font-family:ui-monospace,monospace;font-size:11px;opacity:.8">${esc(p.code.slice(0, 160))}${p.code.length > 160 ? "…" : ""}</div></div>
          <button class="x" data-del title="Fjern">✕</button></div>`).join("")
      : `<div class="empty">Ingen tilpasninger endnu.</div>`;
  };
  drawList();

  $("#seGo").onclick = async () => {
    const req = $("#seReq").value.trim(); if (!req) return;
    const prev = $("#sePrev"); const btn = $("#seGo");
    btn.disabled = true; btn.textContent = "Tænker…"; prev.innerHTML = `<span class="work">✍️ Laver ændringen…</span>`;
    try {
      pending = await proposeSelfEdit(req);
      prev.innerHTML = `<div class="result"><div style="margin-bottom:6px">${esc(pending.explain || "Ændring klar")} <span class="badge ${pending.type === "css" ? "ok" : "warn"}">${pending.type.toUpperCase()}</span></div>
        <pre style="white-space:pre-wrap;font-size:11.5px;max-height:160px;overflow:auto;margin:0 0 8px">${esc(pending.code)}</pre>
        <div class="row"><button class="btn" id="seOk">✓ Godkend</button><button class="btn sub" id="seCancel">Fortryd</button></div></div>`;
      $("#seOk").onclick = () => { acceptPatch(pending); $("#seReq").value = ""; prev.innerHTML = ""; pending = null; drawList(); toast("Ændring er lagt på ✓"); };
      $("#seCancel").onclick = () => { prev.innerHTML = ""; pending = null; };
    } catch (e) { prev.innerHTML = `<div class="warnbox">${esc(e.message || String(e))}</div>`; }
    finally { btn.disabled = false; btn.textContent = "Foreslå"; }
  };
  $("#seList").onclick = (e) => { const id = e.target.closest("[data-id]")?.dataset.id; if (e.target.closest("[data-del]") && id) { removePatch(id); drawList(); toast("Tilpasning fjernet (JS-ændringer forsvinder helt ved genstart)"); } };
  $("#seReset").onclick = () => { if (!(state.patches || []).length) return; resetPatches(); drawList(); toast("Alle tilpasninger nulstillet"); };
}
