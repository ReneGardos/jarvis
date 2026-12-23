// Siden "Lærred": Jarvis tegner, mens du taler – og skifter til 3D eller video, når du siger det.
// · Tal: hver sætning bliver til små ændringer på tegningen med det samme. Mikrofonen lytter videre imens (se voice.js).
// · Skriv: samme som at tale, i feltet under lærredet.
// · Finger/mus: tegn selv med pennen.
// Tegningen gemmes på enheden (localStorage "jarvis_sketch"), så den er der, når du kommer tilbage.
import { esc, generate } from "./core.js";
import { register } from "./live-voice.js";
import { expandLib, LIB_NAMES, quickColor, quickCopy, quickDraw, quickOrder } from "./sketch-lib.js";
import { BACK_NAMES, backColor, paintBack, quickBack } from "./sketch-back.js";
import { moveScene, quickDrawMove, quickMove } from "./sketch-move.js";
import { saveFile } from "./grafik-pdf.js";
import { quickChain } from "./sketch-chain.js";
import { easier, glows, groundLine, hazeOf, landscape, moveBody, partLife, partTurn } from "./sketch-3d.js";
/** Alle kommandoer, der klares med det samme uden AI. */
const quickAny = (t, sc) => quickBack(t) || quickMove(t, sc) || quickDrawMove(t, sc) || quickGroup(t, sc) || quickSplit(t, sc) || quickOps(t, sc) || quickColor(t, sc) || quickCopy(t, sc) || quickOrder(t, sc) || quickDraw(t, sc);
import { H, W, toCanvas, applyOps, bounds, emptyScene, groupFrame, objectAt, objectBounds, quickGroup, quickSplit, spreadTransform, fileName, frameAt, center, outline, parseOps, partialAdds, partialList, pushUndo, bareOpen, quickOps, sketchIntent, sketchPrompt, to3d, view, wantsSketch } from "./sketch.js";

export { wantsSketch };
const THREE_URL = "./vendor/three.module.min.js"; // r160, ligger i appen (samme som 3D-print), så 3D virker uden net

// Tegningen gemmes for sig selv på enheden (ikke i indstillingerne, som synkroniseres og kan blive skiftet ud undervejs).
const KEY = "jarvis_sketch";
let SK = null;
const S = () => {
  if (SK) return SK;
  try { const j = JSON.parse(localStorage.getItem(KEY) || "null"); if (j?.scene?.shapes) { SK = j; SK.scene.objects ||= {}; } } catch {}
  return (SK ||= { scene: emptyScene(), mode: "2d" });
};
let root = null, deps = { go: () => {}, voiceTap: () => {}, voiceOn: () => false };
let undo = [], queue = Promise.resolve(), pending = 0, raf = 0, born = new Map(), lastHeard = "", statusText = "";
let three = null;   // { renderer, scene, camera, group, raf }
let drag3d = null, wired3d = false, lastFilm = null, recording = false;
let video = { start: 0, raf: 0, rec: null };
let pen = { on: false, color: "#ffd54f", pts: null };
let picked = "", drag = null, multi = false;     // den valgte ting på lærredet, og et træk i gang
let preview = null;  // scenen, mens AI'en stadig skriver (figurerne kommer frem én ad gangen)

/** Er lærredet åbent lige nu? (Så lytter stemmen hele tiden og sender alt hertil.) */
/** Siden kan være tegnet om (fx ved sideskift-animationen) – brug altid den, der står på skærmen nu. */
const R = () => (root && root.isConnected ? root : (root = document.querySelector(".skx")));
export const live = () => !!R();
register({ name: "laerred", live, hear: (t) => { hear(t); },
  vocab: () => `Vi tegner på lærredet. Tegn en raket. Tegn et hus med en rød dør og to vinduer ved siden af træet. Gør den større, flyt den til venstre, drej den, spejlvend den, slet solen. Lav den om til 3D. Lav en video, hvor raketten letter. Gem den. Tegn en sol, en sky, en bil, en båd, en kat, en hund, en snemand, et juletræ. Tegn tre træer og fem stjerner. Lav en til, kopiér den, læg den forrest, læg den bagerst. Flyt det hele, gør dem større, gruppér dem, gruppen, del gruppen op. Tegn en strand med en palme og en båd. Få bilen til at køre, lad raketten lette, solen står op, fuglene flyver, få den til at hoppe, stop bevægelserne. Sæt himmel og græs, gør det til nat, solnedgang, strand, sne, fjern baggrunden. Tegn et slot, en palme, en sommerfugl, en ballon, en bus, en lastbil, et hegn.${Object.keys(S().scene.objects || {}).length ? " Tegningen har: " + Object.keys(S().scene.objects).join(", ") + "." : ""}` });

let saveT = 0;
function persist() { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(S())); } catch {} }, 300); }
function setStatus(t) { statusText = t; const el = R()?.querySelector("#skStatus"); if (el) el.textContent = t; }
let heardT = 0;
function showHeard(t) {
  lastHeard = t; clearTimeout(heardT);
  const el = R()?.querySelector("#skHeard"); if (!el) return;
  el.textContent = t ? "“" + t + "”" : ""; el.classList.toggle("on", !!t);
  if (t) heardT = setTimeout(() => { lastHeard = ""; R()?.querySelector("#skHeard")?.classList.remove("on"); }, 4500);   // forsvinder igen, så tegningen kan ses
}

