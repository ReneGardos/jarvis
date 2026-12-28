// Agent-HQ: sig hvad firmaet skal klare – direktøren fordeler det, afdelingerne løser det, du godkender det vigtige.
// Mønstre: paperclip (organisation, budget, bestyrelse), agencycli (agenter vågner selv), Claude-subagenter (team_ask).
import { isValidEmail, normalizeEmail } from "./email-kit.js";
import { $, $$, esc, save, state, toast } from "./core.js";
import { approvalText } from "./opgaver.js";
import { api, approvals, customAgents, isConnected, jobs, mode as modeApi, MODES } from "./account.js";
import { AUTONOMY, BY_KEY, DEPARTMENTS, deptLook, monogram, groupAgents, lastLine, localSignals, sparkBars, statusLine, stepText, suggestHires, suggestions, upcoming } from "./company.js";
import { md } from "./md.js";
import { listThreads, mountAgentChat, newChat, openHistory, openThread, tile } from "./agent-chat-ui.js";
import { ic, ic as icon } from "./icons.js";
import { firmContext, ideaContext, makeIdea } from "./agent-chat.js";
import * as F from "./firms.js";
import { mountAuto } from "./agent-auto.js";
import { renderBots, updateBots } from "./bots-ui.js";

/** Fanerne under Agenter. De fire sidste svarer til det, de store agent-apps har: research, kode, computer og faste opgaver. */
const AREA_KEY = "jarvis_agent_area2";   // ny nøgle: Bots er standard for alle, også dem der før stod på en anden fane
const AREAS = [["bots", "Agenter", "Dine agenter som medarbejdere: én liste, én samtale pr. agent"], ["firma", "Virksomhed", "Agenterne der driver dine virksomheder og idéer"], ["chat", "Assistent", "En agent til alt andet"], ["research", "Research", "Grundig undersøgelse med kilder"],
  ["code", "Kode", "Skriver og retter kode"], ["computer", "Computer", "Arbejder på hjemmesider og din Mac"], ["auto", "Automatik", "Opgaver der kører af sig selv"]];
let area = (() => { try { const a = localStorage.getItem(AREA_KEY); return AREAS.some((x) => x[0] === a) ? a : "bots"; } catch { return "bots"; } })();
const setArea = (a) => { area = a; try { localStorage.setItem(AREA_KEY, a); } catch {} };

/** Agent-fanerne (ud over Virksomhed og Automatik): hver er en samtale med en fast agent og sine egne samtaler. */
const MODES_CFG = {
  chat: { key: "assistant", title: "Assistent", can: [["search", "Søger på nettet og læser sider"], ["file", "Læser og skriver dokumenter"], ["calendar", "Bruger mail, kalender og opgaver"], ["briefcase", "Spørger firmaets agenter"]] },
  research: { key: "research", kind: "mode", title: "Research", defaultPick: "research",
    picks: [["research", "Grundig research", "", "Søger flere steder og læser kilderne"], ["assistant", "Hurtigt svar", "", "Jarvis-agenten – kortere og hurtigere"]],
    emptyTitle: "Hvad skal jeg undersøge?", emptyText: "Jeg søger flere steder, læser kilderne og skriver en rapport med konklusion, fund og links, så du selv kan tjekke det.",
    placeholder: "Hvad vil du vide?",
    context: "Du laver grundig research. Søg flere gange med forskellige ord, læs de bedste kilder, og sammenlign dem. Svar som en kort rapport: 1) konklusion i to-tre sætninger, 2) de vigtigste fund som punkter eller en tabel, hver med kilde som link, 3) hvad der er usikkert eller mangler. Opfind aldrig tal eller kilder.",
    starters: [["Sammenlign de tre bedste regnskabsprogrammer til et lille firma", "Pris, funktioner og hvad brugerne siger", "chart"], ["Hvad koster det at ansætte en medarbejder i Danmark i 2026?", "Løn, pension, forsikring og feriepenge", "people"],
      ["Find mine største konkurrenter og deres priser", "Skriv branche og by i beskeden", "search"], ["Hvilke tilskud og fradrag kan en lille virksomhed få?", "Med links til de officielle sider", "scale"]],
    can: [["search", "Søger flere gange og læser kilderne"], ["file", "Skriver en rapport med links"], ["shield", "Siger til, når noget er usikkert"]] },
  code: { key: "code", kind: "mode", title: "Kode", defaultPick: "developer",
    picks: [["developer", "Kode-agent", "", "Skriver, forklarer og retter kode"], ["assistant", "Jarvis-agent", "", "Generel agent"]],
    emptyTitle: "Hvad skal vi bygge?", emptyText: "Jeg skriver, forklarer og retter kode: scripts, formler, hjemmesider og fejl. Vil du have en færdig side, så brug Studio. Skal Jarvis selv ændres, så brug Udvikling.",
    placeholder: "Beskriv hvad koden skal kunne…",
    context: "Du er en dygtig udvikler. Skriv komplet, kørbar kode i kodeblokke med sprog angivet, forklar kort hvordan den bruges, og nævn antagelser. Ret fejl ved at finde årsagen først.",
    starters: [["Skriv en Excel-formel der regner moms og total ud", "Forklar hvor den skal stå", "grid"], ["Lav et script der omdøber alle filer i en mappe efter dato", "Til Mac", "code"],
      ["Forklar denne fejl og ret den", "Indsæt fejlen og koden i beskeden", "shield"], ["Lav en simpel prisberegner til min hjemmeside", "HTML, CSS og JavaScript i én fil", "globe"]],
    can: [["code", "Skriver og retter kode"], ["search", "Slår dokumentation op på nettet"]], links: [["pages", "Studio", "Byg en færdig side ved at beskrive den"], ["dev", "Udvikling", "Lad Jarvis ændre sin egen app"]] },
  computer: { key: "computer", kind: "mode", title: "Computer", defaultPick: "browser",
    picks: [["browser", "Browser", "", "Åbner hjemmesider, læser og klikker"], ["computer", "Din Mac", "", "Kræver Jarvis-agenten på din Mac"]],
    emptyTitle: "Hvad skal jeg gøre på nettet?", emptyText: "Jeg åbner hjemmesider, læser dem og klikker mig frem for dig. Jeg indtaster aldrig adgangskoder eller kortoplysninger, og køb og bestillinger venter på dit ja.",
    placeholder: "Fx: find åbningstider og priser på …",
    context: "Du arbejder i en browser for brugeren. Åbn de relevante sider, læs dem, og klik dig frem. Fortæl kort hvad du gjorde på hver side, og giv resultatet med links. Indtast aldrig adgangskoder, kortoplysninger, CPR eller MitID. Køb, bestillinger, tilmeldinger og beskeder kræver brugerens godkendelse først.",
    starters: [["Find den billigste pris på en vare, og vis de tre bedste tilbud", "Skriv varen i beskeden", "tag"], ["Tjek om der er ledige tider hos en behandler eller et værksted", "Skriv hvem og hvornår", "calendar"],
      ["Læs en hjemmeside og giv mig det vigtigste", "Indsæt linket", "file"], ["Find kontaktoplysninger på en virksomhed", "Navn, telefon, mail og CVR", "search"]],
    can: [["globe", "Åbner og læser hjemmesider"], ["check", "Klikker og udfylder formularer"], ["shield", "Spørger før køb og bestillinger"]], links: [["computer", "Din Mac", "Forbind og styr din egen computer"]] },
};
let host = null, nav = null, data = null, tab = "tasks", timer = null, drawer = null, sheet = null, jobList = null;
const ago = (t) => { if (!t) return ""; const s = (Date.now() - new Date(t).getTime()) / 1000; return s < 60 ? "nu" : s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${Math.round(s / 3600)} t` : `${Math.round(s / 86400)} d`; };
const since = (t) => { const a = ago(t); return a === "nu" ? "lige nu" : `for ${a} siden`; };
const clock = (d) => d.toLocaleString("da-DK", { weekday: d.toDateString() === new Date().toDateString() ? undefined : "short", hour: "2-digit", minute: "2-digit" });
const oneLine = (t, n = 140) => String(t || "").replace(/[*_#`>]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
const SEV = { high: "Vigtigt", medium: "Snart", low: "Kan vente", info: "Info" };
const JOBST = { queued: ["I kø", "live"], running: ["Arbejder", "live"], retrying: ["Prøver igen", "live"], reviewing: ["Kontrollerer", "live"], waiting_approval: ["Venter på dig", "warn"], waiting_steps: ["Venter på trin", "live"], paused: ["Sat på pause", "idle"],
  succeeded: ["Færdig", "ok"], review_failed: ["Kontrol fejlede", "bad"], failed: ["Fejlede", "bad"], timed_out: ["Tiden løb ud", "bad"], cancelled: ["Stoppet", "idle"] };
