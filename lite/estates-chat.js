// Chatten → Mine ejendomme: tilføj ejendomme og poster, og giv overblik. Alt gemmes lokalt og synkroniseres.
import { esc, save, state, toast } from "./core.js";
import { CATS, FREQ_TXT, TYPES, addItem, taxPortfolio, taxYear, estateSummary, findEstate, normalizeEstate, num, portfolio, saleCalc, setPayment, setValue, yearReport } from "./estates.js";

const kr = (n) => (Math.round(Number(n) || 0)).toLocaleString("da-DK") + " kr";
const list = () => (state.estates ||= []);
const put = (e) => { const i = list().findIndex((x) => x.id === e.id); if (i < 0) state.estates = [...list(), e]; else state.estates[i] = e; save("estates"); };
const kk = (n) => { const v = Math.round(Number(n) || 0); return Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(2).replace(".", ",")} mio` : v.toLocaleString("da-DK") + " kr"; };
const goBtn = `<button type="button" class="btn sub sm" data-go-page="ejendomme">Åbn Mine ejendomme</button>`;
const openBtn = (e, label = "Åbn ejendommen") => `<button type="button" class="btn sub sm" data-es-chat="open:${esc(e.id)}">${label}</button>`;
const kpis = (items) => `<div class="ec-kpis">${items.filter(Boolean).map(([v, l, cls]) => `<div class="${cls || ""}"><b>${v}</b><small>${esc(l)}</small></div>`).join("")}</div>`;
const card = (title, sub, body, acts = "") => `<div class="ec"><div class="ec-h"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ""}</div>${body}${acts ? `<div class="ec-acts">${acts}</div>` : ""}</div>`;
const sign = (n) => (n < 0 ? "neg" : n > 0 ? "pos" : "");

export function overviewHtml(e) {
  if (e) {
    const r = estateSummary(e);
    return card(e.navn, TYPES[e.type] || "", kpis([[kk(r.vaerdi - r.gaeld), "Friværdi", "big"], [kk(r.vaerdi), "Værdi"], [kk(r.gaeld), "Gæld"], [kr(r.udgiftMd), "Udgifter pr. md"], r.lejeAar ? [kr(r.cashflowMd), "Cashflow pr. md", sign(r.cashflowMd)] : null])
      + (r.advarsler.length ? `<ul class="ec-warn">${r.advarsler.slice(0, 4).map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""),
      openBtn(e) + `<button type="button" class="btn sub sm" data-es-chat="find:${esc(e.id)}">Find udgifter og lån selv</button>`);
  }
  const P = portfolio(list()), act = list().filter((x) => x.status !== "solgt");
  return card("Mine ejendomme", `${P.antal} ${P.antal === 1 ? "ejendom" : "ejendomme"}`,
    kpis([[kk(P.friv), "Friværdi", "big"], [kk(P.vaerdi), "Samlet værdi"], [kk(P.gaeld), "Gæld"], [kr(P.udgiftMd), "Udgifter pr. md"], [kr(P.cashflowMd), "Cashflow pr. md", sign(P.cashflowMd)]])
    + `<div class="ec-rows">${act.map((x) => { const r = estateSummary(x); return `<button type="button" class="ec-row" data-es-chat="open:${esc(x.id)}"><span><b>${esc(x.navn)}</b><small>${esc(TYPES[x.type] || "")}${r.advarsler.length ? ` · ${r.advarsler.length} ting at se på` : ""}</small></span><span class="r"><b>${kk(r.vaerdi)}</b><small>${kr(r.udgiftMd)}/md</small></span></button>`; }).join("")}</div>`
    + (P.frister.length ? `<div class="ec-sec"><h5>Næste frister</h5><ul class="ec-list">${P.frister.slice(0, 4).map((f) => `<li><span>${esc(f.ejendom)} – ${esc(f.tekst)}</span><b>${esc(f.dato)}</b></li>`).join("")}</ul></div>` : ""),
    goBtn + (act.length ? `<button type="button" class="btn sub sm" data-es-chat="find:alle">Find udgifter og lån selv</button>` : ""));
}

