// Tegning – det, man viser frem: projektets forside (stort billede, næste skridt, rumfordeling), stilkort på ens eget hus og fremvisningen i fuld skærm.
// skridt og fordeling er rene funktioner (test: cadvis.test.js); resten tegner i siden.
const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const dk = (v, d = 0) => Number(v).toLocaleString("da-DK", { minimumFractionDigits: d, maximumFractionDigits: d });

/**
 * Hvad er på plads, og hvad mangler? info: { rum (fra detectRooms), fejl (antal), score (moderne-tjek), inde (et rum uden tag og grund) }.
 * { procent, liste: [{ navn, ok, tekst, til? (side), klik? (knap) }] } – det, der mangler, står først.
 */
export function skridt(m, { rum = [], fejl = 0, score = null, inde = false } = {}) {
  const uden = rum.filter((r) => !r.name || /^rum\b/i.test(r.name)).length, moebler = (m.items || []).length, L = [];
  const p = (navn, ok, tekst, hen) => L.push({ navn, ok: !!ok, tekst, ...hen });
  p("Rum med navne", rum.length && !uden, !rum.length ? "Tegn vægge, så rummene lukkes" : uden ? `${uden} rum mangler navn` : `${rum.length} rum`, { til: "plan" });
  p("Møbler", moebler >= Math.min(3, rum.length || 3), moebler ? `${moebler} sat ind` : "Se, om det hele kan være der", { til: "indret" });
  p("Tegningen er tjekket", !fejl, fejl ? `${fejl} ting at se på` : "Ingen fejl fundet", { til: "eksport" });
  if (!inde) {
    p("Udseende", m.design?.style || m.design?.facade, m.design?.style || m.design?.facade ? "Facade og tag er valgt" : "Vælg facade, tag og vinduer", { til: "build" });
    p("Adresse og grund", m.site?.adresse, m.site?.adresse ? String(m.site.adresse).split(",")[0] : "Hent luftfoto, skel og bygninger", { klik: "#wsAdr" });
    if (score != null) p("Planløsning", score >= 60, `${score} af 100 i moderne-tjek`, { til: "forbedr" });
    p("Kloak", m.site?.kloak, m.site?.kloak ? "Er tegnet" : "Jarvis kan lave et forslag", { til: "kloak" });
  }
  return { procent: Math.round((L.filter((x) => x.ok).length / L.length) * 100), liste: [...L.filter((x) => !x.ok), ...L.filter((x) => x.ok)] };
}
const SLAGS = [["Ophold", "#f0b35c", /stue|køkken|koekken|alrum|spise|ophold/i], ["Værelser", "#7aa7ff", /værelse|vaerelse|sove|kontor|kammer|gæste/i], ["Bad og bryggers", "#5fd0c5", /bad|wc|toilet|bryggers|vask/i], ["Gang og andet", "#8b95a5", /./]];
/** Husets m² delt i fire slags rum: [{ navn, farve, m2, andel }] – kun dem, der findes. */
export function fordeling(rum) { const s = SLAGS.map(([navn, farve]) => ({ navn, farve, m2: 0, andel: 0 })); for (const r of rum) s[Math.max(0, SLAGS.findIndex(([, , re]) => re.test(r.name || "rum")))].m2 += r.area || 0; const i = s.reduce((n, x) => n + x.m2, 0) || 1; s.forEach((x) => (x.andel = x.m2 / i)); return s.filter((x) => x.m2 > 0); }
/** Ring af stykker. dele: [{ andel, farve }]. */
export function ring(dele, midt, under, d = 132) { const r = 46, O = 2 * Math.PI * r; let sum = 0; return `<svg class="tvis-ring" viewBox="0 0 120 120" width="${d}" height="${d}" role="img" aria-label="${esc(midt)} ${esc(under)}"><circle cx="60" cy="60" r="${r}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="13"/>${dele.map((x) => { const l = Math.max(0, x.andel * O - (dele.length > 1 ? 2.5 : 0)), t = `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${x.farve}" stroke-width="13" stroke-linecap="${dele.length > 1 ? "butt" : "round"}" stroke-dasharray="${l.toFixed(1)} ${O.toFixed(1)}" stroke-dashoffset="${(-sum * O).toFixed(1)}" transform="rotate(-90 60 60)"/>`; sum += x.andel; return x.andel > 0 ? t : ""; }).join("")}<text x="60" y="61" text-anchor="middle" class="t1">${esc(midt)}</text><text x="60" y="77" text-anchor="middle" class="t2">${esc(under)}</text></svg>`; }
/** Beskær en facadetegning til selve huset (uden mål og titel) – til små billeder. */
export function kunHuset(svg) { return svg.replace(/viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/, (_, x, y, w) => { const X = +x + 1000, Y = +y + 650; return `viewBox="${X} ${Y} ${+w - 3200} ${-Y + 260}"`; }).replace(/(<\/defs>)<rect[^>]*fill="#fff"\/>/, "$1").replace("<svg", '<svg preserveAspectRatio="xMidYMax meet"'); }
const url = (svg) => { let s = svg.slice(svg.indexOf("<svg")); if (!/^<svg[^>]*xmlns=/.test(s)) s = s.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"'); return URL.createObjectURL(new Blob([s], { type: "image/svg+xml" })); };

/** Forsiden i Projekt. ctx: { navn, meta, tal, skridt, rum, sider: [{ p, navn, linje, ikon }], skud(liste, w, h) → Promise<[href]>, gaa(p), klik(sel), vis() } */
export function projektForside(host, ctx) {
  const F = fordeling(ctx.rum), S = ctx.skridt, m2 = ctx.rum.reduce((n, r) => n + r.area, 0);
  host.innerHTML = `<section class="tvis-hero"><div class="tvis-bil" aria-hidden="true"></div><div class="tvis-htx"><h2>${esc(ctx.navn)}</h2><p>${esc(ctx.meta)}</p><div class="tvis-kn"><button type="button" class="btn" data-vis>Vis frem</button><button type="button" class="btn sub" data-til="3d">Åbn i 3D</button></div></div></section>
    <div class="nv-tal">${ctx.tal.map((t) => `<${t.til ? `button type="button" data-til="${t.til}"` : "div"} class="nv-t ${t.status || ""}"><small>${esc(t.navn)}</small><b>${esc(t.vaerdi)}</b>${t.under ? `<i>${esc(t.under)}</i>` : ""}</${t.til ? "button" : "div"}>`).join("")}</div>
    <div class="tvis-to"><section class="tvis-boks"><header>${ring([{ andel: S.procent / 100, farve: "#58c98b" }], `${S.procent} %`, "på plads", 84)}<div><h3>Næste skridt</h3><p>${S.procent === 100 ? "Alt er på plads." : "Tryk på en linje for at gøre det færdigt."}</p></div></header>
        <ul class="tvis-sk">${S.liste.map((x) => `<li><button type="button" class="${x.ok ? "ok" : ""}" ${x.til ? `data-til="${x.til}"` : `data-klik="${esc(x.klik)}"`}><i aria-hidden="true">${x.ok ? "✓" : ""}</i><span><b>${esc(x.navn)}</b><small>${esc(x.tekst)}</small></span></button></li>`).join("")}</ul></section>
      <section class="tvis-boks"><header><div><h3>Sådan er pladsen fordelt</h3><p>${ctx.rum.length} rum i alt</p></div></header><div class="tvis-ford">${ring(F, dk(m2), "m²")}<ul>${F.map((x) => `<li><i style="background:${x.farve}"></i><span>${esc(x.navn)}</span><b>${dk(x.m2)} m²</b></li>`).join("")}</ul></div>
        <button type="button" class="btn sub tvis-bred" data-til="rum">Se alle rum</button></section></div>
    <div class="tvis-sider">${ctx.sider.map((s) => `<button type="button" class="nv-rk" data-til="${s.p}">${s.ikon}<span><b>${esc(s.navn)}</b><small>${esc(s.linje)}</small></span></button>`).join("")}</div>`;
  host.querySelectorAll("[data-til]").forEach((b) => (b.onclick = () => ctx.gaa(b.dataset.til))); host.querySelectorAll("[data-klik]").forEach((b) => (b.onclick = () => ctx.klik(b.dataset.klik))); host.querySelector("[data-vis]").onclick = ctx.vis;
  const bil = host.querySelector(".tvis-bil"); ctx.skud([{ az: 0.82, el: 0.2, zoom: 0.84 }], 1500, 820).then(([h]) => { if (!h || !bil.isConnected) return; const im = new Image(); im.alt = ""; im.onload = () => { bil.replaceChildren(im); bil.classList.add("klar"); }; im.src = h; }).catch((e) => console.warn("forsidebillede", e));
}

/** Giver hvert stilkort i Design et billede af ens eget hus i den stil. lav(key) → SVG af facaden. */
export function stilkort(host, lav) {
  let lager = new Map(), noegle = "", ur = 0; const mal = async () => { ur = 0; const K = [...host.querySelectorAll(".ds-style:not(.tvis-stil)")]; if (!K.length || !host.clientWidth) return; const n = lav.noegle(); if (n !== noegle) { lager.forEach((u) => URL.revokeObjectURL(u)); lager = new Map(); noegle = n; }
    for (const b of K) { b.classList.add("tvis-stil"); const s = document.createElement("span"); s.className = "tvis-skb"; b.prepend(s); }
    for (const b of K) { const k = b.dataset.style, s = b.querySelector(".tvis-skb"); if (!lager.has(k)) { await new Promise((r) => setTimeout(r, 0)); if (!b.isConnected) return; try { lager.set(k, url(kunHuset(lav(k)))); } catch (e) { console.warn("stilkort", k, e); continue; } } const im = new Image(); im.alt = ""; im.src = lager.get(k); s.replaceChildren(im); } };
  const mo = new MutationObserver(() => { ur ||= setTimeout(mal, 0); }); mo.observe(host, { childList: true, subtree: true }); mal(); return () => mo.disconnect();
}

/**
 * Fremvisning i fuld skærm: strøg fra side til side, eller brug pilene.
 * ctx: { navn, meta, tal, rum, skud(liste, w, h), plan() → SVG, facader() → [SVG], download(navn, dataUrl) }
 */
export async function fremvis(ctx) {
  document.querySelector(".tvis-frem")?.remove(); const ov = document.createElement("div"); ov.className = "tvis-frem"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "Fremvisning"); ov.tabIndex = -1;
  ov.innerHTML = `<div class="tvis-spor"></div><button type="button" class="tvis-luk" aria-label="Luk fremvisningen">✕</button><div class="tvis-vent"><i></i><span>Gør fremvisningen klar</span></div>`; document.body.appendChild(ov); ov.focus({ preventScroll: true });
  const spor = ov.querySelector(".tvis-spor"), adr = []; let lukket = false; const luk = () => { lukket = true; ov.remove(); removeEventListener("keydown", tast, true); adr.forEach((u) => URL.revokeObjectURL(u)); if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); };
  const antal = () => spor.children.length, nr = () => Math.round(spor.scrollLeft / Math.max(1, spor.clientWidth)), hen = (i) => spor.scrollTo({ left: Math.max(0, Math.min(antal() - 1, i)) * spor.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const tast = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); luk(); } if (["ArrowRight", " ", "PageDown"].includes(e.key)) { e.preventDefault(); hen(nr() + 1); } if (["ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); hen(nr() - 1); } }; addEventListener("keydown", tast, true); ov.querySelector(".tvis-luk").onclick = luk;
  await new Promise((r) => setTimeout(r, 30)); const fv = Math.min(2, 1900 / Math.max(innerWidth, innerHeight)), w = Math.round(innerWidth * fv), h = Math.round(innerHeight * fv); let B = [];
  try { B = await ctx.skud([{ az: 0.82, el: 0.2, zoom: 0.98 }, { az: 0.95, el: 0.95, zoom: 1.02, tag: false, studio: true }, { az: -2.3, el: 0.24, zoom: 1 }], w, h); } catch (e) { console.warn("fremvisning", e); } if (lukket) return;
  const svg = (s) => { const u = url(s); adr.push(u); return u; }, L = [], prik = [], F = fordeling(ctx.rum), forsoeg = (f) => { try { return f(); } catch (e) { console.warn("fremvisning", e); return null; } };
  if (B[0]) L.push(["Forside", `<figure class="fuld"><img src="${B[0]}" alt="Huset set fra haven"></figure><div class="tvis-ft stor"><h2>${esc(ctx.navn)}</h2><p>${esc(ctx.meta)}</p></div>`, B[0]]);
  if (B[1]) L.push(["Kig ned i huset", `<figure class="fuld lys"><img src="${B[1]}" alt="Huset uden tag"></figure><div class="tvis-ft moerk"><h2>Indenfor</h2><p>Huset uden tag, i rigtige mål</p></div>`, B[1]]);
  const pl = forsoeg(ctx.plan); if (pl) L.push(["Plan", `<div class="tvis-pap"><img src="${svg(pl)}" alt="Plantegning"></div><div class="tvis-ft"><h2>Planen</h2><p>${ctx.rum.length} rum · ${dk(ctx.rum.reduce((n, r) => n + r.area, 0))} m²</p></div>`]);
  if (B[2]) L.push(["Bagsiden", `<figure class="fuld"><img src="${B[2]}" alt="Huset fra den anden side"></figure><div class="tvis-ft"><h2>Fra den anden side</h2></div>`, B[2]]);
  const fa = forsoeg(ctx.facader); if (fa?.length) L.push(["Facader", `<div class="tvis-fac">${fa.map((f) => `<span><img src="${svg(kunHuset(f))}" alt="Facade"></span>`).join("")}</div><div class="tvis-ft"><h2>Facaderne</h2><p>Syd, øst, nord og vest</p></div>`]);
  L.push(["Tal", `<div class="tvis-tal"><div>${ring(F, dk(ctx.rum.reduce((n, r) => n + r.area, 0)), "m²", 240)}</div><ul>${F.map((x) => `<li><i style="background:${x.farve}"></i><span>${esc(x.navn)}</span><b>${dk(x.m2)} m²</b></li>`).join("")}</ul><dl>${ctx.tal.filter((t) => t.frem !== false).map((t) => `<div><dt>${esc(t.navn)}</dt><dd>${esc(t.vaerdi)}</dd></div>`).join("")}</dl></div><div class="tvis-ft"><h2>Huset i tal</h2></div>`]);
  spor.innerHTML = L.map(([n, x]) => `<section class="tvis-side" aria-label="${esc(n)}">${x}</section>`).join(""); ov.querySelector(".tvis-vent").remove();
  const bj = document.createElement("div"); bj.className = "tvis-bj"; bj.innerHTML = `<button type="button" data-f="-1" aria-label="Forrige">‹</button><span>${L.map(([n], i) => `<button type="button" data-n="${i}" aria-label="${esc(n)}"><i></i></button>`).join("")}</span><button type="button" data-f="1" aria-label="Næste">›</button><button type="button" data-gem>Gem billedet</button>`; ov.appendChild(bj); prik.push(...bj.querySelectorAll("[data-n]"));
  const gem = bj.querySelector("[data-gem]"), mal = () => { const i = nr(); prik.forEach((p, k) => p.toggleAttribute("aria-current", k === i)); gem.hidden = !L[i]?.[2]; spor.children[i]?.classList.add("set"); }; spor.addEventListener("scroll", mal, { passive: true }); mal();
  bj.onclick = (e) => { const f = e.target.closest("[data-f]"), n = e.target.closest("[data-n]"); if (f) hen(nr() + +f.dataset.f); if (n) hen(+n.dataset.n); }; gem.onclick = () => ctx.download(`${ctx.navn}-${L[nr()][0]}.jpg`.replace(/[^\p{L}\d.-]+/gu, "-"), L[nr()][2]);
  let nu = 0; const ro = new ResizeObserver(() => { spor.scrollLeft = nu * spor.clientWidth; }); spor.addEventListener("scrollend", () => (nu = nr())); ro.observe(spor);
}
