import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTROL_HELP, describe, isAuto, parseControl, parseLink, resultHtml, routineBody, runControl, widgetFrom } from "../chat-actions.js";
import { upsertPage } from "../pages-ui.js";
import { filteredTasks } from "../dashboard.js";
import { state } from "../core.js";

const answer = (o) => "Her er det:\n```json\n" + JSON.stringify(o) + "\n```";

test("chat: kun kendte handlinger læses ud af svaret", () => {
  const t = answer({ tool: "routine_create", name: "Morgen" }) + answer({ tool: "rm_rf" }) + "```json\n{ikke json}\n```";
  const a = parseControl(t);
  assert.deepEqual(a.map((x) => x.tool), ["routine_create"]);
  assert.ok(CONTROL_HELP.includes("widget_create") && CONTROL_HELP.includes("mail_send"));
});

test("chat: rutiner bygges korrekt til serveren", () => {
  const r = routineBody({ name: "Morgenoverblik", kind: "daily_report", freq: "weekdays", time: "06:55" });
  assert.deepEqual(r, { name: "Morgenoverblik", kind: "daily_report", enabled: true, config: {}, cron: "55 6 * * 1-5" });
  const j = routineBody({ name: "Ugeplan", kind: "agent_job", freq: "weekly", weekday: 1, time: "07:00", goal: "Lav ugeplan" });
  assert.equal(j.cron, "0 7 * * 1");
  assert.deepEqual(j.config, { goal: "Lav ugeplan", agent: "planning" });
  assert.equal(routineBody({ kind: "hack", message: "x" }).kind, "notify");
  assert.equal(routineBody({ kind: "web_watch", url: "https://x.dk", contains: "pris" }).config.contains, "pris");
});

test("chat: læsning kører af sig selv, ændringer kræver tryk", () => {
  assert.equal(isAuto({ tool: "mail_check" }), true);
  assert.equal(isAuto({ tool: "mac", action: "look" }), true);
  assert.equal(isAuto({ tool: "mac", action: "type_text" }), false);
  assert.equal(isAuto({ tool: "mail_send" }), false);
  assert.equal(isAuto({ tool: "routine_create" }), false);
  assert.match(describe({ tool: "routine_create", name: "Morgen", kind: "daily_report", freq: "weekdays", time: "07:00" }), /hverdage kl\. 07:00/);
});

test("forside: kort normaliseres og links er sikre", () => {
  const w = widgetFrom({ kind: "checklist", title: "Hovedrengøring", items: ["Vinduer", "Køkken", ""] });
  assert.equal(w.kind, "checklist");
  assert.deepEqual(w.items, [{ t: "Vinduer", done: false }, { t: "Køkken", done: false }]);
  assert.equal(widgetFrom({ kind: "<script>" }).kind, "note");
  assert.deepEqual(parseLink("Mail|mail"), { name: "Mail", page: "mail" });
  assert.deepEqual(parseLink("DR|https://dr.dk"), { name: "DR", url: "https://dr.dk" });
  assert.deepEqual(parseLink("Ond|javascript:alert(1)"), { name: "Ond", page: null });
  assert.ok(!resultHtml({ ok: true, text: "<img src=x onerror=alert(1)>" }).includes("<img src=x"));
});

test("forside: opgave-kort filtrerer live", () => {
  const tasks = [{ title: "Tilbud til Lone", done: false }, { title: "Tilbud Byg ApS", done: true }, { title: "Ring revisor", done: false }];
  assert.deepEqual(filteredTasks(tasks, "tilbud").map((t) => t.title), ["Tilbud til Lone"]);
  assert.equal(filteredTasks(tasks, "").length, 2);
});

test("sider: samme titel opdaterer i stedet for at lave dubletter", () => {
  let pages = upsertPage([], { id: "a", title: "Kunder", content: "v1", createdAt: 1 });
  pages = upsertPage(pages, { id: "b", title: "kunder", content: "v2", createdAt: 2 });
  assert.equal(pages.length, 1);
  assert.equal(pages[0].content, "v2");
  assert.equal(pages[0].id, "a");
});