export function estateAdd(a) {
  const navn = String(a.navn || a.adresse || "").trim();
  if (!navn) return { ok: false, text: "Hvad hedder ejendommen, eller hvad er adressen?" };
  if (findEstate(list(), a.adresse || navn) && !a.ny) return { ok: false, text: `${navn} findes allerede – brug estate_update til at ændre den.` };
  let e = normalizeEstate({ ...a, navn, vaerdi_dato: a.vaerdi ? new Date().toISOString().slice(0, 10) : "" });
  if (a.husleje) e = addItem(e, "indtaegt", { navn: "Husleje", beloeb: a.husleje, frekvens: "md", lejer: a.lejer || "" });
  if (a.restgaeld) e = addItem(e, "laan", { navn: a.laan_navn || "Realkreditlån", restgaeld: a.restgaeld, rente_pct: a.rente_pct, ydelse: a.ydelse, frekvens: "md" });
  put(e);
  const r = estateSummary(e);
  return { ok: true, text: `${e.navn} er tilføjet (${TYPES[e.type]}). ${r.advarsler[0] || ""} Fortæl mig udgifterne (ejendomsskat, forsikring, renovation, vand, el, varme …), så regner jeg den rigtige pris.`, html: overviewHtml(e) };
}

export function estateUpdate(a) {
  const e0 = findEstate(list(), a.ejendom || a.navn || a.adresse);
  if (!e0) return { ok: false, text: list().length ? `Hvilken ejendom? Du har: ${list().map((e) => e.navn).join(", ")}.` : "Du har ingen ejendomme endnu – tilføj en først." };
  let e = normalizeEstate(e0);
  const done = [];
  try {
    for (const [type, key] of [["udgift", "udgifter"], ["laan", "laan"], ["indtaegt", "indtaegter"], ["opgave", "opgaver"]]) {
      const v = a[type] || a[key];
      for (const x of Array.isArray(v) ? v : v ? [v] : []) { e = addItem(e, type, x); done.push(type === "udgift" ? `${x.navn || CATS[e.udgifter.at(-1).kategori].split(" (")[0]} ${kr(num(x.beloeb))}` : type); }
    }
    if (a.undersoegelse) { e = addItem(e, "undersoegelse", { titel: String(a.undersoegelse.titel || "Undersøgelse").slice(0, 100), tekst: String(a.undersoegelse.tekst || "").slice(0, 8000), dato: new Date().toISOString().slice(0, 10) }); done.push("undersøgelse gemt"); }
  } catch (err) { return { ok: false, text: err.message }; }
  try {
    for (const b of Array.isArray(a.betaling) ? a.betaling : a.betaling ? [a.betaling] : []) {
      const rents = e.indtaegter.filter((x) => (x.frekvens || "md") === "md");
      const i = b.lejer ? rents.find((x) => `${x.lejer} ${x.navn}`.toLowerCase().includes(String(b.lejer).toLowerCase())) : (rents.filter((x) => x.fra).at(-1) || rents.at(-1));
      if (!i) throw new Error("Ejendommen har ingen lejere registreret");
      e = setPayment(e, i.id, b.maaned || new Date().toISOString().slice(0, 7), b.status === "mangler" ? "mangler" : "betalt");
      done.push(`husleje ${b.maaned || "denne md"} ${b.status === "mangler" ? "ikke betalt" : "betalt"}`);
    }
  } catch (err) { return { ok: false, text: err.message }; }
  const f = a.felter || {};
  if (f.vaerdi) { e = setValue(e, f.vaerdi, f.vaerdi_kilde || "dig"); delete f.vaerdi; done.push("værdi"); }
  for (const k of ["navn", "adresse", "type", "status", "koebspris", "koebsdato", "vaerdi", "boligareal", "grund", "noter"]) if (f[k] != null && f[k] !== "") { e[k] = f[k]; done.push(k); }
  e = normalizeEstate({ ...e, updated: Date.now() });
  put(e);
  const r = estateSummary(e);
  return { ok: true, text: `${e.navn}: ${done.join(", ") || "intet ændret"}. Udgifter nu ${kr(r.udgiftMd)}/md${r.lejeAar ? `, cashflow ${kr(r.cashflowMd)}/md` : ""}.`, html: overviewHtml(e) };
}

