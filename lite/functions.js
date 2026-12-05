// Funktionsmenu i chatten (ChatGPT-stil) + beregnere som AI-værktøjer.
// Beregnere kan både vælges fra menuen (inline-kort i chatten) OG kaldes af AI'en i naturligt sprog.
import { $, AGENTS, esc, save, state, toast, uid, generate, aiReady, canTool, canAgent } from "./core.js";
import { BR18_U, CO2_LIMITS, LAMBDA, RS, daylight, roof, stairs, uValue, ventilation, wallMaterials, cleaningQuote, CLEAN_LISTS, matchKey, uFromNames } from "./calc.js";
import { dawa, weather, WMO } from "./research.js";
import { ic, TOOL_ICON, AGENT_ICON } from "./icons.js";

// ---------------- AI-værktøjer (eksakte beregninger, kaldt af modellen) ----------------
export const calcTools = {
  trappe: {
    desc: '{"tool":"trappe","etagehoejde_mm":2800,"faelles":false} – beregner trappe (stigninger, grund, hældning).',
    run: (a) => { const r = stairs(+a.etagehoejde_mm, { faellesAdgangsvej: !!a.faelles }); return `${r.antalStigninger} stigninger á ${r.stigning_mm} mm, grund ${r.grund_mm} mm, hældning ${r.hældning_grader}°${r.warnings.length ? " – " + r.warnings.join(" ") : ""}`; },
  },
  dagslys: {
    desc: '{"tool":"dagslys","gulvareal_m2":16,"glasareal_m2":1.6} – tjekker BR18 10%-dagslysregel.',
    run: (a) => { const r = daylight(+a.gulvareal_m2, +a.glasareal_m2); return `Glasareal = ${r.pct}% af gulvet. ${r.ok ? "Opfylder 10%-reglen (§ 379)." : `Mangler ${r.mangler_m2} m² glas.`}`; },
  },
  ventilation: {
    desc: '{"tool":"ventilation","areal_m2":120,"koekkener":1,"badWc":2,"wcUdenBad":0,"bryggers":1} – boligventilation.',
    run: (a) => { const r = ventilation({ areal_m2: +a.areal_m2, koekkener: +a.koekkener || 1, badWc: +a.badWc || 1, wcUdenBad: +a.wcUdenBad || 0, bryggers: +a.bryggers || 0 }); return `Grundluftskifte ${r.grundluftskifte_ls} l/s (${r.grundluftskifte_m3h} m³/h). Forceret udsugning i alt ${r.forceretUdsugning_ls} l/s.`; },
  },
  materialer: {
    desc: '{"tool":"materialer","laengde_m":4,"hoejde_m":2.5,"sider":2,"lagPlader":1} – materialer til let skillevæg.',
    run: (a) => { const r = wallMaterials({ laengde_m: +a.laengde_m, hoejde_m: +a.hoejde_m, sider: +a.sider || 2, lagPlader: +a.lagPlader || 1, cc_mm: +a.cc_mm || 600, pladeB_m: 0.9, pladeH_m: 2.4 }); return `${r.areal_m2} m²: ${r.stolper} stolper (${r.stolpe_lm} lbm), ${r.skinner_lm} lbm skinner, ${r.plader} plader, ${r.isolering_m2} m² isolering, ca. ${r.skruer_ca} skruer.`; },
  },
  co2: {
    desc: '{"tool":"co2","type":"Etagebolig"} – BR18 CO2-grænseværdi for en bygningstype.',
    run: (a) => { const k = Object.keys(CO2_LIMITS).find((x) => x.toLowerCase().includes(String(a.type || "").toLowerCase())) || "Etagebolig"; const v = CO2_LIMITS[k]; return `${k}: grænseværdi ${v[2025]} kg CO₂e/m²/år (2025), ${v[2027]} (2027), ${v[2029]} (2029). Byggeproces maks. 1,5 kg.`; },
  },
};

