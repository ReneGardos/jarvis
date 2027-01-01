import { approvalText } from "./opgaver.js";
// Forbindelse til Jarvis-serveren (konti, agent-opgaver). Bearer-token i stedet for cookies, fordi Safari
// blokerer tredjepartscookies mellem github.io og vercel.app. Tokenet gemmes kun på denne enhed.
const TOKEN_KEY = "jarvis_backend_token";
const URL_KEY = "jarvis_backend_url";
const USER_KEY = "jarvis_backend_user";
// Enheden bindes til den første konto, der logger ind på den. Synkroniseringen fletter enhedens data ind i den konto,
// der er logget ind – så en anden person må aldrig logge ind oven på andres data (det ville kopiere dem over).
const DEVICE_KEY = "jarvis_device_account";

const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: (k) => { try { localStorage.removeItem(k); } catch {} },
};

// Sættes, når backenden er deployet. Kan altid overskrives under Konto.
export const DEFAULT_BACKEND = "https://jarvis-backend-gilt-seven.vercel.app";

export function normalizeUrl(u) {
  const s = String(u || "").trim().replace(/\/+$/, "");
  if (!s) return "";
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?(\/.*)?$/i.test(s) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(s)) {
    throw new Error("Serveradressen skal starte med https://");
  }
  return s;
}

export const backendUrl = () => ls.get(URL_KEY) || DEFAULT_BACKEND;
export const setBackendUrl = (u) => { const n = normalizeUrl(u); n ? ls.set(URL_KEY, n) : ls.del(URL_KEY); return n; };
export const token = () => ls.get(TOKEN_KEY);
export const cachedUser = () => { try { return JSON.parse(ls.get(USER_KEY) || "null"); } catch { return null; } };
export const isConnected = () => !!(backendUrl() && token());
export const isAdmin = (u = cachedUser()) => !!u && (u.role === "super_admin" || u.role === "org_admin");

function remember(tok, user) {
  if (tok) ls.set(TOKEN_KEY, tok);
  if (user) { ls.set(USER_KEY, JSON.stringify(user)); if (!ls.get(DEVICE_KEY)) ls.set(DEVICE_KEY, String(user.id)); }
}
/** Konto-id'et enheden tilhører (null = ingen endnu). */
export const deviceAccount = () => ls.get(DEVICE_KEY);
/** Er enheden fri til denne konto? (Ingen ejer endnu, eller samme konto.) Ren funktion – testes i node. */
export const deviceFreeFor = (userId, bound = deviceAccount()) => !bound || String(bound) === String(userId);
export function forget() {
  ls.del(TOKEN_KEY); ls.del(USER_KEY);
  try { globalThis.dispatchEvent?.(new Event("jarvis:loggedout")); } catch {}
}

/** Oversætter et fejlsvar til en ærlig, forståelig dansk besked. */
export function friendlyError(status, body) {
  const detail = body && typeof body === "object" ? body.detail : null;
  const text = typeof detail === "string" ? detail
    : Array.isArray(detail) ? detail.map((d) => d.msg).filter(Boolean).join("; ") : "";
  if (status === 0) return "Serveren svarer ikke. Tjek forbindelsen eller serveradressen under Konto.";
  if (status === 401) return text || "Du er ikke logget ind (eller sessionen er udløbet).";
  if (status === 403) return text || "Du har ikke adgang til dette.";
  if (status === 404) return text || "Findes ikke.";
  if (status === 409) return text || "Handlingen passer ikke til den nuværende tilstand.";
  if (status === 422) return text ? "Ugyldige oplysninger: " + text : "Ugyldige oplysninger.";
  if (status === 429) return "For mange forsøg lige nu. Vent lidt og prøv igen.";
  return text || `Serverfejl (${status}).`;
}

export class ApiError extends Error {
  constructor(status, body) { super(friendlyError(status, body)); this.status = status; this.body = body; }
}

