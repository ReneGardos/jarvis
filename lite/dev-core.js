// Rene hjælpefunktioner til udviklingsvinduet (testes i node uden DOM).

export const DEFAULT_REPO = "ReneGardos/jarvis";
export const MAX_IMAGE = 2_000_000;
export const MAX_TEXT = 200_000;
export const MAX_ATTACH = 8;
export const TEXT_EXT = /\.(js|mjs|cjs|jsx|ts|tsx|css|scss|html?|json|md|txt|py|svg|csv|ya?ml|toml|swift|sh|sql|xml)$/i;

/** Adressen til preview-iframen. Service workeren henter alt under __preview__/<ejer>/<repo>/<commit>/ fra den commit. */
export function previewUrl(ref = "main", repo = DEFAULT_REPO, page = "home") {
  const r = /^[0-9a-f]{7,40}$/.test(ref) ? ref : "main";
  const rp = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo) ? repo : DEFAULT_REPO;
  const pg = /^[a-z]{2,20}$/.test(page) ? page : "home";
  return `./__preview__/${rp}/${r}/index.html#${pg}`;
}

/** CSS-sti til et element ud fra en kæde af forfædre (inderst sidst): [{tag, id, classes, nth}]. */
export function selectorFrom(chain = []) {
  const parts = [];
  for (let i = chain.length - 1; i >= 0 && parts.length < 4; i--) {
    const c = chain[i] || {};
    if (c.id && /^[A-Za-z][\w-]*$/.test(c.id)) { parts.unshift(`#${c.id}`); break; }
    const cls = (c.classes || []).filter((x) => /^[A-Za-z][\w-]*$/.test(x) && !/^(on|jv-)/.test(x)).slice(0, 2);
    parts.unshift(String(c.tag || "div").toLowerCase() + cls.map((x) => "." + x).join("") + (c.nth > 1 ? `:nth-of-type(${c.nth})` : ""));
  }
  return parts.join(" > ");
}

const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };

/** Tekst som AI'en får om et element René har peget på i preview. */
export function describeElement(el = {}) {
  return [`Element på siden "${clip(el.page, 60) || "?"}": ${el.selector || "?"}`,
    el.text ? `Tekst: "${clip(el.text, 120)}"` : "", el.html ? `HTML: ${clip(el.html, 600)}` : ""].filter(Boolean).join("\n");
}

/** Tekst når René har trukket et element til en ny plads i preview. */
export function describeMove(a = {}, b = {}, where = "før") {
  return `Flyt ${a.selector || "?"} ("${clip(a.text, 60)}") så det står ${where === "efter" ? "lige efter" : "lige før"} `
    + `${b.selector || "?"} ("${clip(b.text, 60)}") på siden "${clip(a.page, 60) || "?"}". Lav ændringen i koden, så den holder.`;
}

/** Kort etiket til en vedhæftning. */
export function chipLabel(a = {}) {
  if (a.kind === "element") return "Element: " + clip(a.selector || a.text, 40);
  if (a.kind === "move") return "Flyt: " + clip(a.label || a.text, 40);
  return clip(a.name || "fil", 40);
}

/** Hvad skal der ske med en fil der er sluppet/valgt? → {ok, as: "image"|"text", why}. */
export function fileKind(f = {}) {
  const type = String(f.type || ""), name = String(f.name || ""), size = +f.size || 0;
  if (type.startsWith("image/")) return size > MAX_IMAGE ? { ok: false, why: `${name} er over 2 MB` } : { ok: true, as: "image" };
  if (type.startsWith("text/") || type === "application/json" || TEXT_EXT.test(name)) {
    return size > MAX_TEXT ? { ok: false, why: `${name} er over 200 kB` } : { ok: true, as: "text" };
  }
  return { ok: false, why: `${name}: vedhæft billeder eller kode-/tekstfiler` };
}

/** Teststatus → [tekst, farveklasse]. */
export function checksLabel(c) {
  const s = c?.state || "none";
  return { pending: ["Testene kører…", "warn"], success: ["Alle tests er grønne", "ok"], failure: ["Tests fejler", "bad"],
    none: ["Testene starter…", "warn"] }[s] || ["Ukendt", ""];
}

/** Kan sessionen udgives? → {ok, why}. */
export function canMerge(s) {
  if (!s || s.state !== "open") return { ok: false, why: "Sessionen er ikke åben" };
  const st = s.checks?.state;
  if (st === "failure") return { ok: false, why: "Ret fejlene først" };
  if (st !== "success") return { ok: false, why: "Vent til testene er færdige" };
  if (s.mergeable === false) return { ok: false, why: "Hent nyeste fra main først" };
  return { ok: true, why: "" };
}

/** Unified diff → linjer med type til farvning. */
export function parsePatch(patch = "") {
  return String(patch).split("\n").map((t) => ({
    t, k: t.startsWith("@@") ? "hunk" : t.startsWith("+") ? "add" : t.startsWith("-") ? "del" : "ctx",
  }));
}

/** Find github.com-links i en tekst (fx fra et sluppet link). */
export function githubLinks(text = "") {
  return [...new Set(String(text).match(/https?:\/\/(?:www\.)?github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+[^\s"'<>)]*/g) || [])];
}

/** "1 min 05 s" */
export function elapsed(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

/** Hvilken side i appen skal preview åbne – den der er ændret mest i (gæt ud fra filnavne). */
export function guessPage(files = []) {
  const names = files.map((f) => (typeof f === "string" ? f : f.path) || "");
  const map = [[/dev-|selfdev/, "dev"], [/chat|reply/, "chat"], [/dashboard|widget|dash-/, "home"], [/agent|team|company|manager/, "agents"],
    [/apps-ui/, "apps"], [/mail/, "mail"], [/cad|tegning/, "tegning"], [/business|firma|clean|invoice/, "firma"], [/voice/, "voice"]];
  for (const n of names) for (const [re, page] of map) if (n.startsWith("lite/") && re.test(n)) return page;
  return "home";
}
