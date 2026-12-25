// Infrastruktur-centret: rene funktioner (testes i tests/infra.test.js) – ingen DOM, intet netværk.
// Data kommer fra GET /api/infra/status (backend/app/api/routes/infra.py). Intet her finder på tal: mangler en værdi, vises "–".

export const ENGINES = [
  { id: "computer", name: "Computer", icon: "cpu", about: "Browser på serveren (Playwright + Chromium) – læs, udfyld, skærmbilleder" },
  { id: "phone", name: "Telefoner", icon: "headset", about: "iPhone via Genveje · Android via ADB på din Mac" },
  { id: "google", name: "Google", icon: "search", about: "Search Console og Analytics – rigtige tal, ugerapporter" },
  { id: "social", name: "Sociale medier", icon: "megaphone", about: "Kladder, kalender, godkendelse og udgivelse via officielle API'er" },
  { id: "media", name: "Medier", icon: "play", about: "Video, billeder, tale og undertekster lokalt (FFmpeg, Piper, Whisper, ComfyUI)" },
  { id: "cloud", name: "Mac-server og cloud", icon: "layers", about: "Arbejdere, sundhed, backup og 0 kr.-politik" },
];

export const STATUS_TEXT = {
  created: "Oprettet", queued: "I kø", running: "Kører", waiting_approval: "Venter på dig", paused: "På pause",
  retrying: "Prøver igen", failed: "Fejlede", completed: "Færdig", cancelled: "Annulleret",
};
export const STATUS_TONE = {
  created: "idle", queued: "idle", running: "live", waiting_approval: "warn", paused: "idle", retrying: "warn", failed: "bad", completed: "ok", cancelled: "idle",
};

const n = (v) => (typeof v === "number" && isFinite(v) ? v : null);
export const pct = (v) => (n(v) === null ? "–" : `${Math.round(v)} %`);
export const gb = (v) => (n(v) === null ? "–" : `${v.toFixed(1)} GB`);

/** Samlet tilstand for én motor ud fra dens tællere (ingen tal → "ikke brugt endnu"). */
export function engineTone(e = {}) {
  const c = e.counts || {};
  if ((c.failed || 0) > 0 && !(c.completed || 0)) return "bad";
  if ((e.pending_approvals || 0) > 0 || (c.retrying || 0) > 0 || (c.failed || 0) > 0) return "warn";
  if ((c.running || 0) > 0) return "live";
  if (Object.values(c).some((x) => x > 0)) return "ok";
  return "idle";
}

export function engineLine(e = {}) {
  const c = e.counts || {};
  const parts = [];
  if (c.running) parts.push(`${c.running} kører`);
  const q = (c.queued || 0) + (c.retrying || 0);
  if (q) parts.push(`${q} i kø`);
  if (e.pending_approvals) parts.push(`${e.pending_approvals} venter på dig`);
  if (c.failed) parts.push(`${c.failed} fejlede`);
  if (c.completed) parts.push(`${c.completed} færdige`);
  return parts.join(" · ") || "Ingen opgaver endnu";
}

