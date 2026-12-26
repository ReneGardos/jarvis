// Webstudie – skru på et spil uden kode (rene funktioner): skydere til tallene, farver, baner og quizspørgsmål læses fra og skrives tilbage i filerne.
// Virker, så længe filen har linjen "---- Skru på spillet her ----" (eller baner.js/spoergsmaal.js i den kendte form). Ellers findes knapperne bare ikke.
const MARK = /\/\/ ?-{2,} ?Skru på [^\n]*-{2,}\n/;
const NAMES = { FART: "Fart", FART_MAX: "Topfart", HOP: "Hoppehøjde", TYNGDE: "Tyngdekraft", LIV: "Liv", SKUD_PR_SEK: "Skud i sekundet", FJENDE_FART: "Fjendernes fart", BOSS_HVER: "Boss efter hvor mange bølger", KOLONNER: "Sten på en række", "LØB": "Løbefart", FJEDER: "Fjederens kraft",
  skib: "Skib", skud: "Skud", fjende: "Fjende", boss: "Boss", liv: "Ekstra liv", FARVER: "Farve" };
const nice = (n) => NAMES[n] || (n.charAt(0).toUpperCase() + n.slice(1).toLowerCase()).replace(/_/g, " ");

/** Alt, der kan skrues på: { file, id, label, type: "tal"|"farve", value, at, len, min, max, step } */
export function knobs(files) {
  const out = [];
  for (const file of Object.keys(files).filter((f) => /\.js$/.test(f) && f !== "engine.js")) {
    const src = String(files[file]), m = MARK.exec(src); if (!m) continue;
    const from = m.index + m[0].length, end = src.indexOf("\n\n", from), block = src.slice(from, end < 0 ? undefined : end).split("\n").map((l) => l.replace(/\/\/.*$/, (c) => " ".repeat(c.length))).join("\n");
    for (const t of block.matchAll(/(?<![\p{L}\w.])([A-ZÆØÅ][A-ZÆØÅ_]+) = (\d*\.?\d+)(?=\s*[,;])/gu)) {
      const v = +t[2], whole = Number.isInteger(v), step = whole ? (v >= 30 ? 5 : 1) : v < 2 ? .02 : .2;
      out.push({ file, id: t[1], label: nice(t[1]), type: "tal", value: v, at: from + t.index + t[0].length - t[2].length, len: t[2].length, min: whole ? Math.max(1, Math.floor(v / 3)) : +(v / 3).toFixed(2), max: whole ? Math.max(v + 5, Math.ceil(v * 2.5)) : +(v * 2.5).toFixed(2), step });
    }
    const n = {}; for (const t of block.matchAll(/"(#[0-9a-f]{6})"/gi)) {
      const id = [...block.slice(0, t.index).matchAll(/([\p{L}_][\p{L}\w]*)\s*[:=]/gu)].at(-1)?.[1] || "FARVER"; n[id] = (n[id] || 0) + 1;
      out.push({ file, id: `${id}.${n[id]}`, label: nice(id), nr: n[id], type: "farve", value: t[1], at: from + t.index + 1, len: 7 });
    }
  }
  for (const k of out) if (k.nr && (k.nr > 1 || out.some((o) => o.id === `${k.id.split(".")[0]}.2`))) k.label += " " + k.nr;
  return out;
}
/** Sætter én værdi. Returnerer false, hvis den ikke findes eller er ugyldig. */
export function setKnob(files, id, value) {
  const k = knobs(files).find((x) => x.id === id); if (!k) return false;
  const v = k.type === "farve" ? (/^#[0-9a-f]{6}$/i.test(value) ? value : null) : Number.isFinite(+value) && +value > 0 ? String(+(+value).toFixed(3)) : null; if (v == null) return false;
  files[k.file] = files[k.file].slice(0, k.at) + v + files[k.file].slice(k.at + k.len); return true;
}

// ---------------- Baner (baner.js) ----------------
export const TILES = [["#", "Jord"], ["=", "Bro"], ["o", "Krystal"], ["m", "Bille"], ["T", "Fjeder"], ["^", "Pigge"], ["S", "Start"], ["L", "Låge"], [" ", "Slet"]];
const LEVELS = /(export const BANER = )\[[\s\S]*?\n\];/;
export function readLevels(files) {
  const m = LEVELS.exec(String(files["baner.js"] || "")); if (!m) return null;
  const out = [...m[0].matchAll(/\n {2}\[([\s\S]*?)\n {2}\]/g)].map((b) => [...b[1].matchAll(/"([^"\n]*)"/g)].map((r) => r[1])).filter((l) => l.length);
  return out.length ? out.map((l) => { const w = Math.max(...l.map((r) => r.length)); return l.map((r) => r.padEnd(w)); }) : null;
}
export function writeLevels(files, levels) {
  if (!LEVELS.test(String(files["baner.js"] || ""))) return false;
  const ok = (r) => r.replace(/[^#=omT^SL ]/g, " ");
  files["baner.js"] = files["baner.js"].replace(LEVELS, (_, a) => `${a}[\n${levels.map((l) => `  [\n${l.map((r) => `    "${ok(r)}",`).join("\n")}\n  ],`).join("\n")}\n];`); return true;
}
/** Sætter et felt. Start og låge findes kun én gang, så den gamle flyttes. */
export function paint(level, x, y, t) {
  if (y < 0 || y >= level.length || x < 0 || x >= level[0].length) return level;
  return level.map((r, b) => { let q = t === "S" || t === "L" ? r.replace(t, " ") : r; if (b === y) q = q.slice(0, x) + t + q.slice(x + 1); return q; });
}
export const blankLevel = (w = 32, h = 10) => Array.from({ length: h }, (_, y) => (y >= h - 2 ? "#".repeat(w) : y === h - 3 ? ("  S" + " ".repeat(w - 10) + "o  L").padEnd(w) : " ".repeat(w)));

/** Kan banen gennemføres? Prøver sig frem med spillets egen fysik (uden biller). → { ok, text, at } */
export async function solve(map, files, { limit = 120000, pause = () => new Promise((r) => setTimeout(r)) } = {}) {
  const get = (n, d) => knobs(files).find((k) => k.id === n)?.value ?? d, RUN = get("LØB", 7.4), HOP = get("HOP", 17), G = get("TYNGDE", 44), SPRING = get("FJEDER", 23);
  const at = (a, b) => map[b]?.[a] ?? " ", solid = (a, b) => at(Math.floor(a), Math.floor(b)) === "#", find = (c) => map.flatMap((r, b) => [...r].flatMap((q, a) => (q === c ? [{ x: a + .5, y: b + .5 }] : [])));
  const start = find("S")[0], gems = find("o"), gate = find("L")[0];
  if (!start) return { ok: false, text: "Banen mangler en start" }; if (!gate) return { ok: false, text: "Banen mangler en låge" }; if (!gems.length) return { ok: false, text: "Banen mangler mindst én krystal" };
  gate.gate = true; gate.y += .5;
  const step = (s, dir, jump) => {
    let { x, y, vx, vy, g } = s; const w = .32, h = .82, seen = [];
    for (let i = 0; i < 10; i++) {
      const dt = 1 / 120; vx += (dir * RUN - vx) * Math.min(1, dt * 14); g -= dt; if (jump && g > 0 && i === 0) { vy = -HOP; g = 0; }
      vy = Math.min(24, vy + G * dt * (vy < 0 && !jump ? 2 : 1)); let nx = x + vx * dt; const q = Math.sign(vx);
      if (q && [.05, h / 2, h].some((k) => solid(nx + q * w, y - k))) { nx = q > 0 ? Math.floor(nx + w) - w - .001 : Math.floor(nx - w) + 1 + w + .001; vx = 0; } x = Math.max(w, Math.min(map[0].length - w, nx));
      const ny = y + vy * dt, feet = [x - w + .04, x + w - .04];
      if (vy >= 0) { if (feet.some((a) => solid(a, ny) || (at(Math.floor(a), Math.floor(ny)) === "=" && y <= Math.floor(ny) + .02))) { y = Math.floor(ny); vy = 0; g = .09; } else y = ny; if (at(Math.floor(x), Math.floor(y - .1)) === "T") { vy = -SPRING; g = 0; } }
      else if (feet.some((a) => solid(a, ny - h))) { y = Math.floor(ny - h) + 1 + h; vy = 0; } else y = ny;
      if (y > map.length + 1 || at(Math.floor(x), Math.floor(y - .15)) === "^") return null; seen.push([x, y]);
    }
    return { x, y, vx, vy, g, seen };
  };
  const reach = async (from, goals) => {
    const left = new Set(goals), key = (s) => `${Math.round(s.x * 3)},${Math.round(s.y * 3)},${Math.round(s.vx / 4)},${Math.round(s.vy / 5)},${s.g > 0}`, done = new Set(), queue = [{ ...from, vx: 0, vy: 0, g: 0 }];
    for (let i = 0; i < queue.length && left.size && i < limit; i++) {
      if (i % 3000 === 2999) await pause();
      for (const d of [-1, 0, 1]) for (const j of [false, true]) {
        const s = step(queue[i], d, j); if (!s) continue;
        for (const [x, y] of s.seen) for (const o of left) if (o.gate ? Math.hypot(o.x - x, o.y - y) < .8 : Math.hypot(o.x - x, o.y - y + .45) < .7) { left.delete(o); o.from = { x, y }; }
        const k = key(s); if (!done.has(k)) { done.add(k); delete s.seen; queue.push(s); }
      }
    }
    return [...left];
  };
  const miss = await reach({ x: start.x, y: start.y + .5 }, [...gems, gate]);
  if (miss.length) return { ok: false, text: miss.some((o) => !o.gate) ? "Der er en krystal, man ikke kan nå" : "Man kan ikke nå hen til lågen", at: miss[0] };
  for (const o of gems) if ((await reach(o.from, [{ ...gate }])).length) return { ok: false, text: "Man kan komme til at sidde fast ved en krystal", at: o };
  return { ok: true, text: "Banen kan gennemføres" };
}

// ---------------- Quiz (spoergsmaal.js) ----------------
const QUIZ = /(export const SPOERGSMAAL = )\[[\s\S]*?\n\];/, str = /"(?:[^"\\\n]|\\.)*"/g;
export function readQuiz(files) {
  const src = String(files["spoergsmaal.js"] || ""), m = QUIZ.exec(src); if (!m) return null;
  const list = m[0].split("\n").map((l) => { const q = /\bq: ("(?:[^"\\]|\\.)*")/.exec(l), a = /\bsvar: \[((?:[^\]"]|"(?:[^"\\]|\\.)*")*)\]/.exec(l), f = /\bfordi: ("(?:[^"\\]|\\.)*")/.exec(l); try { return q && a ? { q: JSON.parse(q[1]), svar: (a[1].match(str) || []).map((x) => JSON.parse(x)), fordi: f ? JSON.parse(f[1]) : "" } : null; } catch { return null; } }).filter(Boolean);
  return { list, sek: +(/SEKUNDER = (\d+)/.exec(src)?.[1] || 15), antal: +(/ANTAL = (\d+)/.exec(src)?.[1] || 8) };
}
/** Kun spørgsmål med tekst og mindst to forskellige svar kommer med. Returnerer antallet. */
export function writeQuiz(files, { list, sek, antal }) {
  const src = String(files["spoergsmaal.js"] || ""); if (!QUIZ.test(src)) return 0;
  const t = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n), ok = list.map((x) => ({ q: t(x.q, 160), svar: [...new Set(x.svar.map((s) => t(s, 60)).filter(Boolean))], fordi: t(x.fordi, 200), first: t(x.svar[0], 60) })).filter((x) => x.q && x.first && x.svar.length >= 2); if (!ok.length) return 0;
  const n = (v, a, b, d) => Math.min(b, Math.max(a, Math.round(+v) || d));
  files["spoergsmaal.js"] = src.replace(/SEKUNDER = \d+/, `SEKUNDER = ${n(sek, 5, 120, 15)}`).replace(/ANTAL = \d+/, `ANTAL = ${n(antal, 1, 50, 8)}`)
    .replace(QUIZ, (_, a) => `${a}[\n${ok.map((x) => `  { q: ${JSON.stringify(x.q)}, svar: ${JSON.stringify(x.svar)}, fordi: ${JSON.stringify(x.fordi)} },`).join("\n")}\n];`); return ok.length;
}
export function quizMessages(topic, n = 6) {
  return [{ role: "system", content: `Du laver quizspørgsmål på dansk. Brug kun sikker, almindelig viden, som ikke ændrer sig. Er du i tvivl om et svar, så vælg et andet spørgsmål. Ét svar er entydigt rigtigt, tre er tydeligt forkerte. Svar KUN med JSON: {"list":[{"q":"spørgsmål?","svar":["det rigtige","forkert","forkert","forkert"],"fordi":"kort forklaring"}]} med ${n} spørgsmål.` }, { role: "user", content: `Emne: ${String(topic).slice(0, 300)}` }];
}
export function parseQuiz(text) {
  let j; try { j = JSON.parse(String(text).match(/\{[\s\S]*\}/)[0]); } catch { return []; }
  return (Array.isArray(j.list) ? j.list : []).filter((x) => typeof x?.q === "string" && Array.isArray(x.svar) && x.svar.length >= 2 && x.svar.every((s) => ["string", "number"].includes(typeof s))).slice(0, 12).map((x) => ({ q: x.q, svar: x.svar.slice(0, 4).map(String), fordi: typeof x.fordi === "string" ? x.fordi : "", ny: true }));
}
