// Navigatoren: tilbage og frem, brødkrummer og "Gå til" – ens i ingeniørafdelingen og alle universer.
// Hvert sted får sit eget trin i browserens historik. Derfor virker telefonens egen tilbage-knap og strøg fra kanten også.
// Stederne og reglerne ligger i nav.js. Siderne kalder her({...}), når de har tegnet sig selv.
import { esc, state } from "./core.js";
import { ic, hasIcon } from "./icons.js";
import * as N from "./nav.js";

const GEM = "jarvis_nav", I = (n, s = 18) => ic(hasIcon(n) ? n : "spark", s);
let H = N.ny(), go = () => {}, ro = 0, stille = 0, frys = false, venter = null, y0 = 0, spring = 0, KAT = null, DEPS = {};
const NAVNE = { home: "Hjem", chat: "Chat", voice: "Tale", company: "Agenter", more: "Indstillinger", account: "Konto", lab: "Jarvis Labs", code: "Webstudie", tegning: "Tegning" };
const IKON = { home: "home", chat: "chat", lab: "cube", tegning: "building", teknik: "eye", mail: "mail", more: "gear" };
export const saetKatalog = (f) => { KAT = f; };
const sideNavn = (t) => { if (NAVNE[t]) return NAVNE[t]; try { return KAT?.().find((x) => x.id === t)?.label || t[0].toUpperCase() + t.slice(1); } catch { return t; } };
const gem = () => { try { sessionStorage.setItem(GEM, JSON.stringify({ l: H.l, pos: H.pos })); } catch { /* privat visning: hukommelsen lever, til appen lukkes */ } };
const melding = () => document.dispatchEvent(new Event("jarvis-nav-trin"));

/** Startes én gang, før den første side vises. */
export function init(d) {
  go = d.go; DEPS = d;
  try { H = N.hent(sessionStorage.getItem(GEM), history.state?.jnav); history.scrollRestoration = "manual"; } catch { /* uden historik virker knapperne stadig i appen */ }
  addEventListener("popstate", pop);
  document.addEventListener("jarvis-nav", (e) => side(e.detail));
  addEventListener("scroll", () => { const c = N.nu(H); if (!frys && c && c.s.k !== "univ" && !document.getElementById("univ")) H = N.rul(H, Math.round(scrollY)); }, { passive: true });
  document.addEventListener("click", klik); document.addEventListener("contextmenu", (e) => { if (e.target.closest?.("[data-nav=tilbage]")) { e.preventDefault(); hop(); } });
  document.addEventListener("keydown", tast);
}
/** Kør noget, der skifter side bag ved, uden at det bliver et trin (fx chatten ved siden af et univers). */
export function uden(f) { ro++; try { return f(); } finally { ro--; } }
function side(t) {
  if (ro) return;
  if (t === "sundhed") { frys = true; return; }   // Health & Performance melder selv sine undersider
  if (t === "lab") { frys = true; return; }   // afdelingen melder selv, hvilken side og hvilket projekt
  if (t === "chat" && document.body.classList.contains("univ-split") && document.getElementById("univ")) return;
  if (t === "home") pillevaek();
  her({ k: "side", t, navn: sideNavn(t), ikon: IKON[t] || KAT?.().find?.((x) => x.id === t)?.ikon || "layers" });
}
export function her(s) {
  if (ro) return; const st = stille > performance.now(); stille = 0; frys = false;
  const r = N.her(H, s, { stille: st }); H = r.H; if (s.k !== "side") pillevaek();
  if (r.hvad === "nyt") skriv(); if (st && y0) { const y = y0, n = N.noegle(N.nu(H).s); for (const ms of [30, 260]) setTimeout(() => { if (N.nu(H) && N.noegle(N.nu(H).s) === n) rulTil(y); }, ms); } y0 = 0;
  gem(); melding();
}
const rulTil = (y) => { const u = document.getElementById("univ"); if (u) u.scrollTop = y; else scrollTo(0, y); };
export const universRul = (y) => { if (!frys && N.nu(H)?.s.k === "univ") H = N.rul(H, Math.round(y)); };

