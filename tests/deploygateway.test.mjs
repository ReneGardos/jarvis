import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { deploymentBody, EXCLUDE, selectFiles } from "../scripts/deploy-gateway.mjs";

test("kun de rigtige filer udgives – aldrig den betalte billedfunktion eller tests", () => {
  assert.deepEqual(selectFiles(["chat.js", "image.js", "_guard.js", "chat.test.js", "README.md", "models.js"]), ["_guard.js", "chat.js", "models.js"]);
  assert.ok(EXCLUDE.has("image.js"));
  // det, der ligger i api/ i dag, er præcis det, der kører live nu
  assert.deepEqual(selectFiles(readdirSync(new URL("../api", import.meta.url))),
    ["_guard.js", "_providers.js", "chat.js", "image-free.js", "models.js", "news.js", "stt.js", "tts.js"]);   // image-free.js er gratis (Cloudflares gratis kvote)
});

test("udgivelsen går til produktion i jarvis-ai med filerne under api/", () => {
  const b = deploymentBody([{ name: "chat.js", data: "export default 1" }], { sha: "abc" });
  assert.equal(b.name, "jarvis-ai"); assert.equal(b.target, "production");
  assert.deepEqual(b.files, [{ file: "api/chat.js", data: "export default 1", encoding: "utf-8" }]);
  assert.equal(b.meta.githubCommitSha, "abc");
  assert.ok(!JSON.stringify(b).includes("token"));
});