Object.assign(calcTools, {
  uvaerdi: {
    desc: '{"tool":"uvaerdi","type":"vaeg|tag|gulv","krav":"nybyggeri|ombygning|tilbygning|sommerhus","lag":[{"materiale":"gips","tykkelse_mm":13},{"materiale":"mineraluld","tykkelse_mm":195,"traeandel":10}]} – U-værdi og BR18-krav.',
    run: (a) => { const r = uFromNames(a.lag, a.type, a.krav); const fmt = (v) => String(v).replace(".", ","); return `U = ${fmt(r.U)} W/m²K (${r.lag.join(" + ")}). ${r.limit == null ? "" : r.ok ? `Opfylder ${r.krav} (krav ${fmt(r.limit)}).` : `Opfylder IKKE ${r.krav} (krav ${fmt(r.limit)}) – mere isolering.`}`; },
  },
  tag: {
    desc: '{"tool":"tag","laengde_m":12,"bredde_m":8,"haeldning_grader":35,"udhaeng_m":0.4} – sadeltag: tagflade, spær, lægter.',
    run: (a) => { const r = roof({ laengde_m: +a.laengde_m, bredde_m: +a.bredde_m, haeldning_grader: +a.haeldning_grader, udhaeng_m: a.udhaeng_m != null ? +a.udhaeng_m : 0.4 }); return `Tagflade ${r.tagflade_m2} m² (inkl. 5% spild), ${r.antalSpaer} spær á ${r.spaerlaengde_m} m, rygningshøjde ${r.rygHoejde_m} m, ca. ${r.laegter_lm} lbm lægter.`; },
  },
  rengtilbud: {
    desc: '{"tool":"rengtilbud","type":"kontor|privat|butik|hovedrengøring|flytterengøring","m2":200,"pris":375,"freq":"engangs|ugentligt|hver 14. dag|månedligt"} – pris på rengøring.',
    run: (a) => { const r = cleaningQuote(a); const k = (n) => n.toLocaleString("da-DK"); return `${r.type}, ${a.m2} m², ${r.freq.toLowerCase()}: ca. ${String(r.timer).replace(".", ",")} t pr. gang · ${k(r.perGang)} kr. ekskl. moms (${k(r.inklMoms)} kr. inkl.)${r.perMaaned ? ` · ca. ${k(r.perMaaned)} kr./md. ekskl. moms` : ""}.`; },
  },
  rengtjek: {
    desc: '{"tool":"rengtjek","type":"kontor|privat bolig|trappeopgang|flytterengøring|butik"} – tjekliste til rengøring.',
    run: (a) => { const k = matchKey(CLEAN_LISTS, a.type, { privat: "Privat bolig", bolig: "Privat bolig", trappe: "Trappeopgang", flyt: "Flytterengøring", butik: "Butik/showroom" }) || "Kontor"; return `Tjekliste – ${k}:\n${CLEAN_LISTS[k].map((x) => `- [ ] ${x}`).join("\n")}`; },
  },
  adresse: {
    desc: '{"tool":"adresse","q":"Vestergade 1, Aarhus"} – slår en dansk adresse op (DAWA).',
    run: async (a) => { const list = await dawa(String(a.q || "")); if (!list?.length) return "Fandt ingen adresse."; return list.slice(0, 3).map((x) => x.tekst || x.betegnelse || JSON.stringify(x)).join("\n"); },
  },
  vejr: {
    desc: '{"tool":"vejr","sted":"Aarhus"} – vejret nu og de næste dage (byggeplads).',
    run: async (a) => {
      const hit = (await dawa(String(a.sted || ""))).find((x) => x.lat && x.lon);
      if (!hit) return "Fandt ikke stedet – angiv en adresse eller by.";
      return weatherText(await weather(hit.lat, hit.lon), hit.by || hit.tekst);
    },
  },
});

/** Kort dansk vejrtekst ud fra open-meteo-svar. Ren funktion. */
export function weatherText(w, sted = "") {
  const c = w?.current || {}, d = w?.daily || {};
  const days = (d.time || []).map((t, i) => `${new Date(t).toLocaleDateString("da-DK", { weekday: "short" })}: ${WMO[d.weather_code?.[i]] || ""} ${Math.round(d.temperature_2m_min?.[i])}–${Math.round(d.temperature_2m_max?.[i])} °C, ${d.precipitation_sum?.[i] ?? 0} mm, vind op til ${Math.round((d.wind_speed_10m_max?.[i] || 0) / 3.6)} m/s`);
  return `Vejret${sted ? " i " + sted : ""}: nu ${Math.round(c.temperature_2m)} °C, ${WMO[c.weather_code] || ""}, vind ${Math.round((c.wind_speed_10m || 0) / 3.6)} m/s.\n${days.join("\n")}`;
}

