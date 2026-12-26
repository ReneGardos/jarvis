// Siden Viden: det, Jarvis svarer ud fra. Søg, vælg emne, ret direkte på kortet, og læg nyt til.
import { esc, isStale, save, state, toast, uid } from "./core.js";
import { ic } from "./icons.js";

const SLAGS = { seed: ["Startviden", "acc"], fact: ["Egen viden", "ok"], doc: ["Dokument", "ok"], correction: ["Rettelse", "warn"], lesson: ["Læring", "ok"], method: ["Metode", "ok"] };
const emne = (k) => k.category || "Andet";

/** Viden, der passer til emne og søgning. Alle ord skal findes. Ren funktion. */
export function find(liste, { q = "", kat = "" } = {}) {
  const ord = q.toLowerCase().split(/\s+/).filter(Boolean);
  return liste.filter((k) => (!kat || emne(k) === kat) && (!ord.length || ord.every((o) => `${k.title} ${k.text} ${emne(k)}`.toLowerCase().includes(o))));
}

const SIDE = 15;
/** deps: { fileToText(fil), download(navn, tekst, type), trainingJsonl() } */
export function renderViden(mount, deps) {
  let ui = { q: "", kat: "", antal: SIDE, ret: null };
  const kort = (k) => {
    const [slags, farve] = SLAGS[k.kind] || [k.kind, ""], gammel = k.checked && isStale(k.checked), id = esc(k.id);
    if (ui.ret === k.id) return `<li class="vi-k" data-id="${id}"><label>Overskrift<input data-ny-titel value="${esc(k.title)}"/></label><label>Tekst<textarea rows="7" data-ny-tekst>${esc(k.text)}</textarea></label>
      <div class="vi-a"><button type="button" class="btn sm" data-gem>Gem</button><button type="button" class="btn sub sm" data-fortryd>Fortryd</button></div></li>`;
    return `<li class="vi-k${k.disabled ? " fra" : ""}" data-id="${id}"><div class="vi-h"><b>${esc(k.title)}</b><span class="pill ${farve}">${k.disabled ? "Slået fra" : esc(slags)}</span></div>
      <details><summary>${esc(k.text.slice(0, 150))}${k.text.length > 150 ? "…" : ""}</summary><p>${esc(k.text.slice(0, 6000))}</p></details>
      ${k.source || k.checked ? `<p class="vi-s">${k.source ? (/^https?:/.test(k.source) ? `<a href="${esc(k.source)}" target="_blank" rel="noopener">${esc(k.source.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60))}</a>` : esc(k.source)) : ""}${k.checked ? ` <span class="${gammel ? "bad-t" : ""}">Kontrolleret ${esc(new Date(k.checked).toLocaleDateString("da-DK", { day: "numeric", month: "long", year: "numeric" }))}${gammel ? ". Over 6 måneder siden, tjek bygningsreglementet.dk" : ""}</span>` : ""}</p>` : ""}
      <div class="vi-a"><button type="button" class="btn sub sm" data-edit>${ic("edit", 16)} Ret</button><button type="button" class="btn sub sm" data-toggle>${ic(k.disabled ? "eye" : "eyeoff", 16)} ${k.disabled ? "Slå til" : "Slå fra"}</button><button type="button" class="iconbtn" data-del aria-label="Slet ${esc(k.title)}">${ic("trash", 18)}</button></div></li>`;
  };
  const liste = () => {
    const l = find(state.knowledge, ui), el = mount.querySelector("#viListe"); if (!el) return;
    el.innerHTML = l.length ? `<ul class="vi-net">${l.slice(0, ui.antal).map(kort).join("")}</ul>${l.length > ui.antal ? `<button type="button" class="btn sub vi-mere" data-mere>Vis ${Math.min(SIDE, l.length - ui.antal)} mere af ${l.length}</button>` : ""}`
      : `<div class="side-tom">${ic("search", 30)}<b>${ui.q ? "Ingen viden passer" : "Ingen viden her endnu"}</b><p>${ui.q ? "Prøv et andet ord, eller vælg et andet emne." : "Læg noget til herover."}</p></div>`;
  };
  const draw = () => {
    const kat = [...new Set(state.knowledge.map(emne))], tal = (c) => state.knowledge.filter((k) => emne(k) === c).length;
    if (ui.kat && !kat.includes(ui.kat)) ui.kat = "";
    mount.innerHTML = `<header class="side-top"><h2>Viden</h2><p class="muted">Jarvis svarer ud fra det, der står her, og henviser til kilden. Dine egne fakta og rettelser vejer tungest.</p></header>
      <details class="card vi-ny" id="viNy"><summary><span class="mm-ic">${ic("plus", 22)}</span><span class="mm-tx"><b>Lær Jarvis noget nyt</b><small>Skriv det, eller læg dokumenter ind</small></span></summary>
        <label>Emne<input id="kTitle" placeholder="Vores standard for terrasser"/></label>
        <label>Det skal Jarvis vide<textarea id="kText" rows="5" placeholder="Regler, priser, erfaringer og arbejdsgange"></textarea></label>
        <label>Kategori<input id="kCat" placeholder="Tilbud, Materialer, BR18" list="cats"/></label><datalist id="cats">${kat.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
        <div class="vi-a"><button class="btn" id="kAdd" type="button">Gem viden</button><label class="btn sub vi-fil">${ic("file", 18)} Læg dokumenter ind<input type="file" id="kFile" multiple accept=".pdf,.docx,.xlsx,.xlsm,.pptx,.odt,.ods,.odp,.rtf,.txt,.md,.csv,.json" hidden/></label></div>
        <p class="muted side-note">PDF, Word, Excel, PowerPoint, tekst og CSV.</p></details>
      <div class="vi-find"><input id="viQ" type="search" placeholder="Søg i ${state.knowledge.length} stykker viden" aria-label="Søg i viden" value="${esc(ui.q)}"/>
        <select id="viKat" aria-label="Emne"><option value="">Alle emner</option>${kat.map((c) => `<option value="${esc(c)}" ${ui.kat === c ? "selected" : ""}>${esc(c)} (${tal(c)})</option>`).join("")}</select></div>
      <div id="viListe"></div>
      <details class="card vi-eks"><summary>Hent din viden som fil</summary><p class="muted">Dine rettelser og de svar, du har givet tommel op, kan hentes som træningsdata. Med dem kan en model på din egen server senere lære at svare som du vil have det.</p>
        <div class="vi-a"><button class="btn sub" id="kExport" type="button">${ic("download", 18)} Træningsdata (${state.feedback.length})</button><button class="btn sub" id="kExportKb" type="button">${ic("download", 18)} Al viden</button></div></details>`;
    const $ = (s) => mount.querySelector(s);
    $("#viQ").oninput = (e) => { ui.q = e.target.value; ui.antal = SIDE; liste(); };
    $("#viKat").onchange = (e) => { ui.kat = e.target.value; ui.antal = SIDE; liste(); };
    $("#kAdd").onclick = () => {
      const title = $("#kTitle").value.trim(), text = $("#kText").value.trim(); if (!title || !text) return toast("Skriv både emne og tekst");
      state.knowledge.unshift({ id: uid(), kind: "fact", title, text, category: $("#kCat").value.trim() || "Egen viden", source: "Dig", createdAt: Date.now() });
      save("knowledge"); toast("Jarvis har lært det"); draw();
    };
    $("#kFile").onchange = async (e) => {
      for (const f of e.target.files) {
        try {
          const text = await deps.fileToText(f); if (!text.trim()) throw new Error("ingen tekst fundet");
          state.knowledge.unshift({ id: uid(), kind: "doc", title: f.name, text, category: "Dokumenter", source: f.name, createdAt: Date.now() });
          toast(`${f.name} er lært`);
        } catch (err) { toast(`${f.name} kunne ikke læses: ${err.message}`, 6000); }
      }
      save("knowledge"); if (mount.isConnected) draw();
    };
    $("#kExport").onclick = () => deps.download("jarvis-traening.jsonl", deps.trainingJsonl(), "application/jsonl");
    $("#kExportKb").onclick = () => deps.download("jarvis-vidensbase.json", JSON.stringify(state.knowledge, null, 2), "application/json");
    liste();
  };
  mount.onclick = (e) => {
    if (e.target.closest("[data-mere]")) { ui.antal += SIDE; return liste(); }
    const li = e.target.closest("[data-id]"), k = li && state.knowledge.find((x) => x.id === li.dataset.id); if (!k) return;
    if (e.target.closest("[data-del]")) { if (confirm(`Slet "${k.title}"?`)) { state.knowledge = state.knowledge.filter((x) => x !== k); save("knowledge"); draw(); } }
    else if (e.target.closest("[data-toggle]")) { k.disabled = !k.disabled; save("knowledge"); liste(); }
    else if (e.target.closest("[data-edit]")) { ui.ret = k.id; liste(); }
    else if (e.target.closest("[data-fortryd]")) { ui.ret = null; liste(); }
    else if (e.target.closest("[data-gem]")) {
      const text = li.querySelector("[data-ny-tekst]").value.trim(), title = li.querySelector("[data-ny-titel]").value.trim(); if (!text || !title) return toast("Skriv både overskrift og tekst");
      if (text !== k.text || title !== k.title) { k.text = text; k.title = title; if (k.kind === "seed") k.kind = "fact"; save("knowledge"); }
      ui.ret = null; liste(); toast("Rettet");
    }
  };
  draw();
}