export function estateOverview(a) {
  const e = a.ejendom ? findEstate(list(), a.ejendom) : null;
  if (a.ejendom && !e) return { ok: false, text: `Fandt ikke ${a.ejendom}.` };
  if (!list().length) return { ok: true, text: "Du har ingen ejendomme registreret endnu.", html: goBtn };
  const P = portfolio(list());
  const text = e ? `${e.navn}: ${(() => { const r = estateSummary(e); return `værdi ${kr(r.vaerdi)}, gæld ${kr(r.gaeld)}, udgifter ${kr(r.udgiftMd)}/md, drift ${kr(r.driftAar)}/år${r.lejeAar ? `, cashflow ${kr(r.cashflowMd)}/md` : ""}. ${r.advarsler.join(" ")}`; })()}`
    : `${P.antal} ejendomme: værdi ${kr(P.vaerdi)}, gæld ${kr(P.gaeld)}, friværdi ${kr(P.friv)}, udgifter ${kr(P.udgiftMd)}/md, cashflow ${kr(P.cashflowMd)}/md. ${P.advarsler.slice(0, 3).map((x) => `${x.ejendom}: ${x.tekst}`).join(" ")}`;
  return { ok: true, text, lead: "", html: overviewHtml(e) };
}

export function estateReport(a) {
  const e = findEstate(list(), a.ejendom) || (list().length === 1 ? list()[0] : null); if (!e) return { ok: false, text: list().length ? `Hvilken ejendom? Du har: ${list().map((x) => x.navn).join(", ")}.` : "Du har ingen ejendomme endnu." };
  const aar = Number(a.aar) || new Date().getFullYear(), r = yearReport(e, aar), par = !!state.settings?.esSkat?.par;
  const T = taxYear(e, aar, { par }), P = taxPortfolio(list(), aar, { par });
  const skat = T.linjer.length ? ` Skat (overslag): ${T.linjer.map(([l, v]) => `${l} ${kr(v)}`).join("; ")}.${list().length > 1 ? ` Alle ejendomme: renter ${kr(P.renter)} → rentefradrag ca. ${kr(P.fradrag)}.` : ""} ${T.note}` : "";
  const cat = (k) => CATS[k]?.split(" (")[0] || k;
  const row = (l, v, cls = "") => `<li class="${cls}"><span>${esc(l)}</span><b>${kr(v)}</b></li>`;
  const html = card(`Regnskab ${r.aar}`, e.navn,
    kpis([[kr(r.resultat), "Resultat", `big ${sign(r.resultat)}`], [kr(r.indtaegter), "Indtægter"], [kr(r.udgifter_i_alt + r.renter), "Udgifter inkl. renter"]])
    + `<ul class="ec-list">${row("Indtægter", r.indtaegter)}${Object.entries(r.udgifter).map(([k, v]) => row(cat(k), -v, "sub")).join("")}${r.renter ? row("Renter og bidrag", -r.renter, "sub") : ""}${row("Resultat", r.resultat, "tot")}</ul>`
    + (T.linjer.length ? `<div class="ec-sec"><h5>Skat (overslag)</h5><ul class="ec-list">${T.linjer.map(([l, v]) => row(l, v, "sub")).join("")}</ul><p class="ec-note">${esc(T.note || "")}</p></div>` : "")
    + (r.note ? `<p class="ec-note">${esc(r.note)}</p>` : ""), openBtn(e, "Åbn regnskabet"));
  return { ok: true, text: `${e.navn} ${r.aar}: indtægter ${kr(r.indtaegter)}, udgifter ${kr(r.udgifter_i_alt)} + renter og bidrag ${kr(r.renter)} → resultat ${kr(r.resultat)}. Udgifter: ${Object.entries(r.udgifter).map(([k, v]) => `${cat(k)} ${kr(v)}`).join(", ")}.${skat} ${r.note}`,
    lead: "", html };
}

