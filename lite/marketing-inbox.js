// SUCCESS MARKETING: indbakken med kommentarer, forhåndsvisning af opslag og genveje fra feltet øverst. Ren tegning ud fra data.
// Kommentarer er skrevet af fremmede, så al tekst går gennem esc().
import { esc } from "./core.js";
import { SECTIONS, dt, plat } from "./marketing.js";
import { badge } from "./marketing-calendar.js";

const TONE = { new: "warn", sending: "live", replied: "ok", hidden: "idle", done: "idle", uncertain: "bad" };
export const FOLDERS = [["new", "Mangler svar"], ["replied", "Besvaret"], ["done", "Klaret"], ["hidden", "Skjult"]];
export const folderOf = (c) => (["sending", "uncertain"].includes(c.status) ? "new" : c.status);

export function inboxView(s, d) {
  const all = d.inbox.comments, at = s.folder || "new", list = all.filter((c) => folderOf(c) === at), n = (k) => all.filter((c) => folderOf(c) === k).length;
  const linked = d.accounts.some((a) => (["facebook", "instagram"].includes(a.platform) || (a.platform === "linkedin" && a.account?.fields?.comments)) && a.account), open = all.filter((c) => c.status === "new");
  if (!linked) return `<section class="mk-card"><p>Forbind Facebook, Instagram eller LinkedIn, så samles kommentarerne på virksomhedens opslag her.</p><div class="mk-row"><button type="button" class="mk-btn gold" data-do="goto" data-id="settings">Forbind konti</button></div></section>`;
  return `<div class="mk-calbar"><div class="mk-seg" role="group" aria-label="Mappe">${FOLDERS.map(([k, t]) => `<button type="button" data-do="folder" data-id="${k}" aria-pressed="${k === at}">${t}${n(k) ? ` ${n(k)}` : ""}</button>`).join("")}</div>
      <div class="mk-row"><button type="button" class="mk-btn" data-do="inbox-sync">Hent nye</button>${open.some((c) => !c.suggestion) ? `<button type="button" class="mk-btn gold" data-do="inbox-suggest">Lad holdet foreslå svar</button>` : ""}</div></div>
    ${list.length ? `<div class="mk-inbox">${list.map((c) => comment(c)).join("")}</div>` : `<section class="mk-card"><p class="mk-empty">${at === "new" ? "Alt er besvaret." : "Mappen er tom."}</p></section>`}`;
}