// ---------- Side ----------
export function renderSketch(view, d = {}) {
  deps = { ...deps, ...d };
  stopThree(); stopVideo();
  view.innerHTML = `<section class="skx" aria-label="Lærred">
    <header class="sk-top">
      <h2 id="skTitle">${esc(S().scene.title || "Lærred")}</h2>
      <div class="sk-modes" role="tablist">
        ${[["2d", "Tegning"], ["3d", "3D"], ["video", "Video"]].map(([m, t]) => `<button type="button" role="tab" data-skmode="${m}">${t}</button>`).join("")}
      </div>
    </header>
    <div class="sk-stage" id="skStage">
      <canvas id="skCanvas" width="${W}" height="${H}" aria-label="Tegning"></canvas>
      <div id="sk3d" class="sk-3d" hidden></div>
      <div class="sk-heard" id="skHeard" aria-live="polite"></div>
    </div>
    <div class="sk-bar">
      <button type="button" class="sk-mic" id="skMic" aria-label="Tal til Jarvis">🎤 <span>Tal</span></button>
      <span class="sk-status" id="skStatus" role="status"></span>
      <span class="sk-spacer"></span>
      <button type="button" data-sk="multi" title="Vælg flere ting (eller hold Shift nede)">☑︎</button>
      <button type="button" data-sk="pen" title="Tegn selv med fingeren">✏️</button>
      <button type="button" data-sk="undo" title="Fortryd">↶</button>
      <button type="button" data-sk="clear" title="Start forfra">🗑</button>
      <button type="button" data-sk="share" title="Del filmen eller gem den i Fotos" hidden>Del film</button>
      <button type="button" data-sk="save" title="Gem">⬇︎</button>
    </div>
    <form class="sk-say" id="skForm"><input id="skInput" autocomplete="off" placeholder="Sig eller skriv: tegn en raket · giv den røde finner · lav den om til 3D · lav en video"><button type="submit">Tegn</button></form>
    <p class="sk-hint muted">Tal bare løs – Jarvis lytter hele tiden og tegner videre for hver sætning. Sig “3D” eller “video” for at skifte.</p>
  </section>`;
  root = view.querySelector(".skx");
  root.querySelector("#skMic").onclick = () => deps.voiceTap();
  root.querySelector("#skForm").onsubmit = (e) => { e.preventDefault(); const i = root.querySelector("#skInput"); const t = i.value.trim(); if (!t) return; i.value = ""; hear(t); };
  root.querySelectorAll("[data-skmode]").forEach((b) => (b.onclick = () => hear(b.dataset.skmode === "2d" ? "tilbage til 2d" : b.dataset.skmode === "3d" ? "lav det om til 3d" : "lav det om til en video", { quiet: true })));
  root.querySelector('[data-sk="undo"]').onclick = () => hear("fortryd", { quiet: true });
  root.querySelector('[data-sk="clear"]').onclick = () => hear("start forfra", { quiet: true });
  root.querySelector('[data-sk="share"]').onclick = async (e) => { const f = lastFilm; if (!f) return; e.currentTarget.hidden = true; const how = await saveFile(f.blob, f.name); setStatus(how === "cancelled" ? "Ikke delt – filmen er stadig hentet til Filer" : "Filmen er delt"); };
  root.querySelector('[data-sk="save"]').onclick = () => hear("gem", { quiet: true });
  root.querySelector('[data-sk="multi"]').onclick = (e) => {
    multi = !multi; e.currentTarget.classList.toggle("on", multi);
    const s = S(); s.scene = { ...s.scene, sel: multi && picked ? [picked] : [] }; persist(); redraw();
    setStatus(multi ? "Tryk på de ting, der skal med – sig så fx “flyt dem til venstre” eller “gruppér dem”" : "");
  };
  root.querySelector('[data-sk="pen"]').onclick = (e) => { pen.on = !pen.on; e.currentTarget.classList.toggle("on", pen.on); setStatus(pen.on ? "Tegn med fingeren" : ""); };
  wirePen(root.querySelector("#skCanvas"));
  showHeard(lastHeard); setStatus(statusText); micState();
  showMode(S().mode || "2d", { silent: true });
  return root;
}

/** Mikrofon-knappens udseende følger stemmen. Kaldes også fra voice.js, når stemmen starter/stopper. */
export function micState() {
  const b = R()?.querySelector("#skMic"); if (!b) return;
  const on = !!deps.voiceOn(); b.classList.toggle("on", on); b.querySelector("span").textContent = on ? "Lytter" : "Tal";
}

// ---------- Det René siger (tale eller tekst) ----------
/**
 * Én sætning ind. Køres i rækkefølge (en kø), men kalderen venter ikke – så mikrofonen kan lytte videre imens.
 * Returnerer et løfte, der er færdigt, når sætningen er tegnet.
 */
export function hear(text, { quiet = false } = {}) {
  const t = String(text || "").trim(); if (!t) return Promise.resolve();
  if (!quiet) showHeard(t);
  // Sætninger, der kommer, mens Jarvis tegner, samles til én besked – så "tegn et hus" + "med rød dør" bliver ét ønske.
  const it = sketchIntent(t);
  if (it.mode === "draw" && waiting && !quickAny(t, S().scene) && !quickChain(t, S().scene, quickAny)) { waiting.text += ". " + t; return waiting.done; }
  pending++; setStatus(pending > 1 ? `Tegner … (${pending - 1} i kø)` : "Tegner …");
  const job = { text: t };
  if (it.mode === "draw") waiting = job;
  job.done = queue = queue.then(() => { if (waiting === job) waiting = null; return act(job.text); })
    .catch((e) => { setStatus("Fejl: " + (e.message || e)); })
    .finally(() => { pending--; if (!pending && /^Tegner/.test(statusText)) setStatus(""); else if (pending) setStatus(`Tegner … (${pending} i kø)`); });
  return job.done;
}
let waiting = null, lastAi = null;

