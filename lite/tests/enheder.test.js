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
  assert.match(read("app.js"), /enheder: \(\) => onPage\(import\("\.\/enheder-ui\.js"\)/);
  assert.ok(read("sw.js").includes('"enheder.js", "enheder-ui.js"'));
});

// ---------------------------------------------------------------- Universal Device Manager 2.0
import { commandOutcome, filterDevices, groupByCategory, idemKey, mapLayout, registryText, resolveDevice, toServerCommand } from "../enheder.js";

const REG = [
  { id: 1, bridge_id: 5, bridge: "Hjemme", name: "Stue-TV", category: "tv", category_label: "TV", manufacturer: "LG", model: "OLED", ip: "192.168.1.30", online: true, controllable: true },
  { id: 2, bridge_id: 5, bridge: "Hjemme", name: "Køkken", category: "speaker", category_label: "Højttaler/radio", manufacturer: "Sonos", ip: "192.168.1.60", online: true, controllable: true },
  { id: 3, bridge_id: 6, bridge: "Kontor", name: "HP LaserJet", category: "printer", category_label: "Printer", manufacturer: "HP", ip: "10.0.0.20", online: false, controllable: false },
  { id: 4, bridge_id: 5, bridge: "Hjemme", name: "192.168.1.77", category: "other", category_label: "Ukendt enhed", ip: "192.168.1.77", online: true, controllable: false },
];

test("registret: søg, filtrér og gruppér", () => {
  assert.deepEqual(filterDevices(REG, { q: "sonos" }).map((d) => d.id), [2]);
  assert.deepEqual(filterDevices(REG, { status: "offline" }).map((d) => d.id), [3]);
  assert.deepEqual(filterDevices(REG, { status: "styrbar" }).map((d) => d.id), [1, 2]);
  assert.deepEqual(filterDevices(REG, { status: "ukendt" }).map((d) => d.id), [4]);
  assert.deepEqual(filterDevices(REG, { bridge: "6" }).map((d) => d.id), [3]);
  assert.deepEqual(filterDevices(REG, { q: "kontor" }).map((d) => d.id), [3]);           // søger også på netværkets navn
  assert.deepEqual(groupByCategory(REG).map((g) => g.kind), ["tv", "speaker", "printer", "other"]);
});

test("kortet: én ø pr. bro, kun bro↔enhed-streger, alt inden for billedet", () => {
  const m = mapLayout([{ id: 5, name: "Hjemme", online: true }, { id: 6, name: "Kontor", online: false }], REG, { w: 720, h: 420 });
  assert.equal(m.nodes.filter((n) => n.kind === "bridge").length, 2);
  assert.equal(m.links.length, 4);
  assert.ok(m.links.every((l) => l.from.startsWith("b") && l.to.startsWith("d")));
  assert.equal(m.links.find((l) => l.to === "d3").online, false);                         // broen er offline
  assert.ok(m.nodes.every((n) => n.x >= 0 && n.x <= 720 && n.y >= 0 && n.y <= 420));
  const many = Array.from({ length: 40 }, (_, i) => ({ id: 100 + i, bridge_id: 5, name: `x${i}`, category: "other", online: true }));
  const mm = mapLayout([{ id: 5, name: "Hjemme", online: true }], many);
  assert.equal(new Set(mm.nodes.map((n) => `${n.x},${n.y}`)).size, mm.nodes.length, "ingen enheder oven i hinanden");
});

test("find den rigtige enhed ud fra det, brugeren siger", () => {
  assert.equal(resolveDevice(REG, "tv'et").device.id, 1);
  assert.equal(resolveDevice(REG, "køkken").device.id, 2);
  assert.equal(resolveDevice(REG, "printeren").device.id, 3);
  assert.equal(resolveDevice(REG, "1").device.id, 1);
  assert.match(resolveDevice(REG, "garagen").error, /ingen enhed/);
  assert.match(resolveDevice([], "tv").error, /finde enhederne først/);
  const two = [...REG, { id: 9, name: "Sovevær-TV", category: "tv", online: true, controllable: true }];
  assert.match(resolveDevice(two, "tv'et").error, /Flere enheder/);
});