/** Hvad hver beregner skal bruge – bruges når du trykker på den under Mere, så Jarvis spørger i stedet for en formular. */
export const GUIDED = {
  trappe: ["Trappeberegning", "etagehøjden (fra gulv til gulv) og om trappen er fælles adgangsvej"],
  dagslys: ["Dagslystjek (BR18 10%-reglen)", "rummets gulvareal og glasarealet i vinduerne"],
  ventilation: ["Ventilation i en bolig", "boligens areal og antal køkkener, bad/wc, wc uden bad og bryggers"],
  materialer: ["Materialer til en let skillevæg", "væggens længde og højde, og om der skal plader på begge sider"],
  co2: ["BR18 CO₂-krav", "bygningstypen"],
  uvaerdi: ["U-værdi", "om det er væg, tag eller gulv, om det er nybyggeri/ombygning/tilbygning/sommerhus, og lagene indefra (materiale og tykkelse, evt. træandel)"],
  tag: ["Tagberegning (sadeltag)", "husets længde og bredde, taghældningen og udhænget"],
  rengtilbud: ["Rengøringstilbud", "typen (kontor, privat, butik, hoved- eller flytterengøring), antal m², timepris og hvor ofte"],
  rengtjek: ["Rengørings-tjekliste", "hvilken type rengøring"],
  adresse: ["Adresseopslag", "adressen"],
  vejr: ["Vejret på byggepladsen", "stedet"],
};

/** Teksten der sendes til Jarvis når du vælger en beregner – Jarvis stiller så spørgsmålene. */
export function guidedPrompt(id) {
  const g = GUIDED[id];
  return g ? `Hjælp mig med: ${g[0]}. Spørg mig om det du mangler (${g[1]}) – ét spørgsmål ad gangen.` : "";
}

export function calcToolInstructions() {
  return "Til beregninger og opslag har du VÆRKTØJER, der regner eksakt – regn aldrig selv. " +
    "Mangler du en værdi, så SPØRG brugeren om den (kort, ét spørgsmål ad gangen, gerne med et typisk eksempel) og gæt aldrig mål eller priser. " +
    "Når du har det hele, så svar KUN med én JSON-blok:\n```json\n" +
    Object.values(calcTools).map((t) => t.desc).join("\n") + "\n```\nDu får det eksakte resultat tilbage og forklarer det kort.";
}

/** Find og udfør værktøjskald i modellens svar. Returnerer {text, results:[...]}. */
export async function runCalcTools(raw) {
  const results = [];
  const calls = [];
  const clean = raw.replace(/```json\s*(\{[\s\S]*?\})\s*```/g, (m, j) => {
    try { const o = JSON.parse(j); if (calcTools[o.tool]) { calls.push(o); return ""; } } catch {}
    return m;
  });
  for (const o of calls) {
    try { results.push({ tool: o.tool, out: await calcTools[o.tool].run(o) }); }
    catch (e) { results.push({ tool: o.tool, out: "Kunne ikke beregne: " + (e.message || e) }); }
  }
  return { text: clean.trim(), results };
}

// ---------------- Funktionsmenu (bottom sheet i chatten) ----------------
const TOOLS = [
  ["tegning", "📐", "Tegning", "Lav CAD-tegning i 2D/3D"],
  ["bolig", "🏡", "Bolig", "Byggeret, tilbygning og købscases"],
  ["code", "⌨️", "Kode", "Byg hjemmesider og webprojekter"],
  ["research", "🔎", "Undersøg", "Søg på nettet med kilder"],
  ["image", "🖼️", "Billede", "Vedhæft et billede"],
  ["adresse", "📍", "Adresse", "Slå en dansk adresse op"],
  ["vejr", "🌤️", "Vejr", "Vejr på byggepladsen"],
  ["uvaerdi", "📏", "U-værdi", "Isolering og varmetab"],
  ["trappe", "🪜", "Trappe", "Stigninger og grund"],
  ["materialer", "🧱", "Materialer", "Mængder til skillevæg"],
  ["dagslys", "☀️", "Dagslys", "10%-reglen"],
  ["ventilation", "💨", "Ventilation", "Luftskifte i bolig"],
  ["co2", "🌍", "CO₂-krav", "Klimagrænseværdier"],
  ["rengtilbud", "🏷️", "Tilbud", "Beregn pris på rengøring"],
  ["rengtjek", "✅", "Tjekliste", "Kvalitet pr. opgavetype"],
];
export function renderFunctionSheet(onPick) {
  const el = document.createElement("div");
  el.className = "sheet-wrap"; el.id = "fnSheet";
  // Kun funktioner og assistenter den aktive bruger må bruge. (adresse/vejr/undersøg/billede er altid tilladt.)
  const visibleTools = TOOLS.filter(([k]) => ["adresse", "vejr", "research", "image"].includes(k) ? true : canTool(k));
  const tools = `<div class="fn-grid">${visibleTools.map(([k, , name, sub]) => `<button data-fn="${k}"><span class="fn-ic">${ic(TOOL_ICON[k] || "bot", 24)}</span><b>${name}</b><small>${sub}</small></button>`).join("")}</div>`;
  const agents = Object.entries(AGENTS).filter(([k]) => canAgent(k));
  el.innerHTML = `<div class="sheet-bg"></div><div class="sheet-panel">
    <div class="sheet-grip"></div>
    <div class="sheet-head"><h3 style="margin:0">Funktioner</h3><button class="iconbtn" data-close aria-label="Luk">✕</button></div>
    ${tools}
    ${agents.length ? `<div class="sheet-cat">Skift assistent</div>
    <div class="fn-agents">${agents.map(([k, a]) => `<button data-agent="${k}"><span class="fn-ic">${ic(AGENT_ICON[k] || "bot", 18)}</span> ${a.name}</button>`).join("")}</div>` : ""}
  </div>`;
  document.body.appendChild(el);
  const close = () => el.remove();
  el.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]") || !e.target.closest(".sheet-panel")) return close();
    const fn = e.target.closest("[data-fn]"); const ag = e.target.closest("[data-agent]");
    if (fn) { onPick({ type: "tool", id: fn.dataset.fn }); close(); }
    if (ag) { onPick({ type: "agent", id: ag.dataset.agent }); close(); }
  });
}

