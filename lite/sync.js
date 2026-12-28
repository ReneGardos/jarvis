import { combineInvest, syncDoc as investDoc } from "./invest.js";
// Synkronisering mellem enheder via Jarvis-serveren.
//
// Tre-vejs-fletning pr. element: vi husker et "fingeraftryk" af hvert element ved sidste synkronisering (basis).
// Så kan vi skelne "slettet her" fra "nyt derovre" og "ændret begge steder" – i stedet for at lade sidste skrivning
// vinde blindt. Samtaler flettes som forening af beskeder, så ingen besked går tabt. Store vedhæftninger
// (billeder som data-URL) bliver på enheden og sendes ikke til serveren.

const harVaerdi = (v) => v != null && v !== "" && v !== 0 && !(typeof v === "object" && !Object.keys(v).length);
/** Samling med ét fast dokument (profil, investering …): flet felt for felt, så en tom enhed ALDRIG overskriver det, der er gemt.
 *  foerst = den side, der vinder, når begge har skrevet noget i feltet. Ren funktion. */
export function combineDoc(foerst = {}, anden = {}) {
  const out = { ...anden, ...foerst };
  for (const k of Object.keys(out)) if (!harVaerdi(foerst[k]) && harVaerdi(anden[k])) out[k] = anden[k];
  return out;
}

/** Fjernede firmaer fra begge enheder lægges sammen, så et firma, du har fjernet ét sted, ikke dukker op igen. */
export const combineLeadprofil = (a = {}, b = {}) => ({ ...combineDoc(a, b), afvist: [...new Set([...(a.afvist || []), ...(b.afvist || [])])].slice(-1000) });

// Webstudie-projekter: versioner bliver på enheden (20 fulde kopier fylder for meget), og store billeder sendes ikke.
// "mangler" fortæller de andre enheder, hvilke billeder der findes et andet sted – så de aldrig forsvinder i stilhed.
const stor = (v) => typeof v === "string" && v.length > 20000 && v.startsWith("data:");
export function slimProject(p) {
  if (!p?.files) return p;
  const { checkpoints, redo, mangler, ...rest } = p, lack = new Set((mangler || []).filter((k) => p.files[k] == null));
  const uden = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => (stor(v) ? (o === p.files && lack.add(k), false) : true)));
  rest.files = uden(p.files); if (p.published) rest.published = uden(p.published);
  if (lack.size) rest.mangler = [...lack].sort();
  return rest;
}
export function fullProject(p, local) {
  if (!p?.files || !local?.files) return p;
  const out = { ...p, files: { ...p.files } };
  for (const k of ["checkpoints", "redo"]) if (local[k]) out[k] = local[k];
  if (p.published) { out.published = { ...p.published }; for (const [k, v] of Object.entries(local.published || {})) if (stor(v)) out.published[k] ??= v; }
  const rest = []; for (const k of p.mangler || []) { if (out.files[k] != null) continue; if (local.files[k] != null) out.files[k] = local.files[k]; else rest.push(k); }
  delete out.mangler; if (rest.length) out.mangler = rest;
  return out;
}

