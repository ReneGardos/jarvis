// Billeder: redigér fotos direkte på telefonen – offline, uden upload. Motoren ligger i imgedit.js.
// Forhåndsvisningen regnes på en lille kopi (maks 1080 px), så skyderne reagerer med det samme;
// det fulde billede behandles først, når du gemmer eller deler.
import { ic } from "./icons.js";
import { $, esc, toast, aiReady, generate } from "./core.js";
import { makeImage, photoPrompt, puterWanted, connectPuter, disconnectPuter } from "./imagegen.js";
import * as E from "./imgedit.js";

const PREVIEW = 1080, MAX_SOURCE = 4096;
const SLIDERS = [
  ["exposure", "Eksponering", -100, 100], ["brightness", "Lysstyrke", -100, 100], ["contrast", "Kontrast", -100, 100],
  ["saturation", "Mætning", -100, 100], ["warmth", "Varme", -100, 100], ["sharpen", "Skarphed", 0, 100],
  ["blur", "Slør", 0, 20], ["vignette", "Vignet", 0, 100],
];
// AI-billeder: gratis og direkte fra telefonen (imagegen.js) – ingen server, ingen nøgle, ingen betaling.
export const AI_TIERS = [
  ["auto", "Bedste gratis", "Nano Banana, hvis Puter er forbundet – ellers FLUX (Cloudflare) eller fotorealistisk SDXL (AI Horde)"],
  ["hurtig", "Hurtig", "Det hurtigste, der er sat op. Sidste udvej: en svag prøve fra Pollinations (768 px, logo)"],
  ["kvalitet", "Fotorealistisk", "Nano Banana eller Leonardo (Cloudflare) – ellers Juggernaut XL via AI Horde (1–5 min. i kø)"],
];
const AI_ASPECTS = ["1:1", "4:5", "3:2", "16:9", "9:16"];
/** Nærmeste understøttede format for et billede (til redigering). */
export function nearestAspect(w, h) {
  const r = w / h; let best = "1:1", d = 9;
  for (const a of ["1:1", "4:5", "3:4", "2:3", "9:16", "5:4", "4:3", "3:2", "16:9"]) { const [x, y] = a.split(":").map(Number); const dd = Math.abs(Math.log(r / (x / y))); if (dd < d) { d = dd; best = a; } }
  return best;
}
const COLORS = { "#ffffff": "Hvid", "#D4AF37": "Guld", "#0A0A0A": "Sort" };

// Billedet lever kun i hukommelsen (ikke i IndexedDB), så store fotos ikke fylder lageret.
const AI = { tier: "auto", aspect: "1:1", busy: false, versions: [], last: null };
const S = { live: false, name: "billede", full: null, preview: null, scale: 1, history: [E.normalize({})], at: 0, levels: null, pending: null };
const cur = () => S.history[S.at];

/** Kaldes fra chatten: "Redigér" på et vedhæftet billede. */
export function setStudioImage(dataUrl, name = "billede") { S.pending = { dataUrl, name }; }

function push(edit) {
  const e = E.normalize(edit);
  if (JSON.stringify(e) === JSON.stringify(cur())) return;
  S.history = S.history.slice(0, S.at + 1); S.history.push(e);
  if (S.history.length > 60) S.history.shift();
  S.at = S.history.length - 1;
}

async function decode(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: "from-image" }); }
  catch {
    return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Billedet kunne ikke læses")); i.src = URL.createObjectURL(blob); });
  }
}
function toPixels(src, maxSide) {
  const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight, f = E.fitSize(w0, h0, maxSide);
  const c = document.createElement("canvas"); c.width = f.w; c.height = f.h;
  const g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high"; g.drawImage(src, 0, 0, f.w, f.h);
  return g.getImageData(0, 0, f.w, f.h);
}
async function load(blob, name) {
  const bmp = await decode(blob);
  const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
  S.full = toPixels(bmp, MAX_SOURCE); S.preview = toPixels(bmp, PREVIEW);
  S.scale = S.preview.width / S.full.width; S.name = String(name || "billede").replace(/\.[a-z0-9]+$/i, "").replace(/[^\wæøåÆØÅ .-]+/g, "").slice(0, 60) || "billede";
  S.history = [E.normalize({})]; S.at = 0; S.levels = null;
  bmp.close?.();
  if (Math.max(w, h) > MAX_SOURCE) toast(`Billedet er skaleret til ${MAX_SOURCE} px på den lange led`);
}

