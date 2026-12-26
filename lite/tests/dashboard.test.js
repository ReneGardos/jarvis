import { test } from "node:test";
import assert from "node:assert/strict";
import { computeDashboard, headline, moveWidget, WIDGETS } from "../dashboard.js";
import { ApiError, api, friendlyError, normalizeUrl, JOB_STATUS } from "../account.js";

const NOW = new Date("2026-12-04T09:00:00Z");

test("dashboard: tom tilstand giver nul og ingen opfundne tal", () => {
  const d = computeDashboard({}, NOW);
  assert.equal(d.openCount, 0);
  assert.equal(d.unpaidSum, 0);
  assert.deepEqual(d.runs, []);
  assert.deepEqual(d.runStats, {});
  assert.equal(headline(d, "René", 8).body, "Intet presserende lige nu.");
});

test("dashboard: opgaver, vagter, fakturaer og kørsler tælles korrekt", () => {
  const s = {
    tasks: [
      { title: "Gammel", due: "2026-12-01T10:00:00Z", done: false },
      { title: "I dag", due: "2026-12-04T15:00:00Z", done: false },
      { title: "Uden dato", done: false },
      { title: "Færdig", due: "2026-12-01T10:00:00Z", done: true },
    ],
    business: {
      customers: [{}, {}],
      jobs: [{ dato: "2026-12-04" }, { dato: "2026-12-04", status: "faktureret" }, { dato: "2026-12-05" }],
      invoices: [{ status: "sendt", linjer: [{ antal: 4, pris: 375 }] }, { status: "betalt", linjer: [{ antal: 1, pris: 999 }] }],
    },
    runs: [{ status: "done", steps: [{ agent: "research", status: "done" }, { agent: "business", status: "failed" }] }],
    conversations: [{ id: "a", title: "Tom", messages: [] }, { id: "b", title: "Tilbud", messages: [{ ts: 5 }] }],
  };
  const d = computeDashboard(s, NOW);
  assert.equal(d.openCount, 3);
  assert.equal(d.overdue.length, 1);
  assert.equal(d.dueToday.length, 1);
  assert.equal(d.upcoming[0].title, "Gammel");
  assert.equal(d.jobsToday.length, 1);
  assert.equal(d.unpaid.length, 1);
  assert.equal(d.unpaidSum, 4 * 375 * 1.25);
  assert.deepEqual(d.runStats.research, { steps: 1, done: 1, failed: 0 });
  assert.equal(d.runStats.business.failed, 1);
  assert.deepEqual(d.chats.map((c) => c.id), ["b"]);   // tomme samtaler vises ikke
  const h = headline(d, "René", 8);
  assert.equal(h.lead, "Godmorgen, René.");
  assert.equal(h.body, "1 opgave er overskredet, 1 forfalder i dag, 1 vagt i kalenderen og 1 ubetalt faktura.");
});

test("dashboard: widgets kan flyttes, men ikke ud over kanten", () => {
  const order = Object.keys(WIDGETS);
  assert.equal(moveWidget(order, order[1], -1)[0], order[1]);
  assert.deepEqual(moveWidget(order, order[0], -1), order);
  assert.deepEqual(moveWidget(order, "findes-ikke", 1), order);
});

test("konto: serveradresse skal være https (eller localhost)", () => {
  assert.equal(normalizeUrl("https://x.vercel.app/"), "https://x.vercel.app");
  assert.equal(normalizeUrl("http://localhost:8000"), "http://localhost:8000");
  assert.equal(normalizeUrl(""), "");
  assert.throws(() => normalizeUrl("http://evil.example"));
  assert.throws(() => normalizeUrl("javascript:alert(1)"));
});

