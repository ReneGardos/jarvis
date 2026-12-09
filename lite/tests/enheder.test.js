import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buttonsFor, canPlay, chatCommand, devicesCtx, friendlyError, groupDevices, hubCommand, isUsable, pickHub, playArgs, resultText } from "../enheder.js";
import { needsActions } from "../budget.js";
import { MORE_ACTIONS, MORE_GROUPS, MORE_HELP, MORE_WORDS, describeMore, runMore } from "../chat-more.js";
import { OWNER_TOOLS, controlHelpFor, isAuto } from "../chat-actions.js";
import { state } from "../core.js";

const TV = { id: "a1", name: "Stue-TV", kind: "tv", kind_label: "TV", brand: "LG", can: ["play_url", "play", "pause", "stop", "volume", "mute", "off", "key", "status", "on", "mirror"] };
const RADIO = { id: "b2", name: "Køkken", kind: "speaker", kind_label: "Højttaler/radio", can: ["play_url", "play", "pause", "stop", "volume", "mute", "status"] };
const OVN = { id: "c3", name: "Bosch ovn", kind: "appliance", kind_label: "Hvidevare", can: ["via_ha"], how: "Styres gennem Home Assistant" };

test("knapper følger det, enheden kan", () => {
  assert.deepEqual(buttonsFor(TV).map((b) => b.id), ["on", "off", "play", "pause", "stop", "down", "up", "mute", "home", "back", "mirror"]);
  assert.deepEqual(buttonsFor(RADIO).map((b) => b.id), ["play", "pause", "stop", "down", "up", "mute"]);
  assert.deepEqual(buttonsFor(OVN), []);
  assert.equal(buttonsFor(TV).find((b) => b.id === "mirror").action, "net_mirror");
  assert.ok(canPlay(RADIO) && !canPlay(OVN) && isUsable(TV) && !isUsable(OVN) && !isUsable({}));
});

test("afspil-feltet: adresse eller radiokanal – aldrig andre skemaer", () => {
  assert.deepEqual(playArgs("a1", " https://dr.dk/live.m3u8 "), { device: "a1", url: "https://dr.dk/live.m3u8" });
  assert.deepEqual(playArgs("a1", "P3"), { device: "a1", radio: "P3" });
  assert.equal(playArgs("a1", "file:///etc/passwd"), null);
  assert.equal(playArgs("a1", "javascript:alert(1)"), null);
  assert.equal(playArgs("a1", "  "), null);
});

test("chatkommandoer bliver til handlinger på hjemmebasen", () => {
  assert.deepEqual(chatCommand({ enhed: "Stue-TV", goer: "sluk" }), { action: "net_control", args: { device: "Stue-TV", command: "off" } });
  assert.deepEqual(chatCommand({ enhed: "Stue-TV", goer: "lydstyrke", vaerdi: "35 %" }), { action: "net_control", args: { device: "Stue-TV", command: "volume", value: 35 } });
  assert.equal(chatCommand({ enhed: "Stue-TV", goer: "lydstyrke", vaerdi: 400 }).args.value, 100);
  assert.deepEqual(chatCommand({ enhed: "Køkken", goer: "Skru Ned" }).args, { device: "Køkken", command: "volume_down" });
  assert.deepEqual(chatCommand({ enhed: "Køkken", goer: "radio", vaerdi: "P4 København" }), { action: "net_play", args: { device: "Køkken", radio: "P4 København" } });
  assert.deepEqual(chatCommand({ enhed: "Stue-TV", goer: "stream", vaerdi: "https://x.dk/film.mp4" }).args, { device: "Stue-TV", url: "https://x.dk/film.mp4" });
  assert.deepEqual(chatCommand({ enhed: "Stue-TV", goer: "afspil", vaerdi: "P3" }).args, { device: "Stue-TV", radio: "P3" });
  assert.deepEqual(chatCommand({ enhed: "Stue-TV", goer: "afspil" }).args, { device: "Stue-TV", command: "play" });
  assert.deepEqual(chatCommand({ enhed: "Stue-TV", goer: "del skærm" }), { action: "net_mirror", args: { device: "Stue-TV" } });
  assert.deepEqual(chatCommand({ enhed: "Stue-TV", goer: "knap", vaerdi: "HOME" }).args, { device: "Stue-TV", command: "key", value: "home" });
  for (const bad of [{ goer: "sluk" }, { enhed: "TV", goer: "eksplodér" }, { enhed: "TV", goer: "lydstyrke" }, { enhed: "TV", goer: "radio" }, { enhed: "TV", goer: "stream", vaerdi: "file:///x" }])
    assert.ok(chatCommand(bad).error, JSON.stringify(bad));
});

test("svar og fejl er til at forstå", () => {
  assert.equal(resultText("net_control", { device: "tv", command: "volume", value: 30 }, { device: "Stue-TV", volume: 30 }), "Stue-TV: lydstyrke 30");
  assert.match(resultText("net_play", { device: "Køkken", radio: "P3" }, { playing: "DR P3" }), /Køkken afspiller nu DR P3/);
  assert.match(resultText("net_control", { device: "tv", command: "status" }, { device: "Stue-TV", volume: 12, playing: "YouTube" }), /afspiller YouTube, lydstyrke 12/);
  assert.match(resultText("net_control", { device: "tv", command: "on" }, { device: "Stue-TV", note: "Tænd-signal sendt" }), /er tændt – Tænd-signal/);
  assert.match(friendlyError("Ukendt handling: net_scan"), /ældre version/);
  assert.match(friendlyError("expired"), /svarer ikke/);
  assert.equal(friendlyError("TV'et sagde nej"), "TV'et sagde nej");
});

