// Værktøjerne JARVIS-managerens agenter må bruge. Hvert værktøj er rigtigt – det kalder appens egne
// beregnere, CAD-pipeline, åbne danske registre eller skriver i appens data. Intet simuleres:
// værktøjer der kræver serveren (video-rendering, isoleret browser) siger det ærligt i stedet for at lade som om.
//
// Felter: name, agents (hvem må bruge det), description, params (navn → forklaring), risk (se manager.RISK),
// taints (output stammer fra internettet og behandles som ubetroet), run(args, ctx).
import { emailProblem, isValidEmail, normalizeEmail } from "./email-kit.js";
import { RISK } from "./manager.js";
import { inProject, save, state, uid, saveProject } from "./core.js";
import { uValue, stairs, wallMaterials, roof, daylight, ventilation, BR18_U, CO2_LIMITS } from "./calc.js";
import { wikipedia, cvr, dawa, weather } from "./research.js";
import { estimate, validateModel } from "./cad.js";

const S = (v, n = 200) => String(v ?? "").trim().slice(0, n);
const num = (v, name) => { const x = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v); if (!Number.isFinite(x)) throw new Error(`${name} skal være et tal`); return x; };
const B = () => (state.business ||= { customers: [], employees: [], jobs: [], invoices: [] });
const fold = (s) => S(s, 200).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
const invTotal = (inv) => { const net = (inv.linjer || []).reduce((a, l) => a + (+l.antal || 0) * (+l.pris || 0), 0); return { net, moms: net * 0.25, total: net * 1.25 }; };

function findCustomer(ref) {
  const b = B(); const q = fold(ref);
  if (!q) return null;
  return b.customers.find((c) => c.id === ref) || b.customers.find((c) => fold(c.navn) === q) || b.customers.find((c) => fold(c.navn).includes(q)) || null;
}
function findEmployee(ref) {
  const b = B(); const q = fold(ref);
  if (!q) return null;
  return b.employees.find((e) => e.id === ref) || b.employees.find((e) => fold(e.navn) === q) || b.employees.find((e) => fold(e.navn).includes(q)) || null;
}
const isoDate = (v) => {
  const s = S(v, 40); if (!s) return new Date().toISOString().slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); // kun entydigt format – "10/12" kan betyde to forskellige datoer
  if (!m) throw new Error("dato skal være ÅÅÅÅ-MM-DD (fx 2026-12-10)");
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCMonth() !== +m[2] - 1) throw new Error("datoen findes ikke");
  return d.toISOString().slice(0, 10);
};

