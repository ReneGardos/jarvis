// Jura i chatten: udfører værktøjerne law_lookup, case_analyze, contract_review, legal_letter, case_list, scam_check og
// company_check. Opslag i loven går gennem Jarvis-serveren (/api/legal/lookup → Retsinformation); uden login svarer
// Jarvis stadig, men alle henvisninger vises som "ikke verificeret". Logik og HTML ligger i jura.js (rene funktioner).
import { esc, save, state, uid } from "./core.js";
import { md } from "./md.js";
import * as J from "./jura.js";

const OFFLINE = "Log ind på Jarvis-serveren (Konto) for at slå op i Retsinformation – uden login kan jeg ikke kontrollere paragrafferne.";

async function lookup(deps, q, love = "") {
  if (!deps.isConnected?.()) return { laws: [], sources: [], problemer: [OFFLINE], offline: true };
  try {
    return await deps.api.get(`/api/legal/lookup?q=${encodeURIComponent(String(q).slice(0, 480))}${love ? `&love=${encodeURIComponent(love)}` : ""}`);
  } catch (e) { return { laws: [], sources: [], problemer: [e.message || String(e)] }; }
}
async function askJson(deps, messages, max_tokens = 1800) {
  const raw = await deps.generate(messages, { temperature: 0.2, max_tokens, json: true });
  const j = J.parseJson(raw);
  if (!j) throw new Error("Svaret kunne ikke læses – prøv igen om lidt");
  return j;
}
const sourcesHtml = (list) => {
  const laws = [...new Map(list.filter((s) => s.kind === "lov" && s.url).map((s) => [s.url, s.law])).entries()];
  const web = list.filter((s) => s.kind === "web" && s.url).slice(0, 4);
  return laws.length || web.length ? `<details class="jura-kilder"><summary>Kilder</summary><ul>${laws.map(([u, n]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)} (Retsinformation)</a></li>`).join("")}${web.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join("")}</ul></details>` : "";
};
const note = (lk) => (lk.offline ? `\n${OFFLINE}` : !lk.laws?.length && lk.problemer?.length ? "\nRetsinformation svarede ikke – henvisninger er ikke kontrolleret." : "");

/** Opgaver for frister med dato (ingen dubletter). Returnerer antal nye. */
function addDeadlines(deps, frister, prefix) {
  let n = 0;
  for (const t of J.deadlineTasks(frister, { prefix })) {
    if ((state.tasks || []).some((x) => !x.done && x.title === t.title)) continue;
    try { deps.applyAction?.({ tool: "task_create", title: t.title, due: t.due }); n++; } catch {}
  }
  return n;
}
function saveCase(situation, result) {
  const c = J.caseRecord({ id: uid(), situation, result });
  (state.cases ||= []).unshift(c);
  if (state.cases.length > 100) state.cases.length = 100;
  save("cases");
  return c;
}
/** Seneste vedhæftede fil(er) i samtalen (tekst fra Word/PDF/…), ellers den indsatte tekst. */
function contractText(a, deps) {
  const files = (deps.files?.() || []).filter((f) => f && f.text);
  if (files.length) return { text: files.map((f) => `--- ${f.name} ---\n${f.text}`).join("\n\n"), name: files.map((f) => f.name).join(", ") };
  const t = String(a.tekst || "").trim() || (String(deps.userText || "").length > 400 ? String(deps.userText) : "");
  return { text: t, name: "" };
}

/** Ét CVR-opslag: først direkte (cvrapi.dk fra telefonen), og fejler det (kvote, netværk, CORS), så via Jarvis-serveren. */
export async function cvrLookup(q, deps = {}) {
  const R = await import("./research.js"), T = await import("./tjek-smart.js");
  let err = "";
  try { const c = await R.cvr(String(q)); if (c?.cvr) return c; } catch (e) { err = String(e?.message || e); }
  if (deps.isConnected?.() && deps.api?.post && !/NOT_FOUND/i.test(err)) {
    try { const r = await deps.api.post("/api/intel/search", { query: String(q), providers: ["cvr"], depth: "quick" }); const c = T.cvrFromIntel(r?.results || [])[0]; if (c) return c; } catch {}
  }
  return null;
}

/** Tjek de overvågede firmaer (højst 5, én gang i døgnet). Returnerer ændringerne [{navn, cvr, aendringer}]. */
export async function checkWatched(deps = {}) {
  const T = await import("./tjek-smart.js");
  const list = state.settings.firmaWatch || [], out = [];
  for (const w of T.watchDue(list)) {
    const c = await cvrLookup(w.cvr, deps);
    w.tjekket = Date.now();
    if (!c) continue;
    const nu = T.watchSnap(c), ae = T.watchChanges(w.snap || {}, nu);
    if (ae.length) { out.push({ navn: c.navn || w.navn, cvr: w.cvr, aendringer: ae }); w.historik = [...(w.historik || []), { dato: new Date().toISOString().slice(0, 10), aendringer: ae }].slice(-10); }
    w.snap = nu; w.navn = c.navn || w.navn;
  }
  if (list.length) save("settings");
  return out;
}

export async function runLegal(a, deps) {
  const needAi = () => { if (!deps.generate) throw new Error("Ingen AI-model tilgængelig"); };
  switch (a.tool) {
    case "law_lookup": {
      needAi();
      const q = String(a.q || deps.userText || "").trim();
      if (q.length < 3) return { ok: false, text: "Hvad skal jeg slå op?" };
      const lk = await lookup(deps, q, a.love || ""), list = J.sourceList(lk);
      const answer = await deps.generate(J.lookupMessages({ q, list }), { temperature: 0.2, max_tokens: 900 });
      const paras = list.filter((s) => s.kind === "lov").slice(0, 6);
      return { ok: true, text: (lk.omraade ? `Område: ${lk.omraade}` : "Lovopslag") + note(lk),
        html: `<div class="jura-card">${md(String(answer || "").trim())}${paras.length ? `<details class="jura-paras"><summary>Paragrafferne (ordret fra Retsinformation)</summary>${paras.map((p) => `<p><b>${esc(p.title)}</b> ${esc(p.text)}</p>`).join("")}</details>` : ""}${sourcesHtml(list)}<p class="muted jura-fod">Jarvis er ikke advokat.</p>${(await import("./tjek-smart.js").then((T) => T.asksHtml(T.nextAsks("lov"))))}</div>` };
    }
    case "case_analyze": {
      needAi();
      const situation = String(a.situation || deps.userText || "").trim();
      if (situation.length < 10) return { ok: false, text: "Fortæl lidt mere om sagen: hvad er der sket, hvornår, og hvad vil du opnå?" };
      const lk = await lookup(deps, `${situation.slice(0, 300)} ${a.maal || ""}`, a.love || ""), list = J.sourceList(lk);
      const r = J.normalizeAnalysis(await askJson(deps, J.analysisMessages({ situation, maal: a.maal || "", list }), 2200), list);
      if (!r.kort && !r.regler.length) return { ok: false, text: "Jeg kunne ikke lave en vurdering – prøv at beskrive sagen igen." };
      saveCase(situation, r);
      const tasks = addDeadlines(deps, r.frister, "Frist");
      const T = await import("./tjek-smart.js");
      const asks = T.asksHtml(T.nextAsks("jura", { brev: T.LETTER_DEF[r.breve[0]] || "", frist: r.frister.some((f) => f.dato) }));
      return { ok: true, text: `${r.omraade || "Juridisk vurdering"} – sagen er gemt under Mine sager.${note(lk)}`, html: J.analysisHtml(r, { tasks }) + sourcesHtml(list) + asks };
    }
    case "contract_review": {
      needAi();
      const { text, name } = contractText(a, deps);
      if (text.length < 200) return { ok: false, text: "Vedhæft aftalen (PDF, Word eller billede-tekst) eller indsæt teksten, så gennemgår jeg den." };
      const lk = await lookup(deps, `${a.fokus || ""} ${text.slice(0, 400)}`, a.love || ""), list = J.sourceList(lk);
      const r = J.normalizeContract(await askJson(deps, J.contractMessages({ text, name, fokus: a.fokus || "", list }), 2400), list);
      const tasks = addDeadlines(deps, r.frister, "Aftale");
      const high = r.risici.filter((x) => x.alvor === "høj").length;
      return { ok: true, text: `${r.risici.length ? `${r.risici.length} punkt${r.risici.length > 1 ? "er" : ""} at se på${high ? ` (${high} alvorlige)` : ""}` : "Ingen urimelige vilkår fundet"}${tasks ? ` · ${tasks} frist(er) lagt i Opgaver` : ""}.${note(lk)}`,
        html: J.contractHtml(r) + sourcesHtml(list) + (await import("./tjek-smart.js").then((T) => T.asksHtml(T.nextAsks("aftale", { hoej: high > 0 })))) };
    }
    case "legal_letter": {
      needAi();
      const type = J.LEGAL_DOC_TYPES.includes(a.type) ? a.type : "juridisk_brev";
      let brief = String(a.brief || deps.userText || "").trim();
      // Tænk selv: hører brevet til en sag i Mine sager, så tag sagens fakta, frister og regler med
      const T = await import("./tjek-smart.js"), sag = T.relevantCase(state.cases || [], `${brief} ${deps.userText || ""}`);
      if (sag) brief = `${brief}\n\nSagen (fra Mine sager, ${sag.omraade || "jura"}): ${sag.situation}${sag.kort ? `\nVurdering: ${sag.kort}` : ""}${(sag.frister || []).length ? `\nFrister: ${sag.frister.map((f) => `${f.hvad}${f.dato ? " " + f.dato : ""}`).join("; ")}` : ""}${(sag.regler || []).length ? `\nRegler: ${sag.regler.map((r) => r.ref).join("; ")}` : ""}`.slice(0, 4000);
      if (brief.length < 10) return { ok: false, text: "Hvem skal brevet til, og hvad vil du opnå?" };
      const lk = type === "gdpr_indsigt" ? await lookup(deps, "indsigt persondata databeskyttelse", "databeskyttelsesloven") : await lookup(deps, brief.slice(0, 400), a.love || "");
      const list = J.sourceList(lk);
      const D = await import("./docs-ui.js");
      const sources = [...new Map(list.filter((s) => s.url).map((s) => [s.url, { title: s.kind === "lov" ? `${s.law} (Retsinformation)` : s.title, url: s.url }])).values()];
      const doc = await D.createDoc({ type, titel: a.titel || J.LEGAL_DOC_LABEL[type], brief, mappe: a.mappe || "Jura", billeder: false, facts: J.letterFacts(list), sources });
      const missing = JSON.stringify(doc.sections).match(/\[udfyld[^\]]*\]/g) || [];
      if (sag) { sag.updatedAt = Date.now(); (sag.breve ||= []).push({ doc: doc.id, title: doc.title, at: Date.now() }); save("cases"); }
      return { ok: true, doc: doc.id, text: `${doc.title} er klar i mappen “Jura”${sag ? ` (bygget på sagen “${sag.title.slice(0, 50)}”)` : ""}.${missing.length ? ` Udfyld ${missing.length} sted${missing.length > 1 ? "er" : ""} markeret [udfyld …], før du sender.` : ""} Læs brevet igennem – Jarvis er ikke advokat.${note(lk)}` };
    }
    case "case_list": {
      const T = await import("./tjek-smart.js");
      if (a.luk) {   // luk en sag (eller genåbn med "aaben")
        const c = T.relevantCase(state.cases || [], String(a.luk)) || (state.cases || []).find((x) => x.title.toLowerCase().includes(String(a.luk).toLowerCase()));
        if (!c) return { ok: false, text: `Fandt ingen åben sag om “${a.luk}”.` };
        c.status = "lukket"; c.updatedAt = Date.now(); save("cases");
        return { ok: true, text: `Sagen “${c.title.slice(0, 60)}” er lukket. Den ligger stadig under Mine sager.` };
      }
      const q = String(a.q || "").toLowerCase(), t0 = new Date().toISOString().slice(0, 10);
      const all = (state.cases || []).filter((c) => !q || `${c.title} ${c.omraade} ${c.situation}`.toLowerCase().includes(q));
      const nextOf = (c) => (c.frister || []).filter((f) => f.dato && f.dato >= t0).sort((x, y) => x.dato.localeCompare(y.dato))[0];
      // Sager med den nærmeste frist først, lukkede sidst
      const list = all.sort((x, y) => (x.status === "lukket") - (y.status === "lukket") || String(nextOf(x)?.dato || "9999").localeCompare(String(nextOf(y)?.dato || "9999")) || (y.updatedAt || 0) - (x.updatedAt || 0)).slice(0, 10);
      if (!list.length) return { ok: true, text: "Ingen sager endnu. Fortæl mig om en sag, så vurderer jeg den og holder styr på fristerne." };
      const days = (d) => Math.round((Date.parse(d + "T12:00") - Date.parse(t0 + "T12:00")) / 864e5);
      const top = list.find((c) => c.status !== "lukket");
      const haster = list.filter((c) => c.status !== "lukket" && nextOf(c) && days(nextOf(c).dato) <= 7);
      const nxt = top ? T.asksHtml([[`Næste skridt i “${top.title.slice(0, 30)}”`, `Hvad er næste skridt i sagen “${top.title}”? Se på frister og det, vi ved, og sig hvad jeg skal gøre nu.`], [`Skriv brevet i sagen`, `Skriv det brev, der skal sendes nu i sagen “${top.title}”, klar til at sende.`], [`Luk “${top.title.slice(0, 24)}”`, `Luk sagen “${top.title}”`]]) : "";
      const open = list.filter((c) => c.status !== "lukket").length;
      return { ok: true, text: `${open} åben${open === 1 ? "" : "e"} sag${open === 1 ? "" : "er"}${haster.length ? ` – ${haster.length} med frist inden for en uge` : ""}.`, html: `<div class="jura-card">${list.map((c) => {
        const nx = nextOf(c), d = nx ? days(nx.dato) : null;
        return `<details${c === top ? " open" : ""}><summary><b>${esc(c.title)}</b>${c.status === "lukket" ? ' <span class="badge">lukket</span>' : ""}${c.omraade ? ` · ${esc(c.omraade)}` : ""}${nx ? ` · <span class="${d <= 7 ? "haster" : ""}">⏰ ${esc(nx.hvad.slice(0, 40))} ${d === 0 ? "i dag" : `om ${d} dag${d === 1 ? "" : "e"}`}</span>` : ""}</summary><p>${esc(c.kort)}</p>${(c.regler || []).length ? `<p class="muted">${c.regler.map((r) => esc(r.ref)).join(" · ")}</p>` : ""}${(c.breve || []).length ? `<p class="muted">Breve: ${c.breve.map((b) => esc(b.title)).join(", ")}</p>` : ""}</details>`;
      }).join("")}${nxt}</div>` };
    }
    case "scam_check": {
      needAi();
      const tekst = String(a.tekst || "").trim() || (deps.userText && String(deps.userText).length > 30 ? String(deps.userText) : "");
      if (!tekst && !a.nummer && !a.url && !a.firma) return { ok: false, text: "Indsæt beskeden, linket, nummeret eller firmanavnet, så tjekker jeg det." };
      // Jarvis finder selv links, numre, CVR-numre og faresignaler i beskeden – også dem, der ikke blev sendt med
      const T = await import("./tjek-smart.js");
      const sig = T.scamSignals(tekst, { url: a.url || "", nummer: a.nummer || "" });
      const url = a.url || sig.urls[0] || "", nummer = a.nummer || sig.phones[0] || "";
      let cvr = null, hits = [];
      const firma = a.firma || sig.cvrs[0] || "";
      if (firma) cvr = await cvrLookup(firma, deps);
      // Tænk selv: hent selve siden (kun tekst, via serveren – ingen klik) og se, hvad den beder om
      if (url && deps.isConnected?.() && deps.api?.side) {
        const full = /^https?:\/\//i.test(url) ? url.replace(/^http:/i, "https:") : `https://${url}`;
        try { const pg = await Promise.race([deps.api.side(full), new Promise((_, rej) => setTimeout(() => rej(new Error("tid")), 12000))]); const dom = full.replace(/^https?:\/\//i, "").split(/[/?#]/)[0].replace(/^www\./, "");
          for (const f of T.pageSignals(pg, dom)) if (!sig.flags.some((x) => x.tekst === f.tekst)) sig.flags.push(f);
          sig.score = Math.min(10, sig.flags.reduce((n, x) => n + x.vaegt, 0)); sig.risiko = sig.score >= 5 ? "høj" : sig.score >= 2 ? "middel" : sig.flags.length ? "lav" : "ingen"; sig.side = pg?.title || dom;
        } catch {}
      }
      const q = [url && String(url).replace(/^https?:\/\//, "").split("/")[0], nummer, a.firma].filter(Boolean).join(" ");
      if (q && deps.isConnected?.()) { try { const r = await deps.api.search(`${q} svindel anmeldelser`); hits = (r.sources || []).slice(0, 6); if (r.answer) hits.unshift({ title: "Sammenfatning fra websøgning", url: "", snippet: r.answer }); } catch {} }
      const r = J.normalizeScam(await askJson(deps, J.scamMessages({ tekst, nummer, url, firma: a.firma || "", cvr, hits, signals: sig.flags.map((x) => x.tekst) }), 1000));
      // Ser Jarvis selv tydelige faresignaler, men AI'en siger "lav", så stoler han ikke blindt på AI'en
      const order = ["lav", "uklar", "middel", "høj"], foer = r.risiko;
      if (sig.risiko === "høj" && order.indexOf(r.risiko) < order.indexOf("høj")) r.risiko = order.indexOf(r.risiko) < order.indexOf("middel") ? "middel" : "høj";
      if (sig.risiko === "høj" && sig.score >= 7) r.risiko = "høj";
      if (r.risiko !== foer) {   // forklar, hvorfor Jarvis ikke fulgte den mildere vurdering
        r.kort = `Jeg fandt selv ${sig.flags.length} tydelige faresignaler (se nedenfor), så jeg vurderer det strengere end den første, mildere vurdering.`;
        if (!r.goer.length) r.goer = ["Klik ikke på linket, og betal ikke.", "Gå selv ind på den officielle side eller app (skriv adressen selv) og tjek der.", "Slet beskeden – og har du allerede givet kortoplysninger, så ring til din bank og spær kortet."];
        if (!r.anmeld.length) r.anmeld = ["Politiet (politi.dk) – anmeld forsøg på svindel"];
      }
      const asks = T.nextAsks("svindel", { cvr: cvr?.cvr, hoej: r.risiko === "høj" || r.risiko === "middel" });
      return { ok: true, text: { høj: "Høj risiko – lad være med at klikke, svare eller betale.", middel: "Vær forsigtig.", lav: "Det ser ægte ud.", uklar: "Det kan ikke afgøres sikkert." }[r.risiko], html: J.scamHtml(r, cvr).replace(/<\/div>$/, `${T.signalsHtml(sig)}${T.asksHtml(asks)}</div>`) };
    }
    case "company_watch": {
      const T = await import("./tjek-smart.js");
      const list = (state.settings.firmaWatch ||= []);
      if (a.stop) {
        const f = String(a.stop).toLowerCase(), foer = list.length;
        state.settings.firmaWatch = f === "alle" ? [] : list.filter((w) => w.cvr !== f && !String(w.navn).toLowerCase().includes(f)); save("settings");
        return { ok: true, text: `Stoppede overvågning af ${foer - state.settings.firmaWatch.length} firma(er).` };
      }
      if (!a.cvr && !a.navn) {
        if (!list.length) return { ok: true, text: "Du overvåger ingen firmaer. Tjek et firma, og tryk “Overvåg”, så siger jeg til, hvis status, ejere eller adresse ændrer sig." };
        return { ok: true, text: `Du overvåger ${list.length} firma${list.length > 1 ? "er" : ""}.`, html: `<div class="jura-card"><ul>${list.map((w) => `<li><b>${esc(w.navn)}</b> (CVR ${esc(w.cvr)}) · ${esc(w.snap?.status || "")}${w.tjekket ? ` · tjekket ${esc(new Date(w.tjekket).toLocaleDateString("da-DK"))}` : ""}${(w.historik || []).length ? `<br><span class="muted">Ændringer: ${w.historik.map((h) => `${esc(h.dato)}: ${h.aendringer.map((x) => esc(x.felt)).join(", ")}`).join(" · ")}</span>` : ""}</li>`).join("")}</ul></div>` };
      }
      const c = await cvrLookup(a.cvr || a.navn, deps);
      if (!c) return { ok: false, text: `Jeg fandt ikke “${a.cvr || a.navn}” i CVR – skriv CVR-nummeret, så kan jeg overvåge det.` };
      if (!list.some((w) => w.cvr === String(c.cvr))) list.push({ cvr: String(c.cvr), navn: c.navn, snap: T.watchSnap(c), tjekket: Date.now(), oprettet: Date.now() });
      save("settings");
      return { ok: true, text: `Jeg overvåger nu ${c.navn} (CVR ${c.cvr}) og tjekker én gang i døgnet, når du åbner Jarvis. Ændrer status, ejere, navn eller adresse sig, siger jeg til.` };
    }
    case "company_check": {
      const navn = String(a.navn || a.cvr || "").trim();
      if (!navn) return { ok: false, text: "Hvilket firma (navn eller CVR-nummer)?" };
      const R = await import("./research.js"), T = await import("./tjek-smart.js");
      const online = !!deps.isConnected?.();
      const lookup = (q) => cvrLookup(q, deps);
      const web = async (q) => { if (!online) return []; try { const r = await deps.api.search(q); const h = r.sources || []; if (r.answer) h.unshift({ title: "Sammenfatning", url: "", snippet: r.answer }); return h; } catch { return []; } };
      const better = (c) => c && (!cvr || T.nameMatch(navn, c.navn) > T.nameMatch(navn, cvr.navn));
      let cvr = null, via = "";
      // 1) Navnet som skrevet og andre stavemåder (sideløbende med en websøgning efter firmaet)
      const isNum = /^\d[\d\s]{7,10}$/.test(navn);
      const [found, firstHits] = await Promise.all([
        (async () => { for (const v of isNum ? [navn] : T.nameVariants(navn)) { const c = await lookup(v); if (c) return { c, v }; } return null; })(),
        isNum ? Promise.resolve([]) : web(`${navn} CVR`),
      ]);
      if (found) { cvr = found.c; via = found.v; }
      // 2) Ikke fundet eller dårligt match: CVR-numre og firmanavne i søgeresultaterne, og til sidst firmaets egen hjemmeside
      let site = "";
      if (!isNum && (!cvr || T.nameMatch(navn, cvr.navn) < 0.75)) {
        const txt = firstHits.map((h) => `${h.title} ${h.snippet || ""}`).join("\n");
        for (const n of T.cvrInText(txt).slice(0, 3)) { const c = await lookup(n); if (better(c) && T.nameMatch(navn, c.navn) >= 0.4) { cvr = c; via = "søgeresultaterne"; } }
        for (const n of T.namesInText(txt).slice(0, 3)) { if (cvr && T.nameMatch(navn, cvr.navn) >= 0.9) break; const c = await lookup(n); if (better(c) && T.nameMatch(navn, c.navn) >= 0.5) { cvr = c; via = n; } }
        site = T.officialSite(firstHits, navn);
        if (site && online && (!cvr || T.nameMatch(navn, cvr.navn) < 0.75)) {
          try { const pg = await deps.api.side(`https://${site}`); for (const n of T.cvrInText(pg?.text || "").slice(0, 2)) { const c = await lookup(n); if (c && (!cvr || T.nameMatch(navn, c.navn) >= T.nameMatch(navn, cvr.navn) - 0.1)) { cvr = c; via = `hjemmesiden ${site}`; break; } } } catch {}
        }
      }
      const hits = [...await web(`${cvr?.navn || navn} anmeldelser klager erfaringer`), ...firstHits.filter((h) => h.url)].filter((h, i, arr) => !h.url || arr.findIndex((x) => x.url === h.url) === i);
      if (!site) site = T.officialSite(hits, cvr?.navn || navn);
      if (!cvr && !hits.length) return { ok: false, text: `Jeg fandt ikke “${navn}” i CVR – heller ikke med andre stavemåder${online ? " eller på nettet" : " (log ind under Konto, så kan jeg også søge på nettet og på firmaets hjemmeside)"}. Har du et CVR-nummer, en hjemmeside eller en faktura fra dem? Et firma uden CVR-nummer, der vil have penge, er et faresignal.` };
      const klager = T.complaintCount(hits), rating = T.ratingFromHits(hits);
      // Økonomi: de offentliggjorte årsrapporter (Erhvervsstyrelsen) via Jarvis-serveren
      let oek = null;
      if (cvr?.cvr && online && deps.api?.get) {
        try { oek = await Promise.race([deps.api.get(`/api/legal/firma?cvr=${encodeURIComponent(cvr.cvr)}`), new Promise((_, rej) => setTimeout(() => rej(new Error("tid")), 30000))]); } catch { oek = null; }
      }
      const tillid = T.trustScore(cvr, { klager, rating, oekonomi: oek?.analyse || null });
      // Jarvis' samlede vurdering – som en revisor: kan man trygt handle med dem, styrker, svagheder og konkrete råd
      let dom = null;
      if (deps.generate && (cvr || hits.length)) {
        try { dom = T.normalizeVerdict(J.parseJson(await deps.generate(T.verdictMessages({ navn: cvr?.navn || navn, cvr, oekonomi: oek, rating, hits, tillid, formaal: String(deps.userText || "").slice(0, 300) }), { temperature: 0.2, max_tokens: 900, json: true }))); } catch { dom = null; }
      }
      const facts = cvr ? [["Navn", cvr.navn], ["CVR", cvr.cvr], ["Status", cvr.konkurs ? "konkurs" : cvr.status], ["Startet", cvr.startdato + (tillid.alder !== null && tillid.alder !== undefined ? ` (${tillid.alder} år)` : "")], ["Form", cvr.form], ["Branche", cvr.branche], ["Ansatte", cvr.ansatte], ["Ejere", (cvr.ejere || []).join(", ")], ["Adresse", cvr.adresse], ["Telefon", cvr.telefon], ["Mail", cvr.email], ["Hjemmeside", site]].filter((x) => x[1]) : (site ? [["Hjemmeside", site]] : []);
      const usikker = cvr && T.nameMatch(navn, cvr.navn) < 0.75;
      const web2 = site || (cvr?.email && !/gmail|hotmail|outlook|yahoo|live\.|icloud/i.test(cvr.email) ? cvr.email.split("@")[1] : "");
      const asks = T.nextAsks("firma", { navn: cvr?.navn || navn, cvr: cvr?.cvr, branche: cvr?.branche, web: web2, lav: tillid.score < 55, overvaaget: (state.settings.firmaWatch || []).some((w) => w.cvr === cvr?.cvr) });
      if (cvr && oek?.aar?.length) asks.push([`Lav en firmarapport som dokument`, `Lav en samlet firmarapport som dokument om ${cvr.navn} (CVR ${cvr.cvr}) med CVR-oplysninger, regnskabstallene for de seneste år, anmeldelser, risici og din vurdering.`]);
      const ratingHtml = rating ? `<p>⭐ <b>${esc(String(rating.score).replace(".", ","))}/5</b> på ${rating.url ? `<a href="${esc(rating.url)}" target="_blank" rel="noopener">${esc(rating.kilde)}</a>` : esc(rating.kilde)}${rating.antal ? ` (${rating.antal} anmeldelser)` : ""}</p>` : "";
      const foundVia = cvr && via && via !== navn ? `<p class="muted">CVR fundet via ${esc(via)}.</p>` : "";
      const notFound = !cvr ? `<p class="muted">Jeg fandt ikke firmaet i CVR (heller ikke med andre stavemåder${site ? ` eller på ${esc(site)}` : ""}). Skriv CVR-nummeret, hvis du har det – det står tit nederst på deres hjemmeside eller på en faktura.</p>` : "";
      const head = cvr ? `<div class="tjek-head"><div><b class="tjek-navn">${esc(cvr.navn)}</b><span class="muted">CVR ${esc(cvr.cvr)}${cvr.branche ? ` · ${esc(cvr.branche)}` : ""}${cvr.adresse ? ` · ${esc(cvr.adresse.split(",").pop().trim())}` : ""}</span></div></div>` : "";
      const fakta = facts.length ? `<details class="tjek-sek"><summary><h4>CVR-oplysninger</h4></summary><table class="jura-fakta">${facts.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${k === "Hjemmeside" ? `<a href="https://${esc(v)}" target="_blank" rel="noopener">${esc(v)}</a>` : esc(v)}</td></tr>`).join("")}</table>${foundVia}${cvr?.url ? `<p><a href="${esc(cvr.url)}" target="_blank" rel="noopener">Se firmaet i CVR (virk.dk)</a></p>` : ""}</details>` : "";
      const omd = (ratingHtml || hits.filter((h) => h.url).length) ? `<details class="tjek-sek"><summary><h4>Omdømme og omtale</h4></summary>${ratingHtml}${klager ? `<p>⚠️ ${klager} søgeresultat${klager > 1 ? "er" : ""} nævner klager eller advarsler.</p>` : ""}${hits.filter((h) => h.url).length ? `<ul>${hits.filter((h) => h.url).slice(0, 6).map((h) => `<li><a href="${esc(h.url)}" target="_blank" rel="noopener">${esc(h.title)}</a></li>`).join("")}</ul>` : ""}</details>` : "";
      const lead = dom?.konklusion ? `${dom.konklusion}` : "";
      return { ok: true, text: cvr ? `${cvr.navn} (CVR ${cvr.cvr}) · tillid ${tillid.score}/100${oek?.aar?.length ? ` · ${oek.aar.length} årsrapport${oek.aar.length > 1 ? "er" : ""} læst` : ""}${usikker ? ` – jeg søgte på “${navn}”, sig til hvis det er et andet firma` : ""}${lead ? `. ${lead}` : ""}` : `Omtale af ${navn} (ikke fundet i CVR)`,
        html: `<div class="jura-card tjek-rapport">${head}${usikker ? `<p class="muted">Bedste match for “${esc(navn)}”. Er det ikke det rigtige firma, så skriv CVR-nummeret.</p>` : ""}${notFound}${T.verdictHtml(dom)}${T.trustHtml(tillid)}${T.econHtml(oek)}${fakta}${omd}${T.asksHtml(asks.slice(0, 4))}<p class="muted jura-fod">Bygget på CVR, Erhvervsstyrelsens årsrapporter og søgeresultater – ikke en kreditvurdering.</p></div>` };
    }
  }
  return null;
}
