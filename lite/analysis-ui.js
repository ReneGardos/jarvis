// Kører modellens analyse-kode (```js-kør) – som Claudes analyse-værktøj.
// Sikkerhed: koden kører i en Web Worker INDE i en usynlig iframe med sandbox="allow-scripts" (uden allow-same-origin).
// Den har derfor en "fremmed" origin: ingen adgang til Jarvis' localStorage, IndexedDB, login eller nøgler.
// fetch/XMLHttpRequest/WebSocket/importScripts fjernes desuden, og kørslen stoppes efter 8 sekunder (iframen fjernes).
import { parseCSV } from "./smart.js";

const WORKER = `
const parseCSV = ${parseCSV.toString()};
self.onmessage = async (e) => {
  const out = []; let size = 0;
  const fmt = (v) => typeof v === "string" ? v : (() => { try { return JSON.stringify(v, null, 2); } catch (x) { return String(v); } })();
  const log = (...a) => { if (size > 20000) return; const s = a.map(fmt).join(" "); size += s.length; out.push(s); };
  const con = { log, info: log, warn: log, error: log, debug: log, table: (x) => log(x) };
  try { self.console = con; } catch (x) {}
  for (const k of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts", "indexedDB", "caches"]) { try { self[k] = undefined; } catch (x) {} }
  try {
    const fn = new Function("FILES", "parseCSV", "console", '"use strict"; return (async () => {\\n' + e.data.code + '\\n})()');
    const r = await fn(e.data.files || [], parseCSV, con);
    if (r !== undefined && !out.length) log(r);
    postMessage({ out: out.join("\\n") });
  } catch (err) {
    postMessage({ out: out.join("\\n"), error: (err && err.name ? err.name + ": " : "") + String(err && err.message || err) });
  }
};`;

const FRAME = `<!doctype html><meta charset="utf-8"><script>
var SRC = ${JSON.stringify(WORKER).replace(/<\//g, "<\\/")};
addEventListener("message", function (e) {
  var d = e.data; if (!d || !d.jarvisRun) return;
  var send = function (r) { r.jarvisRunRes = 1; r.nonce = d.nonce; parent.postMessage(r, "*"); };
  try {
    var w = new Worker(URL.createObjectURL(new Blob([SRC], { type: "text/javascript" })));
    w.onmessage = function (m) { send(m.data || {}); };
    w.onerror = function (er) { er.preventDefault && er.preventDefault(); send({ error: er.message || "Fejl i koden" }); };
    w.postMessage({ code: d.code, files: d.files });
  } catch (err) { send({ error: "Kunne ikke starte kørslen: " + (err && err.message || err) }); }
});
parent.postMessage({ jarvisRunReady: 1 }, "*");
<\/script>`;

/** Kør kode. Giver altid et svar: { out, error?, ms }. */
export function runCode(code, files = [], { timeout = 8000 } = {}) {
  return new Promise((resolve) => {
    const nonce = Math.random().toString(36).slice(2), t0 = performance.now();
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-scripts");
    f.setAttribute("aria-hidden", "true");
    f.tabIndex = -1;
    f.style.cssText = "position:fixed;width:1px;height:1px;left:-9999px;top:0;border:0;opacity:0;pointer-events:none";
    let done = false;
    const finish = (r) => {
      if (done) return; done = true;
      clearTimeout(timer); removeEventListener("message", onMsg); f.remove();
      resolve({ out: String(r.out || "").slice(0, 20000), ...(r.error ? { error: String(r.error).slice(0, 500) } : {}), ms: Math.round(performance.now() - t0) });
    };
    const onMsg = (e) => {
      if (e.source !== f.contentWindow || !e.data) return;
      if (e.data.jarvisRunReady) f.contentWindow.postMessage({ jarvisRun: 1, nonce, code: String(code || ""), files: (files || []).map((x) => ({ name: String(x.name || ""), text: String(x.text || "").slice(0, 3_000_000) })) }, "*");
      else if (e.data.jarvisRunRes && e.data.nonce === nonce) finish(e.data);
    };
    const timer = setTimeout(() => finish({ error: `Stoppet efter ${Math.round(timeout / 1000)} sekunder (for lang kørsel eller uendelig løkke)` }), timeout);
    addEventListener("message", onMsg);
    f.srcdoc = FRAME;
    document.body.appendChild(f);
  });
}

/** Folder "analyse"+"resultat"-kodeblokkene i en boble sammen til ét kort, der kan foldes ud (som Claudes analyse-blok). */
export function decorateAnalysis(content) {
  if (!content) return;
  const blocks = [...content.querySelectorAll(":scope > .codeblock")];
  for (const cb of blocks) {
    if (langOf(cb) !== "analyse") continue;
    const next = cb.nextElementSibling;
    const res = next?.classList?.contains("codeblock") && /resultat/i.test(langOf(next)) ? next : null;
    const failed = res && /^FEJL:/.test(res.querySelector("code")?.textContent || "");
    const d = document.createElement("details");
    d.className = "anl" + (failed ? " fail" : "");
    d.innerHTML = `<summary><span class="anl-dot"></span><span>${failed ? "Analysen fejlede" : "Analyse kørt"}</span><small>Vis kode og resultat</small></summary>`;
    cb.before(d);
    d.appendChild(cb);
    if (res) d.appendChild(res);
  }
}
const langOf = (cb) => (cb?.querySelector(":scope > .cb-head > span")?.textContent || "").trim().toLowerCase();