const KIND = { result: ["Resultat", "ok"], decision: ["Beslutning", "acc"], question: ["Spørgsmål", "warn"], problem: ["Problem", "bad"], note: ["Note", ""] };
const working = (j) => !j.terminal && j.status !== "waiting_approval";
const SEND = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const BACK = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export async function renderCompany(mount, { go } = {}) {
  host = mount; nav = go;
  clearInterval(timer);
  if (!isConnected()) return offline();
  draw();                                   // vis med det samme (også uden svar fra serveren endnu)
  try { data = await api("/api/company"); if (area === "bots") updateBots(data); else if (area === "firma" || (area === "auto" && !host.querySelector("#auGoal")?.value)) draw(); }
  catch (e) { if (e.status !== 404) toast(`Kunne ikke hente firmaets agenter: ${e.message}`); }
  loadJobs();
  timer = setInterval(async () => {
    if (!host?.isConnected || !document.querySelector(".hq")) return clearInterval(timer);
    if (area !== "firma" || document.hidden) return;
    try { data = await api("/api/company"); updateStrip(); } catch {}
  }, 15000);
}

function offline(note = "") {
  const sigs = localSignals(state);
  host.innerHTML = `<section class="hq ax"><header class="ax-head"><h2>Agenter</h2></header>
    <div class="ax-hero"><h3>${note ? esc(note) : "Dit firma, drevet af agenter"}</h3>
      <p>Log ind, så får du en agent til hver post i firmaet. De holder selv øje med fakturaer, besøg og regninger, klarer det de må, og spørger dig om resten.</p>
      ${note ? "" : `<button class="btn" id="hqLogin" type="button">Log ind</button>`}</div>
    ${sigs.length ? `<section class="ax-block"><h3 class="ax-h">Det bør tages hånd om</h3>${signalCards(sigs)}</section>` : ""}</section>`;
  $("#hqLogin", host)?.addEventListener("click", () => nav?.("account"));
  wireSignals(sigs);
}

// ---------------- hovedvisning ----------------
const agentById = (id) => data?.agents.find((a) => a.id === id);
const agentOf = (j) => agentById(j.custom_agent_id) || { name: j.agent_name || j.agent || "Agent", icon: "🤖" };
const boss = () => data?.agents.find((x) => x.department === "direktor") || data?.agents[0];

/** Agentens mærke: streg-ikon på tonet flise ud fra dens post. */
const BASE_NAME = { executive: "Direktør", sales: "Salg", support: "Kundeservice", bookkeeping: "Bogholder", hr: "HR", operations: "Driftsleder", procurement: "Indkøb", legal: "Jura", it: "IT",
  data: "Data", secretary: "Sekretær", assistant: "Jarvis-agent", research: "Research", developer: "Kode", finance: "Økonomi", marketing: "Marketing", business: "Forretning", planning: "Planlægning", document: "Dokumenter" };
const glyph = (a, cls = "") => { const l = a?.department ? deptLook(a.department) : { icon: "bot", tone: 2 }; return tile(l.icon, l.tone, cls); };
const mark = (name, color, cls = "") => `<span class="mk ${cls}" style="--c:${esc(color || "var(--accent)")}" aria-hidden="true">${esc(monogram(name))}</span>`;
const kr = (n) => `${Math.round(+n || 0).toLocaleString("da-DK")} kr`;
const wide = () => matchMedia("(min-width: 1100px)").matches;

const SW = () => `<div class="ac-switch" role="tablist" aria-label="Agenter">${AREAS.map(([k, n, d]) =>
  `<button role="tab" aria-selected="${area === k}" class="${area === k ? "on" : ""}" data-area="${k}" type="button" title="${d}">${n}</button>`).join("")}</div>`;
const TOOLS = () => `<div class="ac-tools"><button class="iconbtn" id="acHist" type="button" aria-label="Tidligere samtaler" title="Tidligere samtaler">${ic("clock", 20)}</button>
  <button class="iconbtn" id="acNew" type="button" aria-label="Ny samtale" title="Ny samtale">${ic("edit", 20)}</button></div>`;
function wireSwitch() {
  host.querySelector(".ac-switch .on")?.scrollIntoView({ block: "nearest", inline: "center" });
  host.querySelectorAll("[data-area]").forEach((b) => b.onclick = () => { if (area === b.dataset.area) return; setArea(b.dataset.area); draw(); });
  host.querySelector("#acHist")?.addEventListener("click", openHistory);
  host.querySelector("#acNew")?.addEventListener("click", newChat);
}

// ---------------- Virksomhed: vælg firma eller idé, og tal med firmaets agenter ----------------
const biz = () => F.ensureFirms(state.business ||= {}, state.settings);
const ideas = () => (biz().ideas = F.cleanList(biz().ideas));
function selected() {
  const b = biz(), key = state.settings.agentScope || "";
  if (key.startsWith("idea:")) { const i = ideas().find((x) => x.id === key.slice(5)); if (i) return { kind: "idea", key, idea: i }; }
  const id = key.startsWith("firm:") ? key.slice(5) : state.settings.activeFirm;
  const f = b.companies.find((c) => c.id === id) || F.activeFirm(b, state.settings);
  return { kind: "firm", key: `firm:${f.id}`, firm: f };
}
function choose(key) { state.settings.agentScope = key; if (key.startsWith("firm:")) state.settings.activeFirm = key.slice(5); save("settings"); draw(); }
const statsOf = (f) => F.firmStats(F.scope(biz(), f.id), new Date(), f.frist || 8);
const hasData = (s) => !!(s.kunder || s.udestaaende || s.maanedOmsaetning || s.aabneOpgaver);
const statsHtml = (s) => `<dl class="sd-stats"><div><dt>Omsætning denne måned</dt><dd>${kr(s.maanedOmsaetning)}</dd></div><div><dt>Udestående</dt><dd>${kr(s.udestaaende)}</dd></div>
  <div class="${s.overForfald ? "warn" : ""}"><dt>Over forfald</dt><dd>${s.overForfald ? `${s.overForfald} · ${kr(s.overForfaldBeloeb)}` : "Ingen"}</dd></div></dl>`;