/** Samlinger der synkroniseres. Lokale indstillinger, lokale brugerprofiler (PIN-koder) og cache følger ikke med. */
export const COLLECTIONS = {
  tasks: { get: (s) => s.tasks, set: (s, v) => { s.tasks = v; }, key: "tasks" },
  conversations: { get: (s) => s.conversations, set: (s, v) => { s.conversations = v; }, key: "conversations", kind: "conversation" },
  memories: { get: (s) => s.memories, set: (s, v) => { s.memories = v; }, key: "memories" },
  knowledge: { get: (s) => (s.knowledge || []).filter((k) => k.kind !== "seed"),
    set: (s, v) => { s.knowledge = [...(s.knowledge || []).filter((k) => k.kind === "seed"), ...v]; }, key: "knowledge" },
  projects: { get: (s) => (s.projects || []).map(slimProject), set: (s, v) => { const h = new Map((s.projects || []).map((p) => [p?.id, p])); s.projects = v.map((p) => fullProject(p, h.get(p?.id))); }, key: "projects" },
  folders: { get: (s) => s.folders, set: (s, v) => { s.folders = v; }, key: "folders" },
  cadProjects: { get: (s) => s.cadProjects, set: (s, v) => { s.cadProjects = v; }, key: "cadProjects" },
  runs: { get: (s) => s.runs, set: (s, v) => { s.runs = v; }, key: "runs" },
  meetings: { get: (s) => s.meetings, set: (s, v) => { s.meetings = v; }, key: "meetings" },
  bills: { get: (s) => s.bills, set: (s, v) => { s.bills = v; }, key: "bills" },
  cases: { get: (s) => s.cases, set: (s, v) => { s.cases = v; }, key: "cases" },
  ansog: { get: (s) => s.ansog, set: (s, v) => { s.ansog = v; }, key: "ansog" },
  // CV-PDF'en til ansøgninger – så jobagenten på serveren kan vedhæfte den, også når appen er lukket
  ansogfiler: { get: (s) => (s.ansogFiles?.cvPdf ? [{ id: "cv", cvPdf: s.ansogFiles.cvPdf, cvName: s.ansogFiles.cvName || "" }] : []),
    set: (s, v) => { const f = v.find((x) => x.id === "cv"); s.ansogFiles = f ? { cvPdf: f.cvPdf || "", cvName: f.cvName || "" } : { cvPdf: "", cvName: "" }; }, key: "ansogFiles" },
  labBib: { get: (s) => s.labBib || [], set: (s, v) => { s.labBib = v; }, key: "labBib" },
  labLaert: { get: (s) => s.labLaert || [], set: (s, v) => { s.labLaert = v; }, key: "labLaert" },
  lab: { get: (s) => s.lab || [], set: (s, v) => { s.lab = v; }, key: "lab" },
  biz: { get: (s) => s.biz || [], set: (s, v) => { s.biz = v; }, key: "biz" },
  health: { get: (s) => s.health || [], set: (s, v) => { s.health = Array.isArray(v) ? v : []; }, key: "health" },
  udsnit: { get: (s) => s.udsnit || [], set: (s, v) => { s.udsnit = v; }, key: "udsnit" },
  byggesager: { get: (s) => s.byggesager || [], set: (s, v) => { s.byggesager = v; }, key: "byggesager" },
  boligcases: { get: (s) => s.boligcases || [], set: (s, v) => { s.boligcases = v; }, key: "boligcases" },
  estates: { get: (s) => s.estates, set: (s, v) => { s.estates = v; }, key: "estates" },
  "business.customers": { get: (s) => s.business?.customers, set: (s, v) => { s.business.customers = v; }, key: "business" },
  "business.employees": { get: (s) => s.business?.employees, set: (s, v) => { s.business.employees = v; }, key: "business" },
  "business.jobs": { get: (s) => s.business?.jobs, set: (s, v) => { s.business.jobs = v; }, key: "business" },
  "business.invoices": { get: (s) => s.business?.invoices, set: (s, v) => { s.business.invoices = v; }, key: "business" },
  // Flere firmaer: firmalisten, tilbud og udgifter (posterne har et firma-felt)
  "business.companies": { get: (s) => s.business?.companies, set: (s, v) => { s.business.companies = v; }, key: "business" },
  "business.quotes": { get: (s) => s.business?.quotes, set: (s, v) => { s.business.quotes = v; }, key: "business" },
  "business.expenses": { get: (s) => s.business?.expenses, set: (s, v) => { s.business.expenses = v; }, key: "business" },
  jobsoeg: { get: (s) => (s.settings.jobsoeg ? [{ id: "jobsoeg", ...s.settings.jobsoeg }] : []),
    set: (s, v) => { const p = v.find((x) => x.id === "jobsoeg"); if (p) { const { id, ...rest } = p; s.settings.jobsoeg = rest; } }, key: "settings", combine: combineDoc },
  // Hjem: indkøb, faste pligter og rejser (Stabschef → Hjem). Serveren minder om pligter og rejser
  hjem: { get: (s) => s.settings.hjem || [], set: (s, v) => { s.settings.hjem = Array.isArray(v) ? v : []; }, key: "settings" },
  // Kursalarmer (Trader) – så serveren kan sende en besked, også når appen er lukket
  alerts: { get: (s) => s.settings.trader?.alerts || [], set: (s, v) => { (s.settings.trader ||= {}).alerts = Array.isArray(v) ? v : []; }, key: "settings" },
  // Investering: listen og beholdningen – så serveren kan give besked om store bevægelser, når appen er lukket
  invest: { get: (s) => [investDoc(s.settings)],
    set: (s, v) => { const p = v.find((x) => x.id === "invest"); if (p) { if (Array.isArray(p.watch)) (s.settings.trader ||= {}).watch = p.watch; const i = (s.settings.invest ||= {}); if (Array.isArray(p.holdings)) i.holdings = p.holdings; if (p.graense_aktie) i.graense_aktie = p.graense_aktie; if (p.graense_krypto) i.graense_krypto = p.graense_krypto; if (p.maal) i.maal = p.maal; if (p.maalIndskud != null) i.maalIndskud = p.maalIndskud; if (p.opspar && Object.keys(p.opspar).length) i.opspar = p.opspar; } }, key: "settings", combine: combineInvest },
  // Investering: historik pr. dag (beholdningens værdi og Jarvis' bud) – ét element pr. dag, så to enheder kan lægge sammen
  investhist: { get: (s) => [...(s.settings.invest?.vaerdi || []).map((x) => ({ id: `v:${x.dato}`, ...x })), ...(s.settings.invest?.bud || []).map((x) => ({ id: `b:${x.dato}`, ...x }))],
    set: (s, v) => { const i = (s.settings.invest ||= {}), del = (p) => v.filter((x) => String(x.id).startsWith(p) && x.dato).map(({ id, ...x }) => x).sort((a, b) => (a.dato < b.dato ? -1 : 1)); i.vaerdi = del("v:"); i.bud = del("b:"); }, key: "settings" },
  // Leads og det, du har noteret om opkald – så ringelisten er den samme på telefon, iPad og computer
  leads: { get: (s) => s.settings.leads?.list || [], set: (s, v) => { (s.settings.leads ||= { profil: {} }).list = Array.isArray(v) ? v : []; }, key: "settings" },
  leadprofil: { get: (s) => (s.settings.leads ? [{ id: "leadprofil", ...(s.settings.leads.profil || {}), afvist: s.settings.leads.afvist || [], jagter: s.settings.leads.jagter || [] }] : []),
    set: (s, v) => { const p = v.find((x) => x.id === "leadprofil"); if (p) { const { id, afvist, jagter, ...rest } = p; const l = (s.settings.leads ||= { list: [] }); l.profil = rest; l.afvist = Array.isArray(afvist) ? afvist : []; l.jagter = Array.isArray(jagter) ? jagter : []; } }, key: "settings", combine: combineLeadprofil },
  // Tegninger og 3D-huse (Tegning og Bordet gemmer dem her) – så et hus tegnet på telefonen kan åbnes på iPad'en
  cadDrawings: { get: (s) => s.settings.cadProjects || [], set: (s, v) => { s.settings.cadProjects = Array.isArray(v) ? v : []; }, key: "settings" },
  // 3D-værkstedet: de modeller, der er gemt i samlingen
  print3d: { get: (s) => s.settings.print3d?.lib || [], set: (s, v) => { (s.settings.print3d ||= {}).lib = Array.isArray(v) ? v : []; }, key: "settings" },
  // Bordet: felterne (tegninger, grafer, billeder, tekst) – ligger i enhedens localStorage, så de læses og skrives direkte dér
  bord: { get: () => readBord().panels || [], set: (s, v) => writeBord(v), key: "bord", noSave: true },
  profile: { get: (s) => [{ id: "profile", ...(s.settings.profile || {}) }],
    set: (s, v) => { const p = v.find((x) => x.id === "profile"); if (p) { const { id, ...rest } = p; s.settings.profile = rest; } }, key: "settings", combine: combineDoc },
};