// I preview af en udviklingsgren (udviklingsvinduet) må appen kun læse fra serveren – intet sendes, oprettes eller slettes.
const IN_PREVIEW = (() => { try { return typeof self.__JARVIS_PREVIEW__ === "string"; } catch { return false; } })();

/** Kald serveren. fetchImpl kan udskiftes i tests. */
export async function api(path, { method = "GET", body, base = backendUrl(), tok = token(), fetchImpl = globalThis.fetch, timeoutMs = 70000 } = {}) {
  if (!base) throw new ApiError(0, { detail: "Ingen server valgt" });
  if (IN_PREVIEW && method !== "GET") throw new ApiError(423, { detail: "Preview: handlinger på serveren er slået fra her – udgiv ændringen for at bruge dem." });
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (tok) headers.Authorization = "Bearer " + tok;
  const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const t = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetchImpl(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "omit", signal: ctl?.signal });
  } catch {
    throw new ApiError(0, null);
  } finally { if (t) clearTimeout(t); }
  let data = null;
  try { data = await res.json(); } catch {}
  if (res.status === 401 && tok && tok === token()) forget(); // udløbet/ugyldigt: log ud lokalt. Et sent svar på et gammelt token må ikke logge det nye ud
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

/** Fælles for login, invitation og fjernsyn (tv.html): en anden konto må ikke tage over på en enhed med andres data. */
export async function adopt(r, opts) {
  if (!deviceFreeFor(r.user.id)) {
    // Log den nye session ud igen på serveren – intet gemmes på enheden
    try { await api("/api/auth/logout", { method: "POST", tok: r.access_token, ...opts }); } catch {}
    const e = new ApiError(409, { detail: "Denne enhed bruges af en anden konto. Dine data og den andens må ikke blandes." });
    e.code = "device_owned"; e.user = r.user;
    throw e;
  }
  remember(r.access_token, r.user);
  return r.user;
}
export async function login(email, password, opts = {}) {
  return adopt(await api("/api/auth/login", { method: "POST", body: { email, password }, tok: null, ...opts }), opts);
}
/** Invitation: hvem er den til? og: vælg adgangskode + log ind. */
export const inviteCheck = (token, opts = {}) => api("/api/auth/invite/check", { method: "POST", body: { token }, tok: null, ...opts });
export async function acceptInvite(token, newPassword, opts = {}) {
  return adopt(await api("/api/auth/invite/accept", { method: "POST", body: { token, new_password: newPassword }, tok: null, ...opts }), opts);
}
/** Invitationslink til appen. */
export const inviteUrl = (token, base = (typeof location !== "undefined" ? location.origin + location.pathname.replace(/index\.html$/, "") : "")) => `${base}#invite=${token}`;
export const inviteFromHash = (hash = (typeof location !== "undefined" ? location.hash : "")) => (String(hash).match(/^#invite=([A-Za-z0-9_-]{20,200})$/) || [])[1] || null;

/** Sletter ALT lokalt på enheden (samtaler, minder, opgaver, indstillinger, login) – så en ny person kan bruge den.
 *  Det, der allerede er synkroniseret, ligger stadig på serveren under den gamle konto. */
export async function wipeDevice() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
    keys.filter((k) => k && k.startsWith("jarvis")).forEach((k) => localStorage.removeItem(k));
  } catch {}
  await new Promise((res) => { try { const r = indexedDB.deleteDatabase("jarvis-lite"); r.onsuccess = r.onerror = r.onblocked = () => res(); } catch { res(); } });
}
export async function register(email, password, displayName, opts = {}) {
  return api("/api/auth/register", { method: "POST", body: { email, password, display_name: displayName || "" }, tok: null, ...opts });
}
/** Skal login fornyes? Højst én gang i døgnet – og straks, hvis der er under en uge tilbage. Ren funktion. */
export function renewDue(tok, now = Date.now()) {
  try {
    const p = JSON.parse(atob(String(tok).split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    const s = now / 1000;
    return p.exp > s && (s - p.iat > 86400 || p.exp - s < 7 * 86400);
  } catch { return false; }
}
let renewing = null;
/** Holder dig logget ind: bytter tokenet til et nyt, mens det gamle stadig gælder. Fejler stille (offline, ældre server). */
export function keepLogin(opts = {}) {
  const old = token();
  if (IN_PREVIEW || !renewDue(old)) return Promise.resolve(false);
  return renewing ||= api("/api/auth/renew", { method: "POST", tok: old, timeoutMs: 20000, ...opts })
    .then((r) => { if (!r?.access_token || token() !== old) return false; remember(r.access_token); return true; })   // logget ud imens: bliv ude
    .catch(() => false).finally(() => { renewing = null; });
}
export async function refreshMe() { const u = await api("/api/auth/me"); remember(null, u); return u; }
/** Gemmer egne præferencer på serveren (fx at velkomsten er set). Fletter med de eksisterende. */
export async function savePrefs(patch) {
  const cur = cachedUser()?.preferences || {};
  const u = await api("/api/auth/me", { method: "PATCH", body: { preferences: { ...cur, ...patch } } });
  remember(null, u); return u;
}
export const assistant = { get: () => api("/api/auth/assistant"), set: (a) => api("/api/auth/assistant", { method: "PUT", body: a }) };
export async function logout() { try { await api("/api/auth/logout", { method: "POST" }); } catch {} forget(); }
export async function health(base = backendUrl()) { return api("/api/health", { base, tok: null, timeoutMs: 15000 }); }

// Agent-opgaver (trin 4)
export const jobs = {
  list: () => api("/api/jobs"),
  get: (id) => api(`/api/jobs/${id}`),
  create: (goal, agent, run = true, customAgentId = null, qa = undefined) =>
    api("/api/jobs", { method: "POST", body: { goal, agent, run, ...(customAgentId ? { custom_agent_id: customAgentId } : {}), ...(qa === undefined ? {} : { qa }) } }),
  steer: (id, text) => api(`/api/jobs/${id}/steer`, { method: "POST", body: { text } }),
  cancel: (id) => api(`/api/jobs/${id}/cancel`, { method: "POST" }),
  retry: (id) => api(`/api/jobs/${id}/retry`, { method: "POST" }),
  run: (id) => api(`/api/jobs/${id}/run`, { method: "POST", timeoutMs: 290000 }),   // en opgave må tage op til ca. 4 min
  resume: (id) => api(`/api/jobs/${id}/resume`, { method: "POST" }),
  pause: (id) => api(`/api/jobs/${id}/pause`, { method: "POST" }),
  cont: (id) => api(`/api/jobs/${id}/continue`, { method: "POST", timeoutMs: 290000 }),   // fortsæt efter pause
  assign: (id, customAgentId) => api(`/api/jobs/${id}/assign`, { method: "POST", body: { custom_agent_id: customAgentId } }),
  forAgent: (customAgentId) => api(`/api/jobs?custom_agent_id=${customAgentId}`),
};
export const customAgents = {
  list: () => api("/api/custom-agents"),
  create: (a) => api("/api/custom-agents", { method: "POST", body: a }),
  update: (id, a) => api(`/api/custom-agents/${id}`, { method: "PUT", body: a }),
  remove: (id) => api(`/api/custom-agents/${id}`, { method: "DELETE" }),
};
export const mode = {
  get: () => api("/api/mode"),
  set: (m) => api("/api/mode", { method: "PUT", body: { mode: m } }),
};
export const MODES = { cheap: "Billigst", balanced: "Balanceret", best: "Mest kapabel", private: "Privat (kun egen AI)" };
export const automations = {
  list: () => api("/api/automations"),
  create: (a) => api("/api/automations", { method: "POST", body: a }),
  update: (id, a) => api(`/api/automations/${id}`, { method: "PUT", body: a }),
  remove: (id) => api(`/api/automations/${id}`, { method: "DELETE" }),
  run: (id) => api(`/api/automations/${id}/run`, { method: "POST", timeoutMs: 290000 }),
  webhook: (id) => api(`/api/automations/${id}/webhook`, { method: "POST" }),
  dropWebhook: (id) => api(`/api/automations/${id}/webhook`, { method: "DELETE" }),
};
export const devices = {
  list: () => api("/api/devices"),
  pair: () => api("/api/devices/pair", { method: "POST" }),
  remove: (id) => api(`/api/devices/${id}`, { method: "DELETE" }),
  run: (id, action, args = {}, wait = true) => api(`/api/devices/${id}/actions`, { method: "POST", body: { action, args, wait } }),
  log: (id) => api(`/api/devices/${id}/actions`),
  action: (aid) => api(`/api/device-actions/${aid}`),
};
// Universal Device Manager: enhedsregister, broer, kommandoer og godkendelser (se backend/app/api/routes/network.py)
const q = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o || {})) if (v !== undefined && v !== null && v !== "") p.set(k, v); const s = p.toString(); return s ? `?${s}` : ""; };
export const network = {
  overview: () => api("/api/network/overview"),
  bridges: () => api("/api/network/bridges"),
  updateBridge: (id, body) => api(`/api/network/bridges/${id}`, { method: "PATCH", body }),
  scan: (bridge_id = null, wait = true) => api("/api/network/scan", { method: "POST", body: { bridge_id, wait }, timeoutMs: 90000 }),
  devices: (filters = {}) => api(`/api/network/devices${q(filters)}`),
  device: (id) => api(`/api/network/devices/${id}`),
  updateDevice: (id, body) => api(`/api/network/devices/${id}`, { method: "PATCH", body }),
  forget: (id) => api(`/api/network/devices/${id}`, { method: "DELETE" }),
  command: (id, body) => api(`/api/network/devices/${id}/actions`, { method: "POST", body }),
  result: (cid) => api(`/api/network/commands/${cid}`),
  approvals: () => api("/api/network/approvals"),
  approve: (cid) => api(`/api/network/commands/${cid}/approve`, { method: "POST" }),
  reject: (cid) => api(`/api/network/commands/${cid}/reject`, { method: "POST" }),
  // producenternes skyer – enheder uden en computer derhjemme
  clouds: () => api("/api/network/clouds"),
  cloudToken: (provider, token, country = "DK") => api(`/api/network/clouds/${provider}/token`, { method: "POST", body: { token, country }, timeoutMs: 90000 }),
  cloudOauth: (provider) => api(`/api/network/clouds/${provider}/oauth`, { method: "POST" }),
  hcStart: () => api("/api/network/clouds/homeconnect/start", { method: "POST" }),
  hcPoll: (flow) => api("/api/network/clouds/homeconnect/poll", { method: "POST", body: { flow }, timeoutMs: 90000 }),
  cloudAuto: (provider, country = "DK", via = null) => api(`/api/network/clouds/${provider}/auto`, { method: "POST", body: { country, ...(via ? { via } : {}) }, timeoutMs: 300000 }),
  cloudAutoNext: (godkend = null) => api("/api/network/clouds/auto/next", { method: "POST", body: { godkend }, timeoutMs: 300000 }),
};
export const mail = {
  providers: () => api("/api/mail/providers"),
  account: () => api("/api/mail/account"),
  connect: (body) => api("/api/mail/account", { method: "PUT", body }),
  disconnect: () => api("/api/mail/account", { method: "DELETE" }),
  inbox: (q = "", unread = false) => api(`/api/mail/inbox?limit=25${unread ? "&unread=true" : ""}${q ? "&q=" + encodeURIComponent(q) : ""}`),
  message: (uid) => api(`/api/mail/message/${encodeURIComponent(uid)}`),
  // Alt går gennem serverens fælles mailtjeneste. send = brugeren har bekræftet (eller en stående tilladelse via basis).
  send: (body) => api("/api/mail/send", { method: "POST", body: { ...body, confirm: true } }),
  draft: (body) => api("/api/mail/draft", { method: "POST", body }),
  accounts: () => api("/api/mail/accounts"),
  permissions: () => api("/api/mail/permissions"),
  setPermission: (scope, enabled, daily_max = 5) => api("/api/mail/permissions", { method: "PUT", body: { scope, enabled, daily_max } }),
  check: (body) => api("/api/mail/check", { method: "POST", body }),
};
export const scout = (topics = "") => api("/api/scout" + (topics ? `?topics=${encodeURIComponent(topics)}` : ""));

