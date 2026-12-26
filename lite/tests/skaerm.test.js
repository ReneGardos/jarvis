// Fjernsyn som skærm: koder, markør, tekstredigering, beskeder, billedstykker og håndstyring (rene funktioner).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EDGES, PART, castFromHash, dropKind, edgeEnter, edgeMove, cleanMsg, coalesce, codeFromHash, editText, fmtCode, handPointer, imageMsgs, movePointer, normCode, pageName, takePart, tvAddress, tvUrl, typed, ways, camError } from "../skaerm-core.js";

test("fjernsyn: koder og adresser", () => {
  assert.equal(normCode(" ab-c 2 3d x"), "ABC23D"); assert.equal(fmtCode("abc23d"), "ABC 23D");
  assert.equal(codeFromHash("#tv=abc23d"), "ABC23D"); assert.equal(codeFromHash("#tv=abc"), null); assert.equal(codeFromHash("#tv=abc23d&x=1"), null);
  assert.deepEqual(castFromHash("#s=12.jtv_" + "a".repeat(40)), { id: 12, secret: "jtv_" + "a".repeat(40) }); assert.equal(castFromHash("#s=12.forkert"), null);
  const loc = { origin: "https://renegardos.github.io", pathname: "/jarvis/index.html" };
  assert.equal(tvUrl(loc), "https://renegardos.github.io/jarvis/tv.html"); assert.equal(tvAddress(loc), "renegardos.github.io/jarvis/tv.html");
  assert.equal(pageName("code"), "Webstudie"); assert.equal(pageName("bolig"), "Bolig");
});

test("fjernsyn: markøren bliver på skærmen, og hurtige strøg flytter længere", () => {
  const size = { w: 1920, h: 1080 };
  const slow = movePointer({ x: 100, y: 100 }, 2, 0, size), fast = movePointer({ x: 100, y: 100 }, 40, 0, size);
  assert.ok((fast.x - 100) / 40 > (slow.x - 100) / 2);
  assert.deepEqual(movePointer({ x: 5, y: 5 }, -500, -500, size), { x: 0, y: 0 }); assert.deepEqual(movePointer({ x: 1900, y: 1000 }, 900, 900, size), { x: 1919, y: 1079 });
  assert.deepEqual(coalesce([{ k: "move", dx: 1, dy: 2 }], { k: "move", dx: 3, dy: -1 }), [{ k: "move", dx: 4, dy: 1 }]);
  assert.equal(coalesce([{ k: "move", dx: 1, dy: 2 }, { k: "tap" }], { k: "move", dx: 3, dy: 0 }).length, 3);
  assert.deepEqual(coalesce([{ k: "at", x: 0.1, y: 0.1 }], { k: "at", x: 0.5, y: 0.5 }), [{ k: "at", x: 0.5, y: 0.5 }]);
});

test("fjernsyn: tekstfeltet opfører sig som ved et rigtigt tastatur", () => {
  const f = { value: "hej verden", start: 3, end: 3 };
  assert.deepEqual(editText(f, { text: " du" }), { value: "hej du verden", start: 6, end: 6 });
  assert.deepEqual(editText(f, { key: "Backspace" }), { value: "he verden", start: 2, end: 2 });
  assert.deepEqual(editText({ value: "hej verden", start: 0, end: 3 }, { key: "Backspace" }), { value: " verden", start: 0, end: 0 });
  assert.deepEqual(editText({ value: "æøå", start: 3, end: 3 }, { key: "Delete" }), { value: "æøå", start: 3, end: 3 });
  assert.equal(editText(f, { key: "ArrowLeft" }).start, 2); assert.equal(editText(f, { key: "End" }).start, 10); assert.equal(editText(f, { key: "Home" }).start, 0);
  const two = { value: "linje et\nto", start: 11, end: 11 };
  assert.equal(editText(two, { key: "ArrowUp" }).start, 2); assert.equal(editText({ value: "linje et\nto", start: 6, end: 6 }, { key: "ArrowDown" }).start, 11);
  assert.deepEqual(editText({ value: "a" }, { text: "b" }), { value: "ab", start: 2, end: 2 });
});

test("fjernsyn: telefonens skrivefelt → det, fjernsynet skal skrive (også autokorrektur og diktering)", () => {
  assert.deepEqual(typed("", "h"), [{ k: "text", v: "h" }]);
  assert.deepEqual(typed("hej", "he"), [{ k: "key", v: "Backspace" }]);
  assert.deepEqual(typed("teh", "the"), [{ k: "key", v: "Backspace" }, { k: "key", v: "Backspace" }, { k: "text", v: "he" }]);
  assert.deepEqual(typed("hej", "hej med dig"), [{ k: "text", v: " med dig" }]); assert.deepEqual(typed("a", "a"), []);
  assert.equal(typed("😀", "").length, 1);
});