// Bordet (bord-ui.js) gemmer sig selv i localStorage under denne nøgle. Skriver synkroniseringen nye felter,
// får Bordet besked og tegner sig selv om.
const BORD_KEY = "jarvis_bord";
function readBord() { try { return JSON.parse(globalThis.localStorage?.getItem(BORD_KEY) || "null") || {}; } catch { return {}; } }
function writeBord(panels) {
  const b = readBord();
  const next = { ...b, panels: Array.isArray(panels) ? panels : [] };
  const top = Math.max(0, ...next.panels.map((p) => parseInt(String(p.id).slice(1), 10) || 0));
  next.n = Math.max(next.n || 0, top);                       // nye felter her får et højere nummer end dem fra den anden enhed
  if (next.active && !next.panels.some((p) => p.id === next.active)) next.active = next.panels[next.panels.length - 1]?.id || null;
  try { globalThis.localStorage?.setItem(BORD_KEY, JSON.stringify(next)); } catch {}
  try { globalThis.dispatchEvent?.(new Event("jarvis:bord-synced")); } catch {}
}

// ---------------- rene hjælpere (testes i node) ----------------
export function hash(v) {
  const str = typeof v === "string" ? v : JSON.stringify(v, Object.keys(flatKeys(v)).sort());
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + ":" + str.length.toString(36);
}
function flatKeys(v, out = {}) {
  if (v && typeof v === "object") for (const k of Object.keys(v)) { out[k] = 1; flatKeys(v[k], out); }
  return out;
}