/** Læg trinnet i browserens historik. Er et kort ved at lukke sig (det går selv ét skridt tilbage), ventes der, til det er sket. */
function skriv() {
  const c = N.nu(H); if (!c) return;
  if (history.state?.cardPage && !venter) { venter = setTimeout(() => { venter = null; skrivNu(); }, 300); return; } if (!venter) skrivNu();
}
function skrivNu() {
  const c = N.nu(H), f = H.l[H.pos - 1];
  try { if (!f || history.state?.jnav == null) history.replaceState({ ...(history.state || {}), cardPage: undefined, jnav: f ? f.id : c.id }, ""); if (f) history.pushState({ jnav: c.id }, "", location.pathname + location.search); } catch { /* nogle indlejrede browsere siger nej; knapperne bruger så listen */ }
}
function pop(e) {
  if (venter) { clearTimeout(venter); venter = null; return skrivNu(); }
  clearTimeout(spring); spring = 0; const id = e.state?.jnav; if (id == null) return; const r = N.til(H, id); if (!r) return; anvend(r);
}
function anvend(r) { H = r.H; if (r.igen) return skridt(r.igen); gem(); aabn(r.sted.s, r.sted.y); melding(); }
/** Ét skridt. Browseren flytter sig, og pop() åbner stedet. Svarer browseren ikke, tages skridtet i listen. */
function skridt(d) {
  if (d < 0 ? !N.kanTilbage(H) : !N.kanFrem(H)) return false; const p = H.pos;
  clearTimeout(spring); spring = setTimeout(() => { spring = 0; if (H.pos === p && H.l[p + d] && !history.state?.cardPage) anvend(N.til(H, H.l[p + d].id)); }, 700);
  try { history.go(d); } catch { /* tages af uret */ } return true;
}
const RUM = {}, rumNu = () => (document.getElementById("univ") ? RUM.univ : document.body.dataset.tab === "lab" ? RUM.lab : null);
/** Et rum ("lab" eller "univ") fortæller: giver() = egne grupper i "Gå til", op() = ét niveau op, når der ikke er noget at gå tilbage til. */
export const saetRum = (k, d) => { RUM[k] = d; };
export const tilbage = () => skridt(-1) || rumNu()?.op?.() || go("home");
export const frem = () => skridt(1);
/** Var det forrige sted dette? Så gå tilbage til det i stedet for at lægge et nyt trin på. */
export function lukTil(s) { const f = H.l[H.pos - 1]; return !!f && N.noegle(f.s) === N.noegle(s) && skridt(-1); }
/** Universet er lukket: man står på siden nedenunder. Kom man derfra, er det ét skridt tilbage og ikke et nyt. */
export function lukket() {
  const t = document.body.dataset.tab, f = H.l[H.pos - 1]?.s; if (f && (t === "sundhed" ? f.k === "sundhed" : t === "lab" ? f.k === "lab" : f.k === "side" && f.t === t)) return skridt(-1);
  if (t === "lab") return import("./lab-ui.js").then((L) => L.meldSted()); if (t === "sundhed") return import("./sundhed-ui.js").then((U) => her({ k: "sundhed", side: U.S.side, navn: "Health & Performance", ikon: "heart" })); side(t);
}

/** Åbn et sted igen, præcis som det var. */
export function aabn(s, y = 0, somNyt = false) {
  if (!somNyt) { stille = performance.now() + 4000; y0 = y; } frys = true; document.getElementById("navHop")?.remove();
  if (s.k === "univ") return import("./univers-ui.js").then((U) => U.visSted(s, DEPS));
  const u = document.getElementById("univ"); if (u) return import("./univers-ui.js").then((U) => { U.closeUnivers(); videre(s, y, somNyt); }); videre(s, y, somNyt);
}
function videre(s, y, somNyt) {
  if (s.k === "sundhed") { if (document.body.dataset.tab === "sundhed" && document.getElementById("shRod")) return import("./sundhed-ui.js").then((U) => U.visSted(s)); go._sh = s.side; return go("sundhed"); }
  if (s.k === "lab") { if (document.body.dataset.tab === "lab" && document.getElementById("labRod")) return import("./lab-ui.js").then((L) => L.visSted(s)); go._lab = { sted: s }; return go("lab"); }
  if (document.body.dataset.tab !== s.t || somNyt) return go(s.t); stille = 0; frys = false; y0 = 0; rulTil(y);
}

