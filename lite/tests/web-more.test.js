import { test } from "node:test";
import assert from "node:assert/strict";
import { PLAY_TEMPLATES, startFor } from "../web-play.js";
import { FUNK_CSS, FUNK_JS, FUNK_SECTIONS } from "../web-funk.js";
import { insertSection } from "../web-sections.js";
import { connectForms, countForms } from "../web-form.js";
import { newProject } from "../web-core.js";
import { KITS, baseContent, buildSite } from "../web-kits.js";

const mod = (src) => import("data:text/javascript," + encodeURIComponent(src));

test("platformspil: alle krystaller og lågen kan nås i hver bane, og lågen kan nås fra hver krystal", async () => {
  const f = PLAY_TEMPLATES.platform.files(), { BANER } = await mod(f["baner.js"]);
  const [LØB, HOP, TYNGDE, FJEDER] = /LØB = ([\d.]+), HOP = ([\d.]+), TYNGDE = ([\d.]+), FJEDER = ([\d.]+)/.exec(f["game.js"]).slice(1).map(Number);
  assert.ok(BANER.length >= 3);
  for (const [n, map] of BANER.entries()) {
    assert.equal(new Set(map.map((r) => r.length)).size, 1, `bane ${n + 1}: alle rækker er lige lange`);
    const at = (a, b) => map[b]?.[a] ?? " ", solid = (a, b) => at(Math.floor(a), Math.floor(b)) === "#", find = (c) => map.flatMap((r, b) => [...r].flatMap((q, a) => (q === c ? [{ x: a + .5, y: b + .5 }] : [])));
    // Samme fysik som i spillet, uden biller. Et trin er 5 billeder med samme knapper.
    const step = (s, dir, jump) => {
      let { x, y, vx, vy, g } = s; const w = .32, h = .82, seen = [];
      for (let i = 0; i < 10; i++) {
        const dt = 1 / 120; vx += (dir * LØB - vx) * Math.min(1, dt * 14); g -= dt; if (jump && g > 0 && i === 0) { vy = -HOP; g = 0; }
        vy = Math.min(24, vy + TYNGDE * dt * (vy < 0 && !jump ? 2 : 1)); let nx = x + vx * dt; const q = Math.sign(vx);
        if (q && [.05, h / 2, h].some((k) => solid(nx + q * w, y - k))) { nx = q > 0 ? Math.floor(nx + w) - w - .001 : Math.floor(nx - w) + 1 + w + .001; vx = 0; } x = Math.max(w, Math.min(map[0].length - w, nx));
        const ny = y + vy * dt, feet = [x - w + .04, x + w - .04];
        if (vy >= 0) { if (feet.some((a) => solid(a, ny) || (at(Math.floor(a), Math.floor(ny)) === "=" && y <= Math.floor(ny) + .02))) { y = Math.floor(ny); vy = 0; g = .09; } else y = ny; if (at(Math.floor(x), Math.floor(y - .1)) === "T") { vy = -FJEDER; g = 0; } }
        else if (feet.some((a) => solid(a, ny - h))) { y = Math.floor(ny - h) + 1 + h; vy = 0; } else y = ny;
        if (y > map.length + 1 || at(Math.floor(x), Math.floor(y - .15)) === "^") return null; seen.push([x, y]);
      }
      return { x, y, vx, vy, g, seen };
    };
    const reach = (from, goals) => {
      const left = new Set(goals), key = (s) => `${Math.round(s.x * 3)},${Math.round(s.y * 3)},${Math.round(s.vx / 4)},${Math.round(s.vy / 5)},${s.g > 0}`, done = new Set(), queue = [{ ...from, vx: 0, vy: 0, g: 0 }];
      for (let i = 0; i < queue.length && left.size && i < 120000; i++) for (const d of [-1, 0, 1]) for (const j of [false, true]) {
        const s = step(queue[i], d, j); if (!s) continue; for (const [x, y] of s.seen) for (const o of left) if (o.gate ? Math.hypot(o.x - x, o.y - y) < .8 : Math.hypot(o.x - x, o.y - y + .45) < .7) { left.delete(o); o.from = { x, y: y }; }
        const k = key(s); if (!done.has(k)) { done.add(k); delete s.seen; queue.push(s); }
      }
      return [...left];
    };
    const gems = find("o"), gate = { ...find("L")[0], gate: true }, start = find("S")[0]; gate.y += .5; assert.ok(gems.length && start && gate.x, `bane ${n + 1}`);
    assert.deepEqual(reach({ x: start.x, y: start.y + .5 }, [...gems, gate]).map((o) => `${o.x},${o.y}`), [], `bane ${n + 1}: kan ikke nås`);
    for (const o of gems) assert.deepEqual(reach(o.from, [{ ...gate }]), [], `bane ${n + 1}: låst inde ved ${o.x},${o.y}`);
  }
});

