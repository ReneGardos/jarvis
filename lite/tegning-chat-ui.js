// Jarvis-chatten i Tegning: et panel, der kan åbnes fra alle flader (Plan, 3D, Design, Tegninger, Projekt). Man skriver, hvad der skal ændres, og tegningen rettes, mens man ser på.
// Selve ændringerne går samme vej som linjen "Ret" (cad-ui.js); her er samtalen, det valgte, fortryd og svar på spørgsmål.
import { esc, md } from "./md.js";
import * as C from "./tegning-chat.js";
export { IKON } from "./tegning-chat.js";

const ik = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const SEND = ik('<path d="M12 19V5M6 11l6-6 6 6"/>'), MIK = ik('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'), KRYDS = ik('<path d="M6 6l12 12M18 6L6 18"/>');
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let aaben = false, nu = null, snap = new Map(), nr = 0;   // snap: tegningen før og efter hver ændring (kun mens appen er åben)

/** Åbn chatten udefra, evt. med en del af huset valgt eller en sætning klar i feltet. */
export function aabnChat({ tekst = "" } = {}) { nu?.vis(true, tekst); }
addEventListener("jarvis:tegning-chat", (e) => aabnChat(e.detail || {}));

/**
 * app: .cad-app. api: { get() tegningen på den etage, man ser, hele() hele modellen, laeg(m) læg en ændring på etagen, tilbage(m) sæt hele modellen, ret(tekst, historik) → svar fra "Ret",
 * valg() det valgte, vaelg(valg), pane(), projekt(), navn(), generate, aiReady(), beskriv(m) }
 */