const BIG = 20000;
/** Fjerner store data-URL'er (billeder) før afsendelse. Returnerer en kopi. */
export function strip(item) {
  if (!item || typeof item !== "object") return item;
  if (Array.isArray(item)) return item.map(strip);
  const out = {};
  for (const [k, v] of Object.entries(item)) {
    if (typeof v === "string" && v.length > BIG && v.startsWith("data:")) continue;
    out[k] = v && typeof v === "object" ? strip(v) : v;
  }
  return out;
}
/** Sætter lokale store felter (fjernet af strip) tilbage på et element der kom fra serveren. */
export function reattach(remote, local) {
  if (!local || !remote || typeof remote !== "object" || typeof local !== "object") return remote;
  if (Array.isArray(remote)) return remote;
  const out = { ...remote };
  for (const [k, v] of Object.entries(local)) {
    if (!(k in out) && typeof v === "string" && v.length > BIG && v.startsWith("data:")) out[k] = v;
  }
  if (Array.isArray(remote.messages) && Array.isArray(local.messages)) {
    const byKey = new Map(local.messages.map((m) => [msgKey(m), m]));
    out.messages = remote.messages.map((m) => reattach(m, byKey.get(msgKey(m))));
  }
  return out;
}

export const idOf = (x) => (x && x.id != null ? String(x.id) : "h:" + hash(strip(x)));
const stamp = (x) => +(x?.updatedAt || x?.updated || x?.ts || x?.createdAt || 0);
const msgKey = (m) => `${m.ts || 0}|${m.role || ""}|${hash(String(m.content ?? "").slice(0, 2000))}`;

/** Forening af beskeder (samme tidsstempel, rolle og indhold = samme besked), sorteret efter tid. */
export function mergeMessages(a = [], b = []) {
  const seen = new Map();
  for (const m of [...a, ...b]) { const k = msgKey(m); if (!seen.has(k)) seen.set(k, m); }
  return [...seen.values()].sort((x, y) => (x.ts || 0) - (y.ts || 0));
}