test("hjemmebase vælges: online og med netværk først", () => {
  const list = [{ id: 1, status: "active", online: false, capabilities: ["net_scan"] }, { id: 2, status: "active", online: true, capabilities: [] },
    { id: 3, status: "active", online: true, capabilities: ["net_scan"] }, { id: 4, status: "revoked", online: true, capabilities: ["net_scan"] }];
  assert.equal(pickHub(list).id, 3);
  assert.equal(pickHub(list.slice(0, 2)).id, 2);
  assert.equal(pickHub(list.slice(0, 1)).id, 1);
  assert.equal(pickHub([list[3]]), null);
  assert.match(hubCommand("ABCD2345"), /mac\/hub\.sh \| bash -s -- ABCD2345$/);
});

test("gruppering og linje til chatten", () => {
  const g = groupDevices([OVN, RADIO, TV, { id: "x", name: "Ukendt", kind: "mystisk", can: [] }]);
  assert.deepEqual(g.map((x) => x.kind), ["tv", "speaker", "appliance", "other"]);
  assert.equal(devicesCtx([TV, RADIO, OVN]), "Enheder derhjemme: Stue-TV (TV), Køkken (Højttaler/radio)");
  assert.equal(devicesCtx([OVN]), "");
});

test("chatten får enheds-værktøjerne, når man taler om TV, radio eller en kendt enhed", () => {
  for (const s of ["sluk tv'et", "skru ned for radioen", "tænd for P3 i køkkenet", "stream det her til fjernsynet", "del min skærm på Apple TV", "hvilke enheder er der på netværket?", "sæt ovnen på 200 grader"])
    assert.ok(needsActions(s), s);
  assert.ok(!MORE_WORDS.enheder.test("jeg er i tvivl om tilbuddet") && !MORE_WORDS.enheder.test("kan du caste et blik på det"));
  assert.match(controlHelpFor("skru ned for tv'et"), /"tool":"device_do"/);
  assert.doesNotMatch(controlHelpFor("lav en faktura til Jensen"), /device_do/);
  state.settings.homeDevices = [TV, RADIO];
  const help = controlHelpFor("sæt Køkken på pause");
  assert.match(help, /device_do/);
  assert.match(help, /Enheder derhjemme: Stue-TV \(TV\), Køkken/);
  state.settings.homeDevices = [];
  const line = MORE_HELP.split("\n").find((l) => l.includes("device_do"));
  assert.equal(MORE_GROUPS.find(([re]) => re.test(line))[1], "enheder");
  assert.ok(MORE_ACTIONS.devices_find.auto && !MORE_ACTIONS.device_do.auto && isAuto({ tool: "devices_find" }) && !isAuto({ tool: "device_do" }));
  assert.ok(OWNER_TOOLS.has("device_do") && OWNER_TOOLS.has("devices_find"));
  assert.equal(describeMore({ tool: "device_do", enhed: "Stue-TV", goer: "lydstyrke", vaerdi: 30 }), "Stue-TV · lydstyrke · 30");
});

test("device_do og devices_find går gennem hjemmebasen", async () => {
  const calls = [];
  const hub = { id: 7, name: "Renés Mac", status: "active", online: true, capabilities: ["net_scan"] };
  const deps = { api: { devices: { list: async () => [hub], run: async (id, action, args, wait = true) => {
    calls.push([id, action, args, wait]);
    if (action === "net_scan") return { status: "done", result: { devices: [TV, RADIO], text: "2 enheder på netværket:\n• Stue-TV" } };
    if (args.device === "Garagen") return { status: "failed", error: "Fandt ingen enhed, der hedder “Garagen”" };
    return { status: "done", result: { device: "Stue-TV", volume: 30, done: args.command } };
  } } } };
  const found = await runMore({ tool: "devices_find" }, deps);
  assert.ok(found.ok && found.openPage === "enheder" && /2 enheder/.test(found.text));
  assert.deepEqual(state.settings.homeDevices.map((d) => d.name), ["Stue-TV", "Køkken"]);
  const r = await runMore({ tool: "device_do", enhed: "Stue-TV", goer: "lydstyrke", vaerdi: 30 }, deps);
  assert.deepEqual(calls.at(-1), [7, "net_control", { device: "Stue-TV", command: "volume", value: 30 }, true]);
  assert.equal(r.text, "Stue-TV: lydstyrke 30");
  const m = await runMore({ tool: "device_do", enhed: "Stue-TV", goer: "del skærm" }, deps);
  assert.deepEqual(calls.at(-1), [7, "net_mirror", { device: "Stue-TV" }, false]);
  assert.equal(m.openPage, "computer");
  assert.equal((await runMore({ tool: "device_do", enhed: "Stue-TV", goer: "dans" }, deps)).ok, false);
  await assert.rejects(runMore({ tool: "device_do", enhed: "Garagen", goer: "sluk" }, deps), /Fandt ingen enhed/);
  await assert.rejects(runMore({ tool: "devices_find" }, { api: { devices: { list: async () => [] } } }), /ingen hjemmebase/);
  await assert.rejects(runMore({ tool: "devices_find" }, { api: { devices: { list: async () => [{ ...hub, online: false }] } } }), /offline/);
  state.settings.homeDevices = [];
});

test("siden er koblet på: menu, rute og service worker", () => {
  const read = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
  assert.match(read("index.html"), /data-tool="enheder"/);
  assert.match(read("app.js"), /enheder: \(\) => import\("\.\/enheder-ui\.js"\)/);
  assert.ok(read("sw.js").includes('"enheder.js", "enheder-ui.js"'));
});