test("chat: handlinger udføres via serveren (simuleret) og kræver login", async () => {
  const calls = [];
  const deps = {
    go: (p) => calls.push(["go", p]), applyAction: () => "ok", isConnected: () => true, confirm: () => true,
    api: {
      automations: { create: async (b) => { calls.push(["routine", b.cron]); return { name: b.name }; } },
      customAgents: { create: async (b) => ({ name: b.name }) },
      jobs: { create: async () => ({ status: "succeeded", result: "Plan klar" }) },
      mode: { set: async (m) => calls.push(["mode", m]) },
      mail: { inbox: async () => [{ uid: "7", from: "a@b.dk", subject: "Hej" }], send: async (b) => calls.push(["send", b.to]) },
      devices: { list: async () => [{ id: 1, status: "active", online: true, name: "Mac" }],
        run: async () => ({ status: "done", result: { app: "Safari", windows: ["Jarvis"] } }) },
    },
  };
  assert.equal((await runControl({ tool: "routine_create", name: "M", kind: "daily_report", time: "07:00" }, deps)).ok, true);
  assert.deepEqual(calls.at(-1), ["routine", "0 7 * * *"]);
  const mail = await runControl({ tool: "mail_check" }, deps);
  assert.equal(mail.mails[0].uid, "7");
  assert.equal((await runControl({ tool: "mail_send", to: "lone@x.dk", text: "Ja" }, deps)).ok, true);
  assert.equal((await runControl({ tool: "mail_send", to: "lone@x.dk", text: "Ja" }, { ...deps, confirm: () => false })).ok, false);
  assert.match((await runControl({ tool: "mac", action: "frontmost" }, deps)).text, /Safari/);
  assert.equal((await runControl({ tool: "job_start", goal: "Plan" }, deps)).html.includes("Plan klar"), true);
  assert.equal((await runControl({ tool: "open_page", page: "evil" }, deps)).ok, false);
  const before = (state.settings.customWidgets || []).length;
  await runControl({ tool: "widget_create", title: "Tal", kind: "stat", value: "42", label: "kunder" }, deps);
  assert.equal(state.settings.customWidgets.length, before + 1);
  const off = await runControl({ tool: "routine_create" }, { ...deps, isConnected: () => false });
  assert.equal(off.ok, false);
});

test("hjemmet: kamerabillede beskrives af billed-AI'en, oversigt pr. type, sikkerhedsregel i hjælpen", async () => {
  const runs = [];
  const devices = { list: async () => [{ id: 7, name: "Mac", status: "active", online: true }],
    run: async (id, action, args) => { runs.push([id, action, args]); return action === "ha_camera"
      ? { status: "done", result: { camera: "Hoveddør", at: "21:04:10", image: "data:image/jpeg;base64,AAAA" } }
      : { status: "done", result: { total: 3, groups: [{ group: "Kameraer", count: 2, items: [{ name: "Hoveddør", state: "idle" }, { name: "Have", state: "idle" }] }, { group: "Alarm", count: 1, items: [{ name: "Alarm", state: "disarmed" }] }] } }; } };
  const seen = [];
  const deps = { isConnected: () => true, api: { devices }, userText: "Er der nogen ved hoveddøren?", see: async (img, q, cam) => { seen.push([img, q, cam]); return "En person med en pakke står ved døren."; } };
  const a = { tool: "mac", action: "ha_camera", args: { name: "hoveddør" } };
  assert.ok(isAuto(a), "at kigge i kameraet er læsning → kører selv");
  const r = await runControl(a, deps);
  assert.equal(r.ok, true);
  assert.equal(r.text, "Hoveddør kl. 21:04:10\nEn person med en pakke står ved døren.");
  assert.equal(r.image, "data:image/jpeg;base64,AAAA");
  assert.deepEqual(seen, [["data:image/jpeg;base64,AAAA", "Er der nogen ved hoveddøren?", "Hoveddør"]]);
  const o = await runControl({ tool: "mac", action: "ha_overview" }, deps);
  assert.match(o.text, /Hjemmet \(3 enheder\):\n• Kameraer \(2\): Hoveddør idle, Have idle\n• Alarm \(1\): Alarm disarmed/);
  assert.match(CONTROL_HELP, /ALDRIG alarmen fra/);
  assert.ok(!isAuto({ tool: "mac", action: "ha_service" }), "styring kræver Udfør");
});