function businessScope(sel, d) {
  const agents = d?.agents || [];
  const onThreads = () => {};
  if (sel.kind === "idea") {
    const i = sel.idea;
    return { key: sel.key, kind: "idea", title: i.navn, context: ideaContext(i), defaultPick: "assistant", onThreads,
      emptyTitle: `Hvad skal vi finde ud af om ${i.navn}?`, emptyText: "Agenterne undersøger markedet, regner på økonomien og lægger en plan – med kilder, og ærligt hvis noget ikke holder.",
      placeholder: `Spørg om ${i.navn}…`,
      starters: [["Lav en kort forretningsplan for idéen", "Målgruppe, pris, kanaler og de første skridt", "file"], ["Undersøg markedet og de største konkurrenter", "Med kilder og priser", "search"],
        ["Regn på økonomien det første år", "Omsætning, udgifter og hvornår den tjener penge", "chart"], ["Hvad er de største risici, og hvordan tester jeg idéen billigt?", "", "shield"]],
      picks: [["assistant", "Jarvis-agent", "", "Kan det hele"], ["research", "Research", "", "Grundig research med kilder"], ["business", "Forretning", "", "Strategi og konkurrenter"],
        ["finance", "Økonomi", "", "Budgetter og beregninger"], ["marketing", "Marketing", "", "Kunder, SEO og kampagner"]] };
  }
  const f = sel.firm, stats = statsOf(f);
  const boss = agents.find((x) => x.department === "direktor");
  const tidy = (t) => String(t).replace(/^1 (\S+)\(er\)/, "1 $1").replace(/\(er\)/g, "er").replace(/\s*\((\d[\d. ]* kr)\.?\)/, " · $1");
  const sigs = (d?.signals || []).slice(0, 2).map((x) => [tidy(x.title), x.detail || "Opdaget af agenterne", "bolt",
    `${x.title}${x.detail ? ` (${x.detail})` : ""}. Tag hånd om det, og fortæl mig hvad du har gjort, og hvad du har brug for fra mig.`]);
  return { key: sel.key, kind: "firm", title: f.navn, context: firmContext(f, stats), defaultPick: boss ? `c${boss.id}` : "assistant", onThreads,
    emptyTitle: `Hvad skal ${f.navn} have klaret?`, emptyText: boss ? "Skriv til direktøren. Han fordeler opgaven til de rette agenter, og du godkender det vigtige." : "Skriv en opgave. Ansæt agent-firmaet for at få direktør, bogholder, kundeservice og flere.",
    placeholder: boss ? "Skriv til direktøren…" : "Skriv en opgave…",
    heroHtml: hasData(stats) ? `<div class="ac-hero-stats">${statsHtml(stats)}</div>` : "",
    starters: [...sigs, ["Hvordan går det med forretningen lige nu?", "Tal, tendenser og hvad du bør gøre", "trend"], ["Få styr på ubetalte fakturaer og skriv venlige rykkere", "Bogholderen tager den", "book"],
      ["Lav en plan for at få fem nye kunder denne måned", "Salg og marketing", "tag"], ["Planlæg næste uge for medarbejderne", "Driftslederen tager den", "calendar"]].slice(0, 4),
    picks: [...(boss ? [[`c${boss.id}`, "Direktøren (fordeler)", "", "Fordeler opgaven til de rette agenter"]] : []),
      ...agents.filter((x) => x !== boss).map((x) => [`c${x.id}`, x.name, "", BY_KEY[x.department]?.desc || "Firma-agent"]),
      ["assistant", "Jarvis-agent", "", "Generel agent – kan det hele"]] };
}

/** Overblikket: på computer en fast kolonne til højre, på telefon et ark. */
function sideHtml(sel, d, { withFirm = true } = {}) {
  const agents = d?.agents || [], appr = d?.approvals || [], run = (jobList || []).filter(working).slice(0, 5);
  let top = "";
  if (withFirm) {
    top = sel.kind === "idea"
      ? `<button class="sd-firm" id="sdPick" type="button">${mark(sel.idea.navn, "var(--warn)", "lg")}<span class="vf-main"><b>${esc(sel.idea.navn)}</b><small>Idé${sel.idea.beskrivelse ? ` · ${esc(sel.idea.beskrivelse.slice(0, 60))}` : ""}</small></span><span class="sd-swap">Skift</span></button>`
      : `<button class="sd-firm" id="sdPick" type="button">${mark(sel.firm.navn, sel.firm.farve, "lg")}<span class="vf-main"><b>${esc(sel.firm.navn)}</b><small>${esc(sel.firm.branche || "Virksomhed")}</small></span><span class="sd-swap">Skift</span></button>`;
  }
  if (sel.kind === "idea") return top + `<p class="sd-note">${esc(sel.idea.beskrivelse || "Beskriv idéen i chatten, så undersøger agenterne markedet og regner på den.")}</p>`;
  const s = statsOf(sel.firm);
  return `${top}
    ${hasData(s) ? statsHtml(s) : `<p class="sd-note">Der er ingen kunder eller fakturaer i ${esc(sel.firm.navn)} endnu. <button class="linkbtn" id="sdFirma" type="button">Læg dem ind under Firma</button>, så har agenterne noget at arbejde med.</p>`}
    ${appr.length ? `<section class="sd-sec"><h3>Venter på dit ja<span class="sd-n warn">${appr.length}</span></h3><div class="ax-appr">${appr.slice(0, 4).map(apprItem).join("")}</div></section>` : ""}
    ${run.length ? `<section class="sd-sec"><h3>I gang<span class="sd-n live">${run.length}</span></h3><ul class="ax-tasks">${run.map(taskRow).join("")}</ul></section>` : ""}
    ${agents.length ? `<section class="sd-sec"><h3>Agenter<span class="sd-n">${agents.length}</span><button class="linkbtn" id="sdTeam" type="button">Se alle</button></h3>
      <ul class="sd-agents">${agents.slice(0, 8).map((a) => `<li><button class="sd-agent st-${a.state}" data-open="${a.id}" type="button">${glyph(a, "sm")}<b>${esc(a.name)}</b><span class="sd-st">${a.state === "busy" ? "Arbejder" : a.state === "waiting" ? "Venter på dig" : "Klar"}</span></button></li>`).join("")}</ul></section>`
      : isConnected() ? `<section class="sd-sec"><h3>Agenter</h3><p class="sd-note">Ansæt et helt firma: direktør, bogholder, kundeservice, salg og ${DEPARTMENTS.length - 4} poster mere.</p><button class="btn" id="vfHire" type="button">Ansæt alle ${DEPARTMENTS.length}</button></section>`
      : `<section class="sd-sec"><p class="sd-note">Log ind under Konto for at ansætte firmaets agenter.</p></section>`}
    <div class="sd-foot"><button class="btn ghost sm" id="sdJobs" type="button">Alle opgaver</button>${agents.length ? `<button class="btn ghost sm" id="hqSet" type="button">Indstillinger</button>` : ""}</div>`;
}

function assistantSide() {
  const cfg = MODES_CFG[area] || MODES_CFG.chat;
  const ts = listThreads().slice(0, 12);
  return `<section class="sd-sec"><h3>Samtaler<button class="linkbtn" id="sdNew" type="button">Ny</button></h3>
      ${ts.length ? `<ul class="sd-threads">${ts.map((t) => `<li><button class="${t.on ? "on" : ""}" data-thread="${esc(t.id)}" type="button"><b>${esc(t.title)}</b><small>${t.busy ? "Arbejder…" : ago(t.at) === "nu" ? "lige nu" : `${ago(t.at)} siden`}</small></button></li>`).join("")}</ul>`
        : `<p class="sd-note">Dine samtaler under ${esc(cfg.title)} samles her.</p>`}</section>
    <section class="sd-sec"><h3>Det kan den</h3><ul class="sd-can">${cfg.can.map(([i, t]) => `<li>${tile(i, 2, "sm")}<span>${t}</span></li>`).join("")}</ul></section>
    ${cfg.links ? `<section class="sd-sec"><h3>Værktøjer</h3><ul class="sd-threads">${cfg.links.map(([go, n, d]) => `<li><button data-go="${go}" type="button"><b>${esc(n)}</b><small>${esc(d)}</small></button></li>`).join("")}</ul></section>` : ""}`;
}
const autoSide = () => `<section class="sd-sec"><h3>Sådan virker det</h3><ul class="sd-can">${[["clock", "Kører på faste tidspunkter, også når appen er lukket"], ["briefcase", "Udføres af den agent, du vælger"], ["shield", "Sender og betaler aldrig uden dit ja"]].map(([i, t]) => `<li>${tile(i, 2, "sm")}<span>${t}</span></li>`).join("")}</ul></section>
  <section class="sd-sec"><h3>Værktøjer</h3><ul class="sd-threads"><li><button data-go="routines" type="button"><b>Alle rutiner</b><small>Overvåg en webside, påmindelser og mere</small></button></li></ul></section>`;