// ---------------- Inline-beregnere (kort i chatflowet) ----------------
const num = (el, id) => parseFloat(String(el.querySelector(id)?.value || "").replace(",", ".")) || 0;
const f = (v, d = 2) => Number(v).toLocaleString("da-DK", { maximumFractionDigits: d });

// Beregnere der automatisk får en professionel AI-vurdering oven på det eksakte resultat.
const AUTO_ANALYSE = new Set(["uvaerdi", "trappe", "materialer", "dagslys", "ventilation", "co2", "rengtilbud"]);
const ANALYSE_ROLE = {
  _build: "Du er en erfaren dansk bygningskonstruktør og rådgiver. Vurder resultatet op mod BR18 og god byggeskik.",
  rengtilbud: "Du er en erfaren tilbudsgiver i en dansk rengøringsvirksomhed. Vurder om prisen er konkurrencedygtig og rentabel.",
};

/** Indsætter et interaktivt beregnerkort i en container. onResult(text) gemmer i chat/viden. */
export function inlineCalc(name, host, onResult) {
  const card = document.createElement("div");
  card.className = "msg bot calc-card";
  host.appendChild(card);

  // Automatisk analyse-fod (detached indtil beregneren har tegnet kortet)
  let box, redo, schedule = () => {}, foot;
  if (AUTO_ANALYSE.has(name)) {
    foot = document.createElement("div");
    foot.className = "calc-foot";
    foot.innerHTML = `<div class="ai-analyse" data-k="ai"></div><button class="btn sub sm" data-k="redo" style="display:none">Opdatér vurdering</button>`;
    box = foot.querySelector("[data-k=ai]"); redo = foot.querySelector("[data-k=redo]");
    let t;
    const runAnalyse = async () => {
      if (!last) return;
      if (!aiReady()) { box.innerHTML = `<span class="muted">Vurdering klar, når AI-modellen er valgt/indlæst.</span>`; return; }
      redo.style.display = "none";
      box.innerHTML = `<span class="work">Vurderer</span>`;
      try {
        let out = ""; // generate() sender den samlede tekst indtil nu – ikke enkelte tokens
        out = await generate([
          { role: "system", content: (ANALYSE_ROLE[name] || ANALYSE_ROLE._build) + " Giv en kort, professionel vurdering på højst 3 sætninger: om resultatet er i orden, den vigtigste risiko eller optimering, og én konkret anbefaling. Skriv i prosa uden punktopstilling og uden emojis." },
          { role: "user", content: "Resultat: " + last },
        ], { temperature: 0.3, max_tokens: 240, onToken: (full) => { out = full; box.innerHTML = `<b>Vurdering</b>${esc(full)}`; } });
        box.innerHTML = `<b>Vurdering</b>${esc(out.trim()) || "Ingen vurdering."}`;
      } catch { box.innerHTML = `<span class="muted">Kunne ikke lave vurderingen lige nu.</span>`; }
      redo.style.display = "";
    };
    schedule = () => { clearTimeout(t); box.innerHTML = `<span class="muted">Opdaterer vurdering…</span>`; redo.style.display = "none"; t = setTimeout(runAnalyse, 1200); };
    redo.onclick = runAnalyse;
  }

  let last = "";
  const capture = (txt) => { if (txt) last = txt; onResult?.(txt); schedule(); };
  ({ uvaerdi: uCalc, trappe: trappeCalc, materialer: matCalc, dagslys: dayCalc, ventilation: ventCalc, co2: co2Calc, adresse: addrCalc, vejr: weatherCalc, rengtilbud: rengTilbudCalc, rengtjek: rengTjekCalc })[name](card, capture);
  if (foot) card.appendChild(foot);
  card.scrollIntoView({ behavior: "smooth", block: "end" });
  return card;
}

