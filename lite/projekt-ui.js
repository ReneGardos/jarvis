// Projektsidens indhold, deltagere og filer – og det, der får "læg tegningen i projektet" til at virke fra chatten og stemmen.
// Reglerne ligger i projekt.js (indhold), deling.js (fælles projekter) og projekt-ord.js (det, der bliver sagt).
import { $, download, esc, invalidateIndex, lagerGem, lagerHent, save, saveHooks, state, toast, uid } from "./core.js";
import { admin, api, cachedUser, inviteUrl, isAdmin, isConnected } from "./account.js";
import { ic } from "./icons.js";
import * as P from "./projekt.js";
import * as D from "./deling.js";
import * as K from "./projekt-kilder.js";
import * as Find from "./projekt-find.js";
import * as Viden from "./projekt-viden.js";
import * as Hj from "./projekt-hjerne.js";
import { md } from "./md.js";
import { traekbar } from "./projekt-traek.js";
import { arrange } from "./bord.js";
import { projektOrd } from "./projekt-ord.js";
import { plain, shortTime } from "./samtaler.js";
import { unmarkConvDeleted } from "./sync.js";

let U = { tab: () => "", go: () => {} }, travl = Promise.resolve(), timer = 0, stille = false, side = "", ctx = null, invitationer = [], klar = false;
const folder = (id) => (state.folders || []).find((f) => f.id === id);
const srv = D.kald(api), kanDele = () => isConnected() && (U.maaSynke ? U.maaSynke() : true);
const DEL_KEYS = new Set(["settings", "lab", "docs", "knowledge", "tasks", "folders", "projects", "conversations", "bills", "estates", "meetings", "cases", "udsnit", "business"]);
const tilstand = { fejl: "", sidst: 0, igang: false };
const convSlettet = (id) => { try { return !!JSON.parse(localStorage.getItem("jarvis_conv_deleted") || "{}")[String(id)]; } catch { return false; } };
const fejl = (e) => String(e?.message || e).replace(/[.\s]+$/, "");
const mig = () => cachedUser()?.id;
const dato = (t) => (t ? shortTime(t) : "");

// ---------------- Start ----------------
/** deps: go, tab(), openProject(id), laes(fil) → tekst, maaSynke(), tegnMenu() */
export function initProjekt(deps) {
  U = deps; P.husk(state); klar = true; side = U.tab();
  document.addEventListener("jarvis-nav", (e) => {
    const t = e.detail, fra = side; side = t; const a = P.aabenNu.ting; if (a && P.SLAGS[a.k].side !== t) P.aabenNu.ting = null; if (t === fra) return; if (fra === "teknik") friskTeknik();
    const vaerktoej = P.KAN_LAEGGES.some((k) => P.SLAGS[k].side === t);
    if (!vaerktoej) ctx = null;
    else if (fra === "chat") { const f = folder(nuSamtale()?.folder); ctx = f ? { id: f.id } : null; }
    if (delte().length) planlaeg(400);
  });
  const nytFra = (key) => { nytLavet(key); if (delte().length) planlaeg(3000); };
  addEventListener("jarvis:design-changed", () => { if (klar && !stille) nytFra("design"); });
  addEventListener("jarvis:bord-changed", () => { if (klar && !stille) fraBord(); });
  saveHooks.add((key) => { if (stille || !klar) return; if (key === "settings") { fraVaerktoej(); friskInvest(); } nytLavet(key); if (DEL_KEYS.has(key) && delte().length) planlaeg(3000); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") planlaeg(800); });
  let slag = 0; setInterval(() => { if (document.visibilityState !== "visible" || !delte().length) return; slag++; if ((U.tab() === "project" && folder(state.settings.openFolder)?.delt) || tilstand.fejl || (U.tab() === "chat" && folder(nuSamtale()?.folder)?.delt && !nuSamtale().privat) || slag % 6 === 0) synk(); }, 10000);
  setTimeout(friskTeknik, 30000); setTimeout(visLink, 1500); addEventListener("hashchange", () => { if (gemLink()) visLink(); });
  addEventListener("online", () => planlaeg(500));
  planlaeg(5000);
}
const nuSamtale = () => state.conversations.find((c) => c.id === state.settings.currentConv);
const delte = () => (state.folders || []).filter((f) => f.delt);
/** Efter synkronisering mellem ens egne enheder: det, der kom, er ikke "nyt". */
export const efterSynk = () => { P.husk(state); tilBord(); if (delte().length) planlaeg(1500); };

function nytLavet(key) {
  if (!klar) return;   // projekterne er ikke klar endnu (fx et hurtigt tryk lige efter opstart) – så må en gemning ikke fejle
  const nye = P.nye(state, key); if (!nye.length) return;
  const id = ctx?.id || (U.tab() === "chat" ? nuSamtale()?.folder : null), f = folder(id);
  if (!f || P.kunSe(f)) return;
  const lagt = nye.filter((x) => P.laeg(state, f, x.k, x.id)), n = lagt.length; if (!n) return;
  if (ctx?.mappe && P.mapper(f).some((m) => m.id === ctx.mappe)) for (const x of lagt) P.flyt(f, P.noegle(x.k, x.id), ctx.mappe);
  setTimeout(() => { save("folders"); toast(`${n === 1 ? P.SLAGS[nye[0].k].navn : `${n} ting`} lagt i ${f.name}`); }, 0);
}

// ---------------- Boligsag, animation og Bordet: det, der er åbnet fra et projekt, følger med, når det rettes ----------------
const ret = (x, u) => { if (JSON.stringify(x.data) === JSON.stringify(u.data) && x.titel === u.titel) return false; Object.assign(x, { data: u.data, titel: u.titel, updatedAt: Date.now(), ...(x.ref ? { ref: u.ref } : {}) }); return true; };
const nuKilde = { boligsag: () => K.boligsag(state.settings.bolig), animation: () => K.animation(state.settings.anim), investering: () => K.investering(state.settings.invest) };
function fraVaerktoej() {
  const a = P.aabenNu.ting, u = a && nuKilde[a.k]?.(), x = u && P.iVaerktoej(state, a.k, a.id); if (!x) return;
  if (a.k === "boligsag" && (x.data.adresse || "") !== (u.data.adresse || "")) { P.aabenNu.ting = null; return; }      // en anden bolig må aldrig skrive oven i den fælles sag
  if (ret(x, u)) setTimeout(() => save("udsnit"), 0);
}
const BORD = "jarvis_bord", laesBord = () => { try { return JSON.parse(localStorage.getItem(BORD) || "null") || { panels: [], n: 0 }; } catch { return { panels: [], n: 0 }; } };
function skrivBord(b) { localStorage.setItem(BORD, JSON.stringify(b)); dispatchEvent(new Event("jarvis:bord-synced")); }
function fraBord() {
  let n = 0; for (const p of laesBord().panels) { const x = p.ps && P.iVaerktoej(state, "bordfelt", p.ps), u = x && K.bordfelt(p); if (u && ret(x, u)) n++; }
  if (n) save("udsnit");
}
/** Nyt indhold i et felt fra projektet: vis det på Bordet. Er adgangen væk, fjernes de andres felter. */
function tilBord() {
  const b = laesBord(); let n = 0; const ud = [];
  for (const p of b.panels) {
    if (!p.ps) { ud.push(p); continue; } const x = P.iVaerktoej(state, "bordfelt", p.ps);
    if (!x) { n++; if (!p.psFra) { const { ps, ...q } = p; ud.push(q); } continue; }
    if (JSON.stringify(K.feltData(p)) === JSON.stringify(x.data)) { ud.push(p); continue; }
    n++; ud.push({ ...x.data, id: p.id, ps: p.ps, ...(p.psFra ? { psFra: 1 } : {}), x: p.x, y: p.y, w: p.w, h: p.h });
  }
  if (n) try { skrivBord({ ...b, panels: ud }); } catch {}
}
function paaBord(x, link, fremmed) {
  let b = laesBord(); const har = link && b.panels.find((p) => p.ps === x.id); if (har) { skrivBord({ ...b, active: har.id }); return true; }
  if (b.panels.length >= 12) { toast("Bordet er fuldt. Luk et felt dér først.", 5000); return false; }
  const id = `p${(b.n || 0) + 1}`; b = arrange({ ...b, n: (b.n || 0) + 1, active: id, focus: "", panels: [...b.panels, { ...structuredClone(x.data), id, ...(link ? { ps: x.id, ...(fremmed ? { psFra: 1 } : {}) } : {}), x: 0, y: 0, w: 0.4, h: 0.5 }] }); skrivBord(b); return true;
}
/** Gør det, der er åbent i Jarvis, til en ting i projektet. → tingen, eller null */
function lavUdsnit(f, k, u) { if (!u) return null; const x = P.gemUdsnit(state, f, k, u, uid); P.laeg(state, f, k, x.id); save("udsnit"); save("folders"); if (P.SLAGS[k].side === U.tab() && nuKilde[k]) P.aabenNu.ting = { k, id: x.id }; return x; }
function lavFelt(f, p) { const u = K.bordfelt(p); if (!u) return null; const x = lavUdsnit(f, "bordfelt", u); if (!p.ps) { const b = laesBord(); skrivBord({ ...b, panels: b.panels.map((q) => (q.id === p.id ? { ...q, ps: x.id } : q)) }); } return x; }
/** Investeringer og ting fra Teknik, man selv har lagt i, holdes friske. (Andres ligger aldrig i state.udsnit.) */
function friskInvest() { const u = nuKilde.investering(); if (!u) return; const L = P.SLAGS.investering.liste(state).filter((x) => x.ref === "invest"); if (L.filter((x) => ret(x, u)).length) setTimeout(() => save("udsnit"), 0); }
async function friskTeknik() {
  if (!isConnected()) return; let n = 0;
  for (const x of P.SLAGS.teknik.liste(state).filter((q) => /^teknik:\d+$/.test(q.ref || "")).slice(0, 12)) try { const u = K.teknik(await api(`/api/engineering/objects/${x.ref.slice(7)}`)); if (u && ret(x, u)) n++; } catch {}
  if (n) save("udsnit");
}
const teknikTing = async (q = "") => (isConnected() ? (await api(`/api/engineering/objects?q=${encodeURIComponent(q)}`)).objects || [] : []);
const lavTeknik = async (f, id) => lavUdsnit(f, "teknik", K.teknik(await api(`/api/engineering/objects/${+id}`)));

// ---------------- Fælles projekter ----------------
export function planlaeg(ms = 3000) { clearTimeout(timer); timer = setTimeout(synk, ms); }
const laas = (fn) => { const p = travl.then(fn, fn); travl = p.catch(() => {}); return p; };
function gemStille(roert) { if (!roert.size) return; P.husk(state); stille = true; try { for (const k of roert) if (k !== "design") save(k); if (roert.has("udsnit")) tilBord(); } finally { stille = false; } if (roert.has("knowledge")) invalidateIndex(); }
let koerer = null;
/** Hent nyt fra alle fælles projekter, og send det, der er ændret her. Ét kald ad gangen. */
export function synk() {
  if (!kanDele()) return Promise.resolve();
  return (koerer ||= (tilstand.igang = true, visStatus(), laas(synkAlle)).then(() => { tilstand.fejl = ""; tilstand.sidst = Date.now(); }, (e) => { tilstand.fejl = e?.status ? fejl(e) : "ingen forbindelse til serveren"; console.warn("fælles projekter:", fejl(e)); })
    .finally(() => { koerer = null; tilstand.igang = false; visStatus(); }));
}
/** Linjen under projektets navn: er alt delt, eller venter noget? */
function statusTekst(f) {
  if (!f?.delt) return ""; const c = P.lager(state, f), n = f.delt.role === "viewer" ? 0 : D.aendret(state, f, convSlettet, (id) => U.optaget?.() === id).length, fejlet = Object.keys(c?.fejl || {}).length;
  const kl = tilstand.sidst ? new Date(tilstand.sidst).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" }) : "";
  if (!isConnected()) return `<span class="bad">Du er ikke logget ind, så intet deles lige nu.</span>`;
  if (tilstand.fejl) return `<span class="bad">Kan ikke dele lige nu: ${esc(tilstand.fejl)}. ${n ? `${n} ${n === 1 ? "ændring" : "ændringer"} venter og sendes af sig selv.` : "Prøver igen af sig selv."}</span>`;
  if (n) return tilstand.igang ? `Sender ${n} ${n === 1 ? "ændring" : "ændringer"} …` : `${n} ${n === 1 ? "ændring" : "ændringer"} venter på at blive sendt.`;
  return `${fejlet ? `<span class="bad">${fejlet} ting kunne ikke deles. Se listen.</span> ` : ""}Alle ser det samme som dig${kl ? `, opdateret ${kl}` : ""}.`;
}
function visStatus() { const el = $("#pjStatus"), f = folder(malet?.id); if (el && f && malet.v.isConnected) el.innerHTML = statusTekst(f); }
async function synkAlle() {
  const svar = await srv.liste(), foer = invitationer.map((i) => i.id).join(); if (!Array.isArray(svar?.projects)) return;      // en ældre server
  const nyeInv = (svar.invites || []).filter((i) => !invitationer.some((x) => x.id === i.id)); invitationer = svar.invites || [];
  const { roert, tabt } = D.afstem(state, svar); gemStille(roert);
  for (const f of tabt) toast(f.delt === undefined && folder(f.id) ? `${f.name} er ikke delt længere` : `Du er ikke længere med i ${f.name}`, 5000);
  if (nyeInv.length) toast(`${nyeInv[0].owner} vil dele projektet ${nyeInv[0].name} med dig. Se under Projekter.`, 7000);
  if (foer !== invitationer.map((i) => i.id).join() || tabt.length) U.tegnMenu?.();
  if (tabt.some((f) => f.id === state.settings.openFolder) && U.tab() === "project" && !folder(state.settings.openFolder)) U.go("chat");
  for (const f of delte()) await synkEt(f);
  hentFolk();
}
async function synkEt(f) {
  const foerste = !P.lager(state, f)?.seq, r = await D.synkProjekt(state, f, { api, side: U.tab(), nyId: uid, foerFil, foerTing, slettet: convSlettet, optaget: (id) => U.optaget?.() === id });
  gemStille(r.roert);
  if (r.nyt.length && !foerste && U.tab() !== "project") { const x = r.nyt.at(-1), hvem = navnPaa(f, x.updated_by); if (P.SLAGS[x.kind] && Date.now() - Date.parse(x.at) < 6e5) toast(`${hvem} har ændret ${x.title || "noget"} i ${f.name}`); }
  const ord = r.nyt.filter((x) => x.kind === "samtale" && !x.deleted).at(-1), her = ord && U.tab() === "chat" && state.settings.currentConv === String(ord.id);
  if (r.roert.has("conversations") && U.tab() === "chat" && r.nyt.some((x) => x.kind === "samtale" && String(x.id) === state.settings.currentConv)) U.chatNyt?.();
  else if (ord && !foerste && !her && U.tab() !== "project" && Date.now() - Date.parse(ord.at) < 6e5) toast(`${navnPaa(f, ord.updated_by)} har skrevet i "${ord.title}"`);
  if (r.roert.size) opdater(f.id);
}
const navnPaa = (f, id) => (id && id === mig() ? "Dig" : P.lager(state, f)?.members?.find((m) => m.user_id === id)?.name || "En anden");
/** En fil skal ligge på serveren og høre til projektet, før de andre kan hente den. */
async function foerFil(f, id) {
  const k = P.iVaerktoej(state, "fil", id); if (!k || k.delt === f.delt.id) return; const foer = k.ikkeDelt;
  try {
    if (k.fil) { try { await D.delFil(api, k.fil, f.delt.id); } catch (e) { if (e.status !== 404) throw e; delete k.fil; } }
    if (!k.fil) { const b = await lagerHent("pf:" + id); if (b) k.fil = await D.sendFil(api, b, k.title, f.delt.id); else if (k.size) throw Object.assign(new Error("originalen ligger på en anden af dine enheder. Åbn projektet dér"), { status: 409 }); }
    k.delt = f.delt.id; delete k.ikkeDelt;
  } catch (e) { if (!e.status) throw e; k.ikkeDelt = fejl(e); if (!foer) toast(`${k.title}: de andre får kun teksten. ${k.ikkeDelt}.`, 7000); }
  stille = true; try { save("knowledge"); } finally { stille = false; }
}
/** En 3D-model bygget på en hentet fil (STL, 3MF, OBJ): nettet sendes med, så de andre kan åbne og rette den. → { lokalt id: fil på serveren } */
async function foerTing(f, x) {
  const net = (x.data?.spec?.parts || []).filter((p) => p?.type === "net" && p.fil).map((p) => String(p.fil)); if (!net.length) return null;
  const c = P.lager(state, f), kendt = (c.bilag ||= {}), ud = { ...(c.items[P.noegle(x.kind, x.id)]?.data?.bilag || {}) };
  for (const id of new Set(net)) {
    if (kendt[id]) { ud[id] = kendt[id]; continue; } if (ud[id]) continue;
    const m = await (await import("./print3d.js")).netLager.hent(id); if (!m) continue;
    try { ud[id] = kendt[id] = await D.sendFil(api, D.pakBin(m), "net.bin", f.delt.id); } catch (e) { if (!e.status) throw e; toast(`${x.title}: 3D-filen bag modellen kunne ikke deles. ${fejl(e)}.`, 7000); }
  }
  return Object.fromEntries(net.filter((id) => ud[id]).map((id) => [id, ud[id]]));
}
async function hentBilag(f, k, id) {
  const b = P.lager(state, f)?.items?.[P.noegle(k, id)]?.data?.bilag; if (k !== "model3d" || !b) return;
  const L = (await import("./print3d.js")).netLager;
  for (const [lokal, fid] of Object.entries(b)) if (!(await L.hent(lokal))) await L.gem(lokal, D.udpakBin(await (await D.hentFil(api, fid)).arrayBuffer()));
}

export const invitationerHTML = () => folk.requests.map((x) => `<div class="dw-tip dw-inv"><p><b>${esc(x.name)}</b> vil være forbundet med dig i Jarvis.</p><div><button type="button" data-folk>Se og svar</button></div></div>`).join("") + invitationer.map((i) => `<div class="dw-tip dw-inv"><p><b>${esc(i.owner)}</b> vil dele projektet <b>${esc(i.name)}</b> med dig. ${i.role === "viewer" ? "Du kan se det, men ikke rette." : "Du kan se og rette det hele."}</p>
  <div><button type="button" data-invja="${esc(i.id)}">Vær med</button><button type="button" class="no" data-invnej="${esc(i.id)}">Nej tak</button></div></div>`).join("");
export function invitationsKlik(e) {
  if (e.target.closest("[data-folk]")) { aabnForbindelser(); return true; }
  const b = e.target.closest("[data-invja], [data-invnej]"); if (!b) return false; const id = b.dataset.invja || b.dataset.invnej; b.disabled = true;
  laas(async () => {
    try { if (b.dataset.invja) { await srv.ja(id); invitationer = invitationer.filter((x) => x.id !== id); await synkAlle(); const f = delte().find((x) => x.delt.id === id); if (f) U.openProject(f.id); } else { await srv.forlad(id); invitationer = invitationer.filter((x) => x.id !== id); U.tegnMenu?.(); } }
    catch (x) { b.disabled = false; toast(`Det lykkedes ikke: ${fejl(x)}`); }
  });
  return true;
}

// ---------------- Dialoger ----------------
function dialog(titel, html, cls = "") {
  $("#pjDlg")?.remove(); const d = document.createElement("dialog"); d.id = "pjDlg"; d.className = `pd ${cls}`; d.setAttribute("aria-label", titel);
  d.innerHTML = `<div class="pd-head"><h2>${esc(titel)}</h2><button type="button" class="dw-hb" data-luk aria-label="Luk">${ic("close", 18)}</button></div><div class="pd-body">${html}</div>`;
  document.body.appendChild(d); d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("[data-luk]")) d.close(); }); d.addEventListener("close", () => d.remove()); d.showModal(); return d;
}
const spoerg = (titel, tekst, ja, god = false) => new Promise((res) => { const d = dialog(titel, `<p>${esc(tekst)}</p><div class="pd-knapper"><button type="button" class="${god ? "dw-cta" : "dw-soft bad"}" id="pdJa">${esc(ja)}</button><button type="button" class="dw-soft" data-luk>Annullér</button></div>`); d.querySelector("#pdJa").onclick = () => { res(true); d.close(); }; d.addEventListener("close", () => res(false)); });