export const approvals = {
  list: () => api("/api/approvals").then((r) => (Array.isArray(r) ? r.map((a) => ({ ...a, summary: approvalText(a) })) : r)),   // aldrig rå kode på skærmen
  approve: (id) => api(`/api/approvals/${id}/approve`, { method: "POST" }),
  reject: (id) => api(`/api/approvals/${id}/reject`, { method: "POST" }),
};
export const registry = {
  list: () => api("/api/agent-registry"),
  update: (key, patch) => api(`/api/agent-registry/${key}`, { method: "PUT", body: patch }),
};
export const admin = {
  users: (status) => api("/api/admin/users" + (status ? `?status=${encodeURIComponent(status)}` : "")),
  setStatus: (id, status) => api(`/api/admin/users/${id}`, { method: "PATCH", body: { status } }),
  create: (u) => api("/api/admin/users", { method: "POST", body: u }),
  update: (id, patch) => api(`/api/admin/users/${id}`, { method: "PATCH", body: patch }),
  resetPassword: (id, newPassword) => api(`/api/admin/users/${id}/reset-password`, { method: "POST", body: { new_password: newPassword } }),
  remove: (id) => api(`/api/admin/users/${id}`, { method: "DELETE" }),
  data: (id) => api(`/api/admin/users/${id}/data`, { timeoutMs: 60000 }),   // kun ejeren; logges og kan ses af brugeren
  invite: (id) => api(`/api/admin/users/${id}/invite`, { method: "POST" }),
  logoutUser: (id) => api(`/api/admin/users/${id}/logout`, { method: "POST" }),
  usage: (id) => api(`/api/admin/users/${id}/usage`),
  features: () => api("/api/admin/features"),
};
/** Hvornår ejeren har set mine data (åbenhed over for brugeren). */
export const dataAccess = () => api("/api/auth/data-access");