test("søgning på nettet: svaret vises som rigtig tekst uden kildemærker (Renés skærmbillede 26/12)", async () => {
  const { md, cleanCites } = await import("../md.js");
  const answer = "**Ikast Stenovn Pizza (Østergade 45, 7430 Ikast)**\n- **Adresse:** Østergade 45, 7430, Danmark 【6†L8-L15】\n- **Telefon:** +45 97 12 01 23 【6†L15-L16】\n\nWebsitet: [ikaststenovnpizza.dk]\n(https://ikaststenovnpizza.dk/)";
  assert.doesNotMatch(cleanCites(answer), /【|†/);
  const deps = { go() {}, applyAction: () => "", isConnected: () => true, confirm: () => true,
    api: { search: async () => ({ answer, sources: [{ title: "Bestil Nu - Ikast stenovn Pizza", url: "https://ikaststenovnpizza.dk/" }, { title: "Dublet", url: "https://ikaststenovnpizza.dk/" }, { title: "Ond", url: "javascript:alert(1)" }] }) } };
  const r = await runControl({ tool: "web_search", q: "pizza Ikast" }, deps), h = resultHtml(r);
  assert.doesNotMatch(h, /\*\*|【|†|\]\s*\(/, "ingen rå markdown eller kildemærker");
  assert.match(h, /<strong>Adresse:<\/strong> <a href="https:\/\/maps\.apple\.com\/[^"]+"[^>]*>Østergade 45, 7430, Danmark<\/a>/);
  assert.match(h, /href="tel:\+4597120123"/);
  assert.match(h, /<a href="https:\/\/ikaststenovnpizza\.dk\/"[^>]*>ikaststenovnpizza\.dk<\/a>/);
  assert.equal((h.match(/class="src"/g) || []).length, 1, "dubletter og farlige links er væk");
  assert.match(h, /<small>ikaststenovnpizza\.dk<\/small>/);
  assert.ok(!md("x <script>alert(1)</script> 【1†a】").includes("<script>"));
});

test("AI'en får at vide, hvad handlingerne gav, så man kan spørge videre", async () => {
  const { ctlNote, plainHtml } = await import("../chat-actions.js"), { stripActions } = await import("../core.js");
  const acts = [{ tool: "web_search", q: "pizza Ikast" }, { tool: "findes_ikke" }];
  const n = ctlNote(acts, { 0: { ok: true, text: "**Ikast Stenovn Pizza**\n- Telefon: 97 12 01 23 【6†L15】" }, 1: { ok: true, text: "x" } });
  assert.equal(n, '[Resultat af "Søgning på nettet": Ikast Stenovn Pizza · - Telefon: 97 12 01 23]');
  assert.match(ctlNote(acts, { 0: { ok: false, text: "Ingen forbindelse" } }), /lykkedes ikke: Ingen forbindelse\]$/);
  assert.ok(ctlNote(acts, { 0: { ok: true, text: "ord ".repeat(500) } }, 160).length < 220);
  assert.equal(ctlNote(acts, {}), "");
  assert.equal(stripActions('Her er svaret.\n[Resultat af "Søgning på nettet": noget]\nMere.'), "Her er svaret.\nMere.");
  const h = plainHtml("Se **her**: https://a.dk/x. <b>nej</b>\nny linje");
  assert.match(h, /<strong>her<\/strong>: <a href="https:\/\/a\.dk\/x"[^>]*>https:\/\/a\.dk\/x<\/a>\. &lt;b&gt;nej&lt;\/b&gt;<br>ny linje/);
});
