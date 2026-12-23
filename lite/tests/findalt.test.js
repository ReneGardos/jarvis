// Alt skal kunne findes: hvert menupunkt, der stiller Jarvis et spørgsmål, skal også give chatten det rigtige værktøj med.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { needsActions, isSmallTalk } from "../budget.js";
import { controlHelpFor } from "../chat-actions.js";
import { CHAT_FUNCTIONS } from "../functions.js";

const appSrc = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const ASK = Object.fromEntries([...(appSrc.match(/export const ASK_TOOLS = \{([\s\S]*?)\};/)?.[1] || "").matchAll(/([a-z0-9]+): *"([^"]*)"/g)].map((m) => [m[1], m[2]]));
const WANT = { venter: "waiting", leads: "lead_find", mineleads: "lead_list", annoncer: "ads_research", annonceom: "ads_rewrite", konvertering: "quote_stats", traderscan: "trade_scan",
  tidsmaskine: "trade_sim", papirkonto: "trade_paper", kursalarm: "trade_alert", aktier: "market_analyze", investbud: "market_ideas", dokument: "doc_create", forretningsplan: "business_plan",
  lovopslag: "law_lookup", aftaletjek: "contract_review", klagebrev: "legal_letter", minesager: "case_list", skycomputer: "cloud_pc" };

test("menuens spørge-genveje: findes i menuen og giver chatten det rigtige værktøj", () => {
  for (const [id, tool] of Object.entries(WANT)) {
    assert.ok(ASK[id], `${id} mangler i ASK_TOOLS`);
    assert.ok(html.includes(`data-tool="${id}"`), `${id} mangler i menuen`);
    const text = ASK[id] + (/: $/.test(ASK[id]) ? "Novo i Odense" : "");
    assert.ok(needsActions(text) && !isSmallTalk(text, []), `"${text}" regnes ikke som en handling`);
    assert.ok(controlHelpFor(text, []).includes(tool), `"${text}" giver ikke ${tool}`);
  }
  for (const id of Object.keys(ASK)) assert.ok(html.includes(`data-tool="${id}"`), `${id} står i ASK_TOOLS, men ikke i menuen`);
});

test("+-menuen: genveje til jura, job, research, aktier og skycomputer giver værktøjet med", () => {
  const want = { case_list: "case_list", job_find: "job_find", job_market: "job_market", ansog_write: "ansog_write", intel_research: "intel_research", aktie: "market_analyze",
    animate: "animate", cloud_pc: "cloud_pc", min_dag: "hub_agenda", law_lookup: "law_lookup", contract_review: "contract_review", legal_letter: "legal_letter" };
  for (const [id, tool] of Object.entries(want)) {
    const f = CHAT_FUNCTIONS.find((x) => x.id === id);
    assert.ok(f && f.text, `${id} mangler i +-menuen`);
    const text = f.text + (f.kind === "ask" ? "tømrer hos Novo i Odense" : "");
    assert.ok(needsActions(text), `"${text}" regnes ikke som en handling`);
    assert.ok(controlHelpFor(text, []).includes(tool), `"${text}" giver ikke ${tool}`);
  }
});

test("menuen: de vigtigste sider har et punkt, og Indstillinger står samlet med Forbindelser og Konto", () => {
  for (const t of ["job", "intel", "images", "docs", "indbakke", "ejendomme", "bolig", "animationer", "pages", "computer", "dev", "more", "forbindelser", "forbind", "account", "users"]) assert.ok(html.includes(`data-tool="${t}"`), t);
  const cat = (tool) => { let c = ""; for (const m of html.matchAll(/class="sheet-cat">([^<]+)<|data-tool="([a-z0-9]+)"/g)) { if (m[1]) c = m[1]; else if (m[2] === tool) return c; } return null; };
  for (const t of ["more", "forbindelser", "forbind", "account", "users"]) assert.equal(cat(t), "Indstillinger og konto", t);
  for (const t of ["mail", "reply", "tasks", "bills", "job", "indbakke"]) assert.equal(cat(t), "Dig", t);
});
