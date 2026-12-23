// Adresseforslag mens man skriver (som på Boliga/Google): DAWA (officielle danske adresser) og Photon (OpenStreetMap) som reserve.
// attachAddressSuggest(input, { onPick, types }) – virker på ethvert tekstfelt; tastatur (↑ ↓ Enter Esc) og tryk.

const cache = new Map();
let dawaOff = false; // DAWA kræver nu token – efter 401 bruges kun Photon

/** Byg forslag-listen ud fra DAWA-autocomplete-svar. Ren funktion. */
export function parseDawa(items) {
  return (items || []).map((it) => ({ tekst: it.tekst || it.forslagstekst || "", type: it.type || "adresse", caret: it.caretpos ?? null, komplet: it.type === "adresse" }))
    .filter((x) => x.tekst).slice(0, 7);
}
/** Photon (GeoJSON) → forslag, kun Danmark. Ren funktion. */
export function parsePhoton(data) {
  return ((data && data.features) || []).filter((f) => (f.properties?.countrycode || "").toUpperCase() === "DK").map((f) => {
    const p = f.properties, vej = [p.street || p.name, p.housenumber].filter(Boolean).join(" "), by = [p.postcode, p.city || p.town || p.village].filter(Boolean).join(" ");
    return { tekst: [vej, by].filter(Boolean).join(", "), type: p.housenumber ? "adresse" : "vej", komplet: !!p.housenumber };
  }).filter((x) => x.tekst).filter((x, i, a) => a.findIndex((y) => y.tekst === x.tekst) === i).slice(0, 7);
}