async function act(text) {
  const it = sketchIntent(text), s = S();
  if (it.mode === "none") return;
  if (it.mode === "stop") { deps.stopVoice?.(); setStatus("Stoppet. Tryk Tal for at fortsætte."); return; }
  if (it.mode === "undo") { if (!undo.length) return setStatus("Intet at fortryde"); s.scene = undo.pop(); if (!s.scene.objects?.[picked]) picked = ""; persist(); redraw(); return setStatus("Fortrudt"); }
  if (it.mode === "clear") { undo = pushUndo(undo, s.scene); s.scene = emptyScene(); picked = ""; persist(); born.clear(); redraw(); return setStatus("Tomt lærred – sig hvad jeg skal tegne"); }
  if (it.mode === "save") return saveIt(it.as);
  if (it.mode === "2d") return showMode("2d");
  if (it.mode === "3d") { if (!s.scene.shapes.length) return setStatus("Der er ikke tegnet noget endnu"); return showMode("3d"); }
  if (it.mode === "video") {
    if (!s.scene.shapes.length) return setStatus("Der er ikke tegnet noget endnu");
    // "lav en video, hvor bilen kører og solen står op" – eller bare "lav en video", når tingene allerede bevæger sig: uden AI
    const hvor = /(?:hvor|med at|mens) (.+)$/.exec(it.text)?.[1], move = hvor && quickMove(hvor, s.scene);
    if (move) return act(hvor);
    showMode("video", { silent: true });
    if (!hvor && s.scene.acts?.length && it.text.split(" ").length <= 7) { playVideo(); return setStatus("Videoen kører – sig “gem” for at gemme den"); }
    setStatus("Laver videoen …");
    await draw(text, { video: true });
    playVideo();
    return setStatus("Videoen kører – sig “gem” for at gemme den");
  }
  if (bareOpen(text)) { if (s.mode !== "2d") showMode("2d"); return setStatus("Sig hvad jeg skal tegne"); }
  // Flyt / større / mindre / drej / spejlvend / slet en ting: præcist og med det samme, uden AI.
  const quick = quickAny(text, s.scene);
  if (quick) {
    undo = pushUndo(undo, s.scene);
    const r = applyOps(s.scene, quick.ops); s.scene = { ...r.scene, last: quick.ops.remove || !quick.name ? r.scene.last : quick.name }; persist();
    if (r.added.length) { const t = R()?.querySelector("#skTitle"); if (t) t.textContent = s.scene.title || "Lærred"; }
    picked = quick.ops.remove ? "" : picked && s.scene.objects[picked] && quick.name ? quick.name : picked;
    if (quick.ops.split) { picked = ""; multi = true; R()?.querySelector('[data-sk="multi"]')?.classList.add("on"); }   // delene er valgt bagefter
    if (quick.ops.merge) { s.scene = { ...s.scene, sel: [] }; picked = quick.name; multi = false; R()?.querySelector('[data-sk="multi"]')?.classList.remove("on"); persist(); }
    if (quick.ops.remove && s.scene.sel?.length) { s.scene = { ...s.scene, sel: s.scene.sel.filter((n) => s.scene.objects[n]) }; persist(); }
    const now = performance.now(); s.scene.shapes.filter((x) => x.group === quick.name).forEach((x) => born.set(x.id, now - 200));
    if (quick.ops.acts) {   // bevægelse ses i videoen; står alt stille igen, er vi tilbage ved tegningen
      if (s.mode === "3d") { build3d(); return setStatus(quick.say); }       // i 3D bliver vi i 3D
      if (s.scene.acts?.length) { showMode("video", { silent: true }); playVideo(); return setStatus(`${quick.say} – sig “gem” for at gemme videoen`); }
      showMode("2d", { silent: true }); return setStatus(quick.say);
    }
    if (s.mode === "3d") build3d(); else if (s.mode === "video") playVideo(); else redraw();
    return setStatus(quick.say);
  }
  // Flere ønsker i én sætning ("tegn en strand med en palme og en båd"): også uden AI, og ét tryk på fortryd tager det hele.
  const chain = quickChain(text, s.scene, quickAny);
  if (chain) {
    undo = pushUndo(undo, s.scene); const had = new Set(s.scene.shapes.map((x) => x.id));
    s.scene = chain.scene; picked = ""; persist();
    const t = R()?.querySelector("#skTitle"); if (t) t.textContent = s.scene.title || "Lærred";
    const now = performance.now(); s.scene.shapes.filter((x) => !had.has(x.id)).forEach((x, i) => born.set(x.id, now + i * 12));
    if (chain.moved && s.scene.acts?.length && s.mode !== "3d") { showMode("video", { silent: true }); playVideo(); }
    else if (s.mode === "3d") build3d(); else if (s.mode === "video") playVideo(); else redraw();
    return setStatus(chain.says.length > 3 ? `${chain.says.length} ønsker udført` : chain.says.join(" · "));
  }
  // Tegn: tegning og 3D opdateres; står vi i 3D eller video, bliver vi der og ser ændringen dér.
  await draw(text, { video: s.mode === "video" });
  if (s.mode === "3d") build3d(); else if (s.mode === "video") playVideo();
}

/** Spørg AI'en og læg ændringerne på tegningen. */
async function draw(text, { video = false } = {}) {
  const s = S();
  let raw = "", shown = 0, shownN = 0;
  const base = s.scene;
  const onToken = (full) => {                       // figurerne tegnes frem, efterhånden som de bliver skrevet
    if (video) return;
    const adds = partialAdds(full), libs = partialList(full, "lib"); if (adds.length + libs.length <= shownN) return;
    shownN = adds.length + libs.length;
    const r = applyOps(base, expandLib({ objects: partialList(full, "objects"), add: adds, lib: libs }, base)); const now = performance.now();
    r.added.slice(shown).forEach((id) => born.set(id, now));
    shown = r.added.length; preview = r.scene; redraw();
  };
  try { raw = await generate(sketchPrompt(s.scene, text, { video, lib: LIB_NAMES, backs: BACK_NAMES }), { json: true, temperature: 0.4, max_tokens: video ? 2200 : 1800, onToken }); }
  catch (e) { preview = null; redraw(); setStatus("AI'en svarede ikke: " + (e.message || e)); return false; }
  preview = null;
  const ops = parseOps(raw);
  lastAi = { said: text, ops };
  if (!ops) { setStatus("Jeg forstod ikke svaret – sig det gerne igen"); return false; }
  undo = pushUndo(undo, s.scene);
  const r = applyOps(s.scene, expandLib(ops, s.scene));
  s.scene = r.scene; persist();
  const now = performance.now();
  r.added.forEach((id, i) => { if (i >= shown) born.set(id, now + (i - shown) * 70); });
  r.changed.forEach((id) => born.set(id, now));
  const t = R()?.querySelector("#skTitle"); if (t) t.textContent = s.scene.title || "Lærred";
  redraw();
  return true;
}

