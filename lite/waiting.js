// "Venter på dig": ét overblik over alt det, Jarvis har gjort klar, men som ikke går videre uden dit ja –
// plus ugens tal. Samler fra leads, tilbud, fakturaer og kursalarmer. Rene funktioner + ét chat-værktøj.
import { esc, serverAccess, state } from "./core.js";
import { followUps } from "./leads.js";
import * as F from "./firms.js";
import { opfoelgning } from "./biz-opfoelg.js";

const iso = (d) => d.toISOString().slice(0, 10);
const daysAgo = (now, n) => iso(new Date(now.getTime() - n * 864e5));

/** Alt der venter på brugeren, vigtigst først. `s` = { leads, trader, quotes, invoices, customers, frist }. */
export function waitingItems(s, now = new Date()) {
  const today = iso(now), out = [], navn = (id) => (s.customers || []).find((c) => c.id === id)?.navn || "kunden";
  for (const g of s.approvals || [])
    out.push({ type: "agent", vigtig: g.risk >= 3 ? 3 : 2, titel: `Agenten ${g.agent || "Jarvis"} vil: ${String(g.summary || g.tool || "udføre en handling").slice(0, 90)}`, sub: g.reason ? String(g.reason).slice(0, 90) : "Godkend eller afvis", side: "agents" });
  for (const a of (s.trader?.alerts || []).filter((x) => x.ramt && x.ramt >= daysAgo(now, 3)))
    out.push({ type: "alarm", vigtig: 3, titel: `Kursalarm: ${a.navn} er ${a.retning} ${a.graense}`, sub: `Ramt ${a.ramt}`, sig: "tjek alarmer" });
  const qs = F.quoteStats({ quotes: s.quotes || [] }, now);
  for (const q of qs.udloeber) out.push({ type: "tilbud", vigtig: 3, titel: `Tilbud ${q.nr} til ${navn(q.kunde)} udløber ${q.gyldig}`, sub: "Ring eller forlæng gyldigheden", side: "company" });
  for (const i of (s.invoices || []).filter((x) => x.status === "sendt" && daysAgo(now, s.frist || 8) > x.dato))
    out.push({ type: "faktura", vigtig: 3, titel: `Faktura ${i.nr} til ${navn(i.kunde)} er forfalden`, sub: `Sendt ${i.dato}`, side: "company" });
  for (const l of (s.leads?.list || []).filter((x) => x.status === "svar"))
    out.push({ type: "lead", vigtig: 3, titel: `${l.navn} har svaret`, sub: l.note || "Aftal et møde", sig: `vis lead ${l.navn}` });
  for (const l of (s.leads?.list || []).filter((x) => x.ring_igen && x.ring_igen.slice(0, 10) <= today && !["nej", "moede"].includes(x.status)))
    out.push({ type: "lead", vigtig: 3, titel: `Ring til ${l.navn}`, sub: l.note || "Aftalt opfølgning på telefonen", sig: `vis lead ${l.navn}` });
  for (const l of (s.leads?.list || []).filter((x) => x.status === "udkast"))
    out.push({ type: "lead", vigtig: 2, titel: `Udkast til ${l.navn} er klar`, sub: l.udkast?.subject || "Læs og send", sig: `send mailen til ${l.navn}` });
  for (const l of followUps(s.leads?.list || [], today))
    out.push({ type: "lead", vigtig: 2, titel: `Følg op på ${l.navn}`, sub: `Sendt ${l.sendt} – intet svar`, sig: `skriv opfølgning til ${l.navn}` });
  for (const q of qs.foelg_op.filter((x) => !qs.udloeber.some((u) => u.id === x.id)))
    out.push({ type: "tilbud", vigtig: 2, titel: `Følg op på tilbud ${q.nr} til ${navn(q.kunde)}`, sub: `Sendt for ${q.dage} dage siden`, side: "company" });
  for (const q of (s.quotes || []).filter((x) => x.status === "kladde"))
    out.push({ type: "tilbud", vigtig: 1, titel: `Tilbud ${q.nr} til ${navn(q.kunde)} er en kladde`, sub: "Send det eller slet det", side: "company" });
  for (const i of (s.invoices || []).filter((x) => x.status === "kladde"))
    out.push({ type: "faktura", vigtig: 1, titel: `Faktura ${i.nr} til ${navn(i.kunde)} er en kladde`, sub: "Send den", side: "company" });
  out.push(...opfoelgning(s.biz, s.bizVagt, now, s.bizUge));
  return out.sort((a, b) => b.vigtig - a.vigtig);
}

/** Ugens tal (de seneste 7 dage). */
export function weekStats(s, now = new Date()) {
  const fra = daysAgo(now, 7), L = s.leads?.list || [];
  const qs = F.quoteStats({ quotes: s.quotes || [] }, now);
  return { leads_nye: L.filter((l) => (l.oprettet || "") >= fra).length, mails_sendt: L.filter((l) => (l.sendt || "") >= fra).length,
    svar: L.filter((l) => l.status === "svar" || l.status === "moede").length, moeder: L.filter((l) => l.status === "moede").length,
    tilbud_sendt: (s.quotes || []).filter((q) => q.status !== "kladde" && (q.dato || "") >= fra).length, konvertering: qs.konvertering,
    fakturaer: (s.invoices || []).filter((i) => i.status !== "kladde" && (i.dato || "") >= fra).length };
}