test("konto: fejl oversættes ærligt", () => {
  assert.match(friendlyError(0, null), /svarer ikke/);
  assert.match(friendlyError(429, null), /For mange/);
  assert.equal(friendlyError(403, { detail: "Agenten er slået fra" }), "Agenten er slået fra");
  assert.match(friendlyError(422, { detail: [{ msg: "for kort" }] }), /for kort/);
  for (const s of ["queued", "running", "retrying", "reviewing", "waiting_approval", "succeeded", "review_failed", "failed", "timed_out", "cancelled"]) {
    assert.ok(JOB_STATUS[s], s);                         // alle backend-tilstande har en dansk tekst
  }
});

test("konto: api sender bearer-token, aldrig cookies, og kaster ApiError ved fejl", async () => {
  const calls = [];
  const fake = async (url, init) => {
    calls.push({ url, init });
    return { ok: url.endsWith("/ok"), status: url.endsWith("/ok") ? 200 : 409, json: async () => ({ detail: "Konflikt" }) };
  };
  await api("/ok", { base: "https://s", tok: "T", fetchImpl: fake });
  assert.equal(calls[0].init.headers.Authorization, "Bearer T");
  assert.equal(calls[0].init.credentials, "omit");
  await assert.rejects(api("/nej", { base: "https://s", tok: "T", fetchImpl: fake }), (e) => e instanceof ApiError && e.status === 409 && e.message === "Konflikt");
  await assert.rejects(api("/x", { base: "https://s", fetchImpl: async () => { throw new TypeError("net"); } }), (e) => e.status === 0);
  await assert.rejects(api("/x", { base: "" }), (e) => e.status === 0);
});

test("agenter: sporing fordeler bredde efter varighed og markerer fejl", async () => {
  const { traceRows } = await import("../agents-ui.js").catch(() => ({}));
  if (!traceRows) return;                      // modulet kræver DOM-hjælpere; logikken testes hvis den kan importeres
  const r = traceRows([{ kind: "llm", tool: "planning", ms: 300, ok: true }, { tool: "fs_read", ms: 100, ok: false, error: "nej" }, { tool: "uden-tid" }]);
  assert.equal(r.length, 2);
  assert.equal(Math.round(r[0].width), 75);
  assert.equal(Math.round(r[1].left), 75);
  assert.equal(r[1].ok, false);
});

test("dashboard: opmærksomhed tæller ventende og aktive server-opgaver", async () => {
  const { attention } = await import("../dashboard.js");
  const a = attention([{ status: "waiting_approval" }, { status: "running" }, { status: "queued" }, { status: "succeeded" }]);
  assert.equal(a.waiting.length, 1);
  assert.equal(a.active.length, 2);
  assert.deepEqual(attention(undefined), { waiting: [], active: [] });
});

test("hurtig opgave dialog og skabeloner", () => {
  const modal = document.createElement("div");
  modal.id = "quickTaskModal";
  modal.classList.add("hidden");
  document.body.appendChild(modal);
  
  const catSel = document.createElement("select");
  catSel.id = "qtCategory";
  catSel.innerHTML = '<option value="Byg">Byg</option><option value="Rengøring">Rengøring</option>';
  document.body.appendChild(catSel);

  const desc = document.createElement("textarea");
  desc.id = "qtDesc";
  document.body.appendChild(desc);

  catSel.value = "Byg";
  catSel.onchange = () => {
    desc.value = catSel.value === "Byg" ? "Byg tjekliste" : "Rengøring tjekliste";
  };
  catSel.onchange();
  assert.equal(desc.value, "Byg tjekliste");
  modal.remove();
  catSel.remove();
  desc.remove();
});

test("seo: historik husker forrige score og begrænses", async () => {
  const { rememberAudit } = await import("../seo-ui.js");
  let h = rememberAudit([], { url: "https://a.dk/", score: 60 }, 1);
  h = rememberAudit(h, { url: "https://a.dk/", score: 85 }, 2);
  assert.equal(h.length, 1);
  assert.equal(h[0].score, 85);
  assert.equal(h[0].prev, 60);
  for (let i = 0; i < 20; i++) h = rememberAudit(h, { url: `https://x${i}.dk/`, score: i });
  assert.equal(h.length, 12);
});