test("fjernsyn: kun kendte beskeder slipper igennem", () => {
  assert.equal(cleanMsg({ k: "exec", v: "x" }), null); assert.equal(cleanMsg(null), null); assert.equal(cleanMsg({ k: "text", v: "" }), null);
  assert.deepEqual(cleanMsg({ k: "move", dx: "9e9", dy: NaN, evil: 1 }), { k: "move", dx: 4000, dy: 0 });
  assert.deepEqual(cleanMsg({ k: "at", x: 7, y: -0.5 }), { k: "at", x: 1, y: 0.5 });
  assert.deepEqual(cleanMsg({ k: "key", v: "Enter" }), { k: "key", v: "Enter", shift: false, ctrl: false }); assert.equal(cleanMsg({ k: "key", v: "F5" }), null);
  assert.deepEqual(cleanMsg({ k: "go", page: "code" }), { k: "go", page: "code" }); assert.equal(cleanMsg({ k: "go", page: "../x" }), null); assert.equal(cleanMsg({ k: "go", page: "javascript:alert(1)" }), null);
  assert.equal(cleanMsg({ k: "zoom", v: 9 }).v, 2); assert.equal(cleanMsg({ k: "text", v: "x".repeat(9000) }).v.length, 4000);
  assert.deepEqual(cleanMsg({ k: "tap", b: "right", n: 5 }), { k: "tap", b: "right", n: 1 });
  assert.equal(cleanMsg({ k: "show", kind: "html", v: "<script>" }).kind, "clear"); assert.equal(cleanMsg({ k: "part", id: "../../x", i: 0, n: 1, d: "a" }), null);
});

test("fjernsyn: et billede deles i stykker og samles igen – også i forkert rækkefølge", () => {
  const img = "data:image/jpeg;base64," + "A".repeat(PART * 2 + 50), msgs = imageMsgs(img, "chat", "abcd1234");
  assert.equal(msgs.length, 4); assert.deepEqual(msgs.at(-1), { k: "show", kind: "img", id: "abcd1234", to: "chat" });
  const store = new Map(), parts = msgs.slice(0, 3).map(cleanMsg);
  assert.equal(takePart(store, parts[2]), null); assert.equal(takePart(store, parts[0]), null); assert.equal(takePart(store, parts[1]), img);
  assert.deepEqual(imageMsgs("data:text/html;base64,AAAA"), []); assert.deepEqual(imageMsgs("javascript:alert(1)"), []);
  const bad = new Map(); assert.equal(takePart(bad, { id: "x1y2", i: 0, n: 1, d: "data:text/html;base64,PHNjcmlwdD4=" }), null);
});

test("fjernsyn: hænderne styrer markøren – peg flytter, kort knib klikker, langt knib trækker", () => {
  const hand = (x, y, pinch) => { const lm = Array.from({ length: 21 }, () => ({ x, y: y + 0.2 })); lm[0] = { x, y: y + 0.3 }; lm[9] = { x, y: y + 0.15 }; lm[8] = { x, y }; lm[4] = pinch ? { x: x + 0.01, y } : { x: x + 0.12, y: y + 0.1 }; return [lm]; };
  let r = handPointer({}, hand(0.5, 0.5, false), 0);
  assert.deepEqual(r.msgs, [{ k: "at", x: 0.5, y: 0.5 }]);
  r = handPointer(r.st, hand(0.3, 0.5, false), 60); assert.ok(r.msgs[0].x > 0.5, "spejlvendt: hånden mod venstre i billedet = markøren mod højre");
  r = handPointer(r.st, hand(0.3, 0.5, true), 120); assert.deepEqual(r.msgs, []);                         // knib: markøren står stille
  r = handPointer(r.st, hand(0.3, 0.5, false), 240); assert.equal(r.msgs.at(-1).k, "tap");
  r = handPointer(r.st, hand(0.3, 0.5, true), 300); r = handPointer(r.st, hand(0.3, 0.5, true), 700);
  assert.deepEqual(r.msgs.map((m) => m.k), ["at", "down", "at"]);
  r = handPointer(r.st, hand(0.6, 0.5, true), 760); assert.equal(r.msgs[0].k, "at");
  r = handPointer(r.st, hand(0.6, 0.5, false), 820); assert.equal(r.msgs.at(-1).k, "up");
  r = handPointer(handPointer({}, hand(0.5, 0.5, true), 0).st, hand(0.5, 0.5, true), 500);              // i gang med et træk …
  assert.deepEqual(handPointer(r.st, [], 1000).msgs, [{ k: "up" }]);                                     // … og hånden forsvinder: slip
  assert.deepEqual(handPointer({}, [], 0).msgs, []);
});

