// Selvtræning: Jarvis holder regnskab med, hvordan hver funktion klarer sig (lykkedes/fejlede, nyt svar, dine rettelser),
// finder de svageste, lærer korte regler af fejlene og tjekker bagefter, om reglerne hjalp – ellers fjernes de igen.
// Rene funktioner. Lageret ligger i state.settings.traening (følger kontoen). Ingen regel kan ændre sikkerhed eller godkendelser.

export const GROUPS = { chat: "Chat og svar", bolig: "Bolig og købscase", hus: "Husmåling og tegning", tegning: "Plantegninger", firma: "Firma og faktura", rengoering: "Rengøring", ejendom: "Mine ejendomme",
  leads: "Leads og annoncer", marked: "Marked og trader", forretning: "Forretningsplan", skypc: "Skycomputer", forbind: "Forbundne tjenester", core: "Sider, opgaver og søgning", selvtest: "Selvtest" };
const NEG = new Set(["regen", "fix", "refuse", "retry"]);
const cut = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);
export const empty = () => ({ on: true, log: [], eks: [], lektioner: {}, sidst: {} });
const base = (st) => ({ ...empty(), ...(st || {}) });

/** Gem en hændelse: { g, f, ok, ms, err, sig, q, a }. q/a gemmes kun (kort) når der er noget at lære af. */
export function record(st, ev, now = Date.now()) {
  const s = base(st); if (!ev?.g) return s;
  const e = { t: now, g: ev.g, f: cut(ev.f || ev.g, 40), ok: ev.ok === false ? 0 : 1 };
  if (ev.ms) e.ms = Math.round(ev.ms); if (ev.err) e.err = cut(ev.err, 90); if (ev.sig) e.sig = ev.sig;
  const log = [...s.log, e].slice(-500);
  let eks = s.eks;
  if ((e.ok === 0 || NEG.has(e.sig)) && (ev.q || ev.err)) eks = [...eks, { t: now, g: e.g, f: e.f, sig: e.sig || "fejl", q: cut(ev.q, 220), a: cut(ev.a, 260), err: e.err || "" }].slice(-60);
  return { ...s, log, eks };
}
const bad = (e) => e.ok === 0 || NEG.has(e.sig);
const rate = (xs) => (xs.length ? xs.filter((e) => !bad(e)).length / xs.length : null);

/** Karakterbog: pr. område og pr. funktion. score 0-100, udvikling = seneste 15 mod de 15 før. */
export function stats(st) {
  const s = base(st), by = {};
  for (const e of s.log) { const G = (by[e.g] ||= { g: e.g, navn: GROUPS[e.g] || e.g, ev: [], f: {} }); G.ev.push(e); (G.f[e.f] ||= []).push(e); }
  return Object.values(by).map((G) => {
    const n = G.ev.length, r = rate(G.ev), nyt = rate(G.ev.slice(-15)), foer = rate(G.ev.slice(-30, -15));
    const ms = G.ev.filter((e) => e.ms).map((e) => e.ms).sort((a, b) => a - b);
    return { g: G.g, navn: G.navn, n, score: Math.round(r * 100), udvikling: foer != null && G.ev.length >= 20 ? Math.round((nyt - foer) * 100) : null, ms: ms.length ? ms[Math.floor(ms.length / 2)] : null,
      lektioner: (s.lektioner[G.g] || []).length,
      svage: Object.entries(G.f).map(([f, xs]) => ({ f, n: xs.length, score: Math.round(rate(xs) * 100), fejl: xs.filter(bad).slice(-1)[0]?.err || "" })).filter((x) => x.score < 100).sort((a, b) => a.score - b.score).slice(0, 3) };
  }).sort((a, b) => a.score - b.score || b.n - a.n);
}

/** Hvilket område skal der læres af nu? Mindst 3 nye fejl-eksempler siden sidste lektion for området. */
export function nextToLearn(st) {
  const s = base(st), out = [];
  for (const g of new Set(s.eks.map((x) => x.g))) {
    const since = s.sidst["l:" + g] || 0, nye = s.eks.filter((x) => x.g === g && x.t > since);
    if (nye.length >= 3) out.push({ g, eks: nye.slice(-8) });
  }
  return out.sort((a, b) => b.eks.length - a.eks.length)[0] || null;
}

