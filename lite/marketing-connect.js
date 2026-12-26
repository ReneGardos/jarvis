// SUCCESS MARKETING: forbind konti med ét login. Ren tegning; kald og viderestilling bor i marketing-ui.js.
import { esc } from "./core.js";
import { badge } from "./marketing-calendar.js";

/** Én linje pr. tjeneste. login: [type hos serveren, knappens tekst]. app: den app, ejeren registrerer én gang. */
export const SERVICES = [
  { id: "meta", name: "Facebook og Instagram", icon: ["facebook", "instagram"], platforms: ["facebook", "instagram"], app: "meta", login: [["meta", "Forbind med Facebook"]], about: "Udgiv opslag, og hent tal fra siden og Instagram." },
  { id: "linkedin", name: "LinkedIn", icon: ["linkedin"], platforms: ["linkedin"], app: "linkedin", login: [["linkedin_page", "Forbind virksomhedsside"], ["linkedin_profile", "Forbind din profil"]], about: "Udgiv på virksomhedens side eller din egen profil." },
  { id: "linkedin_community", name: "LinkedIn-kommentarer", icon: ["linkedin"], platforms: [], app: "linkedin_community", login: [["linkedin_community", "Forbind side med kommentarer"]], about: "Svar på kommentarer fra indbakken. Siden kan også udgive opslag, så den erstatter den almindelige forbindelse." },
  { id: "wordpress", name: "WordPress", icon: ["wordpress"], platforms: ["wordpress"], app: "", login: [["wordpress", "Forbind hjemmesiden"]], about: "Læg artikler og godkendte SEO-rettelser på hjemmesiden." },
  { id: "meta_ads", name: "Meta Ads", icon: ["facebook"], platforms: ["meta_ads"], app: "meta", login: [["meta_ads", "Forbind annoncekonto"]], about: "Hent annoncetal, og opret kampagner på pause." },
  { id: "linkedin_ads", name: "LinkedIn Ads", icon: ["linkedin"], platforms: ["linkedin_ads"], app: "linkedin", login: [["linkedin_ads", "Forbind annoncekonto"]], about: "Hent annoncetal, og opret hele annoncer på pause." },
];
export const SETUP = {
  meta: { name: "Meta", id: "meta_app_id", secret: "meta_app_secret", idLabel: "App-id", secretLabel: "App-hemmelighed", steps: [
    ["Opret en app hos Meta", "Vælg de to formål, der hedder \"Manage everything on your Page\" og \"Manage messaging and content on Instagram\" (med Facebook-login).", "https://developers.facebook.com/apps/", "Åbn Meta for Developers"],
    ["Indsæt adressen", "Den skal stå under Facebook-login, i feltet med gyldige OAuth-adresser (Valid OAuth Redirect URIs)."],
    ["Indsæt id og hemmelighed", "Begge står under App settings, Basic."]], after: "Er det kun dine egne sider, kan du normalt nøjes med at udgive appen (Publish). Skal andre end dig logge ind, skal Meta godkende den først." },
  linkedin: { name: "LinkedIn", id: "linkedin_client_id", secret: "linkedin_client_secret", idLabel: "Client ID", secretLabel: "Client Secret", steps: [
    ["Opret en app hos LinkedIn", "Tilføj produkterne \"Share on LinkedIn\" og \"Sign In with LinkedIn using OpenID Connect\". En virksomhedsside og annoncer kræver også \"Advertising API\", som LinkedIn skal godkende.", "https://www.linkedin.com/developers/apps", "Åbn LinkedIn Developers"],
    ["Indsæt adressen", "Den skal stå under Auth, i feltet Authorized redirect URLs."],
    ["Indsæt id og hemmelighed", "Begge står under Auth."]], after: "Din egen profil virker med det samme. Virksomhedssiden og annoncer virker, når LinkedIn har godkendt appen." },
  linkedin_community: { name: "LinkedIn", id: "linkedin_community_client_id", secret: "linkedin_community_client_secret", idLabel: "Client ID", secretLabel: "Client Secret", steps: [
    ["Opret en ny app kun til kommentarer", "Tilføj produktet \"Community Management API\" og ingen andre. LinkedIn tillader det kun på en app for sig selv, og de skal godkende den.", "https://www.linkedin.com/developers/apps", "Åbn LinkedIn Developers"],
    ["Indsæt adressen", "Den skal stå under Auth, i feltet Authorized redirect URLs."],
    ["Indsæt id og hemmelighed", "Begge står under Auth."]], after: "LinkedIn giver kun adgang til registrerede virksomheder med en arbejdsmail og en hjemmeside. Kommentarerne virker, når de har godkendt appen." },
};

/** Dage til et login udløber: null = udløber ikke. */
export const daysLeft = (iso, now = Date.now()) => (iso ? Math.max(0, Math.floor((new Date(iso) - now) / 864e5)) : null);
export function status(acc) {
  if (!acc) return ["idle", "Ikke forbundet"];
  const left = daysLeft(acc.fields?.expires_at);
  if (left === 0) return ["bad", "Login er udløbet"];
  if (acc.status === "error") return ["bad", "Fejl"];
  if (left !== null && left <= 10) return ["warn", `Udløber om ${left} ${left === 1 ? "dag" : "dage"}`];
  return acc.status === "ok" ? ["ok", "Forbundet"] : ["idle", "Ikke testet"];
}

