// Jarvis 5.0 "Chat-first": autopilot, Mem0-hukommelse, proaktiv motor og MarkItDown. Ingen netværk.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { shouldAutoRun, snapshot, restore, undoable, chatFirstPrompt } from "../autopilot.js";
import { applyMemoryOps } from "../mem0.js";
import { scan, fresh, message, maintain } from "../proactive.js";
import { convert, parseCSV, mdTable, htmlToMd, unzip } from "../markitdown.js";
import { parseControl } from "../chat-actions.js";

test("autopilot: lokale handlinger kører selv, omverdenen kræver altid ja", () => {
  for (const tool of ["task_create", "customer_create", "job_create", "invoice_create", "invoice_month", "agreement_create", "week_assign", "routine_create"])
    assert.equal(shouldAutoRun({ tool }, { m: "auto" }), true, tool);
  for (const tool of ["mail_send", "invoice_send", "n8n_run"]) assert.equal(shouldAutoRun({ tool }, { m: "auto" }), false, tool);
  assert.equal(shouldAutoRun({ tool: "mac", action: "open_app" }, { m: "auto" }), false);
  assert.equal(shouldAutoRun({ tool: "mac", action: "look" }, { m: "auto" }), true);
  // "Spørg først": kun læsning kører selv
  assert.equal(shouldAutoRun({ tool: "customer_create" }, { m: "ask" }), false);
  assert.equal(shouldAutoRun({ tool: "firma_overview" }, { m: "ask", readOnly: true }), true);
  assert.equal(chatFirstPrompt("ask"), "");
  assert.match(chatFirstPrompt("auto"), /højst ét/);
});

test("autopilot: Fortryd ruller firmaets data tilbage", () => {
  const st = { business: { customers: [{ id: "a", navn: "Hansen" }] }, settings: { theme: "x", customWidgets: [] } };
  const snap = snapshot({ tool: "customer_create" }, st);
  st.business.customers.push({ id: "b", navn: "Jensen" });
  const saved = [];
  assert.ok(undoable({ tool: "customer_create" }));
  assert.ok(restore(snap, st, (k) => saved.push(k)));
  assert.deepEqual(st.business.customers.map((c) => c.navn), ["Hansen"]);
  assert.deepEqual(saved, ["business"]);
  // indstillinger: kun handlingens felter rulles tilbage, ikke fx temaet
  const s2 = snapshot({ tool: "widget_create" }, st);
  st.settings.customWidgets = [{ id: 1 }]; st.settings.theme = "y";
  restore(s2, st, () => {});
  assert.deepEqual(st.settings.customWidgets, []); assert.equal(st.settings.theme, "y");
  assert.equal(snapshot({ tool: "mail_send" }, st), null);
});

test("Mem0: ADD, UPDATE, DELETE og ingen dubletter", () => {
  let n = 0; const uid = () => "m" + ++n;
  const mem = [{ id: "p1", content: "Hansen betaler 400 kr i timen", auto: true }, { id: "p2", content: "René har en hund", auto: false }];
  const r = applyMemoryOps(mem, [
    { op: "ADD", text: "René foretrækker korte svar" },
    { op: "ADD", text: "hansen betaler 400 kr. i timen" },          // dublet
    { op: "UPDATE", id: "p1", text: "Hansen betaler 450 kr i timen fra januar" },
    { op: "DELETE", id: "p2" },                                       // brugerens egne minder slettes ikke
    { op: "ADD", text: "kort" },
  ], { uid, now: 1 });
  assert.deepEqual([r.added, r.updated, r.deleted], [1, 1, 0]);
  assert.equal(r.memories.find((m) => m.id === "p1").content, "Hansen betaler 450 kr i timen fra januar");
  assert.equal(r.memories[0].content, "René foretrækker korte svar");
  assert.equal(applyMemoryOps(r.memories, [{ op: "DELETE", id: "p1" }]).deleted, 1);
  assert.equal(applyMemoryOps(mem, "skrald").added, 0);
});

