// Siden "Animationer": vælg en af de 30 skabeloner, skriv din egen tekst og dine tal, se den spille – og gem som video eller billede.
// Alt sker på enheden (canvas). Video optages med browserens egen optager; findes den ikke, kan du stadig gemme et billede.
import { $, esc, generate, save, state, toast } from "./core.js";
import { ANIMS, W, H, byId, drawFrame, norm } from "./anim.js";
import { animVoicePrompt, applyAnimVoice, quickAnim } from "./anim-voice.js";
import { queue as voiceQueue, register as registerVoice } from "./live-voice.js";

const S = () => (state.settings.anim ||= { id: "overskrift", data: {} });
let raf = 0, started = 0, lastView = null;

// Stemmen: når siden er åben, ændrer hver sætning animationen med det samme ("skriv Sommerudsalg som titel", "skift til klaptavle").
const voiceQ = voiceQueue();
registerVoice({ name: "animationer", live: () => !!document.getElementById("animCv"), hear: (text) => voiceQ(() => animHear(text)) });

async function animHear(text) {
  const said = (t) => { const el = document.getElementById("animSaid"); if (el) el.textContent = t; };
  said(`“${text}” …`);
  const q = quickAnim(text), s = S();
  if (q?.kind === "save") return document.getElementById("animRec")?.click();
  if (q?.kind === "png") return document.getElementById("animPng")?.click();
  if (q?.kind === "play") return document.getElementById("animPlay")?.click();
  if (q?.kind === "template") { s.id = q.id; save("settings"); if (lastView?.isConnected) renderAnim(lastView); return said(`Skiftet til ${byId(q.id)?.navn}`); }
  let raw = "";
  try { raw = await generate(animVoicePrompt(s.id, s.data, text), { json: true, temperature: 0.3, max_tokens: 500 }); }
  catch (e) { return said("AI'en svarede ikke: " + (e.message || e)); }
  let ops = null; try { ops = JSON.parse(String(raw).slice(String(raw).indexOf("{"), String(raw).lastIndexOf("}") + 1)); } catch {}
  const r = applyAnimVoice(s.id, s.data, ops);
  if (!r.changed.length) return said(`Jeg forstod ikke, hvad der skulle ændres i “${text}”`);
  s.id = r.id; s.data = r.data; save("settings");
  if (lastView?.isConnected) renderAnim(lastView);
  said(`Ændret: ${r.changed.join(", ")}`);
}

/** Hvilket videoformat kan denne browser optage? Ren funktion (til test). */
export function pickMime(isSupported) {
  return ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((m) => { try { return isSupported(m); } catch { return false; } }) || "";
}
export const fileName = (a, ext) => `${(a?.navn || "animation").toLowerCase().replace(/[^a-z0-9æøå]+/g, "-").replace(/^-|-$/g, "")}.${ext}`;

function play(canvas, loop = true) {
  cancelAnimationFrame(raf); started = performance.now();
  const c = canvas.getContext("2d"), s = S(), a = byId(s.id) || ANIMS[0], ms = a.sek * 1000, hold = 900;
  const still = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const tick = (now) => {
    if (!canvas.isConnected) return;
    const el = (now - started) % (ms + hold);
    drawFrame(c, s.id, still ? 1 : Math.min(1, el / ms), s.data);
    if (!still && (loop || now - started < ms + hold)) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

function download(blob, name) {
  const u = URL.createObjectURL(blob), l = document.createElement("a");
  l.href = u; l.download = name; document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000);
}

async function record(canvas, btn) {
  const mime = globalThis.MediaRecorder && canvas.captureStream ? pickMime((m) => MediaRecorder.isTypeSupported(m)) : "";
  if (!mime) return toast("Denne browser kan ikke optage video herfra – brug “Gem billede” eller en skærmoptagelse");
  const s = S(), a = byId(s.id) || ANIMS[0], c = canvas.getContext("2d"), ms = a.sek * 1000 + 800;
  cancelAnimationFrame(raf); btn.disabled = true; btn.textContent = "Optager …";
  const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: mime, videoBitsPerSecond: 6_000_000 }), parts = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const done = new Promise((r) => (rec.onstop = r));
  const t0 = performance.now();
  rec.start();
  await new Promise((r) => { const f = (now) => { const el = now - t0; drawFrame(c, s.id, Math.min(1, el / (a.sek * 1000)), s.data); el < ms && canvas.isConnected ? requestAnimationFrame(f) : r(); }; requestAnimationFrame(f); });
  rec.stop(); await done;
  btn.disabled = false; btn.textContent = "Gem video";
  if (parts.length) { download(new Blob(parts, { type: mime.split(";")[0] }), fileName(a, mime.includes("mp4") ? "mp4" : "webm")); toast("Videoen er gemt"); } else toast("Optagelsen blev tom – prøv igen");
  play(canvas);
}