test("chat → kommando til skyen, og ærlige svar tilbage", () => {
  assert.deepEqual(toServerCommand(chatCommand({ enhed: "tv", goer: "lydstyrke", vaerdi: 30 })), { command: "volume", value: 30 });
  assert.deepEqual(toServerCommand(chatCommand({ enhed: "tv", goer: "radio", vaerdi: "P3" })), { command: "play_url", radio: "P3" });
  assert.deepEqual(toServerCommand(chatCommand({ enhed: "tv", goer: "stream", vaerdi: "https://x.dk/a.mp4" })), { command: "play_url", url: "https://x.dk/a.mp4" });
  assert.deepEqual(toServerCommand(chatCommand({ enhed: "tv", goer: "del skærm" })), { command: "mirror" });
  assert.deepEqual(toServerCommand(chatCommand({ enhed: "tv", goer: "sluk" })), { command: "off" });
  assert.equal(toServerCommand({ error: "x" }), null);
  assert.equal(commandOutcome({ status: "done", action: "net_control", args: { command: "volume", value: 30 }, result: { volume: 30 } }, "Stue-TV").text, "Stue-TV: lydstyrke 30");
  const pend = commandOutcome({ request_status: "awaiting_approval", status: "awaiting", approval: "pending" }, "Indkørsel");
  assert.ok(pend.pending && !pend.ok && /godkendelse/.test(pend.text) && /Intet er gjort/.test(pend.text));
  const slow = commandOutcome({ status: "running" }, "Stue-TV");
  assert.ok(!slow.ok && /ikke bekræftet/.test(slow.text));                               // aldrig "udført" før broen har svaret
  assert.match(commandOutcome({ status: "failed", error: "TV'et sagde nej" }).text, /sagde nej/);
  assert.match(commandOutcome({ status: "expired" }).text, /i tide/);
  assert.match(registryText(REG, "offline"), /1 enheder \(offline\):\n• HP LaserJet/);
  assert.match(registryText(REG), /4 enheder på 2 netværk/);
  assert.match(registryText([], ""), /tomt/);
  const k1 = idemKey("ui"), k2 = idemKey("ui");
  assert.ok(k1 !== k2 && k1.startsWith("ui-") && k1.length <= 64 && /^[A-Za-z0-9-]+$/.test(k1));
});

test("chatten styrer via registret, venter ærligt på godkendelse og falder tilbage til broen på en gammel server", async () => {
  const sent = [];
  const network = {
    bridges: async () => [{ id: 5, name: "Hjemme" }, { id: 6, name: "Kontor" }],
    scan: async (bid) => { sent.push(["scan", bid]); return { scans: [{ bridge: "Hjemme", status: "done", devices: 3 }, { bridge: "Kontor", status: "offline" }] }; },
    devices: async (f = {}) => (f.bridge_id ? REG.filter((d) => d.bridge_id === f.bridge_id) : REG),
    command: async (id, body) => {
      sent.push(["cmd", id, body]);
      return body.command === "mirror" ? { request_status: "awaiting_approval", status: "awaiting", approval: "pending", device_name: "Stue-TV" }
        : { status: "done", action: "net_control", args: { command: body.command, value: body.value }, result: { volume: body.value }, device_name: "Stue-TV" };
    },
  };
  const deps = { api: { network, devices: { list: async () => [] } } };
  const f = await runMore({ tool: "devices_find" }, deps);
  assert.ok(f.ok && /4 enheder på 2 netværk/.test(f.text) && /Ikke opdateret: Kontor: offline/.test(f.text));
  assert.deepEqual(sent.at(-1), ["scan", null]);
  await runMore({ tool: "devices_find", netvaerk: "kontor" }, deps);
  assert.deepEqual(sent.at(-1), ["scan", 6]);
  const l = await runMore({ tool: "devices_list", filter: "printer" }, deps);
  assert.match(l.text, /HP LaserJet/);
  const r = await runMore({ tool: "device_do", enhed: "tv'et", goer: "lydstyrke", vaerdi: 25 }, deps);
  assert.equal(r.text, "Stue-TV: lydstyrke 25");
  assert.equal(sent.at(-1)[1], 1);
  assert.ok(sent.at(-1)[2].idempotency_key.startsWith("chat-") && sent.at(-1)[2].wait === true);
  const m = await runMore({ tool: "device_do", enhed: "tv'et", goer: "del skærm" }, deps);
  assert.ok(!m.ok && /venter på din godkendelse/.test(m.text) && m.openPage === "enheder");
  assert.match((await runMore({ tool: "device_do", enhed: "garagen", goer: "sluk" }, deps)).text, /ingen enhed/);
  // gammel server uden /api/network → den gamle vej gennem broen
  const old = { api: { network: { devices: async () => { throw new Error("404 Not Found"); } }, devices: { list: async () => [{ id: 7, name: "Mac", status: "active", online: true, capabilities: ["net_scan"] }],
    run: async (id, action, args) => ({ status: "done", result: { device: "Stue-TV", volume: args.value } }) } } };
  assert.equal((await runMore({ tool: "device_do", enhed: "Stue-TV", goer: "lydstyrke", vaerdi: 10 }, old)).text, "Stue-TV: lydstyrke 10");
  assert.ok(MORE_ACTIONS.devices_list.auto && OWNER_TOOLS.has("devices_list"));
  assert.match(MORE_HELP, /"tool":"devices_list"/);
});
