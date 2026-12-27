// Tegning → "Fra adresse": skriv adressen, se luftfotoet, lad Jarvis finde bygningerne – eller vælg dem selv. En løs markering rettes
// ind efter taget (luft-snap.js). Bagefter vælger man: tegn huset, tegn selv på grunden, eller læg grunden om den tegning, man har.
import { esc, toast } from "./core.js";
import { edgeMap, snapMark, snapTap, fitRing, nudgeRing, moveCorner, moveSide, inRing, ringArea, ringMid } from "./luft-snap.js";
import { TYPER, autoValg, kortBygninger, udsnit, maal, m2 } from "./luft-model.js";
import { glemFotos, pixels, uskarpt } from "./luft-foto.js";
import { flytEget, laegMidt, samlFoto, zoomEget } from "./luft-eget.js";

const dk = (v, n = 0) => Number(v).toLocaleString("da-DK", { maximumFractionDigits: n, minimumFractionDigits: n });
const FARVE = { Hus: "#38c6f4", Garage: "#ffb347", Carport: "#ffb347", Anneks: "#c792ea", Drivhus: "#7bd88f" }, farve = (t) => FARVE[t] || "#ffd866";

/**
 * Åbn skærmen. deps: api, autoHouse(d) (Jarvis' egen husmåling), trace(d) (AI, kun hvis målingen ikke finder huset),
 * adresse, harTegning, vis {ark, foto}, onDone({ slags: "hus"|"grund"|"om", d, valgte, grund, foto, air, vis }) → tekst eller kaster.
 */
