// Jarvis Labs – makkeren: en chat, der svæver over arbejdet. Den kan flyttes, gøres større, foldes sammen til en boble eller fjernes helt.
// Øverst er de rene funktioner (hvad mener teksten?), nederst vinduet. Selve ændringerne laves af lab-ui.js gennem ctx.koer.
import { esc } from "./core.js";
import { ic } from "./icons.js";
import { retFriPrompt } from "./lab-ret.js";
import { FRI_PROMPT } from "./lab-ord.js";

export const MAKKER_PROMPT = `${retFriPrompt(FRI_PROMPT.slice(FRI_PROMPT.indexOf("FORMER"), FRI_PROMPT.indexOf("EKSEMPEL")))}
DU ER OGSÅ I EN SAMTALE: Brugeren hjælper dig med at få tingen rigtig. "den" og "det" er den markerede del eller det, I sidst talte om. Sendes der et billede, så ret konstruktionen, så den ligner billedet.
Stiller brugeren et spørgsmål, så svar kort i "svar" og lad "ret", "slet" og "nye" være tomme. Er ønsket uklart, så spørg om ét af gangen og giv 2-4 korte svarmuligheder i "forslag". Efter en ændring kan "forslag" have op til 3 gode næste skridt, skrevet som brugeren ville sige dem, højst 6 ord hver.
Tilføj derfor altid "forslag":[] til svaret. Påstå aldrig, at noget er stærkt nok, sikkert eller godkendt.`;