export function estateSale(a) {
  const e = findEstate(list(), a.ejendom) || (list().length === 1 ? list()[0] : null); if (!e) return { ok: false, text: "Hvilken ejendom?" };
  const s = saleCalc(e, { pris: a.pris, maegler_pct: a.maegler_pct ?? 1.5 });
  const row = (l, v, cls = "") => `<li class="${cls}"><span>${esc(l)}</span><b>${kr(v)}</b></li>`;
  return { ok: true, text: `Sælger du ${e.navn} for ${kr(s.pris)}: mægler og salg ca. ${kr(s.maegler + s.oevrige)}, lån ${kr(s.gaeld)} → ca. ${kr(s.provenu)} til dig. Avance ${kr(s.avance)}. ${s.skat}. ${s.note}`, lead: "",
    html: card("Hvis du sælger", e.navn, kpis([[kk(s.provenu), "Til dig", `big ${sign(s.provenu)}`], [kk(s.pris), "Salgspris"], [kk(s.avance), "Avance", sign(s.avance)]])
      + `<ul class="ec-list">${row("Salgspris", s.pris)}${row("Mægler og salg (ca.)", -(s.maegler + s.oevrige), "sub")}${row("Lån der indfries", -s.gaeld, "sub")}${row("Til dig", s.provenu, "tot")}</ul><p class="ec-note">${esc([s.skat, s.note].filter(Boolean).join(". "))}</p>`, openBtn(e)) };
}

export async function estateCheck(a) {
  const e = findEstate(list(), a.ejendom) || (list().length === 1 ? list()[0] : null); if (!e) return { ok: false, text: list().length ? `Hvilken ejendom? Du har: ${list().map((x) => x.navn).join(", ")}.` : "Du har ingen ejendomme endnu." };
  const F = await import("./estates-find.js");
  const C = F.expenseChecklist(e);
  const lines = C.rows.filter((r) => r.status !== "ok").map((r) => `${r.navn}: ${r.status === "mangler" ? "mangler" : r.status === "tjek" ? "tjek om den findes" : r.note}${r.typisk ? ` (typisk ${kr(r.typisk[0])}–${kr(r.typisk[1])}/år)` : ""} – findes i ${r.hvor}`);
  const PILL = { ok: ["ok", "Med"], mangler: ["bad", "Mangler"], tjek: ["tjek", "Tjek"] };
  const order = { mangler: 0, afviger: 1, tjek: 2, ok: 3 };
  const rows = [...C.rows].sort((x, y) => (order[x.status] ?? 1) - (order[y.status] ?? 1));
  const html = card("Udgiftstjek", e.navn,
    kpis([[String(C.mangler), "mangler", C.mangler ? "neg" : ""], [String(C.afvigelser), "afviger"], [String(C.tjek), "skal tjekkes"], [String(C.rows.filter((r) => r.status === "ok").length), "er med", "pos"]])
    + `<ul class="ec-chk">${rows.map((r) => { const [cls, lab] = PILL[r.status] || ["tjek", "Afviger"]; return `<li><i class="ec-pill ${cls}">${lab}</i><span><b>${esc(r.navn)}</b><small>${r.aar ? `${kr(r.aar)}/år` : r.typisk ? `typisk ${kr(r.typisk[0])}–${kr(r.typisk[1])}/år` : ""}${r.status !== "ok" && r.note ? ` · ${esc(r.note)}` : ""}${r.status !== "ok" && r.hvor ? ` · findes i ${esc(r.hvor)}` : ""}</small></span></li>`; }).join("")}</ul>`,
    `<button type="button" class="btn sm" data-es-chat="find:${esc(e.id)}">Find dem selv i bank og mail</button>` + openBtn(e));
  return { ok: true, text: `${e.navn}: ${C.mangler} faste udgifter mangler, ${C.afvigelser} afviger, ${C.tjek} skal tjekkes.\n${lines.join("\n")}\nJarvis kan selv lede med estate_find.`, lead: "", html };
}

// ---------- "Find alt" direkte i chatten ----------
const finds = new Map();     // ejendoms-id → seneste fund (kun i hukommelsen; knapperne søger igen, hvis det er væk)