function wireSide(box, close = () => {}) {
  const on = (sel, fn) => box.querySelectorAll(sel).forEach((x) => x.addEventListener("click", (e) => fn(x, e)));
  on("#sdPick", () => { close(); openPicker(); });
  on("#sdFirma", () => { close(); nav?.("firma"); });
  on("#sdTeam", () => { close(); openTeam(); });
  on("#sdJobs", () => { close(); openJobs(); });
  on("#hqSet", () => { close(); openSettings(); });
  on("#vfHire", () => { close(); hire([]); });
  on("#sdNew", () => { close(); newChat(); });
  on("[data-go]", (x) => { close(); nav?.(x.dataset.go); });
  on("[data-thread]", (x) => { close(); openThread(x.dataset.thread); });
  on("[data-open]", (x) => { close(); openDrawer(+x.dataset.open); });
  on("[data-task]", (x) => { close(); openTask(+x.dataset.task); });
  on("[data-ok]", (x) => decide(+x.dataset.ok, true, x));
  on("[data-no]", (x) => decide(+x.dataset.no, false, x));
}

function paintSide() {
  const el = host?.querySelector("#agSide"); if (!el) return;
  el.innerHTML = area === "firma" ? sideHtml(selected(), data) : area === "auto" ? autoSide() : assistantSide();
  wireSide(el);
  const line = host.querySelector("#agLine");
  if (line && area === "firma") { const sel = selected(); line.outerHTML = statusLineHtml(sel, sel.kind === "idea" ? "Idé" : sel.firm.branche || "Virksomhed"); }
}

/** Linjen under firmanavnet på telefonen: det vigtigste lige nu. */
function statusLineHtml(sel, sub) {
  const wait = data?.approvals?.length || 0, busy = data?.kpi?.busy || 0, n = data?.agents?.length || 0;
  if (sel.kind === "idea") return `<small id="agLine">Idé · tryk for at skifte</small>`;
  if (wait) return `<small id="agLine" class="warn"><i></i>${wait} venter på dit ja</small>`;
  if (busy) return `<small id="agLine" class="live"><i></i>${busy} ${busy === 1 ? "agent" : "agenter"} arbejder</small>`;
  return `<small id="agLine">${esc(sub)}${n ? ` · ${n} agenter klar` : ""}</small>`;
}

function badgeHtml() {
  const wait = data?.approvals?.length || 0, busy = data?.kpi?.busy || 0;
  return `<button class="ag2-badge ${wait ? "warn" : busy ? "live" : ""}" id="agBadge" type="button" aria-label="Overblik over agenterne"><i aria-hidden="true"></i>${wait ? `${wait}<span class="w">&nbsp;venter</span>` : busy ? `${busy}<span class="w">&nbsp;arbejder</span>` : "Overblik"}</button>`;
}

function openOverview() {
  const sel = selected();
  panel("Overblik", sel.kind === "idea" ? sel.idea.navn : sel.firm.navn, `<div class="sd in-sheet">${sideHtml(sel, data)}</div>`, (box, close) => wireSide(box, close));
}

function shell(firmBar, title) {
  return `<section class="hq ag2"><h2 class="visually-hidden">${title}</h2>
    <div class="ag2-main"><header class="ag2-top">${SW()}${TOOLS()}</header>${firmBar}<div id="acMount"></div></div>
    <aside class="ag2-side sd" id="agSide" aria-label="Overblik"></aside></section>`;
}

function drawBusiness() {
  const sel = selected();
  const name = sel.kind === "idea" ? sel.idea.navn : sel.firm.navn;
  const sub = sel.kind === "idea" ? "Idé" : sel.firm.branche || "Virksomhed";
  host.innerHTML = shell(`<div class="ag2-firm"><button class="ag2-firmbtn" id="agBadge" type="button" aria-label="Overblik over ${esc(name)}">
      ${mark(name, sel.kind === "idea" ? "var(--warn)" : sel.firm.farve)}<span class="vf-main"><b>${esc(name)}</b>${statusLineHtml(sel, sub)}</span>
      <span class="vf-chev" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span></button></div>`, "Agenter – virksomhed");
  wireSwitch();
  host.querySelector("#agBadge").onclick = openOverview;
  const scope = businessScope(sel, data); scope.onThreads = paintSide;
  mountAgentChat(host.querySelector("#acMount"), { agents: data?.agents || [], scope });
  paintSide();
}

/** Opdatér kun overblikket (venter på dig / arbejder / agenter) – samtalen røres ikke. */
function updateStrip() { paintSide(); }

function drawChat() {
  const cfg = MODES_CFG[area] || MODES_CFG.chat;
  host.innerHTML = shell("", `Agenter – ${cfg.title}`);
  wireSwitch();
  mountAgentChat(host.querySelector("#acMount"), { agents: data?.agents || [], scope: { ...cfg, onThreads: paintSide } });
  paintSide();
}

function drawAuto() {
  host.innerHTML = shell("", "Agenter – automatik");
  host.querySelector(".ac-tools")?.remove();
  wireSwitch();
  mountAuto(host.querySelector("#acMount"), { agents: data?.agents || [], nav });
  paintSide();
}

function draw() {
  if (area === "bots") return renderBots(host, { go: nav, data, onClassic: () => { setArea("firma"); draw(); },
    reload: async () => { try { data = await api("/api/company"); updateBots(data); } catch {} } });
  area === "firma" ? drawBusiness() : area === "auto" ? drawAuto() : drawChat();
  // skrivefeltet skal stå helt i bund, også når samtalen er kort: mål hvor siden begynder
  const m = host.querySelector(".ag2-main"); if (m) m.style.setProperty("--ag-top", `${Math.round(m.getBoundingClientRect().top + scrollY)}px`);
}

// ---------------- ark: vælg virksomhed/idé, venter på dig, opgaver, team ----------------
function panel(title, sub, body, onWire) {
  const el = document.createElement("aside");
  el.className = "ax-sheet vf-sheet"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", title);
  el.innerHTML = `<div class="ax-sheet-bg"></div><div class="ax-sheet-panel"><header class="ax-shead"><button class="iconbtn" data-close type="button" aria-label="Luk">✕</button>
    <div class="ax-swho"><div><b>${esc(title)}</b>${sub ? `<small class="muted">${esc(sub)}</small>` : ""}</div></div></header><div class="ax-thread vf-body">${body}</div></div>`;
  document.body.appendChild(el); document.body.classList.add("ax-locked");
  requestAnimationFrame(() => el.classList.add("open"));
  const close = () => { document.removeEventListener("keydown", esck); document.body.classList.remove("ax-locked"); el.classList.remove("open"); setTimeout(() => el.remove(), 240); };
  const esck = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", esck);
  el.querySelector(".ax-sheet-bg").onclick = close; el.querySelector("[data-close]").onclick = close;
  onWire?.(el.querySelector(".vf-body"), close);
  return { el, close };
}