/** Gør en brugers dataeksport læsbar: samlinger fra appen (synkroniseret) + serverens egne tabeller. Ren funktion. */
export const DATA_LABEL = { conversations: "Samtaler", tasks: "Opgaver", memories: "Minder", knowledge: "Viden", projects: "Kodeprojekter",
  folders: "Mapper", cadProjects: "Tegninger", health: "Health & Performance", lab: "Jarvis Labs", labBib: "Labs-bibliotek", labLaert: "Det, Labs har lært", udsnit: "Ting i projekter", runs: "Manager-kørsler", meetings: "Møder", bills: "Regninger", profile: "Profil",
  "business.customers": "Kunder", "business.employees": "Medarbejdere", "business.jobs": "Firma-opgaver", "business.invoices": "Fakturaer",
  "business.companies": "Firmaer", "business.quotes": "Tilbud", "business.expenses": "Udgifter" };
export function summarizeUserData(exp) {
  const d = exp?.data || {};
  const app = {};
  for (const doc of d.sync_docs || []) app[doc.collection] = (doc.data || []).filter(Boolean);
  const server = Object.entries(d).filter(([t, rows]) => t !== "sync_docs" && rows?.length).map(([t, rows]) => ({ table: t, count: rows.length }));
  const sections = Object.entries(app).filter(([, items]) => items.length)
    .sort(([a], [b]) => (a === "conversations" ? -1 : b === "conversations" ? 1 : 0))
    .map(([key, items]) => ({ key, label: DATA_LABEL[key] || key, items }));
  return { account: exp?.account || {}, sections, server };
}