test("materialeberegner: tallene er regnet rigtigt, og der rundes altid op til hele pakker", async () => {
  const { MATERIALER } = await mod(PLAY_TEMPLATES.materialer.files()["beregn.js"]);
  const r = (k, x = {}) => MATERIALER[k].regn({ ...Object.fromEntries(MATERIALER[k].felter.map(([a, , b]) => [a, b])), ...x });
  assert.equal(r("maling").koeb[0], 2);                                          // 31 m² × 2 ÷ 8 = 7,75 liter → 2 dåser
  assert.equal(r("maling", { l: 8, h: 2.5, fra: 0, lag: 2, raek: 8 }).koeb[0], 1);  // præcis 5 liter → 1 dåse, ikke 2
  assert.equal(r("fliser").linjer[1][1], 37); assert.equal(r("fliser").koeb[0], 7);
  assert.equal(r("beton").koeb[0], 101); assert.ok(Math.abs(r("beton").linjer[0][1] - 1.26) < 1e-9);
  assert.equal(r("gips").koeb[0], 13); assert.equal(r("gips").linjer[1][1], 13);
  assert.equal(r("braedder").linjer[0][1], 32); assert.equal(r("braedder").koeb[0], 176);
});

test("funktioner på siden: filerne følger med én gang, og alle formularer kan kobles til Jarvis", () => {
  const f = buildSite(baseContent({ name: "X", about: "tømrer" }), "solid"), forms = Object.values(FUNK_SECTIONS).filter((s) => s.html.includes("<form")).length;
  for (const k of Object.keys(FUNK_SECTIONS)) assert.ok(insertSection(f, "index.html", k) > 0, k);
  const h = f["index.html"]; for (const n of [FUNK_CSS, FUNK_JS, "sektioner.css"]) { assert.ok(f[n], n); assert.equal(h.split(`"${n}"`).length, 2, n); }
  assert.ok(h.indexOf("sektioner.css") < h.indexOf(FUNK_CSS)); assert.equal(countForms(f), 1 + forms);
  assert.equal(connectForms(f, "https://x.dk/api/form/abcdefghij0123456789"), 1 + forms); assert.equal((f["index.html"].match(/data-jf="/g) || []).length, forms);
  const p = newProject("x", "landing"); p.files["om/os.html"] = p.files["index.html"]; insertSection(p.files, "om/os.html", "booking"); assert.match(p.files["om/os.html"], /src="\.\.\/funktioner\.js"/);
  const q = newProject("x", "landing"); insertSection(q.files, "index.html", "nyheder"); assert.ok(q.files[FUNK_CSS] && !q.files[FUNK_JS]);
});

test("nye udgangspunkter findes ud fra idéen", () => {
  for (const [k, i, t] of [["spil", "en quiz til kunderne", "quiz"], ["spil", "vendespil til børnene", "vendespil"], ["spil", "et rumskib der skyder", "rumskib"], ["spil", "en gravemaskine samler sten", "platform"], ["spil", "bryd mursten", "murbryder"],
    ["program", "registrere arbejdstid", "timer"], ["program", "kartotek over kunder", "kunder"], ["program", "tilbud til kunder", "tilbud"], ["program", "hvor meget maling skal jeg bruge", "materialer"], ["app", "holde styr på mit forbrug", "budget"]]) assert.equal(startFor(k, i), t, i);
  assert.equal(Object.keys(KITS).length, 8);
});