/** Lægger alle fund ind på ejendommen. Ren funktion: returnerer { estate, n, errs }. */
export function applyFind(e0, R) {
  const errs = [], n = { udgifter: 0, laan: 0, leje: 0, betalinger: 0, aendringer: 0 };
  const step = (acc, key, fn) => { try { const x = fn(acc); n[key]++; return x; } catch (err) { errs.push(err.message); return acc; } };
  let x = normalizeEstate(e0);
  for (const c of R.udgifter || []) x = step(x, "udgifter", (a) => addItem(a, "udgift", { navn: c.navn, kategori: c.kategori, beloeb: c.beloeb, frekvens: c.frekvens }));
  for (const c of R.laan || []) x = step(x, "laan", (a) => addItem(a, "laan", c));
  for (const c of R.leje?.nye || []) x = step(x, "leje", (a) => addItem(a, "indtaegt", { navn: c.navn, lejer: c.lejer, beloeb: c.beloeb, frekvens: c.frekvens, fra: c.fra }));
  for (const c of R.aendringer || []) if (x.udgifter.some((y) => y.id === c.id)) { x = { ...x, udgifter: x.udgifter.map((y) => (y.id === c.id ? { ...y, beloeb: c.til } : y)) }; n.aendringer++; }
  for (const b of R.leje?.betalinger || []) x = step(x, "betalinger", (a) => setPayment(a, b.id, b.maaned, "betalt"));
  return { estate: normalizeEstate({ ...x, updated: Date.now() }), n, errs };
}
const nText = (n) => [n.udgifter && `${n.udgifter} ${n.udgifter === 1 ? "udgift" : "udgifter"}`, n.laan && `${n.laan} lån`, n.leje && `${n.leje} ${n.leje === 1 ? "lejeindtægt" : "lejeindtægter"}`, n.betalinger && `${n.betalinger} ${n.betalinger === 1 ? "lejebetaling" : "lejebetalinger"}`, n.aendringer && `${n.aendringer} ${n.aendringer === 1 ? "nyt beløb" : "nye beløb"}`].filter(Boolean).join(", ");
const countOf = (R) => (R ? (R.udgifter || []).length + (R.laan || []).length + (R.leje?.betalinger || []).length + (R.leje?.nye || []).length + (R.aendringer || []).length : 0);
const SRC = { bank: "Bank", mail: "Mail", regninger: "Regninger" };

/** Kortet med fundene for én ejendom. Ren funktion. */
export function findHtml(e, R) {
  const n = countOf(R), fr = (f) => FREQ_TXT[f] || "";
  const src = `<div class="ec-src">${(R.kilder || []).map((k) => `<span class="ec-chip ${k.ok ? "ok" : "bad"}"><b>${esc(SRC[k.k] || k.k)}</b> ${esc(k.tekst)}</span>`).join("")}</div>`;
  const li = (name, sub, val, sub2) => `<li><span><b>${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span><span class="r"><b>${val}</b>${sub2 ? `<small>${esc(sub2)}</small>` : ""}</span></li>`;
  const sec = (title, items) => (items.length ? `<div class="ec-sec"><h5>${title} <em>${items.length}</em></h5><ul class="ec-list two">${items.join("")}</ul></div>` : "");
  const body = src
    + sec("Udgifter", (R.udgifter || []).map((c) => li(c.navn || CATS[c.kategori]?.split(" (")[0] || "Udgift", [CATS[c.kategori]?.split(" (")[0], c.kilde].filter(Boolean).join(" · "), kr(c.beloeb), fr(c.frekvens))))
    + sec("Lån", (R.laan || []).map((c) => li(c.navn || c.laangiver || "Lån", [c.restgaeld ? `restgæld ${kk(c.restgaeld)}` : "restgæld mangler", c.rente_pct ? `${String(c.rente_pct).replace(".", ",")} %` : ""].filter(Boolean).join(" · "), c.ydelse ? kr(c.ydelse) : "–", c.ydelse ? fr(c.frekvens) : "")))
    + sec("Beløb der har ændret sig", (R.aendringer || []).map((c) => li(c.navn, `før ${kr(c.fra)} ${fr(c.frekvens)}`, kr(c.til), `${c.aar_diff > 0 ? "+" : ""}${kr(c.aar_diff)}/år`)))
    + sec("Husleje", [...(R.leje?.betalinger?.length ? [li(`${R.leje.betalinger.length} ${R.leje.betalinger.length === 1 ? "måned" : "måneder"} betalt`, R.leje.betalinger.map((b) => `${b.lejer || b.navn || ""} ${b.maaned}`.trim()).slice(0, 4).join(", "), "✓", "")] : []),
      ...(R.leje?.nye || []).map((x) => li(`Ny lejeindtægt${x.lejer ? ` – ${x.lejer}` : ""}`, x.fra ? `fra ${x.fra}` : "", kr(x.beloeb), fr(x.frekvens)))]);
  const bad = (R.kilder || []).filter((k) => !k.ok).map((k) => k.k), noBank = bad.includes("bank") || !(R.kilder || []).some((k) => k.k === "bank"), noMail = bad.includes("mail") || !(R.kilder || []).some((k) => k.k === "mail");
  const help = (noBank ? `<button type="button" class="btn sub sm" data-go-page="forbind">Forbind banken</button>` : "") + (noMail ? `<button type="button" class="btn sub sm" data-go-page="mail">Forbind mailen</button>` : "");
  if (!n) return card(e.navn, "ingen nye fund", src + `<p class="ec-note">${noBank || noMail ? "Jeg kunne ikke læse alle kilder, så der kan mangle noget. Forbind dem, eller send mig en regning, et bankudtog eller en årsopgørelse her i chatten (PDF, billede eller Excel)." : "Banken, mailen og regningerne viser ikke noget, der ikke allerede er lagt ind."}</p>`, help + openBtn(e));
  return card(e.navn, `${n} fund`, body, `<button type="button" class="btn sm" data-es-chat="add:${esc(e.id)}">Læg ${n === 1 ? "det" : `alle ${n}`} ind</button><button type="button" class="btn sub sm" data-es-chat="review:${esc(e.id)}">Vælg selv</button>` + help);
}