/** Midlertidig adgangskode til nye brugere: 16 tegn uden forvekslelige tegn (0/O, 1/l/I), grupperet for at kunne læses op. */
export function tempPassword(rand = (n) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; }) {
  const abc = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 16; i++) s += abc[rand(abc.length)];
  return s.match(/.{4}/g).join("-");
}

// Kun for platformens ejer (super_admin): modeller og nøgler. Nøgler sendes krypteret til serveren og vises aldrig igen.
export const platform = {
  models: () => api("/api/models"),
  testModel: (id) => api(`/api/models/${id}/test`, { method: "POST" }),
  secrets: () => api("/api/secrets"),
  setSecret: (name, value) => api("/api/secrets", { method: "PUT", body: { name, value } }),
  deleteSecret: (name) => api(`/api/secrets/${encodeURIComponent(name)}`, { method: "DELETE" }),
};
// Apps: Jarvis bygger rigtige apps i dit GitHub-repo, udgiver dem og retter dem. Kald kan tage op til et par minutter.
const SLOW = { timeoutMs: 290000 };
const repoPath = (repo) => String(repo).split("/").map(encodeURIComponent).join("/");
export const apps = {
  list: () => api("/api/apps"),
  create: (name, description, files) => api("/api/apps", { method: "POST", body: { name, description, ...(files ? { files } : {}) }, ...SLOW }),
  status: (repo) => api(`/api/apps/${repoPath(repo)}`),
  change: (repo, instruction) => api(`/api/apps/${repoPath(repo)}/change`, { method: "POST", body: { instruction }, ...SLOW }),
  undo: (repo) => api(`/api/apps/${repoPath(repo)}/undo`, { method: "POST" }),
  adopt: (repo) => api("/api/apps/adopt", { method: "POST", body: { repo } }),
  setup: () => api("/api/apps/setup"),
  files: (repo) => api(`/api/apps/${repoPath(repo)}/files`, { ...SLOW }),
  push: (repo, files, del = [], message = "") => api(`/api/apps/${repoPath(repo)}/push`, { method: "POST", body: { files, delete: del, message }, ...SLOW }),
};