// ---------- 2D ----------
function paintShape(c, sh, k = 1) {
  if (k <= 0) return;
  c.save();
  c.globalAlpha *= Math.min(1, k);
  if (k < 1) { const [cx, cy] = center(sh); const z = 0.6 + 0.4 * k; c.translate(cx, cy); c.scale(z, z); c.translate(-cx, -cy); }
  c.lineJoin = "round"; c.lineCap = "round";
  if (sh.kind === "text") {
    c.font = `600 ${sh.size}px system-ui, sans-serif`; c.textAlign = "center"; c.textBaseline = "alphabetic"; c.fillStyle = sh.fill; c.fillText(sh.text, sh.x, sh.y);
  } else if (sh.kind === "line") {
    c.beginPath(); sh.points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.strokeStyle = sh.stroke !== "none" ? sh.stroke : sh.fill !== "none" ? sh.fill : "#fff"; c.lineWidth = sh.width; c.stroke();
  } else {
    const p = outline(sh, 64); c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath();
    if (sh.fill !== "none") { c.fillStyle = sh.fill; c.fill(); }
    if (sh.stroke !== "none" && sh.width > 0) { c.strokeStyle = sh.stroke; c.lineWidth = sh.width; c.stroke(); }
  }
  c.restore();
}

function background(c, scene) {
  if (paintBack(c, scene.back)) return;
  c.fillStyle = scene.bg || "#0b1220"; c.fillRect(0, 0, W, H);
  c.strokeStyle = "rgba(255,255,255,0.05)"; c.lineWidth = 1;
  for (let x = 50; x < W; x += 50) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
  for (let y = 50; y < H; y += 50) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
}

function redraw() {
  if (!R() || S().mode === "video") return;
  cancelAnimationFrame(raf);
  const cv = R().querySelector("#skCanvas"); if (!cv) return;
  const c = cv.getContext("2d");
  const tick = () => {
    if (!cv.isConnected) return;
    const scene = view(preview || S().scene), now = performance.now(); let busy = false;
    background(c, scene);
    if (!scene.shapes.length && !pen.pts) {
      c.fillStyle = "rgba(255,255,255,0.35)"; c.font = "500 30px system-ui, sans-serif"; c.textAlign = "center";
      c.fillText("Sig fx “tegn en raket”", W / 2, H / 2);
    }
    for (const sh of scene.shapes) {
      const b = born.get(sh.id), k = b == null ? 1 : (now - b) / 380;
      if (k < 1) busy = true; else if (b != null) born.delete(sh.id);
      paintShape(c, sh, Math.max(0, k));
    }
    if (pen.pts?.length > 1) paintShape(c, { kind: "line", points: pen.pts, stroke: pen.color, fill: "none", width: 8 });
    // den valgte ting: stiplet ramme + håndtag i hjørnet (træk for at gøre den større/mindre)
    const sc = preview || S().scene;
    const many = (sc.sel || []).filter((n) => sc.objects?.[n]);
    if (many.length > 1 && !pen.on) {
      c.save(); c.setLineDash([8, 6]); c.strokeStyle = "#ffd54f"; c.lineWidth = 3;
      for (const n of many) {   // mørk linje under den gule, så rammen også ses på himmel, sand og sne
        const b = objectBounds(sc, n), box = [b.x0 - 6, b.y0 - 6, b.w + 12, b.h + 12];
        c.save(); c.setLineDash([]); c.strokeStyle = "rgba(11,18,32,.65)"; c.lineWidth = 5; c.strokeRect(...box); c.restore(); c.strokeRect(...box);
      }
      const G = groupFrame(sc, many); c.setLineDash([]); c.strokeStyle = "rgba(255,213,79,.5)"; c.lineWidth = 2; c.strokeRect(G.x - 14, G.y - 14, G.w + 28, G.h + 28);
      c.fillStyle = "rgba(11,18,32,0.75)"; c.font = "600 18px system-ui, sans-serif"; c.textAlign = "left"; const label = `${many.length} valgt`, tw = c.measureText(label).width;
      c.fillRect(G.x - 14, G.y - 44, tw + 16, 26); c.fillStyle = "#ffe082"; c.fillText(label, G.x - 6, G.y - 25); c.restore();
    } else if (picked && sc.objects?.[picked] && !pen.on) {
      const b = objectBounds(sc, picked);
      c.save(); c.strokeStyle = "rgba(11,18,32,.65)"; c.lineWidth = 5; c.strokeRect(b.x0 - 8, b.y0 - 8, b.w + 16, b.h + 16);
      c.setLineDash([10, 7]); c.strokeStyle = "#4fc3f7"; c.lineWidth = 3; c.strokeRect(b.x0 - 8, b.y0 - 8, b.w + 16, b.h + 16); c.setLineDash([]);
      c.fillStyle = "#4fc3f7"; c.fillRect(b.x1 + 8 - 12, b.y1 + 8 - 12, 24, 24);
      // drej-håndtag: rund prik over midten
      c.strokeStyle = "#4fc3f7"; c.lineWidth = 3; c.beginPath(); c.moveTo(b.cx, b.y0 - 8); c.lineTo(b.cx, b.y0 - 34); c.stroke();
      c.beginPath(); c.arc(b.cx, b.y0 - 46, 13, 0, Math.PI * 2); c.fill();
      c.strokeStyle = "#0b1220"; c.lineWidth = 2.5; c.beginPath(); c.arc(b.cx, b.y0 - 46, 6.5, -Math.PI * 0.9, Math.PI * 0.55); c.stroke();
      c.fillStyle = "rgba(11,18,32,0.75)"; c.font = "600 18px system-ui, sans-serif"; c.textAlign = "left"; const label = picked; const tw = c.measureText(label).width;
      c.fillRect(b.x0 - 8, b.y0 - 36, tw + 16, 26); c.fillStyle = "#e3f2fd"; c.fillText(label, b.x0, b.y0 - 17); c.restore();
    }
    if (busy) raf = requestAnimationFrame(tick);
  };
  tick();
}