async function runFind(target, deps = {}) {
  const F = await import("./estates-find.js");
  const api = deps.api || (await import("./account.js")).api, generate = deps.generate || (await import("./core.js")).generate;
  const all = list().filter((x) => x.status !== "solgt"), base = { api, generate, bills: state.bills || [], onProgress: deps.onProgress };
  let res;
  if (target) res = { [target.id]: await F.autoFind(target, { ...base, others: all.filter((o) => o.id !== target.id) }) };
  else res = await F.autoFindAll(all, base);
  const es = (target ? [target] : all).filter((e) => res[e.id]);
  for (const e of es) finds.set(e.id, res[e.id]);
  try { const A = (state.settings.esAuto ||= {}); A.fund ||= {}; for (const e of es) A.fund[e.id] = countOf(res[e.id]); if (!target) A.at = Date.now(); save("settings"); } catch { /* indstillinger er valgfrie */ }
  const total = es.reduce((s, e) => s + countOf(res[e.id]), 0);
  const fejl = [...new Set(es.flatMap((e) => (res[e.id].kilder || []).filter((k) => !k.ok).map((k) => `${SRC[k.k] || k.k}: ${k.tekst}`)))];
  const text = (total ? `Fandt ${total} ting: ${es.filter((e) => countOf(res[e.id])).map((e) => { const R = res[e.id]; return `${e.navn} – ${[...(R.udgifter || []).map((c) => `${c.navn} ${kr(c.beloeb)} ${FREQ_TXT[c.frekvens] || ""}`), ...(R.laan || []).map((c) => `lån ${c.navn || c.laangiver} ydelse ${kr(c.ydelse)}`), ...(R.aendringer || []).map((c) => `${c.navn} ændret til ${kr(c.til)}`), ...(R.leje?.nye || []).map((c) => `ny leje ${kr(c.beloeb)}`), R.leje?.betalinger?.length ? `${R.leje.betalinger.length} lejebetalinger` : ""].filter(Boolean).slice(0, 12).join("; ")}`; }).join(" | ")}. Intet er lagt ind endnu – brugeren trykker "Læg alle ind" eller "Vælg selv" på kortet.`
    : "Ingen nye fund i bank, mail og regninger.") + (fejl.length ? ` Kunne ikke læse: ${fejl.join("; ")}.` : "");
  return { ok: true, text, lead: total ? "Intet er lagt ind endnu. Se fundene igennem og vælg." : "", html: (() => {
      const hit = es.filter((e) => countOf(res[e.id])), none = es.filter((e) => !countOf(res[e.id]));
      if (!hit.length) return findHtml(es.length === 1 ? es[0] : { id: "alle", navn: "Alle ejendomme" }, res[es[0].id]).replace(/<button[^>]*data-es-chat="open:alle"[^>]*>[^<]*<\/button>/, goBtn);
      return hit.map((e) => findHtml(e, res[e.id])).join("") + (none.length ? `<p class="ec-note ec-after">Intet nyt for ${esc(none.map((e) => e.navn).join(", "))}.</p>` : "");
    })() };
}