/**
 * Tre-vejs-fletning.
 * @param local   elementer på denne enhed
 * @param remote  elementer på serveren
 * @param base    { id: fingeraftryk } fra sidste synkronisering (tom første gang)
 * @param combine  fletter ét dokument felt for felt (foerst, anden) i stedet for at vælge en hel side
 * @param gone     (id) → true, hvis brugeren selv har slettet elementet på DENNE enhed. Gives den, slettes et element kun
 *                 på serveren, når det er slettet med vilje – ikke fordi det af en eller anden grund mangler her
 *                 (lager der ikke kunne gemme, ny installation …). Så kan en samtale aldrig forsvinde fra de andre enheder ved et uheld.
 * @returns { items, base, conflicts }
 */
export function merge3(local = [], remote = [], base = {}, kind, combine, gone) {
  const L = new Map(local.map((x) => [idOf(x), x]));
  const R = new Map(remote.map((x) => [idOf(x), x]));
  const order = [...L.keys(), ...[...R.keys()].filter((k) => !L.has(k))];
  const items = [];
  let conflicts = 0;
  for (const id of order) {
    const l = L.get(id), r = R.get(id), b = base[id];
    const hl = l && hash(strip(l)), hr = r && hash(strip(r));
    let pick;
    if (l && r) {
      if (hl === hr) pick = l;
      else if (b && hl === b) pick = reattach(r, l);          // kun ændret derovre
      else if (b && hr === b) pick = l;                       // kun ændret her
      else {                                                  // ændret begge steder (eller ingen basis)
        conflicts += b ? 1 : 0;
        if (combine) pick = b ? combine(l, r) : combine(r, l);   // første gang på enheden vinder det gemte; ellers det, du lige har rettet her
        else if (kind === "conversation") {
          const newer = stamp(r) > stamp(l) ? reattach(r, l) : l;
          pick = { ...newer, messages: mergeMessages(l.messages, reattach(r, l).messages) };
        } else pick = stamp(r) > stamp(l) ? reattach(r, l) : l;
      }
    } else if (l) {
      if (b && hl === b) continue;                            // slettet på en anden enhed, uændret her → slet
      if (b) conflicts++;                                     // slettet derovre men ændret her → behold
      pick = l;
    } else {
      if (b && hr === b && (!gone || gone(id))) continue;     // slettet her, uændret derovre → forbliv slettet
      if (b) conflicts++;
      pick = r;
    }
    items.push(pick);
  }
  const nb = {};
  for (const x of items) nb[idOf(x)] = hash(strip(x));
  return { items, base: nb, conflicts };
}

// ---------------- slettede samtaler (kun på denne enhed) ----------------
const DEL_KEY = "jarvis_conv_deleted";
const readDel = () => { try { return JSON.parse(localStorage.getItem(DEL_KEY) || "{}") || {}; } catch { return {}; } };
/** Kaldes, når brugeren selv sletter en samtale – så må synkroniseringen også fjerne den fra serveren og de andre enheder. */
export function markConvDeleted(id) {
  const d = readDel(), now = Date.now();
  d[String(id)] = now;
  for (const [k, t] of Object.entries(d)) if (now - t > 90 * 864e5) delete d[k];          // glem efter 90 dage
  try { localStorage.setItem(DEL_KEY, JSON.stringify(d)); } catch {}
}
export function unmarkConvDeleted(id) { const d = readDel(); delete d[String(id)]; try { localStorage.setItem(DEL_KEY, JSON.stringify(d)); } catch {} }
const isDeletedConv = (id) => !!readDel()[String(id)];

// ---------------- motor (browser) ----------------
const SYNC_KEY = "jarvis_sync_meta";
const readMeta = () => { try { return JSON.parse(localStorage.getItem(SYNC_KEY) || "{}"); } catch { return {}; } };
const writeMeta = (m) => { try { localStorage.setItem(SYNC_KEY, JSON.stringify(m)); } catch {} };

export const status = { running: false, last: readMeta().last || null, error: null, conflicts: 0, skipped: [] };
const listeners = new Set();
export const onStatus = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => { try { fn(status); } catch {} });