// Beskeder fra kontaktformularer på dine udgivne hjemmesider
/** Et projekt fra Webstudiet på et link (uden GitHub). Kun ejeren kan lave og lukke dem; alle med linket kan se siden. */
export const weblinks = {
  create: (name, files) => api("/api/weblinks", { method: "POST", body: { name, files } }),
  update: (id, name, files) => api(`/api/weblinks/${encodeURIComponent(id)}`, { method: "PUT", body: { name, files } }),
  remove: (id) => api(`/api/weblinks/${encodeURIComponent(id)}`, { method: "DELETE" }),
};
export const siteforms = {
  list: () => api("/api/siteforms"),
  create: (name) => api("/api/siteforms", { method: "POST", body: { name } }),
  read: (id) => api(`/api/siteforms/${encodeURIComponent(id)}/read`, { method: "POST" }),
  remove: (id) => api(`/api/siteforms/${encodeURIComponent(id)}`, { method: "DELETE" }),
  removeMessage: (id, mid) => api(`/api/siteforms/${encodeURIComponent(id)}/messages/${encodeURIComponent(mid)}`, { method: "DELETE" }),
};

// Selvudvikling: Jarvis ændrer sin egen kode på en gren med en pull request. Kald kan tage et par minutter.
export const selfdev = {
  list: () => api("/api/selfdev"),
  start: (instruction, history = [], attachments = []) => api("/api/selfdev/start", { method: "POST", body: { instruction, history, attachments }, ...SLOW }),
  message: (branch, instruction, attachments = []) => api("/api/selfdev/message", { method: "POST", body: { branch, instruction, attachments }, ...SLOW }),
  session: (branch) => api(`/api/selfdev/session?branch=${encodeURIComponent(branch)}`),
  fix: (branch) => api("/api/selfdev/fix", { method: "POST", body: { branch }, ...SLOW }),
  update: (branch) => api("/api/selfdev/update", { method: "POST", body: { branch } }),
  undo: (branch) => api("/api/selfdev/undo", { method: "POST", body: { branch } }),
  merge: (branch, confirm_sensitive = false) => api("/api/selfdev/merge", { method: "POST", body: { branch, confirm_sensitive } }),
  close: (branch) => api("/api/selfdev/close", { method: "POST", body: { branch } }),
  auto: () => api("/api/selfdev/auto"),
  autoSet: (body) => api("/api/selfdev/auto", { method: "POST", body }),
  autoRun: () => api("/api/selfdev/auto/run", { method: "POST", body: {}, ...SLOW }),
};