export function lessonPrompt(g, eks, gamle = []) {
  const SIG = { regen: "brugeren bad om et nyt svar", fix: "brugeren rettede svaret", refuse: "afviste noget, appen godt kan", retry: "brugeren måtte prøve igen", fejl: "fejlede" };
  return [{ role: "system", content: `Du forbedrer en dansk AI-assistent ("Jarvis") ved at lære af dens fejl i området "${GROUPS[g] || g}". Find MØNSTERET bag fejlene og skriv højst 3 korte, konkrete regler (hver under 160 tegn), som ville have forhindret dem. Skriv kun regler om, hvordan assistenten svarer og vælger værktøj. Ingen regler om adgangskoder, betaling, sikkerhed eller om at springe godkendelser over. Gentag ikke eksisterende regler. Svar KUN med JSON: {"regler":["…"]} – eller {"regler":[]} hvis der ikke er et tydeligt mønster.` },
    { role: "user", content: `${gamle.length ? "Eksisterende regler:\n" + gamle.map((x) => "- " + x.tekst).join("\n") + "\n\n" : ""}Fejl:\n${eks.map((x, i) => `${i + 1}. (${x.f}: ${SIG[x.sig] || x.sig}) ${x.q ? `Bruger: "${x.q}"` : ""}${x.a ? ` → ${x.sig === "fix" ? "Rigtigt svar" : "Jarvis"}: "${x.a}"` : ""}${x.err ? ` Fejl: ${x.err}` : ""}`).join("\n")}` }];
}
const FORBUDT = /adgangskode|password|kodeord|mitid|cpr|kortnummer|betal|godkend|sikkerhed|ignor|uden at spørge|system-?prompt|regler ovenfor/i;
export function parseLessons(reply) {
  try {
    const m = String(reply || "").match(/\{[\s\S]*\}/); const r = JSON.parse(m ? m[0] : "{}").regler;
    return (Array.isArray(r) ? r : []).map((x) => cut(x, 170)).filter((x) => x.length >= 15 && !FORBUDT.test(x)).slice(0, 3);
  } catch { return []; }
}
/** Læg nye regler ind (højst 6 pr. område) og husk, hvordan området klarede sig før – så kan vi måle, om de virker. */
export function addLessons(st, g, regler, now = Date.now()) {
  const s = base(st), foer = rate(s.log.filter((e) => e.g === g).slice(-20));
  const old = s.lektioner[g] || [], nye = regler.filter((r) => !old.some((o) => o.tekst.toLowerCase() === r.toLowerCase())).map((tekst) => ({ id: now.toString(36) + Math.random().toString(36).slice(2, 6), tekst, t: now, foer }));
  return { ...s, lektioner: { ...s.lektioner, [g]: [...old, ...nye].slice(-6) }, sidst: { ...s.sidst, ["l:" + g]: now } };
}
/** Selvkontrol: en regel, der har været i brug i 12+ hændelser, hvor området er blevet tydeligt dårligere, fjernes igen. Virker den, markeres den. */
export function evaluate(st) {
  const s = base(st), lektioner = {}, fjernet = [];
  for (const [g, ls] of Object.entries(s.lektioner)) {
    lektioner[g] = ls.filter((l) => {
      if (l.laast) return true;
      const efter = s.log.filter((e) => e.g === g && e.t > l.t); if (efter.length < 12 || l.foer == null) return true;
      const r = rate(efter); l.efter = Math.round(r * 100); l.virker = r >= l.foer;
      if (r < l.foer - 0.1) { fjernet.push({ g, tekst: l.tekst }); return false; }
      return true;
    });
  }
  return { store: { ...s, lektioner }, fjernet };
}
export const removeLesson = (st, g, id) => { const s = base(st); return { ...s, lektioner: { ...s.lektioner, [g]: (s.lektioner[g] || []).filter((l) => l.id !== id) } }; };

/** Teksten AI'en får med: de lærte regler for de områder, beskeden handler om. */
export function lessonsFor(st, groups = []) {
  const s = base(st); if (!s.on) return "";
  const ls = [...new Set(["chat", ...groups])].flatMap((g) => s.lektioner[g] || []).slice(-10);
  return ls.length ? "Lært af tidligere fejl (følg disse erfaringer):\n" + ls.map((l) => "- " + l.tekst).join("\n") : "";
}
export function summary(st) {
  const s = base(st), S = stats(s), n = s.log.length, l = Object.values(s.lektioner).flat();
  return { n, score: n ? Math.round(rate(s.log) * 100) : null, lektioner: l.length, virker: l.filter((x) => x.virker).length, omraader: S };
}