/** Tegner tekst/vandmærke oven på et færdigt billede. */
function drawText(g, w, h, t) {
  if (!t) return;
  const px = Math.max(10, Math.round(Math.min(w, h) * t.size / 100)), pad = Math.round(Math.min(w, h) * 0.035);
  g.font = `600 ${px}px -apple-system, "Segoe UI", Roboto, sans-serif`;
  g.fillStyle = t.color; g.shadowColor = t.color.toLowerCase() === "#0a0a0a" ? "rgba(255,255,255,.55)" : "rgba(0,0,0,.55)"; g.shadowBlur = px * 0.25;
  const [v, hz] = t.pos === "midt" ? ["midt", "midt"] : t.pos.split("-");
  g.textAlign = hz === "venstre" ? "left" : hz === "højre" ? "right" : "center";
  g.textBaseline = v === "øverst" ? "top" : v === "nederst" ? "bottom" : "middle";
  g.fillText(t.text, hz === "venstre" ? pad : hz === "højre" ? w - pad : w / 2, v === "øverst" ? pad : v === "nederst" ? h - pad : h / 2);
  g.shadowBlur = 0;
}
function paint(canvas, img, text) {
  canvas.width = img.width; canvas.height = img.height;
  const g = canvas.getContext("2d"); g.putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  drawText(g, img.width, img.height, text);
}

let raf = 0, showOriginal = false;
function redraw(host) {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    const cv = $("#ieCanvas", host); if (!cv || !S.preview) return;
    const e = cur();
    if (showOriginal) { paint(cv, S.preview, null); return; }
    const t0 = performance.now();
    const out = E.render(S.preview, { ...e, maxSide: 0 }, { scale: S.scale });
    S.levels = out.levels || null;
    paint(cv, out, e.text);
    const o = E.outputSize(S.full.width, S.full.height, e);
    $("#ieInfo", host).textContent = `${o.w} × ${o.h} px · ${E.describe(e)} · ${Math.round(performance.now() - t0)} ms`;
  });
}

