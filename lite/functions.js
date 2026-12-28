// Funktionsmenu i chatten (ChatGPT-stil) + beregnere som AI-værktøjer.
// Beregnere kan både vælges fra menuen (inline-kort i chatten) OG kaldes af AI'en i naturligt sprog.
import { webCard, webMatches } from "./web-card.js";
import { $, AGENTS, esc, save, state, toast, uid, generate, aiReady, canTool, canAgent, isOwner } from "./core.js";
import { BR18_U, CO2_LIMITS, LAMBDA, RS, daylight, roof, stairs, uValue, ventilation, wallMaterials, cleaningQuote, CLEAN_LISTS, matchKey, uFromNames, concrete, paint, flooring, deck, slope, heatLoss, vat, hourlyRate, loan } from "./calc.js";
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

// Flere beregnere: byggeri, renovering og økonomi
const kr = (n) => Math.round(n).toLocaleString("da-DK") + " kr.";
const dk = (n) => String(n).replace(".", ",");
Object.assign(calcTools, {
  beton: {
    desc: '{"tool":"beton","form":"plade|stribe|punkt","laengde_m":6,"bredde_m":4,"tykkelse_m":0.1,"antal":1} – betonmængde (m³ og sække).',
    run: (a) => { const r = concrete(a); return `${dk(r.m3)} m³ beton (${dk(r.m3MedSpild)} m³ med 5 % spild) ≈ ${r.saekke25kg} sække tørbeton á 25 kg. ${r.raad}`; },
  },
  maling: {
    desc: '{"tool":"maling","areal_m2":40,"lag":2,"daekkeevne":8} eller {"laengde_m":4,"bredde_m":3,"hoejde_m":2.5,"loft":true,"fradrag_m2":3} – liter maling.',
    run: (a) => { const r = paint(a); return `${dk(r.areal_m2)} m² × ${r.lag} lag: ca. ${dk(r.liter)} liter maling (${r.spande} spand${r.spande === 1 ? "" : "e"} á ${r.spand_l} l, dækkeevne ${a.daekkeevne || 8} m²/l).`; },
  },
  gulv: {
    desc: '{"tool":"gulv","laengde_m":5,"bredde_m":4,"spild_pct":10,"pakke_m2":2.2} – gulv/fliser: m² med spild og pakker.',
    run: (a) => { const r = flooring(a); return `${dk(r.areal_m2)} m² gulv → køb ${dk(r.medSpild_m2)} m² (${r.spild_pct} % spild)${r.pakker ? `, dvs. ${r.pakker} pakker` : ""}.`; },
  },
  terrasse: {
    desc: '{"tool":"terrasse","laengde_m":5,"bredde_m":3,"braedt_mm":120,"fuge_mm":5,"stroe_cc_mm":500} – terrasse: brædder, strøer, skruer.',
    run: (a) => { const r = deck(a); return `Terrasse ${dk(r.areal_m2)} m²: ${r.raekker} rækker brædder = ${dk(r.braedder_lm)} lbm (inkl. 5 % spild), ${r.stroeer} strøer = ${dk(r.stroeer_lm)} lbm, ca. ${r.skruer} skruer.`; },
  },
  fald: {
    desc: '{"tool":"fald","laengde_m":8,"promille":20} eller {"laengde_m":8,"hoejdeforskel_mm":160} – fald i ‰, %, mm/m og højdeforskel.',
    run: (a) => { const r = slope(a); return `Fald ${dk(r.promille)} ‰ = ${dk(r.procent)} % = ${dk(r.mm_pr_m)} mm pr. meter (${dk(r.grader)}°). Over ${dk(r.laengde_m)} m er højdeforskellen ${r.hoejdeforskel_mm} mm.`; },
  },
  varmetab: {
    desc: '{"tool":"varmetab","u_foer":0.6,"u_efter":0.15,"areal_m2":100,"pris_kwh":1.2} – varmetab pr. år og besparelse ved efterisolering.',
    run: (a) => { const r = heatLoss(a); return `Varmetab ca. ${r.kwh_foer.toLocaleString("da-DK")} kWh/år${r.kr_foer ? ` (${kr(r.kr_foer)})` : ""}` + (r.kwh_efter != null ? `, efter ${r.kwh_efter.toLocaleString("da-DK")} kWh/år – besparelse ${r.sparet_kwh.toLocaleString("da-DK")} kWh/år${r.sparet_kr ? ` ≈ ${kr(r.sparet_kr)} om året` : ""}` : "") + ". Vejledende (normalår, ca. 2.906 graddage)."; },
  },
  moms: {
    desc: '{"tool":"moms","beloeb":1000,"inkl":false} – moms 25 % (fra beløb ekskl. eller inkl. moms).',
    run: (a) => { const r = vat({ beloeb: a.beloeb, inkl: a.inkl === true || a.inkl === "true" }); return `Ekskl. moms ${kr(r.ekskl)} + moms ${kr(r.moms)} = inkl. moms ${kr(r.inkl)}`; },
  },
  timepris: {
    desc: '{"tool":"timepris","loen_t":180,"tillaeg_pct":25,"overhead_t":30,"fakturerbar_pct":85,"avance_pct":15} – timepris ud fra løn og omkostninger.',
    run: (a) => { const r = hourlyRate(a); return `Kostpris ca. ${kr(r.kostpris_t)} pr. time → timepris ${kr(r.timepris)} ekskl. moms (${kr(r.inklMoms)} inkl.), dækningsbidrag ${kr(r.db_t)} pr. time.`; },
  },
  laan: {
    desc: '{"tool":"laan","hovedstol":1000000,"rente_pct":4,"aar":30,"terminer":12} – ydelse og samlet rente på et annuitetslån.',
    run: (a) => { const r = loan(a); return `Ydelse ${kr(r.ydelse)} pr. termin (${r.terminer} terminer). Samlet betaling ${kr(r.samletBetaling)}, heraf rente ${kr(r.samletRente)} (før skat og bidrag).`; },
  },
});