export function mountChat(app, api) {
  nu?.fjern(); const ac = new AbortController(), sig = { signal: ac.signal };
  const el = document.createElement("aside"); el.className = "tc"; el.id = "tegnChat"; el.hidden = true; el.setAttribute("aria-label", "Chat med Jarvis om tegningen");
  el.innerHTML = `<header class="tc-h"><b>Jarvis</b><small></small><button type="button" class="tc-ny" title="Begynd en ny samtale">Ny</button><button type="button" class="tc-luk" aria-label="Luk chatten">${KRYDS}</button></header>
    <div class="tc-b" role="log" aria-live="polite"></div>
    <form class="tc-f" autocomplete="off"><div class="tc-v" hidden><span></span><button type="button" aria-label="Glem det valgte">${KRYDS}</button></div>
      <div class="tc-i"><textarea rows="1" aria-label="Skriv til Jarvis, hvad der skal ændres" placeholder="Hvad skal ændres?" enterkeyhint="send"></textarea><button type="button" class="tc-m" aria-label="Tal">${MIK}</button><button type="submit" class="tc-s" aria-label="Send">${SEND}</button></div></form>`;
  app.appendChild(el); const q = (s) => el.querySelector(s), log = q(".tc-b"), felt = q("textarea"), form = q("form"), knap = () => app.querySelector("#wsChat");
  let B = C.hent(api.projekt()), pid = api.projekt(), optaget = false, valgt = null, glemt = "", rec = null;

  const gem = () => C.gem(pid, B.map(({ arb, ...b }) => b)), bund = () => { log.scrollTop = log.scrollHeight; };
  const nyt = (b) => { const x = { id: `${Date.now().toString(36)}-${++nr}`, ...b }; B.push(x); if (B.length > C.MAX) B = B.slice(-C.MAX); return x; };
  const sidste = () => [...B].reverse().find((b) => snap.has(b.id) && !b.fortrudt);
  function mal() {
    const m = api.get(), s = sidste(); q(".tc-h small").textContent = api.navn?.() || "";
    log.innerHTML = B.length ? B.map((b) => b.r === "u" ? `<div class="tc-u">${b.om ? `<small>${esc(b.om)}</small>` : ""}${esc(b.t)}</div>`
      : `<div class="tc-j${b.arb ? " arb" : ""}${b.fejl ? " fejl" : ""}">${b.arb ? `<i></i><i></i><i></i><span>${esc(b.t)}</span>` : b.linjer ? `<ul>${b.linjer.map(([ok, t]) => `<li class="${ok ? "ok" : "nej"}">${esc(t)}</li>`).join("")}</ul>` : md(b.t)}${b.forslag?.length ? `<div class="tc-forslag">${b.forslag.map((f) => `<button type="button" data-f="${esc(f)}">${esc(f)}</button>`).join("")}</div>` : ""}${b.fortrudt ? `<small class="tc-fo">Fortrudt</small>` : s === b ? `<button type="button" class="tc-un" data-un="${b.id}">Fortryd</button>` : ""}</div>`).join("")
      : `<div class="tc-tom"><b>Hvad skal ændres?</b><p>Skriv det, som du ville sige det. Du kan bede om flere ting på én gang, spørge om huset eller trykke på en del af det og skrive “gør den bredere”.</p></div>`;
    const id = C.ideer(m, valgt, api.pane()), vis = !B.length || valgt; if (vis && !optaget) log.insertAdjacentHTML("beforeend", `<div class="tc-ideer">${id.map((t) => `<button type="button" data-f="${esc(t)}">${esc(t)}</button>`).join("")}</div>`);
    malValg(); bund();
  }
  function malValg() { const b = valgt && C.beskrivValg(api.get(), valgt), v = q(".tc-v"); v.hidden = !b; if (b) v.querySelector("span").textContent = b.sted.charAt(0).toUpperCase() + b.sted.slice(1); felt.placeholder = "Hvad skal ændres?"; }
  /** Følg med i, hvad der er valgt i Plan og 3D, og om man har skiftet projekt. */
  function foelg() {
    if (!el.isConnected) return fjern(); if (el.hidden || optaget) return;
    if (api.projekt() !== pid) { pid = api.projekt(); B = C.hent(pid); valgt = null; mal(); }
    const v = api.valg(), k = JSON.stringify(v || null); if (!v) glemt = ""; const ny = v && k !== glemt ? v : null;
    if (JSON.stringify(ny) !== JSON.stringify(valgt)) { valgt = ny; const rul = log.scrollHeight - log.scrollTop - log.clientHeight < 80; mal(); if (!rul) return; bund(); }
  }
  const ur = setInterval(foelg, 350);

  async function ai(text) {
    const raw = await api.generate([{ role: "system", content: `${C.SPOERG_PROMPT}\n\nHUSET LIGE NU:\n${api.beskriv(api.get())}${valgt ? `\n\nBrugeren har valgt: ${C.beskrivValg(api.get(), valgt)?.sted}` : ""}${B.length > 2 ? `\n\nSAMTALEN INDTIL NU:\n${C.historik(B.slice(0, -2))}` : ""}` }, { role: "user", content: text }], { temperature: 0.3, max_tokens: 600 });
    const s = C.laesSvar(raw); if (!s.tekst && !s.forslag.length) throw new Error("tomt svar"); return { t: s.tekst || "Det her kan du prøve:", forslag: s.forslag };
  }
  /** Én ordre → [udført?, tekst]. */
  async function goer(del) {
    const m = api.get(), direkte = valgt && C.retValgt(del, m, valgt);
    if (direkte?.fejl) return [false, direkte.fejl];
    if (direkte?.m) { if (api.laeg(direkte.m) === false) return [false, "Det kan tegningen ikke holde til – prøv et mindre mål."]; valgt = direkte.valg || null; api.vaelg(valgt); return [true, direkte.tekst]; }
    const foer = api.hele(), svar = String((await api.ret(C.medValg(del, m, valgt), C.historik(B.slice(0, -2)))) || "").trim();
    while (document.getElementById("arkSpoerg")) await pause(150);   // en stor ændring vises med før og efter, og man siger selv ja
    const sket = api.hele() !== foer; if (sket) { valgt = null; }
    const rent = svar.replace(/^✓\s*/, "").replace(/\s*✓\s*/g, " ").replace(/⚠️\s*/g, "").trim();
    if (/^Se før og efter/.test(rent)) return sket ? [true, "Ændringen er udført."] : [false, "Du sagde nej, så tegningen er, som den var."];
    return [sket || (!!rent && !/forstod|ikke|fejl|gik galt|prøv/i.test(rent)), rent];
  }
  const FLADE = { ing: "Ingeniør", analyse: "Analyse", sider: "alle sider i 2D" };
  async function send(text) {
    text = String(text || "").trim(); if (!text || optaget) return; optaget = true; el.classList.add("optaget");
    if (!api.hele().walls?.length && B.length === 0) pid = api.projekt();
    nyt({ r: "u", t: text, ...(valgt && C.gaelderValget(text, api.get(), valgt) ? { om: C.beskrivValg(api.get(), valgt)?.sted } : {}) });
    const b = nyt({ r: "j", t: "Et øjeblik …", arb: 1 }), foer = api.hele(); mal();
    const slut = (o) => { delete b.arb; b.t = ""; Object.assign(b, o); };
    try {
      if (/^(?:fortryd|angre|gå tilbage)[.! ]*$/i.test(text)) { const s = sidste(); slut(s ? { t: "Fortrudt." } : { t: "Der er ikke noget at fortryde her i chatten." }); if (s) fortryd(s.id); }
      else if (foer.walls?.length && C.erSpoergsmaal(text)) {
        const selv = C.svarSelv(text, api.get()); if (selv) slut({ t: selv }); else if (api.aiReady()) slut(await ai(text)); else slut({ t: "Det kan jeg kun svare på, når AI'en er slået til (Server under Indstillinger). Ændringer kan jeg godt lave." });
      } else {
        const dele = C.delOp(text), linjer = []; const fl0 = api.pane();
        for (const [i, d] of dele.entries()) { if (dele.length > 1) { b.t = `${i + 1} af ${dele.length}: ${d}`; mal(); } const [ok, t] = await goer(d); linjer.push([ok, t || (api.pane() !== fl0 ? `Jeg har åbnet ${FLADE[api.pane()] || "det"} for dig.` : ok ? d : `“${d}” forstod jeg ikke helt.`)]); }
        const sket = api.hele() !== foer; if (sket) snap.set(b.id, { foer, efter: api.hele() });
        const intet = !sket && api.pane() === fl0 && linjer.every(([ok]) => !ok);
        if (intet && api.aiReady() && linjer.some(([, t]) => /forstod|gik galt|gyldig/i.test(t))) { try { slut(await ai(`${text}\n\n(Det kunne ikke udføres, som det blev skrevet. Forklar kort hvorfor, eller stil ét spørgsmål, og giv forslag, der kan udføres.)`)); } catch { slut({ t: "", linjer }); } }
        else slut({ linjer: linjer.map(([ok, t]) => [ok || (sket && linjer.length === 1), t]).filter(([, t], i, L) => L.findIndex((l) => l[1] === t) === i) });
        if (b.linjer) b.t = b.linjer.map(([, t]) => t).join(" ");   // så samtalen kan læses igen senere
      }
    } catch (e) { slut({ t: /abort/i.test(e.message) ? "Stoppet." : `Det gik ikke: ${e.message}. Tegningen er ikke ændret.`, fejl: 1 }); console.warn("tegning-chat", e); }
    optaget = false; el.classList.remove("optaget"); api.ryd?.(); if (el.isConnected) { gem(); mal(); } else nu?.genlaes(B, pid);
  }
  function fortryd(id) { const s = snap.get(id), b = B.find((x) => x.id === id); if (!s || !b) return;
    if (api.hele() !== s.efter && !b.spurgt && JSON.stringify(api.hele()) !== JSON.stringify(s.efter)) { b.spurgt = 1; nyt({ r: "j", t: "Du har selv rettet i tegningen siden. Trykker du Fortryd igen, kommer du tilbage til før min ændring, og dine egne rettelser siden ryger med." }); return mal(); }
    b.fortrudt = 1; delete b.spurgt; valgt = null; api.vaelg(null); api.tilbage(s.foer); snap.delete(id); const p = sidste(); if (p) snap.get(p.id).efter = api.hele(); gem(); mal(); }

  // ---- Betjening ----
  const hoejde = () => { felt.style.height = "auto"; felt.style.height = `${Math.min(132, felt.scrollHeight)}px`; };
  form.addEventListener("submit", (e) => { e.preventDefault(); const t = felt.value; if (!t.trim() || optaget) return; felt.value = ""; hoejde(); send(t); });
  felt.addEventListener("input", hoejde); felt.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } else if (e.key === "Escape") vis(false); });
  log.addEventListener("click", (e) => { const f = e.target.closest("[data-f]"), u = e.target.closest("[data-un]"); if (f) send(f.dataset.f); else if (u) fortryd(u.dataset.un); });
  q(".tc-v button").onclick = () => { glemt = JSON.stringify(valgt); valgt = null; mal(); };
  q(".tc-luk").onclick = () => vis(false); q(".tc-ny").onclick = () => { if (optaget) return; B = []; gem(); mal(); felt.focus(); };
  const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition, mik = q(".tc-m"); mik.hidden = !SR;
  mik.onclick = () => { if (rec) return rec.stop(); const foer = felt.value.trim(); rec = new SR(); rec.lang = "da-DK"; rec.interimResults = true; mik.classList.add("on"); let t = "";
    rec.onresult = (e) => { t = [...e.results].map((r) => r[0].transcript).join(""); felt.value = [foer, t].filter(Boolean).join(" "); hoejde(); }; rec.onend = () => { rec = null; mik.classList.remove("on"); if (t.trim()) form.requestSubmit(); }; rec.onerror = () => {}; try { rec.start(); } catch { rec = null; mik.classList.remove("on"); } };
  // Tastaturet på telefon og iPad må ikke dække feltet
  const vv = globalThis.visualViewport, tast = () => { if (el.hidden) return; const r = app.getBoundingClientRect(), k = vv ? Math.max(0, r.bottom - (vv.offsetTop + vv.height)) : 0; el.style.setProperty("--tast", `${k > 60 ? Math.round(k) : 0}px`); bund(); };
  vv?.addEventListener("resize", tast, sig); vv?.addEventListener("scroll", tast, sig);
  function vis(on, tekst = "") { aaben = on; el.hidden = !on; app.classList.toggle("tc-on", on); knap()?.setAttribute("aria-expanded", String(on)); if (!on) { rec?.abort?.(); el.style.removeProperty("--tast"); felt.blur(); return; } glemt = ""; foelg(); if (tekst) { felt.value = tekst; hoejde(); } mal(); if (tekst || matchMedia("(hover: hover)").matches) felt.focus(); }   // på telefon og iPad kommer tastaturet først, når man trykker i feltet
  function fjern() { clearInterval(ur); ac.abort(); rec?.abort?.(); el.remove(); if (nu === ud) nu = null; }
  const ud = { vis, fjern, send, genlaes(b, p) { if (p === pid) { B = b; gem(); mal(); } }, aaben: () => !el.hidden };
  app.addEventListener("click", (e) => { if (e.target.closest("#wsChat, #cadChat")) vis(el.hidden); }, sig);
  nu = ud; if (aaben) vis(true); return ud;
}
