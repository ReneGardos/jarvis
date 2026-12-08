// Jarvis træner sig selv i at måle huse: hver gang en måling kan tjekkes mod en facitkilde (dit eget omrids, eller to uafhængige
// kilder der er enige: BBR, kortets omrids, salgsopstillingen), gemmes afvigelsen. Næste måling bruger den lærte korrektion og de
// indstillinger, der har ramt bedst. Rene funktioner – lageret ligger i state.settings.husLaering (synkroniseres med kontoen).

export const PARAMS = [
  { key: "std", tol: 0.032, step: 0.22, navn: "standard" },
  { key: "stram", tol: 0.022, step: 0.16, navn: "stram (ens tagfarve)" },
  { key: "bred", tol: 0.045, step: 0.3, navn: "bred (plettet/gammelt tag)" },
  { key: "kant", tol: 0.032, step: 0.13, navn: "skarp kant (lyst tag mod fliser)" },
];
const med = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const pct = (a, b) => (a && b ? Math.abs(a - b) / b : null);
const r1 = (x) => Math.round(x * 10) / 10;

/** Facit for husets bebyggede areal: dit eget omrids, ellers to uafhængige kilder der er enige inden for 8 %. Ellers null (der læres ikke). */
export function truthOf({ manuel, bbr, kort, plan } = {}) {
  if (manuel > 10) return { m2: manuel, kilde: "dit omrids", vaegt: 3 };
  const src = [["BBR", bbr], ["kortet", kort], ["plantegningen", plan]].filter(([, v]) => v > 10);
  for (let i = 0; i < src.length; i++) for (let j = i + 1; j < src.length; j++)
    if (pct(src[i][1], src[j][1]) <= 0.08) return { m2: (src[i][1] + src[j][1]) / 2, kilde: `${src[i][0]} + ${src[j][0]}`, vaegt: 1 };
  return null;
}

/** Gem en måling med facit. Én pr. adresse (nyeste vinder), højst 120. Returnerer et nyt lager. */
export function learn(store, s) {
  if (!s?.truth || !s.adr) return store || { v: 1, samples: [] };
  const samples = [...(store?.samples || []).filter((x) => x.adr !== s.adr), { ...s, t: s.t || Date.now() }].slice(-120);
  return { v: 1, samples };
}

/** Hvad har Jarvis lært? Korrektion af luftfoto-målingen, bedste indstillinger først, og hvor præcis hver kilde har været. */
export function calibration(store) {
  const S = store?.samples || [], w = (x) => x.vaegt || 1, rep = (xs, f) => xs.flatMap((x) => Array(w(x)).fill(f(x)));
  const seg = S.filter((x) => x.seg > 10), osm = S.filter((x) => x.kort > 10), bbr = S.filter((x) => x.bbr > 10 && x.kilde === "dit omrids");
  const ratio = med(rep(seg, (x) => x.truth / x.seg));
  const segScale = seg.length >= 3 && ratio ? Math.min(1.25, Math.max(0.8, ratio)) : 1;
  const err = (xs, f) => (xs.length ? r1(med(xs.map((x) => pct(f(x), x.truth))) * 100) : null);
  // indstillinger: gennemsnitlig afvigelse pr. nøgle (alle forsøg gemmes i x.forsoeg = { key: areal })
  const score = {};
  for (const x of S) for (const [k, a] of Object.entries(x.forsoeg || {})) { if (!(a > 10)) continue; (score[k] ||= []).push(pct(a * segScale, x.truth)); }
  const order = PARAMS.map((p) => ({ key: p.key, fejl: score[p.key]?.length >= 2 ? med(score[p.key]) : 0.5, n: score[p.key]?.length || 0 })).sort((a, b) => a.fejl - b.fejl).map((x) => x.key);
  return { n: S.length, segScale: Math.round(segScale * 1000) / 1000, order, fejl: { luftfoto: err(seg, (x) => x.seg * segScale), raa: err(seg, (x) => x.seg), kort: err(osm, (x) => x.kort), bbr: err(bbr, (x) => x.bbr) },
    // hvor meget stoler vi på hver kilde (0..1) – bruges når kilderne er uenige
    tillid: { luftfoto: seg.length >= 3 ? Math.max(0.2, 1 - (err(seg, (x) => x.seg * segScale) || 15) / 25) : 0.6, kort: osm.length >= 3 ? Math.max(0.2, 1 - (err(osm, (x) => x.kort) || 8) / 25) : 0.75 } };
}