function wirePen(cv) {
  const at = (e) => { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; };
  cv.addEventListener("pointerdown", (e) => {
    if (S().mode !== "2d") return;
    if (!pen.on) return grab(e, at(e));
    cv.setPointerCapture?.(e.pointerId); pen.pts = [at(e)]; e.preventDefault();
  });
  cv.addEventListener("pointermove", (e) => {
    if (drag) return dragMove(at(e));
    if (!pen.pts) return; const p = at(e), l = pen.pts[pen.pts.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 4) { pen.pts.push(p); redraw(); }
  });
  // Tryk på en ting = vælg den (så er den "den", når du taler). Træk = flyt. Træk i det blå hjørne = større/mindre.
  function grab(e, p) {
    const s = S(), sc = s.scene;
    if (picked && sc.objects?.[picked]) {
      const b = objectBounds(sc, picked);
      if (Math.hypot(p[0] - b.cx, p[1] - (b.y0 - 46)) < 30) {
        const f = sc.objects[picked], c = [f.x + f.w / 2, f.y + f.h / 2];
        drag = { name: picked, mode: "turn", from: p, c, a0: Math.atan2(p[1] - c[1], p[0] - c[0]), base: sc, moved: false };
        cv.setPointerCapture?.(e.pointerId); e.preventDefault(); return;
      }
      if (Math.abs(p[0] - (b.x1 + 8)) < 30 && Math.abs(p[1] - (b.y1 + 8)) < 30) {
        drag = { name: picked, mode: "size", from: p, c: [b.x0, b.y0], d0: Math.max(20, Math.hypot(p[0] - b.x0, p[1] - b.y0)), base: sc, moved: false };   // øverste venstre hjørne står fast
        cv.setPointerCapture?.(e.pointerId); e.preventDefault(); return;
      }
    }
    const hit = objectAt(sc, p[0], p[1]);
    // vælg flere: knappen ☑︎ eller Shift; et tryk på en valgt ting starter et træk af dem alle
    if (multi || e.shiftKey) {
      let sel = (sc.sel || []).filter((n) => sc.objects[n]);
      if (!sel.length && picked && sc.objects[picked]) sel = [picked];
      if (hit && sel.includes(hit) && sel.length > 1) {
        drag = { names: sel, mode: "moveMany", from: p, base: sc, moved: false, tap: hit };
        cv.setPointerCapture?.(e.pointerId); e.preventDefault(); return;
      }
      if (hit) sel = sel.includes(hit) ? sel.filter((n) => n !== hit) : [...sel, hit];
      s.scene = { ...sc, sel, last: hit || sc.last }; picked = sel.length === 1 ? sel[0] : ""; persist();
      setStatus(sel.length > 1 ? `${sel.length} valgt – sig fx “flyt dem til venstre”, “gør dem større” eller “gruppér dem”` : sel.length ? `${sel[0]} valgt – tryk på flere` : "Tryk på de ting, der skal med");
      redraw(); return;
    }
    if (sc.sel?.length) s.scene = { ...sc, sel: [] };
    picked = hit || "";
    if (hit) { s.scene = { ...sc, last: hit }; drag = { name: hit, mode: "move", from: p, base: s.scene, moved: false }; cv.setPointerCapture?.(e.pointerId); e.preventDefault(); setStatus(`${hit[0].toUpperCase() + hit.slice(1)} valgt – træk, eller sig fx “gør den større”`); }
    redraw();
  }
  function dragMove(p) {
    const d = drag, dx = p[0] - d.from[0], dy = p[1] - d.from[1];
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    if (d.mode === "moveMany") { preview = applyOps(d.base, { transform: spreadTransform(d.base, d.names, { dx, dy }) }).scene; redraw(); return; }
    if (d.mode === "turn") {
      // drej om tingens midte; klik fast på hver 15. grad, når man er tæt på
      let deg = ((Math.atan2(p[1] - d.c[1], p[0] - d.c[0]) - d.a0) * 180) / Math.PI;
      const total = (d.base.objects[d.name].rot || 0) + deg, snap = Math.round(total / 15) * 15;
      if (Math.abs(total - snap) < 4) deg += snap - total;
      preview = applyOps(d.base, { transform: [{ name: d.name, rotate: deg }] }).scene; redraw(); return;
    }
    const t = d.mode === "move" ? { name: d.name, dx, dy } : { name: d.name, anchor: "corner", scale: Math.max(0.15, Math.min(8, Math.hypot(p[0] - d.c[0], p[1] - d.c[1]) / d.d0)) };
    preview = applyOps(d.base, { transform: [t] }).scene; redraw();
  }
  const end = () => {
    if (drag) {
      const d = drag; drag = null;
      if (d.mode === "moveMany" && !d.moved) {   // tryk (uden træk) på en valgt ting = fravælg den
        const s = S(), sel = (s.scene.sel || []).filter((n) => n !== d.tap); s.scene = { ...s.scene, sel }; persist(); redraw();
        setStatus(sel.length ? `${sel.length} valgt` : "Tryk på de ting, der skal med"); return;
      }
      if (d.moved && preview) { const s = S(); undo = pushUndo(undo, d.base); s.scene = { ...preview, last: d.name || d.names?.at(-1) }; preview = null; persist(); setStatus(d.mode === "move" || d.mode === "moveMany" ? "Flyttet" : d.mode === "turn" ? `Drejet til ${Math.round((((s.scene.objects[d.name]?.rot || 0) % 360) + 360) % 360)}°` : "Størrelse ændret"); }
      else persist();
      redraw(); return;
    }
    if (!pen.pts) return;
    const p = pen.pts; pen.pts = null;
    if (p.length > 1) {
      const step = Math.max(1, Math.ceil(p.length / 78));       // højst 80 punkter pr. streg
      const s = S(); undo = pushUndo(undo, s.scene);
      s.scene = applyOps(s.scene, { add: [{ kind: "line", id: "streg", points: p.filter((_, i) => i % step === 0 || i === p.length - 1), stroke: pen.color, width: 8, label: "din streg" }] }).scene;
      persist();
    }
    redraw();
  };
  cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
}