const SYN = [[/bagfra|bagsiden/, "bag"], [/forfra|forsiden/, "front"], [/fra (?:oven|toppen)|ovenfra|oppefra/, "top"], [/(?:fra )?højre side|fra højre/, "hoejre"], [/(?:fra )?venstre side|fra venstre/, "venstre"], [/på skrå|skråt/, "iso"]];
/** Ønsker om selve visningen: { k, v } eller null. Ændrer ikke konstruktionen. */
export function visning(tekst) {
  const t = String(tekst || "").toLowerCase().trim().replace(/[.!]+$/, ""); if (!t || t.length > 80) return null;
  if (/^(?:fortryd|fortryd det|gå tilbage|nej,? fortryd(?: det)?)$/.test(t)) return { k: "fortryd" }; if (/^(?:gentag|gør det igen|annuller fortryd)$/.test(t)) return { k: "gentag" }; if (/^(?:ryd op|ryd op i (?:den|det|delene))$/.test(t)) return { k: "ryd" }; if (/^ret (?:fejlene|fejl)$/.test(t)) return { k: "retfejl" };
  if (/^(?:skil (?:den|det|tingen)? ?ad|eksplod[eé]r(?: den)?)$/.test(t)) return { k: "skil", v: 1 }; if (/^saml (?:den|det|tingen)(?: igen)?$/.test(t)) return { k: "skil", v: 0 }; if (/^(?:vis|åbn|lav) (?:alle )?(?:tegningerne|tegninger)$/.test(t)) return { k: "side", v: "tegninger" }; if (/^(?:vis|åbn|lav) (?:fremstillingen|fremstilling|fræseprogrammet|fræseprogram|et fræseprogram|g-koden?)$|^(?:fræs|fremstil) den$|^hvordan (?:laver|fremstiller) (?:jeg|man) den\??$/.test(t)) return { k: "side", v: "fremstil" }; if (/^(?:vis|åbn) (?:styklisten|en stykliste|stykliste)$/.test(t)) return { k: "side", v: "dele" }; if (/^(?:vis|åbn) (?:3d|modellen|3d-modellen)$/.test(t)) return { k: "side", v: "model" };
  if (/^vis (?:alt|alle dele|det hele)(?: igen)?$/.test(t)) return { k: "visalt" }; if (/^(?:hele modellen|zoom ud|vis hele (?:modellen|tingen))$/.test(t)) return { k: "fit" }; const s = /^(?:vis|se|drej (?:visningen|kameraet)|lad mig se)\b/.test(t) && SYN.find(([q]) => q.test(t)); if (s) return { k: "syn", v: s[1] };
  const m = t.match(/^(skjul|vis kun|vælg|markér|marker|vis)\s+(.{2,40})$/); return m ? { k: { skjul: "skjul", "vis kun": "kun", vis: "find" }[m[1]] || "vaelg", v: m[2] } : null;
}
const nf = (v, d = 0) => Number(v).toLocaleString("da-DK", { maximumFractionDigits: d });
/** Spørgsmål, der kan besvares med det, der er regnet ud. → tekst eller null. s = konstruktionen, k = den markerede komponent. */
export function svarPaa(tekst, s, k = null) {
  const t = String(tekst || "").toLowerCase(); if (!/\?|^(?:hvad|hvor|hvilke|hvilket)\b/.test(t) || /hvordan|hvorfor|kan |bedre|skal|bør|koste|pris/.test(t)) return null; const hel = !k || /hele|det hele|alt |i alt|samlet/.test(t), d = k && s.dele[k.del], M = hel ? s.hi.map((v, i) => v - s.lo[i]) : k.hi.map((v, i) => v - k.lo[i]), navn = hel ? "Hele tingen" : k.navn;
  if (/vejer|vægt/.test(t)) { const v = hel ? s.masse : d.masse; return v == null ? `Vægten af ${navn.toLowerCase()} kendes ikke, fordi materialets vægt mangler.` : `${navn} vejer ${nf(v, v < 1 ? 3 : 1)} kg.`; } if (/hvor (?:stor|lang|bred|høj|dyb)|\bmål(?:ene)?\b|størrelse/.test(t)) return `${navn} er ${M.map((v) => nf(v, 1)).join(" × ")} mm (længde × bredde × højde).`; if (/hvor mange dele|hvilke dele/.test(t)) return `Der er ${s.komp.length} dele af ${s.stykliste.length} slags: ${s.stykliste.slice(0, 12).map((r) => `${r.antal} × ${r.navn}`).join(", ")}.`; return null;
}
/** Forslag til næste skridt ud fra det, der er markeret. */
export function ideer(model, valgt, fejl = 0) { if (!model) return []; const d = model.dele[valgt]; return d ? ["Drej den 90 grader", "Kopier den til den anden side", "Sæt den ned", "Vend den på hovedet", "Gør den 20 % større"] : [...(fejl ? ["Ret fejlene", "Ryd op"] : []), "Hvad mangler den?", "Skil den ad", "Gør det hele 10 % større", "Vis den bagfra"]; }
/** De dele, der er nye eller ændrede, til knapperne under et svar. */
export function aendrede(foer, efter) { if (!foer || !efter) return []; const F = foer.dele.map((d) => JSON.stringify(d)); return efter.dele.map((d, i) => [d.navn, i, JSON.stringify(d)]).filter(([, , j]) => { const q = F.indexOf(j); if (q < 0) return true; F.splice(q, 1); return false; }).slice(0, 4).map(([navn, i]) => ({ navn, i })); }
/** Holder vinduet inde på skærmen. */
export function indenfor(b, W, H, luft = 8) { const w = Math.min(b.w, W - 2 * luft), h = Math.min(b.h, H - 2 * luft); return { x: Math.round(Math.max(luft, Math.min(W - w - luft, b.x))), y: Math.round(Math.max(luft, Math.min(H - h - luft, b.y))), w: Math.round(w), h: Math.round(h) }; }
export const besked = (r, t, o = {}) => ({ r, t: String(t || "").slice(0, 1200), ts: Date.now(), ...o });
export const gemte = (L) => (L || []).filter((m) => !m.nu).slice(-40).map(({ nu, ...m }) => m);

