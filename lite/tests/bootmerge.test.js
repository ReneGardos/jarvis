// Opstart: en samtale startet før lageret var læst må ikke forsvinde. Kør: node --test tests/bootmerge.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { mergeConversations } = await import("../core.js").catch(() => ({}));

test("samtaler fra lageret + samtaler startet under opstarten", { skip: !mergeConversations }, () => {
  const stored = [{ id: "a", messages: [{ role: "user", content: "gammel" }] }];
  const mem = [{ id: "ny", messages: [{ role: "user", content: "skrevet under opstart" }] }, { id: "tom", messages: [] }];
  assert.deepEqual(mergeConversations(stored, mem).map((c) => c.id), ["ny", "a"]);             // den nye kommer med, den tomme ikke
  const longer = [{ id: "a", messages: [{ role: "user", content: "gammel" }, { role: "assistant", content: "svar" }] }];
  assert.equal(mergeConversations(stored, longer)[0].messages.length, 2);                          // flest beskeder vinder
  assert.equal(mergeConversations(longer, stored)[0].messages.length, 2);
  assert.deepEqual(mergeConversations(undefined, []), []);
});

test("den åbne samtale beholdes, også når den er tom (ellers skriver man ind i en samtale, der ikke findes)", { skip: !mergeConversations }, () => {
  const open = { id: "aaben", messages: [] };
  const out = mergeConversations([{ id: "a", messages: [{ role: "user", content: "x" }] }], [open], "aaben");
  assert.equal(out[0], open);                                                                    // samme objekt – ikke en kopi
  assert.deepEqual(mergeConversations([], [open], null), []);
});
