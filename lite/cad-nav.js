// Tegning – navigation: én bjælke, oversigter med miniaturer og ét felt, der finder alt (eller sender en besked til Jarvis).
// Lægger sig oven på arbejdsfladen i cad-ui.js og læser menuer, faner og værktøjer derfra. En ny menulinje eller fane kommer derfor med af sig selv.
import { find, erBesked, rens } from "./cad-find.js";
import { fremvis, projektForside, skridt, stilkort } from "./cad-vis.js";

const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const I = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IK = {
  plan: '<path d="M4 4h16v16H4zM4 11h8M12 4v10M12 18v2"/>', "3d": '<path d="M12 3l8 4.5v9L12 21l-8-4.500v-9z"/><path d="M4 7.500l8 4.500 8-4.500M12 12v9"/>', build: '<path d="M4 4h6v13a3 3 0 01-6 0z"/><path d="M10 8l4-4 4.500 4.500L9 18M13.500 14H20v6H7"/>',
  indret: '<path d="M4 12V8a2 2 0 012-2h12a2 2 0 012 2v4"/><path d="M3 12h3v3h12v-3h3v6H3zM6 18v2M18 18v2"/>', ark: '<path d="M5 3h14v18H5zM8 7h8v7H8zM8 17h8"/>', opslag: '<path d="M3 4h18v16H3zM3 10h18M9 4v6M15 10v10M9 15h6"/>', saet: '<path d="M8 3h11v14H8z"/><path d="M5 7v14h11"/>', ansoeg: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12l2 2 4-4M9 18h6"/>',
  snit: '<path d="M4 20V10l8-6 8 6v10zM4 14h16M12 4v16"/>', facader: '<path d="M3 20V11l5-5h8l5 5v9zM3 11h18M7 14h3v3H7zM14 14h3v6h-3z"/>', tag: '<path d="M2 14L12 5l10 9M5 12v7h14v-7"/>', inst: '<path d="M13 2L5 13h6l-1 9 9-12h-6z"/>', kloak: '<path d="M4 6h7a3 3 0 013 3v6a3 3 0 003 3h3M4 3v6M20 15v6"/>',
  analyse: '<path d="M4 20V4M4 20h16M8 16l3.5-5 3 3L20 7"/>',
  ing: '<path d="M3 20h18M5 20V9l7-5 7 5v11M5 12h14M9 20v-8M15 20v-8"/>',
  sider: '<path d="M9 3h6v5H9zM9 10h6v5H9zM2 10h5v5H2zM17 10h5v5h-5zM9 17h6v4H9z"/>',
  vtyper: '<path d="M4 4h16v16H4zM8 4v16M15 4v16"/><path d="M8 6l7 4-7 4 7 4"/>',
  forbedr: '<path d="M4 4h16v16H4zM4 12h7M15 12h5M12 4v5M12 15v5"/>', skema: '<path d="M4 5h16v14H4zM4 10h16M4 14.500h16M10 5v14"/>', rum: '<path d="M4 4h16v16H4zM12 4v7H4M12 15v5"/>', tilbyg: '<path d="M3 9h10v11H3zM13 12h8v8h-8zM17 5v5M14.500 7.500h5"/>', eksport: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  oversigt: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>', find: '<circle cx="11" cy="11" r="6.500"/><path d="M20 20l-4.300-4.300"/>', spark: '<path d="M11 4l1.700 5.300L18 11l-5.300 1.700L11 18l-1.700-5.300L4 11l5.300-1.700z"/><path d="M19 15v5M16.500 17.500h5"/>', ny: '<path d="M12 5v14M5 12h14"/>', grund: '<path d="M12 21c4.500-4.600 7-8.200 7-11.200A7 7 0 005 9.800c0 3 2.500 6.600 7 11.200z"/><circle cx="12" cy="9.800" r="2.500"/>', fil: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/>', tjek: '<path d="M4 12l5 5L20 6"/>', vis: '<path d="M2 12s4-6.500 10-6.500S22 12 22 12s-4 6.500-10 6.500S2 12 2 12z"/><circle cx="12" cy="12" r="2.600"/>', vaerk: '<path d="M4 20l9-9M14 4l6 6-3 3-6-6z"/>', moebel: '<path d="M4 12V8a2 2 0 012-2h12a2 2 0 012 2v4M3 12h18v6H3z"/>', projekt: '<path d="M3 6h6l2 2h10v11H3z"/>', pil: '<path d="M9 6l6 6-6 6"/>', ned: '<path d="M6 9l6 6 6-6"/>', tilbage: '<path d="M15 5l-7 7 7 7"/>', luk: '<path d="M6 6l12 12M18 6L6 18"/>', holo: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z"/><path d="M12 8l4 2.200v4L12 16.500 8 14.200v-4z"/>',
};
const ik = (k) => I(IK[k] || IK.vaerk);
// Menuen ⋯ deles i grupper efter linjernes id. Nye linjer, vi ikke kender, lægges under "Mere".
const MENU = { cadNyt: "Nyt", cadNew: "Nyt", cadProjects: "Nyt", cadPhoto: "Nyt", cadDemo: "Nyt", cadProjOpen: "Nyt", cadAddr: "Grund", cadUdhus: "Grund", cadUde: "Grund", cadTerrasse: "Grund", cadIndk: "Grund", cadFloors: "Huset", cadEdit: "Huset", cadAudit: "Huset", cadVers: "Huset", cadHolo: "Huset", cadHoloEdit: "Huset", cadTraceCopy: "Mere" };
const MIK = { cadNyt: "ny", cadNew: "plan", cadProjects: "projekt", cadPhoto: "fil", cadDemo: "3d", cadProjOpen: "saet", cadAddr: "grund", cadUdhus: "rum", cadUde: "grund", cadTerrasse: "indret", cadIndk: "tilbyg", cadFloors: "snit", cadEdit: "vaerk", cadAudit: "tjek", cadVers: "saet", cadHolo: "holo", cadHoloEdit: "holo" };
const KORT = { cadNyt: "Tegn noget nyt", cadNew: "Tom tegning", cadProjects: "Mine projekter", cadPhoto: "Importér fil eller foto", cadDemo: "Demohus", cadProjOpen: "Byg projekt med agenter", cadUdhus: "Åbn et udhus", cadAddr: "Adresse og luftfoto", cadUde: "Tegn udearealerne", cadTerrasse: "Terrasse", cadIndk: "Indkørsel", cadEdit: "Skalér mål og tag", cadAudit: "Tjek for fejl", cadVers: "Versioner", cadHolo: "Hologram", cadHoloEdit: "Rediger som hologram", cadTraceCopy: "Kopiér aflæsning af billede" };
const VISN = [["enkel", "Enkel"], ["maal", "Med mål"], ["alt", "Teknisk"]];
const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

