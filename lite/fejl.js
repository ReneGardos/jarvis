// Skjulte fejl bliver synlige. Når et tryk "ikke gør noget", er der næsten altid en fejl bag, som kun står i browserens
// konsol – og den kan man ikke se på en iPad eller telefon. Her gemmes fejlene på enheden (de sidste 30), der vises en
// kort besked, og under Indstillinger → Avanceret kan listen kopieres, så fejlen kan findes.
// Ingen data sendes nogen steder. Rene funktioner øverst (testes i node).
const KEY = "jarvis_fejl", MAX = 30;
const STOEJ = /ResizeObserver|^Script error\.?$|AbortError|The operation was aborted|Non-Error promise rejection captured/i;
// Fejl, der er værd at gemme, men ikke at forstyrre med (netværk, tilladelser, afbrudt lyd)
const STILLE = /Failed to fetch|Load failed|NetworkError|network error|timeout|timed out|NotAllowedError|play\(\) request|offline|503|502|429/i;

/** Gør en fejl til én kort linje. */
export function fejlTekst(x) {
  const r = x?.reason ?? x?.error ?? x;
  let t = typeof r === "string" ? r : r?.message || x?.message || (r && !/^\[object /.test(String(r)) ? String(r) : "") || "Ukendt fejl";
  const hvor = x?.filename ? ` (${String(x.filename).split("/").pop().split("?")[0]}${x.lineno ? ":" + x.lineno : ""})` : "";
  return (String(t).replace(/\s+/g, " ").trim().slice(0, 240) || "Ukendt fejl") + hvor;
}
/** støj = glem den · stille = gem uden besked · vis = gem og vis en kort besked */
export function fejlArt(tekst) {
  if (!tekst || STOEJ.test(tekst)) return "stoej";
  if (/module script|dynamically imported module|error loading dynamically/i.test(tekst)) return "vis";   // en del af appen kunne ikke hentes: det er det, der får et tryk til ikke at gøre noget
  return STILLE.test(tekst) ? "stille" : "vis";
}
/** Læg en fejl i listen. Samme fejl lige efter hinanden tælles op i stedet for at fylde listen. Returnerer den nye liste. */
export function fejlTilfoej(liste, f) {
  const l = Array.isArray(liste) ? liste.slice() : [], sidst = l[l.length - 1];
  if (sidst && sidst.tekst === f.tekst && sidst.side === f.side) { l[l.length - 1] = { ...sidst, antal: (sidst.antal || 1) + 1, tid: f.tid }; return l; }
  l.push({ antal: 1, ...f }); return l.slice(-MAX);
}
/** Listen som tekst, klar til at sende. */
export function fejlRapport(liste, { version = "?", enhed = "" } = {}) {
  const l = Array.isArray(liste) ? liste : [];
  return [`Jarvis v${version} · ${enhed}`.trim(), l.length ? "" : "Ingen fejl gemt.", ...l.slice().reverse().map((f) => `${f.tid?.slice(0, 16).replace("T", " ")} · ${f.side || "?"} · ${f.tekst}${f.antal > 1 ? ` (×${f.antal})` : ""}`)].filter((x) => x !== "").join("\n");
}
/** Kort navn på enheden ud fra browserens kendetegn (iPad melder sig som Mac med berøring). */
export function enhedNavn(ua = "", touch = 0) {
  const os = /iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1) ? "iPad" : /iPhone/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "ukendt";
  const v = /Version\/([\d.]+).*Safari/.exec(ua)?.[1] || /(?:OS|iPhone OS) (\d+[_\d]*)/.exec(ua)?.[1]?.replace(/_/g, ".") || /Chrome\/(\d+)/.exec(ua)?.[1] || "";
  return `${os}${/Safari/.test(ua) && !/Chrome|CriOS/.test(ua) ? " Safari" : /Chrome|CriOS/.test(ua) ? " Chrome" : ""}${v ? " " + v : ""}`;
}

// ---------------- i browseren ----------------
const las = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } };
const gem = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch {} };
export const fejlListe = las;
export const fejlRyd = () => gem([]);
export const fejlVersion = () => { try { return localStorage.getItem("jarvis_shell_v") || "?"; } catch { return "?"; } };
const enhed = () => { try { return enhedNavn(navigator.userAgent, navigator.maxTouchPoints); } catch { return ""; } };

/** Begynd at lytte. side() = hvilken side appen står på; vis(tekst) = vis en kort besked (højst én hvert halve minut). */
export function fejlStart({ side = () => "", vis = () => {} } = {}) {
  let sidstVist = 0;
  const tag = (x) => { try {
    const tekst = fejlTekst(x), art = fejlArt(tekst); if (art === "stoej") return;
    gem(fejlTilfoej(las(), { tid: new Date().toISOString(), side: String(side() || ""), tekst }));
    if (art === "vis" && Date.now() - sidstVist > 30000) { sidstVist = Date.now(); vis(tekst); }
  } catch {} };
  addEventListener("error", (e) => { if (e?.target && e.target !== window && !e.message) return; tag(e); });   // billeder o.l., der ikke kan hentes, er ikke kodefejl
  addEventListener("unhandledrejection", tag);
  return tag;
}
/** Kortet under Indstillinger → Avanceret. */
export function fejlKortHTML() {
  const l = las(), esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  return `<p class="muted" style="font-size:12.5px;margin:0 0 8px">Hvis et tryk ikke gør noget, står årsagen ofte her. Kopiér listen og send den, så kan fejlen findes. Den ligger kun på denne enhed (${esc(enhed())}).</p>
    ${l.length ? `<ol class="fejl-liste" style="margin:0 0 10px;padding-left:18px;font-size:12.5px;max-height:220px;overflow:auto">${l.slice().reverse().map((f) => `<li style="margin:0 0 6px;overflow-wrap:anywhere"><b>${esc(f.side || "?")}</b> · ${esc(f.tekst)}${f.antal > 1 ? ` <span class="muted">×${f.antal}</span>` : ""}<br><span class="muted">${esc((f.tid || "").slice(0, 16).replace("T", " "))}</span></li>`).join("")}</ol>` : `<p class="muted" style="font-size:12.5px">Ingen fejl gemt på denne enhed.</p>`}
    <div class="row" style="gap:8px"><button class="btn sub sm" type="button" data-fejl-kopi>Kopiér fejlliste</button>${l.length ? `<button class="btn ghost sm" type="button" data-fejl-ryd>Ryd</button>` : ""}</div>`;
}
export function fejlKortWire(root, { toast = () => {}, version = fejlVersion() } = {}) {
  if (!root) return;
  const tegn = () => { root.innerHTML = fejlKortHTML(); fejlKortWire(root, { toast, version }); };
  const k = root.querySelector("[data-fejl-kopi]"); if (k) k.onclick = async () => { const txt = fejlRapport(las(), { version, enhed: enhed() });
    try { await navigator.clipboard.writeText(txt); toast("Fejllisten er kopieret – sæt den ind i en besked"); } catch { try { prompt("Kopiér teksten:", txt); } catch {} } };
  const r = root.querySelector("[data-fejl-ryd]"); if (r) r.onclick = () => { fejlRyd(); tegn(); };
}
