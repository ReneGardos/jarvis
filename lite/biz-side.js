// Forretningsmotoren: en testside på nettet, der selv tæller besøg og tilmeldinger (serveren: app/services/testsider.py).
// Intet lægges ud uden et tryk på knappen, og mailadresserne vises kun i kortet: de gemmes ikke i projektet og gives aldrig til AI.
import { api, cachedUser, isConnected } from "./account.js";
import { esc, state } from "./core.js";
const tx = (v, n = 300) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n), safe = (u) => (/^https:\/\//i.test(u || "") || /^http:\/\/(?:localhost|127\.)/i.test(u || "") ? esc(u) : "");
const knap = (t, d, c = "sub") => `<button type="button" class="btn ${c} sm" ${d}>${esc(t)}</button>`;
/** Forslag til felterne ud fra projektet. Kun det, der allerede står dér. */
export function forslag(p, bruger = {}) {
  const l = p.trin?.salg?.data?.vaerditilbud || p.trin?.ide?.data?.vaerditilbud, f = (Array.isArray(l) ? l : l ? [l] : []).map((x) => tx(x, 110)).slice(0, 3);
  return { overskrift: tx(p.navn, 90), tekst: tx(p.ide, 380), fordele: f, pris: p.antagelser?.pris ? `${Math.round(p.antagelser.pris).toLocaleString("da-DK")} kr${p.antagelser.model === "abonnement" ? " om måneden" : ""}` : "", afsender: tx(bruger.firma || bruger.navn, 80), mail: tx(bruger.email, 200) };
}
export function sideHtml(p) {
  const s = p.testside; if (s) return `<p><a href="${safe(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.url.replace(/^https?:\/\//, ""))}</a></p><p>Del linket med dem, du tror vil købe. Siden tæller selv, og du får besked ved hver tilmelding.</p><div class="ec-acts">${knap("Kopiér linket", `data-bz="sidekopi:${esc(p.id)}"`)}${knap("Hent de nyeste tal", `data-bz="sidetal:${esc(p.id)}"`, "")}${knap("Luk siden", `data-bz="sideluk:${esc(p.id)}"`)}</div><div data-tilmeldte></div>`;
  return `<p>Jarvis lægger en lille side på nettet, der tæller besøg og tager imod tilmeldinger. Den siger, at det ikke er klar endnu.</p><div data-sideform>${knap("Lav siden", `data-bz="sideform:${esc(p.id)}"`, "")}</div>`;
}
export function formHtml(p) {
  const f = forslag(p, { ...(state.settings.profile || {}), email: cachedUser()?.email }), felt = (k, t, v, stor) => `<label><span>${t}</span>${stor ? `<textarea rows="3" data-sf="${k}">${esc(v)}</textarea>` : `<input data-sf="${k}" value="${esc(v)}"${k === "mail" ? ' type="email"' : ""}>`}</label>`;
  return `<div class="bz-sideform">${felt("overskrift", "Overskrift", f.overskrift)}${felt("tekst", "Hvad er det?", f.tekst, true)}${felt("fordele", "Fordele, én pr. linje", f.fordele.join("\n"), true)}${felt("pris", "Pris", f.pris)}${felt("afsender", "Dit navn eller firma", f.afsender)}${felt("mail", "Din mail (vises på siden)", f.mail)}<p class="ec-note">Alle med linket kan se siden. Tryk først, når teksten passer.</p>${knap("Læg siden på nettet", `data-bz="sidelav:${esc(p.id)}"`, "")}<p class="ec-note" data-sidesvar role="status"></p></div>`;
}
const laes = (el) => { const v = (k) => el.querySelector(`[data-sf=${k}]`)?.value || ""; return { overskrift: v("overskrift"), tekst: v("tekst"), fordele: v("fordele").split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 4), pris: v("pris"), afsender: v("afsender"), mail: v("mail") }; };
/** Nye tal fra serveren ind i projektet (kun antal). → { besoeg, tilmeldte, mails } eller null, når siden er væk */
export async function hentTal(p, kald = api) {
  try { const r = await kald(`/api/testsider/${encodeURIComponent(p.testside.id)}`), n = Number(r.besoeg) || 0, ja = Math.min(Number(r.tilmeldte) || 0, n || Number(r.tilmeldte) || 0); if (Math.max(n, ja) > 0) p.test = { ...(p.test || {}), side: { n: Math.max(n, ja), ja, t: Date.now(), auto: true } }; return r; } catch (e) { if (e?.status === 404) { delete p.testside; return null; } throw e; }
}
export const lukSide = (p, kald = api) => kald(`/api/testsider/${encodeURIComponent(p.testside.id)}`, { method: "DELETE" });
/** Knapperne. ctx: { p, gem(tekst), tegn() } */
export async function sideKlik(h, b, { p, gem, tegn }, kald = api) {
  const boks = b.closest("[data-trin]"), sig = (t) => { const x = boks.querySelector("[data-sidesvar]") || boks.querySelector("[data-svar]"); if (x) x.textContent = t; };
  if (h === "sideform") { boks.querySelector("[data-sideform]").innerHTML = formHtml(p); return; }
  if (h === "sidekopi") { try { await navigator.clipboard.writeText(p.testside.url); b.textContent = "Kopieret"; } catch { sig(p.testside.url); } return; }
  if (!isConnected() && kald === api) return sig("Log ind under Konto først."); b.disabled = true;
  try {
    if (h === "sidelav") { const r = await kald("/api/testsider", { method: "POST", body: laes(boks) }); p.testside = { id: r.id, url: r.url, t: Date.now() }; gem("Testsiden er lagt på nettet"); return tegn(); }
    if (h === "sideluk") { if (b.dataset.sikker !== "1") { b.dataset.sikker = "1"; b.disabled = false; b.textContent = "Ja, luk og slet tilmeldinger"; return; } await lukSide(p, kald); delete p.testside; gem("Testsiden er lukket"); return tegn(); }
    if (h === "sideslet") { await kald(`/api/testsider/${encodeURIComponent(p.testside.id)}/slet`, { method: "POST", body: { mail: b.dataset.sletmail } }); b.closest("li").remove(); return; }
    const r = await hentTal(p, kald); gem(); const ny = tegn(); if (r && ny) { const x = ny.querySelector("[data-trin=side]"); if (x) { x.open = true; x.querySelector("[data-tilmeldte]").innerHTML = r.mails?.length ? `<details class="bz-mere"><summary>Skrevet op (${r.mails.length})</summary><ul class="bz-ul">${r.mails.map((m) => `<li>${esc(m)} ${knap("Slet", `data-bz="sideslet:${esc(p.id)}" data-sletmail="${esc(m)}"`)}</li>`).join("")}</ul><p class="ec-note">Skriv kun til dem om det her. De ligger på din server og slettes, når du lukker siden.</p></details>` : ""; } }
  } catch (e) { b.disabled = false; sig(e?.message || "Serveren svarede ikke. Prøv igen."); }
}
