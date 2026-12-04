// Tests af managerens rigtige værktøjer (tools.js) mod appens datamodel. Ingen netværk.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createTools, sanitizeSVG, validateFiles } from "../tools.js";
import { RISK, SPECIALISTS } from "../manager.js";
import { state } from "../core.js";

let by;
beforeEach(() => {
  state.business = { customers: [], employees: [{ id: "e1", navn: "Mette Hansen", rolle: "rengøring" }], jobs: [], invoices: [] };
  state.projects = []; state.tasks = []; state.memories = []; state.knowledge = []; state.settings.backendUrl = "";
  by = Object.fromEntries(createTools({ buildProject: async (d) => ({ request: d, model: { walls: [{}] }, quantities: { footprintArea: 36 }, validation: { ok: true }, budget: { total: 1000 } }) }).map((t) => [t.name, t]));
});

test("alle værktøjer har gyldige agenter, risiko og beskrivelse", () => {
  for (const t of Object.values(by)) {
    assert.ok(t.agents.length && t.agents.every((a) => SPECIALISTS[a]), t.name);
    assert.ok(t.risk >= RISK.READ && t.risk < RISK.SECURITY, t.name);
    assert.ok(t.description.length > 10, t.name);
  }
  // værktøjer med eksterne konsekvenser er klassificeret derefter
  assert.ok(by.browser_act.risk >= RISK.EXTERNAL);
  assert.ok(by.video_render.risk >= RISK.EXTERNAL);
  assert.ok(by.invoice_set_status.risk >= RISK.MODIFY);
  assert.ok(by.code_file_write.risk >= RISK.MODIFY);
  // internetdata markeres som ubetroet
  for (const n of ["wikipedia_search", "cvr_lookup", "address_lookup", "weather_forecast", "browser_read"]) assert.ok(by[n].taints, n);
});

test("kunde → opgave → fakturakladde, med dubletkontrol og fuzzy kundeopslag", async () => {
  await by.customer_create.run({ navn: "Byg ApS", email: "kontakt@byg.dk" });
  assert.equal((await by.customer_create.run({ navn: "byg aps" })).findesAllerede, true);
  const j = await by.job_create.run({ kunde: "byg", dato: "2026-12-10", timer: "3,5", beskrivelse: "Hovedrengøring", medarbejder: "mette" });
  assert.deepEqual([j.kunde, j.medarbejder, j.timer], ["Byg ApS", "Mette Hansen", 3.5]);
  const inv = await by.invoice_draft_create.run({ kunde: "Byg ApS", linjer: [{ tekst: "Rengøring", antal: 4, pris: 375 }] });
  assert.deepEqual([inv.nr, inv.netto, inv.moms, inv.totalInklMoms], [1001, 1500, 375, 1875]);
  assert.equal(state.business.invoices[0].status, "kladde");
  assert.equal((await by.invoice_draft_create.run({ kunde: "Byg ApS", linjer: [{ tekst: "x", pris: 1 }] })).nr, 1002);
});

test("forståelige fejl ved ugyldige input", async () => {
  await assert.rejects(by.job_create.run({ kunde: "Findes ikke" }), /findes ikke/);
  await by.customer_create.run({ navn: "A" });
  await assert.rejects(by.job_create.run({ kunde: "A", dato: "10/12" }), /ÅÅÅÅ-MM-DD/);
  await assert.rejects(by.job_create.run({ kunde: "A", dato: "2026-02-30" }), /findes ikke/);
  await assert.rejects(by.customer_create.run({ navn: "B", email: "ikke-en-mail" }), /email/);
  await assert.rejects(by.invoice_set_status.run({ nr: 1, status: "slettet" }), /status/);
  await assert.rejects(by.calc_stairs.run({ etagehoejde_mm: 99999 }), /mellem/);
});

test("ingeniørberegninger giver de samme tal som beregnerne", async () => {
  const s = await by.calc_stairs.run({ etagehoejde_mm: "2800" });
  assert.deepEqual([s.antalStigninger, s.stigning_mm], [16, 175]);
  const u = await by.calc_u_value.run({ lag: [{ d_mm: 300, lambda: 0.037 }], type: "vaeg" });
  assert.ok(Math.abs(u.U - 1 / (0.13 + 0.3 / 0.037 + 0.04)) < 1e-9);
});

test("CAD-projekt åbnes i Tegning og gemmes i CAD-listen – ikke i kodeværkstedet", async () => {
  const r = await by.cad_build_project.run({ beskrivelse: "Garage 6x6 m med saddeltag" });
  assert.equal(r.åbnetITegning, true);
  assert.equal(r.artifact.type, "cad");
  assert.equal(state.cadProjects[0].request, "Garage 6x6 m med saddeltag");
  assert.equal(state.projects.length, 0);
});

test("kodeprojekt: gyldige filer oprettes; sti-angreb og manglende index.html afvises; versioner bevares", async () => {
  const r = await by.code_project_create.run({ name: "Side", files: { "index.html": "<h1>Hej</h1>", "css/style.css": "h1{}" } });
  assert.deepEqual(r.filer, ["index.html", "css/style.css"]);
  assert.throws(() => validateFiles({ "../x": "a" }), /ugyldig filsti/);
  assert.throws(() => validateFiles({ "a//b": "a" }), /ugyldig filsti/);
  await assert.rejects(by.code_project_create.run({ name: "x", files: { "app.js": "1" } }), /index.html/);
  await by.code_file_write.run({ project: "side", path: "index.html", content: "<h1>Ny</h1>" });
  assert.equal(state.projects[0].files["index.html"], "<h1>Ny</h1>");
  assert.equal(state.projects[0].versions[0].files["index.html"], "<h1>Hej</h1>");
});

test("SVG-rensning fjerner alt aktivt indhold", () => {
  const s = sanitizeSVG(`<?xml version="1.0"?><svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)"><rect onclick="x()" width="5"/></a><image href="https://tracker.example/p.png"/><foreignObject><div/></foreignObject></svg>`);
  assert.doesNotMatch(s, /script|onload|onclick|javascript:|foreignObject|tracker/i);
  assert.match(s, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.throws(() => sanitizeSVG("<div>ikke svg</div>"), /svg/);
});

test("server-værktøjer siger ærligt at serveren mangler, og blokerer interne adresser", async () => {
  await assert.rejects(by.browser_read.run({ url: "https://example.com" }), /kræver Jarvis-serveren/);
  await assert.rejects(by.video_render.run({}), /kræver Jarvis-serveren/);
  state.settings.backendUrl = "https://jarvis.example";
  for (const u of ["http://example.com", "https://localhost/x", "https://192.168.1.1", "ftp://x"]) await assert.rejects(by.browser_read.run({ url: u }), /tilladt|ugyldig/);
});

test("storyboard gemmes som artefakt med samlet varighed", async () => {
  const r = await by.video_storyboard_create.run({ title: "Reklame", scenes: [{ sekunder: 5, tekst: "a" }, { sekunder: 7.5, tekst: "b" }] });
  assert.equal(r.varighed_s, 12.5);
  assert.equal(r.artifact.scenes.length, 2);
});