// ---------- Skift mellem tegning, 3D og video ----------
function showMode(mode, { silent = false } = {}) {
  const s = S(); s.mode = mode; persist();
  if (!R()) return;
  R().querySelectorAll("[data-skmode]").forEach((b) => { const on = b.dataset.skmode === mode; b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
  R().dataset.mode = mode;
  const cv = R().querySelector("#skCanvas"), box = root.querySelector("#sk3d");
  stopVideo();
  if (mode === "3d") { cv.hidden = true; box.hidden = false; build3d(); if (!silent) setStatus("3D – træk for at dreje"); return; }
  stopThree(); box.hidden = true; cv.hidden = false;
  if (mode === "video") { if (!silent) playVideo(); return; }
  redraw(); if (!silent) setStatus("Tegning");
}

// ---------- 3D (three.js) ----------
function stopThree() {
  if (!three) return;
  cancelAnimationFrame(three.raf); try { three.renderer.dispose(); } catch {}
  three.ro?.disconnect(); three = null;
}

async function build3d() {
  const box = R()?.querySelector("#sk3d"); if (!box) return;
  let T;
  try { T = await import(/* @vite-ignore */ THREE_URL); }
  catch { box.innerHTML = `<p class="sk-3dmsg">3D kunne ikke hentes – tjek internetforbindelsen.</p>`; box.dataset.ready = "fejl"; return; }
  if (!R() || S().mode !== "3d") return;
  const model = to3d(view(S().scene));
  if (!three) {
    box.innerHTML = "";
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    box.appendChild(renderer.domElement);
    const scene = new T.Scene(); scene.background = new T.Color(backColor(S().scene));
    const camera = new T.PerspectiveCamera(40, 1, 1, 20000);
    scene.add(new T.HemisphereLight(0xffffff, 0x223344, 1.1));
    const sun = new T.DirectionalLight(0xffffff, 1.4); sun.position.set(400, 700, 900); scene.add(sun);
    renderer.shadowMap.enabled = true; sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -1400, right: 1400, top: 1400, bottom: -1400, near: 10, far: 4500 }); sun.shadow.bias = -0.002;
    const group = new T.Group(), world = new T.Group(); scene.add(group, world);
    three = { T, renderer, scene, camera, group, world, bodies: [], t0: performance.now(), yaw: -0.5, pitch: 0.18, spin: true, raf: 0 };
    renderer.domElement.addEventListener("pointerdown", (e) => { drag3d = [e.clientX, e.clientY, three.yaw, three.pitch]; three.spin = false; });
    if (!wired3d) {                       // kun én gang – ellers hober lytterne sig op, hver gang 3D åbnes
      wired3d = true;
      addEventListener("pointermove", (e) => { if (!drag3d || !three) return; three.yaw = drag3d[2] + (e.clientX - drag3d[0]) * 0.01; three.pitch = Math.max(-1.2, Math.min(1.2, drag3d[3] + (e.clientY - drag3d[1]) * 0.01)); });
      addEventListener("pointerup", () => { drag3d = null; });
    }
    const fit = () => { const w = box.clientWidth || 600, h = Math.round(w * (H / W)); renderer.setSize(w, h, false); renderer.domElement.style.width = "100%"; renderer.domElement.style.height = "auto"; camera.aspect = w / h; camera.updateProjectionMatrix(); };
    three.ro = new ResizeObserver(fit); three.ro.observe(box); fit();
    three.fit = fit;
    const quality = (lv) => {
      renderer.setPixelRatio(lv >= 1 ? 1 : Math.min(2, devicePixelRatio || 1)); fit();
      const sh = lv < 2; if (renderer.shadowMap.enabled !== sh) { renderer.shadowMap.enabled = sh; sun.castShadow = sh; scene.traverse((x) => { if (x.material) x.material.needsUpdate = true; }); }
    };
    const loop = () => {
      if (!three || !box.isConnected) return stopThree();
      const now = performance.now(), dt = now - (three.lastT || now); three.lastT = now;
      if (!recording && dt > 0 && dt < 1000) {                            // hakker det, skruer 3D selv ned
        three.ms = (three.ms || 0) + dt; three.n = (three.n || 0) + 1;
        if (three.n >= 40) { const lv = easier(three.ms / three.n, three.level || 0); three.ms = three.n = 0; if (lv !== (three.level || 0)) { three.level = lv; quality(lv); } }
      }
      if (three.orbit) three.yaw = three.orbit.yaw + Math.PI * 2 * Math.min(1, (now - three.t0) / three.orbit.len);   // film uden bevægelser: én omgang rundt om tegningen
      else if (three.spin) three.yaw += Math.min(0.02, 0.00036 * dt);
      const d = three.dist || 1500, S3 = three.scene3;
      if (three.floor) three.pitch = Math.max(0.03, three.pitch);        // ikke ned under jorden
      if (S3?.acts?.length) {                                            // tingene bevæger sig også i 3D
        const k = (((performance.now() - three.t0) / 1000) % (S3.seconds || 6)) / (S3.seconds || 6);
        S3.acts.forEach((a, i) => {
          const m = three.bodies[a.name], f = S3.objects?.[a.name]; if (!m || !f) return;
          if (a.act === "blink") { const o = 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(Math.PI * 8 * (a.laps || 1) * k)); m.traverse((x) => { if (x.material) { x.material.transparent = true; x.material.opacity = o; } }); return; }
          const b = moveBody(f, a, k, a.name, i), h = m.userData.home;
          m.position.set(h[0] + b.dx, h[1] + b.dy, b.dz); m.rotation.set(0, b.yaw, b.roll, "YXZ"); m.scale.set(b.sx, b.sy, 1);
          for (const x of m.userData.alive || []) x.rotation.set(...partTurn(x.userData.how, k, a.laps, x.userData.side));
        });
      }
      camera.position.set(Math.sin(three.yaw) * Math.cos(three.pitch) * d, Math.sin(three.pitch) * d, Math.cos(three.yaw) * Math.cos(three.pitch) * d);
      camera.lookAt(0, 0, 0); renderer.render(scene, camera); three.raf = requestAnimationFrame(loop);
    };
    loop();
  }
  // Byg modellen (igen) af den nuværende tegning
  const { group, world } = three, s3 = S().scene;
  for (const g of [group, world]) { g.traverse((m) => { m.geometry?.dispose(); m.material?.map?.dispose(); m.material?.dispose(); }); g.clear(); }
  // hver ting er sin egen gruppe med midten i nul, så hele tingen kan flytte sig, dreje og vende
  const bodies = {}; three.bodies = bodies; three.scene3 = s3;
  const bodyOf = (name) => {
    const f = name && s3.objects?.[name]; if (!f) return group;
    if (!bodies[name]) { const g = new T.Group(), h = [f.x + f.w / 2 - model.cx, model.cy - f.y - f.h / 2]; g.userData.home = h; g.position.set(h[0], h[1], 0); group.add(g); bodies[name] = g; }
    return bodies[name];
  };
  for (const p of model.parts) {
    const act = s3.acts?.find((a) => a.name === p.group), life = act && partLife(p.group, act.act, p.id), xs = p.points.map((q) => q[0]), ys = p.points.map((q) => q[1]);
    // omdrejningspunktet: hjulets midte, benets hofte, fuglens skulder, sommerfuglens krop
    const mid = (Math.min(...xs) + Math.max(...xs)) / 2, piv = !life ? [0, 0] : life.at ? (([x, y]) => [x - model.cx, model.cy - y])(toCanvas(s3.objects[p.group], ...life.at)) : [mid, life.how === "ben" ? Math.max(...ys) : (Math.min(...ys) + Math.max(...ys)) / 2];
    const shape = new T.Shape(p.points.map(([x, y]) => new T.Vector2(x - piv[0], y - piv[1])));
    const bev = Math.min(6, p.depth * 0.15);
    const geo = new T.ExtrudeGeometry(shape, { depth: p.depth, bevelEnabled: p.depth > 12, bevelThickness: bev, bevelSize: bev * 0.8, bevelSegments: 2, curveSegments: 8 });
    const lit = glows(p.group), mat = lit ? new T.MeshBasicMaterial({ color: p.color }) : new T.MeshStandardMaterial({ color: p.color, roughness: 0.6, metalness: 0.05 });
    const mesh = new T.Mesh(geo, mat), body = bodyOf(p.group), home = body.userData.home || [0, 0];
    mesh.position.set(piv[0] - home[0], piv[1] - home[1], p.z); mesh.castShadow = !lit; mesh.receiveShadow = !lit; body.add(mesh);
    if (life) {
      const live = (body.userData.alive ||= []), add = (m, side) => { m.userData.how = life.how; m.userData.side = side; live.push(m); };
      add(mesh, life.how === "ben" ? (/2$/.test(p.id) ? -1 : 1) : life.how === "fold" ? (mid < piv[0] ? 1 : -1) : 1);
      if (life.how === "vinge") { const w2 = mesh.clone(); w2.material = mat.clone(); w2.geometry = geo.clone(); w2.position.z = -p.z - p.depth; body.add(w2); add(w2, -1); }   // en vinge på hver side
      if (life.how === "hjul") { const r = (Math.max(...xs) - Math.min(...xs)) / 2; for (const a of [0, Math.PI / 2]) { const bar = new T.Mesh(new T.BoxGeometry(r * 1.8, r * 0.28, p.depth + 6), new T.MeshStandardMaterial({ color: "#455a64" })); bar.rotation.z = a; bar.position.z = p.depth / 2 + 2; mesh.add(bar); } }
    }
  }
  three.scene.background = new T.Color(backColor(S().scene));
  const line = groundLine(view(s3)); three.floor = line != null;
  world.add(landscape(T, s3.back, line == null ? 0 : model.cy - line));
  three.scene.fog = line == null ? null : new T.Fog(hazeOf(s3.back), 3200, 8800);
  three.dist = Math.max(model.size * 1.35 + 300, s3.back || s3.acts?.length ? 1150 : 0);
  box.dataset.ready = String(model.parts.length);
}