function comment(c) {
  const act = (a, t, on) => `<button type="button" class="mk-btn" data-do="${a}" data-id="${c.id}" data-on="${on ? 1 : 0}">${t}</button>`;
  return `<article class="mk-card mk-com" data-key="com${c.id}"><header><div class="mk-who">${badge(c.platform)}<span><b>${esc(c.author || "Ukendt")}</b><small>${dt(c.at)}${c.post_text ? ` på "${esc(c.post_text.slice(0, 70))}"` : ""}</small></span></div><span class="mk-st ${TONE[c.status] || "idle"}"><i aria-hidden="true"></i>${esc(c.status_name)}</span></header>
    <blockquote>${esc(c.text)}</blockquote>${c.error ? `<p class="mk-err">${esc(c.error)}</p>` : ""}
    ${c.status === "new" ? `<form class="mk-form" data-form="reply" data-id="${c.id}"><label class="mk-f"><span>${c.suggestion ? "Holdets forslag. Ret det, før du sender" : "Dit svar"}</span><textarea name="text" rows="3" required>${esc(c.suggestion)}</textarea></label><div class="mk-row"><button class="mk-btn gold">Send svar</button>${act("inbox-done", "Klaret uden svar", true)}${c.platform === "linkedin" ? "" : act("inbox-hide", "Skjul kommentaren", true)}</div></form>`
    : `${c.reply ? `<p class="mk-answer"><small>${c.status === "replied" ? `Dit svar ${dt(c.replied_at)}` : "Forsøgt svar"}</small>${esc(c.reply)}</p>` : ""}<div class="mk-row">${c.status === "uncertain" ? act("inbox-done", "Svaret nåede frem", true) + act("inbox-done", "Det nåede ikke frem", false) : c.status === "done" ? act("inbox-done", "Læg tilbage", false) : c.status === "hidden" ? act("inbox-hide", "Vis igen", false) : ""}${/^https:\/\//.test(c.url) ? `<a class="mk-btn" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">Se opslaget</a>` : ""}</div>`}</article>`;
}

/** Så mange tegn vises, før "Se mere" folder resten ud (omtrentligt), og platformens grænse. */
export const LIMITS = { facebook: { fold: 400, max: 63206 }, instagram: { fold: 125, max: 2200 }, linkedin: { fold: 210, max: 3000 } };
export const tagsOf = (raw) => (Array.isArray(raw) ? raw : String(raw || "").split(/[\s,]+/)).filter(Boolean).map((t) => (t.startsWith("#") ? t : `#${t}`));

/** Opslaget, som det cirka ser ud på platformen. p: {platform, kind, body, hashtags, asset:{id,url,has_data,kind}, name}. */
export function preview(p) {
  const lim = LIMITS[p.platform]; if (!lim || !["post", "reel"].includes(p.kind || "post")) return "";
  const tags = tagsOf(p.hashtags).join(" "), text = [String(p.body || "").trim(), tags].filter(Boolean).join("\n\n"), cut = text.length > lim.fold && !p.full;
  const pic = p.asset ? (p.asset.kind === "video" ? `<span class="mk-ph">Video</span>` : p.asset.has_data ? `<img data-asset="${p.asset.id}" alt="">` : `<img src="${esc(p.asset.url)}" alt="" referrerpolicy="no-referrer">`) : p.platform === "instagram" ? `<span class="mk-ph">Instagram kræver et billede</span>` : "";
  const html = esc(cut ? text.slice(0, lim.fold).trimEnd() : text).replace(/#[\p{L}\d_]+/gu, (t) => `<em>${t}</em>`), who = `<div class="who"><i>${esc((p.name || "?").trim()[0] || "?")}</i><span><b>${esc(p.name || "")}</b><small>${p.platform === "instagram" ? "Opslag" : "Lige nu"}</small></span></div>`;
  const body = `<p>${html}${cut ? `… <button type="button" data-do="preview-full">${p.platform === "instagram" ? "mere" : "Se mere"}</button>` : ""}</p>`;
  return `<div class="mk-pv ${p.platform}">${who}${p.platform === "instagram" ? pic + body : body + pic}<div class="bar">${{ facebook: "<span>Synes godt om</span><span>Kommentér</span><span>Del</span>", instagram: "<span>♡</span><span>Kommentér</span>", linkedin: "<span>Synes godt om</span><span>Kommentér</span><span>Del</span>" }[p.platform]}</div></div>
    <small class="${text.length > lim.max ? "mk-err" : ""}">${text.length} af ${lim.max} tegn. Omtrentlig visning på ${plat(p.platform)}.</small>`;
}

const ALSO = { calendar: "kalender indholdskalender", social: "sociale medier opslag facebook instagram linkedin", inbox: "indbakke kommentarer svar", creative: "billeder video medier", ads: "annoncer", analytics: "analyse tal statistik", settings: "indstillinger konti forbind login regler", employees: "medarbejdere hold", campaigns: "kampagner", competitors: "konkurrenter", business: "virksomhed profil", automation: "dagsplan automatisk", leads: "kundeemner", crm: "kunder pipeline", email: "nyhedsbrev mail", overview: "overblik", director: "direktør", seo: "søgeord google" };
/** Korte ord i feltet øverst foreslår en genvej. Lange sætninger er opgaver til holdet og giver ingen. */
export function jumps(text, businesses = []) {
  const q = String(text || "").trim().toLowerCase(); if (q.length < 2 || q.split(/\s+/).length > 3) return [];
  const hit = (t) => t.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)) || t.toLowerCase().startsWith(q);
  return [...SECTIONS.filter((x) => hit(`${x.name} ${ALSO[x.id] || ""}`)).map((x) => ({ kind: "sec", id: x.id, name: x.name })),
    ...businesses.filter((b) => !b.archived && hit(b.name)).map((b) => ({ kind: "biz", id: b.id, name: b.name }))].slice(0, 5);
}