const head = (title) => `<div style="font-weight:600;color:var(--accent);margin-bottom:8px;text-transform:uppercase;letter-spacing:.06em;font-size:12px">${title}</div>`;

function uCalc(card, onResult) {
  const presets = {
    "Ydervæg, træ 300 mm": [{ navn: "Gips", d_mm: 13, lambda: 0.25 }, { navn: "Mineraluld", d_mm: 300, lambda: 0.037, traeandel: 10 }],
    "Ydervæg, træ 195 mm": [{ navn: "Gips", d_mm: 13, lambda: 0.25 }, { navn: "Mineraluld", d_mm: 195, lambda: 0.037, traeandel: 10 }],
    "Loft/tag 400 mm": [{ navn: "Gips", d_mm: 13, lambda: 0.25 }, { navn: "Mineraluld", d_mm: 400, lambda: 0.037, traeandel: 8 }],
    "Terrændæk 300 mm EPS": [{ navn: "Beton", d_mm: 100, lambda: 1.8 }, { navn: "EPS", d_mm: 300, lambda: 0.034 }],
  };
  card.innerHTML = head("U-værdi") +
    `<label>Konstruktion<select data-k="preset">${Object.keys(presets).map((p) => `<option>${p}</option>`).join("")}</select></label>
     <label style="margin-top:8px">Isoleringstykkelse (mm)<input data-k="iso" type="number" value="300" /></label>
     <label style="margin-top:8px">Krav<select data-k="req">${Object.entries(BR18_U).map(([k, r]) => `<option value="${k}">${r.label}</option>`).join("")}</select></label>
     <div data-k="res" class="result"></div>`;
  const calc = () => {
    const preset = card.querySelector("[data-k=preset]").value;
    const iso = num(card, "[data-k=iso]");
    const lag = presets[preset].map((l) => (l.lambda <= 0.045 ? { ...l, d_mm: iso } : l));
    const type = preset.includes("Loft") || preset.includes("tag") ? "tag" : preset.includes("dæk") || preset.includes("Terræn") ? "gulv" : "vaeg";
    const r = uValue(lag, type);
    const reqKey = card.querySelector("[data-k=req]").value;
    const limit = BR18_U[reqKey][type === "tag" ? "tag" : type === "gulv" ? "gulv" : "vaeg"];
    card.querySelector("[data-k=res]").innerHTML = `U-værdi <b>${f(r.U, 3)} W/m²K</b> ${limit ? (r.U <= limit ? `<span class="badge ok">OK (krav ${f(limit)})</span>` : `<span class="badge bad">Over krav ${f(limit)}</span>`) : ""}`;
    onResult?.(`U-værdi for ${preset} med ${iso} mm isolering: ${f(r.U, 3)} W/m²K`);
  };
  card.addEventListener("input", calc); calc();
}

function trappeCalc(card, onResult) {
  card.innerHTML = head("Trappe") +
    `<label>Etagehøjde, gulv til gulv (mm)<input data-k="h" type="number" value="2800" /></label>
     <label style="margin-top:8px">Anvendelse<select data-k="f"><option value="0">I boligen</option><option value="1">Fælles adgangsvej</option></select></label>
     <div data-k="res" class="result"></div>`;
  const calc = () => {
    try { const r = stairs(num(card, "[data-k=h]"), { faellesAdgangsvej: card.querySelector("[data-k=f]").value === "1" });
      card.querySelector("[data-k=res]").innerHTML = `<b>${r.antalStigninger} stigninger á ${f(r.stigning_mm, 1)} mm</b>, grund ${f(r.grund_mm, 0)} mm, ${r.antalTrin} trin, hældning ${r.hældning_grader}°${r.warnings.map((w) => `<div class="badge warn" style="display:block;margin-top:6px;white-space:normal">${esc(w)}</div>`).join("")}`;
      onResult?.(`Trappe for ${num(card, "[data-k=h]")} mm etagehøjde: ${r.antalStigninger} stigninger á ${r.stigning_mm} mm, grund ${r.grund_mm} mm`);
    } catch (e) { card.querySelector("[data-k=res]").textContent = e.message; }
  };
  card.addEventListener("input", calc); calc();
}