// ---------- Video ----------
function stopVideo() { cancelAnimationFrame(video.raf); video.raf = 0; }

function drawFrame(c, raw, t) {
  const scene = view(moveScene(raw, t));
  background(c, scene);
  const f = frameAt(scene, t);
  const back = (sh) => !!sh.group && !!scene.behind?.includes(sh.group);
  const paint = (sh) => {
    const m = f.get(sh.id); if (!m || m.alpha <= 0) return;
    const [cx, cy] = center(sh);
    c.save(); c.globalAlpha = m.alpha;
    c.translate(cx + m.dx, cy + m.dy); c.rotate((m.rot * Math.PI) / 180); c.scale(m.scale, m.scale); c.translate(-cx, -cy);
    paintShape(c, sh, 1); c.restore();
  };
  if (scene.behind?.length) { c.save(); c.beginPath(); c.rect(0, 0, W, scene.horizon); c.clip(); scene.shapes.filter(back).forEach(paint); c.restore(); }   // solen står op bag græsset
  scene.shapes.filter((sh) => !back(sh)).forEach(paint);
}

function playVideo() {
  if (!R()) return;
  stopVideo();
  const cv = R().querySelector("#skCanvas"), c = cv.getContext("2d"), scene = S().scene, len = (scene.seconds || 6) + (scene.acts?.length ? 0 : 0.8);   // bevægelser kører i ring uden pause
  video.start = performance.now();
  const tick = (now) => {
    if (!cv.isConnected || S().mode !== "video") return;
    const t = ((now - video.start) / 1000) % len;
    drawFrame(c, scene, Math.min(t, scene.seconds || 6));
    video.raf = requestAnimationFrame(tick);
  };
  video.raf = requestAnimationFrame(tick);
}