/** Formularer til de nye beregnere (bruges på siden "Alle beregnere"). Felter: [nøgle, label, standard, type]. */
export const CALC_FORMS = {
  beton: { title: "Beton", fields: [["form", "Type", "plade", ["plade", "stribe", "punkt"]], ["laengde_m", "Længde (m)", 6], ["bredde_m", "Bredde (m)", 4], ["tykkelse_m", "Tykkelse/højde (m)", 0.1], ["antal", "Antal (punktfundamenter)", 1]] },
  gulv: { title: "Gulv og fliser", fields: [["laengde_m", "Længde (m)", 5], ["bredde_m", "Bredde (m)", 4], ["spild_pct", "Spild (%)", 10], ["pakke_m2", "m² pr. pakke", 2.2]] },
  maling: { title: "Maling", fields: [["laengde_m", "Rummets længde (m)", 4], ["bredde_m", "Rummets bredde (m)", 3], ["hoejde_m", "Loftshøjde (m)", 2.5], ["loft", "Loftet males også", false, "check"], ["fradrag_m2", "Fradrag for døre/vinduer (m²)", 3], ["lag", "Antal lag", 2], ["daekkeevne", "Dækkeevne (m² pr. liter)", 8]] },
  terrasse: { title: "Træterrasse", fields: [["laengde_m", "Længde (m)", 5], ["bredde_m", "Bredde (m)", 3], ["braedt_mm", "Brædtbredde (mm)", 120], ["fuge_mm", "Fuge (mm)", 5], ["stroe_cc_mm", "Strøafstand c/c (mm)", 500]] },
  fald: { title: "Fald", fields: [["laengde_m", "Længde (m)", 8], ["promille", "Fald (‰) – eller tom", 20], ["hoejdeforskel_mm", "Højdeforskel (mm) – hvis fald er tomt", ""]] },
  varmetab: { title: "Varmetab og besparelse", fields: [["areal_m2", "Areal (m²)", 100], ["u_foer", "U-værdi før", 0.6], ["u_efter", "U-værdi efter", 0.15], ["pris_kwh", "Pris pr. kWh (kr.)", 1.2]] },
  moms: { title: "Moms", fields: [["beloeb", "Beløb (kr.)", 1000], ["inkl", "Beløbet er inkl. moms", false, "check"]] },
  timepris: { title: "Timepris", fields: [["loen_t", "Timeløn (kr.)", 180], ["tillaeg_pct", "Tillæg: feriepenge, pension m.m. (%)", 25], ["overhead_t", "Faste udgifter pr. time (kr.)", 30], ["fakturerbar_pct", "Fakturerbar tid (%)", 85], ["avance_pct", "Avance (%)", 15]] },
  laan: { title: "Lån og ydelse", fields: [["hovedstol", "Lånebeløb (kr.)", 1000000], ["rente_pct", "Rente (%)", 4], ["aar", "Løbetid (år)", 30]] },
};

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
  beton: ["Betonberegning", "om det er en plade, et stribefundament eller punktfundamenter, og længde, bredde og tykkelse/højde (og antal ved punktfundamenter)"],
  maling: ["Maling", "arealet der skal males (eller rummets længde, bredde og loftshøjde, og om loftet skal med), antal lag og evt. malingens dækkeevne"],
  gulv: ["Gulv eller fliser", "gulvets længde og bredde (eller m²), og hvor mange m² der er i en pakke"],
  terrasse: ["Træterrasse", "terrassens længde og bredde, brædtets bredde og afstanden mellem strøerne"],
  fald: ["Fald på afløb, tag eller terræn", "længden og enten faldet i promille eller højdeforskellen i mm"],
  varmetab: ["Varmetab og besparelse ved efterisolering", "bygningsdelens areal, U-værdien før (og efter) og evt. prisen pr. kWh"],
  moms: ["Moms", "beløbet og om det er med eller uden moms"],
  timepris: ["Timepris", "timelønnen, tillæg i procent (feriepenge, pension m.m.), faste udgifter pr. time, hvor stor en del af tiden der kan faktureres, og ønsket avance"],
  laan: ["Lån og ydelse", "lånebeløbet, renten i procent og løbetiden i år"],
  jura: ["Juridisk hjælp", "hvad sagen handler om, hvem den anden part er, og hvad du gerne vil opnå"],
  svindel: ["Svindeltjek", "beskeden, mailen, linket eller hjemmesiden du er i tvivl om"],
  firmatjek: ["Firmatjek", "firmaets navn eller CVR-nummer"],
};

