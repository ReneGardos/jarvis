// Service workeren må aldrig gå i stykker: en syntaksfejl her betyder, at telefonerne bliver hængende på en gammel version.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

const dir = new URL("../", import.meta.url);
const read = (f) => readFileSync(new URL(f, dir), "utf8");

test("service worker: gyldig JavaScript med CACHE og SHELL", () => {
  execFileSync(process.execPath, ["--check", new URL("sw.js", dir).pathname]);   // kaster ved syntaksfejl
  const sw = read("sw.js");
  assert.match(sw, /^const CACHE = "jarvis-lite-v\d+";$/m);
  assert.match(sw, /^const SHELL = \[/m);
});

test("service worker: alle filer appen importerer, ligger i SHELL og findes", () => {
  const shell = [...read("sw.js").matchAll(/const SHELL(?:_[A-Z]+)? = (\[[^\]]*\])/gs)].flatMap((m) => JSON.parse(m[1]));
  for (const f of shell) if (f !== "./") assert.ok(existsSync(new URL(f, dir)), `SHELL peger på en fil der ikke findes: ${f}`);
  const seen = new Set(), q = ["app.js"];
  while (q.length) {
    const f = q.pop(); if (seen.has(f)) continue; seen.add(f);
    for (const m of read(f).matchAll(/^(?:import|export)[^;]*?from\s+"\.\/([^"]+)"/gm)) q.push(m[1]);
  }
  const missing = [...seen].filter((f) => !shell.includes(f));
  assert.deepEqual(missing, [], "statisk importerede filer mangler i SHELL (appen virker ikke offline): " + missing.join(", "));
});

test("ingen flettemarkører i app-filerne, og sw.js kan læses", async () => {
  const fs = await import("node:fs"), cp = await import("node:child_process"), dir = new URL("../", import.meta.url).pathname;
  for (const f of fs.readdirSync(dir).filter((x) => /\.(js|css|html)$/.test(x))) assert.ok(!/^(<<<<<<<|>>>>>>>) /m.test(fs.readFileSync(dir + f, "utf8")), `flettemarkør i ${f}`);
  cp.execFileSync(process.execPath, ["--check", dir + "sw.js"]);
});