/**
 * Synkroniserer alle samlinger. deps = { api, state, save, isConnected, userKey } så motoren kan testes.
 * Én samling ad gangen; en 409 betyder at en anden enhed skrev imens → hent igen, flet, prøv igen (maks. 3 gange).
 */
export async function syncAll(deps) {
  const { api, state, save, isConnected, userKey, trusted } = deps;
  if (!isConnected() || status.running) return status;
  status.running = true; status.error = null; status.conflicts = 0; status.skipped = []; emit();
  const meta = readMeta();
  const mine = (meta[userKey] ||= { base: {} });
  // Basis ("hvad var her sidst") ligger i localStorage, dataene i IndexedDB. Forsvinder dataene, eller kan de ikke læses (iOS hænger af og til),
  // ligner det, at brugeren har slettet alt – og så blev alt slettet på serveren. Derfor: samme mærke skal ligge begge steder, og lageret skal
  // være læst uden fejl. Ellers bruges basis ikke: intet slettes, og det gemte hentes ned igen.
  const ok = !trusted || trusted();
  const marks = (state.settings ||= {}).syncMark;
  if (!ok || !mine.mark || marks?.[userKey] !== mine.mark) {
    mine.base = {};
    mine.mark = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    if (ok) state.settings.syncMark = { ...(marks || {}), [userKey]: mine.mark };      // ved læsefejl gemmes mærket ikke, så næste start også er forsigtig
  }
  const nytMaerke = state.settings.syncMark !== marks;
  const touched = new Set(); let igen = false;
  status.errors = {}; status.counts = {};
  try {
    for (const [name, c] of Object.entries(COLLECTIONS)) {
     // Én samling, der fejler, må ikke stoppe resten (før stoppede fx en fejl i opgaverne delingen af samtalerne)
     try {
      const laes = () => (c.get(state) || []).filter(Boolean), uden = (l) => l.filter((x) => !x.temp);   // midlertidige chats synkroniseres aldrig
      let remote = await api(`/api/sync/${name}`);
      for (let attempt = 0; attempt < 3; attempt++) {
        const local = uden(laes());                      // læses her og ikke før hentningen: ellers forsvandt det, man rettede imens
        const m = merge3(local, remote.data || [], mine.base[name] || {}, c.kind, c.combine, c.kind === "conversation" ? isDeletedConv : undefined);
        status.conflicts += m.conflicts;
        const changedRemote = hash(strip(m.items)) !== hash(strip(remote.data || []));
        const foer = hash(strip(local)), changedLocal = hash(strip(m.items)) !== foer;
        let ud = m.items;
        if (changedRemote) {
          const sidst = {}; for (const x of local) sidst[idOf(x)] = hash(strip(x));
          try {
            const r = await api(`/api/sync/${name}`, { method: "PUT", body: { base_rev: remote.rev, data: strip(m.items) } });
            remote = { rev: r.rev, data: m.items };
          } catch (e) {
            if (e.status === 409) { remote = e.body; continue; }
            if (e.status === 413) { status.skipped.push(name); break; }
            throw e;
          }
          // Er der rettet noget her, mens det blev sendt? Så lægges rettelsen oven på det flettede og sendes i næste omgang
          const nu = uden(laes());
          if (hash(strip(nu)) !== foer) { ud = merge3(nu, m.items, sidst, c.kind, c.combine, c.kind === "conversation" ? isDeletedConv : undefined).items; igen = true; }
        }
        if (changedLocal) { c.set(state, [...laes().filter((x) => x.temp), ...ud]); touched.add(c.key); }
        mine.base[name] = m.base;
        status.counts[name] = m.items.length;
        break;
      }
     } catch (e) {
      if (e?.status === 401 || e?.status === 403) throw e;              // logget ud: ingen grund til at prøve resten
      status.errors[name] = e?.message || String(e);
     }
    }
    const errs = Object.entries(status.errors);
    if (errs.length) status.error = `${NAVNE[errs[0][0]] || errs[0][0]}: ${errs[0][1]}`;
    const noSave = new Set(Object.values(COLLECTIONS).filter((c) => c.noSave).map((c) => c.key));
    for (const k of new Set([...touched, ...(nytMaerke ? ["settings"] : [])])) if (!noSave.has(k)) save(k, { fromSync: true });
    status.changed = touched.size > 0;
    status.last = Date.now();
    meta.last = status.last;
    writeMeta(meta);
    status.touched = [...touched];
    if (status.changed) { try { deps.onChanged?.(status); } catch (e) { console.warn("sync-opdatering:", e); } }
  } catch (e) {
    status.error = e.message || String(e);
  } finally {
    status.running = false; emit();
  }
  if (igen) scheduleSync(deps, 1500);
  return status;
}

