// Fotostudiet: regner de valgte billeder på telefonen, viser dem blive til, og gemmer dem i Fotos eller tegningssættet.
import { esc } from "./core.js";
import { fotoScene } from "./foto-blender.js";
import { kanRegne, regn } from "./foto-gpu.js";

/** Størrelser, som en telefon kan holde til. prik = omgange med lys. */
export const STR = { hurtig: { navn: "Hurtig prøve", w: 960, h: 540, prik: 32 }, god: { navn: "God", w: 1600, h: 900, prik: 90 }, bedst: { navn: "Bedst, tager længst", w: 1920, h: 1080, prik: 240 } };
/** Billedets mål til et kamera. Din egen vinkel får skærmens facon – også på højkant. */
export function maalTil(kam, K) { const a = kam.asp ? Math.min(2.2, Math.max(0.5, kam.asp)) : K.w / K.h, w = Math.sqrt(K.w * K.h * a); return { w: Math.round(w / 8) * 8, h: Math.round(w / a / 8) * 8 }; }
const tid = (s) => (s < 60 ? `${Math.max(1, Math.round(s))} sek.` : `${Math.floor(s / 60)} min. ${String(Math.round(s % 60)).padStart(2, "0")} sek.`);

/** Åbn studiet. valg: { billeder, vejr, kvalitet, egen, navn }. iSaet(dataUrl, titel) lægger et billede i tegningssættet. */
export async function aabnFoto(m, valg, { iSaet, toast = () => {} } = {}) {
  document.getElementById("fotoVis")?.remove(); const fejl = kanRegne(), foer = document.activeElement, ov = document.createElement("div"), stop = new AbortController(); ov.id = "fotoVis"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "Fotostudie");
  ov.innerHTML = `<div class="fv-top"><b class="fv-titel">Gør klar …</b><button type="button" class="fv-luk" aria-label="Luk">✕</button></div><div class="fv-scene"><canvas></canvas><img alt="" hidden/></div><div class="fv-bund"><div class="fv-frem" role="progressbar" aria-label="Fremdrift" aria-valuemin="0" aria-valuemax="100"><i></i></div><p class="fv-txt" aria-live="polite">Hold Jarvis åben, mens billedet regnes.</p><div class="fv-rk" hidden></div><div class="fv-kn"><button type="button" class="btn sub" data-fv-stop>Færdig med dette</button><button type="button" class="btn" data-fv-gem hidden>Gem billedet</button><button type="button" class="btn sub" data-fv-saet hidden>Læg i tegningssæt</button></div></div>`;
  document.body.appendChild(ov); const $ = (s) => ov.querySelector(s), txt = (t) => { $(".fv-txt").textContent = t; }, faerdig = []; let nu = null, vist = -1, laas = null;
  const luk = () => { stop.abort(); nu?.abort(); faerdig.forEach((f) => URL.revokeObjectURL(f.url)); laas?.release?.().catch(() => {}); removeEventListener("keydown", tast, true); ov.remove(); foer?.focus?.(); }, tast = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); luk(); } };
  addEventListener("keydown", tast, true); $(".fv-luk").onclick = luk; $(".fv-luk").focus();
  if (fejl) { txt(`${fejl} Brug i stedet filen til Blender på en computer.`); $("[data-fv-stop]").hidden = true; $(".fv-titel").textContent = "Billederne kan ikke laves her"; return; }
  try { laas = await navigator.wakeLock?.request("screen"); } catch {}
  const vis = (i) => { vist = i; const f = faerdig[i], im = $(".fv-scene img"); im.hidden = !f; $("canvas").hidden = !!f; if (f) { im.src = f.url; im.alt = f.titel; } $("[data-fv-gem]").hidden = $("[data-fv-saet]").hidden = !f; if (!iSaet) $("[data-fv-saet]").hidden = true; $(".fv-rk").hidden = !faerdig.length; $(".fv-rk").innerHTML = faerdig.map((q, k) => `<button type="button" data-fv-i="${k}" aria-pressed="${k === i}" aria-label="${esc(q.titel)}"><img src="${q.url}" alt=""/></button>`).join("") + (nu ? `<button type="button" data-fv-i="-1" aria-pressed="${i < 0}">Regner …</button>` : ""); $(".fv-rk").querySelectorAll("[data-fv-i]").forEach((b) => (b.onclick = () => vis(+b.dataset.fvI))); };
  $("[data-fv-stop]").onclick = () => nu?.abort();
  $("[data-fv-gem]").onclick = async () => { const f = faerdig[vist]; if (!f) return; if (navigator.canShare?.({ files: [f.fil] }) && /iP(hone|ad|od)|Android|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 0) { try { await navigator.share({ files: [f.fil] }); } catch (e) { if (e.name !== "AbortError") toast("Billedet kunne ikke deles"); } return; } const a = document.createElement("a"); a.href = f.url; a.download = f.fil.name; a.click(); };
  $("[data-fv-saet]").onclick = () => { const f = faerdig[vist]; if (f) { const r = new FileReader(); r.onload = () => { iSaet(r.result, f.titel); toast("Billedet er lagt i tegningssættet"); }; r.readAsDataURL(f.fil); } };
  try {
    await new Promise((r) => setTimeout(r, 40)); const K = STR[valg.kvalitet] || STR.god, S = await fotoScene(m, valg), cv = $("canvas"), N = S.kameraer.length; const nv = String(valg.navn || "Hus").replace(/[^\p{L}\d ._-]/gu, "").trim() || "Hus";
    for (let i = 0; i < N && !stop.signal.aborted; i++) {
      const k = S.kameraer[i], M = maalTil(k, K); nu = new AbortController(); $(".fv-titel").textContent = N > 1 ? `${k.titel} (${i + 1} af ${N})` : k.titel; $("[data-fv-stop]").hidden = false; if (vist < 0) vis(-1); else vis(vist); txt("Bygger huset op …"); let sidst = 0;
      const r = await regn(cv, S, k, { ...M, prik: K.prik, signal: nu.signal, frem: (a, s, n) => { const t = performance.now(); if (t - sidst < 250) return; sidst = t; $(".fv-frem i").style.width = `${a * 100}%`; $(".fv-frem").setAttribute("aria-valuenow", Math.round(a * 100)); txt(n < 2 ? "Regner lyset …" : `Bliver skarpere for hver omgang. Cirka ${tid((s / a) * (1 - a))} tilbage.`); } });
      if (stop.signal.aborted) return; if (!r.omgange) continue; const fil = await new Promise((ok) => cv.toBlob((b) => ok(new File([b], `${nv} - ${k.titel.replace(/,/g, "")}.jpg`, { type: "image/jpeg" })), "image/jpeg", 0.93)); faerdig.push({ titel: k.titel, fil, url: URL.createObjectURL(fil), sek: r.sek }); if (i === N - 1) nu = null; vis(faerdig.length - 1);
    }
    nu = null; $("[data-fv-stop]").hidden = true; $(".fv-frem i").style.width = "100%"; if (faerdig.length) { vis(faerdig.length - 1); $(".fv-titel").textContent = faerdig.length > 1 ? `${faerdig.length} billeder` : faerdig[0].titel; txt(`Regnet på ${tid(faerdig.reduce((s, f) => s + f.sek, 0)).replace(/\.$/, "")}.${S.mangler.length ? ` Mangler: ${S.mangler.join("; ")}.` : ""}`); } else { $(".fv-titel").textContent = "Stoppet"; txt("Der blev ikke lavet noget billede."); }
  } catch (e) { nu = null; if (ov.isConnected) { $("[data-fv-stop]").hidden = true; $(".fv-titel").textContent = "Det gik ikke"; txt(e.message); } }
}