test("fjernsyn: den rigtige vejledning står øverst på hver enhed", () => {
  const iphone = ways("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"), android = ways("Mozilla/5.0 (Linux; Android 14) Chrome/140 Mobile"), mac = ways("Mozilla/5.0 (Macintosh) Chrome/140", { presentation: true });
  assert.equal(iphone[0].k, "airplay"); assert.equal(android[0].k, "kode"); assert.equal(android.find((w) => w.k === "cast").button, true); assert.equal(iphone.find((w) => w.k === "cast").button, false);
  assert.equal(mac.find((w) => w.k === "cast").button, true);
  assert.match(camError("NotAllowedError"), /lov/); assert.match(camError("NotFoundError"), /ikke noget kamera/);
});

test("udvidet skærm: musen går over kanten, ind på fjernsynet og tilbage igen", () => {
  const win = { w: 1000, h: 500 }, tv = { w: 1920, h: 1080 };
  assert.deepEqual(Object.keys(EDGES), ["right", "left", "top"]);
  assert.equal(edgeEnter("right", { x: 500, y: 250 }, win, tv), null);
  assert.deepEqual(edgeEnter("right", { x: 999, y: 250 }, win, tv), { x: 0, y: 540 });
  assert.deepEqual(edgeEnter("left", { x: 0, y: 125 }, win, tv), { x: 1919, y: 270 });
  assert.deepEqual(edgeEnter("top", { x: 500, y: 0 }, win, tv), { x: 960, y: 1079 });
  assert.deepEqual(edgeMove("right", { x: 0, y: 540 }, 100, -10, win, tv).pos, { x: 150, y: 525 });
  assert.deepEqual(edgeMove("right", { x: 100, y: 540 }, 5000, 5000, win, tv).pos, { x: 1919, y: 1079 });       // fjernsynets andre kanter er en væg
  const back = edgeMove("right", { x: 5, y: 540 }, -40, 0, win, tv).back; assert.ok(back && back.x > 990 && Math.round(back.y) === 250);
  assert.ok(edgeMove("right", { x: 5, y: 540 }, -5, 0, win, tv).pos, "et lille ryk ved kanten sender ikke musen hjem");
  assert.ok(edgeMove("left", { x: 1915, y: 10 }, 40, 0, win, tv).back); assert.ok(edgeMove("top", { x: 10, y: 1075 }, 0, 40, win, tv).back);
  assert.deepEqual(cleanMsg({ k: "up", click: 1, n: 2, x: 9 }), { k: "up", click: true, n: 2 });
  assert.deepEqual(cleanMsg({ k: "rtc", t: "offer", n: 1, c: "abc", sdp: "v=0" }), { k: "rtc", t: "offer", n: 1, c: "abc", sdp: "v=0" });
});

test("udvidet skærm: det, der slippes på kanten, bliver til billede eller tekst", () => {
  const png = { type: "image/png", name: "a.png" };
  assert.deepEqual(dropKind({ files: [{ type: "application/pdf" }, png] }), { kind: "file", file: png });
  assert.deepEqual(dropKind({ html: '<meta charset="utf-8"><img alt="x" src="https://x.dk/a.jpg">', uri: "https://x.dk/side", text: "https://x.dk/side" }), { kind: "img", src: "https://x.dk/a.jpg" });
  assert.deepEqual(dropKind({ uri: "https://x.dk/foto.webp?w=2" }), { kind: "img", src: "https://x.dk/foto.webp?w=2" });
  assert.deepEqual(dropKind({ uri: "data:image/png;base64,AAAA" }), { kind: "img", src: "data:image/png;base64,AAAA" });
  assert.deepEqual(dropKind({ text: "  Husk mælk  " }), { kind: "text", text: "Husk mælk" });
  assert.deepEqual(dropKind({ uri: "https://jarvis.dk/plan" }), { kind: "text", text: "https://jarvis.dk/plan" });
  assert.equal(dropKind({ files: [], text: " " }), null);
});