function openPicker() {
  const b = biz(), cur = selected().key;
  const row = (key, ic, name, sub) => `<li><button class="vf-row ${cur === key ? "on" : ""}" data-scope="${esc(key)}" type="button">${ic}<span class="vf-main"><b>${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span>${cur === key ? `<span class="vf-on" aria-label="Valgt"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span>` : ""}</button></li>`;
  panel("Hvad skal agenterne arbejde på?", "", `
    <section class="ax-block"><h3 class="ax-h">Virksomheder</h3><ul class="ax-tasks">${b.companies.map((c) => row(`firm:${c.id}`, mark(c.navn, c.farve), c.navn, c.branche || "")).join("")}</ul></section>
    <section class="ax-block"><h3 class="ax-h">Idéer</h3>${ideas().length ? `<ul class="ax-tasks">${ideas().map((i) => row(`idea:${i.id}`, mark(i.navn, "var(--warn)"), i.navn, i.beskrivelse.slice(0, 70))).join("")}</ul>` : `<p class="muted vf-small">Har du en idé til en ny forretning? Tilføj den, så kan agenterne researche, regne og planlægge den.</p>`}</section>
    <div class="vf-add"><button class="btn ghost" data-add="firm" type="button">＋ Ny virksomhed</button><button class="btn ghost" data-add="idea" type="button">＋ Ny idé</button></div>
    <form class="vf-form" hidden><label><span data-l>Navn</span><input name="navn" required maxlength="80" autocomplete="off"/></label><label><span data-l2>Branche</span><input name="extra" maxlength="400" autocomplete="off"/></label><button class="btn" type="submit">Opret</button></form>`,
  (box, close) => {
    box.querySelectorAll("[data-scope]").forEach((x) => x.onclick = () => { close(); choose(x.dataset.scope); });
    const form = box.querySelector(".vf-form"); let kind = "firm";
    box.querySelectorAll("[data-add]").forEach((x) => x.onclick = () => {
      kind = x.dataset.add; form.hidden = false;
      form.querySelector("[data-l]").textContent = kind === "idea" ? "Idéens navn" : "Virksomhedens navn";
      form.querySelector("[data-l2]").textContent = kind === "idea" ? "Kort beskrivelse (valgfri)" : "Branche (valgfri)";
      form.navn.focus();
    });
    form.onsubmit = (e) => {
      e.preventDefault();
      try {
        if (kind === "idea") { const i = makeIdea(form.navn.value, form.extra.value); ideas().push(i); save("business"); close(); choose(`idea:${i.id}`); toast(`${i.navn} er tilføjet`); }
        else { const c = F.addFirm(biz(), { navn: form.navn.value, branche: form.extra.value }); save("business"); close(); choose(`firm:${c.id}`); toast(`${c.navn} er oprettet`); }
      } catch (err) { toast(err.message); }
    };
  });
}

function openWaiting() {
  const d = data || {}, waitJobs = (jobList || []).filter((j) => j.status === "waiting_approval");
  panel("Venter på dig", "Agenterne må ikke gøre dette uden dit ja", `${(d.approvals || []).length ? `<section class="ax-appr">${d.approvals.map(apprItem).join("")}</section>` : `<p class="muted">Intet venter på dig.</p>`}
    ${waitJobs.length ? `<section class="ax-block"><h3 class="ax-h">Opgaver der venter</h3><ul class="ax-tasks">${waitJobs.map(taskRow).join("")}</ul></section>` : ""}`,
  (box, close) => {
    box.querySelectorAll("[data-ok]").forEach((x) => x.onclick = async () => { await decide(+x.dataset.ok, true, x); x.closest(".ax-ap")?.remove(); if (!box.querySelector(".ax-ap")) close(); });
    box.querySelectorAll("[data-no]").forEach((x) => x.onclick = async () => { await decide(+x.dataset.no, false, x); x.closest(".ax-ap")?.remove(); if (!box.querySelector(".ax-ap")) close(); });
    box.querySelectorAll("[data-task]").forEach((x) => x.onclick = () => { close(); openTask(+x.dataset.task); });
  });
}

async function openJobs() {
  const s = panel("Opgaver", "Alt hvad agenterne arbejder på og har lavet", `<div class="hq-skel"><div></div><div></div></div>`);
  try { jobList = await jobs.list(); } catch { jobList = jobList || []; }
  const box = s.el.querySelector(".vf-body");
  const sec = (t, xs) => xs.length ? `<section class="ax-block"><h3 class="ax-h">${t}</h3><ul class="ax-tasks">${xs.map(taskRow).join("")}</ul></section>` : "";
  box.innerHTML = (sec("I gang", jobList.filter(working)) + sec("Venter på dig", jobList.filter((j) => j.status === "waiting_approval")) + sec("Tidligere", jobList.filter((j) => j.terminal).slice(0, 40)))
    || `<p class="muted">Ingen opgaver endnu. Skriv en opgave til direktøren, så går agenterne i gang.</p>`;
  box.querySelectorAll("[data-task]").forEach((x) => x.onclick = () => { s.close(); openTask(+x.dataset.task); });
}

function openTeam() {
  const d = data || {};
  const s = panel("Dine agenter", `${(d.agents || []).length} agenter · tryk på en for at se og styre den`, teamHtml(d) + `<section class="ax-block"><h3 class="ax-h">Tavle</h3>${boardHtml(d)}</section>`, (box, close) => {
    box.querySelectorAll("[data-open]").forEach((x) => x.onclick = () => { close(); openDrawer(+x.dataset.open); });
    box.querySelectorAll("[data-hire]").forEach((x) => x.onclick = () => { close(); hire([x.dataset.hire]); });
    box.querySelector("#hqOrg")?.addEventListener("click", async () => { close(); const A = await import("./agents-ui.js"); A.openAgentSeg("team"); nav?.("agents"); });
    box.querySelector("#hqCustom")?.addEventListener("click", () => {
      const key = prompt(`Hvilken slags post? (${DEPARTMENTS.map((x) => x.key).join(", ")})`, "salg"); if (!key) return; if (!BY_KEY[key]) return toast("Den post findes ikke");
      const name = prompt("Hvad skal agenten hedde?", BY_KEY[key].name + " 2"); if (name) { close(); hire([key], { name }); }
    });
    box.querySelector("#hqBoardForm")?.addEventListener("submit", async (e) => {
      e.preventDefault(); const t = e.target.t.value.trim(); if (!t) return;
      try { await api("/api/company/board", { method: "POST", body: { text: t } }); e.target.reset(); toast("Delt med firmaet"); close(); refresh(); } catch (err) { toast(err.message); }
    });
  });
  return s;
}

function taskRow(j) {
  const a = agentOf(j), [t, c] = JOBST[j.status] || [j.status, "idle"];
  const steps = (j.steps || []).filter((s) => s.kind !== "llm" && s.kind !== "plan");
  const last = steps[steps.length - 1];
  const sub = j.status === "waiting_approval" ? "Venter på dit ja" : working(j) ? (last ? stepText(last) + "…" : "Lægger en plan…")
    : j.status === "succeeded" ? oneLine(j.result) || "Færdig" : `${t}${j.error ? `: ${oneLine(j.error, 90)}` : ""}`;
  return `<li><button class="ax-task s-${c}" data-task="${j.id}" type="button">
    ${glyph(a)}
    <span class="ax-tmain"><span class="ax-ttop"><b>${esc(a.name)}</b><time>${ago(j.created_at)}</time></span>
      <span class="ax-tgoal">${esc(oneLine(j.goal, 160))}</span>
      <span class="ax-tsub"><i aria-hidden="true"></i><span>${esc(sub)}</span></span></span>
    ${working(j) ? `<span class="ax-bar" aria-hidden="true"></span>` : ""}
  </button></li>`;
}

function signalCards(sigs) {
  return `<div class="ax-cards">${sigs.slice(0, 8).map((s, i) => `<article class="ax-card sev-${s.severity}">
    <span class="ax-sev">${SEV[s.severity] || ""}</span><b>${esc(s.title)}</b>${s.detail ? `<small>${esc(s.detail)}</small>` : ""}
    <button class="btn sm" data-sig="${i}" type="button">Klar det</button></article>`).join("")}</div>`;
}