/** Slettes et fælles projekt, stoppes delingen (ejeren) eller man går ud af det. false = brugeren fortrød. */
export async function foerSlet(f) {
  if (!f.delt) return true; const ejer = f.delt.role === "owner";
  if (!(await spoerg(ejer ? "Slet det fælles projekt?" : "Forlad projektet?", ejer ? "De andre mister adgangen med det samme. Dine egne tegninger og samtaler bliver." : "Du kan ikke længere se projektet. Det, du selv har lavet, bliver hos dig.", ejer ? "Slet projektet" : "Forlad projektet"))) return false;
  if (!(await forlad(f, ejer))) return false; if (folder(f.id)) return true;
  if (U.tab() === "project" && state.settings.openFolder === f.id) U.go("chat"); U.tegnMenu?.(); toast(`Du er ikke længere med i ${f.name}`); return false;
}
const forlad = (f, ejer) => laas(async () => {
  try { await (ejer ? srv.stop(f.delt.id) : srv.forlad(f.delt.id)); } catch (e) { if (e.status !== 404) { toast(`Det lykkedes ikke: ${fejl(e)}`, 5000); return false; } }
  gemStille(D.slip(state, f)); return true;
});

// ---------------- Deltagere ----------------
const STATUS = (m) => (m.role === "owner" ? "Ejer" : m.status === "invited" ? "Har ikke svaret endnu" : m.role === "viewer" ? "Kan se" : "Kan rette");
const avatar = (n) => `<span class="pj-av" aria-hidden="true">${esc((n || "?").trim().slice(0, 1).toUpperCase())}</span>`;
function folkHTML(f) {
  if (!f.delt) return `<button type="button" class="dw-soft" id="pjDel">${ic("people", 16)}<span>Tilføj andre</span></button>`;
  const M = P.lager(state, f)?.members || []; const n = M.length;
  return `<button type="button" class="pj-folk" id="pjDel" aria-label="Deltagere: ${esc(M.map((m) => m.name).join(", ") || "vis")}">${M.slice(0, 4).map((m) => avatar(m.name)).join("")}<span>${n > 1 ? `${n} i projektet` : "Delt"}</span></button>`;
}
// ---------------- Folk: dem, man er forbundet med ----------------
const ERMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, folk = { people: [], requests: [], sent: [], hentet: 0 }, KON = "/api/contacts";
const saetFolk = (r) => { const foer = folk.requests.map((x) => x.id).join(); Object.assign(folk, { people: r.people || [], requests: r.requests || [], sent: r.sent || [], hentet: Date.now() }); if (foer !== folk.requests.map((x) => x.id).join()) U.tegnMenu?.(); return folk; };
async function hentFolk(nu = false) {
  if (!isConnected() || (!nu && Date.now() - folk.hentet < 15000)) return folk;
  try { return saetFolk(await api(KON)); } catch (e) { if (!folk.hentet) folk.hentet = 1; return folk; }
}
/** Personen har ingen konto: administratoren kan oprette den og sende et link. */
function opretKonto(boks, mail, projekt = "") {
  boks.innerHTML = `<div class="pd-ny"><p><b>${esc(mail)}</b> har ikke en konto i din Jarvis endnu. Opret en, der kun kan bruge byggeri og tegning.${projekt ? " Invitationen til projektet venter, når personen logger ind." : ""}</p><button type="button" class="dw-soft" id="pdOpret">Opret konto og få et link</button></div>`;
  boks.querySelector("#pdOpret").onclick = async (e) => {
    e.currentTarget.disabled = true;
    try {
      const u = await admin.create({ email: mail, features: ["byggeri"] }), link = inviteUrl(u.invite_token), tekst = `Hej\n\n${projekt ? `Jeg vil gerne have dig med i projektet ${projekt}.` : "Jeg har lavet en konto til dig i Jarvis."} Åbn linket, og vælg en adgangskode.${projekt ? " Bagefter ligger invitationen under Projekter i samtalemenuen." : ""}\n${link}\n\nLinket virker i 7 dage. Som ejer af denne Jarvis kan jeg se de data, der ligger på kontoen.`;
      boks.innerHTML = `<div class="pd-ny"><p>Kontoen er klar. Send linket til personen. Det virker i 7 dage.</p>${sendKnapper()}</div>`; sendKlik(boks, "Jarvis", tekst); hentFolk(true);
    } catch (x) { boks.innerHTML = `<p class="pf-err">Kontoen blev ikke oprettet: ${esc(fejl(x))}.</p>`; }
  };
}
const sendKnapper = () => `<div class="pd-knapper">${navigator.share ? `<button type="button" class="dw-cta" data-send>Send link</button>` : ""}<button type="button" class="dw-soft" data-kopi>Kopiér besked</button></div>`;
function sendKlik(boks, title, text) { boks.querySelector("[data-kopi]").onclick = () => navigator.clipboard.writeText(text).then(() => toast("Beskeden er kopieret"), () => toast("Kunne ikke kopiere")); const s = boks.querySelector("[data-send]"); if (s) s.onclick = () => navigator.share({ title, text }).catch(() => {}); }