// ---------------- SVG-rensning (billed-agenten) ----------------
/** Fjerner alt aktivt indhold fra en SVG: scripts, event-handlere, foreignObject, eksterne referencer. */
export function sanitizeSVG(svg) {
  let s = String(svg || "").trim();
  const start = s.search(/<svg[\s>]/i), end = s.toLowerCase().lastIndexOf("</svg>");
  if (start < 0 || end < 0) throw new Error("svg skal være et komplet <svg>…</svg>-element");
  s = s.slice(start, end + 6);
  if (s.length > 200_000) throw new Error("SVG'en er for stor (maks 200 KB)");
  s = s.replace(/<script[\s\S]*?<\/script\s*>/gi, "").replace(/<script[^>]*\/?>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|xlink:href)\s*=\s*("|')\s*(javascript:|data:text\/html|https?:)[^"']*\2/gi, "")
    .replace(/<\?xml[^>]*>/gi, "").replace(/<!DOCTYPE[^>]*>/gi, "");
  if (!/xmlns=/.test(s.slice(0, 300))) s = s.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}

// ---------------- Kodeprojekter (udvikler-agenten) ----------------
export function validateFiles(files) {
  if (!files || typeof files !== "object" || Array.isArray(files)) throw new Error('files skal være et objekt {"sti": "indhold"}');
  const entries = Object.entries(files);
  if (!entries.length) throw new Error("ingen filer");
  if (entries.length > 25) throw new Error("for mange filer (maks 25)");
  let total = 0;
  const out = {};
  for (const [p, c] of entries) {
    const path = String(p).replace(/\\/g, "/").replace(/^\.?\//, "");
    if (!/^[\w.\-/ ]{1,120}$/.test(path) || path.split("/").some((seg) => seg === ".." || seg === "")) throw new Error(`ugyldig filsti: ${p}`);
    const content = typeof c === "string" ? c : JSON.stringify(c, null, 2);
    total += content.length;
    out[path] = content;
  }
  if (total > 400_000) throw new Error("projektet er for stort (maks 400 KB tekst)");
  return out;
}

// ---------------- Definitioner ----------------
const ALL = ["research", "business", "cad", "developer", "image", "video", "browser", "writer"];

/** Server-agenter, manageren må give et trin videre til (serveren tjekker selv, om agenten er slået til). */
export const SERVER_AGENTS = ["research", "finance", "marketing", "business", "document", "planning", "assistant"];
export const SERVER_WAIT_MS = 4.5 * 60 * 1000;       // så længe venter et trin på serveren; opgaven kører videre bagefter

/** Forbindelsen til serverens opgave-motor. Hentes først, når den skal bruges (og kan erstattes i tests). */
async function defaultServer() {
  const A = await import("./account.js");
  return { connected: () => A.isConnected(), create: (goal, agent) => A.jobs.create(goal, agent, false), run: (id) => A.jobs.run(id),
    get: (id) => A.jobs.get(id), cancel: (id) => A.jobs.cancel(id), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
}

export function createTools({ buildProject, backendUrl = () => state.settings.backendUrl, server = null, serverConnected = null } = {}) {
  const T = [];
  const add = (name, agents, risk, description, params, run, extra = {}) => T.push({ name, agents, risk, description, params, run, ...extra });

  // ---- Research (åbne kilder; output er ubetroet) ----
  add("wikipedia_search", ["research", "writer"], RISK.READ, "Søg i Wikipedia (dansk, ellers engelsk) og få uddrag med links.", { query: "søgetekst" },
    async ({ query }) => (await wikipedia(S(query, 200))).slice(0, 4).map((p) => ({ title: p.title, text: p.text.slice(0, 900), url: p.url })), { taints: true });
  add("cvr_lookup", ["research", "business"], RISK.READ, "Slå en dansk virksomhed op i CVR (navn eller 8-cifret CVR-nummer).", { query: "navn eller CVR-nr." },
    async ({ query }) => cvr(S(query, 120)), { taints: true });
  add("address_lookup", ["research", "cad", "business"], RISK.READ, "Find danske adresser (DAWA) med postnr, kommune og koordinater.", { query: "adresse" },
    async ({ query }) => (await dawa(S(query, 200))).slice(0, 5), { taints: true });
  add("weather_forecast", ["research", "cad", "business"], RISK.READ, "Vejrudsigt 4 dage for en position (fx fra address_lookup).", { lat: "breddegrad", lon: "længdegrad" },
    async ({ lat, lon }) => { const w = await weather(num(lat, "lat"), num(lon, "lon")); return { nu: w.current, dage: w.daily }; }, { taints: true });

  // ---- Server-agenter: giv et trin videre til opgave-motoren på serveren (overlever at appen lukkes; ses på siden Live) ----
  if (serverConnected ? serverConnected() : !!backendUrl()) {
    add("server_task", ["server"], RISK.WRITE_LOCAL, `Giv en opgave til en agent på Jarvis-serveren og få resultatet tilbage. agent er en af: ${SERVER_AGENTS.join(", ")}.`,
      { agent: SERVER_AGENTS.join(" | "), opgave: "klar, selvstændig opgavebeskrivelse med alle detaljer" },
      async ({ agent, opgave }, ctx) => {
        const who = S(agent, 40).toLowerCase(), goal = S(opgave, 6000);
        if (!SERVER_AGENTS.includes(who)) throw new Error(`agent skal være en af: ${SERVER_AGENTS.join(", ")}`);
        if (goal.length < 10) throw new Error("opgave mangler eller er for kort");
        const srv = server || await defaultServer();
        if (!srv.connected()) throw new Error("Du er ikke logget ind på Jarvis-serveren, så opgaven kan ikke gives videre.");
        const job = await srv.create(goal, who);
        srv.run(job.id).catch(() => {});                          // kører på serveren; vi følger den med forespørgsler
        const t0 = Date.now(); let j = job;
        while (Date.now() - t0 < SERVER_WAIT_MS) {
          await srv.sleep(2500);
          if (ctx?.isCancelled?.()) { await srv.cancel(job.id).catch(() => {}); return { job_id: job.id, status: "stoppet", note: "Opgaven på serveren blev stoppet sammen med planen." }; }
          try { j = await srv.get(job.id); } catch { continue; }  // et enkelt mistet svar vælter ikke trinnet
          if (j.terminal || j.status === "waiting_approval") break;
        }
        if (j.status === "succeeded") return { job_id: job.id, agent: who, status: "færdig", resultat: S(j.result, 5000) };
        if (j.status === "waiting_approval") return { job_id: job.id, agent: who, status: "venter på brugerens godkendelse", note: "Agenten vil gøre noget, der kræver brugerens ja. Det godkendes under Agenter; opgaven fortsætter derefter på serveren." };
        if (j.terminal) throw new Error(`Server-agenten (${who}) kunne ikke løse opgaven: ${S(j.error, 300) || j.status}`);
        return { job_id: job.id, agent: who, status: "arbejder stadig", note: "Opgaven er ikke færdig endnu. Den kører videre på serveren og kan følges på siden Live." };
      }, { taints: true });
  }

  // ---- Fælles: opgaver, hukommelse, viden ----
  add("task_create", ALL, RISK.WRITE_LOCAL, "Opret en opgave/påmindelse.", { title: "titel", due: "valgfri ISO-dato/tid" }, async ({ title, due }) => {
    const t = { id: uid(), title: S(title) || "Opgave", due: due ? new Date(due).toISOString() : null, priority: 2, done: false, createdAt: Date.now(), ...inProject() };
    if (due && isNaN(new Date(due))) throw new Error("due skal være en gyldig dato");
    state.tasks.unshift(t); save("tasks"); return { oprettet: t.title, forfalder: t.due };
  });
  add("memory_save", ALL, RISK.WRITE_LOCAL, "Gem en varig oplysning om brugeren.", { content: "kort sætning" }, async ({ content }) => {
    const c = S(content, 500); if (!c) throw new Error("content mangler");
    state.memories.unshift({ id: uid(), content: c, importance: 0.7, createdAt: Date.now() }); save("memories"); return { gemt: c };
  });
  add("knowledge_save", ALL, RISK.WRITE_LOCAL, "Gem viden i vidensbasen.", { title: "titel", text: "indhold" }, async ({ title, text }) => {
    if (!S(text)) throw new Error("text mangler");
    state.knowledge.unshift({ id: uid(), kind: "fact", title: S(title) || "Viden", text: S(text, 8000), category: "Egen viden", source: "JARVIS-manager", createdAt: Date.now() });
    save("knowledge"); return { gemt: S(title) || "Viden" };
  });

  // ---- Virksomhed (Success Cleaning) ----
  add("business_overview", ["business", "writer"], RISK.READ, "Overblik: kunder, medarbejdere, åbne opgaver, fakturaer og udestående.", {}, async () => {
    const b = B();
    const unpaid = b.invoices.filter((i) => i.status !== "betalt");
    return {
      kunder: b.customers.slice(0, 50).map((c) => ({ id: c.id, navn: c.navn })),
      medarbejdere: b.employees.slice(0, 50).map((e) => ({ id: e.id, navn: e.navn, rolle: e.rolle })),
      åbneOpgaver: b.jobs.filter((j) => j.status !== "faktureret").slice(0, 30).map((j) => ({ dato: j.dato, beskrivelse: j.beskrivelse, kunde: b.customers.find((c) => c.id === j.kunde)?.navn, status: j.status, timer: j.timer })),
      fakturaer: b.invoices.slice(0, 30).map((i) => ({ nr: i.nr, kunde: b.customers.find((c) => c.id === i.kunde)?.navn, status: i.status, totalInklMoms: Math.round(invTotal(i).total) })),
      udeståendeInklMoms: Math.round(unpaid.reduce((s, i) => s + invTotal(i).total, 0)),
    };
  });
  // Forretningsmotoren: koden regner, agenten læser kun
  add("business_budget", ["business"], RISK.READ, "Regn et budget (omsætning, resultat, likviditet, break-even, scenarier). Brug den til ALLE forretningstal.", { antagelser: '{"model":"abonnement|engangs","pris":0,"nye_kunder_md":0,"vaekst_pct_md":0,"churn_pct_md":0,"vareforbrug_pct":0,"cac":0,"marketing_fast_md":0,"loen_md":0,"faste_md":0,"startinvestering":0,"egenkapital":0}', maaneder: "12, 36 eller 60" },
    async ({ antagelser, maaneder }) => { const R = await import("./biz-regn.js"), a = typeof antagelser === "string" ? JSON.parse(antagelser) : antagelser; if (!a || R.laesTal(a.pris) == null) throw new Error("antagelser skal mindst have en pris"); const m = R.PERIODER.includes(+maaneder) ? +maaneder : 36, x = R.rens(a, { nul: true }); return { ...R.stempel({ maaneder: m, antagelser: x }), resultat: R.regn(x, { maaneder: m }).resume, scenarier: R.scenarier(x, { maaneder: m }).map((s) => ({ navn: s.navn, resultat: s.resultat, kapitalbehov: s.kapitalbehov })) }; });
  add("business_projects", ["business", "writer"], RISK.READ, "Læs forretningsprojekterne: status, økonomi, beslutninger og fund.", { navn: "valgfrit projektnavn" },
    async ({ navn }) => { const P = await import("./biz-projekt.js"), l = (state.biz || []).filter((x) => x?.slags === "projekt"); if (navn) { const p = P.findProjekt(l, S(navn, 90)); if (!p) throw new Error("projektet findes ikke"); return P.resume(p, 3500); } return l.slice(0, 15).map((p) => ({ navn: p.navn, status: P.STATUS[p.status], trin: `${P.fremdrift(p)}/9` })); });
  add("customer_create", ["business"], RISK.WRITE_LOCAL, "Opret en kunde.", { navn: "navn", kontakt: "valgfri", tlf: "valgfri", email: "valgfri", adresse: "valgfri" }, async (a) => {
    const navn = S(a.navn, 120); if (!navn) throw new Error("navn mangler");
    const dup = findCustomer(navn); if (dup && fold(dup.navn) === fold(navn)) return { findesAllerede: true, id: dup.id, navn: dup.navn };
    if (a.email && !isValidEmail(normalizeEmail(S(a.email)))) throw new Error(`email er ugyldig: ${emailProblem(S(a.email))}`);
    const c = { id: uid(), navn, kontakt: S(a.kontakt, 120), tlf: S(a.tlf, 40), email: a.email ? normalizeEmail(S(a.email, 120)) : "", adresse: S(a.adresse, 200) };
    B().customers.unshift(c); save("business"); return { oprettet: true, id: c.id, navn };
  });
  add("job_create", ["business"], RISK.WRITE_LOCAL, "Planlæg en opgave/vagt hos en kunde.", { kunde: "kundenavn eller id", dato: "ÅÅÅÅ-MM-DD", timer: "antal timer", beskrivelse: "hvad skal laves", medarbejder: "valgfri navn" }, async (a) => {
    const c = findCustomer(a.kunde); if (!c) throw new Error(`kunden "${S(a.kunde, 60)}" findes ikke – opret den først`);
    const e = a.medarbejder ? findEmployee(a.medarbejder) : null;
    if (a.medarbejder && !e) throw new Error(`medarbejderen "${S(a.medarbejder, 60)}" findes ikke`);
    const j = { id: uid(), dato: isoDate(a.dato), kunde: c.id, medarbejder: e?.id || "", timer: a.timer == null ? 0 : num(a.timer, "timer"), beskrivelse: S(a.beskrivelse, 300), status: "planlagt" };
    B().jobs.unshift(j); save("business"); return { oprettet: true, dato: j.dato, kunde: c.navn, medarbejder: e?.navn || null, timer: j.timer };
  });
  add("invoice_draft_create", ["business"], RISK.WRITE_LOCAL, "Opret en fakturaKLADDE (sendes ikke). Priser ekskl. moms.", { kunde: "kundenavn eller id", linjer: '[{"tekst":"…","antal":1,"pris":0}]' }, async (a) => {
    const c = findCustomer(a.kunde); if (!c) throw new Error(`kunden "${S(a.kunde, 60)}" findes ikke – opret den først`);
    if (!Array.isArray(a.linjer) || !a.linjer.length) throw new Error("linjer skal være en ikke-tom liste");
    const linjer = a.linjer.slice(0, 40).map((l) => ({ tekst: S(l.tekst, 200), antal: num(l.antal ?? 1, "antal"), pris: num(l.pris, "pris") })).filter((l) => l.tekst);
    if (!linjer.length) throw new Error("alle linjer mangler tekst");
    const b = B(); const nr = Math.max(1000, ...b.invoices.map((i) => +i.nr || 0)) + 1;
    const inv = { id: uid(), nr, kunde: c.id, dato: new Date().toISOString().slice(0, 10), linjer, status: "kladde" };
    b.invoices.unshift(inv); save("business");
    const t = invTotal(inv); return { kladde: true, nr, kunde: c.navn, netto: Math.round(t.net), moms: Math.round(t.moms), totalInklMoms: Math.round(t.total) };
  });
  add("invoice_set_status", ["business"], RISK.MODIFY, "Skift status på en faktura (kladde/sendt/betalt). Sender ikke selv noget.", { nr: "fakturanummer", status: "kladde | sendt | betalt" }, async (a) => {
    const st = S(a.status, 10); if (!["kladde", "sendt", "betalt"].includes(st)) throw new Error("status skal være kladde, sendt eller betalt");
    const inv = B().invoices.find((i) => String(i.nr) === String(a.nr)); if (!inv) throw new Error(`faktura ${S(a.nr, 12)} findes ikke`);
    const før = inv.status; inv.status = st; save("business"); return { nr: inv.nr, før, nu: st };
  });

  // ---- CAD & ingeniørberegninger (deterministiske) ----
  add("calc_u_value", ["cad"], RISK.READ, "U-værdi for en konstruktion (BR18). type: vaeg|tag|gulv.", { lag: '[{"navn":"…","d_mm":0,"lambda":0,"traeandel":0}]', type: "vaeg | tag | gulv" }, async ({ lag, type = "vaeg" }) => {
    if (!Array.isArray(lag) || !lag.length) throw new Error("lag skal være en liste med mindst ét lag");
    const r = uValue(lag.map((l) => ({ navn: S(l.navn, 60), d_mm: num(l.d_mm, "d_mm"), lambda: num(l.lambda, "lambda"), traeandel: l.traeandel == null ? 0 : num(l.traeandel, "traeandel") })), S(type, 10));
    return { ...r, krav: BR18_U };
  });
  add("calc_stairs", ["cad"], RISK.READ, "Trappeberegning (stigning, grund, antal trin) ud fra etagehøjde.", { etagehoejde_mm: "mm" }, async ({ etagehoejde_mm }) => {
    const h = num(etagehoejde_mm, "etagehoejde_mm"); if (h < 500 || h > 6000) throw new Error("etagehoejde_mm skal være mellem 500 og 6000"); return stairs(h);
  });
  add("calc_wall_materials", ["cad"], RISK.READ, "Materialer til en let skillevæg (stolper, skinner, plader, skruer).", { laengde_m: "m", hoejde_m: "m", cc_mm: "valgfri, standard 600" }, async (a) =>
    wallMaterials({ laengde_m: num(a.laengde_m, "laengde_m"), hoejde_m: num(a.hoejde_m, "hoejde_m"), ...(a.cc_mm ? { cc_mm: num(a.cc_mm, "cc_mm") } : {}) }));
  add("calc_roof", ["cad"], RISK.READ, "Tagberegning (areal, spær, lægter) for saddeltag.", { laengde_m: "m", bredde_m: "m", haeldning_grader: "grader" }, async (a) =>
    roof({ laengde_m: num(a.laengde_m, "laengde_m"), bredde_m: num(a.bredde_m, "bredde_m"), haeldning_grader: num(a.haeldning_grader, "haeldning_grader") }));
  add("calc_daylight", ["cad"], RISK.READ, "Dagslys efter 10%-reglen.", { gulvareal_m2: "m²", glasareal_m2: "m²" }, async (a) => daylight(num(a.gulvareal_m2, "gulvareal_m2"), num(a.glasareal_m2, "glasareal_m2")));
  add("calc_ventilation", ["cad"], RISK.READ, "Ventilationskrav for en bolig (BR18).", { areal_m2: "m²", koekkener: "antal", badWc: "antal" }, async (a) =>
    ventilation({ areal_m2: num(a.areal_m2, "areal_m2"), koekkener: a.koekkener == null ? 1 : num(a.koekkener, "koekkener"), badWc: a.badWc == null ? 1 : num(a.badWc, "badWc") }));
  add("co2_limits", ["cad", "research"], RISK.READ, "BR18's CO₂-grænseværdier for nybyggeri.", {}, async () => CO2_LIMITS);
  add("cad_current_model", ["cad"], RISK.READ, "Mængder og kvalitetstjek for den tegning der er åben i Tegning.", {}, async () => {
    const m = state.settings.cadModel; if (!m?.walls?.length) throw new Error("der er ingen tegning åben endnu");
    return { mængder: estimate(m), tjek: validateModel(m) };
  });
  if (buildProject) add("cad_build_project", ["cad"], RISK.WRITE_LOCAL, "Tegn en komplet bygning (plan, facader, snit, 3D) med mængder og vejledende budget ud fra en beskrivelse. Åbnes i Tegning.", { beskrivelse: "bygning med mål, tag, døre, vinduer" }, async ({ beskrivelse }) => {
    const d = S(beskrivelse, 1200); if (d.length < 8) throw new Error("beskrivelsen er for kort – angiv mål og bygningstype");
    const r = await buildProject(d);
    state.settings.cadModel = r.model; save("settings"); saveProject(r);
    const q = r.quantities || {};
    return { åbnetITegning: true, gulvareal_m2: q.footprintArea, ydervæg_m2: q.extWallArea, tag_m2: q.roofArea, vinduer: q.windows, døre: q.doors,
      kvalitetstjek: r.validation, budgetTotalKr: r.budget?.total ?? null, artifact: { type: "cad", title: d.slice(0, 80) } };
  });

  // ---- Udvikler ----
  add("code_project_list", ["developer"], RISK.READ, "List projekter i kodeværkstedet.", {}, async () => (state.projects || []).filter((p) => p.files).map((p) => ({ id: p.id, navn: p.name, filer: Object.keys(p.files) })));
  add("code_project_create", ["developer"], RISK.WRITE_LOCAL, "Opret et NYT webprojekt i kodeværkstedet med komplette filer.", { name: "projektnavn", files: '{"index.html":"…","style.css":"…"}' }, async ({ name, files }) => {
    const f = validateFiles(files);
    if (!f["index.html"]) throw new Error('projektet skal have en "index.html"');
    const p = { id: uid(), name: S(name, 80) || "Nyt projekt", files: f, versions: [], chat: [], createdAt: Date.now() };
    state.projects.unshift(p); state.settings.currentProject = p.id; save("projects"); save("settings");
    return { oprettet: p.name, filer: Object.keys(f), artifact: { type: "code", projectId: p.id, title: p.name } };
  });
  add("code_file_write", ["developer"], RISK.MODIFY, "Skriv/overskriv én fil i et eksisterende projekt (gemmer en version først).", { project: "navn eller id", path: "filsti", content: "fuldt indhold" }, async (a) => {
    const p = (state.projects || []).find((x) => x.files && (x.id === a.project || fold(x.name) === fold(a.project)));
    if (!p) throw new Error(`projektet "${S(a.project, 60)}" findes ikke`);
    const f = validateFiles({ [a.path]: a.content }); const [path] = Object.keys(f);
    p.versions = [{ ts: Date.now(), files: { ...p.files }, note: "før JARVIS-ændring" }, ...(p.versions || [])].slice(0, 20);
    p.files[path] = f[path]; save("projects");
    return { projekt: p.name, fil: path, bytes: f[path].length };
  });

  // ---- Billeder ----
  add("image_photo_create", ["image"], RISK.WRITE_LOCAL, "Lav et fotorealistisk billede gratis (FLUX/SDXL). prompt = detaljeret ENGELSK fotobeskrivelse (motiv, sted, lys, kamera/objektiv).", { prompt: "engelsk fotobeskrivelse", format: "1:1|4:5|3:2|16:9|9:16" }, async ({ prompt, format }) => {
    const G = await import("./imagegen.js"), { saveImage } = await import("./gallery.js");
    const r = await G.makeImage(S(prompt, 1500), { aspect: G.ASPECTS[format] ? format : "1:1" });
    const gal = await saveImage(r.image, { prompt, source: r.source });
    return { gemt: "Billede", kilde: r.source, artifact: { type: "photo", title: S(prompt, 80), gal } };
  });
  add("image_svg_create", ["image"], RISK.WRITE_LOCAL, "Gem en færdig illustration som SVG (vises og kan hentes). Skriv hele SVG-koden selv, med viewBox.", { title: "titel", svg: "<svg viewBox=…>…</svg>" }, async ({ title, svg }) => {
    const clean = sanitizeSVG(svg);
    return { gemt: S(title, 80) || "Illustration", bytes: clean.length, artifact: { type: "svg", title: S(title, 80) || "Illustration", svg: clean } };
  });

  // ---- Video ----
  add("video_storyboard_create", ["video"], RISK.WRITE_LOCAL, "Gem et manuskript/storyboard (scener med tid, billede, tekst, lyd).", { title: "titel", scenes: '[{"sekunder":5,"billede":"…","tekst":"…","lyd":"…"}]' }, async ({ title, scenes }) => {
    if (!Array.isArray(scenes) || !scenes.length) throw new Error("scenes skal være en ikke-tom liste");
    const sc = scenes.slice(0, 60).map((s, i) => ({ nr: i + 1, sekunder: s.sekunder == null ? 5 : num(s.sekunder, "sekunder"), billede: S(s.billede, 400), tekst: S(s.tekst, 400), lyd: S(s.lyd, 200) }));
    const varighed = sc.reduce((a, s) => a + s.sekunder, 0);
    return { gemt: S(title, 80) || "Storyboard", scener: sc.length, varighed_s: varighed, artifact: { type: "storyboard", title: S(title, 80) || "Storyboard", scenes: sc, seconds: varighed } };
  });
  add("video_render", ["video"], RISK.EXTERNAL, "Render en video fra et storyboard (kræver Jarvis-serveren med ffmpeg).", { title: "titel" }, async () => {
    if (!backendUrl()) throw new Error("Video-rendering kræver Jarvis-serveren (backend med ffmpeg), og den er ikke tilsluttet. Storyboardet er gemt og kan bruges, når serveren kører.");
    throw new Error("Video-rendering er ikke aktiveret på den tilsluttede server endnu.");
  });

  // ---- Browser (isoleret, via serveren) ----
  add("browser_read", ["browser", "research"], RISK.READ, "Hent og læs teksten på en hjemmeside i en isoleret browser (kræver Jarvis-serveren).", { url: "https://…" }, async ({ url }) => serverTool("browser_read", { url: httpsUrl(url) }), { taints: true });
  add("browser_act", ["browser"], RISK.EXTERNAL, "Udfør handlinger på en hjemmeside (klik/udfyld/indsend) i en isoleret browser (kræver Jarvis-serveren).", { url: "https://…", steps: '[{"action":"click|fill|submit","selector":"…","value":"…"}]' }, async ({ url, steps }) => serverTool("browser_act", { url: httpsUrl(url), steps }), { taints: true });

  async function serverTool(name, args) {
    const base = backendUrl();
    if (!base) throw new Error("Dette kræver Jarvis-serveren (isoleret browser), og den er ikke tilsluttet. Tilslut den under Indstillinger.");
    const r = await fetch(String(base).replace(/\/+$/, "") + "/api/tools/run", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tool: name, args }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.detail || d.error || `serveren svarede ${r.status}`);
    return d.result ?? d;
  }
  return T;
}

function httpsUrl(u) {
  let url; try { url = new URL(String(u)); } catch { throw new Error("url er ugyldig"); }
  if (url.protocol !== "https:") throw new Error("kun https-adresser er tilladt");
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[?::1\]?)/i.test(url.hostname)) throw new Error("interne adresser er ikke tilladt");
  return url.toString();
}