function teamHtml(d) {
  const order = suggestHires(d.vacant || [], d.signals || []);
  const next = upcoming(d.agents).slice(0, 4);
  return `<div class="hq-team">
    <section class="ax-block ax-rhythm"><div class="ax-hrow"><h3 class="ax-h">Rytme</h3><button class="linkbtn" id="hqOrg" type="button">Organisation</button></div>
      ${sparkBars(d.history || [])}
      ${next.length ? `<p class="ax-next">Næste tjek-ind: ${next.slice(0, 2).map(({ a, at }) => `${esc(a.name)} ${esc(clock(at))}`).join(" · ")}</p>` : ""}</section>
    ${groupAgents(d.agents).map((g) => `<section class="ax-block"><h3 class="ax-h">${esc(g.group)}</h3><ul class="ax-roster">${g.items.map(rosterItem).join("")}</ul></section>`).join("")}
    ${order.length ? `<section class="ax-block"><h3 class="ax-h">Ledige poster</h3><div class="hq-vacant">${order.map((v) => `<button class="hq-chip" data-hire="${esc(v.key)}" type="button">${v.icon} ${esc(v.name)}</button>`).join("")}</div></section>` : ""}
    <p class="ax-foot">Brug for flere af samme slags, fx en ekstra sælger? <button class="linkbtn" id="hqCustom" type="button">Ansæt en til</button></p></div>`;
}

function rosterItem(a) {
  const au = AUTONOMY[a.autonomy] || AUTONOMY.assist;
  return `<li><button class="ax-agent st-${a.state}" data-open="${a.id}" type="button">
    <span class="gl-wrap">${glyph(a)}<i class="ax-dot" aria-hidden="true"></i></span>
    <span class="ax-tmain"><span class="ax-ttop"><b>${esc(a.name)}</b><span class="ax-au au-${esc(a.autonomy)}">${esc(au[0])}</span></span>
      <span class="ax-tsub plain"><span>${esc(lastLine(a))}</span></span></span>
    ${a.signals ? `<span class="ax-badge" title="Ting at tage hånd om">${a.signals}</span>` : ""}
  </button></li>`;
}

function boardHtml(d) {
  return `<section class="ax-block"><form id="hqBoardForm" class="ax-inline"><input name="t" placeholder="Skriv til hele firmaet" maxlength="1200" autocomplete="off" aria-label="Besked til firmaet"/><button class="btn sm" type="submit">Del</button></form>
    <ul class="hq-board">${(d.board || []).map(boardItem).join("") || `<li class="muted">Her skriver agenterne, hvad de har gjort og besluttet. Du kan skrive beslutninger, som de læser ved næste tjek-ind.</li>`}</ul></section>`;
}

const apprItem = (x) => `<article class="ax-ap"><div class="ax-ap-t"><b>${esc(approvalText(x))}</b></div>
  <div class="ax-ap-row"><small>${esc(BASE_NAME[x.agent] || x.agent)} · ${since(x.created_at)}</small><div class="ax-ap-b"><button class="btn ghost sm" data-no="${x.id}" type="button">Afvis</button><button class="btn sm" data-ok="${x.id}" type="button">Godkend</button></div></div></article>`;

function boardItem(p) {
  const [k, c] = KIND[p.kind] || KIND.note;
  return `<li><span class="hq-bi">${esc(p.icon || "•")}</span><div><b>${esc(p.agent)}</b> <span class="badge ${c}">${k}</span><small class="muted"> ${ago(p.at)}</small>
    <p>${esc(String(p.text).slice(0, 600))}</p></div></li>`;
}

async function loadJobs() {
  try { jobList = await jobs.list(); } catch (e) { jobList = jobList || []; }
  if (host?.isConnected && document.querySelector(".ag2")) paintSide();

}

/** Indstillinger som ark: firma, AI-model og de avancerede visninger – samlet ét sted. */
async function openSettings() {
  closeDrawer();
  const s = data?.settings || {};
  const el = document.createElement("aside");
  el.className = "hq-drawer"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Indstillinger");
  el.innerHTML = `<div class="hq-drawer-bg"></div><div class="hq-drawer-panel">
    <header class="hq-dhead"><div><h3>Indstillinger</h3><small class="muted">Agent-firmaet</small></div><button class="iconbtn" data-close aria-label="Luk">✕</button></header>
    <section><h4>Hvor klog skal Jarvis være?</h4><div class="segment sm" id="hqMode">${Object.entries(MODES).map(([k, n]) => `<button data-mode="${k}" type="button">${n}</button>`).join("")}</div>
      <p class="muted hq-small">${data?.brain?.claude ? "De tænkende poster bruger Claude." : "Tilføj en Claude-nøgle i ejerpanelet for at gøre de tænkende poster markant klogere."}</p></section>
    <form id="hqSettings" class="hq-settings-form">
      <label class="hq-check"><input type="checkbox" name="paused" ${s.paused ? "checked" : ""}/> <span>Sæt firmaet på pause<small class="muted">Agenterne vågner ikke selv</small></span></label>
      <label>Kontakter som autonome agenter må skrive til (én pr. linje)<textarea name="trusted" rows="3" placeholder="kontor@firma.dk&#10;+4512345678">${esc((s.trusted || []).join("\n"))}</textarea></label>
      <label>Betalingsfrist på fakturaer (dage)<input name="invoice_frist" type="number" min="1" max="90" value="${+s.invoice_frist || 8}"/></label>
      <p class="muted hq-small">Autonome agenter sender højst ${s.auto_cap || 20} mails og SMS om dagen og kun til kendte kontakter. Betalinger, køb og sletning kræver altid dit ja.</p>
      <button class="btn" type="submit">Gem</button></form>
    <section><h4>Avanceret</h4><ul class="hq-links">
      <li><button data-adv="team" type="button">Organisationsdiagram og budgetter<small>Hvem rapporterer til hvem, månedsbudget pr. agent</small></button></li>
      <li><button data-adv="server" type="button">Serverens agenter og grænser<small>Trin, tidsgrænser og kvalitetstjek pr. agenttype</small></button></li>
      <li><button data-adv="manager" type="button">Manager på enheden<small>Store opgaver delt i trin, uden server</small></button></li>
      <li><button data-adv="local" type="button">Assistenter i chatten<small>Hvilke roller chatten kan skifte mellem</small></button></li>
    </ul></section></div>`;
  document.body.appendChild(el); drawer = { el };
  requestAnimationFrame(() => el.classList.add("open"));
  el.querySelector(".hq-drawer-bg").onclick = closeDrawer;
  el.querySelector("[data-close]").onclick = closeDrawer;
  document.addEventListener("keydown", escClose);
  try { const m = await modeApi.get(); el.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("on", b.dataset.mode === (m.mode || "balanced"))); } catch {}
  el.querySelectorAll("[data-mode]").forEach((b) => b.onclick = async () => {
    try { await modeApi.set(b.dataset.mode); el.querySelectorAll("[data-mode]").forEach((x) => x.classList.toggle("on", x === b)); toast(`Model: ${MODES[b.dataset.mode]}`); } catch (e) { toast(e.message); }
  });
  el.querySelector("#hqSettings").onsubmit = async (e) => {
    e.preventDefault(); const fd = new FormData(e.target);
    const trusted = String(fd.get("trusted") || "").split(/[\n,;]/).map((x) => x.trim()).filter(Boolean).map((x) => (x.includes("@") ? normalizeEmail(x) : x));
    const bad = trusted.filter((x) => (x.includes("@") ? !isValidEmail(x) : (x.replace(/\D/g, "").length < 8)));
    if (bad.length) { toast(`Ret disse kontakter (mail eller telefonnummer): ${bad.slice(0, 3).join(", ")}`, 6000); return; }
    try {
      await api("/api/company/settings", { method: "PUT", body: { paused: fd.get("paused") === "on", invoice_frist: +fd.get("invoice_frist") || 8,
        trusted: [...new Set(trusted)] } });
      toast("Indstillingerne er gemt"); closeDrawer(); refresh();
    } catch (err) { toast(err.message); }
  };
  el.querySelectorAll("[data-adv]").forEach((b) => b.onclick = async () => {
    const A = await import("./agents-ui.js"); A.openAgentSeg(b.dataset.adv); closeDrawer(); nav?.("agents");
  });
}