function matCalc(card, onResult) {
  card.innerHTML = head("Materialer – skillevæg") +
    `<div class="grid2"><label>Længde (m)<input data-k="l" type="number" value="4" /></label><label>Højde (m)<input data-k="hh" type="number" value="2.5" /></label>
     <label>Sider<select data-k="s"><option>1</option><option selected>2</option></select></label><label>Lag pr. side<select data-k="lag"><option selected>1</option><option>2</option></select></label></div>
     <div data-k="res" class="result"></div>`;
  const calc = () => {
    const r = wallMaterials({ laengde_m: num(card, "[data-k=l]"), hoejde_m: num(card, "[data-k=hh]"), sider: +card.querySelector("[data-k=s]").value, lagPlader: +card.querySelector("[data-k=lag]").value, cc_mm: 600, pladeB_m: 0.9, pladeH_m: 2.4 });
    card.querySelector("[data-k=res]").innerHTML = `<b>${f(r.areal_m2)} m²</b>: ${r.stolper} stolper (${f(r.stolpe_lm, 1)} lbm), ${f(r.skinner_lm, 1)} lbm skinner, ${r.plader} plader, ${f(r.isolering_m2, 1)} m² isolering, ca. ${r.skruer_ca} skruer`;
    onResult?.(`Materialer til ${f(r.areal_m2)} m² skillevæg: ${r.stolper} stolper, ${r.plader} plader`);
  };
  card.addEventListener("input", calc); calc();
}

function dayCalc(card, onResult) {
  card.innerHTML = head("Dagslys") +
    `<div class="grid2"><label>Gulvareal (m²)<input data-k="g" type="number" value="16" /></label><label>Glasareal (m²)<input data-k="a" type="number" value="1.6" /></label></div><div data-k="res" class="result"></div>`;
  const calc = () => { const r = daylight(num(card, "[data-k=g]"), num(card, "[data-k=a]")); card.querySelector("[data-k=res]").innerHTML = `<b>${f(r.pct, 1)}%</b> ${r.ok ? `<span class="badge ok">OK</span>` : `<span class="badge bad">mangler ${f(r.mangler_m2)} m²</span>`}`; onResult?.(`Dagslys: ${f(r.pct, 1)}% af gulvareal`); };
  card.addEventListener("input", calc); calc();
}

function ventCalc(card, onResult) {
  card.innerHTML = head("Ventilation") +
    `<div class="grid2"><label>Areal (m²)<input data-k="a" type="number" value="120" /></label><label>Køkkener<input data-k="k" type="number" value="1" /></label><label>Bad/wc<input data-k="b" type="number" value="2" /></label><label>Bryggers<input data-k="br" type="number" value="1" /></label></div><div data-k="res" class="result"></div>`;
  const calc = () => { const r = ventilation({ areal_m2: num(card, "[data-k=a]"), koekkener: num(card, "[data-k=k]"), badWc: num(card, "[data-k=b]"), bryggers: num(card, "[data-k=br]") }); card.querySelector("[data-k=res]").innerHTML = `Grundluftskifte <b>${f(r.grundluftskifte_ls, 1)} l/s</b> · forceret ${r.forceretUdsugning_ls} l/s`; onResult?.(`Ventilation: grundluftskifte ${r.grundluftskifte_ls} l/s`); };
  card.addEventListener("input", calc); calc();
}

function co2Calc(card, onResult) {
  card.innerHTML = head("CO₂-krav") +
    `<label>Bygningstype<select data-k="t">${Object.keys(CO2_LIMITS).map((k) => `<option>${k}</option>`).join("")}</select></label><div data-k="res" class="result"></div>`;
  const calc = () => { const v = CO2_LIMITS[card.querySelector("[data-k=t]").value]; card.querySelector("[data-k=res]").innerHTML = `Grænseværdi <b>${f(v[2025], 1)}</b> kg CO₂e/m²/år (2025) · ${f(v[2027], 1)} (2027) · ${f(v[2029], 1)} (2029)`; };
  card.addEventListener("input", calc); calc();
}

