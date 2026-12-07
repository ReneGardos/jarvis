import { test } from "node:test";
import assert from "node:assert/strict";
import { cleaningQuote, matchKey, uFromNames, CLEAN_RATES } from "../calc.js";
import { calcTools, calcToolInstructions, GUIDED, guidedPrompt, runCalcTools, weatherText, GUIDED_HELP } from "../functions.js";

test("rengøringstilbud: samme regler som formularen", () => {
  const r = cleaningQuote({ type: "kontor", m2: 300, pris: 375, freq: "ugentligt" });
  assert.equal(r.type, "Erhverv – vedligehold");
  assert.equal(r.timer, 2);                      // 300/150
  assert.equal(r.perGang, 750);
  assert.equal(r.inklMoms, 938);
  assert.equal(r.perMaaned, 3248);               // 750 × 4,33
  assert.equal(cleaningQuote({ type: "flytte", m2: 10 }).timer, 0.5);   // minimum 30 min
  assert.equal(cleaningQuote({ type: "privat", m2: 100, freq: "hver 14. dag" }).freq, "Hver 14. dag");
  assert.throws(() => cleaningQuote({ type: "kontor" }), /areal/);
  assert.equal(matchKey(CLEAN_RATES, "butik"), "Butik/showroom");
});

test("U-værdi ud fra materialenavne og BR18-krav", () => {
  const r = uFromNames([{ materiale: "gips", tykkelse_mm: 13 }, { materiale: "mineraluld", tykkelse_mm: 195, traeandel: 10 }], "vaeg", "nybyggeri");
  assert.ok(r.U > 0.15 && r.U < 0.3, String(r.U));
  assert.equal(r.ok, true);
  assert.equal(r.limit, 0.3);
  assert.throws(() => uFromNames([{ materiale: "kryptonit", tykkelse_mm: 10 }]), /Kender ikke/);
});

test("AI-værktøjer: alle beregnere findes og fejler pænt", async () => {
  for (const k of ["trappe", "dagslys", "ventilation", "materialer", "co2", "uvaerdi", "tag", "rengtilbud", "rengtjek", "adresse", "vejr"]) assert.ok(calcTools[k], k);
  const tag = await runCalcTools('```json\n{"tool":"tag","laengde_m":12,"bredde_m":8,"haeldning_grader":35}\n```');
  assert.match(tag.results[0].out, /Tagflade .* m²/);
  const bad = await runCalcTools('```json\n{"tool":"rengtilbud","type":"kontor"}\n```');
  assert.match(bad.results[0].out, /Kunne ikke beregne: Mangler areal/);
  const tjek = await runCalcTools('Her:\n```json\n{"tool":"rengtjek","type":"trappe"}\n```');
  assert.equal(tjek.text, "Her:");
  assert.match(tjek.results[0].out, /Trappeopgang/);
  assert.match(calcToolInstructions(), /SPØRG brugeren/);
});

test("Mere → Jarvis spørger i stedet for en formular", () => {
  assert.match(guidedPrompt("rengtilbud"), /Rengøringstilbud.*ét spørgsmål ad gangen/);
  assert.equal(guidedPrompt("findes-ikke"), "");
  for (const id of Object.keys(GUIDED)) if (!GUIDED_HELP.has(id)) assert.ok(calcTools[id], `${id} skal kunne beregnes af AI'en`);
});

test("vejrtekst", () => {
  const t = weatherText({ current: { temperature_2m: 4.4, weather_code: 3, wind_speed_10m: 18 },
    daily: { time: ["2026-12-05"], weather_code: [61], temperature_2m_min: [1.2], temperature_2m_max: [5.6], precipitation_sum: [2.1], wind_speed_10m_max: [36] } }, "Aarhus");
  assert.match(t, /Vejret i Aarhus: nu 4 °C/);
  assert.match(t, /vind 5 m\/s/);
  assert.match(t, /1–6 °C, 2.1 mm, vind op til 10 m\/s/);
});