/** Chatten: "find mine udgifter/lån" → søger selv i bank, mail (med PDF-bilag) og regninger og viser fundene i chatten. Uden ejendom: alle. */
export async function estateFind(a = {}, deps = {}) {
  if (!list().length) return { ok: false, text: "Du har ingen ejendomme endnu – tilføj en først (estate_add)." };
  const q = a.ejendom || a.navn || a.adresse, e = q ? findEstate(list(), q) : (list().length === 1 ? list()[0] : null);
  if (q && !e) return { ok: false, text: `Fandt ikke ${q}. Du har: ${list().map((x) => x.navn).join(", ")}.` };
  try { return await runFind(e, deps); } catch (err) { return { ok: false, text: `Søgningen fejlede: ${err.message || err}` }; }
}

/** Klik på en knap i et ejendomskort i chatten (data-es-chat="handling:id"). */
export async function chatClick(btn, deps = {}) {
  const [act, id] = String(btn.dataset.esChat || "").split(":"), e = list().find((x) => x.id === id), box = btn.closest(".ec");
  const go = () => dispatchEvent(new CustomEvent("jarvis:go", { detail: "ejendomme" }));
  const search = async (target) => {
    const host = box || btn.parentElement, acts = btn.closest(".ec-acts"), isFindCard = !!host.querySelector?.(".ec-src");
    const keep = acts ? [...acts.querySelectorAll("button")].filter((b) => b !== btn && !/^(add|review):/.test(b.dataset.esChat || "")).map((b) => b.outerHTML).join("") : "";
    if (acts) acts.innerHTML = `<span class="ec-busy">Søger i bank, mail og regninger…</span>`;
    const r = await estateFind(target ? { ejendom: target.navn } : {}, { ...deps, onProgress: (t) => { const p = host.querySelector(".ec-busy"); if (p) p.textContent = `Søger: ${t}`; } });
    const out = r.html || `<div class="ec"><p class="ec-note">${esc(r.text)}</p></div>`;
    if (!host.isConnected) return;
    if (isFindCard) host.outerHTML = out;                                  // et gammelt fundkort erstattes af det nye
    else { if (acts) acts.innerHTML = keep; host.insertAdjacentHTML("afterend", out); host.nextElementSibling?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }); }
  };
  if (act === "open") { if (!e) return toast("Ejendommen findes ikke længere"); (await import("./estates-ui.js")).openEstate(id); return go(); }
  if (act === "find") return search(id === "alle" ? null : e);
  if (!e) return toast("Ejendommen findes ikke længere");
  const R = finds.get(id);
  if (act === "review") { const UI = await import("./estates-ui.js"); if (R) UI.showFind(id, R); else UI.requestAutoFind(id); return go(); }
  if (act === "add") {
    if (!R) { toast("Fundene er ikke længere i hukommelsen – jeg søger igen"); return search(e); }
    const { estate, n, errs } = applyFind(e, R); put(estate); finds.delete(id);
    try { ((state.settings.esAuto ||= {}).fund ||= {})[id] = 0; save("settings"); } catch { /* valgfrit */ }
    const r = estateSummary(estate), acts = btn.closest(".ec-acts");
    const msg = `${nText(n) || "Intet nyt"} lagt ind${errs.length ? ` – ${errs.length} sprunget over (${errs[0]})` : ""}. Udgifter nu ${kr(r.udgiftMd)} pr. md.${(R.laan || []).some((c) => !c.restgaeld) ? " Udfyld restgælden på lånet." : ""}`;
    if (acts) acts.innerHTML = `<span class="ec-done">✓ ${esc(msg)}</span>${openBtn(estate)}`; else toast(msg, 6000);
  }
}