function biz() {
  return {
    settings: { company: { navn: "Success Cleaning ApS", frist: 8 } },
    tasks: [{ id: "t", title: "Ring til VVS", done: false, due: "2026-12-01T10:00:00Z" }],
    business: {
      customers: [{ id: "c1", navn: "Hansen", email: "h@x.dk", kontakt: "Ole Hansen" }, { id: "c2", navn: "Byg ApS" }],
      employees: [{ id: "e1", navn: "Mette" }],
      agreements: [],
      jobs: [
        { id: "j1", dato: "2026-12-07", kunde: "c1", medarbejder: "", timer: 2, status: "planlagt", tid: "08:00", beskrivelse: "Rengøring" },
        { id: "j2", dato: "2026-11-20", kunde: "c2", medarbejder: "e1", timer: 3, status: "udført", pris: 900, beskrivelse: "Rengøring" },
      ],
      invoices: [
        { id: "i1", nr: 1001, kunde: "c1", dato: "2026-11-10", status: "sendt", linjer: [{ tekst: "x", antal: 2, pris: 400 }] },
        { id: "i2", nr: 1002, kunde: "c2", dato: "2026-12-01", status: "kladde", linjer: [{ tekst: "y", antal: 1, pris: 100 }] },
      ],
    },
  };
}

test("proaktiv: finder fordeling, månedsfaktura, rykker, kladde, frister og rute", () => {
  const f = scan(biz(), new Date(2026, 11, 6, 9));
  const ids = f.map((x) => x.id.split(":")[0]);
  for (const k of ["assign", "invmonth", "remind", "draft", "tasks", "route"]) assert.ok(ids.includes(k), k);
  const remind = f.find((x) => x.id.startsWith("remind"));
  assert.equal(remind.level, "ask");
  assert.equal(remind.actions[0].tool, "mail_send");
  assert.equal(remind.actions[0].to, "h@x.dk");
  assert.match(remind.actions[0].text, /Hej Ole/);
  assert.equal(f.find((x) => x.id.startsWith("invmonth")).actions[0].maaned, "2026-11");
  // "do"-handlinger kører selv på autopilot, rykker-mailen gør ikke
  const acts = parseControl(message(f));
  assert.ok(acts.some((a) => a.tool === "week_assign" && shouldAutoRun(a, { m: "auto" })));
  assert.ok(acts.some((a) => a.tool === "mail_send" && !shouldAutoRun(a, { m: "auto" })));
});

test("proaktiv: samme sag meldes kun én gang, gamle id'er ryddes", () => {
  const now = new Date(2026, 11, 6, 9);
  const a = fresh(scan(biz(), now), {}, now);
  assert.ok(a.findings.length > 3);
  const b = fresh(scan(biz(), now), a.seen, now);
  assert.equal(b.findings.length, 0);
  const later = fresh([], { gammel: "2026-10-01", ny: "2026-12-05" }, now);
  assert.deepEqual(Object.keys(later.seen), ["ny"]);
  assert.equal(message([]), "");
});

test("proaktiv: faste aftaler lægger selv besøg ind", () => {
  const st = biz();
  st.business.agreements = [{ id: "a1", kunde: "c1", aktiv: true, frekvens: "ugentlig", ugedag: 1, tid: "08:00", timer: 2, pris_type: "time", pris: 400, start: "2026-12-01" }];
  const n = maintain(st, new Date(2026, 11, 6, 9));
  assert.ok(n >= 3, `lagde ${n} besøg ind`);
  assert.equal(maintain(st, new Date(2026, 11, 6, 9)), 0);       // idempotent
});

// ---- MarkItDown ----
function zip(files) {
  const enc = new TextEncoder(), locals = [], central = []; let off = 0;
  for (const [name, content] of Object.entries(files)) {
    const n = enc.encode(name), raw = enc.encode(content), data = deflateRawSync(raw);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, data); central.push(ch, n); off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
const fileOf = (name, buf) => ({ name, type: "", arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), text: async () => buf.toString("utf8") });