const thumb = (a, on) => `<button class="anim-th${on ? " on" : ""}" data-anim="${a.id}" type="button" aria-pressed="${on}"><canvas width="${W / 3}" height="${H / 3}" data-th="${a.id}"></canvas><span>${esc(a.navn)}</span></button>`;

export function renderAnim(view) {
  lastView = view;
  const s = S(), a = byId(s.id) || ANIMS[0], d = s.data || {};
  view.innerHTML = `<h2>Animationer</h2>
    <p class="muted" style="margin-top:-6px">30 skabeloner. Vælg én, skriv din egen tekst, og gem den som video til Reels, Shorts eller en præsentation.</p>
    <p class="muted anim-said" id="animSaid" aria-live="polite" style="font-size:12.5px;min-height:1.2em">🎤 Tryk på kuglen og sig fx “titlen skal være Sommerudsalg”, “tilføj gratis fragt” eller “skift til klaptavle”.</p>
    <div class="anim-wrap">
      <div class="anim-stage card"><canvas id="animCv" width="${W}" height="${H}" aria-label="Forhåndsvisning af ${esc(a.navn)}"></canvas>
        <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn sm" id="animPlay" type="button">Afspil igen</button><button class="btn sm" id="animRec" type="button">Gem video</button><button class="btn sub sm" id="animPng" type="button">Gem billede</button></div></div>
      <form class="card anim-form" id="animForm"><h3 style="margin-top:0" id="animName">${esc(a.navn)}</h3>
        <label>Titel<input name="titel" value="${esc(d.titel || "")}" placeholder="${esc(a.eks.titel || "")}" maxlength="60" autocomplete="off"></label>
        <label>Undertekst<input name="under" value="${esc(d.under || "")}" placeholder="${esc(a.eks.under || "")}" maxlength="80" autocomplete="off"></label>
        <label>Punkter (ét pr. linje, højst 6)<textarea name="punkter" rows="4" placeholder="${esc((a.eks.punkter || []).join("\n"))}">${esc([].concat(d.punkter || []).join("\n"))}</textarea></label>
        <label>Tal (adskilt med mellemrum)<input name="tal" value="${esc([].concat(d.tal || []).join(" "))}" placeholder="${esc((a.eks.tal || []).join(" "))}" inputmode="decimal" autocomplete="off"></label>
        <p class="muted" style="font-size:12px;margin:6px 0 0">Tomme felter bruger eksemplet. Ikke alle skabeloner bruger alle felter.</p></form>
    </div>
    <h3>Vælg skabelon</h3><div class="anim-grid" id="animGrid">${ANIMS.map((x) => thumb(x, x.id === a.id)).join("")}</div>`;
  const cv = $("#animCv", view), form = $("#animForm", view);
  view.querySelectorAll("[data-th]").forEach((t) => { const c = t.getContext("2d"); c.setTransform(1 / 3, 0, 0, 1 / 3, 0, 0); drawFrame(c, t.dataset.th, 1, {}); });
  const read = () => { const f = new FormData(form); s.data = { titel: f.get("titel").trim(), under: f.get("under").trim(), punkter: String(f.get("punkter")).split("\n").map((x) => x.trim()).filter(Boolean), tal: String(f.get("tal")).trim() }; save("settings"); };
  form.addEventListener("input", () => { read(); play(cv); });
  form.addEventListener("submit", (e) => e.preventDefault());
  $("#animGrid", view).addEventListener("click", (e) => { const b = e.target.closest("[data-anim]"); if (!b) return; s.id = b.dataset.anim; save("settings"); renderAnim(view); view.querySelector("#animCv")?.scrollIntoView({ block: "center", behavior: "smooth" }); });
  $("#animPlay", view).onclick = () => play(cv);
  $("#animRec", view).onclick = (e) => record(cv, e.currentTarget);
  $("#animPng", view).onclick = () => { cancelAnimationFrame(raf); drawFrame(cv.getContext("2d"), s.id, 1, s.data); cv.toBlob((b) => { if (b) download(b, fileName(byId(s.id), "png")); play(cv); }, "image/png"); };
  play(cv);
}

/** Chat-værktøj: vælg skabelon ud fra ord, læg tekst/tal ind og åbn siden. */
export async function animateTool(a, deps) {
  const { pick } = await import("./anim.js");
  const id = byId(a.type)?.id || pick(`${a.type || ""} ${a.beskrivelse || ""}`) || "overskrift", t = byId(id), s = S();
  s.id = id; s.data = { titel: String(a.titel || "").slice(0, 60), under: String(a.under || a.tekst || "").slice(0, 80), punkter: [].concat(a.punkter || []).map(String).slice(0, 6), tal: [].concat(a.tal || []).join(" ") };
  save("settings");
  const d = norm(s.data, t.eks);
  deps.go?.("animationer");
  return { ok: true, text: `Animationen "${t.navn}" er klar${d.titel ? ` med titlen "${d.titel}"` : ""}. Den spiller nu under Animationer – tryk "Gem video" for at gemme den. Du kan skifte mellem ${ANIMS.length} skabeloner samme sted.` };
}