/** Hent forslag for en tekst (cachet). types: "adresse" (kun hele adresser) eller "alle" (vej/postnr/by også). */
export async function addressSuggestions(q, { types = "adresse", signal } = {}) {
  q = String(q || "").trim(); if (q.length < 3) return [];
  const key = types + ":" + q.toLowerCase(); if (cache.has(key)) return cache.get(key);
  let out = [];
  try {
    const u = `https://api.dataforsyningen.dk/autocomplete?q=${encodeURIComponent(q)}&per_side=7&fuzzy${types === "adresse" ? "&type=adresse" : ""}`;
    if (!dawaOff) { const r = await fetch(u, { signal }); if (r.ok) out = parseDawa(await r.json()); else if (r.status === 401 || r.status === 403) dawaOff = true; }
  } catch (e) { if (e.name === "AbortError") throw e; }
  if (!out.length) {
    try {
      const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=10&bbox=7.9,54.5,15.3,57.9`, { signal });
      if (r.ok) out = parsePhoton(await r.json());
    } catch (e) { if (e.name === "AbortError") throw e; }
  }
  if (out.length) cache.set(key, out);   // et tomt svar (fx netværksfejl) huskes ikke – ellers kommer der aldrig forslag for den tekst igen
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return out;
}

const escH = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const mark = (t, q) => { const i = t.toLowerCase().indexOf(q.toLowerCase().split(/[ ,]/)[0]); return i < 0 || !q ? escH(t) : escH(t.slice(0, i)) + "<b>" + escH(t.slice(i, i + q.split(/[ ,]/)[0].length)) + "</b>" + escH(t.slice(i + q.split(/[ ,]/)[0].length)); };

/** Sæt forslag på et inputfelt. onPick(tekst, forslag) kaldes, når en hel adresse vælges. */
export function attachAddressSuggest(input, { onPick = null, types = "adresse" } = {}) {
  if (!input || input.dataset.addrSuggest) return;
  input.dataset.addrSuggest = "1"; input.setAttribute("autocomplete", "off"); input.setAttribute("role", "combobox"); input.setAttribute("aria-autocomplete", "list");
  const box = document.createElement("div"); box.className = "as-box"; box.setAttribute("role", "listbox"); box.hidden = true;
  const wrap = input.parentElement; if (getComputedStyle(wrap).position === "static") wrap.style.position = "relative";
  wrap.appendChild(box);
  let items = [], sel = -1, timer = null, ctl = null;
  const close = () => { box.hidden = true; sel = -1; input.setAttribute("aria-expanded", "false"); };
  const paint = (q) => {
    if (!items.length) return close();
    box.innerHTML = items.map((it, i) => `<button type="button" role="option" class="as-it${i === sel ? " on" : ""}" data-i="${i}" aria-selected="${i === sel}"><span class="as-ic">${it.type === "adresse" ? "📍" : it.type === "vejnavn" || it.type === "vej" ? "🛣" : "🏙"}</span><span>${mark(it.tekst, q)}</span></button>`).join("") + `<div class="as-src">Adresser fra Danmarks Adresseregister</div>`;
    const r = input.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    box.style.left = r.left - wr.left + "px"; box.style.top = r.bottom - wr.top + 4 + "px"; box.style.width = r.width + "px";
    box.hidden = false; input.setAttribute("aria-expanded", "true");
  };
  const pick = (i) => {
    const it = items[i]; if (!it) return;
    input.value = it.tekst; input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    if (it.komplet || types !== "adresse") { close(); onPick?.(it.tekst, it); }
    else { // vej valgt: fortsæt med husnummer
      const pos = it.caret ?? it.tekst.length; input.focus(); try { input.setSelectionRange(pos, pos); } catch {} refresh(true);
    }
  };
  const refresh = (now = false) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = input.value; if (q.trim().length < 3) { items = []; return close(); }
      ctl?.abort(); ctl = new AbortController();
      try { items = await addressSuggestions(q, { types: types === "adresse" ? "alle" : types, signal: ctl.signal }); sel = -1; if (document.activeElement === input) paint(q); }
      catch {}
    }, now ? 0 : 160);
  };
  input.addEventListener("input", (e) => { if (e.isTrusted !== false) refresh(); });
  input.addEventListener("focus", () => { if (input.value.trim().length >= 3) refresh(true); });
  input.addEventListener("keydown", (e) => {
    if (box.hidden) return;
    if (e.key === "ArrowDown") { e.preventDefault(); sel = (sel + 1) % items.length; paint(input.value); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = (sel - 1 + items.length) % items.length; paint(input.value); }
    else if (e.key === "Enter" && sel >= 0) { e.preventDefault(); e.stopPropagation(); pick(sel); }
    else if (e.key === "Escape") close();
  });
  input.addEventListener("blur", () => setTimeout(close, 180));
  box.addEventListener("pointerdown", (e) => e.preventDefault());
  box.addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b) pick(+b.dataset.i); });
}

// Vejnavn sidst i en tekst (fx "… byg huset på Danmarksgade 3"). Ren funktion: returnerer { start, q } eller null.
const STREET = /([A-ZÆØÅ][a-zæøåéü.'-]*(?:\s+[A-ZÆØÅ][a-zæøåéü.'-]*)?(?:vej|gade|allé|alle|stræde|plads|vænget|vænge|parken|park|have|haven|toften|bakken|svinget|stien|sti|vang|engen|mark|marken|torv|boulevard|kvarter|løkke|høj|dal|lund|skov)(?:\s+\d{1,4}\s*[A-Za-z]?)?(?:\s*,?\s*\d{0,4}\s*[A-ZÆØÅa-zæøå]*)?)\s*$/;
export function trailingStreet(text) {
  const m = STREET.exec(String(text || "")); if (!m || m[1].trim().length < 5) return null;
  return { start: m.index, q: m[1].trim() };
}

/** Adresse-chips over chatfeltet, når man skriver et vejnavn. */
export function attachChatAddress(textarea, host) {
  if (!textarea || !host || textarea.dataset.addrChips) return;
  textarea.dataset.addrChips = "1";
  const row = document.createElement("div"); row.className = "as-chips"; row.hidden = true; host.prepend(row);
  let timer = null, ctl = null, tail = null;
  const hide = () => { row.hidden = true; row.innerHTML = ""; };
  textarea.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      tail = trailingStreet(textarea.value); if (!tail) return hide();
      ctl?.abort(); ctl = new AbortController();
      try {
        const list = (await addressSuggestions(tail.q, { types: "alle", signal: ctl.signal })).slice(0, 4);
        if (!list.length || (list.length === 1 && list[0].tekst.toLowerCase() === tail.q.toLowerCase())) return hide();
        row.innerHTML = `<span class="as-chips-l">📍</span>` + list.map((it, i) => `<button type="button" data-i="${i}">${escH(it.tekst)}</button>`).join("");
        row.hidden = false;
        row.onclick = (e) => {
          const b = e.target.closest("[data-i]"); if (!b) return;
          const it = list[+b.dataset.i];
          textarea.value = textarea.value.slice(0, tail.start) + it.tekst + (it.komplet ? " " : "");
          textarea.dispatchEvent(new Event("input", { bubbles: true })); textarea.focus();
          const end = textarea.value.length - (it.komplet ? 0 : 0); try { textarea.setSelectionRange(it.caret != null ? tail.start + it.caret : end, it.caret != null ? tail.start + it.caret : end); } catch {}
          if (it.komplet) hide();
        };
      } catch {}
    }, 220);
  });
  textarea.addEventListener("blur", () => setTimeout(hide, 250));
  row.addEventListener("pointerdown", (e) => e.preventDefault());
}