/**
 * ctx: { MODES, NAVN, setPane(p), get() (tegningen), gemt() (skjulte faner), ting() (menuen i Indsæt), indsaet(type), besked(tekst) (send til Jarvis), projekter() , aktivt(), aabn(id), mini: { fane: (m) → SVG | Promise<SVG> }, tal(m) → [{ navn, vaerdi, til?, status? }], linje: { fane: (m) → tekst } }
 */
export function mountNav(app, ctx) {
  const q = (s) => app.querySelector(s), top = q(".ws-top"), mor = (p) => ctx.MODES.find((m) => m[3].includes(p)) || ctx.MODES[0], sider = (md) => (ctx.MODES.find((m) => m[0] === md)?.[3] || []).filter((p) => !ctx.gemt().includes(p));
  const oversigt = (p) => p === "docs0" || p === "proj0";

  // ---- Bjælken: hvor er jeg, tilbage til oversigten, forrige/næste ----
  const side = document.createElement("div"); side.className = "nv-side"; side.hidden = true; top.insertBefore(side, q(".cad-proj"));
  const flyt = document.createElement("i"); flyt.className = "nv-flyt"; q(".ws-modes").prepend(flyt);
  const knap = q(".cad-more > summary"); knap.innerHTML = `${ik("find")}${ik("oversigt")}<span>Find eller spørg</span><kbd>${/Mac|iP/.test(navigator.platform || "") ? "⌘" : "Ctrl "}K</kbd>`; knap.classList.add("nv-find"); knap.setAttribute("aria-label", "Find en funktion, eller spørg Jarvis");
  knap.addEventListener("click", (e) => { e.preventDefault(); aabn(); });
  function tegnBjaelke() {
    const p = app.dataset.pane, md = app.dataset.mode, S = sider(md), vis = ["docs", "proj"].includes(md) && !oversigt(p);
    side.hidden = !vis; app.toggleAttribute("data-side", vis);
    if (vis) { const [, navn] = ctx.MODES.find((m) => m[0] === md), nr = S.filter((x) => !oversigt(x)), k = nr.indexOf(p);
      side.innerHTML = `<button type="button" class="ws-ib" data-til="${S[0]}" aria-label="Tilbage til ${esc(navn)}">${ik("tilbage")}</button><button type="button" class="nv-titel" aria-haspopup="menu" aria-expanded="false"><b>${esc(ctx.NAVN[p])}</b>${ik("ned")}</button><span class="nv-bl"><button type="button" class="ws-ib" data-til="${nr[(k - 1 + nr.length) % nr.length]}" aria-label="Forrige: ${esc(ctx.NAVN[nr[(k - 1 + nr.length) % nr.length]])}">${ik("tilbage")}</button><button type="button" class="ws-ib" data-til="${nr[(k + 1) % nr.length]}" aria-label="Næste: ${esc(ctx.NAVN[nr[(k + 1) % nr.length]])}">${ik("pil")}</button></span>`;
      side.querySelectorAll("[data-til]").forEach((b) => (b.onclick = () => ctx.setPane(b.dataset.til)));
      const t = side.querySelector(".nv-titel"); t.onclick = () => { if (side.querySelector(".nv-menu")) return lukMenu(); t.setAttribute("aria-expanded", "true"); const mn = document.createElement("div"); mn.className = "nv-menu"; mn.setAttribute("role", "menu"); mn.innerHTML = nr.map((x) => `<button type="button" role="menuitem" data-til="${x}"${x === p ? ' aria-current="page"' : ""}>${ik(x)}<span>${esc(ctx.NAVN[x])}</span></button>`).join(""); side.appendChild(mn); mn.onclick = (e) => { const b = e.target.closest("[data-til]"); if (b) { lukMenu(); ctx.setPane(b.dataset.til); } }; }; }
    ryk();
  }
  const lukMenu = () => { side.querySelector(".nv-menu")?.remove(); side.querySelector(".nv-titel")?.setAttribute("aria-expanded", "false"); };
  /** Markøren glider hen under den valgte flade. */
  const ryk = () => { const b = q('.ws-modes [aria-selected="true"]'); if (!b) return; const n = b.parentElement.getBoundingClientRect(), r = b.getBoundingClientRect(); if (!r.width) return; flyt.style.width = r.width + "px"; flyt.style.height = r.height + "px"; flyt.style.transform = `translate(${r.left - n.left - b.parentElement.clientLeft}px, ${r.top - n.top - b.parentElement.clientTop}px)`; };
  const mo = new MutationObserver(tegnBjaelke); mo.observe(app, { attributes: true, attributeFilter: ["data-pane", "data-mode"] });
  const ro = new ResizeObserver(ryk); ro.observe(q(".ws-modes"));
  app.addEventListener("pointerdown", (e) => { if (!side.contains(e.target)) lukMenu(); }, true);
  // Fanerne i venstre side på brede skærme får ikoner
  app.querySelectorAll(".ws-sub [data-pane]").forEach((b) => { const p = b.dataset.pane; b.innerHTML = `${ik(oversigt(p) ? "oversigt" : p)}<span>${esc(ctx.NAVN[p])}</span>`; });

  // ---- Oversigter ----
  let bille = { m: null, b: null }; const forside = async (m, v, w, h) => { if (bille.m !== m) { const b = await ctx.skud(v, w, h); bille = { m, b }; } return bille.b; };
  const lager = new Map();   // miniaturer af den tegning, der er åben
  async function mini(p, m) {
    if (lager.get("m") !== m) { for (const v of lager.values()) if (typeof v === "string") URL.revokeObjectURL(v); lager.clear(); lager.set("m", m); }
    if (lager.has(p)) return lager.get(p); let s = await ctx.mini[p]?.(m); if (!s) return null; s = s.slice(s.indexOf("<svg")); if (!/^<svg[^>]*xmlns=/.test(s)) s = s.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
    if (lager.get("m") !== m) return null; const u = URL.createObjectURL(new Blob([s], { type: "image/svg+xml" })); lager.set(p, u); return u;
  }
  /** Tegn oversigten i host. md = "docs" (galleri) eller "proj" (nøgletal og kort). */
  function renderOversigt(md, host) {
    const m = ctx.get(), S = sider(md).filter((p) => !oversigt(p)); if (!host) return;
    if (!m.walls?.length) { host.innerHTML = `<div class="nv-tom">${ik(md === "docs" ? "ark" : "projekt")}<b>Der er ingen tegning endnu</b><p>Tegn i Plan, eller beskriv det, du vil have.</p><button type="button" class="btn" data-find>Kom i gang</button></div>`; host.querySelector("[data-find]").onclick = () => aabn(); return; }
    if (md === "docs") host.innerHTML = `<header class="nv-h"><div><h2>Tegninger</h2><p>Alle tegninger følger med, når du ændrer huset.</p></div><button type="button" class="btn" data-klik='[data-exp="set"]'>Hent alle som PDF</button></header>
      <div class="nv-gal">${S.map((p) => `<button type="button" class="nv-kort" data-til="${p}"><span class="nv-ark" data-mini="${p}">${ik(p)}</span><b>${esc(ctx.NAVN[p])}</b><small>${esc(ctx.linje[p]?.(m) || "")}</small></button>`).join("")}</div>`;
    else { const info = ctx.info(m); return projektForside(host, { navn: q(".cad-proj b")?.textContent || "Projekt", meta: [q("#wsMeta")?.textContent, m.site?.adresse?.split(",")[0]].filter(Boolean).join(" · "), tal: ctx.tal(m), rum: info.rum, skridt: skridt(m, info), sider: S.map((p) => ({ p, navn: ctx.NAVN[p], linje: ctx.linje[p]?.(m) || "", ikon: ik(p) })), skud: (v, w, h) => forside(m, v, w, h), gaa: ctx.setPane, klik: (s) => q(s)?.click(), vis }); }
    if (md === "docs") host.querySelector(".nv-h .btn").insertAdjacentHTML("beforebegin", `<button type="button" class="btn sub nv-frem">Vis frem</button>`), (host.querySelector(".nv-frem").onclick = vis);
    host.querySelectorAll("[data-til]").forEach((b) => (b.onclick = () => ctx.setPane(b.dataset.til))); host.querySelectorAll("[data-klik]").forEach((b) => (b.onclick = () => q(b.dataset.klik)?.click()));
    // Miniaturerne kommer én ad gangen, så siden er klar med det samme
    (async () => { for (const e of host.querySelectorAll("[data-mini]")) { await new Promise((r) => setTimeout(r, 0)); if (!e.isConnected || ctx.get() !== m) return; try { const u = await mini(e.dataset.mini, m); if (u && e.isConnected) { const im = new Image(); im.alt = ""; im.onload = () => { e.replaceChildren(im); e.classList.add("klar"); }; im.src = u; } } catch (err) { console.warn("miniature", e.dataset.mini, err); } } })();
  }

  /** Fremvisning i fuld skærm af det hus, der er åbent. */
  function vis() { const m = ctx.get(); if (!m.walls?.length) return; fremvis({ navn: q(".cad-proj b")?.textContent || "Projekt", meta: q("#wsMeta")?.textContent || "", tal: ctx.tal(m), rum: ctx.info(m).rum, skud: ctx.skud, plan: () => ctx.plan(m), facader: () => ctx.facader(m), download: (n, u) => { const a = document.createElement("a"); a.href = u; a.download = n; a.click(); } }); }

  // ---- Find eller spørg ----
  /** Alt, man kan gøre lige nu – læst fra skærmen, så intet glemmes. */
  function alt() {
    const L = [], gemt = ctx.gemt(), klik = (e) => () => e.click();
    if (ctx.get().walls?.length) L.push({ id: "vis", navn: "Vis frem", ord: "praesentation fuld skaerm kunde billeder fremvisning", gruppe: "Huset", ik: "vis", vaegt: 1, menu: 1, goer: vis });
    for (const [k, n] of VISN) L.push({ id: "pv:" + k, navn: `Plan: ${n.toLowerCase()}`, ord: "visning maallinjer rolig ren teknisk", gruppe: "Vis", ik: "plan", goer: () => { ctx.setPane("plan"); planVis(k); } });
    for (const [md, mn, , ps] of ctx.MODES) for (const p of ps) { if (gemt.includes(p) || oversigt(p)) continue; L.push({ id: "p:" + p, navn: ctx.NAVN[p], gruppe: ["docs", "proj"].includes(md) ? mn : "Gå til", ik: p, vaegt: 1, goer: () => ctx.setPane(p) }); }
    q(".cad-more .cad-menu")?.querySelectorAll("button").forEach((b) => { if (b.hidden) return; const t = rens(b.textContent); L.push({ id: b.id, navn: KORT[b.id] || t, ord: t, gruppe: MENU[b.id] || "Mere", ik: MIK[b.id] || "vaerk", goer: klik(b), menu: 1 }); });
    for (const [s, navn, i, ord] of [["#wsFull", app.ownerDocument.body.classList.contains("cad-max") ? "Luk fuld skærm" : "Fuld skærm", "vis", "stor maksimer"], ["#wsTalk", "Tal om tegningen", "spark", "mikrofon stemme"], ["#sheetOpen", "Vis planen på papir", "ark", "a3 1:100"], ["#print2dB", "Udskriv planen", "ark", "print pdf"]]) { const b = q(s); if (b) L.push({ id: "k" + s, navn, ord, gruppe: "Vis", ik: i, goer: klik(b) }); }
    app.querySelectorAll(".pe-tb[data-tool]").forEach((b) => L.push({ id: "t:" + b.dataset.tool, navn: rens(b.querySelector("span")?.textContent || ""), gruppe: "Værktøj", ik: "vaerk", goer: () => { ctx.setPane("plan"); b.click(); } }));
    app.querySelectorAll(".pe-showmenu [data-tg]").forEach((b) => L.push({ id: "l:" + b.dataset.tg, navn: `${rens(b.textContent)}: ${b.classList.contains("on") ? "slå fra" : "slå til"}`, ord: "lag vis skjul", gruppe: "Vis", ik: "vis", goer: () => { ctx.setPane("plan"); b.click(); } }));
    app.querySelectorAll(".v3d-bar [data-v].tg, .v3d-views [data-v]").forEach((b) => L.push({ id: "v:" + b.dataset.v, navn: b.closest(".v3d-views") ? `Se huset fra ${rens(b.textContent).toLowerCase()}` : rens(b.textContent), ord: "3d kamera", gruppe: "3D", ik: "3d", goer: () => { ctx.setPane("3d"); setTimeout(() => b.click(), 500); } }));
    app.querySelectorAll("[data-exp]").forEach((b) => { const n = b.querySelector("b")?.textContent; if (n) L.push({ id: "e:" + b.dataset.exp, navn: rens(n), ord: `${b.querySelector(".exp-fmt")?.textContent || ""} hent download ${b.querySelector("small")?.textContent || ""}`, gruppe: "Hent", ik: "eksport", goer: klik(b) }); });
    for (const g of ctx.ting()) for (const t of g.ting) L.push({ id: "i:" + t.type, navn: t.navn, ord: `${g.navn} indsaet moebel`, gruppe: "Indsæt", ik: "moebel", goer: () => ctx.indsaet(t.type) });
    for (const p of ctx.projekter()) if (p.id !== ctx.aktivt()) L.push({ id: "j:" + p.id, navn: p.name, ord: "projekt aabn tegning", gruppe: "Projekter", ik: "projekt", goer: () => ctx.aabn(p.id) });
    return L;
  }
  let ark = null;
  function luk() { if (!ark) return; const a = ark; ark = null; a.classList.add("ud"); setTimeout(() => a.remove(), 160); knap.focus?.({ preventScroll: true }); }
  function aabn(start = "") {
    if (ark) return luk(); const L = alt(), senest = ls.get("jarvis_cad_senest", []).map((id) => L.find((x) => x.id === id)).filter(Boolean).slice(0, 4);
    ark = document.createElement("div"); ark.className = "nv-ov"; ark.setAttribute("role", "dialog"); ark.setAttribute("aria-modal", "true"); ark.setAttribute("aria-label", "Find en funktion, eller spørg Jarvis");
    ark.innerHTML = `<div class="nv-p"><form class="nv-s" autocomplete="off">${ik("find")}<input type="text" enterkeyhint="go" aria-label="Find eller spørg" placeholder="Find, eller skriv: gør stuen større"/><button type="button" class="ws-ib" data-luk aria-label="Luk">${ik("luk")}</button></form><div class="nv-r"></div></div>`;
    app.appendChild(ark); const inp = ark.querySelector("input"), R = ark.querySelector(".nv-r"); let vist = [], valgt = 0; inp.value = start;
    const koer = (x) => { if (!x) return; luk(); if (x.id !== "ai") ls.set("jarvis_cad_senest", [x.id, ...ls.get("jarvis_cad_senest", []).filter((v) => v !== x.id)].slice(0, 6)); x.goer(); };
    const rk = (x, i) => `<button type="button" class="nv-x${i === valgt ? " on" : ""}" data-n="${i}">${ik(x.ik)}<span>${esc(x.navn)}</span><small>${esc(x.gruppe)}</small></button>`;
    const flise = (x) => { vist.push(x); return `<button type="button" class="nv-fl" data-n="${vist.length - 1}">${ik(x.ik)}<span>${esc(x.navn)}</span></button>`; };
    const mal = () => { const t = inp.value.trim(); valgt = 0; vist = [];
      if (t) { vist = find(t, L, 9); const ai = { id: "ai", navn: `Bed Jarvis: “${t}”`, gruppe: "Jarvis", ik: "spark", goer: () => ctx.besked(t) }; if (erBesked(t) || !vist.length) vist.unshift(ai); else vist.push(ai); R.innerHTML = vist.map(rk).join(""); }
      else { valgt = -1; const G = (n) => L.filter((x) => x.gruppe === n && x.menu); const sek = (navn, l) => (l.length ? `<h4>${navn}</h4><div class="nv-g">${l.map(flise).join("")}</div>` : "");
        R.innerHTML = sek("Senest brugt", senest) + sek("Nyt", G("Nyt")) + sek("Gå til", L.filter((x) => x.id.startsWith("p:"))) + sek("Grund og have", G("Grund")) + sek("Huset", G("Huset")) + sek("Mere", G("Mere")); } };
    mal(); inp.oninput = mal; R.onclick = (e) => { const b = e.target.closest("[data-n]"); if (b) koer(vist[+b.dataset.n]); };
    ark.querySelector("form").onsubmit = (e) => { e.preventDefault(); koer(vist[Math.max(0, valgt)] && inp.value.trim() ? vist[Math.max(0, valgt)] : null); };
    ark.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return luk(); } if (/^Arrow(Down|Up)$/.test(e.key) && inp.value.trim()) { e.preventDefault(); valgt = (valgt + (e.key === "ArrowDown" ? 1 : -1) + vist.length) % vist.length; R.querySelectorAll(".nv-x").forEach((b, i) => b.classList.toggle("on", i === valgt)); R.querySelector(".on")?.scrollIntoView({ block: "nearest" }); }
      if (e.key === "Tab") { const F = [...ark.querySelectorAll("input, button")], f = F.indexOf(document.activeElement); if (e.shiftKey ? f <= 0 : f === F.length - 1) { e.preventDefault(); F[e.shiftKey ? F.length - 1 : 0].focus(); } } };
    ark.onpointerdown = (e) => { if (e.target === ark) luk(); }; ark.querySelector("[data-luk]").onclick = luk; if (matchMedia("(pointer: fine)").matches || start) inp.focus({ preventScroll: true }); else { ark.tabIndex = -1; ark.focus({ preventScroll: true }); }   // på telefon kommer tastaturet først, når man trykker i feltet
  }
  const tast = (e) => { if (!app.isConnected) return removeEventListener("keydown", tast, true); if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); e.stopPropagation(); aabn(); } }; addEventListener("keydown", tast, true);

  // ---- Lyst eller mørkt udseende ----
  // Tegning følger resten af appen (mørk). "Lyst udseende" slår både det lyse papir og de lyse knapper (cad-lys.css) til; valget huskes.
  const papir = (lys) => { app.classList.toggle("lys", lys); const l = document.getElementById("cadLys"); if (l) l.media = lys ? "all" : "not all"; document.documentElement.dataset.cad = lys ? "lys" : "moerk"; ls.set("jarvis_cad_udseende", lys ? "lys" : "moerk"); app.querySelector(".nv-papir")?.classList.toggle("on", lys); };
  const mh = q(".pe-showmenu"); if (mh) { const b = document.createElement("button"); b.type = "button"; b.className = "pe-toggle nv-papir"; b.innerHTML = `<i class="pe-sw" style="--c:#fff"></i>Lyst udseende`; b.onclick = () => papir(!app.classList.contains("lys")); mh.insertBefore(b, mh.firstChild); }
  papir(ls.get("jarvis_cad_udseende", "moerk") === "lys");

  // ---- Hvor meget skal der stå på planen? ----
  const planVis = (k, gem = true) => { app.dataset.vis = k; if (gem) ls.set("jarvis_cad_vis", k); app.querySelectorAll("[data-pv]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.pv === k))); if (gem) ctx.igen?.(); };
  const pv = () => `<div class="pv" role="group" aria-label="Hvor meget skal vises på planen">${VISN.map(([k, n]) => `<button type="button" data-pv="${k}">${n}</button>`).join("")}</div>`;
  if (mh) mh.insertAdjacentHTML("afterbegin", pv()); q("#planEditor .pe-canvas").insertAdjacentHTML("beforeend", pv()); app.querySelectorAll("[data-pv]").forEach((b) => (b.onclick = () => planVis(b.dataset.pv)));
  planVis(ls.get("jarvis_cad_vis", null) || (q(".ws-stage").clientWidth < 700 ? "enkel" : "maal"), false); requestAnimationFrame(() => ctx.igen?.());

  // ---- 3D i hjørnet af planen ----
  const p3 = q('.cad-pane[data-p="3d"]'); p3.insertAdjacentHTML("beforeend", `<button type="button" class="pip-aabn" aria-label="Åbn 3D"></button><button type="button" class="pip-luk" aria-label="Luk 3D i hjørnet">✕</button>`); p3.querySelector(".pip-aabn").onclick = () => ctx.setPane("3d"); p3.querySelector(".pip-luk").onclick = () => ctx.setPip(false);
  q('.cad-pane[data-p="plan"]').insertAdjacentHTML("beforeend", `<button type="button" class="pip-paa" aria-label="Vis 3D i hjørnet">${ik("3d")}</button>`); q(".pip-paa").onclick = () => ctx.setPip(true);

  // ---- Stilkort i Design: ens eget hus i hver stil ----
  const lav = (k) => ctx.stil(ctx.get(), k); lav.noegle = () => { const m = ctx.get(); return JSON.stringify([m.walls, m.wallHeight, m.roof?.type === "flat" ? 0 : 1, m.levels?.length]); }; if (q("#cadBuild")) stilkort(q("#cadBuild"), lav);
 tegnBjaelke(); requestAnimationFrame(ryk); document.fonts?.ready.then(ryk);
  return { renderOversigt, aabn, luk };
}
