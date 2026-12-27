// Mail-assistenten i appen: ÉN kilde til alt om mail på forsiden – dashboardets kort, tallet "Ulæst mail",
// "Din dag", målerne ved kernen og chatten. Serveren (/api/hub/triage) går alle konti igennem og finder det,
// der kræver dig: svar, regninger, frister, møder, sikkerhed, kunder. AI'en skriver en linje om hver vigtig mail
// og et svarudkast – den kan aldrig sende noget; du trykker selv.
import { esc, state } from "./core.js";
import { api, isConnected } from "./account.js";

const TTL = 180e3;
const S = { b: null, at: 0, busy: null, aiAt: 0, aiBusy: null, error: "" };
const listeners = new Set();
/** Kald fn(brief), hver gang mail-assistenten har noget nyt. Returnerer en afmelding. */
export const onBrief = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const tell = () => listeners.forEach((fn) => { try { fn(S.b); } catch {} });
export const brief = () => S.b;
export const briefError = () => S.error;

/** Kunder, leads og kontakter i appen → { e-mail: navn }, så mails fra dem rykker op. Ren funktion. */
export function knownContacts(s = state) {
  const out = {};
  const add = (c) => { const m = String(c?.email || c?.mail || "").toLowerCase().trim(); if (m.includes("@")) out[m] = String(c.navn || c.name || m.split("@")[0]).slice(0, 60); };
  (s.business?.customers || []).forEach(add); (s.settings?.leads?.list || []).forEach(add); (s.contacts || []).forEach(add);
  return out;
}

/** Henter gennemgangen (højst hvert 3. min.). ai=true: bagefter kommer AI'ens linjer og svarudkast (langsommere). */
export function loadBrief({ force = false, ai = false } = {}) {
  if (!isConnected()) { S.b = null; return Promise.resolve(null); }
  const fresh = S.b && Date.now() - S.at < TTL && !force;
  const base = fresh ? Promise.resolve(S.b) : (S.busy ||= api("/api/hub/triage", { method: "POST", body: { known: knownContacts() }, timeoutMs: 40000 })
    .then((b) => { S.b = keepAi(b, S.b); S.at = Date.now(); S.error = ""; tell(); return S.b; })
    .catch((e) => { S.error = e?.message || "Kunne ikke hente mail"; tell(); return S.b; })
    .finally(() => { S.busy = null; }));
  if (!ai) return base;
  return base.then((b) => {
    if (!b?.important?.length || (S.aiAt && Date.now() - S.aiAt < TTL && !force && b.overview !== undefined)) return b;
    return (S.aiBusy ||= api("/api/hub/triage", { method: "POST", body: { ai: true, known: knownContacts() }, timeoutMs: 60000 })
      .then((x) => { S.b = x; S.at = S.aiAt = Date.now(); tell(); return x; })
      .catch(() => b).finally(() => { S.aiBusy = null; }));
  });
}
// En hurtig gennemgang uden AI må ikke slette de AI-linjer, vi allerede har til de samme mails
function keepAi(b, old) {
  if (!old?.items || !b?.items) return b;
  const by = new Map(old.items.filter((i) => i.ai || i.draft).map((i) => [i.uid, i]));
  for (const i of b.items) { const o = by.get(i.uid); if (o) { i.ai = i.ai || o.ai; i.draft = i.draft || o.draft; } }
  b.important = b.items.filter((i) => i.important).slice(0, 12);
  if (old.overview && !b.overview) b.overview = old.overview;
  return b;
}
/** Til tests: nulstil. */
export const _reset = () => { S.b = null; S.at = S.aiAt = 0; S.error = ""; };

const CAT_IC = { svar: "↩", regning: "kr", sikkerhed: "⚠", møde: "◷", personlig: "✉", ordre: "▣", nyhedsbrev: "≡", auto: "⚙" };
const CAT_TONE = { svar: "hot", regning: "warn", sikkerhed: "bad", møde: "cool", personlig: "cool" };

export function mailAgo(d, now = new Date()) {
  const t = new Date(d); if (isNaN(t)) return "";
  const min = Math.round((now - t) / 6e4);
  if (min < 1) return "nu"; if (min < 60) return `${min} min`; if (min < 24 * 60) return `${Math.round(min / 60)} t`;
  const days = Math.round(min / 1440); return days < 7 ? `${days} d` : t.toLocaleDateString("da-DK", { day: "numeric", month: "short" });
}