/** Den globale oversigt (Mac-server, CPU, RAM, disk, Ollama, arbejdere, kø …) som rækker. */
export function globalRows(s = {}) {
  const r = s.resources;
  const q = s.queue || {};
  const workers = s.workers || [];
  const online = workers.filter((w) => w.online);
  const rows = [];
  if (r) {
    rows.push({ id: "server", name: "Server", tone: "ok", text: `${r.os === "darwin" ? "Mac" : r.os} · ${r.arch}${r.metal ? " · Metal-GPU" : ""} · ${r.cpu_count} kerner` });
    rows.push({ id: "cpu", name: "CPU", tone: r.cpu_percent > 90 ? "warn" : "ok", text: pct(r.cpu_percent) });
    rows.push({ id: "mem", name: "Hukommelse", tone: r.mem_used_percent > 90 ? "warn" : "ok", text: `${pct(r.mem_used_percent)} brugt · ${gb(r.mem_available_gb)} fri af ${gb(r.mem_total_gb)}` });
    rows.push({ id: "disk", name: "Disk", tone: r.disk_free_gb < 10 ? "warn" : "ok", text: `${gb(r.disk_free_gb)} fri` });
    const t = r.tools || {};
    rows.push({ id: "tools", name: "Lokale værktøjer", tone: t.ffmpeg ? "ok" : "warn",
      text: ["ffmpeg", "adb", "ollama", "docker"].map((k) => `${k} ${t[k] ? "✓" : "–"}`).join(" · ") });
  } else {
    rows.push({ id: "server", name: "Server", tone: "idle", text: s.serverless ? "Skyserver (Vercel) – tunge opgaver venter på Mac'en" : "Ukendt" });
  }
  rows.push({ id: "workers", name: "Arbejdere", tone: online.length ? "ok" : "bad",
    text: online.length ? `${online.length} online${workers.length > online.length ? ` · ${workers.length - online.length} offline` : ""}` : "Ingen arbejdere online – opgaverne venter i køen" });
  rows.push({ id: "queue", name: "Kø", tone: (q.failed || 0) ? "warn" : "ok",
    text: `${q.queue ?? 0} i kø · ${q.active ?? 0} kører · ${q.waiting_approval ?? 0} venter på dig · ${q.failed ?? 0} fejlede` });
  rows.push({ id: "phones", name: "Telefoner", tone: s.phones ? "ok" : "idle", text: s.phones ? `${s.phones} forbundet` : "Ingen endnu" });
  rows.push({ id: "browser", name: "Browser-sessioner", tone: "idle", text: `${s.browser_sessions ?? 0} gemte` });
  rows.push({ id: "google", name: "Google", tone: s.google_properties ? "ok" : "idle", text: s.google_properties ? `${s.google_properties} websites` : "Ingen websites endnu" });
  rows.push({ id: "zero", name: "0 kr.-tilstand", tone: s.zero_cost_mode ? "ok" : "warn",
    text: s.zero_cost_mode ? "Til – betalte tjenester er blokeret" : "Fra – betalte tjenester kan bruges, hvis de er sat op" });
  return rows;
}

/** Overall line for the header. */
export function overall(s = {}) {
  const rows = globalRows(s);
  if (rows.some((r) => r.tone === "bad")) return { tone: "bad", text: "Noget kræver opmærksomhed" };
  if (rows.some((r) => r.tone === "warn")) return { tone: "warn", text: "Kører – med advarsler" };
  return { tone: "ok", text: "Alt kører" };
}