/** Dine forbindelser: hvem du kan vælge, hvem der har spurgt, og hvordan I bliver forbundet. */
export async function aabnForbindelser(tilbage = null, mail = "") {
  if (!isConnected()) { toast("Log ind på din konto først"); return U.go("account"); }
  const d = dialog("Folk", `<div id="foInd"></div><h3>Bliv forbundet</h3><div class="pd-knapper"><button type="button" class="dw-cta" id="foLink">Vis mit link og min QR-kode</button></div><div id="foKode"></div>
    <form id="foMail" class="pj-budf" novalidate><input type="text" inputmode="email" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="Eller skriv en e-mail" aria-label="E-mail" value="${esc(mail)}" /><button type="submit" class="dw-soft">Spørg</button></form><div id="foSvar" role="status"></div><div id="foFolk"></div>`), q = (s) => d.querySelector(s);
  const vis = () => {
    if (!d.isConnected) return;
    q("#foInd").innerHTML = folk.requests.map((x) => `<div class="dw-tip"><p><b>${esc(x.name)}</b> (${esc(x.email)}) vil være forbundet med dig.</p><div><button type="button" data-foja="${+x.id}">Forbind</button><button type="button" class="no" data-fonej="${+x.id}">Nej tak</button></div></div>`).join("");
    q("#foFolk").innerHTML = (folk.people.length ? `<h3>${isAdmin() ? "Folk i din Jarvis" : "Du er forbundet med"}<span class="dw-n">${folk.people.length}</span></h3><ul class="pd-folk">${folk.people.map((p) => `<li>${avatar(p.name)}<div><b>${esc(p.name)}</b><small>${esc(p.email)}${p.via === "projekt" ? ", fra et fælles projekt" : ""}</small></div>${p.via === "kontakt" ? `<button type="button" class="dw-more" data-fofjern="${+p.user_id}" aria-label="Fjern forbindelsen til ${esc(p.name)}">${ic("close", 15)}</button>` : ""}</li>`).join("")}</ul>` : folk.hentet ? `<p class="pj-empty">Når I er forbundet, kan du vælge personen på listen i alle dine projekter.</p>` : "")
      + (folk.sent.length ? `<h3>Venter på svar</h3><ul class="pd-folk">${folk.sent.map((x) => `<li>${avatar(x.email)}<div><b>${esc(x.email)}</b></div><button type="button" class="dw-more" data-foslet="${+x.id}" aria-label="Fortryd forespørgslen til ${esc(x.email)}">${ic("close", 15)}</button></li>`).join("")}</ul>` : "") + (tilbage ? `<div class="pd-knapper pd-efter"><button type="button" class="dw-soft" id="foTilbage">Tilbage til projektet</button></div>` : "");
  };
  const kald = async (sti, method, body) => { try { saetFolk(await api(KON + sti, { method, body })); vis(); return true; } catch (x) { if (d.isConnected) q("#foSvar").innerHTML = `<p class="pf-err">${esc(fejl(x))}.</p>`; return false; } };
  d.addEventListener("click", async (e) => {
    const t = (n) => e.target.closest(`[data-${n}]`)?.dataset[n]; if (e.target.closest("#foTilbage")) return tilbage();
    if (t("foja")) return void ((await kald(`/${t("foja")}/accept`, "POST")) && toast("I er forbundet")); if (t("fonej")) return void kald(`/${t("fonej")}/decline`, "POST"); if (t("foslet")) return void kald(`/${t("foslet")}`, "DELETE"); if (t("fofjern")) return void kald(`/people/${t("fofjern")}`, "DELETE");
  });
  q("#foLink").onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { const { code } = await api(`${KON}/link`, { method: "POST" }), link = `${location.origin}${location.pathname.replace(/index\.html$/, "")}#folk=${code}`, { qrSvg } = await import("./qr.js"); if (!d.isConnected) return;
      q("#foKode").innerHTML = `<div class="pd-ny pd-qr">${qrSvg(link, 190)}<p>Lad den anden scanne koden med kameraet, eller send linket. Det virker i 7 dage, og den, der åbner det, bliver forbundet med dig.</p>${sendKnapper()}</div>`; sendKlik(q("#foKode"), "Forbind i Jarvis", `Hej\n\nÅbn linket, så er vi forbundet i Jarvis og kan dele projekter:\n${link}\n\nLinket virker i 7 dage.`); b.parentElement.remove(); }
    catch (x) { b.disabled = false; q("#foSvar").innerHTML = `<p class="pf-err">Linket kunne ikke laves: ${esc(fejl(x))}.</p>`; }
  };
  q("#foMail").onsubmit = async (e) => {
    e.preventDefault(); const i = q("#foMail input"), m = i.value.trim().toLowerCase(), svar = q("#foSvar"); if (!ERMAIL.test(m)) { svar.innerHTML = `<p class="pf-err">Skriv hele e-mailen, fx navn@firma.dk.</p>`; return i.focus(); }
    const har = folk.people.find((p) => p.email.toLowerCase() === m); if (har) { svar.innerHTML = `<p class="pd-ok">${esc(har.name)} er allerede på din liste.</p>`; return; }
    if (cachedUser()?.role === "super_admin" && folk.hentet > 1) return opretKonto(svar, m);
    if (await kald("", "POST", { email: m })) { i.value = ""; const nu = folk.people.find((p) => p.email.toLowerCase() === m); svar.innerHTML = `<p class="pd-ok">${nu ? `Du og ${esc(nu.name)} er forbundet.` : `Har ${esc(m)} en konto, får personen din forespørgsel i Jarvis.`}</p>`; }
  };
  vis(); await hentFolk(true); vis(); if (mail) q("#foMail").requestSubmit();
}
// Et link fra en anden (#folk=…): huskes, til man er logget ind, og forbinder først, når man selv siger ja
const LINK = "jarvis_forbind";
export function gemLink(hash = location.hash) { const m = String(hash).match(/^#folk=([A-Za-z0-9_-]{20,200})$/); if (!m) return false; try { localStorage.setItem(LINK, m[1]); } catch {} history.replaceState(null, "", location.pathname); return true; }
async function visLink() {
  let k = ""; try { k = localStorage.getItem(LINK) || ""; } catch {} if (!k || !isConnected()) return; try { localStorage.removeItem(LINK); } catch {}
  try { const { name } = await api(`${KON}/link/${encodeURIComponent(k)}`); if (!(await spoerg(`Bliv forbundet med ${name}?`, "Så kan I finde hinanden på navn og invitere hinanden til projekter. Ingen af jer kan se den andens ting, før I deler dem.", "Forbind", true))) return; saetFolk(await api(`${KON}/link/${encodeURIComponent(k)}`, { method: "POST" })); toast(`Du og ${name} er forbundet`, 5000); }
  catch (e) { toast(fejl(e), 6000); }
}

export async function aabnFolk(id, hvem = "") {
  const f = folder(id); if (!f) return;
  if (!isConnected()) { dialog("Tilføj andre", `<p>Log ind på din konto først, så kan andre komme med i projektet.</p><div class="pd-knapper"><button type="button" class="dw-cta" id="pdLogin">Gå til Konto</button></div>`).querySelector("#pdLogin").onclick = () => { $("#pjDlg").close(); U.go("account"); }; return; }
  const ejer = !f.delt || f.delt.role === "owner", d = dialog(ejer ? "Tilføj andre" : "I projektet", `<div id="pdForm"></div><div id="pdSvar" role="status"></div><ul class="pd-folk" id="pdFolk"></ul><div id="pdBund"></div>`), q = (s) => d.querySelector(s);
  let rolle = "editor", roert = false; const valgt = new Map();                    // user_id eller mail → { user_id, name, email }
  const liste = () => {
    const M = f.delt ? P.lager(state, f)?.members || [] : [];
    q("#pdFolk").innerHTML = (ejer && M.length > 1 ? `<li class="pd-over">I projektet</li>` : "") + M.map((m) => `<li>${avatar(m.name)}<div><b>${esc(m.name)}${m.user_id === mig() ? " (dig)" : ""}</b><small>${esc(m.email)}${m.role === "owner" || !ejer || m.status === "invited" ? `, ${STATUS(m).toLowerCase()}` : ""}</small></div>${ejer && m.role !== "owner" ? `<select data-rolle="${+m.id}" aria-label="Adgang for ${esc(m.name)}"><option value="editor" ${m.role === "editor" ? "selected" : ""}>Kan rette</option><option value="viewer" ${m.role === "viewer" ? "selected" : ""}>Kan se</option></select><button type="button" class="dw-more" data-ud="${+m.id}" aria-label="Fjern ${esc(m.name)}">${ic("close", 15)}</button>` : ""}</li>`).join("");
    q("#pdBund").innerHTML = f.delt ? `<button type="button" class="pf-del" id="pdStop">${ejer ? "Stop delingen" : "Forlad projektet"}</button>` : "";
    if (q("#pdStop")) q("#pdStop").onclick = async () => { if (await spoerg(ejer ? "Stop delingen?" : "Forlad projektet?", ejer ? "De andre mister adgangen med det samme. Projektet og alt indhold bliver hos dig." : "Du kan ikke længere se projektet. Det, du selv har lavet, bliver hos dig.", ejer ? "Stop delingen" : "Forlad projektet")) { if (await forlad(f, ejer)) folder(f.id) ? opdater(f.id) : U.go("chat"); } };
  };
  const nyeM = (r) => { const c = P.lager(state, f); if (c && r?.members) { c.members = r.members; save("delte"); } liste(); opdater(f.id); };
  if (ejer) {
    q("#pdForm").innerHTML = `<form id="pdInv" novalidate><input id="pdMail" type="text" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Søg navn, eller skriv en e-mail" aria-label="Find en person" value="${esc(/@/.test(hvem) ? hvem : "")}" />
      <ul class="pj-ting pd-find" id="pdFind"></ul><button type="button" class="dw-soft" id="pdFlere">${ic("people", 16)}<span>Bliv forbundet med flere</span></button>
      <div class="pd-valg" role="radiogroup" aria-label="Adgang">${[["editor", "Kan rette"], ["viewer", "Kan se"]].map(([k, l]) => `<button type="button" role="radio" data-valg="${k}" aria-checked="${k === rolle}">${l}</button>`).join("")}</div>
      <button type="submit" class="dw-cta" id="pdSend">Inviter</button>
      <p class="pf-h pd-note">Alle i projektet ser det samme som dig, også samtalerne, og kan arbejde videre på det. En samtale kan gøres til "Kun mig" på projektsiden.</p></form>`;
    const inp = q("#pdMail"), noegl = (p) => (p.user_id ? `u${p.user_id}` : p.email);
    const find = () => {
      const M = new Set((f.delt ? P.lager(state, f)?.members || [] : []).map((m) => m.user_id)), n = inp.value.trim().toLowerCase(), alle = [...valgt.values(), ...folk.people.filter((p) => !valgt.has(noegl(p)))].filter((p) => !M.has(p.user_id));
      const L = alle.filter((p) => valgt.has(noegl(p)) || !n || `${p.name} ${p.email}`.toLowerCase().includes(n)), nyMail = ERMAIL.test(n) && !L.some((p) => p.email.toLowerCase() === n);
      q("#pdFind").innerHTML = L.slice(0, 60).map((p) => `<li><button type="button" class="pj-t" data-person="${esc(noegl(p))}" aria-pressed="${valgt.has(noegl(p))}">${avatar(p.name)}<span class="pj-tt"><b>${esc(p.name)}</b><small>${esc(p.email)}</small></span><span class="pd-tik">${valgt.has(noegl(p)) ? ic("tick", 15) : ""}</span></button></li>`).join("")
        + (nyMail ? `<li><button type="button" class="pj-t" data-nymail="${esc(n)}"><span class="pj-ti">${ic("mail", 18)}</span><span class="pj-tt"><b>${esc(n)}</b><small>Tryk for at vælge denne e-mail</small></span></button></li>` : "")
        || `<li class="pj-empty">${!folk.hentet ? "Henter dine folk …" : n ? "Ingen fundet. Skriv hele e-mailen, så kan du invitere personen alligevel." : "Du er ikke forbundet med nogen endnu. Skriv en e-mail, eller send dit link."}</li>`;
      q("#pdSend").textContent = valgt.size > 1 ? `Inviter ${valgt.size}` : valgt.size ? `Inviter ${[...valgt.values()][0].name}` : "Inviter";
    };
    const forvaelg = () => { for (const n of hvem.split(/,| og | & /u).map((x) => x.trim().toLowerCase()).filter((x) => x && !x.includes("@"))) { const T = folk.people.filter((p) => p.name.toLowerCase() === n || p.name.toLowerCase().startsWith(n + " ")); if (T.length === 1) valgt.set(noegl(T[0]), T[0]); else if (!inp.value) inp.value = n; } };
    forvaelg(); find(); hentFolk(true).then(() => { if (!d.isConnected) return; if (!valgt.size && !roert) { if (hvem && !ERMAIL.test(hvem)) inp.value = ""; forvaelg(); } find(); });
    inp.oninput = () => { roert = true; q("#pdSvar").innerHTML = ""; find(); }; inp.onkeydown = (e) => { if (e.key === "Enter" && !valgt.size && !ERMAIL.test(inp.value.trim())) { const b = q("#pdFind [data-person]"); if (b && inp.value.trim()) { e.preventDefault(); b.click(); } } };
    q("#pdFind").onclick = (e) => { const p = e.target.closest("[data-person]"), m = e.target.closest("[data-nymail]"); if (p) { const k = p.dataset.person, x = valgt.get(k) || folk.people.find((y) => noegl(y) === k); valgt.has(k) ? valgt.delete(k) : valgt.set(k, x); } if (m) valgt.set(m.dataset.nymail, { name: m.dataset.nymail, email: m.dataset.nymail }); if (p || m) { roert = true; inp.value = ""; q("#pdSvar").innerHTML = ""; find(); } };
    q("#pdFlere").onclick = () => aabnForbindelser(() => aabnFolk(id));
    d.querySelectorAll("[data-valg]").forEach((b) => (b.onclick = () => { rolle = b.dataset.valg; d.querySelectorAll("[data-valg]").forEach((x) => x.setAttribute("aria-checked", x === b)); }));
    q("#pdInv").onsubmit = (e) => {
      e.preventDefault(); const mail = inp.value.trim().toLowerCase(), svar = q("#pdSvar"), knap = q("#pdSend"); if (ERMAIL.test(mail)) { const p = folk.people.find((x) => x.email.toLowerCase() === mail) || { name: mail, email: mail }; valgt.set(noegl(p), p); }
      if (!valgt.size) { svar.innerHTML = `<p class="pf-err">Vælg en person på listen, eller skriv en e-mail, fx navn@firma.dk.</p>`; return inp.focus(); }
      knap.disabled = true; knap.textContent = "Inviterer …"; svar.innerHTML = "";
      laas(async () => {
        const ok = [], fejlet = []; let uden = "";
        try {
          if (!f.delt) { const r = await srv.opret(f.name); f.delt = { id: r.id, role: "owner", ejer: "" }; f.updatedAt = Date.now(); save("folders"); }
          for (const [k, p] of [...valgt]) try { const r = await srv.inviter(f.delt.id, p.user_id ? { user_id: p.user_id } : { email: p.email }, rolle); ok.push(p.name); valgt.delete(k); if (r.account === false) uden = p.email; const c = P.lager(state, f); if (c) c.members = r.members; } catch (x) { fejlet.push(`${p.name}: ${fejl(x)}`); }
          await synkEt(f);
        } catch (x) { fejlet.push(fejl(x)); }
        nyeM(); if (!d.isConnected) return; inp.value = ""; knap.disabled = false; find();
        svar.innerHTML = (ok.length ? `<p class="pd-ok">${esc(ok.join(", "))} er inviteret og skal selv sige ja under Projekter i sin Jarvis.</p>` : "") + (fejlet.length ? `<p class="pf-err">Det lykkedes ikke for ${esc(fejlet.join(". "))}.</p>` : "");
        if (uden) { const b = document.createElement("div"); svar.append(b); opretKonto(b, uden, f.name); }
      });
    };
  }
  liste();
  q("#pdFolk").onchange = (e) => { const s = e.target.closest("[data-rolle]"); if (s) srv.rolle(f.delt.id, s.dataset.rolle, s.value).then(nyeM, (x) => { toast(fejl(x)); liste(); }); };
  q("#pdFolk").onclick = (e) => { const b = e.target.closest("[data-ud]"); if (b) { b.disabled = true; srv.fjern(f.delt.id, b.dataset.ud).then((r) => { nyeM(r); toast("Personen er fjernet fra projektet"); }, (x) => { b.disabled = false; toast(fejl(x)); }); } };
}

// ---------------- Projektsiden ----------------
let filter = "", lukket = new Set(), vist = "", valg = null, kort = false, siden = 0; try { kort = localStorage.getItem("jarvis_pj_vis") === "kort"; } catch {}
const FARVE = { tegning: 200, model3d: 262, beregning: 32, dokument: 215, hjemmeside: 285, regning: 145, faktura: 145, tilbud: 145, investering: 145, ejendom: 95, boligsag: 95, moede: 340, sag: 350, plan: 170, design: 320, animation: 320, bordfelt: 185, teknik: 32, fil: 220, samtale: 190 };
const EXT = { pdf: 5, xls: 145, xlsx: 145, csv: 145, doc: 215, docx: 215, ppt: 25, pptx: 25, dxf: 200, dwg: 200, ifc: 200, stl: 262, step: 262, stp: 262, obj: 262, zip: 45 };
/** Lille billede af en ting: plantegningens vægge, selve fotoet eller et ikon i slagsens farve. */
const miniHTML = (t) => { const p = t.k === "tegning" ? Find.miniPlan(t.data?.model) : "", e = t.k === "fil" && !BILLEDE.test(t.titel) ? t.titel.match(/\.([a-z0-9]{2,4})$/i)?.[1] || "" : ""; return `<span class="pj-ti ${p ? "pj-plan" : ""}" style="--h:${EXT[e.toLowerCase()] ?? FARVE[t.k] ?? 210}" ${t.k === "fil" && BILLEDE.test(t.titel) ? `data-mini="${esc(t.id)}"` : ""}>${p || (e ? `<em>${esc(e.toUpperCase())}</em>` : ic(P.SLAGS[t.k].ikon, 18))}</span>`; };
const minier = new Map();
async function hentMinier(f) {
  for (const el of [...document.querySelectorAll("#pvFiles [data-mini]")].slice(0, 40)) {
    const id = el.dataset.mini; let u = minier.get(id);
    if (u === undefined) { minier.set(id, null); const t = P.indhold(state, f, ["fil"]).find((x) => x.id === id); if (!t || (t.data?.size || 0) > 6e6) continue; const b = await original({ ...t.data, id }).catch(() => null); if (!b) { minier.delete(id); continue; } u = await lilleBillede(b).catch(() => null); minier.set(id, u); }
    if (u) for (const x of document.querySelectorAll(`#pvFiles [data-mini="${CSS.escape(id)}"]`)) { x.innerHTML = `<img src="${u}" alt="" />`; x.classList.add("pj-foto"); }
  }
}
async function lilleBillede(b) { const m = await createImageBitmap(b instanceof Blob ? b : new Blob([b])), k = Math.min(1, 320 / Math.max(m.width, m.height)), c = document.createElement("canvas"); c.width = Math.max(1, m.width * k); c.height = Math.max(1, m.height * k); c.getContext("2d").drawImage(m, 0, 0, c.width, c.height); m.close?.(); return c.toDataURL("image/webp", 0.8); }
const kr = (n) => `${(Math.round(n * 100) / 100).toLocaleString("da-DK")} kr.`;
export function indholdHTML(f) {
  const alt = P.indhold(state, f).filter((t) => t.k !== "opgave"), slags = Object.keys(P.SLAGS).filter((k) => alt.some((t) => t.k === k)), se = P.kunSe(f), M = P.mapper(f); if (!slags.includes(filter)) filter = "";
  const L = Viden.ordnet(f, alt.filter((t) => !filter || t.k === filter), (t) => P.noegle(t.k, t.id)), sted = (t) => P.mappeAf(f, P.noegle(t.k, t.id));
  const chat = filter ? [] : state.conversations.filter((c) => c.folder === f.id && !c.temp && !c.archived && c.messages?.length && P.mappeAf(f, P.noegle("samtale", c.id)));
  const KT = {}; for (const k of Viden.kommentarer(f)) KT[k.key] = (KT[k.key] || 0) + 1; const antalK = (key) => (KT[key] ? (KT[key] === 1 ? "1 kommentar" : `${KT[key]} kommentarer`) : "");
  const raekke = (t) => { const S = P.SLAGS[t.k], hvem = f.delt && t.by ? navnPaa(f, t.by) : "", key = esc(P.noegle(t.k, t.id));
    return `<li data-traek="${key}" class="${valg?.has(P.noegle(t.k, t.id)) ? "pj-valgt" : ""}"><button type="button" class="pj-t" data-aabn="${key}" ${valg ? `aria-pressed="${valg.has(P.noegle(t.k, t.id))}"` : ""}>${miniHTML(t)}<span class="pj-tt"><b>${esc(t.titel)}</b><small>${esc([antalK(P.noegle(t.k, t.id)), S.navn, t.fakta].filter(Boolean).join(", "))}</small>${t.fejl ? `<small class="bad">Ikke delt: ${esc(t.fejl)}</small>` : f.delt && t.data?.ikkeDelt ? `<small class="bad">De andre får kun teksten: ${esc(t.data.ikkeDelt)}</small>` : ""}</span><span class="pj-tn">${esc([hvem, dato(t.tid)].filter(Boolean).join(", "))}</span></button>${se ? "" : `<button type="button" class="dw-more" data-tmenu="${key}" aria-label="Flyt eller fjern ${esc(t.titel)}">${ic("dots", 16)}</button>`}</li>`; };
  const samtale = (c) => `<li data-traek="${esc(P.noegle("samtale", c.id))}" class="${valg?.has(P.noegle("samtale", c.id)) ? "pj-valgt" : ""}"><button type="button" class="pj-t" data-aabnsamtale="${esc(c.id)}"><span class="pj-ti" style="--h:190">${ic("chat", 18)}</span><span class="pj-tt"><b>${esc(c.title || "Samtale")}</b><small>Samtale</small></span></button>${se ? "" : `<button type="button" class="dw-more" data-tmenu="${esc(P.noegle("samtale", c.id))}" aria-label="Flyt ${esc(c.title || "samtalen")}">${ic("dots", 16)}</button>`}</li>`;
  const T = P.traeMapper(f), born = (id) => T.filter((m) => m.over === id && m.dybde > 0), tael = (id) => { const u = P.under(f, id); return L.filter((t) => u.has(sted(t))).length + chat.filter((c) => u.has(P.mappeAf(f, P.noegle("samtale", c.id)))).length; };
  const mappeHTML = (m) => { const ting = L.filter((t) => sted(t) === m.id), cs = chat.filter((c) => P.mappeAf(f, P.noegle("samtale", c.id)) === m.id), n = tael(m.id), aaben = !lukket.has(m.id); if (filter && !n) return "";
    return `<section class="pj-mappe ${vist === m.id ? "vist" : ""} ${m.dybde ? "pj-under" : ""}" data-mappe="${esc(m.id)}" data-slip="${esc(m.id)}"><div class="pj-mh" data-traek="${esc("mappe:" + m.id)}"><button type="button" class="pj-mt" data-fold="${esc(m.id)}" aria-expanded="${aaben}">${ic("chevdown", 15)}${ic("folder", 17)}<b>${esc(m.navn)}</b><span class="dw-n">${n || ""}</span></button>${se ? "" : `<button type="button" class="dw-more" data-mplus="${esc(m.id)}" aria-label="Tilføj til ${esc(m.navn)}">${ic("plus", 16)}</button><button type="button" class="dw-more" data-mmenu="${esc(m.id)}" aria-label="Omdøb, flyt eller slet ${esc(m.navn)}">${ic("dots", 16)}</button>`}</div>
      ${aaben ? `<ul class="pj-ting">${ting.map(raekke).join("")}${cs.map(samtale).join("")}</ul>${born(m.id).map(mappeHTML).join("")}` : ""}</section>`; };
  const grupper = T.filter((m) => !m.dybde).map(mappeHTML).join("");
  const loese = L.filter((t) => !sted(t));
  return `<div class="pj-h"><h2>Indhold<span class="dw-n">${alt.length || ""}</span></h2>${se ? "" : `<span class="pj-hk">${alt.length > 1 ? `<button type="button" class="dw-soft pj-ik" id="pjVaelg" aria-pressed="${!!valg}" aria-label="${valg ? "Færdig med at vælge" : "Vælg flere"}">${ic("check", 16)}</button>` : ""}${alt.length ? `<button type="button" class="dw-soft pj-ik" id="pjVis" aria-label="${kort ? "Vis som liste" : "Vis som kort"}">${ic(kort ? "menu" : "grid", 16)}</button>` : ""}<button type="button" class="dw-soft pj-ik" id="pjNyMappe" aria-label="Ny mappe" title="Ny mappe">${ic("folder", 16)}</button><button type="button" class="dw-soft" id="pvAdd">${ic("plus", 15)}<span>Tilføj</span></button></span>`}</div>
    ${slags.length > 1 ? `<div class="dw-chips pj-chips" role="group" aria-label="Vis kun">${[["", "Alt"], ...slags.map((k) => [k, P.SLAGS[k].fler])].map(([k, l]) => `<button type="button" class="dw-chip ${filter === k ? "on" : ""}" data-pfilter="${k}" aria-pressed="${filter === k}">${l}</button>`).join("")}</div>` : ""}
    ${valg ? `<div class="pj-valgbar" role="status"><span>${valg.size ? `${valg.size} valgt` : "Tryk på det, du vil flytte"}</span><button type="button" class="dw-cta" id="pjFlytValgte" ${valg.size ? "" : "disabled"}>Flyt til mappe</button>${[...valg].filter((k) => ["fil", "dokument", "moede", "sag"].includes(k.split(":")[0])).length > 1 ? `<button type="button" class="dw-soft" id="pjSammen">Sammenlign</button>` : ""}<button type="button" class="dw-soft" id="pjSlutValg">Færdig</button></div>` : se ? "" : fundetHTML(f) || rydHTML(f)}
    <div id="pvFiles" class="${kort ? "pj-kort" : ""}">${grupper}${M.length && loese.length ? `<h3 class="pj-uden">Uden mappe</h3>` : ""}<ul class="pj-ting" data-slip="">${loese.map(raekke).join("")}</ul></div>
    ${se || !alt.length ? "" : `<button type="button" class="pj-auto" id="pjAuto" role="switch" aria-checked="${!!f.auto}"><span><b>Jarvis ordner nye filer selv</b><small>${f.auto ? "Lægger dem i mapper og fører priser og frister ind" : "Slå til, så spørger den ikke hver gang"}</small></span><i aria-hidden="true"></i></button>${f.auto && f.jlog?.length ? `<ul class="pj-log">${f.jlog.slice(-3).reverse().map((x) => `<li>${esc(x.tekst)}<small>${esc(dato(x.t))}</small></li>`).join("")}</ul>` : ""}`}
    ${alt.length || M.length ? "" : `<p class="pj-empty">${se ? "Der er ikke lagt noget i projektet endnu." : `Saml tegninger, 3D-modeller, beregninger, regninger, dokumenter og filer her, og del dem op i mapper. Tryk Tilføj, eller sig til Jarvis: "Læg tegningen i projektet ${esc(f.name)}".`}</p>`}`;
}
/** Slået til af brugeren: de filer, man selv lige har lagt i, bliver lagt på plads, og pris og frist ført ind. Alt kan fortrydes samlet, og det står i loggen. */
function ordnSelv(f, keys) {
  const R = Find.foreslaa(state, f).flyt.filter((x) => keys.includes(x.key)), F = Viden.fund(state, f).filter((x) => keys.includes(x.key)); if (!R.length && !F.length) return;
  for (const x of R) P.flyt(f, x.key, x.til); const linjer = [], opg = [], ting = [...R.map((x) => `${x.titel} ligger i ${x.navn}`)];
  for (const x of F) if (x.slags === "budget") { const foer = new Set((f.budget || []).map((b) => b.id)); P.budgetLinje(f, { tekst: x.tekst, beloeb: x.beloeb }, uid); linjer.push(...(f.budget || []).filter((b) => !foer.has(b.id)).map((b) => b.id)); ting.push(`${kr(x.beloeb)} fra ${x.kilde} står i budgettet`); } else { const o = { id: uid(), title: x.tekst, due: new Date(`${x.dato}T09:00`).toISOString(), priority: 2, done: false, createdAt: Date.now(), folder: f.id }; state.tasks.unshift(o); opg.push(o.id); ting.push(`${x.tekst} er en opgave med frist ${dag(x.dato)}`); }
  const t = Date.now(); f.jlog = [...(f.jlog || []), ...ting.map((tekst) => ({ tekst: tekst.slice(0, 200), t }))].slice(-30); save("folders"); if (opg.length) save("tasks"); malet?.tegn();
  setTimeout(() => fortryd(ting.length === 1 ? ting[0] : `Jarvis har ordnet ${ting.length} ting`, () => { const g = folder(f.id); if (!g) return; for (const x of R) P.flyt(g, x.key, ""); g.budget = (g.budget || []).filter((b) => !linjer.includes(b.id)); state.tasks = state.tasks.filter((o) => !opg.includes(o.id)); g.jlog = (g.jlog || []).filter((x) => x.t !== t); g.nejfund = [...new Set([...(g.nejfund || []), ...F.map((x) => x.id)])]; g.ladligge = [...new Set([...(g.ladligge || []), ...R.map((x) => x.key)])]; save("folders"); save("tasks"); malet?.tegn(); }), 60);
}

/** Beløb og frister, Jarvis har fundet i filerne. Ét forslag ad gangen: først det her, så oprydningen. */
let fundCache = { n: "", L: [] };
function fundene(f) { const n = `${f.id}${Viden.aftryk(state, f)}${(f.nejfund || []).length}`; if (fundCache.n !== n) fundCache = { n, L: Viden.fund(state, f) }; return fundCache.L; }
const dag = (iso) => new Date(`${iso}T12:00`).toLocaleDateString("da-DK", { day: "numeric", month: "long", year: "numeric" });
function fundetHTML(f) {
  const L = fundene(f); if (!L.length) return "";
  return `<div class="pj-ryd pj-fundet"><div class="pj-rydh"><span class="pj-rydi">${ic("spark", 18)}</span><p><b>${L.length === 1 ? "Jarvis fandt noget i en fil" : `Jarvis fandt ${L.length} ting i filerne`}</b><small>Tjek, og tilføj det, der passer</small></p><button type="button" class="dw-more" id="pjFundNej" aria-label="Nej tak til dem alle">${ic("close", 16)}</button></div>
    <ul>${L.map((x) => `<li><span><b>${x.slags === "budget" ? esc(kr(x.beloeb)) : esc(dag(x.dato))}</b> ${esc(x.tekst)}<small>${x.slags === "budget" ? "Til budgettet" : "Som opgave"}, fra <button type="button" class="pj-kilde" data-aabn="${esc(x.key)}">${esc(x.kilde)}</button></small></span><button type="button" class="dw-soft pj-ik" data-fundja="${esc(x.id)}" aria-label="Tilføj ${esc(x.tekst)}">${ic("plus", 16)}</button></li>`).join("")}</ul>
    ${L.length > 1 ? `<div class="pj-rydk"><button type="button" class="dw-cta" id="pjFundAlle">Tilføj alle</button></div>` : ""}</div>`;
}
function tagFund(f, L) {
  const linjer = [], opg = []; for (const x of L) if (x.slags === "budget") { const foer = new Set((f.budget || []).map((b) => b.id)); P.budgetLinje(f, { tekst: x.tekst, beloeb: x.beloeb }, uid); linjer.push(...(f.budget || []).filter((b) => !foer.has(b.id)).map((b) => b.id)); } else { const o = { id: uid(), title: x.tekst, due: new Date(`${x.dato}T09:00`).toISOString(), priority: 2, done: false, createdAt: Date.now(), folder: f.id }; state.tasks.unshift(o); opg.push(o.id); }
  if (linjer.length) save("folders"); if (opg.length) save("tasks"); malet?.tegn();
  fortryd(L.length === 1 ? (linjer.length ? "Lagt i budgettet" : "Lagt som opgave") : `${L.length} ting er tilføjet`, () => { const g = folder(f.id); if (!g) return; g.budget = (g.budget || []).filter((b) => !linjer.includes(b.id)); g.updatedAt = Date.now(); state.tasks = state.tasks.filter((o) => !opg.includes(o.id)); save("folders"); save("tasks"); malet?.tegn(); });
}
/** Overblikket: skrives af AI'en, når man beder om det, og bliver liggende, til man vil have et nyt. */
let obTravl = "", obFejl = "";
function overblikHTML(f) {
  const o = f.overblik, T = P.indhold(state, f); if (!o && !T.length && !f.instructions) return ""; const li = (L) => L.map((x) => `<li>${esc(x)}</li>`).join(""), har = new Set(opgaver(f).map((x) => x.title)), se = P.kunSe(f);
  if (obTravl === f.id) return `<div class="pj-ob" role="status"><p class="pj-obt">Jarvis læser projektet …</p><div class="pj-obs"></div></div>`;
  if (!o) return obFejl ? `<p class="pf-err">${esc(obFejl)}</p>` : "";
  return `<div class="pj-ob"><div class="pj-obh"><h2>Overblik</h2><button type="button" class="dw-soft" id="pjOb">${ic("refresh", 15)}<span>${o.h !== Viden.aftryk(state, f) ? "Opdatér, der er nyt" : "Lav et nyt"}</span></button></div><p>${esc(o.status)}</p>
    ${o.mangler.length ? `<h3>Mangler</h3><ul>${li(o.mangler)}</ul>` : ""}${o.naeste.length ? `<h3>Næste skridt</h3><ul class="pj-obn">${o.naeste.map((x, i) => `<li><span>${esc(x)}</span>${se ? "" : har.has(x) ? `<small>Er en opgave</small>` : `<button type="button" class="dw-soft" data-obopg="${i}" aria-label="Gør til opgave: ${esc(x)}">Gør til opgave</button>`}</li>`).join("")}</ul>` : ""}<p class="pj-obt">Skrevet af AI ${esc(dato(o.t))}. Tjek vigtige tal i filerne.</p>${obFejl ? `<p class="pf-err">${esc(obFejl)}</p>` : ""}</div>`;
}
async function lavOverblik(id) {
  if (obTravl) return null; let f = folder(id); if (!f) return null; obTravl = id; obFejl = ""; tegnOverblik(f);
  try { const h = Viden.aftryk(state, f), svar = await U.generate([{ role: "system", content: Viden.OVERBLIK }, { role: "user", content: P.projektKontekst(state, f, "status mangler frist pris næste skridt aftale", 2400).slice(0, 9000) }], { background: true, temperature: 0.2, max_tokens: 900 }), o = Viden.laesOverblik(svar); if (!o) throw new Error("svaret kunne ikke læses"); f = folder(id); if (f) { f.overblik = { ...o, h, t: Date.now() }; save("folders"); } return o; }
  catch (e) { obFejl = `Overblikket kunne ikke laves: ${fejl(e)}. Prøv igen om lidt.`; return null; } finally { obTravl = ""; f = folder(id); if (f && malet?.id === id) tegnOverblik(f); }
}
function tegnOverblik(f) { const el = $("#pjOverblik"); if (el && malet?.id === f.id) el.innerHTML = overblikHTML(f); }
export function kontaktHTML(f) { const K2 = Viden.kontakter(state, f); return K2.length ? `<h2>Kontakter fra filerne<span class="dw-n">${K2.length}</span></h2><ul class="pj-kon">${K2.map((k) => `<li><a href="${k.slags === "tlf" ? `tel:+45${esc(k.v)}` : `mailto:${esc(k.v)}`}">${esc(k.slags === "tlf" ? k.v.replace(/(\d\d)(?=\d)/g, "$1 ") : k.v)}</a><small>${esc(k.kilde)}</small></li>`).join("")}</ul>` : ""; }

/** "Jarvis kan lægge 4 ting på plads" – vises kun, når der er noget at gøre ved. */
let rydAaben = false;
function rydHTML(f) {
  const R = Find.foreslaa(state, f), n = R.flyt.length + R.nye.reduce((a, x) => a + x.keys.length, 0); if (!n) { rydAaben = false; return ""; }
  const G = new Map(); for (const x of R.flyt) G.set(x.navn, [...(G.get(x.navn) || []), x.titel]); for (const x of R.nye) G.set(x.navn, [...(G.get(x.navn) || []), ...x.titler]); const nye = new Set(R.nye.map((x) => x.navn));
  return `<div class="pj-ryd"><div class="pj-rydh"><span class="pj-rydi">${ic("spark", 18)}</span><p><b>${n === 1 ? "Jarvis ved, hvor 1 ting hører til" : `Jarvis kan lægge ${n} ting på plads`}</b><small>${esc([...G.keys()].slice(0, 4).join(", "))}${R.nye.length ? (R.nye.length === G.size ? ", som nye mapper" : "") : ""}</small></p><button type="button" class="dw-more" id="pjRydNej" aria-label="Lad dem ligge">${ic("close", 16)}</button></div>
    ${rydAaben ? `<ul>${[...G].map(([m, L]) => `<li>${ic("folder", 15)}<span><b>${esc(m)}</b>${nye.has(m) ? " (ny mappe)" : ""}<small>${esc(L.join(", "))}</small></span></li>`).join("")}</ul>` : ""}
    <div class="pj-rydk"><button type="button" class="dw-cta" id="pjRyd">Læg på plads</button><button type="button" class="dw-soft" id="pjRydSe" aria-expanded="${rydAaben}">${rydAaben ? "Skjul" : "Se hvordan"}</button></div></div>`;
}
/** Læg alt på plads efter forslagene. Kan fortrydes. → hvor mange ting */
function rydOp(f) {
  const R = Find.foreslaa(state, f), foer = { mapper: structuredClone(f.mapper || []), plads: { ...(f.plads || {}) } }, L = [...R.flyt.map((x) => [x.key, x.til])];
  for (const x of R.nye) { const m = P.nyMappe(f, x.navn, uid); if (m) for (const k of x.keys) L.push([k, m.id]); } if (!L.length) return 0;
  for (const [k, m] of L) { P.flyt(f, k, m); lukket.delete(m); } save("folders"); const nye = P.mapper(f).filter((m) => !foer.mapper.some((x) => x.id === m.id)).map((m) => m.id); maal();
  fortryd(`${L.length === 1 ? "1 ting er" : `${L.length} ting er`} lagt på plads`, () => { const g = folder(f.id); if (!g) return; for (const [k] of L) P.flyt(g, k, foer.plads[k] || ""); for (const id of nye) if (!Object.values(g.plads || {}).includes(id)) P.sletMappe(g, id); save("folders"); maal(); }); return L.length;
}
/** En besked med Fortryd. */
let fortUr = 0;
function fortryd(tekst, fn) {
  document.querySelector(".pj-fort")?.remove(); $("#toast")?.classList.add("hidden"); const d = document.createElement("div"); d.className = "pj-fort"; d.setAttribute("role", "status"); d.innerHTML = `<span>${esc(tekst)}</span><button type="button">Fortryd</button>`; document.body.append(d); clearTimeout(fortUr); fortUr = setTimeout(() => d.remove(), 7000);
  d.querySelector("button").onclick = () => { d.remove(); fn(); };
}
/** Flyt ting (eller en mappe) til en mappe, med fortryd. */
function flytTing(f, keys, til, ved = null) {
  const gammel = f.raekke ? { ...f.raekke } : null, her = Viden.ordnet(f, P.indhold(state, f).filter((t) => t.k !== "opgave").map((t) => P.noegle(t.k, t.id)), (k) => k), iMappe = her.filter((k) => P.mappeAf(f, k) === til), foerRk = iMappe.join();
  const nyRk = ved && !keys.some((k) => k.startsWith("samtale:")) && Viden.saetRaekke(f, iMappe, keys, ved.key, ved.efter), igen = (g) => { if (nyRk) gammel ? (g.raekke = gammel) : delete g.raekke; };
  if (nyRk && keys.every((k) => P.mappeAf(f, k) === til)) { if (Viden.ordnet(f, iMappe, (k) => k).join() === foerRk) return; valg = null; save("folders"); maal(); return fortryd("Rækkefølgen er ændret", () => { const g = folder(f.id); if (!g) return; igen(g); g.updatedAt = Date.now(); save("folders"); maal(); }); }
  const foer = keys.map((k) => [k, k.startsWith("mappe:") ? P.mapper(f).find((m) => "mappe:" + m.id === k)?.over || "" : P.mappeAf(f, k)]), et = (k, m) => (k.startsWith("mappe:") ? P.flytMappe(f, k.slice(6), m) : P.flyt(f, k, m)); if (foer.every(([, m]) => m === til)) return;
  for (const k of keys) et(k, til); if (til) lukket.delete(til); valg = null; save("folders"); maal(); const navn = til ? P.mapper(f).find((m) => m.id === til)?.navn : "";
  fortryd(`${keys.length > 1 ? `${keys.length} ting ligger` : keys[0].startsWith("mappe:") ? "Mappen ligger" : "Ligger"} nu ${navn ? `i ${navn}` : keys[0].startsWith("mappe:") ? "øverst i projektet" : "uden mappe"}`, () => { f = folder(f.id); if (!f) return; igen(f); for (const [k, m] of foer) et(k, m); save("folders"); maal(); });
}
const titelAf = (f, key) => { const [k, ...r] = key.split(":"), id = r.join(":"); return k === "mappe" ? P.mapper(f).find((m) => m.id === id)?.navn : k === "samtale" ? state.conversations.find((c) => c.id === id)?.title || "Samtale" : P.indhold(state, f, [k]).find((x) => x.id === id)?.titel; };

// ---------------- Find og overblik ----------------
const projektSamtaler = (f) => state.conversations.filter((c) => c.folder === f.id && !c.temp && c.messages?.length);
function fundHTML(f, q) {
  const R = Find.soeg(state, f, q, projektSamtaler(f)), u = (x) => (x ? `<small class="pj-udd">${esc(x[0])}<mark>${esc(x[1])}</mark>${esc(x[2])}</small>` : "");
  return `<button type="button" class="pj-t pj-spq" data-spoerg="${esc(q)}"><span class="pj-ti" style="--h:192">${ic("spark", 18)}</span><span class="pj-tt"><b>Spørg Jarvis: ${esc(q)}</b><small>Svar ud fra alt i projektet</small></span></button>
    ${R.length ? `<ul class="pj-ting">${R.map((x) => `<li><button type="button" class="pj-t" data-fund="${esc(x.art)}" data-fid="${esc(x.id)}"><span class="pj-ti" style="--h:${FARVE[x.art === "ting" ? x.id.split(":")[0] : x.art] ?? 210}">${ic(x.ikon, 18)}</span><span class="pj-tt"><b>${esc(x.titel)}</b><small>${esc(x.under)}</small>${u(x.uddrag)}</span></button></li>`).join("")}</ul>` : `<p class="pj-empty">Ingen filer, opgaver eller samtaler med de ord. Tryk Enter for at spørge Jarvis.</p>`}`;
}
export function visFund(id, q) {
  const el = $("#pjFund"), f = folder(id); if (!el || !f) return; const t = q.trim(), vis = t.length > 1; el.hidden = !vis; el.innerHTML = vis ? fundHTML(f, t) : ""; malet?.v.classList.toggle("pj-soeger", vis);
}
function aabnFund(f, art, id) {
  const ryd = () => { const q = $("#pjQ"); if (q) { q.value = ""; q.style.height = "auto"; } visFund(f.id, ""); }, hen = (el) => { if (!el) return; el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("pj-blink"); setTimeout(() => el.classList.remove("pj-blink"), 1600); };
  if (art === "ting") { const [k, ...r] = id.split(":"); return void aabn(f, k, r.join(":")); } if (art === "samtale") return U.openChat(id); ryd();
  if (art === "mappe") { for (const m of P.mapper(f)) if (P.under(f, m.id).has(id)) lukket.delete(m.id); filter = ""; maal(); return hen(document.querySelector(`.pj-mappe[data-mappe="${CSS.escape(id)}"]`)); }
  hen(art === "note" ? $("#pvCtx") : art === "budget" ? document.querySelector(`[data-bbetalt="${CSS.escape(id)}"]`)?.closest("li") : document.querySelector(`#pjTodo [value="${CSS.escape(id)}"]`)?.closest("li") || $("#pjTodo"));
}
let flereNu = false;
/** Det vigtigste lige nu, forløbet og spørgsmål, der passer til projektet. */
function nuHTML(f) {
  const N = Hj.naeste(state, f, { siden, mig: mig(), navn: (id) => navnPaa(f, id) }), S = Find.spoergsmaal(state, f), tb = Viden.tilbudene(state, f), [a, ...rest] = N;
  const knap = (x) => `data-goer="${esc(x.id)}"`;
  return svarHTML(f) + (a ? `<section class="pj-1 ${a.slags}"><span class="pj-1i">${ic(a.ikon, 20)}</span><div><h2>${esc(a.titel)}</h2>${a.hvorfor ? `<p>${esc(a.hvorfor)}</p>` : ""}<div class="pj-1k"><button type="button" class="dw-cta" ${knap(a)}>${esc(a.knap)}</button><button type="button" class="dw-soft" data-senere="${esc(a.id)}">Ikke nu</button></div></div></section>` : "")
    + (rest.length ? `<button type="button" class="pj-mere" id="pjMere" aria-expanded="${flereNu}">${flereNu ? "Vis færre" : `${rest.length} ${rest.length === 1 ? "ting" : "ting"} mere`}${ic("chevdown", 15)}</button>${flereNu ? `<ul class="pj-nu">${rest.map((x) => `<li class="${x.slags}"><button type="button" ${knap(x)}>${ic(x.ikon, 16)}<span>${esc(x.titel)}</span></button></li>`).join("")}</ul>` : ""}` : "") + forloebHTML(f)
    + (S.length || tb.length ? `<div class="pj-sp" role="group" aria-label="Spørg Jarvis">${f.overblik || obTravl === f.id ? "" : `<button type="button" id="pjOb">Lav et overblik</button>`}${tb.length ? `<button type="button" data-sammentilbud>Sammenlign de ${tb.length} tilbud</button>` : ""}${S.map((x) => `<button type="button" data-spoerg="${esc(x)}">${esc(x)}</button>`).join("")}</div>` : "");
}
/** Udfør den ene handling, et punkt har. */
function goer(f, id) {
  const x = Hj.naeste(state, f, { siden, mig: mig(), navn: (q) => navnPaa(f, q) }).find((q) => q.id === id); if (!x) return maal(); const ren = x.key.split(":").slice(1).join(":");
  if (x.gaa === "opgave") return opgaveMenu(f, ren); if (x.gaa === "kommentar") return kommentarDialog(f, x.key); if (x.gaa === "sammenlign") return void sammenlign(f, Viden.tilbudene(state, f)); if (x.gaa === "trin") return trinDialog(f, x.key);
  if (x.gaa === "budget") return $("#pjBudget")?.scrollIntoView({ block: "center", behavior: "smooth" }); if (x.gaa === "ting") return void aabn(f, x.key.split(":")[0], ren);
  if (x.gaa === "pris") { const l = (f.budget || []).find((b) => b.id === x.linje); if (!l) return; const foer = l.beloeb; l.beloeb = x.kr; f.updatedAt = Date.now(); save("folders"); maal(); fortryd(`${l.tekst} er rettet til ${kr(x.kr)}`, () => { const b = (folder(f.id)?.budget || []).find((q) => q.id === x.linje); if (b) { b.beloeb = foer; folder(f.id).updatedAt = Date.now(); save("folders"); maal(); } }); }
}
/** Forløbet: hvor langt er vi, og hvad mangler i den fase, vi er i? Jarvis krydser selv af, når den finder papiret. */
let faseAaben = null;
function forloebHTML(f) {
  const L = Hj.forloeb(state, f); if (!L) return ""; const vis = faseAaben ?? L.nu, F = L.faser[Math.min(vis, L.faser.length - 1)];
  return `<section class="pj-forloeb"><div class="pj-fl" role="tablist" aria-label="Forløb">${L.faser.map((x, i) => `<button type="button" role="tab" data-fase="${i}" aria-selected="${i === vis}" class="${x.klar ? "klar" : i === L.nu ? "nu" : ""}"><i>${x.klar ? ic("tick", 13) : i + 1}</i><span>${esc(x.navn)}</span></button>`).join("")}</div>
    <ul class="pj-trin" role="tabpanel">${F.trin.map((t) => `<li class="${t.klar ? "klar" : ""}"><button type="button" data-trin="${esc(t.id)}"><i>${t.klar ? ic("tick", 13) : ""}</i><span>${esc(t.navn)}</span><small>${esc(t.nej ? "Ikke relevant" : t.fundet ? t.fundet : t.klar ? "Klaret" : "Mangler")}</small></button></li>`).join("")}</ul></section>`;
}
function trinDialog(f, id) {
  const t = Hj.forloeb(state, f)?.faser.flatMap((x) => x.trin).find((x) => x.id === id); if (!t) return; const se = P.kunSe(f), har = opgaver(f).some((o) => !o.done && o.title.toLowerCase() === `skaf: ${t.navn}`.toLowerCase());
  const d = dialog(t.navn, `${t.fundet ? `<p>Jarvis har krydset den af, fordi den fandt <b>${esc(t.fundet)}</b>.</p>` : `<p>${t.klar ? "Den er krydset af." : "Den mangler. Læg papiret i projektet, så krydser Jarvis den selv af."}</p>`}${se ? "" : `<div class="pd-nyt">${t.key ? `<button type="button" data-g="se">${ic("eye", 20)}<span><b>Se den</b></span></button>` : ""}${t.klar ? "" : `<button type="button" data-g="fil">${ic("down", 20)}<span><b>Læg en fil i</b></span></button>${har ? "" : `<button type="button" data-g="opg">${ic("plus", 20)}<span><b>Lav en opgave</b></span></button>`}<button type="button" data-g="ja">${ic("check", 20)}<span><b>Den er klaret</b></span></button><button type="button" data-g="nej">${ic("close", 20)}<span><b>Ikke relevant for os</b></span></button>`}${t.sagt || t.nej ? `<button type="button" data-g="om">${ic("repeat", 20)}<span><b>Sæt den tilbage</b></span></button>` : ""}</div>`}`);
  d.addEventListener("click", (e) => { const g = e.target.closest("[data-g]")?.dataset.g; if (!g) return; d.close(); const x = folder(f.id); if (!x) return;
    if (g === "se") { const [k, ...q] = t.key.split(":"); return void aabn(x, k, q.join(":")); } if (g === "fil") return $("#pvFile").click();
    if (g === "opg") { const o = { id: uid(), title: `Skaf: ${t.navn}`, due: null, priority: 2, done: false, createdAt: Date.now(), folder: x.id }; state.tasks.unshift(o); save("tasks"); malet?.tegn(); return opgaveMenu(x, o.id); }
    x.trin = { ...(x.trin || {}) }; if (g === "om") delete x.trin[id]; else x.trin[id] = g; x.updatedAt = Date.now(); save("folders"); if (x.delt) planlaeg(300); maal(); });
}

// ---------------- Svar direkte på siden ----------------
let svar = null;            // { id, q, a, travl, fejl, gjort } – kun på denne enhed, til man går videre
function svarHTML(f) {
  if (svar?.id !== f.id) return ""; const K = svar.travl || svar.gjort ? [] : Hj.kilder(state, f, svar.a);
  return `<section class="pj-svar" aria-live="polite"><div class="pj-svh"><b>${esc(svar.q)}</b><button type="button" class="dw-more" id="pjSvarLuk" aria-label="Luk svaret">${ic("close", 15)}</button></div><div class="pj-sva" id="pjSva">${svar.a ? md(svar.a) : svar.fejl ? `<p class="pf-err">${esc(svar.fejl)}</p>` : `<div class="pj-obs"></div>`}</div>
    ${K.length ? `<div class="pj-svk">${K.map((k) => `<button type="button" data-aabn="${esc(k.key)}">${ic("file", 14)}<span>${esc(k.titel)}</span></button>`).join("")}</div>` : ""}${svar.travl || svar.gjort ? "" : `<div class="pj-1k"><button type="button" class="dw-soft" id="pjSvarChat">Fortsæt i chatten</button></div>`}</section>`;
}
/** Spørg eller bed om noget fra projektsiden: kendte ønsker udføres med det samme, spørgsmål besvares her, og resten går til chatten. */
export async function spoergHer(id, t) {
  let f = folder(id); const q = String(t || "").trim(); if (!f || !q) return; const felt = $("#pjQ"); if (felt) { felt.value = ""; felt.style.height = "auto"; felt.blur(); } visFund(id, "");
  const o = projektOrd(q, { folders: state.folders || [], her: id });
  if (o && (!o.f || o.f.id === id) && !["laeg", "opret", "aabn"].includes(o.goer)) { if (o.goer === "find") { if (felt) { felt.value = o.tekst; visFund(id, o.tekst); } return; } svar = { id, q, a: "", travl: true }; maal(); let r; try { r = (await udfoer({ ...o, f })).svar; } catch (e) { r = `Det lykkedes ikke: ${fejl(e)}.`; } svar = ["overblik", "sammenlign", "inviter", "folk"].includes(o.goer) ? null : { id, q, a: r, gjort: true }; f = folder(id); if (malet?.id === id && malet.v.isConnected) malet.tegn(); return; }
  if (o || !Hj.erSpoergsmaal(q)) return U.spoerg(id, q);
  const min = (svar = { id, q, a: "", travl: true, foer: svar?.id === id && svar.a && !svar.gjort ? { q: svar.q, a: svar.a } : null }); maal(); scrollTo({ top: 0, behavior: "smooth" });
  const vis = (a) => { if (svar !== min) return; min.a = a; const el = $("#pjSva"); if (el && malet?.id === id) el.innerHTML = md(a); };
  try { const a = await U.generate([{ role: "system", content: `${Hj.SVAR}\n\n${P.projektKontekst(state, f, q, 2400).slice(0, 10000)}` }, ...(min.foer ? [{ role: "user", content: min.foer.q }, { role: "assistant", content: min.foer.a.slice(0, 1500) }] : []), { role: "user", content: q }], { temperature: 0.2, max_tokens: 700, onToken: vis }); min.a = String(a || "").trim(); if (!min.a) throw new Error("der kom intet svar"); }
  catch (e) { if (!min.a) min.fejl = `Jeg kunne ikke svare lige nu: ${fejl(e)}. Prøv igen, eller spørg i chatten.`; } finally { min.travl = false; if (svar === min && malet?.id === id) maal(); }
}
function svarTilChat(f) { if (!svar || svar.id !== f.id) return; const n = Date.now(), c = { id: uid(), title: svar.q.slice(0, 50), agent: f.agent || state.settings.agent, folder: f.id, messages: [{ role: "user", content: svar.q, ts: n - 1 }, ...(svar.a ? [{ role: "assistant", content: svar.a, ts: n, done: true }] : [])], createdAt: n, updatedAt: n }; state.conversations.unshift(c); save("conversations"); svar = null; U.openChat(c.id); }

/** Budgettet på projektsiden: linjer, der kan krydses af som betalt, og summen. */
export function budgetHTML(f) {
  const B = P.budget(f), se = P.kunSe(f);
  return `<h2>Budget<span class="dw-n">${B.linjer.length || ""}</span></h2>
    ${B.linjer.length ? `<ul class="pj-bud">${B.linjer.map((b) => `<li class="${b.betalt ? "done" : ""}"><label><input type="checkbox" data-bbetalt="${esc(b.id)}" ${b.betalt ? "checked" : ""} ${se ? "disabled" : ""} aria-label="${esc(b.tekst)} er betalt" /><span>${esc(b.tekst)}</span></label><b>${esc(kr(b.beloeb))}</b>${se ? "" : `<button type="button" class="dw-more" data-bslet="${esc(b.id)}" aria-label="Fjern ${esc(b.tekst)}">${ic("close", 13)}</button>`}</li>`).join("")}</ul>
      ${B.betalt && B.ialt > 0 ? `<div class="pj-bar" role="img" aria-label="${Math.round((B.betalt / B.ialt) * 100)} procent er betalt"><i style="width:${Math.min(100, Math.max(0, (B.betalt / B.ialt) * 100))}%"></i></div>` : ""}<dl class="pj-sum"><dt>I alt</dt><dd>${esc(kr(B.ialt))}</dd>${B.betalt ? `<dt>Betalt</dt><dd>${esc(kr(B.betalt))}</dd><dt>Mangler</dt><dd>${esc(kr(B.rest))}</dd>` : ""}${Hj.ramme(f) ? `<dt>Rammen</dt><dd>${esc(kr(Hj.ramme(f)))}</dd><dt>${B.ialt > Hj.ramme(f) ? "Over rammen" : "Tilbage af rammen"}</dt><dd class="${B.ialt > Hj.ramme(f) ? "bad" : ""}">${esc(kr(Math.abs(Hj.ramme(f) - B.ialt)))}</dd>` : ""}</dl>` : `<p class="pj-empty">${se ? "Der er ikke lagt et budget endnu." : "Skriv posterne, så holder Jarvis styr på summen og bruger tallene i sine svar."}</p>`}
    ${se ? "" : `<form id="pjBud" class="pj-budf"><input id="pjBudT" maxlength="120" placeholder="Post, fx Advokat" aria-label="Post" autocomplete="off" /><input id="pjBudK" inputmode="decimal" placeholder="Beløb" aria-label="Beløb i kroner" autocomplete="off" /><button type="submit" class="dw-soft" aria-label="Tilføj post">${ic("plus", 16)}</button></form>`}`;
}
/** Mapperne i samtalemenuen under et åbent projekt. */
export const mapperHTML = (f) => P.traeMapper(f).map((m) => { const n = Object.values(f.plads || {}).filter((v) => v === m.id).length; return `<button type="button" class="dw-mappe" style="padding-left:${16 + Math.min(m.dybde, 4) * 16}px" data-dwmappe="${esc(f.id)}|${esc(m.id)}">${ic("folder", 15)}<span>${esc(m.navn)}</span><small>${n || ""}</small></button>`; }).join("");
export function visMappe(fid, mid) { vist = mid; { const f = folder(fid); for (const m of P.mapper(f)) if (P.under(f, m.id).has(mid)) lukket.delete(m.id); } filter = ""; U.openProject(fid); setTimeout(() => { document.querySelector(`.pj-mappe[data-mappe="${CSS.escape(mid)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }); vist = ""; }, 350); }
const delteSamtaler = (f) => { const c = P.lager(state, f); return [...Object.values(c?.items || {}), ...Object.values(c?.koe || {}).filter((q) => !q.deleted)].filter((r) => r.kind === "samtale" && !c.koe?.[P.noegle("samtale", r.id)]?.deleted).filter((r, i, L) => L.findIndex((x) => x.id === r.id) === i); };
export const erDelt = (f, c) => !!f.delt && !c.privat;
export const andresSamtalerHTML = (f) => { const L = f.delt ? delteSamtaler(f).filter((r) => r.af && r.af !== mig() && !state.conversations.some((c) => String(c.id) === r.id && c.folder === f.id)) : []; return L.length ? `<h2>Delt af andre<span class="dw-n">${L.length}</span></h2>` + L.map((r) => `<div class="dw-item" data-laessamtale="${esc(r.id)}" role="button" tabindex="0"><span class="dw-ic has-p">${ic("chat", 16)}</span><div class="dw-main"><div class="dw-line"><span class="dw-title">${esc(r.title)}</span><span class="dw-time">${esc(dato(Date.parse(r.at)))}</span></div><span class="dw-snip">${esc(navnPaa(f, r.af))}: ${esc(plain(r.data?.messages?.at(-1)?.content || "").slice(0, 120))}</span></div></div>`).join("") : ""; };
export const opgaver = (f) => P.opgaver(state, f);
export function saetOpgave(f, id, patch) {
  const t = state.tasks.find((x) => x.id === id && x.folder === f.id); if (t) { Object.assign(t, patch, { updatedAt: Date.now() }); save("tasks"); return; }
  const o = opgaver(f).find((x) => x.id === id); if (!o || !f.delt) return; const { folder: _f, by: _b, id: _i, ...data } = { ...o, ...patch }; D.iKoe(state, f, "opgave", id, data.title, data); save("delte"); planlaeg(600);
}
function delSamtale(f, id) {
  const c = state.conversations.find((x) => x.id === id); if (!c) return;
  c.privat = !c.privat; c.updatedAt = Date.now(); save("conversations"); toast(c.privat ? "Samtalen er kun din nu" : "De andre i projektet kan læse samtalen");
  planlaeg(300); opdater(f.id);
}

let malet = null, filMaal = null;
/** Sæt indhold, deltagere og klik på projektsiden. tegn() tegner hele siden om. */
export function wireProjekt(side, f, tegn) {
  const v = side.querySelector(".pj"); if (malet?.id !== f.id) { valg = null; rydAaben = false; faseAaben = null; flereNu = false; svar = null; try { const B = JSON.parse(localStorage.getItem("jarvis_pj_set") || "{}"); siden = B[f.id] || 0; B[f.id] = Date.now(); localStorage.setItem("jarvis_pj_set", JSON.stringify(Object.fromEntries(Object.entries(B).slice(-200)))); } catch {} } malet = { v, id: f.id, tegn }; maal();
  traekbar(v, { kan: () => { const g = folder(f.id); return !!g && !P.kunSe(g); }, noegler: (el) => (valg?.has(el.dataset.traek) ? [...valg] : [el.dataset.traek]),
    tekst: (n) => { const g = folder(f.id), k = n[0].split(":")[0]; return `${ic(k === "mappe" ? "folder" : k === "samtale" ? "chat" : P.SLAGS[k]?.ikon || "file", 17)}<b>${esc(n.length > 1 ? `${n.length} ting` : titelAf(g, n[0]) || "")}</b>`; },
    bakke: (n) => { const g = folder(f.id), nu = n.length === 1 && !n[0].startsWith("mappe:") ? P.mappeAf(g, n[0]) : null, u = n[0].startsWith("mappe:") ? P.under(g, n[0].slice(6)) : new Set(); return `<p>Slip i en mappe</p><div>${P.traeMapper(g).filter((m) => !u.has(m.id) && m.id !== nu).map((m) => `<span data-slip="${esc(m.id)}">${ic("folder", 20)}<b>${esc(m.navn)}</b></span>`).join("")}${nu !== "" ? `<span data-slip="">${ic("home", 20)}<b>${n[0].startsWith("mappe:") ? "Øverst" : "Uden mappe"}</b></span>` : ""}${n[0].startsWith("mappe:") ? "" : `<span data-slip="+">${ic("plus", 20)}<b>Ny mappe</b></span>`}</div>`; },
    maa: (n, til) => { const g = folder(f.id); return !!g && n.every((k) => (k.startsWith("mappe:") ? til !== "+" && !P.under(g, k.slice(6)).has(til) : true)); },
    slip: async (n, til, ved) => { const g = folder(f.id); if (!g) return; if (ved) return flytTing(g, n, til, ved); if (til === "+") { const m = await nyMappe(g); if (m) flytTing(folder(f.id), n, m.id); return; } flytTing(g, n, til); } });
  $("#pvFile").onchange = (e) => { tilfoejFiler([...e.target.files], f.id); e.target.value = ""; };
  v.addEventListener("click", (e) => {
    const t = (s) => e.target.closest(s); let x; const g = folder(f.id); if (!g) return;
    if (t("#pjDel")) return void aabnFolk(f.id);
    if (valg && (x = t("#pvFiles [data-aabn], #pvFiles [data-aabnsamtale]"))) { e.preventDefault(); const k = x.closest("[data-traek]").dataset.traek; valg.has(k) ? valg.delete(k) : valg.add(k); return maal(); }
    if (t("#pjVaelg")) { valg = valg ? null : new Set(); return maal(); } if (t("#pjSlutValg")) { valg = null; return maal(); } if (t("#pjFlytValgte")) return flytDialog(g, [...valg]); if (t("#pjSammen")) return void sammenlign(g, [...valg]); if (t("[data-sammentilbud]")) return void sammenlign(g, Viden.tilbudene(state, g));
    if ((x = t("[data-opgmenu]"))) return opgaveMenu(g, x.dataset.opgmenu); if ((x = t("[data-tid]"))) { const [k, ...q] = x.dataset.tid.split(":"); return k === "opgave" ? opgaveMenu(g, q.join(":")) : void aabn(g, k, q.join(":")); }
    if (t("#pjVis")) { kort = !kort; try { localStorage.setItem("jarvis_pj_vis", kort ? "kort" : "liste"); } catch {} return maal(); }
    if ((x = t("[data-fundja]"))) { const n = fundene(g).find((q) => q.id === x.dataset.fundja); return n && tagFund(g, [n]); } if (t("#pjFundAlle")) return tagFund(g, fundene(g));
    if (t("#pjFundNej")) { g.nejfund = [...new Set([...(g.nejfund || []), ...fundene(g).map((q) => q.id)])].slice(-500); save("folders"); return maal(); }
    if (t("#pjOb")) return void lavOverblik(g.id); if ((x = t("[data-obopg]"))) { const n = g.overblik?.naeste[+x.dataset.obopg]; if (n) { state.tasks.unshift({ id: uid(), title: n, due: null, priority: 2, done: false, createdAt: Date.now(), folder: g.id }); save("tasks"); tegn(); } return; }
    if (t("#pjRyd")) return void rydOp(g); if (t("#pjRydSe")) { rydAaben = !rydAaben; return maal(); }
    if (t("#pjRydNej")) { const R = Find.foreslaa(state, g); g.ladligge = [...new Set([...(g.ladligge || []), ...R.flyt.map((q) => q.key), ...R.nye.flatMap((q) => q.keys)])].slice(-300); save("folders"); return maal(); }
    if ((x = t("[data-spoerg]"))) return void spoergHer(g.id, x.dataset.spoerg); if ((x = t("[data-goer]"))) return goer(g, x.dataset.goer); if (t("#pjMere")) { flereNu = !flereNu; return maal(); }
    if ((x = t("[data-senere]"))) { const id = x.dataset.senere, m = new Date(); m.setHours(30, 0, 0, 0); g.senere = { ...Object.fromEntries(Object.entries(g.senere || {}).filter(([, v]) => v > Date.now())), [id]: +m }; save("folders"); maal(); return fortryd("Du ser den igen i morgen", () => { const h = folder(g.id); if (h?.senere) { delete h.senere[id]; save("folders"); maal(); } }); }
    if ((x = t("[data-fase]"))) { faseAaben = +x.dataset.fase; return maal(); } if ((x = t("[data-trin]"))) return trinDialog(g, x.dataset.trin); if (t("#pjSvarLuk")) { svar = null; return maal(); } if (t("#pjSvarChat")) return svarTilChat(g);
    if (t("#pjAuto")) { g.auto = !g.auto; save("folders"); toast(g.auto ? "Jarvis ordner nye filer i projektet" : "Jarvis spørger igen, før noget ordnes"); return maal(); } if ((x = t("[data-fund]"))) return aabnFund(g, x.dataset.fund, x.dataset.fid);
    if ((x = t("[data-nu][data-omk]"))) return kommentarDialog(g, x.dataset.nu); if ((x = t("[data-nu]"))) { const [k, ...r] = x.dataset.nu.split(":"); return aabnFund(g, k === "opgave" ? "opgave" : "ting", k === "opgave" ? r.join(":") : x.dataset.nu); }
    if (t("#pvAdd")) return tilfoej(g);
    if (t("#pjNyMappe")) return void nyMappe(g);
    if ((x = t("[data-fold]"))) { const id = x.dataset.fold; lukket.has(id) ? lukket.delete(id) : lukket.add(id); return maal(); }
    if ((x = t("[data-mplus]"))) return tilfoej(g, x.dataset.mplus);
    if ((x = t("[data-mmenu]"))) return void mappeMenu(g, x.dataset.mmenu);
    if ((x = t("[data-tmenu]"))) return void tingMenu(g, x.dataset.tmenu);
    if ((x = t("[data-aabnsamtale]"))) return U.openChat(x.dataset.aabnsamtale);
    if ((x = t("[data-bslet]"))) { g.budget = (g.budget || []).filter((b) => b.id !== x.dataset.bslet); g.updatedAt = Date.now(); save("folders"); return maal(); }
    if ((x = t("[data-pfilter]"))) { filter = x.dataset.pfilter; return maal(); }
    if ((x = t("[data-delfile]"))) return void tagUd(g, x.dataset.delfile);
    if ((x = t("[data-delsamtale]"))) { e.stopPropagation(); return delSamtale(g, x.dataset.delsamtale); }
    if ((x = t("[data-laessamtale]"))) return aabnSamtale(g, x.dataset.laessamtale);
    if ((x = t("[data-aabn]"))) { const [k, ...r] = x.dataset.aabn.split(":"); return void aabn(g, k, r.join(":")); }
  }, true);
  v.addEventListener("change", (e) => { const b = e.target.closest("[data-bbetalt]"), g = folder(f.id); if (!b || !g || P.kunSe(g)) return; const l = (g.budget || []).find((q) => q.id === b.dataset.bbetalt); if (l) { l.betalt = b.checked; g.updatedAt = Date.now(); save("folders"); maal(); } });
  v.addEventListener("submit", (e) => { if (e.target.id !== "pjBud") return; e.preventDefault(); const g = folder(f.id), T = $("#pjBudT"), K = $("#pjBudK"), n = +String(K.value).replace(/\./g, "").replace(",", ".").replace(/[^0-9.-]/g, "");
    if (!T.value.trim()) return T.focus(); if (!K.value.trim() || !Number.isFinite(n)) return K.focus(); P.budgetLinje(g, { tekst: T.value, beloeb: n }, uid); T.value = K.value = ""; save("folders"); maal(); $("#pjBudT")?.focus(); });
  v.addEventListener("dragover", (e) => { if (!P.kunSe(f) && e.dataTransfer?.types?.includes("Files")) { e.preventDefault(); const m = e.target.closest?.("[data-slip]"), her = m?.dataset.slip ? m : null; if (her !== filMaal) { filMaal?.classList.remove("pj-her"); her?.classList.add("pj-her"); filMaal = her; } v.classList.toggle("pj-slip", !her); } });
  v.addEventListener("dragleave", (e) => { if (!v.contains(e.relatedTarget)) { v.classList.remove("pj-slip"); filMaal?.classList.remove("pj-her"); filMaal = null; } });
  v.addEventListener("drop", (e) => { v.classList.remove("pj-slip"); tilMappe = filMaal?.dataset.slip || ""; filMaal?.classList.remove("pj-her"); filMaal = null; const F = [...(e.dataTransfer?.files || [])]; if (F.length && !P.kunSe(f)) { e.preventDefault(); e.stopPropagation(); tilfoejFiler(F, f.id); } });
  if (f.delt) planlaeg(100);
}
function maal() { const f = folder(malet?.id); if (!f || !malet.v.isConnected) return; $("#pjIndhold").innerHTML = indholdHTML(f); hentMinier(f); if ($("#pjNu")) $("#pjNu").innerHTML = nuHTML(f); tegnOverblik(f); if ($("#pjKon")) $("#pjKon").innerHTML = kontaktHTML(f); if ($("#pjTid")) $("#pjTid").innerHTML = tidHTML(f); if ($("#pjQ")?.value.trim()) visFund(f.id, $("#pjQ").value); $("#pjFolk").innerHTML = folkHTML(f); const B = $("#pjBudget"); if (B) { const fok = B.contains(document.activeElement) ? document.activeElement.id : "", v = [$("#pjBudT")?.value || "", $("#pjBudK")?.value || ""]; B.innerHTML = budgetHTML(f); if ($("#pjBudT")) { $("#pjBudT").value = v[0]; $("#pjBudK").value = v[1]; } if (fok) $("#" + fok)?.focus(); } visStatus(); }
/** Nyt fra de andre: tegn siden om, men aldrig mens man skriver på den. */
function opdater(id) {
  if (malet?.id !== id || !malet.v.isConnected || U.tab() !== "project") return;
  const a = document.activeElement, skriver = malet.v.contains(a) && a.matches("input, textarea") && a.type !== "checkbox", q = $("#pjQ")?.value;
  if (skriver || q) maal(); else malet.tegn();
}

// ---------------- Mapper ----------------
const navnDialog = (titel, vaerdi, knap) => new Promise((res) => { const d = dialog(titel, `<form id="pdNavn"><input type="search" id="pdN" maxlength="60" value="${esc(vaerdi)}" aria-label="Mappens navn" autocomplete="off" enterkeyhint="done" placeholder="Fx Økonomi" /><div class="pd-knapper"><button type="submit" class="dw-cta">${esc(knap)}</button></div></form>`), i = d.querySelector("#pdN"); i.focus(); i.select(); d.querySelector("form").onsubmit = (e) => { e.preventDefault(); const n = i.value.trim(); if (!n) return i.focus(); res(n); d.close(); }; d.addEventListener("close", () => res("")); });
const sti = (f, m) => { const T = P.traeMapper(f), ud = []; for (let p = T.find((x) => x.id === m.over), i = 0; p && i < 9; p = T.find((x) => x.id === p.over), i++) ud.unshift(p.navn); return ud.join(" / "); };
async function nyMappe(f, over = "") { const n = await navnDialog(over ? "Ny undermappe" : "Ny mappe", "", "Opret mappe"); if (!n) return null; const m = P.nyMappe(f, n, uid, Date.now(), over); if (over) lukket.delete(over); save("folders"); maal(); return m; }
function mappeMenu(f, id) {
  const m = P.mapper(f).find((x) => x.id === id); if (!m) return;
  const d = dialog(m.navn, `<div class="pd-nyt"><button type="button" data-g="navn">${ic("edit", 20)}<span><b>Omdøb</b></span></button><button type="button" data-g="under">${ic("plus", 20)}<span><b>Ny undermappe</b></span></button>${P.mapper(f).length > 1 ? `<button type="button" data-g="flyt">${ic("folder", 20)}<span><b>Flyt mappen</b></span></button>` : ""}<button type="button" data-g="slet" class="bad">${ic("trash", 20)}<span><b>Slet mappen</b><small>Indholdet bliver i projektet</small></span></button></div>`);
  d.querySelector("[data-g=under]").onclick = () => { d.close(); nyMappe(f, id); };
  if (d.querySelector("[data-g=flyt]")) d.querySelector("[data-g=flyt]").onclick = () => { d.close(); const u = P.under(f, id), M = P.traeMapper(f).filter((x) => !u.has(x.id)), e = dialog(`Flyt ${m.navn}`, `<div class="pd-nyt"><button type="button" data-til="">${ic("home", 20)}<span><b>Øverst i projektet</b></span></button>${M.map((x) => `<button type="button" data-til="${esc(x.id)}">${ic("folder", 20)}<span><b>${esc(x.navn)}</b><small>${esc(sti(f, x))}</small></span></button>`).join("")}</div>`); e.addEventListener("click", (q) => { const t = q.target.closest("[data-til]"); if (!t) return; e.close(); P.flytMappe(f, id, t.dataset.til); save("folders"); maal(); }); };
  d.querySelector("[data-g=navn]").onclick = async () => { d.close(); const n = await navnDialog("Omdøb mappe", m.navn, "Gem"); if (n) { m.navn = n.slice(0, 60); f.updatedAt = Date.now(); save("folders"); maal(); } };
  d.querySelector("[data-g=slet]").onclick = () => { d.close(); P.sletMappe(f, id); save("folders"); maal(); toast(`Mappen ${m.navn} er slettet. Indholdet ligger stadig i projektet.`); };
}
function flytDialog(f, keys) {
  const d = dialog(`Flyt ${keys.length} ting`, `<div class="pd-nyt">${P.traeMapper(f).map((m) => `<button type="button" data-til="${esc(m.id)}">${ic("folder", 20)}<span><b>${esc(m.navn)}</b>${m.dybde ? `<small>${esc(sti(f, m))}</small>` : ""}</span></button>`).join("")}<button type="button" data-til="">${ic("home", 20)}<span><b>Uden mappe</b></span></button><button type="button" data-ny>${ic("plus", 20)}<span><b>Ny mappe</b></span></button></div>`);
  d.addEventListener("click", async (e) => { const t = e.target.closest("[data-til]"); if (t) { d.close(); flytTing(f, keys, t.dataset.til); } if (e.target.closest("[data-ny]")) { d.close(); const m = await nyMappe(f); if (m) flytTing(f, keys, m.id); } });
}
function tingMenu(f, key) {
  const [k, ...r] = key.split(":"), id = r.join(":"), nu = P.mappeAf(f, key), M = P.traeMapper(f), samtale = k === "samtale";
  const kn = Viden.kommentarer(f, key).length, d = dialog(titelAf(f, key) || "Flyt til mappe", `${samtale ? "" : `<div class="pd-nyt"><button type="button" data-komm>${ic("chat", 20)}<span><b>Kommentarer</b><small>${kn ? `${kn} skrevet` : "Skriv en besked om den"}</small></span></button></div>`}<h3>Flyt til mappe</h3><div class="pd-nyt">${M.map((m) => `<button type="button" data-til="${esc(m.id)}" aria-pressed="${m.id === nu}">${ic(m.id === nu ? "check" : "folder", 20)}<span><b>${esc(m.navn)}</b>${m.dybde ? `<small>${esc(sti(f, m))}</small>` : ""}</span></button>`).join("")}${nu ? `<button type="button" data-til="">${ic("back", 20)}<span><b>Uden mappe</b></span></button>` : ""}<button type="button" data-ny>${ic("plus", 20)}<span><b>Ny mappe</b></span></button>${samtale ? "" : `<button type="button" data-ud class="bad">${ic("close", 20)}<span><b>Tag ud af projektet</b></span></button>`}</div>`);
  if (d.querySelector("[data-komm]")) d.querySelector("[data-komm]").onclick = () => kommentarDialog(f, key);
  const saet = (mid) => { P.flyt(f, key, mid); save("folders"); if (mid) lukket.delete(mid); maal(); };
  d.addEventListener("click", async (e) => { const t = e.target.closest("[data-til]"); if (t) { d.close(); return saet(t.dataset.til); } if (e.target.closest("[data-ny]")) { d.close(); const m = await nyMappe(f); if (m) saet(m.id); } if (e.target.closest("[data-ud]")) { d.close(); tagUd(f, key); } });
}
async function tagUd(f, key) {
  const [k, ...r] = key.split(":"), id = r.join(":"), t = P.indhold(state, f, [k]).find((x) => x.id === id); if (!t) return;
  if (k === "fil" || f.delt) { const ja = await spoerg(`Fjern ${t.titel}?`, f.delt ? "Den forsvinder fra projektet hos alle." + (k === "fil" ? " Filen slettes." : " Ligger den i dit eget værktøj, bliver den der.") : "Filen slettes fra projektet.", "Fjern"); if (!ja) return; }
  const fil = k === "fil" ? P.iVaerktoej(state, "fil", id) : null; P.fjern(state, f, k, id);
  if (fil) { lagerGem("pf:" + id, undefined); if (fil.fil && !f.delt && isConnected()) D.sletFil(api, fil.fil).catch(() => {}); save("knowledge"); }
  save("folders"); if (f.delt) { save("delte"); planlaeg(300); } maal(); toast(k === "fil" ? "Filen er fjernet" : `${t.titel} er taget ud af projektet`);
}

// ---------------- Åbn ----------------
const ADGANG = { tegning: "tegning", beregning: "lab", boligsag: "bolig", faktura: "firma", tilbud: "firma" };
export async function aabn(f, k, id) {
  if (k === "fil") return visFil(f, id);
  if (!P.SLAGS[k].side || (P.SLAGS[k].laes && (!P.iVaerktoej(state, k, id) || U.adgang?.("firma") === false))) return visTing(f, k, id);
  if (ADGANG[k] && U.adgang?.(ADGANG[k]) === false) return toast("Din konto har ikke adgang til det værktøj. Spørg ejeren.");
  if (P.SLAGS[k].laes) return U.go("firma");
  if (P.SLAGS[k].udsnit) return aabnUdsnit(f, k, id);
  try { await hentBilag(f, k, id); } catch (e) { return toast(`3D-filen bag modellen kunne ikke hentes: ${fejl(e)}. Prøv igen om lidt.`, 6000); }
  const nyt = P.hentInd(state, f, k, id, uid); if (!nyt) return toast(`${P.SLAGS[k].navn}en findes ikke længere på denne enhed`);
  const kopi = nyt !== id, S = P.SLAGS[k], x = P.iVaerktoej(state, k, nyt); P.husk(state); ctx = null;
  if (k === "tegning") { state.settings.cadProjectId = nyt; state.settings.cadModel = x.model; state.settings.cadPane = "plan"; }
  if (k === "beregning") { state.settings.labAktiv = nyt; U.aabnLab(); }
  if (k === "model3d") { const { billede, dato: _d, ...doc } = x, s = (state.settings.print3d ||= {}); Object.assign(s, { v: 2, doc: structuredClone(doc), hist: [structuredClone(doc)], hi: 0 }); }
  if (k === "hjemmeside") { state.settings.currentProject = nyt; (await import("./web-ui.js")).aabnValgt(); }
  stille = true; try { save("settings"); if (S.gem !== "design") save(S.gem); save("folders"); save("delte"); } finally { stille = false; }
  if (k === "design") (await import("./grafik-ui.js")).openDesign(x);
  if (k === "dokument") (await import("./docs-ui.js")).openDoc(nyt); else U.go(S.side);
  if (kopi) toast("Du kan kun se projektet, så du har fået din egen kopi", 5000);
}
/** Boligsag, animation eller felt: læg det i værktøjet. Kan man rette i projektet, følger rettelserne med tilbage, så længe det er åbent. */
async function aabnUdsnit(f, k, id) {
  const t = P.indhold(state, f, [k]).find((x) => x.id === id); if (!t) return; const link = !P.kunSe(f), fremmed = !!t.by && !P.iVaerktoej(state, k, id), nu = nuKilde[k]?.();
  if (nu && k !== "investering" && JSON.stringify(nu.data) !== JSON.stringify(t.data.data) && !P.SLAGS[k].liste(state).some((x) => x.ref === nu.ref && JSON.stringify(x.data) === JSON.stringify(nu.data)) && !(await spoerg(`Åbn ${t.titel}?`, `Den ${k === "boligsag" ? "bolig" : "animation"}, du har åben nu (${nu.titel}), skiftes ud og er ikke gemt i et projekt.`, "Skift"))) return;
  if (link) { P.hentInd(state, f, k, id, uid); P.husk(state); } const x = { id, data: structuredClone(t.data.data) };
  if (k === "bordfelt" && !paaBord(x, link, fremmed)) return;
  if (k === "boligsag") { state.settings.bolig = { ...(state.settings.bolig || {}), case: x.data.case || {}, kilder: x.data.kilder || {}, last: x.data.last || "", adresse: x.data.adresse || "", lastLookup: null }; state.settings.boligMode = "case"; }
  if (k === "animation") state.settings.anim = { id: x.data.id, data: x.data.data || {} };
  ctx = null; stille = true; try { save("settings"); save("udsnit"); save("folders"); save("delte"); } finally { stille = false; }
  P.aabenNu.ting = link ? { k, id } : null; U.go(P.SLAGS[k].side);
  if (!link) toast("Du kan kun se projektet, så det, du ændrer her, er kun dit", 5000);
}
const CAD3D = /\.(?:stl|3mf|obj)$/i, CAD2D = /\.(?:dxf|ifc)$/i, CAD = /\.(?:stl|3mf|obj|dxf|ifc|dwg|step|stp|iges|igs|skp|f3d|blend|rvt|3dm|glb|gltf|fbx|ply|zip|7z|rar|mp4|mov|m4a|mp3|wav)$/i, BILLEDE = /\.(?:png|jpe?g|webp|gif)$/i;
async function original(k) { let b = await lagerHent("pf:" + k.id); if (!b && k.fil && isConnected()) { b = await D.hentFil(api, k.fil); lagerGem("pf:" + k.id, b); } return b || null; }
function visFil(f, id) {
  const t = P.indhold(state, f, ["fil"]).find((x) => x.id === id); if (!t) return; const k = { ...t.data, id }, navn = t.titel, tegn = CAD2D.test(navn) || /\.pdf$/i.test(navn) || BILLEDE.test(navn);
  const d = dialog(navn, `<div class="pd-knapper"><button type="button" class="dw-cta" data-hent>Hent filen</button>${CAD3D.test(navn) ? `<button type="button" class="dw-soft" data-i="print3d">Åbn i 3D-værksted</button>` : tegn ? `<button type="button" class="dw-soft" data-i="tegning">${CAD2D.test(navn) ? "Åbn i Tegning" : "Tegn den op i Tegning"}</button>` : ""}</div><p class="pf-h" id="pdFilMsg" role="status"></p><div id="pdBillede"></div>${k.text ? `<h3>Det, Jarvis har læst</h3><div class="pd-tekst">${esc(k.text.slice(0, 40000))}${k.text.length > 40000 ? " …" : ""}</div>` : ""}`, "pd-stor"), q = (s) => d.querySelector(s);
  const faa = async () => { q("#pdFilMsg").textContent = "Henter …"; try { const b = await original(k); if (q("#pdFilMsg")) q("#pdFilMsg").textContent = b ? "" : "Den originale fil ligger kun på den enhed, hvor den blev lagt op. Her har du teksten."; return b; } catch (e) { if (q("#pdFilMsg")) q("#pdFilMsg").textContent = `Filen kunne ikke hentes: ${fejl(e)}.`; return null; } };
  q("[data-hent]").onclick = async () => { const b = await faa(); if (b) download(navn, new Blob([b], { type: "application/octet-stream" })); };
  { const b = document.createElement("section"); b.className = "pd-komm"; q(".pd-body").append(b); visKommentarer(b, f, P.noegle("fil", id)); }
  const hvor = q("#pdBillede"), soegt = Find.ord($("#pjQ")?.value || ""), tk = q(".pd-tekst");
  if (BILLEDE.test(navn)) original(k).then((b) => { if (!b || !d.isConnected) return; const im = new Image(), u = URL.createObjectURL(new Blob([b], { type: `image/${navn.split(".").pop().toLowerCase().replace("jpg", "jpeg")}` })); im.src = u; im.alt = navn; im.onload = () => URL.revokeObjectURL(u); im.onclick = () => im.classList.toggle("stor"); hvor.append(im); }).catch(() => {});
  else if (/\.pdf$/i.test(navn)) (async () => {
    hvor.innerHTML = `<p class="pf-h">Henter siderne …</p>`; let naeste = 1; const b = await original(k); if (!d.isConnected) return; if (!b) { hvor.innerHTML = ""; return; }
    const flere = async () => { const buf = new Uint8Array(await new Blob([b]).arrayBuffer()), { pdfSider } = await import("./docread.js"), fra = naeste; let antal = 0; await pdfSider(buf, (c, nr, n) => { if (!d.isConnected) return false; if (nr === 1) hvor.innerHTML = ""; antal = n; naeste = nr + 1; c.setAttribute("role", "img"); c.setAttribute("aria-label", `${navn}, side ${nr} af ${n}`); c.onclick = () => c.classList.toggle("stor"); hvor.append(c); }, { bredde: Math.min(1400, d.clientWidth * (devicePixelRatio || 1)), fra, til: fra + 4 });
      if (d.isConnected && naeste <= antal) { const m = document.createElement("button"); m.type = "button"; m.className = "dw-soft pd-flere"; m.textContent = `Vis flere sider (${antal - naeste + 1} tilbage)`; m.onclick = () => { m.remove(); flere().catch(() => {}); }; hvor.append(m); } };
    await flere();
  })().catch(() => { if (d.isConnected && !hvor.querySelector("canvas")) hvor.innerHTML = `<p class="pf-h">Siderne kunne ikke vises her. Teksten står nedenunder, og du kan hente filen.</p>`; });
  // Kommer man fra en søgning, er ordet markeret, og teksten står ved det
  if (tk && soegt.length) { const l = tk.textContent, i = l.toLowerCase().search(new RegExp(soegt.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "u")); const m = i >= 0 ? l.slice(i).match(/^[\p{L}\p{N}.,-]+/u)?.[0] : ""; if (m) { tk.innerHTML = `${esc(l.slice(0, i))}<mark>${esc(m)}</mark>${esc(l.slice(i + m.length))}`; tk.scrollTop = tk.querySelector("mark").offsetTop - tk.offsetTop - 60; } }
  // Bladr til den forrige og næste fil i samme mappe
  const nb = Viden.ordnet(f, P.indhold(state, f, ["fil"]), (x) => P.noegle("fil", x.id)).filter((x) => P.mappeAf(f, P.noegle("fil", x.id)) === P.mappeAf(f, P.noegle("fil", id))), nr = nb.findIndex((x) => x.id === id);
  if (nb.length > 1) { const n = document.createElement("div"); n.className = "pd-blad"; n.innerHTML = `<button type="button" class="dw-hb" data-blad="-1" aria-label="Forrige fil" ${nr ? "" : "disabled"}>${ic("back", 18)}</button><span>${nr + 1} af ${nb.length}</span><button type="button" class="dw-hb" data-blad="1" aria-label="Næste fil" ${nr < nb.length - 1 ? "" : "disabled"}>${ic("chevright", 18)}</button>`; q("[data-luk]").before(n); const gaa = (x) => { const m = nb[nr + x]; if (m) visFil(f, m.id); }; n.onclick = (e) => { const x = e.target.closest("[data-blad]"); if (x) { e.stopPropagation(); gaa(+x.dataset.blad); } }; d.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") gaa(-1); if (e.key === "ArrowRight") gaa(1); }); }
  if (q("[data-i]")) q("[data-i]").onclick = async (e) => {
    const til = e.currentTarget.dataset.i; if (til === "tegning" && U.adgang?.("tegning") === false) return toast("Din konto har ikke adgang til Tegning.");
    const b = await faa(); if (!b) return; const fil = new File([b], navn, { type: /\.pdf$/i.test(navn) ? "application/pdf" : BILLEDE.test(navn) ? `image/${navn.split(".").pop().toLowerCase().replace("jpg", "jpeg")}` : "" });
    d.close(); ctx = { id: f.id }; U.go(til); if (til === "tegning") (await import("./cad-ui.js")).importProjektFil(fil); else setTimeout(async () => (await import("./print3d.js")).aabnProjektFil(fil), 300);
  };
}
/** Kommentarer til én ting. Alle, der kan rette i projektet, kan skrive. Man kan kun fjerne sine egne. */
function visKommentarer(boks, f0, key) {
  const f = folder(f0.id); if (!f) return; const L = Viden.kommentarer(f, key), se = P.kunSe(f), mit = (k) => !k.af || k.af === mig();
  boks.innerHTML = `<h3>Kommentarer</h3>${L.length ? `<ul class="pd-kl">${L.map((k) => `<li>${avatar(k.af ? navnPaa(f, k.af) : "Dig")}<div><small>${esc(k.af ? navnPaa(f, k.af) : "Dig")}, ${esc(dato(k.t))}</small><p>${esc(k.tekst)}</p></div>${mit(k) && !se ? `<button type="button" class="dw-more" data-ksl="${esc(k.id)}" aria-label="Fjern din kommentar">${ic("close", 14)}</button>` : ""}</li>`).join("")}</ul>` : se ? `<p class="pf-h">Ingen kommentarer endnu.</p>` : ""}${se ? "" : `<form class="pd-kf"><textarea rows="1" maxlength="1000" placeholder="${f.delt ? "Skriv til de andre" : "Skriv en kommentar"}" aria-label="Skriv en kommentar"></textarea><button type="submit" class="dw-cta" aria-label="Send kommentaren">${ic("send", 17)}</button></form>`}`;
  const ta = boks.querySelector("textarea"), gem = () => { save("folders"); if (f.delt) planlaeg(300); maal(); visKommentarer(boks, f, key); };
  if (ta) { ta.oninput = () => { ta.style.height = "auto"; ta.style.height = Math.min(140, ta.scrollHeight) + "px"; }; ta.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); boks.querySelector("form").requestSubmit(); } }; }
  if (!se) boks.querySelector("form").onsubmit = (e) => { e.preventDefault(); if (!Viden.kommenter(f, key, ta.value, mig(), uid)) return ta.focus(); gem(); boks.querySelector("textarea")?.focus(); };
  boks.querySelectorAll("[data-ksl]").forEach((b) => (b.onclick = () => { f.kommentarer = Viden.kommentarer(f).filter((k) => k.id !== b.dataset.ksl); f.updatedAt = Date.now(); gem(); }));
}
function kommentarDialog(f, key) { const d = dialog(titelAf(f, key) || "Kommentarer", `<section class="pd-komm"></section>`); visKommentarer(d.querySelector(".pd-komm"), f, key); }

/** En opgave: navn, frist, hvem der har den, og fjern. */
function opgaveMenu(f, id) {
  const o = opgaver(f).find((x) => x.id === id); if (!o) return; const se = P.kunSe(f), M = (P.lager(state, f)?.members || []).filter((m) => m.status === "active" && m.user_id), due = o.due ? new Date(o.due) : null, iso = due && Number.isFinite(+due) ? `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, "0")}-${String(due.getDate()).padStart(2, "0")}` : "";
  const d = dialog("Opgave", `<form id="opF"><label class="pd-lab">Hvad skal gøres<input type="search" id="opT" maxlength="200" value="${esc(o.title)}" ${se ? "readonly" : ""} autocomplete="off" /></label><label class="pd-lab">Frist<input type="date" id="opD" value="${iso}" ${se ? "disabled" : ""} /></label>
    ${M.length > 1 ? `<div class="pd-lab" id="opHl">Hvem</div><div class="pd-hvem" role="radiogroup" aria-labelledby="opHl">${[{ user_id: 0, name: "Ingen" }, ...M].map((m) => `<button type="button" role="radio" data-hvem="${+m.user_id}" aria-checked="${(o.til || 0) === m.user_id}" ${se ? "disabled" : ""}>${m.user_id ? avatar(m.name) : ""}<span>${esc(m.user_id === mig() ? "Mig" : m.name)}</span></button>`).join("")}</div>` : ""}
    ${se ? "" : `<div class="pd-knapper pd-efter"><button type="submit" class="dw-cta">Gem</button><button type="button" class="dw-soft bad" id="opX">Fjern opgaven</button></div>`}</form><section class="pd-komm"></section>`), q = (x) => d.querySelector(x); let til = o.til || 0;
  visKommentarer(q(".pd-komm"), f, P.noegle("opgave", id)); d.querySelectorAll("[data-hvem]").forEach((b) => (b.onclick = () => { til = +b.dataset.hvem; d.querySelectorAll("[data-hvem]").forEach((x) => x.setAttribute("aria-checked", x === b)); })); if (se) return;
  q("#opF").onsubmit = (e) => { e.preventDefault(); const t = q("#opT").value.trim(); if (!t) return q("#opT").focus(); saetOpgave(f, id, { title: t, due: q("#opD").value ? (q("#opD").value === iso ? o.due : new Date(`${q("#opD").value}T09:00`).toISOString()) : null, til: til || null }); d.close(); malet?.tegn(); };
  q("#opX").onclick = () => { d.close(); const eg = state.tasks.find((x) => x.id === id && x.folder === f.id); if (eg) { state.tasks = state.tasks.filter((x) => x !== eg); save("tasks"); } else if (f.delt) { P.fjern(state, f, "opgave", id); save("delte"); planlaeg(300); } malet?.tegn(); if (eg) fortryd("Opgaven er fjernet", () => { state.tasks.unshift({ ...eg, updatedAt: Date.now() }); save("tasks"); malet?.tegn(); }); };
}
export const hvemHar = (f, o) => { if (!o.til) return ""; const m = P.lager(state, f)?.members?.find((x) => x.user_id === o.til); return m ? (m.user_id === mig() ? "Dig" : m.name) : ""; };
function tidHTML(f) {
  const T = Viden.tidslinje(state, f); if (T.length < 2) return ""; let md = "";
  return `<h2>Tidslinje</h2><div class="pj-tid" role="list">${T.map((x) => { const d = new Date(x.t), m = d.toLocaleDateString("da-DK", { month: "short", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) }).replace(".", ""), ny = m !== md; md = m; const hv = hvemHar(f, x); return `<div role="listitem"><button type="button" class="${x.dage < 0 ? "sent" : x.dage <= 7 ? "snart" : ""}" data-tid="${esc(x.key)}"><i aria-hidden="true"></i><small>${d.getDate()}. ${ny ? `<b>${esc(m)}</b>` : esc(m)}</small><span>${esc(x.titel)}</span><em>${esc([Viden.omDage(x.dage), hv].filter(Boolean).join(", "))}</em></button></div>`; }).join("")}</div>`;
}

/** Hold dokumenter op mod hinanden. Prisen læses med faste regler, resten af AI'en. */
async function sammenlign(f, keys) {
  const L = P.indhold(state, f).filter((t) => keys.includes(P.noegle(t.k, t.id)) && Viden.kanSammenlignes(t)).slice(0, 4); if (L.length < 2) { toast("Vælg mindst to filer, som Jarvis kan læse teksten i"); return null; }
  const d = dialog("Sammenligning", `<p class="pj-obt" role="status">Jarvis læser ${L.length} dokumenter …</p><div class="pj-obs"></div>`, "pd-stor"), b = d.querySelector(".pd-body");
  try {
    const r = Viden.laesSammenligning(await U.generate([{ role: "system", content: Viden.SAMMENLIGN }, { role: "user", content: Viden.sammenlignInput(L) }], { background: true, temperature: 0.1, max_tokens: 1600 }), L.length); if (!r) throw new Error("svaret kunne ikke læses"); if (!d.isConnected) return r;
    const R = [{ emne: "Pris fundet i filen", v: L.map(Viden.prisI) }, ...r.raekker];
    b.innerHTML = `${r.forskel ? `<p>${esc(r.forskel)}</p>` : ""}<div class="pd-sam" tabindex="0" role="region" aria-label="Sammenligning"><table><thead><tr><td></td>${L.map((t) => `<th scope="col">${esc(t.titel)}</th>`).join("")}</tr></thead><tbody>${R.map((x) => `<tr><th scope="row">${esc(x.emne)}</th>${x.v.map((v) => `<td class="${/^(står der ikke|ikke fundet)/i.test(v) ? "mgl" : ""}">${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>${r.spoerg.length ? `<h3>Afklar først</h3><ul>${r.spoerg.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}<p class="pf-h">Skrevet af AI. Tjek mod dokumenterne, før du vælger.</p>${P.kunSe(f) ? "" : `<div class="pd-knapper"><button type="button" class="dw-cta" id="pdGemS">Gem i projektet</button></div>`}`;
    if (d.querySelector("#pdGemS")) d.querySelector("#pdGemS").onclick = async () => { d.close(); valg = null; await tilfoejFiler([new File([Viden.sammenlignTekst(L, r)], `Sammenligning ${new Date().toLocaleDateString("da-DK").replace(/\./g, "-")}.txt`, { type: "text/plain" })], f.id); }; return r;
  } catch (e) { if (d.isConnected) b.innerHTML = `<p class="pf-err">Sammenligningen kunne ikke laves: ${esc(fejl(e))}. Prøv igen om lidt.</p>`; return null; }
}

/** Ting uden egen side (juridisk sag, forretningsplan): vis det, der står i den. */
function visTing(f, k, id) {
  const t = P.indhold(state, f, [k]).find((x) => x.id === id); if (!t) return; const S = P.SLAGS[k];
  const d = dialog(t.titel, `<p class="pf-h">${esc([S.navn, t.fakta].filter(Boolean).join(", "))}</p><div class="pd-tekst pd-lang">${esc(S.tekst?.(t.data) || "Der står ikke mere i den.")}</div><div class="pd-knapper pd-efter"><button type="button" class="dw-cta" id="pdSpoerg">Arbejd videre med Jarvis</button></div>`);
  d.querySelector("#pdSpoerg").onclick = () => {
    d.close(); if (["sag", "plan"].includes(k) && !P.kunSe(f)) { P.hentInd(state, f, k, id, uid); P.husk(state); if (k === "plan") state.settings.bizActive = id; stille = true; try { save(S.gem); save("settings"); save("folders"); save("delte"); } finally { stille = false; } }
    U.spoerg(f.id, `Hjælp mig videre med ${S.navn.toLowerCase()} "${t.titel}" i projektet. Hvad er status, og hvad er de næste skridt?`);
  };
}
/** Åbn en samtale, en anden har delt, og skriv med i den. Den, der kun må se, læser den. */
function aabnSamtale(f, id) {
  const r = delteSamtaler(f).find((x) => x.id === id); if (!r) return; const har = state.conversations.find((c) => String(c.id) === id);
  if (P.kunSe(f) || (har && !har.faelles)) return laesSamtale(f, id);
  if (har) { har.folder = f.id; delete har.archived; } else { unmarkConvDeleted(id); state.conversations.unshift({ id, title: r.title, agent: state.settings.agent, folder: f.id, faelles: true, messages: r.data.messages.map(D.fremmed), createdAt: r.data.messages[0]?.ts || Date.now() }); }
  save("conversations"); U.openChat(id);
}
export const navnI = (fid, id) => { const f = folder(fid); return id === mig() ? "" : f?.delt ? navnPaa(f, id) : "En anden"; };
function laesSamtale(f, id) {
  const r = delteSamtaler(f).find((x) => x.id === id); if (!r) return; const M = r.data.messages;
  const d = dialog(r.title, `<p class="pf-h">Delt af ${esc(navnPaa(f, r.af))}, ${esc(dato(Date.parse(r.at)))}</p><div class="pd-samtale">${M.map((m) => `<p class="${m.role === "user" ? "du" : ""}"><b>${m.role === "user" ? esc(navnPaa(f, m.af || r.af)) : "Jarvis"}</b>${esc(plain(m.content).slice(0, 4000))}</p>`).join("")}</div><div class="pd-knapper"><button type="button" class="dw-cta" id="pdVidere">Fortsæt i din egen samtale</button></div>`);
  d.querySelector("#pdVidere").onclick = () => { d.close(); const c = { id: uid(), title: r.title, agent: state.settings.agent, folder: f.id, messages: M.map(D.fremmed), createdAt: Date.now() }; state.conversations.unshift(c); save("conversations"); U.openChat(c.id); };
}

// ---------------- Tilføj ----------------
function tilfoej(f, mappe = "") {
  const iMappe = (k, id) => { if (mappe) P.flyt(f, P.noegle(k, id), mappe); };
  const nyt = [["fil", "Fil fra enheden", "PDF, billede, DXF, IFC, STL, Word, Excel og andre", "down"], ["tegning", "Ny tegning", "Hus, rum eller plan med mål", "ruler"], ["model3d", "Ny 3D-model", "Beskriv den, så bygger Jarvis den", "cube"], ["beregning", "Ny beregning eller konstruktion", "Bjælker, gear, løftegrej og mere", "gear"]];
  const mine = P.KAN_LAEGGES.flatMap((k) => P.SLAGS[k].liste(state).filter((x) => x?.id && !P.egne(state, f).some((t) => t.k === k && t.id === x.id)).map((x) => ({ k, id: x.id, t: P.SLAGS[k].titel(x) || P.SLAGS[k].navn, tid: P.SLAGS[k].tid(x) || 0 }))).sort((a, b) => b.tid - a.tid);
  const d = dialog("Tilføj til projektet", `<div class="pd-nyt">${nyt.map(([k, t, u, i]) => `<button type="button" data-ny="${k}">${ic(i, 20)}<span><b>${t}</b><small>${u}</small></span></button>`).join("")}</div>
    ${mine.length ? `<h3>Noget, du allerede har lavet</h3>${mine.length > 8 ? `<input type="search" id="pdSoeg" placeholder="Søg" aria-label="Søg i dine ting" autocomplete="off" />` : ""}<ul class="pj-ting" id="pdMine"></ul>` : ""}`);
  resten(f, d, iMappe);
  const q = (s) => d.querySelector(s), vis = (n = "") => { q("#pdMine").innerHTML = mine.filter((x) => `${x.t} ${P.SLAGS[x.k].navn}`.toLowerCase().includes(n)).slice(0, 60).map((x) => `<li><button type="button" class="pj-t" data-laeg="${esc(P.noegle(x.k, x.id))}" aria-pressed="${!!x.i}"><span class="pj-ti">${ic(x.i ? "check" : P.SLAGS[x.k].ikon, 18)}</span><span class="pj-tt"><b>${esc(x.t)}</b><small>${esc(P.SLAGS[x.k].navn)}</small></span><span class="pj-tn">${x.i ? "Lagt i" : esc(dato(x.tid))}</span></button></li>`).join("") || `<li class="pj-empty">Ingen fund</li>`; };
  if (mine.length) vis(); if (q("#pdSoeg")) q("#pdSoeg").oninput = (e) => vis(e.target.value.trim().toLowerCase());
  d.addEventListener("click", (e) => {
    const n = e.target.closest("[data-ny]"), l = e.target.closest("[data-laeg]");
    if (l) { const x = mine.find((m) => P.noegle(m.k, m.id) === l.dataset.laeg); if (!x) return; x.i = !x.i; x.i ? (P.laeg(state, f, x.k, x.id), iMappe(x.k, x.id)) : P.fjern(state, f, x.k, x.id); save("folders"); vis(q("#pdSoeg")?.value.trim().toLowerCase()); maal(); }
    if (!n) return; const k = n.dataset.ny; if (k === "fil") { tilMappe = mappe; $("#pvFile").click(); return d.close(); }
    if (ADGANG[k] && U.adgang?.(ADGANG[k]) === false) return toast("Din konto har ikke adgang til det værktøj. Spørg ejeren.");
    d.close(); ctx = { id: f.id, mappe };
    if (k === "tegning") { state.settings.cadProjectId = null; state.settings.cadModel = { units: "mm", wallHeight: 2600, slab: true, roof: { type: "gable", pitch: 30, overhang: 500 }, walls: [], labels: [] }; state.settings.cadPane = "plan"; save("settings"); }
    if (k === "model3d") { const s = (state.settings.print3d ||= {}); Object.assign(s, { v: 2, doc: null, hist: [], hi: 0 }); save("settings"); }
    if (k === "beregning") { state.settings.labAktiv = null; U.aabnLab("oversigt"); }
    U.go(P.SLAGS[k].side); toast(k === "model3d" ? `Gem modellen, så ligger den i ${f.name}` : `Det, du laver, lægges i ${f.name}`, 4000);
  });
}

/** "Fra resten af Jarvis": det, der er åbent i de andre værktøjer, billeder, Jarvis har lavet, og ting fra Teknik. */
async function resten(f, d, iMappe) {
  const boks = document.createElement("div"); d.querySelector(".pd-nyt").after(boks); const L = [], B = [];
  const med = (k, titel, lav) => L.push({ k, titel, lav });
  for (const k of ["boligsag", "animation", "investering"]) { const u = nuKilde[k](); if (u && (k !== "animation" || u.data.data?.titel) && !(k === "boligsag" && U.adgang?.("bolig") === false)) med(k, u.titel, () => lavUdsnit(f, k, u)); }
  for (const p of laesBord().panels) if (K.bordfelt(p)) med("bordfelt", p.title || "Felt", () => lavFelt(f, p));
  const vis = () => { boks.innerHTML = `${B.length ? `<h3>Billeder, Jarvis har lavet</h3><div class="pd-gal">${B.map((g, i) => `<button type="button" data-gal-ind="${i}" aria-pressed="${!!g.i}" aria-label="${esc(g.prompt || "Billede")}"><img src="${esc(g.image)}" alt="" loading="lazy" />${g.i ? `<span>${ic("check", 18)}</span>` : ""}</button>`).join("")}</div>` : ""}
    ${L.length ? `<h3>Fra resten af Jarvis</h3><ul class="pj-ting">${L.map((x, i) => `<li><button type="button" class="pj-t" data-kilde="${i}" aria-pressed="${!!x.i}"><span class="pj-ti">${ic(x.i ? "check" : P.SLAGS[x.k].ikon, 18)}</span><span class="pj-tt"><b>${esc(x.titel)}</b><small>${esc(P.SLAGS[x.k].navn)}</small></span><span class="pj-tn">${x.i ? "Lagt i" : ""}</span></button></li>`).join("")}</ul>` : ""}`; };
  vis();
  boks.addEventListener("click", async (e) => {
    const g = e.target.closest("[data-gal-ind]"), k = e.target.closest("[data-kilde]"); if (!g && !k) return; const x = g ? B[g.dataset.galInd] : L[k.dataset.kilde]; if (x.i) return;
    try { if (g) { if (!(await fraChat(f.id, x.image, [], x.prompt))) return; iMappe("fil", state.knowledge[0].id); if (f.delt) planlaeg(300); } else { const y = await x.lav(); if (!y) return; iMappe(x.k, y.id); } x.i = true; save("folders"); vis(); maal(); } catch (err) { toast(`Det lykkedes ikke: ${fejl(err)}`); }
  });
  const [bil, tek] = await Promise.all([import("./gallery.js").then((G) => G.listImages(12)).catch(() => []), teknikTing().catch(() => [])]); if (!d.isConnected) return;
  B.push(...bil.filter((g) => /^(?:data:image\/|https:|blob:)/.test(g.image || ""))); for (const o of tek.slice(0, 30)) med("teknik", o.name || "Ting", () => lavTeknik(f, o.id)); vis();
}

const MAX = 25e6, CADLAES = /\.(?:step|stp|stl|obj|dxf|ifc|fcstd)$/i;
/** Læg filer i projektet: originalen gemmes, og teksten læses, så Jarvis kan svare ud fra den. Alle filtyper tages imod. */
let tilMappe = "";
export async function tilfoejFiler(filer, id, { stil = false } = {}) {
  const mappe = tilMappe; tilMappe = "";
  const f = folder(id), daarlig = [], nyeKeys = []; let ok = 0; if (!f || P.kunSe(f)) { if (f) toast("Du kan se projektet, men ikke lægge noget i det"); return 0; }
  const sig = (t) => { const m = $("#pvMsg"); if (m && malet?.id === id) m.textContent = t; };
  for (const fil of filer) {
    sig(`Læser ${fil.name} …`); if (fil.size > MAX) { daarlig.push(`${fil.name} er for stor (højst 25 MB).`); continue; }
    const k = { id: uid(), folder: id, kind: "file", title: fil.name, text: "", category: "Projektfil", source: fil.name, size: fil.size, createdAt: Date.now() };
    if (!CAD.test(fil.name)) try { k.text = String(await U.laes(fil) || "").slice(0, 40000).trim(); }
    catch (e) { daarlig.push(`${fil.name} er gemt, men Jarvis kan ikke læse indholdet: ${fejl(e)}.`); }
    else if (CADLAES.test(fil.name) && fil.size <= 3.1e6 && isConnected()) try { k.text = D.cadTekst((await api("/api/engineering/analyze-cad", { method: "POST", body: { file: { name: fil.name.slice(-200), data: D.b64(new Uint8Array(await fil.arrayBuffer())) } } })).cad).slice(0, 40000); } catch {}      // målene er et ekstra gode; filen gemmes altid
    await lagerGem("pf:" + k.id, fil.slice(0, fil.size, fil.type)); state.knowledge.unshift(k); save("knowledge"); ok++; nyeKeys.push(P.noegle("fil", k.id)); if (mappe && P.mapper(f).some((m) => m.id === mappe)) { P.flyt(f, P.noegle("fil", k.id), mappe); save("folders"); }
    if (!f.delt && kanDele()) D.sendFil(api, fil, fil.name).then((x) => { k.fil = x; save("knowledge"); }).catch((e) => { if (e.status === 413) toast(`${fil.name} ligger kun på denne enhed: ${fejl(e)}`, 6000); });
  }
  if (ok && f.auto) ordnSelv(f, nyeKeys);
  if (malet?.id === id) maal(); sig(daarlig.join(" ")); if (ok && !stil) toast(ok === 1 ? "Filen er tilføjet" : `${ok} filer er tilføjet`); if (f.delt) planlaeg(300); return ok;
}
const KILDE = new WeakMap();
/** Chatten husker den originale fil bag en vedhæftning, så projektet får hele filen og ikke kun teksten. */
export const huskKilde = (vedh, fil) => { if (vedh && typeof vedh === "object") KILDE.set(vedh, fil); return vedh; };
async function fraChat(id, billede, vedh = [], titel = "") {
  let n = 0; const f = folder(id); if (!f || P.kunSe(f)) return 0;
  if (billede) { const b = await (await fetch(billede)).blob(), navn = `${titel.replace(/[^\p{L}\p{N} -]+/gu, "").trim().slice(0, 50) || "Billede"} ${new Date().toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(/[.:,]/g, " ").replace(/\s+/g, " ").trim()}.${b.type.split("/")[1]?.replace("jpeg", "jpg") || "jpg"}`; const k = { id: uid(), folder: id, kind: "file", title: navn, text: "", category: "Projektfil", source: navn, size: b.size, createdAt: Date.now() }; await lagerGem("pf:" + k.id, b); state.knowledge.unshift(k); n++; }
  for (const v of vedh) {
    if (state.knowledge.some((k) => k.folder === id && k.title === v.name && k.text === String(v.text || "").slice(0, 40000).trim())) continue;
    const k = { id: uid(), folder: id, kind: "file", title: v.name, text: String(v.text || "").slice(0, 40000).trim(), category: "Projektfil", source: v.name, createdAt: Date.now() }, o = KILDE.get(v); if (o && o.size <= MAX) { k.size = o.size; await lagerGem("pf:" + k.id, o.slice(0, o.size, o.type)); } state.knowledge.unshift(k); n++;
  }
  if (n) { save("knowledge"); if (!f.delt && kanDele()) for (const k of state.knowledge.slice(0, n)) lagerHent("pf:" + k.id).then((b) => b && D.sendFil(api, b, k.title)).then((x) => { if (x) { k.fil = x; save("knowledge"); } }).catch(() => {}); }
  return n;
}
/** Vedhæftet i en samtale, der hører til et projekt: filen lægges også i projektet. Er projektet fælles, sker det kun, når man beder om det. */
export async function vedhaeftet(id, billede, vedh) {
  const f = folder(id); if (!f) return;
  const n = await fraChat(id, billede, vedh); if (n) { toast(`${n === 1 ? "Filen er" : `${n} filer er`} også lagt i ${f.name}`); if (f.delt) planlaeg(300); }
}

// ---------------- Tale og chat ----------------
const herId = () => (U.tab() === "project" ? state.settings.openFolder : ctx?.id || nuSamtale()?.folder || null);
export const forstaa = (tekst) => projektOrd(tekst, { folders: state.folders || [], her: herId() });
/** Udfør det, der blev sagt. → { svar, go } */
export async function udfoer(o, { conv = nuSamtale() } = {}) {
  const alle = state.folders || [], f = o.f, navne = alle.slice(0, 6).map((x) => x.name).join(", ");
  if (o.goer === "opret") {
    if (!o.navn) { U.nytProjekt(); return { svar: "Hvad skal projektet hedde? Skriv navnet i menuen." }; }
    const har = alle.find((x) => x.name.toLowerCase() === o.navn.toLowerCase()); if (har) { U.openProject(har.id); return { svar: `Projektet ${har.name} findes allerede. Jeg har åbnet det.` }; }
    const n = { id: uid(), name: o.navn.slice(0, 60), type: "andet", createdAt: Date.now(), updatedAt: Date.now() }; state.folders = [n, ...alle]; save("folders"); U.openProject(n.id);
    return { svar: `Projektet ${n.name} er oprettet. Læg tegninger, modeller, beregninger og filer i det, eller tilføj andre.` };
  }
  if (o.goer === "folk") { aabnForbindelser(null, ERMAIL.test(o.hvem) ? o.hvem : ""); return { svar: o.hvem && !ERMAIL.test(o.hvem) ? `Send dit link til ${o.hvem}, eller skriv personens e-mail.` : "Her er dine folk i Jarvis." }; }
  if (!f) return { svar: o.mangler ? `Jeg kan ikke finde projektet ${o.mangler}. ${navne ? `Du har ${navne}.` : `Sig "opret et projekt der hedder ${o.mangler}".`}` : navne ? `Hvilket projekt? Du har ${navne}.` : "Du har ingen projekter endnu. Sig fx: opret et projekt der hedder Sommerhus." };
  if (o.goer === "mappe") { if (P.kunSe(f)) return { svar: `Du kan se ${f.name}, men ikke rette i det.` }; const over = o.over ? P.findMappe(f, o.over) || P.nyMappe(f, o.over.replace(/^\p{Ll}/u, (c) => c.toUpperCase()), uid) : null, m = P.nyMappe(f, o.navn, uid, Date.now(), over?.id || ""); save("folders"); opdater(f.id); if (U.tab() !== "project") U.openProject(f.id); return { svar: `Mappen ${m.navn} ligger nu i ${over ? `mappen ${over.navn} i ` : ""}${f.name}.` }; }
  if (o.goer === "budget") { if (P.kunSe(f)) return { svar: `Du kan se ${f.name}, men ikke rette i det.` }; P.budgetLinje(f, o, uid); save("folders"); opdater(f.id); const B = P.budget(f); return { svar: `${o.tekst}: ${kr(o.beloeb)} står nu i budgettet for ${f.name}. I alt ${kr(B.ialt)}.` }; }
  if (o.goer === "find") { const L = Find.soeg(state, f, o.tekst, projektSamtaler(f), 6), n = L[0]; if (!n) return { svar: `Jeg kan ikke finde "${o.tekst}" i ${f.name}.` };
    U.openProject(f.id); setTimeout(() => { const q = $("#pjQ"); if (q) { q.value = o.tekst; visFund(f.id, o.tekst); } }, 250); return { svar: `Jeg fandt ${L.length === 1 ? "det her" : `${L.length} steder`} i ${f.name}:\n\n${L.map((x) => `- ${x.titel} (${x.under})${x.uddrag ? `: ${plain(x.uddrag.join("")).slice(0, 140)}` : ""}`).join("\n")}` }; }
  if (o.goer === "ryd") { if (P.kunSe(f)) return { svar: `Du kan se ${f.name}, men ikke rette i det.` }; U.openProject(f.id); const n = rydOp(f); return { svar: n ? `${n === 1 ? "1 ting er" : `${n} ting er`} lagt på plads i ${f.name}. Du kan fortryde nederst på siden.` : `Alt ligger allerede, hvor det skal, i ${f.name}, eller også ved jeg ikke, hvor resten hører til. Træk det selv på plads.` }; }
  if (o.goer === "sammenlign") { const T = Viden.tilbudene(state, f); if (T.length < 2) return { svar: `Jeg kan ikke finde to tilbud med en pris i ${f.name}. Læg dem i projektet, eller vælg selv filerne på projektsiden, og tryk Sammenlign.` }; U.openProject(f.id); await new Promise((q) => setTimeout(q, 250)); const v = await sammenlign(f, T); return { svar: v ? [v.forskel, ...v.raekker.slice(0, 5).map((x) => `- ${x.emne}: ${x.v.join(" / ")}`)].filter(Boolean).join("\n") : "Sammenligningen kunne ikke laves lige nu." }; }
  if (o.goer === "giv") { if (P.kunSe(f)) return { svar: `Du kan se ${f.name}, men ikke rette i det.` }; const n = o.hvem.toLowerCase(), M = (P.lager(state, f)?.members || []).filter((m) => m.status === "active" && m.user_id), m = /^mig$/.test(n) ? M.find((x) => x.user_id === mig()) : M.find((x) => x.name.toLowerCase() === n) || (M.filter((x) => x.name.toLowerCase().startsWith(n)).length === 1 ? M.find((x) => x.name.toLowerCase().startsWith(n)) : null); if (!m) return { svar: `${o.hvem} er ikke med i ${f.name} endnu. ${M.length > 1 ? `Med er ${M.map((x) => x.name).join(", ")}.` : "Tryk Tilføj andre på projektsiden."}` };
    const w = o.tekst.toLowerCase(), A = opgaver(f).filter((x) => !x.done), h = A.find((x) => x.title.toLowerCase() === w) || A.find((x) => x.title.toLowerCase().includes(w)); if (h) saetOpgave(f, h.id, { til: m.user_id }); else { state.tasks.unshift({ id: uid(), title: o.tekst.slice(0, 200), due: null, priority: 2, done: false, til: m.user_id, createdAt: Date.now(), folder: f.id }); save("tasks"); } opdater(f.id); return { svar: `${m.user_id === mig() ? "Du" : m.name} har nu opgaven "${h?.title || o.tekst}" i ${f.name}.` }; }
  if (o.goer === "auto") { if (P.kunSe(f)) return { svar: `Du kan se ${f.name}, men ikke rette i det.` }; f.auto = o.til; save("folders"); opdater(f.id); return { svar: o.til ? `Fra nu af lægger jeg de filer, du tilføjer i ${f.name}, i den rigtige mappe og fører priser og frister ind. Du kan altid fortryde.` : `Jeg spørger igen, før jeg ordner noget i ${f.name}.` }; }
  if (o.goer === "naeste") { const N = Hj.naeste(state, f, { siden, mig: mig(), navn: (q) => navnPaa(f, q) }), L = Hj.forloeb(state, f); if (U.tab() !== "project") U.openProject(f.id); return { svar: (N.length ? `Det vigtigste i ${f.name}: ${N[0].titel}.${N[0].hvorfor ? ` ${N[0].hvorfor}.` : ""}${N.length > 1 ? `\n\nDerefter:\n${N.slice(1, 4).map((x) => `- ${x.titel}`).join("\n")}` : ""}` : `Der er ikke noget, der haster i ${f.name}.`) + (L ? `\n\nI er ved ${L.faser[L.nu].navn.toLowerCase()}. ${L.klar} af ${L.ialt} trin er klaret.` : "") }; }
  if (o.goer === "overblik") { U.openProject(f.id); const v = await lavOverblik(f.id); return { svar: v ? [v.status, v.mangler.length && `Mangler:\n${v.mangler.map((x) => `- ${x}`).join("\n")}`, v.naeste.length && `Næste skridt:\n${v.naeste.map((x) => `- ${x}`).join("\n")}`].filter(Boolean).join("\n\n") : obFejl || "Overblikket er allerede på vej." }; }
  if (o.goer === "aabn") { U.openProject(f.id); return { svar: `Her er ${f.name}.` }; }
  if (o.goer === "vis") { const L = P.indhold(state, f), nu = L.slice(0, 12); return { svar: L.length ? `I ${f.name} ligger ${L.length} ting:\n\n${nu.map((t) => `- ${P.SLAGS[t.k].navn}: ${t.titel}`).join("\n")}${L.length > nu.length ? `\n- og ${L.length - nu.length} mere` : ""}` : `Der ligger ikke noget i ${f.name} endnu.` }; }
  if (o.goer === "inviter") { if (f.delt && f.delt.role !== "owner") return { svar: `Kun ${f.delt.ejer || "ejeren"} kan tilføje andre til ${f.name}.` }; U.openProject(f.id); setTimeout(() => aabnFolk(f.id, o.hvem), 150); return { svar: /@/.test(o.hvem) ? `Tjek adressen, og tryk Inviter, så får ${o.hvem} adgang til ${f.name}.` : `Tjek, at ${o.hvem || "personen"} er valgt på listen, og tryk Inviter.` }; }
  if (P.kunSe(f)) return { svar: `Du kan se ${f.name}, men ikke rette i det.` };
  const deles = f.delt ? " De andre i projektet kan se det." : "";
  let mp = null; if (o.mappe) { mp = P.findMappe(f, o.mappe) || P.nyMappe(f, o.mappe.replace(/^\p{Ll}/u, (c) => c.toUpperCase()), uid); }
  const iMp = (k, id) => { if (mp) { P.flyt(f, P.noegle(k, id), mp.id); save("folders"); } return mp ? `mappen ${mp.navn} i ${f.name}` : f.name; };
  if (o.goer === "note") { f.instructions = [f.instructions, o.tekst].filter(Boolean).join("\n"); f.updatedAt = Date.now(); save("folders"); opdater(f.id); return { svar: `Skrevet i ${f.name}: ${o.tekst}.${deles}` }; }
  if (o.goer === "opgave") { state.tasks.unshift({ id: uid(), title: o.tekst.slice(0, 200), due: null, priority: 2, done: false, createdAt: Date.now(), folder: f.id }); save("tasks"); opdater(f.id); return { svar: `Opgaven "${o.tekst}" er lagt i ${f.name}.${deles}` }; }
  // Læg noget i projektet
  let { k, navn } = o.hvad; const vaerk = P.KAN_LAEGGES.find((x) => P.SLAGS[x].side === U.tab());
  if (k === "det") k = vaerk || "samtale"; if (k === "alt") k = vaerk || "samtale";
  if (k === "fil") {
    const m = [...(conv?.messages || [])].reverse().find((x) => x.role === "user" && (x.image || x.files?.length)); if (!m) {
      const g = (await (await import("./gallery.js")).listImages(1).catch(() => []))[0]; if (g && Date.now() - g.ts < 36e5 && await fraChat(f.id, g.image, [], g.prompt)) { if (f.delt) planlaeg(300); return { svar: `Billedet, jeg lavede, ligger nu i ${iMp("fil", state.knowledge[0].id)}.${deles}` }; } U.openProject(f.id); return { svar: "Jeg kan ikke se en fil i samtalen. Tryk Tilføj på projektsiden, og vælg filen." }; }
    const n = await fraChat(f.id, m.image, m.files); return { svar: n ? `${n === 1 ? "Filen ligger" : `${n} filer ligger`} nu i ${f.name}.${deles}` : `Filen ligger allerede i ${f.name}.` };
  }
  if (k === "samtale") { if (!conv?.messages?.length || conv.temp) return { svar: "Der er ingen samtale at lægge i projektet endnu." }; conv.folder = f.id; conv.updatedAt = Date.now(); save("conversations"); if (f.delt) planlaeg(300); return { svar: `Samtalen ligger nu i ${iMp("samtale", conv.id)}.${f.delt ? " De andre i projektet kan læse den." : ""}` }; }
  if (!k) { const h = P.KAN_LAEGGES.map((x) => [x, navn && P.findTing(state, x, navn)]).find(([, x]) => x); if (!h) return { svar: `Jeg kan ikke finde "${navn}". Tryk Tilføj på projektsiden for at vælge fra en liste.` }; k = h[0]; }
  if (k === "model3d" && !navn) { const s = state.settings.print3d, d = s?.doc; if (d?.id && d.id !== "live" && !P.iVaerktoej(state, k, d.id)) { s.lib = [{ ...structuredClone(d), billede: "", dato: Date.now() }, ...(s.lib || [])].slice(0, 40); P.husk(state); save("settings"); } }
  if (k === "bord") { const L = laesBord().panels.map((p) => lavFelt(f, p)).filter(Boolean); if (!L.length) return { svar: "Der ligger ikke noget på Bordet, som kan deles." }; const hvor = L.map((x) => iMp("bordfelt", x.id))[0]; opdater(f.id); return { svar: `${L.length === 1 ? "Feltet" : `${L.length} felter`} fra Bordet ligger nu i ${hvor}.${deles}` }; }
  if (k === "tilbud" && !P.findTing(state, k, navn)) k = "dokument";
  const S = P.SLAGS[k]; let nyt = null;
  if (S.udsnit && !navn) { const b = laesBord(); nyt = k === "bordfelt" ? lavFelt(f, b.panels.find((p) => p.id === b.active) || {}) : nuKilde[k] ? lavUdsnit(f, k, nuKilde[k]()) : null; }
  if (k === "teknik") { const L = await teknikTing(navn).catch(() => []); if (L.length > 1 && !navn) return { svar: `Hvilken? Du har ${L.slice(0, 6).map((q) => q.name).join(", ")}.` }; if (L[0]) nyt = await lavTeknik(f, L[0].id); }
  const x = nyt || P.findTing(state, k, navn); if (!x) return { svar: navn ? `Jeg kan ikke finde ${S.navn.toLowerCase()} med navnet ${navn}.` : `Du har ingen ${S.fler.toLowerCase()} endnu.` };
  const ny = P.laeg(state, f, k, x.id) || !!mp || !!nyt; save("folders"); const hvor = iMp(k, x.id); opdater(f.id); const antal = S.liste(state).length;
  return { svar: ny ? `${S.navn}: ${S.titel(x)} ligger nu i ${hvor}.${deles}${!navn && antal > 1 ? ` Var det en anden, så tryk Tilføj på projektsiden.` : ""}` : `${S.titel(x)} ligger allerede i ${f.name}.` };
}
export const kontekst = (id, spoergsmaal) => P.projektKontekst(state, folder(id), spoergsmaal);
export const antal = (f) => P.indhold(state, f).filter((t) => t.k !== "opgave").length;

/** Kun til browsertesten: et fast AI-svar. */
export const proevGenerate = (fn) => { U = { ...U, generate: fn }; };