function controlsHTML(e) {
  const sl = SLIDERS.map(([k, l, lo, hi]) => `<label class="ie-sl">${l}<span>${e[k]}</span>
    <input type="range" min="${lo}" max="${hi}" step="1" value="${e[k]}" data-k="${k}"></label>`).join("");
  const asp = ["", "1:1", "4:5", "16:9", "9:16", "3:2", "a4"].map((a) => `<button data-asp="${a}" class="${(e.crop?.aspect || "") === a ? "on" : ""}">${a ? a.toUpperCase() : "Original"}</button>`).join("");
  const fl = Object.entries(E.FILTERS).map(([k, l]) => `<button data-filter="${k}" class="${e.filter === k ? "on" : ""}">${l}</button>`).join("");
  const t = e.text || { text: "", pos: "nederst-højre", color: "#ffffff", size: 5 };
  return `
    <div class="segment">${asp}</div>
    <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:10px">
      <button class="btn sm ${e.auto ? "" : "ghost"}" data-act="auto">✨ Auto-forbedr</button>
      <button class="btn ghost sm" data-act="left">⟲ Drej</button><button class="btn ghost sm" data-act="right">⟳ Drej</button>
      <button class="btn ghost sm" data-act="flip">⇋ Spejl</button>
    </div>
    <div class="segment">${fl}</div>
    <details class="card" open><summary><b>Justér</b></summary><div class="ie-grid">${sl}</div></details>
    <details class="card"><summary><b>Tekst / vandmærke</b></summary>
      <input id="ieText" placeholder="fx Success Cleaning ApS" value="${esc(t.text)}" maxlength="120" style="margin-top:8px">
      <div class="grid2" style="margin-top:8px">
        <label>Placering<select id="iePos">${E.TEXT_POS.map((p) => `<option ${p === t.pos ? "selected" : ""}>${p}</option>`).join("")}</select></label>
        <label>Farve<select id="ieColor">${Object.entries(COLORS).map(([c, l]) => `<option value="${c}" ${c.toLowerCase() === t.color.toLowerCase() ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label>Størrelse<input id="ieSize" type="range" min="2" max="20" value="${t.size}"></label>
      </div></details>
    <details class="card" open><summary><b>Gem</b></summary>
      <div class="grid2" style="margin-top:8px">
        <label>Format<select id="ieFmt">${[["jpeg", "JPEG (foto)"], ["webp", "WebP (web, mindst)"], ["png", "PNG (uden tab)"]].map(([v, l]) => `<option value="${v}" ${e.format === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label>Maks størrelse<select id="ieMax">${[[0, "Original"], [3840, "3840 px (4K)"], [2048, "2048 px"], [1920, "1920 px (web)"], [1080, "1080 px (SoMe)"], [800, "800 px"]].map(([v, l]) => `<option value="${v}" ${e.maxSide === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label>Maks filstørrelse (KB)<input id="ieKB" type="number" inputmode="numeric" min="0" placeholder="ingen grænse" value="${e.targetKB || ""}"></label>
      </div>
      <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
        <button class="btn" id="ieSave">Gem billede</button>${navigator.canShare ? `<button class="btn ghost" id="ieShare">Del</button>` : ""}
      </div>
      <p class="muted" id="ieOut" style="font-size:12.5px;margin:8px 0 0"></p></details>`;
}

/** Appen giver hver side et nyt #view. Efter noget asynkront tegnes der i det aktuelle, hvis vi stadig er på Billeder. */
function liveHost(host) {
  if (host?.isConnected) return host;
  if (typeof document === "undefined" || document.body?.dataset.tab !== "images") return null;
  return document.getElementById("view");
}
const rerender = (host) => { const h = liveHost(host); if (h) renderImages(h); };

export function renderImages(host) {
  if (S.pending) { const p = S.pending; S.pending = null; fetch(p.dataUrl).then((r) => r.blob()).then((b) => load(b, p.name)).then(() => rerender(host)).catch((e) => toast("⚠️ " + e.message)); }
  const e = cur();
  host.innerHTML = `
    <h2>Billeder</h2>
    <p class="muted">Lav realistiske billeder med AI, eller redigér dine egne. AI-billeder er gratis (FLUX og fotorealistiske SDXL-modeller); justeringer, beskæring og gem sker på din enhed.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:10px">
      <button class="btn${S.full ? " ghost" : ""}" id="ieOpen">Vælg billede</button>
      <button class="btn ghost" id="ieCam">Tag foto</button>
      <input type="file" id="ieFile" accept="image/*" hidden><input type="file" id="ieCamIn" accept="image/*" capture="environment" hidden>
    </div>
    ${aiHTML()}
    ${S.full ? `
    <div class="ie-stage card">
      <canvas id="ieCanvas"></canvas>
      <div class="row ie-bar">
        <button class="btn ghost sm" id="ieUndo" ${S.at ? "" : "disabled"} aria-label="Fortryd">${ic("undo", 18)}</button>
        <button class="btn ghost sm" id="ieRedo" ${S.at < S.history.length - 1 ? "" : "disabled"} aria-label="Gentag">↷</button>
        <button class="btn ghost sm" id="ieBefore">Hold: før</button>
        <button class="btn ghost sm" id="ieReset">Nulstil</button>
      </div>
      <div class="muted" id="ieInfo" style="font-size:12px"></div>
    </div>
    <form class="row" id="ieAsk" style="gap:8px;margin:10px 0">
      <input id="ieAskIn" class="grow" placeholder='fx "lysere, kvadratisk og under 300 kb"' autocomplete="off" enterkeyhint="go">
      <button class="btn" type="submit">Ret</button>
    </form>
    <div id="ieNote" class="muted" style="font-size:12.5px;margin-bottom:8px"></div>
    <div id="ieCtl">${controlsHTML(e)}</div>` : `
    <div class="card ie-drop" id="ieDrop"><p style="margin:0">Træk et billede hertil, eller vælg et ovenfor.</p>
      <p class="muted" style="font-size:12.5px;margin:6px 0 0">Beskær til Instagram/Facebook, auto-forbedr fotos fra opgaver, sæt vandmærke på og komprimér til hjemmesiden.</p></div>`}`;

  const pick = async (f) => { if (!f) return; try { await load(f, f.name); rerender(host); } catch (err) { toast("⚠️ " + (err.message || err)); } };
  $("#ieOpen", host).onclick = () => $("#ieFile", host).click();
  $("#ieCam", host).onclick = () => $("#ieCamIn", host).click();
  $("#ieFile", host).onchange = (ev) => pick(ev.target.files[0]);
  $("#ieCamIn", host).onchange = (ev) => pick(ev.target.files[0]);
  const drop = $("#ieDrop", host) || host;
  drop.ondragover = (ev) => ev.preventDefault();
  drop.ondrop = (ev) => { ev.preventDefault(); pick([...(ev.dataTransfer?.files || [])].find((f) => /^image\//.test(f.type))); };
  wireAI(host);
  if (!S.full) return;

  const refresh = () => { $("#ieCtl", host).innerHTML = controlsHTML(cur()); wire(); $("#ieUndo", host).disabled = !S.at; $("#ieRedo", host).disabled = S.at >= S.history.length - 1; redraw(host); };
  const change = (patch, { live = false } = {}) => {
    if (live) {
      // Første bevægelse: nyt fortryd-trin. Resten af trækket opdaterer det samme trin.
      if (!S.live) { S.history = S.history.slice(0, S.at + 1); S.history.push({ ...cur() }); S.at++; S.live = true; }
      S.history[S.at] = E.applyPatch(cur(), patch); redraw(host); return;
    }
    S.live = false; push(E.applyPatch(cur(), patch)); refresh();
  };
  const commit = () => { S.live = false; $("#ieUndo", host).disabled = !S.at; $("#ieRedo", host).disabled = true; };
  function wire() {
    const c = $("#ieCtl", host);
    c.querySelectorAll("[data-asp]").forEach((b) => (b.onclick = () => change({ crop: b.dataset.asp ? { aspect: b.dataset.asp } : null })));
    c.querySelectorAll("[data-filter]").forEach((b) => (b.onclick = () => change({ filter: b.dataset.filter })));
    c.querySelector('[data-act="auto"]').onclick = () => change({ toggle: ["auto"] });
    c.querySelector('[data-act="left"]').onclick = () => change({ add: { rotate: -90 } });
    c.querySelector('[data-act="right"]').onclick = () => change({ add: { rotate: 90 } });
    c.querySelector('[data-act="flip"]').onclick = () => change({ toggle: ["flipH"] });
    c.querySelectorAll("input[data-k]").forEach((r) => {
      // Mens man trækker: opdatér live uden at fylde historikken; når man slipper: ét fortryd-trin
      r.oninput = () => { r.previousElementSibling.textContent = r.value; change({ [r.dataset.k]: +r.value }, { live: true }); };
      r.onchange = commit;
    });
    const txt = () => { const v = $("#ieText", host).value.trim(); return v ? { text: v, pos: $("#iePos", host).value, color: $("#ieColor", host).value, size: +$("#ieSize", host).value } : null; };
    $("#ieText", host).oninput = () => change({ text: txt() }, { live: true });
    $("#ieText", host).onchange = commit;
    ["#iePos", "#ieColor"].forEach((s) => ($(s, host).onchange = () => change({ text: txt() })));
    $("#ieSize", host).oninput = () => change({ text: txt() }, { live: true });
    $("#ieSize", host).onchange = commit;
    $("#ieFmt", host).onchange = () => change({ format: $("#ieFmt", host).value });
    $("#ieMax", host).onchange = () => change({ maxSide: +$("#ieMax", host).value });
    $("#ieKB", host).onchange = () => change({ targetKB: +$("#ieKB", host).value || 0 });
    $("#ieSave", host).onclick = () => exportImage(host, "save");
    $("#ieShare", host)?.addEventListener("click", () => exportImage(host, "share"));
  }
  wire();
  $("#ieUndo", host).onclick = () => { S.live = false; if (S.at) { S.at--; refresh(); } };
  $("#ieRedo", host).onclick = () => { S.live = false; if (S.at < S.history.length - 1) { S.at++; refresh(); } };
  $("#ieReset", host).onclick = () => change({ reset: true });
  const before = $("#ieBefore", host);
  const hold = (on) => (ev) => { ev.preventDefault(); showOriginal = on; redraw(host); };
  before.onpointerdown = hold(true); before.onpointerup = before.onpointerleave = before.onpointercancel = hold(false);

  $("#ieAsk", host).onsubmit = async (ev) => {
    ev.preventDefault();
    const inp = $("#ieAskIn", host), text = inp.value.trim(), note = $("#ieNote", host);
    if (!text) return;
    const local = E.parseEdit(text);
    let patch = local.patch, msg = local.done.length ? "✓ " + local.done.join(", ") : "";
    // Det lokale forstod ikke det hele → spørg AI'en (kun indstillinger, aldrig kode)
    if (local.rest.length > 2 && aiReady()) {
      note.textContent = (msg ? msg + " · " : "") + "Spørger Jarvis om resten…";
      try {
        const small = document.createElement("canvas"); paint(small, E.render(S.preview, { ...cur(), maxSide: 512 }, { scale: S.scale }), null);
        const ans = await generate([{ role: "system", content: E.AI_SCHEMA },
          { role: "user", content: [{ type: "text", text: `Nuværende indstillinger: ${JSON.stringify(E.applyPatch(cur(), patch))}\nØnske: ${text}` },
            { type: "image_url", image_url: { url: small.toDataURL("image/jpeg", 0.7) } }] }], { temperature: 0.1, max_tokens: 400 });
        const r = E.parseAIReply(ans);
        if (r?.unsupported) msg = (msg ? msg + " · " : "") + "Det kræver generativ AI – tryk \"Redigér med AI\" ovenfor.";
          const gi = $("#ieGenIn", host); if (gi) { gi.value = text; gi.focus(); }
        else if (r?.patch) { patch = { ...patch, ...r.patch, add: patch.add }; msg = (msg ? msg + " · " : "") + "✓ Jarvis: " + E.describe(E.normalize(r.patch)); }
        else if (!local.done.length) msg = "Jeg forstod det ikke. Prøv fx \"lysere\", \"kvadratisk\", \"sort-hvid\", \"under 500 kb\".";
      } catch (err) { msg = (msg ? msg + " · " : "") + "AI'en svarede ikke: " + (err.message || err); }
    } else if (!local.done.length) msg = "Jeg forstod det ikke. Prøv fx \"lysere\", \"kvadratisk\", \"sort-hvid\", \"under 500 kb\".";
    if (Object.keys(patch).length) { change(patch); inp.value = ""; }
    $("#ieNote", host).textContent = msg;
  };
  redraw(host);
}

/** Behandler det fulde billede og gemmer/deler det. Overholder maks filstørrelse med binær søgning på kvaliteten. */
async function exportImage(host, how) {
  const out = $("#ieOut", host), btn = $("#ieSave", host), e = cur();
  btn.disabled = true; out.textContent = "Behandler det fulde billede…";
  await new Promise((r) => setTimeout(r, 30));
  try {
    const t0 = performance.now();
    const img = E.render(S.full, e, { levels: S.levels });
    const base = document.createElement("canvas"); paint(base, img, e.text);
    const type = `image/${e.format}`;
    const encode = (q, scale = 1) => new Promise((res, rej) => {
      let cv = base;
      if (scale < 1) { cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(base.width * scale)); cv.height = Math.max(1, Math.round(base.height * scale));
        const g = cv.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(base, 0, 0, cv.width, cv.height); }
      cv.toBlob((b) => (b ? res({ blob: b, size: b.size, w: cv.width, h: cv.height }) : rej(new Error("Kunne ikke gemme i dette format"))), type, q);
    });
    const r = e.targetKB ? await E.fitToTarget(encode, e.targetKB * 1024, e.format === "png" ? { minQ: 1, maxQ: 1 } : {}) : { ...(await encode(e.quality)), quality: e.quality };
    if (r.blob.type !== type) toast(`Browseren kan ikke lave ${e.format.toUpperCase()} – gemt som ${r.blob.type.split("/")[1].toUpperCase()}`);
    const ext = r.blob.type.split("/")[1].replace("jpeg", "jpg"), name = `${S.name}-redigeret.${ext}`;
    const file = new File([r.blob], name, { type: r.blob.type });
    if (how === "share" && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: name }).catch(() => {});
    else { const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
    out.textContent = `${r.w} × ${r.h} px · ${(r.size / 1024).toFixed(0)} KB${e.format !== "png" ? ` · kvalitet ${Math.round(r.quality * 100)} %` : ""} · ${Math.round(performance.now() - t0)} ms` +
      (r.over ? ` · kunne ikke komme under ${e.targetKB} KB` : "");
  } catch (err) { out.textContent = "⚠️ " + (err.message || err); }
  finally { btn.disabled = false; }
}

// ------------------------------------------------------------------ AI-billeder (generér og redigér)
function aiHTML() {
  const has = !!S.full;
  return `<details class="card ie-ai" ${has && !AI.last ? "" : "open"}><summary><b>${has ? "Redigér med AI eller lav et nyt" : "Lav et realistisk billede med AI"}</b></summary>
    <textarea id="ieGenIn" rows="2" maxlength="2000" style="margin-top:8px" placeholder="${has ? "fx: gør himlen til solnedgang, mere vinterligt, lys sommerdag" : "fx: vinduespudser i sort uniform pudser en kontorfacade i Aarhus en grå morgen"}"></textarea>
    <div class="segment ie-tiers" style="margin:8px 0">${AI_TIERS.map(([k, l, d]) => `<button type="button" data-tier="${k}" class="${AI.tier === k ? "on" : ""}" title="${d}">${l}</button>`).join("")}</div>
    <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">
      <span class="muted" style="font-size:12.5px" id="ieTierInfo">${esc(AI_TIERS.find((t) => t[0] === AI.tier)[2])}</span>
    </div>
    <div class="segment" id="ieAspects" style="margin:8px 0">${AI_ASPECTS.map((a) => `<button type="button" data-aspect="${a}" class="${AI.aspect === a ? "on" : ""}">${a}</button>`).join("")}</div>
    <label class="ie-check"><input type="checkbox" id="ieEnh" style="width:auto" checked> Gør beskrivelsen fotorealistisk automatisk</label>
    <div class="ie-puter muted" id="iePuter">${puterWanted()
      ? `🍌 Nano Banana er forbundet (din gratis Puter-konto). <button class="btn sub sm" type="button" id="iePuterOff">Fjern</button>`
      : `🍌 <b>Nano Banana gratis:</b> forbind en gratis Puter-konto, så laves og redigeres billeder med Googles Nano Banana 2 (månedlig gratis kvote på din egen konto). <button class="btn sub sm" type="button" id="iePuterOn">Forbind Puter</button>`}</div>
    <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
      ${has ? `<button class="btn" id="ieAIEdit" type="button">Redigér med AI</button><button class="btn ghost" id="ieAINew" type="button">Nyt billede</button>` : `<button class="btn" id="ieAINew" type="button">Lav billede</button>`}
      ${AI.versions.length ? `<button class="btn ghost" id="ieAIBack" type="button">${ic("undo", 16)} Forrige version</button>` : ""}
    </div>
    <p class="muted" id="ieAIOut" style="font-size:12.5px;margin:8px 0 0">${AI.last ? esc(AI.last) : ""}</p></details>`;
}

/** Det aktuelle billede (med lokale justeringer) som JPEG-data-URL til AI-redigering, maks 1536 px. */
function currentAsDataUrl() {
  const img = E.render(S.full, { ...cur(), maxSide: 1536 }, { levels: S.levels });
  const c = document.createElement("canvas"); paint(c, img, cur().text);
  let q = 0.9, url = c.toDataURL("image/jpeg", q);
  while (url.length > 3_000_000 && q > 0.5) { q -= 0.1; url = c.toDataURL("image/jpeg", q); }
  return { url, w: img.width, h: img.height };
}

/** Lav/redigér gratis. Prompten gøres fotorealistisk af den gratis chat-AI først (kan slås fra). */
export async function requestImage({ prompt, tier = "auto", aspect, image, enhance = true, onStatus }, deps = {}) {
  const gen = deps.generate !== undefined ? deps.generate : (aiReady() ? generate : null);
  onStatus?.("Skriver en fotobeskrivelse …");
  const p = enhance && gen ? await photoPrompt(prompt, gen) : prompt;
  const r = await (deps.makeImage || makeImage)(p, { aspect, mode: tier, image, strength: 0.5, onStatus });
  return { images: [r.image], model: r.source, prompt: p };
}

function wireAI(host) {
  const out = () => $("#ieAIOut", host);
  $("#iePuterOn", host)?.addEventListener("click", async () => {
    out().textContent = "Åbner Puter – log ind eller opret en gratis konto i vinduet …";
    try { const ok = await connectPuter(); AI.last = ok ? "✓ Nano Banana er forbundet. Prøv at lave et billede." : "Puter blev ikke forbundet."; rerender(host); }
    catch (e) { out().textContent = "⚠️ " + (e.message || e) + " (tillad pop op-vinduer, og prøv igen)"; }
  });
  $("#iePuterOff", host)?.addEventListener("click", async () => { await disconnectPuter(); AI.last = "Puter er fjernet fra denne enhed."; rerender(host); });
  host.querySelectorAll("[data-tier]").forEach((b) => (b.onclick = () => {
    AI.tier = b.dataset.tier; host.querySelectorAll("[data-tier]").forEach((x) => x.classList.toggle("on", x === b));
    $("#ieTierInfo", host).textContent = AI_TIERS.find((t) => t[0] === AI.tier)[2];
  }));
  host.querySelectorAll("[data-aspect]").forEach((b) => (b.onclick = () => { AI.aspect = b.dataset.aspect; host.querySelectorAll("[data-aspect]").forEach((x) => x.classList.toggle("on", x === b)); }));
  const run = async (edit) => {
    if (AI.busy) return;
    const prompt = $("#ieGenIn", host).value.trim();
    if (prompt.length < 2) { out().textContent = edit ? "Skriv hvad der skal ændres." : "Beskriv billedet."; return; }
    if (!navigator.onLine) { out().textContent = "AI-billeder kræver internet. Den lokale redigering virker stadig."; return; }
    AI.busy = true;
    const btns = host.querySelectorAll("#ieAIEdit, #ieAINew"); btns.forEach((b) => (b.disabled = true));
    const t0 = Date.now(); let status = edit ? "Redigerer (AI Horde, gratis kø) …" : "Laver billede …";
    const tick = setInterval(() => { const o = out(); if (o) o.textContent = `${status} ${Math.round((Date.now() - t0) / 1000)} s`; }, 500);
    try {
      let image = null, aspect = AI.aspect;
      if (edit) { const c = currentAsDataUrl(); image = c.url; aspect = nearestAspect(c.w, c.h); }
      const j = await requestImage({ prompt, tier: edit ? "kvalitet" : AI.tier, aspect, image, enhance: $("#ieEnh", host).checked, onStatus: (t) => (status = t) });
      if (S.full) { const c = document.createElement("canvas"); paint(c, S.full, null); AI.versions.push(await new Promise((r) => c.toBlob(r, "image/jpeg", 0.92))); if (AI.versions.length > 8) AI.versions.shift(); }
      const blob = await (await fetch(j.images[0])).blob();
      await load(blob, edit ? S.name : prompt.slice(0, 40));
      try { const { saveImage } = await import("./gallery.js"); await saveImage(j.images[0], { prompt, source: j.model }); } catch {}
      AI.last = `✓ ${Math.round((Date.now() - t0) / 1000)} s · ${j.model}`;
      $("#ieGenIn", host).value = "";
      clearInterval(tick); AI.busy = false; rerender(host);
      return;
    } catch (err) { out().textContent = "⚠️ " + (err.message || err); }
    clearInterval(tick); AI.busy = false; btns.forEach((b) => (b.disabled = false));
  };
  $("#ieAINew", host)?.addEventListener("click", () => run(false));
  $("#ieAIEdit", host)?.addEventListener("click", () => run(true));
  $("#ieAIBack", host)?.addEventListener("click", async () => { const b = AI.versions.pop(); if (b) { await load(b, S.name); AI.last = "Forrige version gendannet"; rerender(host); } });
}