/** Hvilket videoformat kan browseren optage? Ren funktion (til test). */
export function pickMime(isSupported) {
  return ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((m) => { try { return isSupported(m); } catch { return false; } }) || "";
}

function download(blob, name) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** as: "video" | "image" | "" (så er det det, man ser: film i videoen, og i 3D når noget bevæger sig – ellers et billede). */
async function saveIt(as = "") {
  const s = S(); if (!s.scene.shapes.length) return setStatus("Der er ikke noget at gemme endnu");
  if (recording) return setStatus("Vent lidt – jeg optager stadig");
  if (s.mode === "3d" && three) {
    if (as === "video" || (!as && s.scene.acts?.length)) return record3d();
    three.renderer.render(three.scene, three.camera);
    return new Promise((r) => three.renderer.domElement.toBlob((b) => { if (b) download(b, fileName(s.scene, "png")); setStatus("Billedet af 3D-modellen er gemt"); r(); }, "image/png"));
  }
  if (as === "video" && s.mode !== "video") { showMode("video", { silent: true }); playVideo(); return recordVideo(); }
  if (s.mode === "video" && as !== "image") return recordVideo();
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const c = cv.getContext("2d");
  background(c, s.scene); view(s.scene).shapes.forEach((sh) => paintShape(c, sh, 1));
  return new Promise((r) => cv.toBlob((b) => { if (b) download(b, fileName(s.scene, "png")); setStatus("Tegningen er gemt"); r(); }, "image/png"));
}

/** Optag et canvas i "len" sekunder og gem filmen. frame(t) tegner billedet (udelades, når canvas selv tegner). */
async function record(cv, len, frame) {
  const mime = pickMime((m) => globalThis.MediaRecorder?.isTypeSupported?.(m));
  if (!mime || !cv.captureStream) return setStatus("Denne browser kan ikke optage video – sig “gem billedet” i stedet");
  recording = true;
  try {
    const stream = cv.captureStream(30), chunks = [], rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5_000_000 });
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((r) => (rec.onstop = r));
    rec.start(250);
    const t0 = performance.now(); let shown = -1;
    await new Promise((r) => { const tick = (now) => { const t = Math.max(0, (now - t0) / 1000), left = Math.ceil(len - t); frame?.(t); if (left !== shown && left > 0) { shown = left; setStatus(`Optager filmen … ${left} sek.`); } if (t < len) requestAnimationFrame(tick); else r(); }; requestAnimationFrame(tick); });
    rec.stop(); await done; stream.getTracks().forEach((x) => x.stop());
    const blob = new Blob(chunks, { type: mime.split(";")[0] }), name = fileName(S().scene, mime.includes("mp4") ? "mp4" : "webm");
    download(blob, name); lastFilm = { blob, name };
    // på telefonen: ét tryk mere åbner Del-arket, så filmen kan gemmes i Fotos (browseren kræver et rigtigt tryk)
    let can = false; try { can = /iP(hone|ad|od)|Android/.test(navigator.userAgent) && !!navigator.canShare?.({ files: [new File([blob], name, { type: blob.type })] }); } catch {}
    const btn = R()?.querySelector('[data-sk="share"]'); if (btn) btn.hidden = !can;
    setStatus(can ? "Filmen er gemt – tryk “Del film” for at lægge den i Fotos" : "Filmen er gemt");
  } finally { recording = false; }
}
async function recordVideo() {
  const scene = S().scene, cv = document.createElement("canvas"); cv.width = W; cv.height = H; const c = cv.getContext("2d");
  drawFrame(c, scene, 0);
  return record(cv, (scene.seconds || 6) + (scene.acts?.length ? 0 : 0.6), (t) => drawFrame(c, scene, Math.min(t, scene.seconds || 6)));
}
/** 3D som film: tingenes bevægelse én gang igennem – eller en hel omgang rundt om tegningen, hvis alt står stille. */
async function record3d() {
  const me = three, s3 = S().scene, moving = !!s3.acts?.length, len = moving ? s3.seconds || 6 : 8, cv = me.renderer.domElement, ratio = me.renderer.getPixelRatio();
  me.renderer.setPixelRatio(1); me.renderer.setSize(W, H, false);            // samme størrelse film på telefon og computer
  const spun = me.spin; if (spun) { me.spin = false; me.yaw = -0.45; me.pitch = 0.18; }   // har René ikke selv drejet, filmes der forfra
  me.t0 = performance.now(); if (!moving) me.orbit = { yaw: me.yaw, len: len * 1000 };
  try { await record(cv, len); }
  finally { me.orbit = null; if (three === me) { me.spin = spun; me.renderer.setPixelRatio(ratio); me.fit(); } }
}

/** Til test: hvor er tingene i 3D lige nu? */
export const bodies3d = () => Object.fromEntries(Object.entries(three?.bodies || {}).map(([n, m]) => [n, [...m.position.toArray().map((x) => Math.round(x * 10) / 10), +m.rotation.y.toFixed(2)]]));
/** Til test og fejlfinding: nuværende scene og tilstand. */
export const snapshot = () => ({ mode: S().mode, scene: S().scene, pending, bounds: bounds(view(S().scene)), shapes: view(S().scene).shapes, lastAi });