test("MarkItDown: Word med overskrift, fed, liste og tabel", async () => {
  const doc = `<w:document><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Tilbud på rengøring</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Kunde:</w:t></w:r><w:r><w:t xml:space="preserve"> Hansen &amp; Søn</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>Vinduer</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Ydelse</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Pris</w:t></w:r></w:p></w:tc></w:tr>
    <w:tr><w:tc><w:p><w:r><w:t>Kontor</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>450</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
  </w:body></w:document>`;
  const md = await convert(fileOf("tilbud.docx", zip({ "[Content_Types].xml": "<x/>", "word/document.xml": doc })));
  assert.match(md, /^# Tilbud på rengøring/);
  assert.match(md, /\*\*Kunde:\*\* Hansen & Søn/);
  assert.match(md, /- Vinduer/);
  assert.match(md, /\| Ydelse \| Pris \|\n\| --- \| --- \|\n\| Kontor \| 450 \|/);
});

test("MarkItDown: Excel med delte tekster, tal og arknavne", async () => {
  const files = {
    "xl/workbook.xml": `<workbook><sheets><sheet name="Kunder" sheetId="1"/></sheets></workbook>`,
    "xl/sharedStrings.xml": `<sst><si><t>Navn</t></si><si><t>Timer</t></si><si><t>Hansen</t></si></sst>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>3.5</v></c></row></sheetData></worksheet>`,
  };
  const md = await convert(fileOf("kunder.xlsx", zip(files)));
  assert.match(md, /## Kunder/);
  assert.match(md, /\| Navn \| Timer \|  \|/);
  assert.match(md, /\| Hansen \|  \| 3\.5 \|/);
});

test("MarkItDown: PowerPoint, CSV med semikolon, HTML og fejl", async () => {
  const md = await convert(fileOf("plan.pptx", zip({ "ppt/slides/slide1.xml": "<p:sld><a:p><a:r><a:t>Plan 2027</a:t></a:r></a:p><a:p><a:r><a:t>Flere kunder</a:t></a:r></a:p></p:sld>" })));
  assert.equal(md, "## Dias 1: Plan 2027\n\n- Flere kunder");
  assert.deepEqual(parseCSV('navn;beløb\n"Hansen; Søn";1.200,50\n'), [["navn", "beløb"], ["Hansen; Søn", "1.200,50"]]);
  assert.equal(mdTable([["a", "b|c"], ["1", "2"]]), "| a | b\\|c |\n| --- | --- |\n| 1 | 2 |");
  assert.equal(htmlToMd('<h2>Pris</h2><p>Se <a href="https://x.dk">her</a></p><script>alert(1)</script>'), "## Pris\n\n[her](https://x.dk)".replace("[her]", "Se [her]"));
  await assert.rejects(convert(fileOf("x.exe", Buffer.from("MZ"))), /kan ikke læses/);
  await assert.rejects(unzip(new Uint8Array(10).buffer), /gyldigt/);
  assert.equal(await convert(fileOf("a.pdf", Buffer.from("x")), { pdf: async () => "PDF-tekst" }), "PDF-tekst");
});

// ---- Runde 2: videngraf, kalender, læs hjemmeside ----
import { graphContext, buildGraph, mentioned } from "../graph.js";
import { runControl, describe as describeCtl, controlHelpFor, isAuto } from "../chat-actions.js";

function graphState() {
  const st = biz();
  st.business.customers[0].adresse = "Vestergade 1, Odense";
  st.business.agreements = [{ id: "a1", kunde: "c1", aktiv: true, frekvens: "ugentlig", ugedag: 1, tid: "08:00", timer: 2, pris_type: "time", pris: 400, medarbejder: "e1", noter: "nøgle under måtten" }];
  st.memories = [{ id: "m1", content: "Hansen vil have miljøvenlige rengøringsmidler" }, { id: "m2", content: "René kører en Tesla" }];
  return st;
}

test("videngraf: nævner man en kunde, får AI'en aftale, pris, besøg, fakturaer og minder", () => {
  const st = graphState();
  const ctx = graphContext("fakturér hansen for fredag", st, { now: new Date("2026-12-06T09:00:00Z") });
  assert.match(ctx, /Kunde: Hansen, kontakt Ole Hansen, e-mail h@x\.dk, adresse Vestergade 1, Odense/);
  assert.match(ctx, /Fast aftale: hver uge mandag kl\. 08:00, 2 t, 400 kr\.\/time ekskl\. moms, Mette – nøgle under måtten/);
  assert.match(ctx, /Kommende besøg: 2026-12-07 08:00 \(ingen medarbejder\)/);
  assert.match(ctx, /Ubetalte fakturaer: #1001 sendt/);
  assert.match(ctx, /Husker: Hansen vil have miljøvenlige/);
  assert.doesNotMatch(ctx, /Tesla/);
  // medarbejder, fakturanummer, "Byg ApS" via markant ord, og intet nævnt
  assert.match(graphContext("hvad skal mette lave", st), /Medarbejder: Mette/);
  assert.match(graphContext("er faktura 1002 betalt?", st), /Faktura #1002: Byg ApS/);
  assert.equal(mentioned("ring til byg", buildGraph(st))[0].name, "Byg ApS");
  assert.equal(graphContext("hvordan er vejret", st), "");
  assert.match(graphContext("Byg", { business: { customers: [{ id: "x", navn: "Byg" }], invoices: [{ nr: 7, kunde: "x", linjer: [{ antal: 1, pris: 300 }] }] } }), /Seneste pris brugt: 300 kr\./);
});

test("kalender og læs hjemmeside fra chatten", async () => {
  const calls = [];
  const api = {
    get: async (p) => { calls.push(["get", p]); return [{ title: "Møde med Hansen", start: "2026-12-08T09:00:00+01:00", location: "Odense" }]; },
    post: async (p, b) => { calls.push(["post", p, b]); return p.includes("web") ? { url: b.url, title: "Prisliste", text: "Kontor 450 kr" } : { title: b.title }; },
  };
  const deps = { api, isConnected: () => true };
  const r1 = await runControl({ tool: "calendar_events", dage: 3 }, deps);
  assert.match(r1.text, /Møde med Hansen \(Odense\)/);
  assert.deepEqual(calls[0], ["get", "/api/calendar/events?days=3"]);
  const r2 = await runControl({ tool: "calendar_create", titel: "Tilbud hos Byg", start: "2026-12-09T10:00" }, deps);
  assert.ok(r2.ok);
  const body = calls[1][2];
  assert.equal(new Date(body.end) - new Date(body.start), 3600e3);           // standard 1 time
  assert.equal((await runControl({ tool: "calendar_create", titel: "x" }, deps)).ok, false);
  const r3 = await runControl({ tool: "web_read", url: "https://x.dk/pris" }, deps);
  assert.equal(r3.page.title, "Prisliste");
  assert.equal((await runControl({ tool: "web_read", url: "https://x.dk" }, { api, isConnected: () => false })).ok, false);
  // læsning kører selv; ny aftale kører selv på autopilot (din egen kalender), men ikke på "spørg først"
  assert.ok(isAuto({ tool: "web_read" }) && isAuto({ tool: "calendar_events" }));
  assert.ok(shouldAutoRun({ tool: "calendar_create" }, { m: "auto" }));
  assert.ok(!shouldAutoRun({ tool: "calendar_create" }, { m: "ask" }));
  assert.match(describeCtl({ tool: "calendar_create", titel: "Tilbud", start: "2026-12-09T10:00", sted: "Odense" }), /Tilbud · .* · Odense/);
  assert.match(controlHelpFor("book et møde i morgen kl. 10"), /calendar_create/);
  assert.match(controlHelpFor("læs https://x.dk"), /web_read/);
  assert.doesNotMatch(controlHelpFor("hej"), /calendar_create/);
});