function addrCalc(card, onResult) {
  card.innerHTML = head("Adresseopslag") +
    `<input data-k="q" placeholder="Skriv en adresse, fx Rådhuspladsen 1, København" autocomplete="off" />
     <div data-k="res" style="margin-top:8px"></div>`;
  let t;
  const q = card.querySelector("[data-k=q]"), res = card.querySelector("[data-k=res]");
  q.addEventListener("input", () => {
    clearTimeout(t);
    if (q.value.trim().length < 3) { res.innerHTML = ""; return; }
    res.innerHTML = `<span class="muted">Søger…</span>`;
    t = setTimeout(async () => {
      try {
        const list = await dawa(q.value.trim());
        if (!list.length) { res.innerHTML = `<span class="muted">Ingen match</span>`; return; }
        res.innerHTML = list.slice(0, 5).map((a, i) => `<button class="btn sub sm" data-i="${i}" style="display:block;width:100%;text-align:left;margin-bottom:4px">${esc(a.tekst)}</button>`).join("");
        res.querySelectorAll("[data-i]").forEach((b) => b.onclick = () => {
          const a = list[+b.dataset.i];
          res.innerHTML = `<div class="result"><b style="font-size:15px">${esc(a.tekst)}</b><br>${a.kommune ? esc(a.kommune) + " Kommune<br>" : ""}
            Koordinater: ${a.lat?.toFixed(5)}, ${a.lon?.toFixed(5)}<br>
            <a href="https://www.google.com/maps?q=${a.lat},${a.lon}" target="_blank" rel="noopener">Kort</a> ·
            <a href="https://bbr.dk/se-bbr-oplysninger" target="_blank" rel="noopener">BBR-opslag</a></div>`;
          onResult?.(`Adresse: ${a.tekst} (${a.lat}, ${a.lon})`);
        });
      } catch (e) { res.innerHTML = `<span class="badge bad">${esc(e.message)}</span>`; }
    }, 350);
  });
}

// ---------------- Rengøring (Success Cleaning) ----------------
function rengTilbudCalc(card, onResult) {
  const RATES = { // m² pr. time (vejledende produktivitet)
    "Erhverv – vedligehold": 150, "Privat – vedligehold": 65, "Butik/showroom": 120,
    "Hovedrengøring": 28, "Flytterengøring": 22,
  };
  const FREQ = { "Engangs": 1, "Ugentligt": 4.33, "Hver 14. dag": 2.17, "Månedligt": 1 };
  card.innerHTML = head("Tilbud – rengøring") +
    `<label>Opgavetype<select data-k="type">${Object.keys(RATES).map((t) => `<option>${t}</option>`).join("")}</select></label>
     <div class="grid2" style="margin-top:8px"><label>Areal (m²)<input data-k="m2" type="number" value="120" /></label>
     <label>Timepris ekskl. moms (kr.)<input data-k="pris" type="number" value="375" /></label></div>
     <label style="margin-top:8px">Hyppighed<select data-k="freq">${Object.keys(FREQ).map((t) => `<option>${t}</option>`).join("")}</select></label>
     <div data-k="res" class="result"></div>`;
  const calc = () => {
    const type = card.querySelector("[data-k=type]").value;
    const m2 = num(card, "[data-k=m2]"), pris = num(card, "[data-k=pris]");
    const freq = card.querySelector("[data-k=freq]").value;
    let timer = m2 / RATES[type];
    timer = Math.max(0.5, Math.round(timer * 4) / 4); // min. 30 min, afrundet til kvarter
    const perGang = timer * pris, inkl = perGang * 1.25, perMdr = perGang * FREQ[freq];
    const recurring = freq !== "Engangs";
    card.querySelector("[data-k=res]").innerHTML =
      `Estimeret tid <b>${f(timer, 2)} t</b> pr. gang<br>
       Pris pr. gang <b>${f(perGang, 0)} kr.</b> ekskl. moms · ${f(inkl, 0)} kr. inkl. moms<br>
       ${recurring ? `Ca. <b>${f(perMdr, 0)} kr./md.</b> ekskl. moms (${freq.toLowerCase()})` : `Engangsopgave`}`;
    onResult?.(`Tilbud ${type}, ${m2} m², ${freq.toLowerCase()}: ${f(timer, 2)} t, ${f(perGang, 0)} kr./gang ekskl. moms${recurring ? `, ~${f(perMdr, 0)} kr./md.` : ""}`);
  };
  card.addEventListener("input", calc); calc();
}