// ---------------- handlinger ----------------
async function refresh() { try { data = await api("/api/company"); try { jobList = await jobs.list(); } catch {} if (area === "firma") updateStrip(); } catch (e) { toast(e.message); } }
async function hire(keys, extra = {}) {
  try { const r = await api("/api/company/hire", { method: "POST", body: { keys, ...extra } }); toast(r.count ? `${r.count} agent${r.count > 1 ? "er" : ""} er ansat` : "De er allerede ansat"); refresh(); }
  catch (err) { toast(err.message); }
}

function wireSignals(sigs) {
  $$("[data-sig]", host).forEach((b) => b.onclick = () => {
    const s = sigs[+b.dataset.sig]; if (!s) return;
    const text = `${s.title}${s.detail ? ` (${s.detail})` : ""}. Tag hånd om det, og fortæl mig hvad du har gjort, og hvad du har brug for fra mig.`;
    if (!data) return document.dispatchEvent(new CustomEvent("jarvis-ask", { detail: text }));
    command(data.agents.find((a) => a.department === s.dept) || boss(), text);
  });
}

async function decide(id, ok, btn) {
  if (btn) btn.disabled = true;
  try {
    if (ok) { const r = await approvals.approve(id); toast(r?.ok === false ? "Godkendt, men det fejlede: " + (r.error || "") : "Godkendt og udført"); }
    else { await approvals.reject(id); toast("Afvist"); }
  } catch (e) { toast(e.message); if (btn) btn.disabled = false; }
  refresh(); if (sheet) pollSheet(true);
}

function grow(t) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 150) + "px"; }

/** Giv en agent en opgave: åbner opgaven i fuld skærm og viser hvert trin live. */
async function command(agent, goal) {
  if (!agent) return toast("Ansæt en direktør først");
  closeDrawer();
  const tmp = { id: 0, goal, status: "queued", terminal: false, steps: [], custom_agent_id: agent.id, created_at: new Date().toISOString() };
  openTask(0, tmp);
  let job;
  try { job = await jobs.create(goal, agent.base_agent, false, agent.id); }
  catch (e) { if (sheet && sheet.id === 0) { sheet.job = { ...tmp, status: "failed", terminal: true, error: e.message }; paintSheet(); } return; }
  jobList = [job, ...(jobList || []).filter((x) => x.id !== job.id)];
  if (sheet && sheet.id === 0) { sheet.id = job.id; sheet.job = job; paintSheet(); pollSheet(); }
  jobs.run(job.id).then((j) => { if (sheet?.id === job.id) { sheet.job = j; paintSheet(); } if (j.status === "waiting_approval") toast("Agenten venter på dit ja"); refresh(); })
    .catch(() => {});
}

// ---------------- opgaven i fuld skærm (som en samtale med agenten) ----------------
function openTask(id, preset = null) {
  closeSheet();
  const el = document.createElement("aside");
  el.className = "ax-sheet"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Opgave");
  el.innerHTML = `<div class="ax-sheet-bg"></div><div class="ax-sheet-panel">
    <header class="ax-shead"><button class="iconbtn" data-close type="button" aria-label="Tilbage">${BACK}</button><div class="ax-swho"></div><div class="ax-sacts"></div></header>
    <div class="ax-thread" aria-live="polite"></div><div class="ax-sfoot"></div></div>`;
  document.body.appendChild(el);
  sheet = { el, id, job: preset || (jobList || []).find((j) => j.id === id) || null, poll: null };
  document.body.classList.add("ax-locked");
  requestAnimationFrame(() => el.classList.add("open"));
  el.querySelector(".ax-sheet-bg").onclick = closeSheet;
  el.querySelector("[data-close]").onclick = closeSheet;
  document.addEventListener("keydown", escSheet);
  paintSheet(true);
  if (id) pollSheet(true);
}
function escSheet(e) { if (e.key === "Escape") closeSheet(); }
function closeSheet() {
  if (!sheet) return;
  clearTimeout(sheet.poll); document.removeEventListener("keydown", escSheet); document.body.classList.remove("ax-locked");
  const el = sheet.el; el.classList.remove("open"); setTimeout(() => el.remove(), 240); sheet = null;
  if (tab === "tasks" && document.querySelector(".hq")) loadJobs();
}
async function pollSheet(now = false) {
  if (!sheet || !sheet.id) return;
  clearTimeout(sheet.poll);
  const me = sheet;
  const tick = async () => {
    if (sheet !== me) return;
    try { me.job = await jobs.get(me.id); paintSheet(); } catch {}
    if (sheet === me && me.job && !me.job.terminal) me.poll = setTimeout(tick, me.job.status === "waiting_approval" ? 5000 : 1800);
  };
  if (now) tick(); else me.poll = setTimeout(tick, 1800);
}

function planState(j) {
  const plan = (j.steps || []).find((s) => s.kind === "plan")?.plan || [];
  const done = j.status === "succeeded" ? plan.length : Math.min(plan.length, (j.steps || []).filter((s) => s.tool && s.ok !== false).length);
  return plan.map((p, i) => ({ p, st: i < done ? "done" : i === done && working(j) ? "now" : "todo" }));
}