// ---------------- Knapper ----------------
export const knapper = () => `<span class="jn-kn"><button type="button" class="jn-b" data-nav="tilbage" aria-label="Tilbage" title="Tilbage (Alt + ←). Hold nede for at se, hvor du har været">${I("back", 21)}</button><button type="button" class="jn-b frem" data-nav="frem" aria-label="Frem" title="Frem (Alt + →)" ${N.kanFrem(H) ? "" : "disabled"}>${I("chevright", 21)}</button></span>`;
export const gaaTilKnap = (kl = "") => `<button type="button" class="jn-b soeg ${kl}" data-nav="hop" aria-label="Gå til" title="Gå til (Ctrl + K)">${I("search", 19)}<span>Gå til</span></button>`;
/** Brødkrummer: [{ t, a }], hvor a er knappens egenskaber. Uden a er det dér, man er. */
export const krummer = (K) => `<ol class="jn-sti" aria-label="Hvor du er">${K.map((k) => `<li>${k.a ? `<button type="button" ${k.a}>${esc(k.t)}</button>` : `<span aria-current="page">${esc(k.t)}</span>`}</li>`).join("")}</ol>`;
document.addEventListener("jarvis-nav-trin", () => document.querySelectorAll("[data-nav=frem]").forEach((b) => { b.disabled = !N.kanFrem(H); }));
function klik(e) { const b = e.target.closest?.("[data-nav]"); if (!b) return; const k = b.dataset.nav; if (k === "tilbage") tilbage(); else if (k === "frem") frem(); else if (k === "hop") hop(); }
const rum = () => !!document.getElementById("univ") || document.body.dataset.tab === "lab";
function tast(e) {
  if (!rum()) return;
  if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); return document.getElementById("navHop") ? lukHop() : hop(); }
  if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "ArrowLeft" || e.key === "ArrowRight") && !/^(?:INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || "")) { e.preventDefault(); e.key === "ArrowLeft" ? tilbage() : frem(); }
}

// ---------------- Pillen: vejen tilbage fra en side uden for rummet ----------------
const pillevaek = () => document.getElementById("univBack")?.remove();
export function pille(s) {
  setTimeout(() => {
    pillevaek(); if (rum()) return; const b = document.createElement("button"); b.id = "univBack"; b.className = "univ-back"; b.type = "button";
    b.innerHTML = `${I("back", 15)}${I(s.ikon, 15)}<span>${esc(s.navn || "Tilbage")}</span>`; b.onclick = () => { b.remove(); if (!lukTil(s)) aabn(s, 0, true); }; document.body.append(b);
  }, 60);
}

