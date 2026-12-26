// Webstudie – kontaktformularer, der sender til Jarvis (rene funktioner). Projektet får form.js, og formularen får action=<adresse>.
// Uden JavaScript sendes formularen som en almindelig formular, og serveren viser en takkeside.
import { elementAt, setAttr, tags } from "./web-edit.js";

export const FORM_FILE = "form.js";
export const FORM_JS = `/* Sender kontaktformularen (lavet af Jarvis). Formularen skal have data-jarvis-form og action. */
(function () {
  document.addEventListener("submit", function (e) {
    var f = e.target; if (!f.hasAttribute || !f.hasAttribute("data-jarvis-form")) return;
    e.preventDefault(); e.stopImmediatePropagation();
    var out = f.querySelector("[data-jarvis-svar]"), b = f.querySelector("button:not([type=button]), [type=submit]");
    if (!out) { out = document.createElement("p"); out.setAttribute("data-jarvis-svar", ""); out.setAttribute("role", "status"); f.appendChild(out); }
    if (window.__JARVIS_STORE) { out.textContent = "Prøve: beskeden sendes først rigtigt, når siden er udgivet."; return; }
    var data = new URLSearchParams();
    new FormData(f).forEach(function (v, k) { if (typeof v === "string") data.append(k, v); });
    if (b) b.disabled = true; out.textContent = "Sender…";
    fetch(f.action, { method: "POST", body: data, credentials: "omit" })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, text: j.text }; }); })
      .then(function (r) { out.textContent = r.text || (r.ok ? "Tak for din besked." : "Beskeden blev ikke sendt."); if (r.ok) f.reset(); })
      .catch(function () { out.textContent = "Beskeden blev ikke sendt. Tjek din forbindelse, eller ring til os."; })
      .finally(function () { if (b) b.disabled = false; });
  }, true);
})();
`;
const TRAP = `<input name="_hjemmeside" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px">`;
const isPage = (p) => /\.html?$/i.test(p);
/** Formularer, der er til beskeder (ikke søgefelter, kurv, login eller en apps egne felter). */
function contactForms(html) {
  return tags(html).filter((t) => t.name === "form" && !t.close).map((t) => elementAt(html, t.start)).filter((e) => e
    && (e.attrs["data-jarvis-form"] != null || e.attrs["data-mail"] != null || /^mailto:/i.test(e.attrs.action || "") || (!e.attrs.action && /<textarea\b/i.test(e.inner)))
    && !/type=["']?(password|search|file)/i.test(e.inner));
}
export const countForms = (files) => Object.keys(files).filter(isPage).reduce((n, p) => n + contactForms(files[p]).length, 0);
export const connectedTo = (files) => { for (const p of Object.keys(files).filter(isPage)) { const e = contactForms(files[p]).find((x) => x.attrs["data-jarvis-form"] != null); if (e) return e.attrs.action || ""; } return ""; };

/** Kobler alle kontaktformularer til adressen. Felter uden navn får et, ellers ville de ikke blive sendt. Returnerer antal. */
export function connectForms(files, url) {
  if (!/^https:\/\/[\w.-]+\/api\/form\/[a-z0-9]{20}$/.test(url)) return 0;
  let n = 0;
  for (const p of Object.keys(files).filter(isPage)) {
    let h = files[p]; const found = contactForms(h).map((e) => e.start).reverse(); if (!found.length) continue;
    for (const off of found) {
      for (const [k, v] of [["onsubmit", null], ["method", "post"], ["action", url], ["data-jarvis-form", "ja"]]) h = setAttr(h, off, k, v);
      const e = elementAt(h, off); let i = 0, inner = e.inner.replace(/<(input|textarea|select)\b(?![^>]*\sname=)(?![^>]*type=["']?(?:submit|button|hidden))/gi, (m) => `${m} name="felt${++i}"`);
      if (!inner.includes("_hjemmeside")) inner = `\n    ${TRAP}` + inner;
      h = h.slice(0, e.openEnd) + inner + h.slice(e.innerEnd); n++;
    }
    if (!/src=["'][^"']*form\.js["']/i.test(h)) {
      const s = `  <script src="${"../".repeat(p.split("/").length - 1)}${FORM_FILE}"></script>\n`, i = h.toLowerCase().search(/<script\b[^>]*\ssrc=/) ;
      const body = h.toLowerCase().indexOf("<body"), at = i > body && body >= 0 ? h.lastIndexOf("\n", i) + 1 : h.toLowerCase().lastIndexOf("</body>");
      h = at >= 0 ? h.slice(0, at) + s + h.slice(at) : h + s;       // før sidens egne scripts, så den får beskeden først
    }
    files[p] = h;
  }
  if (n) files[FORM_FILE] = FORM_JS;
  return n;
}
