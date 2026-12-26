// Forsidens cockpit: de fire målere ved kernen og samtalen med Jarvis lige på forsiden.
// Kun rigtige tal fra appens tilstand og serveren. Mangler et tal, vises måleren ikke – der gættes aldrig.
// Rene funktioner + HTML.
import { esc } from "./core.js";
import { computeKpis } from "./dash-pro.js";

const kort = (n) => { const v = Math.round(+n || 0), a = Math.abs(v);
  return a >= 1e6 ? `${(v / 1e6).toLocaleString("da-DK", { maximumFractionDigits: 1 })} mio.` : a >= 10000 ? `${Math.round(v / 1000)}k` : a >= 1000 ? `${(v / 1000).toLocaleString("da-DK", { maximumFractionDigits: 1 })}k` : String(v); };

/**
 * Op til fire målere. srv = { mails, approvals } fra serveren (null = ikke hentet), online = er serveren forbundet,
 * working = agenter der arbejder lige nu. → [{ key, label, value, unit, sub, tone, go, say }]. Ren funktion.
 */
export function gauges(s, now = new Date(), { mails = null, approvals = null, online = false, working = 0 } = {}) {
  const k = computeKpis(s, now), out = [], tal = (n) => Math.round(n).toLocaleString("da-DK");
  if ((s.business?.invoices || []).length) {   // uden fakturaer er der ingen omsætning at vise
    const d = k.revenue.delta, ok = d != null && isFinite(d);
    out.push({ key: "oms", label: "Omsætning", value: kort(k.revenue.value), unit: "kr.", sub: ok ? `${d >= 0 ? "▲" : "▼"} ${Math.abs(Math.round(d))} %` : "denne måned", tone: ok && d < 0 ? "warm" : "cool", go: "firma",
      say: `Omsætning denne måned: ${tal(k.revenue.value)} kr.${ok ? ` ${d >= 0 ? "Op" : "Ned"} ${Math.abs(Math.round(d))} % mod sidste måned` : ""}` });
    out.push({ key: "ude", label: "Udestår", value: kort(k.unpaid.value), unit: "kr.", sub: k.unpaid.overdue ? `${k.unpaid.overdue} over frist` : k.unpaid.count ? `${k.unpaid.count} ${k.unpaid.count === 1 ? "faktura" : "fakturaer"}` : "alt betalt", tone: k.unpaid.overdue ? "hot" : "cool", go: "firma",
      say: `Udestående: ${tal(k.unpaid.value)} kr. ${k.unpaid.overdue ? `${k.unpaid.overdue} over frist` : ""}` });
  }
  out.push({ key: "opg", label: "Opgaver", value: String(k.tasks.open), unit: "", sub: k.tasks.late ? `${k.tasks.late} over frist` : "til tiden", tone: k.tasks.late ? "hot" : "cool", go: "tasks", say: `${k.tasks.open === 1 ? "1 åben opgave" : `${k.tasks.open} åbne opgaver`}. ${k.tasks.late ? `${k.tasks.late} over frist` : "Ingen over frist"}` });
  const venter = Array.isArray(approvals) ? approvals.length : null;
  if (venter || working) out.push({ key: "agt", label: "Agenter", value: String(venter || working), unit: "", sub: venter ? "venter på dig" : "arbejder nu", tone: venter ? "warm" : "cool", go: "agents", say: venter ? `${venter} venter på dit ja fra agenterne` : `${working} agenter arbejder` });
  if (Array.isArray(mails)) { const u = mails.filter((m) => m.unread).length;
    out.push({ key: "mail", label: "Mail", value: String(u), unit: "", sub: "ulæste", tone: "cool", go: "indbakke", say: `${u} ulæste mails` }); }
  if (out.length < 4 && k.week.count) out.push({ key: "uge", label: "Vagter", value: String(k.week.count), unit: "", sub: "denne uge", tone: "cool", go: "firma", say: `${k.week.count} vagter de næste 7 dage` });
  if (out.length < 4 && !online) out.push({ key: "srv", label: "Server", value: "–", unit: "", sub: "ikke forbundet", tone: "warm", go: "forbindelser", say: "Serveren er ikke forbundet" });
  if (out.length < 4 && k.tasks.done14) out.push({ key: "lost", label: "Løst", value: String(k.tasks.done14), unit: "", sub: "på 14 dage", tone: "cool", go: "tasks", say: `${k.tasks.done14} opgaver løst på 14 dage` });
  return out.slice(0, 4);
}

/** Målerne som HTML: to til venstre for kernen, to til højre. Hver er en knap, der åbner siden bag tallet. */
export function gaugesHtml(list) {
  const one = (g, side) => `<button type="button" class="ck-g t-${g.tone} ${side}" data-go="${esc(g.go)}" aria-label="${esc(`${g.say}. ${g.sub}`)}"><b>${esc(g.value)}${g.unit ? `<i>${esc(g.unit)}</i>` : ""}</b><span>${esc(g.label)}</span><small>${esc(g.sub)}</small></button>`;
  const l = list.filter((_, i) => i % 2 === 0), r = list.filter((_, i) => i % 2 === 1);
  return { left: l.map((g) => one(g, "l")).join(""), right: r.map((g) => one(g, "r")).join("") };
}

export const TALK_LABEL = { off: "Tryk på kernen, og tal med Jarvis", ready: "Tryk på kernen, når du vil sige noget", listening: "Jeg lytter – tal bare", hearing: "Jeg hører dig … tryk for at sende nu", thinking: "Tænker …", speaking: "Jarvis taler – tryk for at afbryde" };

/**
 * Samtalen på forsiden. live = { on, phase, du, jarvis } fra stemmen; typed = { du, jarvis, busy, pending } fra skrivefeltet.
 * Stemmen vinder, mens den er i gang. → { label, html }. Ren funktion.
 */
export function talkHtml(live = {}, typed = null) {
  const on = !!live.on, t = on ? { du: live.du, jarvis: live.jarvis, busy: live.phase === "thinking" } : typed;
  const label = on ? TALK_LABEL[live.phase] || TALK_LABEL.listening : typed?.busy ? TALK_LABEL.thinking : TALK_LABEL.off;
  if (!t || (!t.du && !t.jarvis)) return { label, html: "" };
  return { label, html: `<div class="ck-talk" aria-live="polite">${t.du ? `<p class="du"><small>Du</small>${esc(t.du)}</p>` : ""}
    <p class="ja"><small>Jarvis</small>${t.jarvis ? esc(t.jarvis) : `<span class="ck-dots" aria-label="Tænker"><i></i><i></i><i></i></span>`}</p>
    ${t.pending ? `<p class="ck-note">Noget i svaret kræver dit ja. Det gør du i chatten.</p>` : ""}
    <div class="ck-talk-acts">${on ? `<button type="button" data-talk="stop">Afslut samtalen</button>` : `<button type="button" data-talk="clear">Luk</button>`}<button type="button" data-talk="chat">Åbn i chatten</button></div></div>` };
}