export function openLuft({ api, autoHouse, trace = null, adresse = "", harTegning = false, objekt = "", vis = {}, onDone }) {
  document.getElementById("luftOv")?.remove();
  const el = document.createElement("div"); el.id = "luftOv"; el.className = "lf"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Tegn fra adresse og luftfoto");
  el.innerHTML = `<header class="lf-top"><button type="button" class="lf-ib" data-a="luk" aria-label="Luk">✕</button>
      <form class="lf-adr" id="lfForm" autocomplete="off"><input id="lfAdr" type="text" enterkeyhint="search" placeholder="Skriv adressen, fx Skovvej 4, 8800 Viborg" aria-label="Adresse" value="${esc(adresse)}"><button type="submit" class="lf-go">Find</button></form></header>
    <div class="lf-stage" id="lfStage"><div class="lf-tom" id="lfTom"><b>Tegn fra en adresse</b><span>Skriv adressen øverst. Så henter Jarvis luftfotoet, og du kan pege huset ud – eller lade Jarvis finde det.</span></div>
      <div class="lf-world" id="lfWorld" hidden><img id="lfImg" alt="Luftfoto af grunden" draggable="false"><svg id="lfSvg" aria-hidden="true"></svg></div>
      <div class="lf-zoom" id="lfZoom" hidden><button type="button" data-z="in" aria-label="Zoom ind">＋</button><button type="button" data-z="ud" aria-label="Zoom ud">－</button><button type="button" data-z="alt" aria-label="Vis hele fotoet">⤢</button><button type="button" data-a="fortryd" aria-label="Fortryd">↶</button></div>
      <div class="lf-kilde" id="lfKilde"></div><div class="lf-vent" id="lfVent" hidden><i></i><span></span></div></div>
    <footer class="lf-panel" id="lfPanel" hidden><div class="lf-skarp" id="lfSkarp" hidden></div>
      <div class="lf-seg" role="tablist" aria-label="Hvordan skal bygningerne findes?"><button type="button" role="tab" data-m="auto">✨ Find selv</button><button type="button" role="tab" data-m="vaelg">☝️ Jeg vælger</button><button type="button" role="tab" data-m="grund">▱ Grunden</button></div>
      <p class="lf-hint" id="lfHint" aria-live="polite"></p><div class="lf-list" id="lfList"></div><div class="lf-valgt" id="lfValgt"></div>
      <div class="lf-sw"><button type="button" role="switch" data-sw="ark"><i></i><span>Tegn på grunden<small>Arket er grunden – ikke uendeligt</small></span></button><button type="button" role="switch" data-sw="foto"><i></i><span>Luftfoto under tegningen<small>Kan slås til og fra under Lag</small></span></button></div>
      <div class="lf-acts"><button type="button" class="lf-btn pri" data-go="hus">Tegn huset</button><button type="button" class="lf-btn" data-go="grund">Tom tegning på grunden</button>${harTegning ? `<button type="button" class="lf-btn" data-go="om">${objekt ? `Stil ${objekt.toLowerCase()} ved huset` : "Læg grunden om min tegning"}</button>` : ""}</div></footer>`;
  document.body.appendChild(el);
  const $ = (s) => el.querySelector(s), stage = $("#lfStage"), world = $("#lfWorld"), svg = $("#lfSvg");
  const V = { ark: vis.ark !== false, foto: vis.foto !== false };
  let d = null, air = null, foto = null, img = null, S = 768, mpp = 0.1, mode = "auto", valgte = [], grund = null, grundKilde = "", sel = -1, hist = [], kort = [], opgave = 0, hint = "", kladde = null;
  let base = 300, zoom = 1, pan = [0, 0], drag = null, boks = null, travl = false;
  const tilPx = ([X, Y]) => [(X - air.bbox[0]) / mpp, (air.bbox[3] - Y) / mpp], tilUtm = ([x, y]) => [Math.round((air.bbox[0] + x * mpp) * 100) / 100, Math.round((air.bbox[3] - y * mpp) * 100) / 100];
  const vent = (t) => { $("#lfVent").hidden = !t; if (t) $("#lfVent span").textContent = t; };
  const husk = () => { hist.push(JSON.stringify({ valgte, grund, grundKilde, kladde })); if (hist.length > 40) hist.shift(); };
  const luk = () => { opgave++; removeEventListener("keydown", tast); ro?.disconnect(); el.remove(); };

  // ---------- visning ----------
  const kk = () => S / base / zoom;   // billedpixels pr. skærmpixel
  const stil = () => { world.style.width = world.style.height = base + "px"; world.style.transform = `translate(${pan[0]}px, ${pan[1]}px) scale(${zoom})`; tegn(); };
  const helt = () => { const w = stage.clientWidth, h = stage.clientHeight; base = Math.max(120, Math.min(w, h)); zoom = 1; pan = [(w - base) / 2, (h - base) / 2]; stil(); };
  const tilBillede = (cx, cy) => { const r = stage.getBoundingClientRect(); return [((cx - r.left - pan[0]) / zoom) * (S / base), ((cy - r.top - pan[1]) / zoom) * (S / base)]; };
  const zoomVed = (f, cx, cy) => { const r = stage.getBoundingClientRect(), x = cx - r.left, y = cy - r.top, nz = Math.max(0.7, Math.min(14, zoom * f)); pan = [x - ((x - pan[0]) * nz) / zoom, y - ((y - pan[1]) * nz) / zoom]; zoom = nz; stil(); };
  // Zoom, så punkterne fylder det meste af skærmen
  const visPkt = (pts, fyld = 0.62) => { if (!pts.length) return helt(); helt(); const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), w = stage.clientWidth, h = stage.clientHeight, k = base / S, bw = Math.max(20, (Math.max(...xs) - Math.min(...xs)) * k), bh = Math.max(20, (Math.max(...ys) - Math.min(...ys)) * k); zoom = Math.max(1, Math.min(6, Math.min((w * fyld) / bw, (h * fyld) / bh))); const cx = ((Math.max(...xs) + Math.min(...xs)) / 2) * k, cy = ((Math.max(...ys) + Math.min(...ys)) / 2) * k; pan = [w / 2 - cx * zoom, h / 2 - cy * zoom]; stil(); };
  const P = (r) => r.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ");
  function tegn() {
    if (!air) return; const k = kk(); let h = "";
    const g = kladde ? kladde.map(tilPx) : grund ? grund.map(tilPx) : null;
    if (g?.length) { h += kladde ? `<polyline class="lf-grund" points="${P(g)}" stroke-width="${2.4 * k}"/>` : `<polygon class="lf-grund" points="${P(g)}" stroke-width="${2.4 * k}" stroke-dasharray="${9 * k} ${6 * k}"/>`; if (mode === "grund") g.forEach((p, i) => { h += `<circle class="lf-pt${kladde && i === 0 ? " foerst" : ""}" cx="${p[0]}" cy="${p[1]}" r="${(kladde && i === 0 ? 10 : 7) * k}" stroke-width="${2 * k}"/>`; }); }
    if (mode === "vaelg") for (const b of kort) if (!valgte.some((v) => v.ring === b.ring || nær(v.ring, b.ring))) h += `<polygon class="lf-kort" points="${P(b.ring.map(tilPx))}" stroke-width="${1.6 * k}" stroke-dasharray="${5 * k} ${4 * k}"/>`;
    valgte.forEach((v, i) => { const r = v.ring.map(tilPx), c = ringMid(r), on = i === sel, f = farve(v.type); h += `<polygon class="lf-byg${on ? " on" : ""}" points="${P(r)}" style="--f:${f}" stroke-width="${(on ? 3 : 2.2) * k}"/>`;
      h += `<g transform="translate(${c[0]} ${c[1]}) scale(${k})"><rect x="-34" y="-19" width="68" height="38" rx="9" class="lf-lab"/><text y="-3" class="lf-t1">${esc(v.type)}</text><text y="12" class="lf-t2">${dk(m2(v.ring))} m²</text></g>`; });
    if (sel >= 0 && valgte[sel] && mode !== "grund") { const r = valgte[sel].ring.map(tilPx); r.forEach((a, i) => { const b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L / k > 46) { let ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI; h += `<rect class="lf-side" x="${-11 * k}" y="${-4 * k}" width="${22 * k}" height="${8 * k}" rx="${4 * k}" transform="translate(${(a[0] + b[0]) / 2} ${(a[1] + b[1]) / 2}) rotate(${ang})"/>`; } }); r.forEach((p) => { h += `<circle class="lf-pt" cx="${p[0]}" cy="${p[1]}" r="${8 * k}" stroke-width="${2.4 * k}"/>`; }); }
    if (boks) h += `<rect class="lf-boks" x="${Math.min(boks[0][0], boks[1][0])}" y="${Math.min(boks[0][1], boks[1][1])}" width="${Math.abs(boks[1][0] - boks[0][0])}" height="${Math.abs(boks[1][1] - boks[0][1])}" stroke-width="${2 * k}" stroke-dasharray="${7 * k} ${5 * k}"/>`;
    svg.setAttribute("viewBox", `0 0 ${S} ${S}`); svg.innerHTML = h;
  }
  const nær = (a, b) => { const p = ringMid(a), q = ringMid(b); return Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.5 && Math.abs(ringArea(a) - ringArea(b)) < 0.25 * ringArea(b); };
  const HINT = { auto: "Jarvis finder huset og bygningerne på grunden. Tryk på en bygning for at rette den.", vaelg: "Tryk på et tag – eller træk en kasse om bygningen, så retter Jarvis den ind. Vælg gerne flere. To fingre zoomer.", grund: "" };
  // Kun reservefotoet: sig hvorfor, og tag imod nøglen her. grund: mangler | afvist | fejl
  let noegleAaben = false, egetAaben = false, O = null;   // O: ens eget billede, mens det lægges på plads
  function skarpt() {
    const boks = $("#lfSkarp"), g = air?.grund || (d?.noegle === false ? "mangler" : "fejl"); boks.hidden = !uskarpt(air); if (boks.hidden) { boks.innerHTML = ""; return; }
    const T = { mangler: ["Fotoet er uskarpt: kun satellit", "Statens luftfoto (GeoDanmark) er langt skarpere og gratis, men kræver en nøgle."], afvist: ["Nøglen til det skarpe foto blev afvist", "En ny nøgle virker først efter ca. 15 minutter. Ellers er den forkert eller udløbet."], fejl: ["Fotoet er uskarpt: kun satellit", "Statens skarpe luftfoto svarede ikke. Prøv igen om lidt."] }[g] || [];
    if (O) { boks.innerHTML = `<b>Læg billedet oven på fotoet</b><small>Én finger flytter, to fingre gør det større eller mindre. Sigt efter huse og veje, der ligger langt fra hinanden, så passer målene bedst.</small><label class="lf-gennem">Se igennem<input type="range" id="lfGennem" min="15" max="100" value="${Math.round(O.op * 100)}"></label><div class="lf-skarpvalg"><button type="button" class="lf-btn" data-sk="fortryd">Fortryd</button><button type="button" class="lf-btn pri" id="lfPasser" data-sk="passer">Det passer</button></div>`; return; }
    const vej = `<div class="lf-skarpvalg">${g === "fejl" ? "" : `<button type="button" class="lf-chip${noegleAaben ? " gul" : ""}" data-sk="aabn" aria-expanded="${noegleAaben}">${g === "mangler" ? "Gratis nøgle" : "Ny nøgle"}</button>`}<button type="button" class="lf-chip${egetAaben ? " gul" : ""}" data-sk="eget" aria-expanded="${egetAaben}">Uden nøgle</button>${g === "mangler" ? "" : `<button type="button" class="lf-chip" data-sk="igen">Prøv igen</button>`}</div>`;
    const egetTrin = `<ol><li>Åbn et kort med skarpe luftfotos, fx <a href="https://kortviseren.dk/side/ortokort.html" target="_blank" rel="noopener">kortviseren.dk</a> eller din kommunes kort. Nord skal være op.</li><li>Find huset, og tag et skærmbillede. Skær gerne menuerne væk.</li><li>Vælg billedet her, og læg det oven på fotoet:</li></ol><label class="lf-btn pri lf-vaelg" id="lfEget">Vælg skærmbillede<input type="file" accept="image/*" id="lfEgetFil"></label>`;
    if (air.arkiv && g !== "afvist") T[1] = `Jarvis fandt selv en skarpere årgang fra ${esc(String(air.arkiv).slice(0, 4))}. Er huset bygget om siden, ses det ikke. Endnu skarpere kræver en gratis nøgle.`, T[0] = "Fotoet er den skarpeste åbne årgang";
    boks.innerHTML = `<div class="lf-skarptop"><span><b>${T[0]}</b><small>${T[1]}</small></span></div>${vej}
      ${egetAaben ? egetTrin : ""}${noegleAaben && g !== "fejl" ? `<ol><li>Åbn <a href="https://datafordeler.dk" target="_blank" rel="noopener">datafordeler.dk</a>, gå til Datafordeler Administration, og log ind med MitID (privat er nok).</li><li>Opret et IT-system. Tryk <b>Opret</b> under API-Keys, og kopiér nøglen. Den vises kun én gang.</li><li>Sæt den ind her:</li></ol><form id="lfNoegle" autocomplete="off"><input id="lfNoegleInd" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Nøglen fra Datafordeleren" aria-label="Nøglen fra Datafordeleren"><button type="submit" class="lf-btn pri">Gem og hent</button></form>` : ""}`;
  }
  const egetBillede = () => world.querySelector(".lf-eget"), visEget = () => { const i = egetBillede(); if (!i || !O) return; const p = (v) => (v / S) * 100 + "%"; i.style.left = p(O.x); i.style.top = p(O.y); i.style.width = p(O.w * O.k); i.style.height = p(O.h * O.k); i.style.opacity = O.op; };
  const egetVaek = () => { const i = egetBillede(); if (i) { URL.revokeObjectURL(i.src); i.remove(); } O = null; world.classList.remove("laegger"); };
  async function egetValgt(fil) {
    if (!fil || !air) return; egetVaek(); const i = new Image(); i.className = "lf-eget"; i.alt = "Dit eget billede"; i.draggable = false; i.src = URL.createObjectURL(fil);
    try { await i.decode(); } catch { URL.revokeObjectURL(i.src); return toast("Billedet kunne ikke læses. Prøv et almindeligt skærmbillede."); }
    const r = stage.getBoundingClientRect(), a = tilBillede(r.left, r.top), b = tilBillede(r.right, r.bottom), w = i.naturalWidth, h = i.naturalHeight, bred = Math.min(b[0] - a[0], ((b[1] - a[1]) * w) / h) * 0.9;
    O = { ...laegMidt(w, h, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], bred), op: 0.6 }; egetAaben = noegleAaben = false; $("#lfImg").after(i); world.classList.add("laegger"); visEget(); skarpt();
  }
  async function egetPasser() {
    let na; try { na = samlFoto($("#lfImg"), egetBillede(), O, air, S); } catch (e) { console.warn("eget foto:", e); return toast("Billedet kunne ikke lægges på."); }
    egetVaek(); travl = true; try { await saetFoto(na, foto); } finally { travl = false; }
    d._air = na; husk(); valgte = []; sel = -1; $("#lfKilde").textContent = na.kilde; skarpt(); await saetMode("auto");
  }
  async function gemNoegle() {
    const v = $("#lfNoegleInd").value.trim(), knap = $("#lfNoegle button"); if (v.length < 12 || /\s/.test(v)) return toast("Det ligner ikke en hel nøgle. Kopiér den igen.");
    knap.disabled = true;
    try { await api("/api/secrets", { method: "PUT", body: { name: "datafordeler_api_key", value: v } }); } catch (e) { knap.disabled = false; return toast(e.status === 403 ? "Kun ejeren af Jarvis kan gemme nøglen." : "⚠️ Nøglen blev ikke gemt: " + (e.message || e)); }
    noegleAaben = egetAaben = false; await glemFotos(); await hentAdresse($("#lfAdr").value.trim()); if (!uskarpt(air)) toast("✓ Nøglen virker. Fotoet er nu statens skarpe luftfoto.");
  }
  function panel() {
    el.querySelectorAll("[data-m]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.m === mode)));
    const kendt = grund?.length > 2, gh = kladde ? (kladde.length < 3 ? `Tryk på grundens hjørner ét for ét (${kladde.length} sat).` : "Tryk på det første hjørne eller “Luk grunden”, når du er rundt.") : kendt ? `${grundKilde === "matrikel" ? "Skellet er hentet fra matriklen" : "Grunden, som du har tegnet"}: ${dk(m2(grund))} m². Træk i hjørnerne for at rette.` : "Skellet kunne ikke hentes. Tegn grunden selv: tryk på hjørnerne på fotoet.";
    $("#lfHint").textContent = hint || (mode === "grund" ? gh : HINT[mode]);
    $("#lfList").innerHTML = mode === "grund" ? `${kladde ? `<button type="button" class="lf-chip" data-g="luk"${kladde.length < 3 ? " disabled" : ""}>✓ Luk grunden</button><button type="button" class="lf-chip" data-g="stop">Afbryd</button>` : `<button type="button" class="lf-chip" data-g="ny">${kendt ? "Tegn grunden forfra" : "✎ Tegn grunden"}</button>${kendt ? `<button type="button" class="lf-chip" data-g="fjern">Uden grund</button>` : d?.matrikel?.omrids?.length > 2 ? `<button type="button" class="lf-chip" data-g="kort">Brug matriklens skel</button>` : ""}`}`
      : valgte.map((v, i) => `<button type="button" class="lf-chip${i === sel ? " on" : ""}" data-i="${i}" style="--f:${farve(v.type)}"><i></i>${esc(v.type)} · ${dk(m2(v.ring))} m²</button>`).join("") || `<span class="lf-ingen">Ingen bygninger valgt endnu</span>`;
    const v = mode !== "grund" && valgte[sel]; $("#lfValgt").innerHTML = v ? `<label>Er <select data-type aria-label="Bygningens type">${TYPER.map((t) => `<option${t === v.type ? " selected" : ""}>${t}</option>`).join("")}</select></label><span class="lf-maal">${esc(maal(v.ring))}</span><button type="button" class="lf-chip" data-r="ret">⌖ Ret ind</button><button type="button" class="lf-chip fare" data-r="fjern">Fjern</button>` : "";
    for (const s of el.querySelectorAll("[data-sw]")) { const kan = s.dataset.sw === "foto" || kendt; s.setAttribute("aria-checked", String(V[s.dataset.sw] && kan)); s.disabled = !kan; if (s.dataset.sw === "ark") s.querySelector("small").textContent = kan ? "Arket er grunden – ikke uendeligt" : "Tegn grunden først"; }
    const hus = valgte.some((x) => x.type === "Hus"); $('[data-go="hus"]').disabled = !hus || travl; $('[data-go="grund"]').disabled = !(kendt || valgte.length) || travl; const om = $('[data-go="om"]'); if (om) om.disabled = !(hus && (objekt || kendt || valgte.length > 1)) || travl;
    $('[data-a="fortryd"]').disabled = !hist.length;
  }
  const alt = () => { tegn(); panel(); };

  // ---------- hent ----------
  async function hentAdresse(a) {
    egetVaek(); const n = ++opgave; travl = true; vent("Finder adressen og kortet …"); $(".lf-go").disabled = true;
    try {
      const nd = await api(`/api/property/dossier?adresse=${encodeURIComponent(a)}`, { timeoutMs: 60000 }); if (n !== opgave) return; if (!nd?.adresse?.x) throw new Error("Adressen blev fundet, men uden en placering på kortet");
      vent("Henter luftfotoet …"); const u = udsnit(nd), na = await api(`/api/property/luftfoto?x=${u.x}&y=${u.y}&r=${u.r}&size=${pixels(u.r)}`, { timeoutMs: 40000 }); if (n !== opgave) return; if (!na?.bbox || !na.data) throw new Error("Luftfotoet kunne ikke hentes");
      await saetFoto(na, u); d = nd; d._air = na; valgte = []; sel = -1; hist = []; hint = ""; kladde = null; grund = d.matrikel?.omrids?.length > 2 ? d.matrikel.omrids.map((p) => [...p]) : null; grundKilde = grund ? "matrikel" : ""; kort = kortBygninger(d);
      $("#lfTom").hidden = true; world.hidden = $("#lfZoom").hidden = $("#lfPanel").hidden = false; $("#lfKilde").textContent = na.kilde || ""; skarpt(); $("#lfAdr").value = d.adresse.adresse || a; $("#lfAdr").blur();
      await new Promise((ok) => requestAnimationFrame(ok)); visPkt(grund ? grund.map(tilPx) : [tilPx([d.adresse.x - 18, d.adresse.y - 18]), tilPx([d.adresse.x + 18, d.adresse.y + 18])], 0.86); travl = false; $(".lf-go").disabled = false; await saetMode("auto");
    } catch (e) { if (n === opgave) { $("#lfTom").hidden = !!air; const t = "⚠️ " + (e.message || e); if (air) toast(t); else $("#lfTom").innerHTML = `<b>Det lykkedes ikke</b><span>${esc(t)}</span>`; } }
    finally { if (n === opgave) { travl = false; vent(""); $(".lf-go").disabled = false; if (air) alt(); } }
  }
  async function saetFoto(na, u) {
    const im = $("#lfImg"); await new Promise((ok, no) => { im.onload = ok; im.onerror = () => no(new Error("Luftfotoet kunne ikke vises")); im.src = na.data; });
    air = na; foto = u; S = na.size || im.naturalWidth || 768; mpp = (na.bbox[2] - na.bbox[0]) / S;
    const c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(im, 0, 0, S, S); const data = g.getImageData(0, 0, S, S).data; img = { data, S, E: edgeMap(data, S) };
  }
  async function findSelv() {
    const n = ++opgave; travl = true; hint = ""; panel(); vent("Finder huset på luftfotoet …");
    try {
      const t = { ...d, omrids_manuelt: null, omrids_kilde: null };
      try { await autoHouse(t); } catch (e) { console.warn("find hus:", e); }
      if (n !== opgave) return; let v = autoValg(t);
      if (!v.some((x) => x.type === "Hus") && trace) { vent("Ser nærmere på fotoet …"); try { const q = { ...t }; await trace(q); if (n !== opgave) return; v = autoValg(q); if (v[0]) v[0].kilde = "ai"; } catch (e) { console.warn("AI-omrids:", e); } }
      if (n !== opgave) return; if (v.length) { husk(); valgte = v; sel = v.findIndex((x) => x.type === "Hus"); visPkt([...valgte.flatMap((x) => x.ring)].map(tilPx), 0.66); }
      const h = v.find((x) => x.type === "Hus"); hint = h ? `Fundet: ${v.map((x) => x.type.toLowerCase()).join(", ")}. ${{ kort: "Husets form er kortets bygningsomrids.", foto: "Husets form er målt på luftfotoet.", ai: "Husets form er tegnet af AI – tjek den." }[h.kilde] || ""} Passer det ikke, så træk i kanterne eller brug “Jeg vælger”.` : "Jarvis kunne ikke finde huset sikkert. Skift til “Jeg vælger”, og tryk på taget.";
    } finally { if (n === opgave) { travl = false; vent(""); alt(); } }
  }
  async function saetMode(m) { const ny = m !== mode; mode = m; hint = ""; if (m !== "grund") kladde = null; if (m === "grund") sel = -1; alt(); if (m === "auto" && (!valgte.length || !ny)) await findSelv(); if (m === "grund" && !grund && !kladde) { kladde = []; visPkt([tilPx([d.adresse.x - 24, d.adresse.y - 24]), tilPx([d.adresse.x + 24, d.adresse.y + 24])], 0.95); alt(); } }

  // ---------- vælg ----------
  const tilfoej = (ring, type, kilde) => { husk(); valgte.push({ ring, type: type || (valgte.some((v) => v.type === "Hus") ? gaet(ring) : "Hus"), kilde }); sel = valgte.length - 1; };
  const gaet = (ring) => { const a = ringArea(ring); return a < 12 ? "Skur" : a < 22 ? "Udhus" : a <= 48 ? "Garage" : "Anneks"; };
  function tryk(p) {
    const u = tilUtm(p); hint = "";
    if (mode === "grund") { if (!kladde) return; if (kladde.length > 2 && Math.hypot(...tilPx(kladde[0]).map((v, i) => v - p[i])) < 22 * kk()) return lukGrund(); husk(); kladde.push(u); return alt(); }
    const i = valgte.findIndex((v) => inRing(u, v.ring)); if (i >= 0) { sel = i === sel ? -1 : i; return alt(); }
    if (mode !== "vaelg") { sel = -1; return alt(); }
    const k = kort.find((b) => inRing(u, b.ring)); if (k) { tilfoej(k.ring.map((q) => [...q]), k.type !== "Hus" || !valgte.some((v) => v.type === "Hus") ? k.type : "", "kort"); hint = "Bygningen er taget fra kortet. Ligger den skævt for taget, så tryk “Ret ind”."; return alt(); }
    arbejd("Finder taget …", () => { const r = snapTap(img, mpp, p); if (r) { tilfoej(r.ring.map(tilUtm), "", "foto"); hint = "Rettet ind efter taget. Træk i hjørner og sider, hvis noget er skævt."; } else hint = "Jeg kunne ikke se en tydelig bygning dér. Træk en kasse om den i stedet."; });
  }
  function marker(a, b) {
    const box = [[Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.max(a[1], b[1])], [Math.min(a[0], b[0]), Math.max(a[1], b[1])]];
    if (ringArea(box) * mpp * mpp < 4) return alt();
    // Kender kortet bygninger inde i kassen, tages de – også flere på én gang
    const ub = box.map(tilUtm), inde = kort.filter((k) => inRing(ringMid(k.ring), ub) && !valgte.some((v) => nær(v.ring, k.ring)));
    if (inde.length) { husk(); for (const k of inde) valgte.push({ ring: k.ring.map((q) => [...q]), type: k.type === "Hus" && valgte.some((v) => v.type === "Hus") ? gaet(k.ring) : k.type, kilde: "kort" }); if (!valgte.some((v) => v.type === "Hus")) { const st = valgte.slice(-inde.length).sort((p, q) => ringArea(q.ring) - ringArea(p.ring))[0]; if (ringArea(st.ring) > 45) st.type = "Hus"; } sel = valgte.length - 1; hint = inde.length > 1 ? `${inde.length} bygninger er valgt.` : "Bygningen er taget fra kortet. Ligger den skævt for taget, så tryk “Ret ind”."; return alt(); }
    arbejd("Retter markeringen ind …", () => { const r = snapMark(img, mpp, box); tilfoej(r.ring.map(tilUtm), "", r.rettet ? "foto" : "hånd"); hint = r.rettet ? "Markeringen er rettet ind efter taget. Træk i hjørner og sider, hvis noget er skævt." : "Taget kan ikke ses tydeligt her, så markeringen står, som du satte den. Træk i hjørnerne."; });
  }
  const arbejd = (t, fn) => { vent(t); setTimeout(() => { try { fn(); } catch (e) { console.warn(e); hint = "Det lykkedes ikke – prøv at trække en kasse om bygningen."; } vent(""); alt(); }, 30); };
  const lukGrund = () => { husk(); grund = kladde; grundKilde = "tegnet"; kladde = null; hint = ""; V.ark = true; alt(); };

  // ---------- fingre og mus ----------
  const ptrs = new Map(); let knib = null;
  const greb = (e) => { const k = kk(), p = tilBillede(e.clientX, e.clientY), R = (e.pointerType === "mouse" ? 13 : 24) * k;
    if (mode === "grund") { const g = kladde || grund; if (!g) return null; let b = -1, bd = R; g.map(tilPx).forEach((q, i) => { const a = Math.hypot(q[0] - p[0], q[1] - p[1]); if (a < bd) { bd = a; b = i; } }); return b >= 0 && !(kladde && b === 0) ? { t: "gpt", i: b } : null; }
    const v = valgte[sel]; if (!v) return null; const r = v.ring.map(tilPx); let b = -1, bd = R; r.forEach((q, i) => { const a = Math.hypot(q[0] - p[0], q[1] - p[1]); if (a < bd) { bd = a; b = i; } }); if (b >= 0) return { t: "hj", i: b };
    r.forEach((q, i) => { const z = r[(i + 1) % r.length]; if (Math.hypot(z[0] - q[0], z[1] - q[1]) / k <= 46) return; const a = Math.hypot((q[0] + z[0]) / 2 - p[0], (q[1] + z[1]) / 2 - p[1]); if (a < bd) { bd = a; b = i; } }); if (b >= 0) return { t: "side", i: b };
    return inRing(p, r) ? { t: "flyt" } : null; };
  stage.addEventListener("pointerdown", (e) => {
    if (!air || travl || e.target.closest(".lf-zoom")) return; try { stage.setPointerCapture(e.pointerId); } catch {} ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (O) return;
    if (ptrs.size === 2) { if (drag?.foer) { valgte = drag.foer.valgte; grund = drag.foer.grund; } drag = null; boks = null; const [a, b] = [...ptrs.values()]; knib = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: zoom, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; return tegn(); }
    if (ptrs.size > 1) return; const g = greb(e), p = tilBillede(e.clientX, e.clientY), panor = e.button === 1 || e.button === 2 || e.shiftKey || mode !== "vaelg";
    drag = { p, at: [e.clientX, e.clientY], moved: false, ...(g || { t: panor ? "pan" : "boks" }), pan0: [...pan], ring0: valgte[sel]?.ring.map(tilPx) || null };
  });
  stage.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId)) return; const foer = O && [...ptrs.values()].map((p) => tilBillede(...p)); ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (O) { // eget billede: flyt med en finger, størrelse med to
      const nu = [...ptrs.values()].map((p) => tilBillede(...p)), m = (l) => (l.length > 1 ? [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2] : l[0]), a = m(foer), b = m(nu), L = (l) => Math.hypot(l[0][0] - l[1][0], l[0][1] - l[1][1]), op = O.op;
      O = flytEget(O, b[0] - a[0], b[1] - a[1]); if (nu.length > 1) O = zoomEget(O, L(nu) / Math.max(1, L(foer)), b, S); O.op = op; return visEget();
    }
    if (knib && ptrs.size === 2) { const [a, b] = [...ptrs.values()], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; pan = [pan[0] + m[0] - knib.m[0], pan[1] + m[1] - knib.m[1]]; knib.m = m; return zoomVed((knib.z * Math.hypot(a[0] - b[0], a[1] - b[1])) / Math.max(10, knib.d) / zoom, m[0], m[1]); }
    if (!drag) return; if (!drag.moved && Math.hypot(e.clientX - drag.at[0], e.clientY - drag.at[1]) < 6) return;
    if (!drag.moved) { drag.moved = true; if (!["pan", "boks"].includes(drag.t)) { husk(); drag.foer = { valgte: JSON.parse(JSON.stringify(valgte)), grund: grund && JSON.parse(JSON.stringify(grund)) }; } }
    const p = tilBillede(e.clientX, e.clientY), dx = p[0] - drag.p[0], dy = p[1] - drag.p[1];
    if (drag.t === "pan") { pan = [drag.pan0[0] + e.clientX - drag.at[0], drag.pan0[1] + e.clientY - drag.at[1]]; return stil(); }
    if (drag.t === "boks") { boks = [drag.p, p]; return tegn(); }
    if (drag.t === "gpt") { (kladde || grund)[drag.i] = tilUtm(p); grundKilde = "tegnet"; return tegn(); }
    const r = drag.t === "hj" ? moveCorner(drag.ring0, drag.i, [drag.ring0[drag.i][0] + dx, drag.ring0[drag.i][1] + dy]) : drag.t === "side" ? moveSide(drag.ring0, drag.i, dx, dy) : drag.ring0.map((q) => [q[0] + dx, q[1] + dy]);
    valgte[sel] = { ...valgte[sel], ring: r.map(tilUtm), kilde: "hånd" }; tegn();
  });
  const slip = (e) => {
    if (!ptrs.delete(e.pointerId) || O) return; if (knib) { if (ptrs.size < 2) { knib = null; drag = null; } return; }
    const g = drag; drag = null; if (!g || e.type === "pointercancel") { boks = null; return tegn(); }
    if (!g.moved) return tryk(g.p);
    if (g.t === "boks" && boks) { const [a, b] = boks; boks = null; return marker(a, b); }
    // Slipper man en side eller et hjørne tæt på tagets kant, klikker den det sidste stykke på plads
    if (["hj", "side"].includes(g.t) && valgte[sel]) { const r = valgte[sel].ring.map(tilPx), n = r.length, kun = g.t === "side" ? [g.i] : [(g.i - 1 + n) % n, g.i]; valgte[sel].ring = nudgeRing(img.E, r, Math.max(2, 0.6 / mpp), kun).map(tilUtm); }
    alt();
  };
  stage.addEventListener("pointerup", slip); stage.addEventListener("pointercancel", slip); stage.addEventListener("contextmenu", (e) => e.preventDefault());
  stage.addEventListener("wheel", (e) => { if (!air) return; e.preventDefault(); if (O) { O = zoomEget(O, Math.exp(-e.deltaY * 0.0008), tilBillede(e.clientX, e.clientY), S); return visEget(); } zoomVed(Math.exp(-e.deltaY * 0.0016), e.clientX, e.clientY); }, { passive: false });
  const tast = (e) => { if (e.key === "Escape") luk(); else if ((e.ctrlKey || e.metaKey) && e.key === "z" && document.activeElement?.tagName !== "INPUT") { e.preventDefault(); fortryd(); } else if ((e.key === "Delete" || e.key === "Backspace") && sel >= 0 && !/INPUT|SELECT/.test(document.activeElement?.tagName || "")) { husk(); valgte.splice(sel, 1); sel = -1; alt(); } };
  addEventListener("keydown", tast);
  const fortryd = () => { const h = hist.pop(); if (!h) return; ({ valgte, grund, grundKilde, kladde } = JSON.parse(h)); sel = -1; hint = ""; alt(); };

  // ---------- knapper ----------
  el.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b || b.disabled) return; const q = b.dataset;
    if (q.a === "luk") return luk(); if (q.a === "fortryd") return fortryd();
    if (q.z) { const r = stage.getBoundingClientRect(); return q.z === "alt" ? helt() : zoomVed(q.z === "in" ? 1.5 : 1 / 1.5, r.left + r.width / 2, r.top + r.height / 2); }
    if (travl) return; if (q.m) return saetMode(q.m);
    if (q.sk === "aabn") { noegleAaben = !noegleAaben; egetAaben = false; skarpt(); return $("#lfNoegleInd")?.scrollIntoView({ block: "nearest" }); } if (q.sk === "eget") { egetAaben = !egetAaben; noegleAaben = false; return skarpt(); } if (q.sk === "fortryd") { egetVaek(); return skarpt(); } if (q.sk === "passer") return egetPasser();
    if (q.sk === "igen") { await glemFotos(); return hentAdresse($("#lfAdr").value.trim()); }
    if (q.i != null) { sel = +q.i === sel ? -1 : +q.i; hint = ""; return alt(); }
    if (q.r === "fjern") { husk(); valgte.splice(sel, 1); sel = -1; hint = ""; return alt(); }
    if (q.r === "ret") return arbejd("Retter ind …", () => { const v = valgte[sel], r = v.ring.map(tilPx), n = fitRing(img.E, r, 1.6 / mpp); husk(); valgte[sel] = { ...v, ring: n.map(tilUtm), kilde: "foto" }; const flyt = Math.max(...n.map((p, i) => Math.hypot(p[0] - r[i][0], p[1] - r[i][1]))) * mpp; hint = flyt < 0.15 ? "Den ligger allerede på tagets kant." : `Rettet ind efter taget (op til ${dk(flyt, 1)} m).`; });
    if (q.g === "ny") { husk(); kladde = []; hint = ""; return alt(); } if (q.g === "stop") { kladde = null; return alt(); } if (q.g === "luk") return lukGrund();
    if (q.g === "fjern") { husk(); grund = null; return alt(); } if (q.g === "kort") { husk(); grund = d.matrikel.omrids.map((p) => [...p]); grundKilde = "matrikel"; return alt(); }
    if (q.sw) { V[q.sw] = !V[q.sw]; return panel(); }
    if (q.go) { travl = true; panel(); vent(q.go === "hus" ? "Tegner huset og måler taget …" : "Lægger grunden klar …"); try { await onDone({ slags: q.go, d, valgte, grund, foto, air, vis: { ...V, ark: V.ark && grund?.length > 2 } }); luk(); } catch (err) { travl = false; vent(""); hint = "⚠️ " + (err.message || err); alt(); } }
  });
  el.addEventListener("input", (e) => { if (e.target.id === "lfGennem" && O) { O.op = +e.target.value / 100; visEget(); } });
  el.addEventListener("change", (e) => { if (e.target.id === "lfEgetFil") return egetValgt(e.target.files?.[0]); if (e.target.matches("[data-type]") && valgte[sel]) { husk(); valgte[sel] = { ...valgte[sel], type: e.target.value }; alt(); } });
  el.addEventListener("submit", (e) => { if (e.target.id === "lfNoegle") { e.preventDefault(); gemNoegle(); } });
  $("#lfForm").onsubmit = (e) => { e.preventDefault(); const a = $("#lfAdr").value.trim(); if (a.length < 4) return toast("Skriv en adresse"); hentAdresse(a); };
  import("./addr-suggest.js").then((A) => A.attachAddressSuggest($("#lfAdr"), { onPick: () => $("#lfForm").requestSubmit() })).catch(() => {});
  let sidst = [stage.clientWidth, stage.clientHeight]; const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => { const w = stage.clientWidth, h = stage.clientHeight; if (!air || (w === sidst[0] && h === sidst[1])) { sidst = [w, h]; return; } pan = [pan[0] + (w - sidst[0]) / 2, pan[1] + (h - sidst[1]) / 2]; sidst = [w, h]; stil(); }) : null; ro?.observe(stage);
  if (adresse) $("#lfForm").requestSubmit(); else setTimeout(() => $("#lfAdr").focus(), 80);
  return { luk };
}