/** Dashboardkortet "Mail-assistent". Ren funktion: b = svaret fra /api/hub/triage (eller null mens den henter). */
export function briefCardHtml(b, { now = new Date(), error = "", thinking = false, max = 5, bills = [] } = {}) {
  if (!b) {
    if (error) return `<div class="mb-empty"><p>${esc(/forbund|404/i.test(error) ? "Forbind din mail, så holder Jarvis øje med den for dig." : `Kunne ikke hente mail: ${error}`)}</p><button class="btn sub sm" data-go="mail">${/forbund|404/i.test(error) ? "Forbind mail" : "Åbn mail"}</button></div>`;
    return `<div class="mb mb-load"><p class="mb-head"><span class="mb-pulse"></span>Jarvis går din indbakke igennem …</p><ul class="mb-list skel">${"<li><span class=\"sk w60\"></span><span class=\"sk w90\"></span></li>".repeat(3)}</ul></div>`;
  }
  const imp = (b.important || []).slice(0, max), c = b.counts || {};
  const chips = [["svar", b.needs_reply, "svar"], ["regning", b.bills, b.bills === 1 ? "regning" : "regninger"], ["møde", c["møde"], "møder"], ["sikkerhed", (b.important || []).filter((i) => i.cat === "sikkerhed").length, "sikkerhed"]]
    .filter(([, n]) => n).map(([k, n, l]) => `<span class="mb-chip t-${CAT_TONE[k] || "cool"}"><b>${n}</b> ${l}</span>`).join("");
  const errs = (b.accounts || []).filter((a) => a.error);
  return `<div class="mb">
    <p class="mb-head">${thinking ? `<span class="mb-pulse"></span>` : `<span class="mb-spark">✦</span>`}<span>${esc(b.overview || b.headline || "")}</span></p>
    ${chips || b.noise ? `<div class="mb-chips">${chips}${b.noise ? `<span class="mb-chip mute">${b.noise} sorteret fra</span>` : ""}</div>` : ""}
    ${imp.length ? `<ul class="mb-list">${imp.map((i) => `<li class="mb-item t-${CAT_TONE[i.cat] || "cool"} ${i.unread ? "unread" : ""}">
      <button type="button" class="mb-open" data-mail="${esc(i.uid)}" aria-label="Åbn mailen fra ${esc(i.from_name)}">
        <span class="mb-ic" aria-hidden="true">${CAT_IC[i.cat] || "✉"}</span>
        <span class="mb-main"><span class="mb-top"><b>${esc(i.from_name)}</b><time>${esc(mailAgo(i.date, now))}</time></span>
          <span class="mb-subj">${esc(i.subject || "(intet emne)")}</span>
          <span class="mb-why">${i.ai ? `<em>✦ ${esc(i.ai)}</em>` : esc((i.reasons || []).join(" · "))}</span></span></button>
      ${i.action?.kind === "bill" && inBills(i, bills) ? `<button type="button" class="mb-act done" data-go="bills">✓ I regninger</button>`
        : `<button type="button" class="mb-act" data-mail="${esc(i.uid)}" data-do="${esc(i.action?.kind || "read")}">${esc(i.draft ? "Se svarudkast" : i.action?.label || "Læs")}</button>`}</li>`).join("")}</ul>`
      : `<p class="mb-calm">Intet kræver dig lige nu.${b.unread ? ` ${b.unread} ulæste er automatiske eller kan vente.` : ""}</p>`}
    ${errs.length ? `<p class="mb-warn">${errs.map((a) => `${esc(a.account)}: ${esc(String(a.error).slice(0, 80))}`).join(" · ")}</p>` : ""}
    <div class="mb-foot"><button class="linkbtn" data-go="mail">Åbn mail${b.unread ? ` · ${b.unread} ulæste` : ""}</button>
      <button class="linkbtn" data-mb="refresh" aria-label="Gå indbakken igennem igen">↻ Opdatér</button></div></div>`;
}

/** Ligger regningen fra denne mail allerede i Regninger? Ren funktion. */
export const inBills = (i, bills = []) => (bills || []).some((x) => x.mail === i.uid || (x.kilde === "mail" && x.kreditor === i.from_name && +x.beloeb === +i.amount));
/** Regning fra en mail (til bills.js makeBill) – null hvis mailen ikke har et beløb. Ren funktion. */
export const billFrom = (i) => (i?.amount ? { kreditor: i.from_name, beloeb: i.amount, forfald: i.due || "", kilde: "mail", note: i.subject || "" } : null);

/** Punkter til "Din dag" fra mail-assistenten (kun det vigtige). Ren funktion. */
export function dayItems(b) {
  return (b?.important || []).filter((i) => i.rank >= 70 && (i.unread || i.cat === "regning")).slice(0, 4).map((i) => ({
    key: i.uid, score: Math.min(90, 60 + Math.round((i.rank - 60) / 2)),
    title: i.cat === "regning" ? `Regning fra ${i.from_name}${i.amount ? ` · ${Math.round(i.amount).toLocaleString("da-DK")} kr.` : ""}` : i.cat === "sikkerhed" ? `Sikkerhed: ${i.subject}` : `${i.from_name} ${i.action?.kind === "reply" ? "venter på svar" : "har skrevet"}`,
    sub: i.ai || i.subject || "", why: (i.reasons || []).join(" · ") || "Mail-assistenten", act: i.action?.kind || "read",
  }));
}

// Et tryk på forsiden åbner mailen (og evt. svarudkastet) på mailsiden
let want = null;
export function wantMail(uid, opts = {}) { want = { uid: String(uid || ""), ...opts, at: Date.now() }; }
export function takeWanted() { const w = want; want = null; return w && Date.now() - w.at < 60e3 ? w : null; }