function rengTjekCalc(card, onResult) {
  const LISTS = {
    "Kontor": ["Tømme skraldespande og skifte poser", "Støvsuge gulve og tæpper", "Vaske hårde gulve", "Aftørre borde og kontaktflader", "Rengøre tekøkken", "Rengøre toiletter og håndvaske", "Fylde sæbe og papir op", "Aftørre dørhåndtag og lyskontakter", "Pudse glasdøre og spejle"],
    "Privat bolig": ["Støvsuge alle rum", "Vaske gulve", "Aftørre støv på overflader", "Rengøre badeværelse (brus, toilet, håndvask)", "Rengøre køkken (bordplade, vask, kogeplade)", "Tømme skrald", "Skifte håndklæder (hvis aftalt)"],
    "Trappeopgang": ["Feje/støvsuge trapper og reposer", "Vaske trappetrin", "Aftørre gelænder og håndlister", "Pudse indgangsdøre og ruder", "Aftørre postkasser og dørtelefon", "Fjerne spindelvæv i hjørner"],
    "Flytterengøring": ["Rengøre alle skabe ind- og udvendigt", "Afkalke og rengøre badeværelse", "Rengøre ovn, komfur og emhætte", "Pudse alle vinduer ind- og udvendigt", "Aftørre paneler, døre og karme", "Vaske alle gulve", "Fjerne kalk på armaturer"],
    "Butik/showroom": ["Støvsuge og vaske salgsgulv", "Pudse indgangspartier og ruder", "Aftørre diske og hylder (front)", "Rengøre prøverum og spejle", "Rengøre personalerum og toilet", "Tømme skrald"],
  };
  card.innerHTML = head("Rengørings-tjekliste") +
    `<label>Type<select data-k="type">${Object.keys(LISTS).map((t) => `<option>${t}</option>`).join("")}</select></label>
     <div data-k="list" style="margin-top:10px"></div>
     <button class="btn sub sm" data-k="copy" style="margin-top:4px">Kopiér liste</button>`;
  const render = () => {
    const type = card.querySelector("[data-k=type]").value;
    card.querySelector("[data-k=list]").innerHTML = LISTS[type].map((t) =>
      `<label style="display:flex;gap:9px;align-items:flex-start;text-transform:none;letter-spacing:0;color:var(--text);font-weight:400;margin:7px 0">
        <input type="checkbox" style="width:auto;margin-top:3px" /><span>${esc(t)}</span></label>`).join("");
    onResult?.(`Tjekliste – ${type}: ${LISTS[type].length} punkter`);
  };
  card.querySelector("[data-k=type]").addEventListener("change", render);
  card.querySelector("[data-k=copy]").onclick = () => {
    const type = card.querySelector("[data-k=type]").value;
    navigator.clipboard?.writeText(`Tjekliste – ${type}\n` + LISTS[type].map((t) => `☐ ${t}`).join("\n"));
    toast("Tjekliste kopieret");
  };
  render();
}

function weatherCalc(card, onResult) {
  card.innerHTML = head("Vejr på byggepladsen") +
    `<div class="row"><button class="btn sub sm" data-k="geo">📍 Min placering</button><input data-k="q" class="grow" placeholder="eller skriv en adresse" /></div>
     <div data-k="res" style="margin-top:8px"></div>`;
  const res = card.querySelector("[data-k=res]");
  const show = async (lat, lon, label) => {
    res.innerHTML = `<span class="muted">Henter vejr…</span>`;
    try {
      const d = await weather(lat, lon);
      const c = d.current, days = d.daily;
      const day = (i) => `<div style="flex:1;text-align:center"><div class="muted" style="font-size:11px">${["Søn","Man","Tir","Ons","Tor","Fre","Lør"][new Date(days.time[i]).getDay()]}</div>
        <div style="font-size:20px">${(WMO[days.weather_code[i]] || "").split(" ")[0]}</div>
        <div><b>${Math.round(days.temperature_2m_max[i])}°</b> <span class="muted">${Math.round(days.temperature_2m_min[i])}°</span></div>
        <div class="muted" style="font-size:10px">${days.precipitation_sum[i]} mm · ${Math.round(days.wind_speed_10m_max[i])} m/s</div></div>`;
      res.innerHTML = `<div class="result">${label ? `<div class="muted">${esc(label)}</div>` : ""}
        <div style="font-size:15px;margin:4px 0"><b>${Math.round(c.temperature_2m)}°C</b> ${WMO[c.weather_code] || ""} · vind ${Math.round(c.wind_speed_10m)} m/s · nedbør ${c.precipitation} mm</div>
        <div style="display:flex;gap:6px;margin-top:8px">${[0, 1, 2, 3].map(day).join("")}</div></div>`;
      onResult?.(`Vejr ${label || ""}: ${Math.round(c.temperature_2m)}°C, ${(WMO[c.weather_code] || "").replace(/^\S+\s/, "")}`);
    } catch (e) { res.innerHTML = `<span class="badge bad">${esc(e.message)}</span>`; }
  };
  card.querySelector("[data-k=geo]").onclick = () => {
    res.innerHTML = `<span class="muted">Finder din placering…</span>`;
    navigator.geolocation?.getCurrentPosition((p) => show(p.coords.latitude, p.coords.longitude, "Din placering"),
      () => res.innerHTML = `<span class="badge warn">Kunne ikke få placering – skriv en adresse i stedet</span>`);
  };
  let t; card.querySelector("[data-k=q]").addEventListener("input", (e) => {
    clearTimeout(t); const v = e.target.value.trim(); if (v.length < 3) return;
    t = setTimeout(async () => { try { const a = (await dawa(v))[0]; if (a) show(a.lat, a.lon, a.tekst); } catch {} }, 500);
  });
}
