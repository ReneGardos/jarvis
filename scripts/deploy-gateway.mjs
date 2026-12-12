// Udgiver chat-gatewayen (api/) til Vercel-projektet jarvis-ai – kun de filer, der skal være live.
//
//  * image.js udgives IKKE: den bruger en betalt billedtjeneste, og betalt AI må aldrig slås til af sig selv.
//  * Tests og filer, der ikke er .js, udgives ikke.
//  * Nøglen (VERCEL_TOKEN) ligger kun som GitHub-hemmelighed; scriptet skriver den aldrig ud.
//  * Mangler VERCEL_TOKEN, springes udgivelsen over med en besked (ingen fejl) – så kan René slå det til, når han vil.
//
// Kør:  node scripts/deploy-gateway.mjs            (udgiv)
//       node scripts/deploy-gateway.mjs --dry-run  (vis kun, hvilke filer der ville blive udgivet)
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const PROJECT = "jarvis-ai";
export const TEAM_ID = "team_dRzfBBx0YoXBpvKdB29omgLG";
export const EXCLUDE = new Set(["image.js"]);           // betalt – kun med Renés udtrykkelige ja

/** Hvilke filer i api/ skal udgives? Ren funktion (testes). */
export function selectFiles(names) {
  return names.filter((n) => n.endsWith(".js") && !EXCLUDE.has(n) && !/\.test\.|\.spec\./.test(n)).sort();
}

export function deploymentBody(files, { sha = "", ref = "main" } = {}) {
  return {
    name: PROJECT, project: PROJECT, target: "production",
    files: files.map(({ name, data }) => ({ file: `api/${name}`, data, encoding: "utf-8" })),
    projectSettings: { framework: null },
    meta: { githubCommitSha: sha, githubCommitRef: ref, source: "github-actions" },
  };
}

async function main() {
  const dry = process.argv.includes("--dry-run");
  const dir = join(fileURLToPath(new URL(".", import.meta.url)), "..", "api");
  const names = selectFiles(readdirSync(dir));
  console.log(`Filer til ${PROJECT}: ${names.join(", ")} (udeladt: ${[...EXCLUDE].join(", ")})`);
  if (dry) return;
  const token = process.env.VERCEL_TOKEN;
  if (!token) { console.log("::notice::VERCEL_TOKEN er ikke sat – chat-gatewayen udgives ikke automatisk endnu."); return; }
  const files = names.map((name) => ({ name, data: readFileSync(join(dir, name), "utf8") }));
  const body = deploymentBody(files, { sha: process.env.GITHUB_SHA || "", ref: process.env.GITHUB_REF_NAME || "main" });
  const api = (path, init = {}) => fetch(`https://api.vercel.com${path}${path.includes("?") ? "&" : "?"}teamId=${TEAM_ID}`,
    { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) } });
  const r = await api("/v13/deployments", { method: "POST", body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Vercel afviste udgivelsen (${r.status}): ${d?.error?.message || "ukendt fejl"}`);
  console.log(`Udgivelse ${d.id} startet …`);
  for (let i = 0; i < 60; i++) {                       // højst ca. 5 min.
    await new Promise((res) => setTimeout(res, 5000));
    const s = await (await api(`/v13/deployments/${d.id}`)).json().catch(() => ({}));
    const st = s.readyState || s.status;
    if (st === "READY") { console.log(`✓ ${PROJECT} er udgivet (${d.id}).`); return; }
    if (st === "ERROR" || st === "CANCELED") throw new Error(`Udgivelsen endte som ${st}. Den forrige version kører stadig.`);
  }
  throw new Error("Udgivelsen blev ikke færdig på 5 minutter – se Vercel.");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(e.message); process.exit(1); });