function wizard(app, login) {
  const w = SETUP[app];
  if (!login.can_setup) return `<p class="mk-note">JARVIS skal registreres én gang hos ${w.name}, før nogen kan logge ind. Det gør ejeren af JARVIS.</p>`;
  return `<form class="mk-form mk-wiz" data-form="app-setup" data-id="${app}"><p>Det her gøres kun én gang. Bagefter forbinder du alle virksomheder med ét login.</p><ol>${w.steps.map(([t, x, u, l], i) => `<li><b>${esc(t)}</b><p>${esc(x)}</p>${u ? `<a class="mk-btn" href="${u}" target="_blank" rel="noopener noreferrer">${l}</a>` : ""}${i === 1 ? `<div class="mk-copy"><code>${esc(login.redirect_uri)}</code><button type="button" class="mk-btn" data-do="copy" data-id="${esc(login.redirect_uri)}">Kopiér</button></div>` : ""}${i === 2 ? `<div class="mk-grid2"><label class="mk-f"><span>${w.idLabel}</span><input name="id" required minlength="8" autocomplete="off"></label><label class="mk-f"><span>${w.secretLabel}</span><input name="secret" type="password" required minlength="8" autocomplete="off"></label></div>` : ""}</li>`).join("")}</ol><p>${esc(w.after)}</p><div class="mk-row"><button class="mk-btn gold">Gem og log ind</button><button type="button" class="mk-btn" data-do="close">Fortryd</button></div></form>`;
}

export function connectGrid(s, d) {
  const by = Object.fromEntries(d.accounts.map((a) => [a.platform, a.account])), login = d.login || {};
  return `<div class="mk-conn">${SERVICES.map((v) => { const have = v.platforms.map((p) => [p, by[p]]).filter(([, a]) => a), open = s.open.connect === v.id, needs = v.app && !login[v.app];
    const again = v.id === "linkedin" && by.linkedin?.fields?.comments;   // et almindeligt login ville fjerne retten til kommentarer
    return `<article data-key="svc-${v.id}" class="${have.length ? "on" : ""} ${open ? "open" : ""}"><header>${v.icon.map(badge).join("")}<div><b>${v.name}</b><p>${v.about}</p></div></header>
      ${have.map(([p, a]) => { const [tone, text] = status(a); return `<div class="mk-acc">${badge(p)}<span><b>${esc(a.name)}</b><small class="mk-st ${tone}"><i aria-hidden="true"></i>${text}</small>${a.error ? `<small class="mk-err">${esc(a.error)}</small>` : ""}</span><button type="button" class="mk-btn" data-do="account-test" data-id="${p}">Test</button><button type="button" class="mk-btn" data-do="account-del" data-id="${p}">Fjern</button></div>`; }).join("")}
      ${open && needs ? wizard(v.app, login) : v.id === "wordpress" ? `<form class="mk-form" data-form="wp-login"><label class="mk-f"><span>Hjemmesidens adresse</span><input name="site" value="${esc(s.biz.website || "")}" placeholder="https://…" required minlength="4"></label><div class="mk-row"><button class="mk-btn ${have.length ? "" : "gold"}">${have.length ? "Log ind igen" : v.login[0][1]}</button></div></form>`
      : `<div class="mk-row">${(again ? [["linkedin_community", ""]] : v.login).map(([k, t], i) => `<button type="button" class="mk-btn ${have.length || i ? "" : "gold"}" data-do="${needs && !again ? "connect" : "login"}" data-id="${needs && !again ? v.id : k}">${have.length && !i ? "Log ind igen" : t}</button>`).join("")}</div>`}</article>`; }).join("")}</div>`;
}

/** Efter login: vælg side. Er der kun én mulighed pr. platform, er der ikke noget at vælge (se marketing-ui.js). */
export const single = (found = []) => new Set(found.map((f) => f.platform)).size === found.length;
const plain = (x) => String(x || "").toLowerCase().replace(/\b(aps|a\/s|ivs|i\/s)\b/g, "").replace(/[^a-z0-9æøå]/g, "");
/** Den konto, der ligner virksomhedens navn, foreslås; ellers vælges intet for brugeren. */
export function suggest(found, business) { const b = plain(business); return b.length < 3 ? "" : found.find((f) => { const n = plain(f.name); return n.length > 2 && (n.includes(b) || b.includes(n)); })?.id || ""; }
export function pickPanel(p) {
  const groups = [...new Set(p.found.map((f) => f.platform))], T = { facebook: "Facebook-side", instagram: "Instagram", linkedin: "LinkedIn", meta_ads: "Annoncekonto", linkedin_ads: "Annoncekonto", wordpress: "Hjemmeside" };
  return `<section class="mk-card focus"><header><h3>Hvilken konto skal virksomheden bruge?</h3></header><form class="mk-form" data-form="pick">${groups.map((g) => { const all = p.found.filter((f) => f.platform === g), best = suggest(all, p.business); return `<fieldset class="mk-pickset"><legend>${T[g] || g}</legend>${all.map((f) => `<label><input type="radio" name="${g}" value="${esc(f.id)}" ${f.id === best ? "checked" : ""}>${badge(g)}<span><b>${esc(f.name)}</b><small>${esc(f.about)}</small></span></label>`).join("")}<label><input type="radio" name="${g}" value="" ${best ? "" : "checked"}><span>Ingen</span></label></fieldset>`; }).join("")}<div class="mk-row"><button class="mk-btn gold">Forbind</button><button type="button" class="mk-btn" data-do="pick-off">Fortryd</button></div></form></section>`;
}

/** ?mk_valg=…&mk_virksomhed=… (tilbage fra login) → {pick, business, error} eller null. */
export function fromLogin(search = "") {
  const q = new URLSearchParams(search), pick = q.get("mk_valg") || "", error = q.get("mk_fejl") || "";
  return pick || error ? { pick: /^[\w-]{20,80}$/.test(pick) ? pick : "", error: error.slice(0, 300), business: Number(q.get("mk_virksomhed")) || 0 } : null;
}
