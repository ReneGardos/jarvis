import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSSE, resultHtml, sourceHtml, runIntel, graphSvg, PRESETS } from "../intel.js";
import { runControl, controlHelpFor, describe } from "../chat-actions.js";

const SRC = [
  { title: "CVE-2024-3094 CVSS 10.0 CRITICAL", url: "https://nvd.nist.gov/vuln/detail/CVE-2024-3094", provider: "nvd", source_name: "NIST NVD", category: "osint",
    published: "2024-03-29", retrieved_at: "2026-12-06T22:00:00+00:00", verification: "primary", confidence: 0.95, snippet: "Malicious code in xz" },
  { title: "Privacy <b>library</b>", url: "http://abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz234.onion/", provider: "ahmia", source_name: "Ahmia", category: "darkweb",
    retrieved_at: "2026-12-06", verification: "unverified", confidence: 0.15 },
];
const RES = { id: 7, depth: "standard", report: "## Kort svar\nXZ havde en bagdør [1], måske [3]\n## Fakta\n- CVSS 10 [1]\n\n## Kilder\n[1] x", sources: SRC,
  claims: [{ text: "CVSS 10", sources: [1], status: "verified" }], verification: { primary: 1, unverified: 1 }, stats: { seconds: 4.2, fetched: 1 } };

test("intel: SSE-hændelser deles korrekt – også når en hændelse er halvt modtaget", () => {
  const a = parseSSE('event: progress\ndata: {"type":"stage","text":"Søger"}\n\n: keepalive\n\nevent: result\ndata: {"id"');
  assert.equal(a.events.length, 1);
  assert.equal(a.events[0].data.text, "Søger");
  const b = parseSSE(a.rest + ':1}\n\nevent: end\ndata: {}\n\n');
  assert.deepEqual(b.events.map((e) => e.event), ["result", "end"]);
  assert.equal(b.events[0].data.id, 1);
});

test("intel: rapporten linker kildehenvisninger, markerer ukendte, og onion-adresser er aldrig klikbare", () => {
  const h = resultHtml(RES);
  assert.match(h, /href="#isrc-1"/);
  assert.match(h, /\[3\?\]/);
  assert.match(h, /Primær kilde/);
  assert.match(h, /Ubekræftet/);
  assert.ok(!/href="http:\/\/[a-z2-7]+\.onion/.test(h), "onion må ikke være et link");
  assert.match(h, /åbnes kun i Tor Browser/);
  assert.ok(!h.includes("<b>library</b>"), "titler escapes");
  assert.match(sourceHtml(SRC[0], 1), /rel="noopener noreferrer"/);
});

test("intel: chat-værktøjet kalder serveren og begrænser dybden fra chatten", async () => {
  let sent;
  const api = { post: async (p, body, o) => { sent = [p, body, o]; return RES; } };
  const r = await runIntel({ q: "xz backdoor", dybde: "advanced", kategorier: ["osint", "hack"] }, api);
  assert.equal(sent[0], "/api/intel/research");
  assert.equal(sent[1].depth, "deep");
  assert.deepEqual(sent[1].categories, ["osint"]);
  assert.ok(sent[2].timeoutMs > 200000);
  assert.match(r.text, /XZ havde en bagdør/);
  assert.match(r.html, /data-intel-open="7"/);
  assert.equal((await runIntel({ q: "" }, api)).ok, false);
});

test("intel: værktøjet er registreret i chatten og kræver login", async () => {
  assert.match(controlHelpFor("undersøg de nyeste open source agent frameworks"), /intel_research/);
  assert.ok(!/intel_research/.test(controlHelpFor("hej")));
  assert.match(describe({ tool: "intel_research", q: "xz", dybde: "deep" }), /xz/);
  const off = await runControl({ tool: "intel_research", q: "x" }, { api: {}, isConnected: () => false, isOwner: () => true });
  assert.equal(off.ok, false);
});

test("intel: påstande vises med ærlig status og grund, og en rapport uden AI siger det", () => {
  const h = resultHtml({ ...RES, claims: [{ text: "4711 servere [1]", sources: [1], status: "weak", reason: "tallet 4711 står ikke i kilden" }, { text: "x [1]", sources: [1], status: "unchecked" }] });
  assert.match(h, /tallet 4711 står ikke i kilden/);
  assert.match(h, /Ikke efterprøvet/);
  assert.match(h, /\(0\/2 efterprøvet\)/);
  assert.match(resultHtml({ ...RES, ai: false }), /Ingen AI-model kunne skrive rapporten/);
  assert.ok(!/Ingen AI-model/.test(resultHtml(RES)));
});

test("intel: graf tegner bekræftede og udledte relationer forskelligt; forudindstillinger dækker sektionerne", () => {
  const svg = graphSvg({ nodes: [{ id: 1, name: "xz", kind: "product" }, { id: 2, name: "Tukaani", kind: "company" }],
    edges: [{ src: 1, dst: 2, relation: "fra", confirmed: true }, { src: 2, dst: 1, relation: "ejer", confirmed: false }] });
  assert.match(svg, /class="conf"/);
  assert.match(svg, /class="inf"/);
  assert.match(svg, /udledt/);
  assert.deepEqual(PRESETS.map((p) => p.id), ["global", "deep", "academic", "archive", "osint", "github", "darkweb"]);
});
