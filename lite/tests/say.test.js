import { test } from "node:test";
import assert from "node:assert/strict";
import { nearest, wish } from "../say.js";
import { voiceFind } from "../voice-nav.js";
import { wantsSketch } from "../sketch.js";
import { wantsBoard } from "../bord.js";

test("høflige og løse sætninger bliver til ordrer", () => {
  for (const [a, b] of [["Jeg vil gerne have, at du tegner en raket.", "tegn en raket."], ["Kan du tegne en raket?", "tegn en raket"], ["Jarvis, kunne du ikke lige lave en graf med a 1 og b 2", "lav en graf med a 1 og b 2"], ["øh, du skal tegne et hus", "tegn et hus"],
    ["jeg kunne godt tænke mig, at du laver en pdf", "lav en pdf"], ["Åben lærredet", "åbn lærredet"], ["så sætter du grafen ind i pdf'en", "så sætter du grafen ind i pdf'en"], ["jeg vil gerne have en graf over min omsætning", "lav en graf over min omsætning"], ["Må jeg bede dig om at åbne lærredet", "åbn lærredet"], ["vil du gerne putte tegningen ind i pdf'en", "put tegningen ind i pdf'en"]]) if (!a.startsWith("så")) assert.equal(wish(a), b, a);
});
test("almindelig snak bliver ikke til ordrer", () => {
  for (const t of ["hvad er klokken", "jeg vil gerne have en kop kaffe", "kan du huske, hvad jeg sagde i går?", "jeg vil gerne vide, hvor meget jeg har tjent", "gør bilen rød", "tegn en raket", "kan jeg få et råd om skat"]) assert.equal(wish(t), t);
});
test("René 23/12 på iPad: de tre sætninger, der gik galt", () => {
  const s = { business: {}, tasks: [] };
  assert.ok(wantsSketch(wish("Jeg vil gerne have, at du tegner en raket.")));
  for (const t of ["Åben lader", "Åben lærede.", "Åbn lærredet", "kan du åbne lærredet", "Åben lærred"]) assert.equal(voiceFind(t, s)?.view, "laerred", t);
  assert.equal(voiceFind("Åben bordet", s)?.view, "bord"); assert.equal(voiceFind("åbn indbaken", s)?.view, "mail");
  assert.ok(wantsBoard(wish("Jeg vil gerne have, at du laver en graf med a 1 og b 2")));
  assert.equal(voiceFind("åbn vinduet", s), null); assert.equal(voiceFind("vis mig en lader", { business: { customers: [{ id: 1, navn: "Lader ApS" }] } })?.kind, undefined);
});
test("nærmeste navn: kun når ét ligner klart mest", () => {
  assert.equal(nearest("bordetx", [["a", "bordet"], ["b", "kortet"]]), "a"); assert.equal(nearest("kontet", [["a", "kortet"], ["b", "konten"]]), ""); assert.equal(nearest("abc", [["a", "abcde"]]), "");
});