/** Skalér et omrids om sit tyngdepunkt, så arealet ganges med k. */
export function scaleRing(ring, k) {
  if (!ring?.length || !k || Math.abs(k - 1) < 0.004) return ring;
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cy = ring.reduce((s, p) => s + p[1], 0) / ring.length, f = Math.sqrt(k);
  return ring.map((p) => [cx + (p[0] - cx) * f, cy + (p[1] - cy) * f]);
}

/**
 * Krydstjek: sæt kilderne op mod hinanden. Returnerer rækker med afvigelse fra det mest sandsynlige tal, en samlet tillid og hvad der stikker ud.
 * src: { bebygget: { BBR, Kortet, Luftfotoet, Plantegningen, "Dit omrids" }, bolig: { BBR, Salgsopstillingen, Plantegningen }, andet: { vaerelser: {BBR, Salgsopstillingen, Plantegningen}, … } }
 */
export function crossCheck(src = {}) {
  const group = (navn, o, enhed, tol) => {
    const rows = Object.entries(o || {}).filter(([, v]) => v > 0).map(([kilde, v]) => ({ kilde, v }));
    if (!rows.length) return null;
    const m = rows.find((r) => r.kilde === "Dit omrids")?.v ?? med(rows.map((r) => r.v));
    for (const r of rows) { r.afv = Math.round((r.v / m - 1) * 100); r.ok = Math.abs(r.v - m) <= Math.max(tol * m, enhed === "" ? 0 : 2); }
    return { navn, enhed, bedst: r1(m), rows, enig: rows.length >= 2 && rows.every((r) => r.ok), ude: rows.filter((r) => !r.ok).map((r) => r.kilde) };
  };
  const grupper = [group("Bebygget areal", src.bebygget, "m²", 0.1), group("Boligareal", src.bolig, "m²", 0.08), group("Værelser", src.vaerelser, "", 0.01), group("Etager", src.etager, "", 0.01), group("Byggeår", src.byggeaar, "", 0.001)].filter(Boolean);
  const multi = grupper.filter((g) => g.rows.length >= 2), enige = multi.filter((g) => g.enig).length;
  const tillid = multi.length ? Math.round((enige / multi.length) * 100) : null;
  const noter = multi.filter((g) => !g.enig).map((g) => `${g.navn}: ${g.ude.join(" og ")} afviger (${g.rows.map((r) => `${r.kilde} ${r.v}${g.enhed ? " " + g.enhed : ""}`).join(", ")})`);
  return { grupper, tillid, noter, tekst: tillid == null ? "Kun én kilde – kan ikke krydstjekkes" : tillid === 100 ? `Alle ${multi.length} krydstjek stemmer` : `${enige} af ${multi.length} krydstjek stemmer` };
}

export function crossCheckHTML(cc, cal, esc = (s) => String(s)) {
  if (!cc?.grupper?.length) return "";
  const row = (g) => `<tr><th>${esc(g.navn)}</th><td>${g.rows.map((r) => `<span class="kx ${r.ok ? "ok" : "bad"}">${esc(r.kilde)} <b>${String(r.v).replace(".", ",")}${g.enhed ? " " + g.enhed : ""}</b>${g.rows.length > 1 && r.afv ? ` <i>${r.afv > 0 ? "+" : ""}${r.afv} %</i>` : ""}</span>`).join("")}</td></tr>`;
  const l = cal?.n ? `<small class="muted">🧠 Lært af ${cal.n} hus${cal.n === 1 ? "" : "e"}${cal.fejl?.luftfoto != null ? ` · luftfoto-målingen rammer nu inden for ${String(cal.fejl.luftfoto).replace(".", ",")} %${cal.fejl.raa != null && cal.fejl.raa > cal.fejl.luftfoto ? ` (før ${String(cal.fejl.raa).replace(".", ",")} %)` : ""}` : ""}${cal.segScale !== 1 ? ` · korrektion ×${String(cal.segScale).replace(".", ",")}` : ""}</small>` : `<small class="muted">🧠 Jarvis lærer af hvert hus, hvor to kilder er enige, eller hvor du selv retter omridset.</small>`;
  return `<div class="kx-box"><b>🔎 Krydstjek${cc.tillid != null ? ` – ${esc(cc.tekst)}` : ""}</b><table class="kx-tab">${cc.grupper.map(row).join("")}</table>${l}</div>`;
}