/** Guidede hjælpere uden beregner (Jarvis bruger sine jura- og tjek-værktøjer i stedet). */
export const GUIDED_HELP = new Set(["jura", "svindel", "firmatjek"]);

/** Teksten der sendes til Jarvis når du vælger en beregner – Jarvis stiller så spørgsmålene. */
/** Kort visning af en guidet forespørgsel i chatten: "🧮 U-værdi" i stedet for hele instruksen til Jarvis. */
export function guidedLabel(text) {
  const m = /^Hjælp mig med: (.+?)\. Spørg mig om det du mangler/.exec(String(text || ""));
  const ic = { "Juridisk hjælp": "⚖️", "Svindeltjek": "🛡️", "Firmatjek": "🏢" }[m?.[1]] || "🧮";
  return m ? `${ic} ${m[1]}` : null;
}

/** Hjælperne der skal handle selv, så snart de har nok (ingen unødige spørgsmål). */
export const GUIDED_ACT = {
  firmatjek: "Et firmanavn er nok, også med stavefejl: brug company_check med det samme og find selv CVR-nummeret. Spørg aldrig efter CVR-nummeret.",
  svindel: "Så snart du har beskeden, linket, nummeret eller navnet, så brug scam_check med det samme.",
  jura: "Så snart du kender sagen i grove træk, så brug case_analyze med det samme. Spørg kun om det, der ændrer vurderingen (datoer, beløb, hvad der er skrevet).",
};
export function guidedPrompt(id) {
  const g = GUIDED[id];
  return g ? `Hjælp mig med: ${g[0]}. Spørg mig om det du mangler (${g[1]}) – ét spørgsmål ad gangen.${GUIDED_ACT[id] ? " " + GUIDED_ACT[id] : ""}` : "";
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
// ---------------- Funktioner i chatten (+) ----------------
// Alt det Jarvis kan fra chatten, samlet i kategorier. Typer:
//   calc   → interaktivt beregnerkort i chatten     view → åbner en side
//   ask    → skriver en start på beskeden, du gør færdig   send → sendes med det samme
//   attach/research → vedhæft fil/billede · slå websøgning til
// perm: nøgle i brugerrettigheder (TOOL_LABELS). Uden perm: kun ejeren. always: alle.
export const CHAT_FUNCTIONS = [
  // I chatten
  { cat: "I chatten", id: "research", kind: "research", icon: "search", label: "Søg på nettet", sub: "Svar med kilder", always: true },
  { cat: "I chatten", id: "image", kind: "attach", icon: "image", label: "Billede eller fil", sub: "Vedhæft og spørg", always: true },
  { cat: "I chatten", id: "adresse", kind: "calc", icon: "pin", label: "Adresse", sub: "Slå en dansk adresse op", always: true },
  { cat: "I chatten", id: "vejr", kind: "calc", icon: "weather", label: "Vejr", sub: "Vejret et sted", always: true },
  { cat: "I chatten", id: "husk", kind: "ask", icon: "brain", label: "Husk", sub: "Gem noget om dig", text: "Husk at ", always: true },
  { cat: "I chatten", id: "huskliste", kind: "send", icon: "book", label: "Hvad husker du?", sub: "Se din hukommelse", text: "Hvad husker du om mig?", always: true },

  // Mail og beskeder
  { cat: "Mail og beskeder", id: "mail_check", kind: "send", icon: "send", label: "Tjek mail", sub: "Nye og vigtige mails", text: "Tjek min mail" },
  { cat: "Mail og beskeder", id: "mail_write", kind: "ask", icon: "send", label: "Skriv mail", sub: "Jarvis skriver, du godkender", text: "Skriv en mail til " },
  { cat: "Mail og beskeder", id: "reply", kind: "view", icon: "reply", label: "Svar i din stil", sub: "Svar på en besked" },
  { cat: "Mail og beskeder", id: "sms_read", kind: "send", icon: "chat", label: "Læs SMS", sub: "Seneste beskeder", text: "Læs mine seneste SMS'er" },
  { cat: "Mail og beskeder", id: "sms_send", kind: "ask", icon: "chat", label: "Send SMS", sub: "Med bekræftelse", text: "Send en SMS til " },
  { cat: "Mail og beskeder", id: "meeting", kind: "view", icon: "mic", label: "Møde", sub: "Udskrift og opsummering" },
  { cat: "Mail og beskeder", id: "indbakke", kind: "view", icon: "mail", label: "Indbakke", sub: "Alle mailkonti samlet" },
  { cat: "Mail og beskeder", id: "min_dag", kind: "send", icon: "calendar", label: "Min dag", sub: "Aftaler og mail i dag", text: "Hvordan ser min dag ud i dag?" },

  // Planlægning
  { cat: "Planlægning", id: "task_new", kind: "ask", icon: "check", label: "Ny opgave", sub: "Med frist og påmindelse", text: "Mind mig om ", perm: "tasks" },
  { cat: "Planlægning", id: "task_list", kind: "send", icon: "check", label: "Mine opgaver", sub: "Hvad mangler jeg?", text: "Hvad har jeg af åbne opgaver?", perm: "tasks" },
  { cat: "Planlægning", id: "week_plan", kind: "send", icon: "calendar", label: "Ugeplan", sub: "Planlæg ugen", text: "Lav en ugeplan ud fra mine opgaver og aftaler", perm: "tasks" },
  { cat: "Planlægning", id: "route_day", kind: "send", icon: "pin", label: "Dagens rute", sub: "Besøg i rækkefølge", text: "Hvad er dagens rute?", perm: "firma" },
  { cat: "Planlægning", id: "routine_new", kind: "ask", icon: "repeat", label: "Ny rutine", sub: "Gentages automatisk", text: "Hver hverdag kl. 7 skal du " },
  { cat: "Planlægning", id: "routines", kind: "view", icon: "repeat", label: "Rutiner", sub: "Automatik og vaner" },

  // Firma og økonomi
  { cat: "Firma og økonomi", id: "firma_overview", kind: "send", icon: "briefcase", label: "Firma-overblik", sub: "Opgaver, fakturaer, kunder", text: "Giv mig et overblik over firmaet", perm: "firma" },
  { cat: "Firma og økonomi", id: "customer_new", kind: "ask", icon: "user", label: "Ny kunde", sub: "Med CVR-opslag", text: "Opret kunden ", perm: "firma" },
  { cat: "Firma og økonomi", id: "invoice_new", kind: "ask", icon: "tag", label: "Ny faktura", sub: "Moms og nummer klares", text: "Lav en faktura til ", perm: "firma" },
  { cat: "Firma og økonomi", id: "invoice_month", kind: "send", icon: "tag", label: "Fakturér måneden", sub: "Faste aftaler", text: "Fakturér måneden for de faste aftaler", perm: "firma" },
  { cat: "Firma og økonomi", id: "debtors", kind: "send", icon: "tag", label: "Hvem skylder mig?", sub: "Ubetalte fakturaer", text: "Hvem skylder mig penge?", perm: "firma" },
  { cat: "Firma og økonomi", id: "payroll", kind: "send", icon: "briefcase", label: "Løn og dækningsbidrag", sub: "Denne måned", text: "Beregn løn og dækningsbidrag for denne måned", perm: "firma" },
  { cat: "Firma og økonomi", id: "bills", kind: "send", icon: "file", label: "Regninger", sub: "Forfald og betalt", text: "Vis mine regninger og hvad der snart forfalder" },
  { cat: "Firma og økonomi", id: "eboks", kind: "send", icon: "file", label: "e-Boks", sub: "Nye breve", text: "Tjek e-Boks" },
  { cat: "Firma og økonomi", id: "moms", kind: "guided", icon: "tag", label: "Moms", sub: "Med og uden 25 %", perm: "moms" },
  { cat: "Firma og økonomi", id: "timepris", kind: "guided", icon: "clock", label: "Timepris", sub: "Løn → pris pr. time", perm: "timepris" },
  { cat: "Firma og økonomi", id: "laan", kind: "guided", icon: "chart", label: "Lån og ydelse", sub: "Ydelse og samlet rente", perm: "laan" },
  { cat: "Firma og økonomi", id: "doc_new", kind: "ask", icon: "file", label: "Lav et dokument", sub: "Tilbud, guide, analyse", text: "Lav et dokument om " },
  { cat: "Firma og økonomi", id: "marketing", kind: "view", icon: "megaphone", label: "SUCCESS MARKETING", sub: "AI-marketingbureau: kampagner, opslag, SEO, leads", perm: "firma" },
  { cat: "Firma og økonomi", id: "firma", kind: "view", icon: "briefcase", label: "Firma-siden", sub: "Kunder, vagter, faktura", perm: "firma" },

  // Forretning og marked
  { cat: "Forretning og marked", id: "business_plan", kind: "ask", icon: "spark", label: "Forretningsplan", sub: "Fra idé til plan", text: "Lav en forretningsplan for " },
  { cat: "Forretning og marked", id: "idea_test", kind: "ask", icon: "spark", label: "Test en idé", sub: "Styrker og risici", text: "Test min idé: " },
  { cat: "Forretning og marked", id: "waiting", kind: "ask", icon: "check", label: "Venter på dig", sub: "Alt der mangler dit ja + ugens tal", text: "Hvad venter på mig " },
  { cat: "Forretning og marked", id: "ads_research", kind: "ask", icon: "megaphone", label: "Konkurrentens annoncer", sub: "Hvad siger de – og hvad mangler", text: "Undersøg annoncerne fra konkurrenten " },
  { cat: "Forretning og marked", id: "ads_rewrite", kind: "ask", icon: "edit", label: "Skriv min annonce om", sub: "3 varianter til Facebook/Instagram", text: "Skriv min annonce om: " },
  { cat: "Forretning og marked", id: "lead_find", kind: "ask", icon: "search", label: "Find kunder", sub: "Firmaer der passer, med score", text: "Find kunder: " },
  { cat: "Forretning og marked", id: "telefon", kind: "view", icon: "headset", label: "Telefon og call center", sub: "Bestil bord, tag imod besked, ring til leads" },
  { cat: "Forretning og marked", id: "lead_list", kind: "ask", icon: "book", label: "Mine leads", sub: "Udkast, svar og opfølgning", text: "Vis mine leads " },
  { cat: "Forretning og marked", id: "trade_scan", kind: "ask", icon: "trend", label: "Trader: scan", sub: "Udbrud og oversolgte papirer", text: "Scan for udbrud i " },
  { cat: "Forretning og marked", id: "trade_sim", kind: "ask", icon: "spark", label: "Trader: tidsmaskine", sub: "Afspil handlen 10.000 gange", text: "Simulér en handel i " },
  { cat: "Forretning og marked", id: "trade_paper", kind: "ask", icon: "book", label: "Trader: papirkonto", sub: "Øv dig med legepenge", text: "Køb på papirkontoen: " },
  { cat: "Forretning og marked", id: "market", kind: "ask", icon: "globe", label: "Markedsanalyse", sub: "Konkurrenter og priser", text: "Lav en markedsanalyse af " },
  { cat: "Forretning og marked", id: "aktie", kind: "ask", icon: "chart", label: "Aktier og krypto", sub: "Analyse af et papir eller en mønt", text: "Analysér aktien " },
  { cat: "Forretning og marked", id: "kursalarm", kind: "send", icon: "clock", label: "Kursalarmer", sub: "Se og tjek dine alarmer", text: "Tjek mine kursalarmer" },
  { cat: "Forretning og marked", id: "animate", kind: "ask", icon: "play", label: "Animation", sub: "Kort video til opslag", text: "Lav en animation om " },
  { cat: "Bolig og ejendomme", id: "property", kind: "ask", icon: "home", label: "Analysér adresse", sub: "Lokalplan og byggeret", text: "Analysér adressen " },
  { cat: "Bolig og ejendomme", id: "property_screen", kind: "send", icon: "home", label: "Gode købscases", sub: "Find områder", text: "Find områder med gode købscases" },
  { cat: "Bolig og ejendomme", id: "deal", kind: "ask", icon: "home", label: "Købscase", sub: "Køb, renovering, salg", text: "Regn en købscase på " },
  { cat: "Bolig og ejendomme", id: "estate_overview", kind: "send", icon: "building", label: "Mine ejendomme", sub: "Værdi, lån og afkast", text: "Hvordan står det til med mine ejendomme?" },
  { cat: "Bolig og ejendomme", id: "estate_add", kind: "ask", icon: "building", label: "Tilføj ejendom", sub: "Adresse, køb og lån", text: "Tilføj min ejendom på " },
  { cat: "Bolig og ejendomme", id: "estate_check", kind: "send", icon: "chart", label: "Tjek udgifter", sub: "Hvor kan der spares?", text: "Tjek udgifterne på mine ejendomme – hvor kan jeg spare?" },
  { cat: "Bolig og ejendomme", id: "case_archive", kind: "ask", icon: "file", label: "Hent byggesag", sub: "Tegninger fra arkivet", text: "Hent byggesagen og tegningerne for " },
  { cat: "Bolig og ejendomme", id: "ejendomme", kind: "view", icon: "building", label: "Ejendomme-siden", sub: "Alt om dine ejendomme" },

  // Jura og tjek
  { cat: "Jura og tjek", id: "jura", kind: "guided", icon: "scale", label: "Juridisk hjælp", sub: "Vurdering af din sag" },
  { cat: "Jura og tjek", id: "law_lookup", kind: "ask", icon: "scale", label: "Slå op i loven", sub: "Med paragraf og kilde", text: "Hvad siger loven om " },
  { cat: "Jura og tjek", id: "contract_review", kind: "ask", icon: "file", label: "Gennemgå aftale", sub: "Faldgruber og forslag", text: "Gennemgå denne aftale for mig: " },
  { cat: "Jura og tjek", id: "legal_letter", kind: "ask", icon: "send", label: "Klage eller indsigelse", sub: "Jarvis skriver brevet", text: "Skriv et klagebrev til " },
  { cat: "Jura og tjek", id: "svindel", kind: "ask", icon: "shield", label: "Svindeltjek", sub: "Er det ægte eller falsk?", text: "Er det her svindel? " },
  { cat: "Jura og tjek", id: "firmatjek", kind: "ask", icon: "building", label: "Firmatjek", sub: "CVR, ejere, røde flag", text: "Tjek firmaet " },
  { cat: "Jura og tjek", id: "case_list", kind: "send", icon: "briefcase", label: "Mine sager", sub: "Sager og frister", text: "Vis mine juridiske sager" },
  { cat: "Job og ansøgninger", id: "job", kind: "view", icon: "send", label: "Jobsøgning", sub: "Indstillinger, CV og sendte" },
  { cat: "Job og ansøgninger", id: "job_find", kind: "ask", icon: "search", label: "Find job", sub: "Stillinger der passer til dig", text: "Find job som " },
  { cat: "Job og ansøgninger", id: "job_market", kind: "ask", icon: "trend", label: "Jobmarkedet", sub: "Efterspørgsel, løn og hvor", text: "Undersøg jobmarkedet for " },
  { cat: "Job og ansøgninger", id: "ansog_write", kind: "ask", icon: "edit", label: "Skriv ansøgning", sub: "Job, fond, uddannelse, bolig", text: "Skriv en ansøgning til " },

  // Jarvis Labs – ingeniørafdelingen
  { cat: "Ingeniørafdeling", id: "lab", kind: "view", icon: "cube", label: "Jarvis Labs", sub: "Din ingeniørafdeling: projekter, 3D og beregning", perm: "tegning" },
  { cat: "Ingeniørafdeling", id: "labny", kind: "view", icon: "plus", label: "Ny konstruktion", sub: "Gear, stål, spær, konsol, flange, kabinet", perm: "tegning" },
  { cat: "Ingeniørafdeling", id: "labskitse", kind: "view", icon: "edit", label: "Tegn en del", sub: "Skitse med fingeren, der bliver til 3D", perm: "tegning" },
  { cat: "Ingeniørafdeling", id: "labstyrke", kind: "view", icon: "bolt", label: "3D-styrke", sub: "Farvekort over spænding i en del", perm: "tegning" },
  { cat: "Ingeniørafdeling", id: "labopt", kind: "view", icon: "spark", label: "Optimering", sub: "Find den letteste, der holder", perm: "tegning" },
  { cat: "Ingeniørafdeling", id: "labtegn", kind: "view", icon: "ruler", label: "Tekniske tegninger", sub: "Samling, snit og dele i målestok", perm: "tegning" },
  { cat: "Ingeniørafdeling", id: "labregn", kind: "view", icon: "chart", label: "Regnelab", sub: "Bjælke, bolt, svejsning, rør, kabel", perm: "tegning" },
  { cat: "Ingeniørafdeling", id: "labmat", kind: "view", icon: "layers", label: "Materialelab", sub: "Styrke, vægt og kilder", perm: "tegning" },
  { cat: "Ingeniørafdeling", id: "labhold", kind: "view", icon: "people", label: "Ingeniørholdet", sub: "Spørg en specialist om projektet", perm: "tegning" },

  // Byggeri
  { cat: "Byggeri", id: "drawing", kind: "ask", icon: "cube", label: "Plantegning", sub: "Tegnes i chatten", text: "Tegn et hus på ", perm: "tegning" },
  { cat: "Byggeri", id: "tegning", kind: "view", icon: "cube", label: "CAD-tegning", sub: "2D, 3D, DXF, IFC", perm: "tegning" },
  { cat: "Ingeniørafdeling", id: "print3d", kind: "view", icon: "box", label: "3D-print", sub: "Byg med ord" },
  { cat: "Byggeri", id: "know", kind: "view", icon: "book", label: "Viden", sub: "BR18 og dine dokumenter", perm: "know" },

  // Beregnere – regner eksakt; "guided" betyder at Jarvis spørger om det, der mangler
  { cat: "Beregnere", id: "uvaerdi", kind: "calc", icon: "ruler", label: "U-værdi", sub: "Isolering og BR18-krav", perm: "uvaerdi" },
  { cat: "Beregnere", id: "varmetab", kind: "guided", icon: "sun", label: "Varmetab", sub: "kWh og kr. sparet ved isolering", perm: "varmetab" },
  { cat: "Beregnere", id: "tag", kind: "guided", icon: "home", label: "Tag", sub: "Tagflade, spær og lægter", perm: "tag" },
  { cat: "Beregnere", id: "trappe", kind: "calc", icon: "stairs", label: "Trappe", sub: "Stigninger og grund", perm: "trappe" },
  { cat: "Beregnere", id: "materialer", kind: "calc", icon: "bricks", label: "Skillevæg", sub: "Stolper, plader og skruer", perm: "materialer" },
  { cat: "Beregnere", id: "beton", kind: "guided", icon: "box", label: "Beton", sub: "m³ og sække", perm: "beton" },
  { cat: "Beregnere", id: "gulv", kind: "guided", icon: "layers", label: "Gulv og fliser", sub: "m² med spild og pakker", perm: "gulv" },
  { cat: "Beregnere", id: "maling", kind: "guided", icon: "spray", label: "Maling", sub: "Liter og spande", perm: "maling" },
  { cat: "Beregnere", id: "terrasse", kind: "guided", icon: "layers", label: "Terrasse", sub: "Brædder, strøer og skruer", perm: "terrasse" },
  { cat: "Beregnere", id: "fald", kind: "guided", icon: "trend", label: "Fald", sub: "‰, %, mm pr. meter", perm: "fald" },
  { cat: "Beregnere", id: "dagslys", kind: "calc", icon: "sun", label: "Dagslys", sub: "10 %-reglen", perm: "dagslys" },
  { cat: "Beregnere", id: "ventilation", kind: "calc", icon: "wind", label: "Ventilation", sub: "Luftskifte i bolig", perm: "ventilation" },
  { cat: "Beregnere", id: "co2", kind: "calc", icon: "globe", label: "CO₂-krav", sub: "Klimagrænseværdier", perm: "co2" },

  // Rengøring
  { cat: "Rengøring", id: "rengtilbud", kind: "calc", icon: "tag", label: "Tilbud", sub: "Pris på en opgave", perm: "rengtilbud" },
  { cat: "Rengøring", id: "rengtjek", kind: "calc", icon: "check", label: "Tjekliste", sub: "Kvalitet pr. opgavetype", perm: "rengtjek" },
  { cat: "Rengøring", id: "agreement", kind: "ask", icon: "repeat", label: "Fast aftale", sub: "Fast kunde, fast pris", text: "Opret en fast aftale med ", perm: "firma" },

  // Web, apps og kode
  { cat: "Web, apps og kode", id: "code", kind: "view", icon: "code", label: "Webstudie", sub: "Hjemmesider, apps, spil og programmer", perm: "code" },
  { cat: "Web, apps og kode", id: "app_new", kind: "ask", icon: "code", label: "Byg en app", sub: "Udgives på GitHub", text: "Byg en app der " },
  { cat: "Web, apps og kode", id: "app_list", kind: "send", icon: "code", label: "Mine apps", sub: "Se og ret", text: "Vis mine apps" },
  { cat: "Web, apps og kode", id: "seo", kind: "ask", icon: "search", label: "SEO-tjek", sub: "Fejl på en hjemmeside", text: "Lav et SEO-tjek af ", perm: "seo" },
  { cat: "Web, apps og kode", id: "artifact", kind: "ask", icon: "layers", label: "Byg en side live", sub: "Vises ved siden af chatten", text: "Byg en side der " },
  { cat: "Web, apps og kode", id: "images", kind: "view", icon: "image", label: "Billeder", sub: "Redigér, beskær og komprimér" },
  { cat: "Research", id: "intel_research", kind: "ask", icon: "globe", label: "Grundig research", sub: "Mange kilder med kildekontrol", text: "Lav grundig research om " },
  { cat: "Research", id: "sundhed", kind: "view", icon: "heart", label: "Health & Performance", sub: "Kost, træning, søvn og forskning" },
  { cat: "Research", id: "teknik", kind: "view", icon: "gear", label: "Teknik", sub: "Genkend, forstå og reparér en ting" },
  { cat: "Research", id: "intel", kind: "view", icon: "compass", label: "Intelligence Center", sub: "Rapporter og vidensgraf" },

  // Agenter og Jarvis
  { cat: "Agenter og Jarvis", id: "agent_task", kind: "ask", icon: "bot", label: "Giv en agent en opgave", sub: "Arbejder selv", text: "Giv en agent opgaven: " },
  { cat: "Agenter og Jarvis", id: "company_status", kind: "send", icon: "cpu", label: "Agent-virksomheden", sub: "Hvad laver agenterne?", text: "Hvordan går det i agent-virksomheden?" },
  { cat: "Agenter og Jarvis", id: "approvals", kind: "send", icon: "check", label: "Venter på dig", sub: "Godkendelser", text: "Hvad venter på min godkendelse?" },
  { cat: "Agenter og Jarvis", id: "widget", kind: "ask", icon: "grid", label: "Kort på forsiden", sub: "Jarvis laver kortet", text: "Læg et kort på forsiden med " },
  { cat: "Agenter og Jarvis", id: "mac", kind: "ask", icon: "cpu", label: "Styr din Mac", sub: "Åbn, skriv, se skærm", text: "På min Mac: " },
  { cat: "Agenter og Jarvis", id: "devices_find", kind: "send", icon: "search", label: "Find enheder derhjemme", sub: "TV, radio, højttalere på netværket", text: "Find enhederne på mit hjemmenetværk" },
  { cat: "Agenter og Jarvis", id: "device_do", kind: "ask", icon: "volume", label: "Styr TV og radio", sub: "Tænd, sluk, lyd, afspil – også når du er ude", text: "Styr enhed: " },
  { cat: "Agenter og Jarvis", id: "enheder", kind: "view", icon: "volume", label: "Enheder", sub: "Alle enheder derhjemme" },
  { cat: "Agenter og Jarvis", id: "self", kind: "ask", icon: "spark", label: "Forbedr Jarvis", sub: "Jarvis ændrer sig selv", text: "Jarvis, ændr dig selv så " },
  { cat: "Agenter og Jarvis", id: "cloud_pc", kind: "ask", icon: "globe", label: "Skycomputer", sub: "En browser i skyen, Jarvis styrer", text: "Brug skycomputeren til at " },
  { cat: "Agenter og Jarvis", id: "hjemmet", kind: "send", icon: "home", label: "Hjemmet", sub: "Kameraer, døre, alarm (Home Assistant)", text: "Vis hjemmet: kameraer, døre og alarm" },
  { cat: "Agenter og Jarvis", id: "live", kind: "view", icon: "bolt", label: "Live", sub: "Hvad agenterne laver lige nu" },
  { cat: "Agenter og Jarvis", id: "command", kind: "view", icon: "spark", label: "Kontrolcenter", sub: "Hele Jarvis på én skærm – agenter, AI, hukommelse, system" },
  { cat: "Agenter og Jarvis", id: "system", kind: "view", icon: "bolt", label: "System", sub: "Virker alle dele af Jarvis?" },
  { cat: "Agenter og Jarvis", id: "infrastruktur", kind: "view", icon: "layers", label: "Infrastruktur", sub: "Google-tal, opslag, video og billeder, telefonen – uden Mac" },
  { cat: "Agenter og Jarvis", id: "forbindelser", kind: "view", icon: "key", label: "Forbindelser", sub: "Mail, konti, bank, Mac" },
];

export function visibleFunctions(owner = isOwner(), can = canTool) {
  return CHAT_FUNCTIONS.filter((f) => f.always || (f.perm ? can(f.perm) : owner));
}

export function renderFunctionSheet(onPick) {
  const el = document.createElement("div");
  el.className = "sheet-wrap"; el.id = "fnSheet";
  const list = visibleFunctions();
  const cats = [...new Set(list.map((f) => f.cat))];
  const btn = (f) => `<button data-fn="${f.id}" type="button"><span class="fn-ic">${ic(f.icon, 20)}</span><span class="fn-txt"><b>${esc(f.label)}</b><small>${esc(f.sub || "")}</small></span></button>`;
  const agents = Object.entries(AGENTS).filter(([k]) => canAgent(k));
  el.innerHTML = `<div class="sheet-bg"></div><div class="sheet-panel fn-panel">
    <div class="sheet-grip"></div>
    <div class="sheet-head"><h3 style="margin:0">Funktioner</h3><button class="iconbtn" data-close aria-label="Luk">✕</button></div>
    <input class="fn-search" type="search" placeholder="Søg – fx faktura, mail, tegning" aria-label="Søg i funktioner" />
    ${list.some((f) => f.id === "code") ? webCard("data-web") : ""}
    <div class="fn-cats">${cats.map((c) => `<button type="button" data-cat="${esc(c)}">${esc(c)}</button>`).join("")}</div>
    <div class="fn-body">${cats.map((c) => `<section data-sec="${esc(c)}"><div class="sheet-cat">${esc(c)}</div><div class="fn-list">${list.filter((f) => f.cat === c).map(btn).join("")}</div></section>`).join("")}
      <div class="fn-none muted hidden">Ingen funktion passer – skriv det bare til Jarvis.</div>
      ${agents.length ? `<section data-sec="agents"><div class="sheet-cat">Skift assistent</div>
      <div class="fn-agents">${agents.map(([k, a]) => `<button data-agent="${k}" type="button"><span class="fn-ic">${ic(AGENT_ICON[k] || "bot", 18)}</span> ${esc(a.name)}</button>`).join("")}</div></section>` : ""}
    </div>
  </div>`;
  document.body.appendChild(el);
  const close = () => el.remove();
  const search = el.querySelector(".fn-search");
  search.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();
    let any = false;
    el.querySelectorAll("[data-fn]").forEach((b) => { const f = list.find((x) => x.id === b.dataset.fn); const hit = !q || `${f.label} ${f.sub} ${f.cat} ${f.text || ""}`.toLowerCase().includes(q); b.classList.toggle("hidden", !hit); any ||= hit; });
    el.querySelectorAll("section[data-sec]").forEach((sec) => { if (sec.dataset.sec !== "agents") sec.classList.toggle("hidden", !sec.querySelector("[data-fn]:not(.hidden)")); else sec.classList.toggle("hidden", !!q); });
    const wc = el.querySelector(".web-card"), web = !!wc && webMatches(q); if (wc) wc.hidden = !web;
    el.querySelector(".fn-none").classList.toggle("hidden", any || web);
    el.querySelector(".fn-cats").classList.toggle("hidden", !!q);
  });
  el.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]") || !e.target.closest(".sheet-panel")) return close();
    const web = e.target.closest("[data-web]");
    if (web) { close(); return onPick({ type: "tool", id: "code", kind: "view", web: web.dataset.kind || "" }); }
    const cat = e.target.closest("[data-cat]");
    if (cat) { el.querySelector(`section[data-sec="${CSS.escape(cat.dataset.cat)}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    const fn = e.target.closest("[data-fn]"); const ag = e.target.closest("[data-agent]");
    if (fn) { const f = list.find((x) => x.id === fn.dataset.fn); close(); onPick({ type: "tool", id: f.id, kind: f.kind, text: f.text }); }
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