// ---------------- Gå til ----------------
async function grupper() {
  const M = await import("./univers.js"), kat = KAT?.() || [], C = state.settings.universer || { custom: [], layout: {}, recent: {} }, punkt = (s) => ({ t: s.navn || N.noegle(s), u: { lab: "Jarvis Labs", univ: "Univers", side: "Side", sundhed: "Health & Performance" }[s.k], ikon: s.ikon, gor: () => aabn(s, 0, true) });
  const egne = rumNu()?.giver?.() || [];
  return [{ navn: "Du var lige ved", punkter: N.seneste(H).map(punkt), vis: 4 }, ...egne,
    { navn: "Universer", vis: 8, punkter: [...(document.body.dataset.tab === "lab" && !document.getElementById("univ") ? [] : [{ t: "Jarvis Labs", u: "Konstruér, regn og tegn", ikon: "cube", ord: "ingeniør ingeniørafdeling", gor: () => aabn({ k: "lab", sek: "oversigt" }, 0, true) }]), ...M.listUniverses(C).map((u) => ({ t: u.navn, u: u.tekst, ikon: u.ikon, gor: () => aabn({ k: "univ", id: u.id }, 0, true) })), ...M.listAreas(kat).map((a) => ({ t: a, u: "Område", ikon: M.areaIkon(a), gor: () => aabn({ k: "univ", id: `cat:${a}` }, 0, true) }))] },
    { navn: "Jarvis", vis: 2, punkter: [["home", "Forsiden"], ["chat", "Chatten"], ["tegning", "Tegning"], ["teknik", "Undersøg ting"], ["mail", "Mail"], ["more", "Indstillinger"]].map(([t, n]) => ({ t: n, ikon: IKON[t] || "layers", gor: () => aabn({ k: "side", t }, 0, true) })) }];
}
let hopFra = null;
const lukHop = () => { document.getElementById("navHop")?.remove(); hopFra?.isConnected && hopFra.focus?.(); hopFra = null; };
export async function hop() {
  const fra = document.activeElement, G = await grupper(); document.getElementById("navHop")?.remove(); hopFra = fra; const el = document.createElement("div"); el.id = "navHop"; el.className = "jn-hop"; let vist = [], valgt = 0;
  el.innerHTML = `<div class="jn-ark" role="dialog" aria-modal="true" aria-label="Gå til"><div class="jn-top"><label>${I("search", 19)}<input type="search" placeholder="Gå til side, projekt eller del" aria-label="Gå til side, projekt eller del" autocomplete="off" enterkeyhint="go" role="combobox" aria-expanded="true" aria-controls="jnListe" /></label><button type="button" class="jn-b" data-luk aria-label="Luk">${I("close", 19)}</button></div><div class="jn-liste" id="jnListe" role="listbox" aria-label="Steder"></div></div>`;
  const f = el.querySelector("input"), l = el.querySelector(".jn-liste");
  const tegn = () => { const R = N.soeg(G, f.value); vist = R.flatMap((g) => g.punkter); valgt = 0; let i = 0; l.innerHTML = R.length ? R.map((g) => `<div role="group" aria-label="${esc(g.navn)}"><h4>${esc(g.navn)}</h4>${g.punkter.map((p) => `<button type="button" role="option" id="jnP${i}" data-i="${i++}" ${p.nu ? 'data-nu="1"' : ""}><i>${I(p.ikon, 18)}</i><span><b>${esc(p.t)}</b>${p.u ? `<small>${esc(p.u)}</small>` : ""}</span>${p.nu ? "<em>Her er du</em>" : ""}</button>`).join("")}</div>`).join("") : `<p>Intet hedder "${esc(f.value)}". Prøv et andet ord.</p>`; mark(); };
  const mark = () => { l.querySelectorAll("[role=option]").forEach((b, i) => { b.setAttribute("aria-selected", i === valgt); if (i === valgt && f.value + valgt) b.scrollIntoView({ block: "nearest" }); }); f.setAttribute("aria-activedescendant", vist.length ? `jnP${valgt}` : ""); };
  const vaelg = (i) => { const p = vist[i]; if (!p) return; hopFra = null; el.remove(); p.gor(); };
  f.addEventListener("input", tegn);
  el.addEventListener("click", (e) => { if (e.target === el || e.target.closest("[data-luk]")) return lukHop(); const b = e.target.closest("[data-i]"); if (b) vaelg(Number(b.dataset.i)); });
  el.addEventListener("keydown", (e) => {
    e.stopPropagation(); if (e.key === "Escape" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) { e.preventDefault(); return lukHop(); } if (e.key === "Enter" && e.target === f) { e.preventDefault(); return vaelg(valgt); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (vist.length) { valgt = (valgt + (e.key === "ArrowDown" ? 1 : -1) + vist.length) % vist.length; f.focus(); mark(); } }
    if (e.key === "Tab") { const F = [...el.querySelectorAll("input, button")], a = F[0], z = F.at(-1); if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
  });
  document.body.append(el); tegn(); if (matchMedia("(hover: hover) and (pointer: fine)").matches) f.focus(); else el.querySelector("[data-luk]").focus({ preventScroll: true });   // på telefonen må tastaturet ikke dække listen
}
export const _nav = { get H() { return H; } };
