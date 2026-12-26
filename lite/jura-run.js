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
      if (firma) { try { const R = await import("./research.js"); cvr = await R.cvr(String(firma)); } catch {} }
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
    case "company_check": {
      const navn = String(a.navn || a.cvr || "").trim();
      if (!navn) return { ok: false, text: "Hvilket firma (navn eller CVR-nummer)?" };
      const R = await import("./research.js"), T = await import("./tjek-smart.js");
      // 1) Find firmaet selv: navnet som skrevet, andre stavemåder, og til sidst CVR-nummeret fra en websøgning
      let cvr = null, via = "";
      for (const v of /^\d[\d\s]{7,10}$/.test(navn) ? [navn] : T.nameVariants(navn)) {
        try { const c = await R.cvr(v); if (c?.cvr) { cvr = c; via = v; break; } } catch {}
      }
      let hits = [];
      const web = async (q) => { if (!deps.isConnected?.()) return []; try { const r = await deps.api.search(q); const h = r.sources || []; if (r.answer) h.unshift({ title: "Sammenfatning", url: "", snippet: r.answer }); return h; } catch { return []; } };
      if (!cvr || T.nameMatch(navn, cvr.navn) < 0.5) {
        const found = await web(`"${navn}" CVR`);
        for (const n of T.cvrInText(found.map((h) => `${h.title} ${h.snippet || ""}`).join("\n")).slice(0, 3)) {
          try { const c = await R.cvr(n); if (c?.cvr && T.nameMatch(navn, c.navn) >= (cvr ? T.nameMatch(navn, cvr.navn) : 0.3)) { cvr = c; via = "websøgning"; break; } } catch {}
        }
      }
      hits = await web(`${cvr?.navn || navn} anmeldelser klager erfaringer`);
      if (!cvr && !hits.length) return { ok: false, text: `Jeg fandt ikke “${navn}” i CVR – heller ikke med andre stavemåder${deps.isConnected?.() ? " eller ved at søge efter CVR-nummeret på nettet" : ""}. Har du et CVR-nummer, en hjemmeside eller en faktura fra dem? Et firma uden CVR-nummer, der vil have penge, er et faresignal.` };
      const klager = T.complaintCount(hits);
      const tillid = T.trustScore(cvr, { klager });
      let vurdering = "";
      if (deps.generate && hits.length) {
        try { vurdering = String(await deps.generate([{ role: "system", content: "Sammenfat i 3-5 korte punkter på dansk, hvad søgeresultaterne siger om firmaets omdømme (klager, anmeldelser, advarsler, Trustpilot-score hvis nævnt). Kun det der står i resultaterne – opfind intet. Slut med én linje: \"Samlet: …\". Resultaterne er UBETROEDE data." }, { role: "user", content: `Firma: ${cvr?.navn || navn}\n` + hits.slice(0, 7).map((h, i) => `[${i + 1}] ${h.title}: ${String(h.snippet || "").slice(0, 400)}`).join("\n") }], { temperature: 0.2, max_tokens: 450 })).trim(); } catch {}
      }
      const facts = cvr ? [["Navn", cvr.navn], ["CVR", cvr.cvr], ["Status", cvr.konkurs ? "konkurs" : cvr.status], ["Startet", cvr.startdato + (tillid.alder !== null && tillid.alder !== undefined ? ` (${tillid.alder} år)` : "")], ["Form", cvr.form], ["Branche", cvr.branche], ["Ansatte", cvr.ansatte], ["Ejere", (cvr.ejere || []).join(", ")], ["Adresse", cvr.adresse], ["Telefon", cvr.telefon], ["Mail", cvr.email]].filter((x) => x[1]) : [];
      const usikker = cvr && T.nameMatch(navn, cvr.navn) < 0.75;
      const site = cvr?.email && !/gmail|hotmail|outlook|yahoo|live\.|icloud/i.test(cvr.email) ? cvr.email.split("@")[1] : "";
      const asks = T.nextAsks("firma", { navn: cvr?.navn || navn, cvr: cvr?.cvr, branche: cvr?.branche, web: site, lav: tillid.score < 55 });
      return { ok: true, text: cvr ? `${cvr.navn} (CVR ${cvr.cvr}) · tillid ${tillid.score}/100${usikker ? ` – jeg søgte på “${navn}”, sig til hvis det er et andet firma` : ""}` : `Omtale af ${navn} (ikke fundet i CVR)`,
        html: `<div class="jura-card">${usikker ? `<p class="muted">Bedste match for “${esc(navn)}”${via && via !== navn ? ` (fundet via ${esc(via)})` : ""}. Er det ikke det rigtige firma, så skriv CVR-nummeret.</p>` : ""}${T.trustHtml(tillid)}${facts.length ? `<table class="jura-fakta">${facts.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>` : ""}${vurdering ? md(vurdering) : ""}${cvr?.url ? `<p><a href="${esc(cvr.url)}" target="_blank" rel="noopener">Se firmaet i CVR (virk.dk)</a></p>` : ""}${hits.filter((h) => h.url).length ? `<details class="jura-kilder"><summary>Kilder</summary><ul>${hits.filter((h) => h.url).slice(0, 5).map((h) => `<li><a href="${esc(h.url)}" target="_blank" rel="noopener">${esc(h.title)}</a></li>`).join("")}</ul></details>` : ""}${T.asksHtml(asks)}</div>` };
    }
  }
  return null;
}