// ---------------- Gendan fra sikkerhedskopi (serveren gemmer den forrige udgave, når meget forsvinder på én gang) ----------------
export const NAVNE = { health: "Health & Performance", hjem: "Hjem og indkøb", udsnit: "Ting i projekter", lab: "Jarvis Labs", biz: "Forretningsprojekter", labBib: "Labs-bibliotek", labLaert: "Det, Labs har lært", tasks: "Opgaver", conversations: "Samtaler", cadDrawings: "Tegninger og huse", print3d: "3D-modeller", bord: "Bordet", memories: "Minder", knowledge: "Viden", projects: "Projekter", folders: "Mapper", cadProjects: "Tegninger", runs: "Agentopgaver", meetings: "Møder", bills: "Regninger", cases: "Juridiske sager",
  ansog: "Ansøgninger", ansogfiler: "CV til ansøgninger", estates: "Ejendomme", byggesager: "Byggesager", boligcases: "Købscases", alerts: "Kursalarmer", invest: "Investering", investhist: "Investering – historik", profile: "Profil", leads: "Leads", leadprofil: "Lead-indstillinger", jobsoeg: "Jobprofil", "business.customers": "Kunder", "business.employees": "Medarbejdere", "business.jobs": "Job",
  "business.invoices": "Fakturaer", "business.companies": "Firmaer", "business.quotes": "Tilbud", "business.expenses": "Udgifter" };

/** Læg det manglende fra en kopi tilbage. Det, du har nu, ændres ikke. → { items, antal } (antal = det, der kommer tilbage). Ren funktion. */
export function restoreItems(nu = [], kopi = [], combine) {
  if (combine) {
    const l = nu[0] || {}, r = kopi[0]; if (!r) return { items: nu, antal: 0 };
    const x = combine(l, r); return { items: [x], antal: hash(strip(x)) === hash(strip(l)) ? 0 : 1 };
  }
  const har = new Set(nu.map(idOf)), mangler = kopi.filter((x) => x && !har.has(idOf(x)));
  return { items: [...nu, ...mangler], antal: mangler.length };
}

/** Hvad kan gendannes? → [{ name, navn, antal, dato }] */
export async function backups({ api, state }) {
  const m = (await api("/api/sync")).collections || {}, out = [];
  for (const k of Object.keys(m).filter((x) => x.startsWith("bak.") && COLLECTIONS[x.slice(4)])) {
    const name = k.slice(4), c = COLLECTIONS[name], d = await api(`/api/sync/${k}`), { antal } = restoreItems(c.get(state) || [], d.data || [], c.combine);
    if (antal) out.push({ name, navn: NAVNE[name] || name, antal, dato: m[k].updated_at });
  }
  return out;
}

export async function restore(name, { api, state, save }) {
  const c = COLLECTIONS[name], d = await api(`/api/sync/bak.${name}`), r = restoreItems(c.get(state) || [], d.data || [], c.combine);
  if (r.antal) { c.set(state, r.items); save(c.key); }
  return r.antal;
}

let timer = null;
/** Planlæg en synkronisering kort efter en ændring (samler mange hurtige ændringer til én). */
export function scheduleSync(deps, ms = 4000) {
  clearTimeout(timer);
  timer = setTimeout(() => syncAll(deps), ms);
}