// ---------------- Vinduet ----------------
const NOEGLE = "jarvis_lab_chat", hentS = () => { try { return JSON.parse(localStorage.getItem(NOEGLE)) || {}; } catch { return {}; } }, gemS = (s) => { try { localStorage.setItem(NOEGLE, JSON.stringify(s)); } catch { /* privat vindue */ } };
let rod = null, ctx = null, S = { tilst: "boble" }, koe = [], koerer = false, nyt = 0, billede = "", lytter = false, skrevet = "", vist = "";
const flade = () => { const v = globalThis.visualViewport; return [v?.width || innerWidth, v?.height || innerHeight, v?.offsetTop || 0]; }, tlf = () => innerWidth < 760, dok = () => (innerWidth < 1000 ? 92 : 12);
const std = () => { const [W, H] = flade(); return tlf() ? { x: 10, y: H - dok() - Math.min(370, H * 0.46), w: W - 20, h: Math.min(370, H * 0.46) } : { x: 24, y: H - dok() - 470, w: 370, h: 450 }; };
export const aaben = () => S.tilst === "aaben" || S.tilst === "fuld";
export function monter(vaert, c) { ctx = c; if (rod?.isConnected && rod.parentElement === vaert) return opdater(); S = { tilst: "boble", ...hentS() }; if (S.tilst === "fuld") S.tilst = "aaben"; rod = document.createElement("div"); rod.className = "mk"; vaert.append(rod); rod.addEventListener("click", klik); rod.addEventListener("submit", (e) => { e.preventDefault(); const f = e.target.elements.t, t = f.value.trim(); if (!t && !billede) return; f.value = skrevet = ""; send(t || "Få den til at ligne billedet"); }); rod.addEventListener("input", (e) => { if (e.target.name === "t") skrevet = e.target.value; }); rod.addEventListener("change", (e) => { if (e.target.type === "file" && e.target.files[0]) ctx.billede(e.target.files[0]).then((u) => { billede = u; tegn(); }).catch(() => ctx.toast("Billedet kunne ikke læses")); }); rod.addEventListener("pointerdown", traek); rod.addEventListener("keydown", (e) => { if (e.key === "Escape") saet("boble"); }); vist = ""; tegn(); }
export function fjern() { rod?.remove(); rod = null; }
export function saet(t) { S.tilst = t; if (t === "aaben" || t === "fuld") nyt = 0; gemS(S); vist = ""; tegn(); ctx?.skift?.(); if ((t === "aaben" || t === "fuld") && !tlf()) rod?.querySelector("[name=t]")?.focus(); }
export const skift = () => saet(aaben() ? "boble" : "aaben");
const linje = (m, i) => `<li class="mk-${m.r}${m.fejl ? " fejl" : ""}">${m.om ? `<em>${esc(m.om)}</em>` : ""}<p>${m.foto ? `${ic("image", 15)} ` : ""}${esc(m.t)}${m.nu ? `<span class="mk-prik" aria-hidden="true"><i></i><i></i><i></i></span>` : ""}</p>${m.dele?.length || m.rev ? `<div class="mk-smaa">${(m.dele || []).map((d) => `<button type="button" data-mk="del" data-v="${d.i}" data-n="${esc(d.navn)}">${esc(d.navn)}</button>`).join("")}${m.rev ? `<button type="button" data-mk="tilbage" data-v="${esc(m.rev)}">Fortryd</button>` : ""}</div>` : ""}</li>`;
export function tegn() {
  if (!rod || !ctx) return; const p = ctx.p(); rod.hidden = !p || S.tilst === "vaek"; if (rod.hidden) return; rod.dataset.tilst = S.tilst;
  if (!aaben()) { if (vist !== "boble") rod.innerHTML = `<button type="button" class="mk-boble" data-mk="aabn" aria-label="Åbn chatten med Jarvis">${ic("chat", 24)}<b hidden></b></button>`; vist = "boble"; const b = rod.querySelector("b"); b.hidden = !nyt && !koerer; b.textContent = koerer ? "…" : nyt; return stil(); }
  const L = p.chat || [], v = ctx.valgt(), F = koerer ? [] : L.at(-1)?.forslag?.length ? L.at(-1).forslag : ctx.ideer();
  if (vist !== S.tilst) rod.innerHTML = `<section class="mk-vindue" role="dialog" aria-label="Chat med Jarvis om konstruktionen"><header data-mk-traek><span class="mk-greb" aria-hidden="true"></span><h3>Jarvis</h3><button type="button" data-mk="boble" aria-label="Fold sammen">${ic("chevdown", 20)}</button><button type="button" data-mk="fuld" aria-label="Stor eller lille">${ic("expand", 18)}</button><button type="button" data-mk="vaek" aria-label="Fjern chatten">${ic("close", 20)}</button></header><ol class="mk-liste" aria-live="polite"></ol><div class="mk-forslag"></div><div class="mk-om"></div><form><button type="button" data-mk="lyt" aria-label="Tal">${ic("mic", 20)}</button><label class="mk-foto" aria-label="Vis et billede">${ic("image", 20)}<input type="file" accept="image/*" /></label><input name="t" type="text" autocomplete="off" enterkeyhint="send" aria-label="Skriv til Jarvis" placeholder="Hjælp mig med at få den rigtig" /><button class="mk-send" aria-label="Send">${ic("send", 20)}</button></form><span class="mk-hjoerne" data-mk-stoerrelse aria-hidden="true"></span></section>`;
  vist = S.tilst; const l = rod.querySelector(".mk-liste"), bund = l.scrollHeight - l.scrollTop - l.clientHeight < 60 || l.children.length !== Math.max(1, L.length); l.innerHTML = L.length ? L.map(linje).join("") : `<li class="mk-j"><p>Fortæl mig, hvad der skal ændres. Tryk på en del i 3D, og skriv fx "gør den 50 mm længere", eller vis mig et billede af, hvordan den skal se ud.</p></li>`;   rod.querySelector(".mk-forslag").innerHTML = F.slice(0, 5).map((x) => `<button type="button" data-mk="forslag">${esc(x)}</button>`).join(""); rod.querySelector(".mk-om").innerHTML = `${v ? `<span>Om: ${esc(v.navn)}<button type="button" data-mk="slip" aria-label="Tal om hele tingen">${ic("close", 14)}</button></span>` : ""}${billede ? `<span><img src="${billede}" alt="Dit billede" /><button type="button" data-mk="slipfoto" aria-label="Fjern billedet">${ic("close", 14)}</button></span>` : ""}`;
  const f = rod.querySelector("[name=t]"); if (f && document.activeElement !== f && f.value !== skrevet) f.value = skrevet; rod.querySelector("[data-mk=lyt]").setAttribute("aria-pressed", lytter); stil(); if (bund) l.scrollTop = l.scrollHeight;   // efter at forslagene har taget deres plads
}
export const opdater = () => tegn();
function stil() {
  const [W, H, top] = flade(), e = rod.firstElementChild; if (!e) return; if (S.tilst === "boble") { const b = indenfor({ x: S.bx != null ? S.bx * W : W - 70, y: S.by != null ? S.by * H : tlf() ? H * 0.36 : H - dok() - 80, w: 56, h: 56 }, W, H); e.style.cssText = `left:${b.x}px;top:${b.y + top}px`; return; }
  if (S.tilst === "fuld") { e.style.cssText = `left:8px;top:${top + 8}px;width:${W - 16}px;height:${H - 16}px`; return; } const q = std(), b = indenfor({ x: S.x != null ? S.x * W : q.x, y: S.y != null ? S.y * H : q.y, w: Math.max(260, S.w || q.w), h: Math.max(220, S.h || q.h) }, W, H); e.style.cssText = `left:${b.x}px;top:${b.y + top}px;width:${b.w}px;height:${b.h}px`;
}
/** Træk i boblen, i toppen af vinduet eller i hjørnet. Et kort tryk er stadig et tryk. */
let lige = 0;
function traek(e) {
  const st = e.target.closest("[data-mk-stoerrelse]"), h = st || (e.target.closest("[data-mk-traek]") && !e.target.closest("button")) || e.target.closest(".mk-boble"); if (!h || S.tilst === "fuld") return; const el = rod.firstElementChild, r = el.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY; let rykket = false; el.setPointerCapture?.(e.pointerId); if (st || !e.target.closest(".mk-boble")) e.preventDefault();
  const flyt = (q) => { if (q.pointerId !== e.pointerId) return; const dx = q.clientX - x0, dy = q.clientY - y0; if (!rykket && Math.hypot(dx, dy) < 6) return; rykket = true; const [W, H, top] = flade(), b = st ? indenfor({ x: r.left, y: r.top - top, w: Math.max(260, r.width + dx), h: Math.max(220, r.height + dy) }, W, H) : indenfor({ x: r.left + dx, y: r.top - top + dy, w: r.width, h: r.height }, W, H); if (S.tilst === "boble") Object.assign(S, { bx: b.x / W, by: b.y / H }); else Object.assign(S, { x: b.x / W, y: b.y / H, ...(st ? { w: b.w, h: b.h } : {}) }); stil(); };
  const slip = () => { el.removeEventListener("pointermove", flyt); el.removeEventListener("pointerup", slip); el.removeEventListener("pointercancel", slip); if (rykket) { lige = Date.now(); gemS(S); } }; el.addEventListener("pointermove", flyt); el.addEventListener("pointerup", slip); el.addEventListener("pointercancel", slip);
}
globalThis.visualViewport?.addEventListener?.("resize", () => { if (rod?.isConnected && !rod.hidden) stil(); }); globalThis.addEventListener?.("resize", () => { if (rod?.isConnected && !rod.hidden) stil(); });
async function klik(e) {
  const g = e.target.closest("[data-mk]"); if (!g) return; const h = g.dataset.mk; if (h === "aabn") { if (Date.now() - lige < 350) return; return saet("aaben"); }
  if (h === "boble") return saet("boble"); if (h === "vaek") { saet("vaek"); return ctx.toast("Chatten er fjernet. Hent den igen med taleboblen øverst"); } if (h === "fuld") return saet(S.tilst === "fuld" ? "aaben" : "fuld"); if (h === "forslag") return send(g.textContent); if (h === "slip") return ctx.vaelg(-1); if (h === "slipfoto") { billede = ""; return tegn(); } if (h === "del") return ctx.vaelg(Number(g.dataset.v), g.dataset.n); if (h === "tilbage") return ctx.tilbage(g.dataset.v);
  if (h === "lyt") { if (lytter) return ctx.lytStop(); lytter = true; tegn(); try { const t = await ctx.lyt(); lytter = false; if (t) send(t); else ctx.toast("Jeg hørte ikke noget"); } catch (x) { ctx.toast(x.message || "Mikrofonen kunne ikke åbnes"); } finally { lytter = false; tegn(); } }
}
const skriv = (id, f) => { const p = ctx.find(id); if (p) ctx.gem({ ...p, chat: f(p.chat || []) }); };
/** Læg en besked i køen. Man kan skrive videre, mens Jarvis arbejder; tingene laves i rækkefølge på den nyeste model. → svaret */
export function send(t) {
  const p = ctx.p(); if (!p) return Promise.resolve(null); const foto = billede, v = ctx.valgt(); billede = ""; const mig = besked("du", t, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, ...(foto ? { foto: 1 } : {}), ...(v ? { om: v.navn } : {}) }); skriv(p.id, (L) => [...L.slice(-60), mig]); tegn(); const l = rod?.querySelector(".mk-liste"); if (l) l.scrollTop = l.scrollHeight;
  return new Promise((ok) => { koe.push({ id: p.id, mig: mig.id, t, foto, v, ok }); naeste(); });
}
async function naeste() {
  if (koerer) return; const q = koe.shift(); if (!q) return; koerer = true; const efter = (L, m) => { const R = L.filter((x) => !x.nu), i = R.findIndex((x) => x.id === q.mig); R.splice(i < 0 ? R.length : i + 1, 0, m); return R; }; skriv(q.id, (L) => efter(L, besked("j", "Arbejder", { nu: 1 }))); tegn(); let r;
  try { const p = ctx.find(q.id); r = p ? await ctx.koer(q, gemte(p.chat.slice(0, Math.max(0, p.chat.findIndex((x) => x.id === q.mig)))).slice(-8)) : null; } catch (e) { r = { svar: e.message || String(e), fejl: 1 }; }
  koerer = false; if (r) { skriv(q.id, (L) => gemte(efter(L, besked("j", r.svar || "Det er gjort.", { ...(r.fejl ? { fejl: 1 } : {}), ...(r.dele?.length ? { dele: r.dele } : {}), ...(r.rev ? { rev: r.rev } : {}), ...(r.forslag?.length ? { forslag: r.forslag } : {}) })))); if (!aaben()) nyt++; if (!rod?.isConnected) ctx.toast(`Jarvis Labs: ${r.svar || "Det er gjort."}`); } tegn(); q.ok(r); naeste();
}