/** Video-scener fra fritekst: én linje = én scene. "# Titel" giver et titelkort. */
export function scenesFromText(text = "") {
  return String(text).split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 40)
    .map((l) => (l.startsWith("#") ? { title: l.replace(/^#+\s*/, "").slice(0, 80), text: "" } : { text: l.slice(0, 600) }));
}

/** iPhone-genvejens opsætning (vises én gang sammen med nøglen). */
export function shortcutSteps(r = {}) {
  const e = r.endpoints || {};
  return [
    "Åbn Genveje på iPhonen → + → Tilføj handling → \"Spørg efter input\" (Tekst).",
    `Tilføj \"Hent indhold af URL\": adresse ${e.ask || "…/api/phone-bridge/ask"}, metode POST, anmodningstekst JSON med feltet text = Input.`,
    `Tilføj overskrift: Authorization = Bearer ${r.token ? r.token.slice(0, 8) + "…" : "<nøglen>"} (hele nøglen, som den står ovenfor).`,
    "Tilføj \"Hent ordbogsværdi\" text → \"Vis resultat\" (eller \"Læs tekst op\").",
    "Kald genvejen \"Spørg Jarvis\" – så virker \"Hey Siri, Spørg Jarvis\".",
    `Del-arket: lav en genvej mere med \"Modtag tekst/URL'er fra Del-arket\" og POST til ${e.share || "…/api/phone-bridge/share"}.`,
  ];
}

// ------------------------------------------------------------------ den enkle side (infra-home.js): kun det, der virker uden Mac
export const TOOLS = [
  { id: "google", name: "Google-tal", icon: "chart", line: "Klik, søgeord og besøgende på dine websites" },
  { id: "social", name: "Opslag", icon: "megaphone", line: "Jarvis skriver – du deler fra telefonen" },
  { id: "media", name: "Video og billeder", icon: "play", line: "Laves på telefonen, gratis" },
  { id: "phone", name: "Telefonen", icon: "headset", line: "Notifikationer, Del til Jarvis og Siri" },
];

export const SOCIAL = [
  { key: "instagram", name: "Instagram" }, { key: "facebook", name: "Facebook" },
  { key: "linkedin", name: "LinkedIn" }, { key: "tiktok", name: "TikTok" },
];

/** Ændring i procent som tekst med fortegn; ingen værdi → "" (vi finder ikke på noget). */
export function change(v) {
  if (typeof v !== "number" || !isFinite(v)) return "";
  const r = Math.round(v);
  return r === 0 ? "±0 %" : `${r > 0 ? "+" : "−"}${Math.abs(r)} %`;
}
export const changeTone = (v) => (typeof v !== "number" || !isFinite(v) || Math.round(v) === 0 ? "" : v > 0 ? "up" : "down");

/** Tal med tusindtalsprik (dansk). */
export const num = (v) => (typeof v === "number" && isFinite(v) ? Math.round(v).toLocaleString("da-DK") : "–");

/** Tekst → sikker HTML, hvor adresser bliver links (fx Googles "slå API'et til her"). esc gives udefra. */
export function linkify(text, esc) {
  return String(text || "").split(/(https:\/\/[^\s<>"']+)/g).map((part, i) => {
    if (i % 2 === 0) return esc(part);
    const url = part.replace(/[.,)]+$/, ""), rest = part.slice(url.length);
    return `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(url.includes("console.") ? "Slå det til her" : url)}</a>${esc(rest)}`;
  }).join("");
}

/** De nøgletal, kortet for ét website viser – kun dem Google faktisk har sendt. */
export function siteStats(site = {}) {
  const out = [];
  const s = site.search?.now, sc = site.search?.change_pct || {};
  if (s) {
    out.push({ label: "Klik fra Google", value: num(s.clicks), change: change(sc.clicks), tone: changeTone(sc.clicks) });
    out.push({ label: "Visninger i Google", value: num(s.impressions), change: change(sc.impressions), tone: changeTone(sc.impressions) });
  }
  const v = site.visits, vc = v?.change_pct || {};
  if (v) {
    out.push({ label: "Besøgende", value: num(v.users), change: change(vc.activeUsers), tone: changeTone(vc.activeUsers) });
    out.push({ label: "Besøg", value: num(v.sessions), change: change(vc.sessions), tone: changeTone(vc.sessions) });
  }
  return out;
}

/** Hvad Google-kortet skal vise: "connect" | "setup" | "empty" | "sites". */
export function googleState(ov) {
  if (!ov) return "loading";
  if (!ov.connected) return ov.can_connect === false ? "setup" : "connect";
  return (ov.sites || []).length ? "sites" : "empty";
}

/** Platform-tekst klar til at dele; Instagram og TikTok tager ikke tekst med fra Del-arket, så den kopieres også. */
export function shareHint(platform) {
  return ["instagram", "tiktok"].includes(platform)
    ? "Teksten kopieres – vælg appen, og sæt den ind som billedtekst."
    : "Vælg appen i Del-menuen. Teksten er også kopieret, hvis appen ikke tager den med.";
}

/** iPhone, Android eller computer – så telefonsiden kun viser det, der passer. */
export function deviceKind(ua = "", touch = 0, platform = "") {
  if (/iP(hone|od)/.test(ua)) return "iphone";
  if (/iPad/.test(ua) || (platform === "MacIntel" && touch > 1)) return "iphone";
  if (/Android/.test(ua)) return "android";
  return "computer";
}