function paintSheet(first = false) {
  if (!sheet) return;
  const j = sheet.job, el = sheet.el;
  if (!j) { el.querySelector(".ax-thread").innerHTML = `<div class="hq-skel"><div></div><div></div></div>`; return; }
  const a = agentOf(j), [t, c] = JOBST[j.status] || [j.status, "idle"];
  el.querySelector(".ax-swho").innerHTML = `${glyph(a, "sm")}<div><b>${esc(a.name)}</b><small class="ax-st s-${c}"><i aria-hidden="true"></i>${esc(t)}</small></div>`;
  el.querySelector(".ax-sacts").innerHTML = j.id && !j.terminal ? `<button class="btn ghost sm" data-stop type="button">Stop</button>` : "";
  const steps = (j.steps || []).filter((s) => s.kind !== "llm" && s.kind !== "plan");
  const plan = planState(j);
  const thread = el.querySelector(".ax-thread");
  const atBottom = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80;
  thread.innerHTML = `<div class="ax-msg me">${esc(j.goal)}<time>${ago(j.created_at)}</time></div>
    <div class="ax-reply">${glyph(a, "sm")}<div class="ax-rbody">
      ${plan.length ? `<div class="ax-plan"><h4>Plan</h4><ol>${plan.map((x) => `<li class="${x.st}"><i aria-hidden="true"></i>${esc(x.p)}</li>`).join("")}</ol></div>` : ""}
      ${steps.length ? `<ol class="ax-steps">${steps.map((s) => `<li class="${s.kind === "steer" ? "you" : s.ok === false ? "bad" : s.approval ? "warn" : "ok"}"><i aria-hidden="true"></i><span>${esc(stepText(s))}</span>
        ${s.approval && j.status === "waiting_approval" ? `<span class="ax-ap-b"><button class="btn ghost sm" data-no="${s.approval}" type="button">Afvis</button><button class="btn sm" data-ok="${s.approval}" type="button">Godkend</button></span>` : ""}</li>`).join("")}</ol>` : ""}
      ${working(j) ? `<p class="ax-think"><span class="ax-dots" aria-hidden="true"><i></i><i></i><i></i></span>${!j.id ? "Går i gang…" : steps.length ? "Arbejder videre…" : "Læser opgaven og lægger en plan…"}</p>` : ""}
      ${j.result ? `<div class="ax-result">${md(String(j.result))}</div>` : ""}
      ${j.error ? `<p class="ax-err">${esc(j.error)}</p>` : ""}
      ${j.status === "waiting_approval" && !steps.some((s) => s.approval) ? `<p class="ax-note">Agenten venter på dit ja. Se det øverst i Agenter.</p>` : ""}
    </div></div>`;
  if (first || atBottom) thread.scrollTop = thread.scrollHeight;
  thread.querySelectorAll("[data-ok]").forEach((b) => b.onclick = () => decide(+b.dataset.ok, true, b));
  thread.querySelectorAll("[data-no]").forEach((b) => b.onclick = () => decide(+b.dataset.no, false, b));
  const stop = el.querySelector("[data-stop]");
  if (stop) stop.onclick = async () => { stop.disabled = true; try { await jobs.cancel(j.id); toast("Stoppet"); pollSheet(true); } catch (e) { toast(e.message); stop.disabled = false; } };
  // bundfeltet: styr undervejs, eller følg op når den er færdig
  const foot = el.querySelector(".ax-sfoot");
  const mode = working(j) ? "steer" : "follow";
  if (foot.dataset.mode !== mode || first) {
    foot.dataset.mode = mode;
    const failed = ["failed", "review_failed", "timed_out", "cancelled"].includes(j.status);
    foot.innerHTML = `${failed && j.id ? `<button class="btn ghost sm ax-retry" data-retry type="button">Prøv igen</button>` : ""}
      <form class="ax-composer in-sheet"><label class="visually-hidden" for="axSteer">Besked til agenten</label>
      <textarea id="axSteer" name="t" rows="1" enterkeyhint="send" placeholder="${mode === "steer" ? "Ret kursen, fx “kun kunder i Aarhus”" : `Følg op med ${esc(a.name.toLowerCase())}…`}"></textarea>
      <button class="ax-send" type="submit" aria-label="Send">${SEND}</button></form>`;
    const f = foot.querySelector("form"), ta = f.t;
    ta.addEventListener("input", () => grow(ta));
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && matchMedia("(pointer: fine)").matches) { e.preventDefault(); f.requestSubmit(); } });
    f.onsubmit = async (e) => {
      e.preventDefault(); const txt = ta.value.trim(); if (!txt || !sheet) return;
      const cur = sheet.job; ta.value = ""; grow(ta);
      if (working(cur) && cur.id) { try { await jobs.steer(cur.id, txt); toast("Sendt – agenten tager det med i næste trin"); pollSheet(true); } catch (err) { toast(err.message); } return; }
      const ag = agentById(cur.custom_agent_id) || boss();
      command(ag, `Opfølgning på tidligere opgave: "${oneLine(cur.goal, 300)}".${cur.result ? ` Dit svar dengang: ${oneLine(cur.result, 600)}.` : cur.error ? ` Den fejlede: ${oneLine(cur.error, 200)}.` : ""}\n\nNy besked fra mig: ${txt}`);
    };
    const r = foot.querySelector("[data-retry]");
    if (r) r.onclick = async () => { r.disabled = true; try { await jobs.retry(j.id); toast("Prøver igen"); jobs.run(j.id).catch(() => {}); pollSheet(true); } catch (e) { toast(e.message); r.disabled = false; } };
  }
}

// ---------------- agent-panel ----------------
async function openDrawer(id, autoGoal = "") {
  closeDrawer();
  const el = document.createElement("aside");
  el.className = "hq-drawer"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Agent");
  el.innerHTML = `<div class="hq-drawer-bg"></div><div class="hq-drawer-panel"><div class="hq-skel"><div></div><div></div></div></div>`;
  document.body.appendChild(el); drawer = { el, id };
  requestAnimationFrame(() => el.classList.add("open"));
  el.querySelector(".hq-drawer-bg").onclick = closeDrawer;
  document.addEventListener("keydown", escClose);
  try { drawPanel(await api(`/api/company/agents/${id}`), autoGoal); }
  catch (e) { el.querySelector(".hq-drawer-panel").innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; }
}
function escClose(e) { if (e.key === "Escape") closeDrawer(); }
function closeDrawer() {
  if (!drawer) return;
  document.removeEventListener("keydown", escClose);
  const el = drawer.el; el.classList.remove("open"); setTimeout(() => el.remove(), 220); drawer = null;
}

function drawPanel(a, autoGoal) {
  if (!drawer) return;
  const panel = drawer.el.querySelector(".hq-drawer-panel");
  panel.innerHTML = `<header class="hq-dhead">${glyph(a, "lg")}<div><h3>${esc(a.name)}</h3><small class="muted">${esc(BY_KEY[a.department]?.desc || a.role || "")}</small></div>
      <button class="iconbtn" data-close aria-label="Luk">✕</button></header>
    <p class="hq-goal">${esc(a.goal || "")}</p>
    <form class="ax-composer in-panel" id="hqAsk"><label class="visually-hidden" for="hqAskIn">Opgave</label><textarea id="hqAskIn" name="g" rows="2" placeholder="Hvad skal ${esc(a.name.toLowerCase())} gøre?">${esc(autoGoal)}</textarea>
      <button class="ax-send" type="submit" aria-label="Send opgave">${SEND}</button></form>
    <section><h4>Hvor meget må ${esc(a.name.toLowerCase())} selv?</h4>
      <div class="segment sm hq-au" role="radiogroup">${Object.entries(AUTONOMY).map(([k, [n, d]]) => `<button data-au2="${k}" role="radio" aria-checked="${a.autonomy === k}" class="${a.autonomy === k ? "on" : ""}" title="${esc(d)}" type="button">${n}</button>`).join("")}</div>
      <p class="muted hq-small">${esc(AUTONOMY[a.autonomy]?.[1] || "")}.${a.proactive ? " Vågner selv, når der sker noget i dens område." : ""}${a.mode === "best" ? " Bruger den stærkeste model." : ""}</p></section>
    <section><h4>Seneste opgaver</h4>${a.jobs.length ? `<ul class="ax-tasks">${a.jobs.map((j) => taskRow({ custom_agent_id: a.id, ...j })).join("")}</ul>` : `<p class="muted">Ingen opgaver endnu.</p>`}</section>
    ${a.board.length ? `<section><h4>Har skrevet på tavlen</h4><ul class="hq-board">${a.board.map(boardItem).join("")}</ul></section>` : ""}`;
  panel.querySelector("[data-close]").onclick = closeDrawer;
  panel.querySelectorAll("[data-task]").forEach((b) => b.onclick = () => { const j = a.jobs.find((x) => x.id === +b.dataset.task); closeDrawer(); openTask(+b.dataset.task, j ? { custom_agent_id: a.id, ...j } : null); });
  panel.querySelectorAll("[data-au2]").forEach((b) => b.onclick = async () => {
    const next = b.dataset.au2; if (next === a.autonomy) return;
    if (next === "auto" && !confirm(`Må ${a.name} selv sende mails og SMS?\n\n${AUTONOMY.auto[1]}.`)) return;
    try {
      const full = (await customAgents.list()).find((x) => x.id === a.id);
      await customAgents.update(a.id, { ...full, autonomy: next, reports_to: full.reports_to ?? null });
      a.autonomy = next; drawPanel(a, ""); toast(`${a.name}: ${AUTONOMY[next][0]}`); refresh();
    } catch (e) { toast(e.message); }
  });
  const form = panel.querySelector("#hqAsk");
  form.onsubmit = (e) => { e.preventDefault(); const g = form.g.value.trim(); if (g) command(agentById(a.id) || a, g); };
  if (autoGoal) command(agentById(a.id) || a, autoGoal); else if (matchMedia("(pointer: fine)").matches) form.g.focus();
}