const IKON = { alarm: "📈", tilbud: "📄", faktura: "🧾", lead: "✉️", agent: "🤖", forretning: "📌" };
export function waitingHtml(items, w) {
  return `<div class="bl-kpis">
      <div><b>${items.length}</b><small>Venter på dig</small></div>
      <div><b>${w.mails_sendt}</b><small>Mails sendt (7 dage)</small></div>
      <div><b>${w.moeder}</b><small>Møder aftalt</small></div>
      <div><b>${w.konvertering == null ? "–" : w.konvertering + " %"}</b><small>Tilbud → ordre</small></div></div>
    ${items.length ? `<table class="bl-calc"><tbody>${items.slice(0, 12).map((i) => `<tr><td style="width:28px">${IKON[i.type] || "•"}</td><td style="text-align:left"><b>${esc(i.titel)}</b><small class="muted" style="display:block">${esc(i.sub || "")}${i.sig ? ` · sig "${esc(i.sig)}"` : i.side === "agents" ? " · åbn Agenter" : i.side ? " · åbn Firma" : ""}</small></td></tr>`).join("")}</tbody></table>${items.length > 12 ? `<p class="muted" style="font-size:12px">+ ${items.length - 12} flere</p>` : ""}`
      : `<div class="bl-verdict ok">Intet venter på dig lige nu.</div>`}
    <p class="muted" style="font-size:11.5px">Intet sendes, bogføres eller handles uden dit ja.</p>`;
}

/** Saml data fra appens tilstand (aktivt firma). */
export function snapshot(st = state) {
  const all = F.ensureFirms(st.business ||= {}, st.settings), fm = F.activeFirm(all, st.settings), v = F.scope(all, fm.id);
  return { leads: st.settings.leads, trader: st.settings.trader, quotes: v.quotes || [], invoices: v.invoices || [], customers: v.customers || [], frist: fm.frist || 8, ...(serverAccess("firma") === false ? {} : { biz: st.biz, bizVagt: st.settings.bizVagt, bizUge: st.settings.bizUge }) };
}

export async function waitingTool(a = {}, deps = {}) {
  const s = snapshot(), now = new Date();
  // Agenternes handlinger, der venter på et ja, hentes fra serveren, når man er logget ind (fejler stille uden net/login)
  try { if (deps.isConnected?.() && deps.api?.approvals) { const r = await deps.api.approvals.list(); s.approvals = (Array.isArray(r) ? r : r?.approvals || r?.items || []).filter((x) => !x.status || x.status === "pending").slice(0, 10); } } catch { /* uden server: kun det lokale */ }
  const items = waitingItems(s, now), w = weekStats(s, now);
  return { ok: true, html: waitingHtml(items, w),
    text: items.length ? `${items.length} ting venter på dig. Vigtigst: ${items.slice(0, 3).map((i) => i.titel).join("; ")}. Ugen: ${w.mails_sendt} mails sendt, ${w.moeder} møder, ${w.tilbud_sendt} tilbud sendt.` : `Intet venter på dig. Ugen: ${w.mails_sendt} mails sendt, ${w.moeder} møder, ${w.tilbud_sendt} tilbud sendt.` };
}

export async function quoteStatsTool() {
  const s = snapshot(), q = F.quoteStats({ quotes: s.quotes }), kr = (n) => Math.round(n).toLocaleString("da-DK") + " kr.";
  if (!q.i_alt) return { ok: true, text: "Du har ingen tilbud endnu. Lav et under Firma → Tilbud." };
  const navn = (id) => s.customers.find((c) => c.id === id)?.navn || "kunden";
  return { ok: true, html: `<div class="bl-kpis"><div><b>${q.konvertering == null ? "–" : q.konvertering + " %"}</b><small>Tilbud der blev til ordrer</small></div><div><b>${kr(q.vundet_vaerdi)}</b><small>Vundet (${q.accepteret})</small></div><div><b>${q.ude}</b><small>Ude · ${kr(q.ude_vaerdi)}</small></div><div><b>${q.afvist}</b><small>Afvist</small></div></div>
      ${q.foelg_op.length ? `<p style="font-size:13px">Følg op: ${q.foelg_op.map((x) => `tilbud ${esc(String(x.nr))} til ${esc(navn(x.kunde))} (${x.dage} dage)`).join(", ")}</p>` : ""}<p class="muted" style="font-size:11.5px">Konvertering = accepterede ud af de tilbud, der er afgjort (accepteret eller afvist). Ekskl. moms.</p>`,
    text: `${q.konvertering == null ? "Ingen tilbud er afgjort endnu" : `${q.konvertering} % af de afgjorte tilbud blev til ordrer`} (${q.accepteret} vundet for ${kr(q.vundet_vaerdi)}, ${q.afvist} afvist). ${q.ude} er ude til ${kr(q.ude_vaerdi)}.${q.foelg_op.length ? ` Følg op på ${q.foelg_op.length}.` : ""}` };
}