// Jarvis' egen GitHub-app: forbindes med ét tryk fra Udvikling (ingen tokens at kopiere)
export const github = {
  start: () => api("/api/github/start", { method: "POST", body: {} }),
  status: () => api("/api/github/status"),
  disconnect: () => api("/api/github/disconnect", { method: "POST", body: {} }),
};

export const KEY_PROVIDERS = [
  ["groq_api_key", "Groq", "gsk_"], ["gemini_api_key", "Google Gemini (gratis – reserve for agenterne)", ""], ["mistral_api_key", "Mistral (ikke længere gratis – kræver abonnement)", ""], ["nvidia_api_key", "NVIDIA (gratis – stærkere hjerne til Jarvis' selvudvikling)", "nvapi-"], ["own_ai_url", "Egen AI-server – adresse (https://…, til agenterne)", "https://"], ["own_ai_key", "Egen AI-server – nøgle (fra installationen)", ""], ["openai_api_key", "OpenAI", "sk-"], ["anthropic_api_key", "Anthropic", "sk-ant-"], ["github_token", "GitHub (Apps, selvudvikling og spejderen)", "g"],
  ["vercel_token", "Vercel (valgfri – Apps udgives på Vercel)", ""],
  ["datafordeler_api_key", "Datafordeler API-nøgle (BBR/matrikel – gratis)", ""], ["datafordeler_client_id", "Datafordeler client id (EJF salgspriser)", ""],
  ["datafordeler_client_secret", "Datafordeler client secret (EJF salgspriser)", ""],
  ["cvr_username", "CVR-registret – brugernavn (gratis, søges hos Erhvervsstyrelsen)", ""], ["cvr_password", "CVR-registret – adgangskode", ""],
  ["finnhub_api_key", "Finnhub (valgfri – aktienyheder og kurser)", ""], ["coingecko_api_key", "CoinGecko demo-nøgle (valgfri – krypto)", "CG-"],
  ["e2b_api_key", "E2B (Skycomputer – Jarvis' egen virtuelle computer)", "e2b_"],
  ["brave_api_key", "Brave Search (Intelligence – websøgning)", "BSA"], ["core_api_key", "CORE (Intelligence – forskningsartikler, gratis)", ""],
  ["semantic_scholar_api_key", "Semantic Scholar (valgfri – højere loft)", ""], ["ncbi_api_key", "NCBI/PubMed (valgfri – højere loft)", ""],
  ["nvd_api_key", "NIST NVD (valgfri – sårbarheder, højere loft)", ""], ["marginalia_api_key", "Marginalia Search (valgfri)", ""],
];

export const JOB_STATUS = {
  queued: ["I kø", ""], running: ["Arbejder", "acc"], retrying: ["Prøver igen", "warn"], reviewing: ["Kvalitetstjek", "acc"],
  waiting_approval: ["Venter på dig", "warn"], waiting_steps: ["Venter på trin", "acc"], paused: ["Sat på pause", ""], succeeded: ["Færdig", "ok"], review_failed: ["Fejl fundet i QA", "bad"],
  failed: ["Fejlede", "bad"], timed_out: ["Tiden løb ud", "bad"], cancelled: ["Annulleret", ""],
};
export const ROLE_LABEL = { super_admin: "ejer", org_admin: "administrator", user: "bruger", restricted: "begrænset" };
