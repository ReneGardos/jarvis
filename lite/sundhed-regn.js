// Health & Performance – regnekernen. Kun rene funktioner: ingen skærm, intet net, ingen AI.
// Alt gemmes som poster i state.health (se docs/SUNDHED.md). Formlernes kilder står i KILDER.
export const KILDER = {
  mifflin: { navn: "Mifflin m.fl. 1990 (hvilestofskifte)", url: "https://pubmed.ncbi.nlm.nih.gov/2305711/" },
  protein: { navn: "Morton m.fl. 2018 (protein og styrketræning, meta-analyse)", url: "https://pubmed.ncbi.nlm.nih.gov/28698222/" },
  volumen: { navn: "Schoenfeld m.fl. 2017 (sæt pr. uge og muskelvækst, meta-analyse)", url: "https://pubmed.ncbi.nlm.nih.gov/27433992/" },
  volumen2: { navn: "Baz-Valle m.fl. 2022 (12-20 sæt pr. uge, trænede)", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC8884877" },
};
export const MAAL = {
  byg: { navn: "Muskelopbygning", kcal: 0.08, protein: 1.8, fedt: 0.28 }, fedttab: { navn: "Fedttab", kcal: -0.17, protein: 2.0, fedt: 0.28 },
  recomp: { navn: "Mere muskel, mindre fedt", kcal: -0.03, protein: 2.0, fedt: 0.28 }, hold: { navn: "Hold vægten", kcal: 0, protein: 1.6, fedt: 0.3 },
  styrke: { navn: "Styrke", kcal: 0.05, protein: 1.8, fedt: 0.28 }, udhold: { navn: "Udholdenhed", kcal: 0.03, protein: 1.6, fedt: 0.25 },
  sport: { navn: "Sportspræstation", kcal: 0.03, protein: 1.7, fedt: 0.27 }, sund: { navn: "Sund hverdag", kcal: 0, protein: 1.2, fedt: 0.32 },
  konkurrence: { navn: "Konkurrenceforberedelse", kcal: -0.15, protein: 2.2, fedt: 0.25 },
};
export const ARBEJDE = { stille: ["Stillesiddende", 1.4], let: ["Stående eller gående", 1.55], haardt: ["Fysisk hårdt", 1.75] };
export const DAGE = ["Mandag", "Tirsdag", "Onsdag", "Torsdag", "Fredag", "Lørdag", "Søndag"];
export const SAERLIGT = { gravid: "Gravid eller ammer", spis: "Har eller har haft en spiseforstyrrelse", sygdom: "Har en sygdom (fx hjerte, nyre, diabetes)", medicin: "Tager medicin", allergi: "Har alvorlig allergi" };
const KG = 7700;                                       // kcal pr. kg kropsvægt – en tommelfingerregel, ikke en naturlov
export const num = (v) => { if (v === "" || v == null) return null; const n = typeof v === "number" ? v : parseFloat(String(v).replace(/\s/g, "").replace(",", ".")); return Number.isFinite(n) ? n : null; };
export const rund = (v, d = 0) => { const k = 10 ** d; return Math.round(v * k) / k; };
export const tal = (v, d = 0) => (v == null || !Number.isFinite(+v) ? "–" : (+v).toLocaleString("da-DK", { minimumFractionDigits: 0, maximumFractionDigits: d }));
const klem = (v, a, b) => Math.max(a, Math.min(b, v)), snit = (l) => l.reduce((a, b) => a + b, 0) / (l.length || 1);
const median = (l) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

// ---------------- datoer (altid lokal dag som ÅÅÅÅ-MM-DD) ----------------
export const dag = (d = new Date()) => { const x = d instanceof Date ? d : new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
const som = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d, 12); };
export const plusDage = (s, n) => { const d = som(s); d.setDate(d.getDate() + n); return dag(d); };
export const dageMellem = (a, b) => Math.round((som(b) - som(a)) / 864e5);
export const ugedag = (s) => (som(s).getDay() + 6) % 7;            // 0 = mandag
export const mandag = (s = dag()) => plusDage(s, -ugedag(s));
export const visDato = (s) => som(s).toLocaleDateString("da-DK", { day: "numeric", month: "short" });

// ---------------- poster ----------------
export const af = (H, slags) => (H || []).filter((x) => x?.slags === slags);
export const profilAf = (H) => (H || []).find((x) => x?.id === "profil") || null;
export const efterDato = (H, slags) => af(H, slags).filter((x) => x.dato).sort((a, b) => (a.dato < b.dato ? -1 : a.dato > b.dato ? 1 : 0));
/** Seneste kendte værdi af et mål, fx "vaegt" → { v, dato, kilde }. */
export function seneste(H, felt, slags = "krop") { const l = efterDato(H, slags).filter((x) => num(x[felt]) != null), x = l.at(-1); return x ? { v: num(x[felt]), dato: x.dato, kilde: x.kilde || "maalt" } : null; }
/** Indsæt eller ret en post (samme id flettes). Muterer listen og giver posten. */
export function gemPost(H, post, nu = Date.now()) { const i = H.findIndex((x) => x?.id === post.id), p = { ...(i < 0 ? { createdAt: nu } : H[i]), ...post, updatedAt: nu }; if (i < 0) H.push(p); else H[i] = p; return p; }

// ---------------- hvad må Jarvis regne på? ----------------
/** Grænser ud fra profilen. lukket = kostmål, vægt og træningsplaner er slået fra. Ren funktion. */
export function graenser(p) {
  const s = p?.saerligt || [], raad = [], b = p && bmi(p.vaegt, p.hoejde); let lukket = "", underskud = true;
  if (s.includes("spis")) lukket = "spis"; else if (s.includes("gravid")) lukket = "gravid"; else if (p?.alder != null && p.alder < 18) lukket = "ung";
  if (b != null && b < 18.5) { underskud = false; raad.push("Dit BMI er under 18,5. Jarvis laver ikke en plan for vægttab. Tal med din læge, hvis du taber dig uden at ville det."); }
  else if (b != null && b < 20 && MAAL[p.maal]?.kcal < 0) { underskud = false; raad.push("Du vejer i forvejen lidt til din højde. Jarvis lægger derfor ikke et kalorieunderskud ind."); }
  if (s.includes("sygdom")) raad.push("Du har oplyst en sygdom. Vis planen til din læge eller en autoriseret klinisk diætist, før du følger den.");
  if (s.includes("medicin")) raad.push("Du tager medicin. Spørg læge eller apotek, før du begynder på et kosttilskud.");
  if (s.includes("allergi")) raad.push("Læs altid varedeklarationen selv. Jarvis kan ikke garantere, at en opskrift er fri for spor af allergener.");
  if (p?.maal === "konkurrence") raad.push("Konkurrenceforberedelse med lav fedtprocent bør følges af en fagperson.");
  return { lukket, underskud, raad };
}
export const bmi = (kg, cm) => (num(kg) && num(cm) ? rund(kg / (cm / 100) ** 2, 1) : null);
export const BMI_NOTE = "BMI skelner ikke mellem muskler og fedt. Det siger kun lidt om en person, der styrketræner.";
/** Det, der mangler, før der kan regnes. */
export const mangler = (p) => [["alder", "alder"], ["koen", "køn (til formlen)"], ["hoejde", "højde"], ["vaegt", "vægt"], ["maal", "mål"]].filter(([k]) => p?.[k] == null || p[k] === "").map(([, l]) => l);

// ---------------- energi ----------------
/** Hvilestofskifte: Katch-McArdle, når fedtprocenten er målt, ellers Mifflin-St Jeor. */
export function bmr(p) {
  const kg = num(p.vaegt), cm = num(p.hoejde), aar = num(p.alder), f = num(p.fedt); if (!kg) return null;
  if (f != null && f >= 4 && f <= 60) return Math.round(370 + 21.6 * kg * (1 - f / 100));
  if (!cm || aar == null) return null;
  return Math.round(10 * kg + 6.25 * cm - 5 * aar + (p.koen === "k" ? -161 : p.koen === "m" ? 5 : -78));
}
/** Netto-kcal for et træningspas oven i dagen. Styrke ca. 4 MET netto, kondition ca. 6. */
export const pasKcal = (kg, min, slags = "styrke") => Math.round((slags === "kondi" ? 6 : 4) * kg * (min / 60));
/** Hvad slags dag er det? ud fra profilens træningsdage og hårde arbejdsdage. */
export function dagstype(p, d) { return { traener: (p.traeningsdage || []).includes(d), haard: (p.haardeDage || []).includes(d) || (p.arbejde === "haardt" && !(p.haardeDage || []).length && d < 5) }; }
/** Energiforbrug på en ugedag (0-6). justering = Jarvis' lærte korrektion i kcal. */
export function dagForbrug(p, d) {
  const b = bmr(p); if (!b) return null; const t = dagstype(p, d);
  const pal = t.haard ? ARBEJDE.haardt[1] : (ARBEJDE[p.arbejde === "haardt" ? "stille" : p.arbejde] || ARBEJDE.stille)[1];
  return Math.round(b * pal + (t.traener ? pasKcal(num(p.vaegt), num(p.tid) || 60, ["udhold"].includes(p.maal) ? "kondi" : "styrke") : 0) + (num(p.justering) || 0));
}
export const tdee = (p) => { const l = DAGE.map((_, d) => dagForbrug(p, d)); return l.some((x) => x == null) ? null : Math.round(snit(l)); };
/** Protein regnes af en vægt, der ikke løber løbsk ved højt BMI. */
const proteinVaegt = (p) => { const kg = num(p.vaegt), h = num(p.hoejde) / 100, top = 27 * h * h; return h && kg > top ? top + (kg - top) * 0.25 : kg; };
/** Dagens mål: kcal, protein, kulhydrat, fedt, fibre og væske. d = ugedag, eller null for ugens gennemsnit. null = kan eller må ikke regnes. */
export function dagsmaal(p, d = null) {
  const m = MAAL[p?.maal], g = graenser(p); if (!m || g.lukket || mangler(p).length) return null;
  const b = bmr(p), forbrug = d == null ? tdee(p) : dagForbrug(p, d), kg = num(p.vaegt); if (!forbrug) return null;
  let delta = Math.round(forbrug * m.kcal);
  if (delta > 350) delta = 350;
  if (delta < 0) { if (!g.underskud) delta = 0; delta = Math.max(delta, -Math.round(kg * KG * 0.007 / 7)); }      // højst ca. 0,7 % af vægten om ugen
  const kcal = Math.max(Math.round((forbrug + delta) / 10) * 10, b), protein = Math.round(proteinVaegt(p) * (num(p.proteinPrKg) || m.protein));
  const fedt = Math.round(Math.max(kcal * m.fedt / 9, 0.8 * proteinVaegt(p))), kulhydrat = Math.max(0, Math.round((kcal - protein * 4 - fedt * 9) / 4));
  return { kcal, protein, kulhydrat, fedt, fiber: Math.max(25, Math.round(kcal * 4.184 / 1000 * 3)), vaeske: rund((kg * 33 + (d == null || dagstype(p, d).traener ? 500 : 0)) / 1000, 1), forbrug, bmr: b, delta: kcal - forbrug };
}

// ---------------- mad ----------------
export const NUL = [0, 0, 0, 0, 0];                    // [kcal, protein, kulhydrat, fedt, fibre]
export const laeg = (l) => l.reduce((a, n) => a.map((x, i) => x + (n?.[i] || 0)), [...NUL]);
export const gange = (n, k) => n.map((x) => x * k);
export const madPaa = (H, dato) => af(H, "mad").filter((x) => x.dato === dato);
export const indtag = (H, dato) => laeg(madPaa(H, dato).map((x) => x.n));
export const energiandel = (n) => { const e = n[1] * 4 + n[2] * 4 + n[3] * 9; return e ? { protein: Math.round(n[1] * 400 / e), kulhydrat: Math.round(n[2] * 400 / e), fedt: Math.round(n[3] * 900 / e) } : null; };

// ---------------- vægt over tid ----------------
/** Ret linje gennem punkterne [[x, y]] → { a, b } (y = a + b·x). */
export function linje(pts) { const n = pts.length; if (n < 2) return null; const mx = snit(pts.map((p) => p[0])), my = snit(pts.map((p) => p[1])), sxx = pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0); if (!sxx) return null; const b = pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / sxx; return { a: my - b * mx, b }; }
/** Vægtens retning: kg pr. uge over de seneste `vindue` dage. Kræver mindst 4 vejninger over 10 dage. */
export function vaegtTrend(H, idag = dag(), vindue = 28) {
  const l = efterDato(H, "krop").filter((x) => num(x.vaegt) && dageMellem(x.dato, idag) <= vindue && x.dato <= idag);
  if (l.length < 4 || dageMellem(l[0].dato, l.at(-1).dato) < 10) return { nok: false, antal: l.length };
  const f = linje(l.map((x) => [dageMellem(l[0].dato, x.dato), num(x.vaegt)]));
  return { nok: true, antal: l.length, dage: dageMellem(l[0].dato, l.at(-1).dato), kgUge: rund(f.b * 7, 2), nu: rund(f.a + f.b * dageMellem(l[0].dato, l.at(-1).dato), 1), pct: rund(f.b * 700 / snit(l.map((x) => num(x.vaegt))), 2) };
}
/** Det målte forbrug: det, du har spist, minus det, vægten har ændret sig. Kræver mindst 10 fulde maddage. */
export function maaltForbrug(H, p, idag = dag(), vindue = 28) {
  const t = vaegtTrend(H, idag, vindue), b = bmr(p || {}) || 1400; if (!t.nok) return null;
  const dage = [...new Set(af(H, "mad").map((x) => x.dato))].filter((d) => d < idag && dageMellem(d, idag) <= vindue).map((d) => indtag(H, d)[0]).filter((k) => k >= b * 0.7);
  if (dage.length < 10) return null;
  return { kcal: Math.round((snit(dage) - t.kgUge / 7 * KG) / 10) * 10, dage: dage.length, spist: Math.round(snit(dage)) };
}
/** Tre fremskrivninger af vægten: som nu, efter planen og halvt tempo. */
export function scenarier(H, p, idag = dag(), uger = 12) {
  const v = seneste(H, "vaegt")?.v ?? num(p?.vaegt), m = dagsmaal(p), t = vaegtTrend(H, idag); if (!v) return [];
  const plan = m ? m.delta * 7 / KG : 0, out = [];
  if (t.nok) out.push({ navn: "Hvis du fortsætter som nu", kgUge: t.kgUge });
  if (m) out.push({ navn: "Hvis du følger planen", kgUge: rund(plan, 2) }, { navn: "Hvis du følger den halvt", kgUge: rund(plan / 2, 2) });
  const mv = num(p?.maalvaegt);
  return out.map((s) => ({ ...s, slut: rund(v + s.kgUge * uger, 1), uger, tilMaal: mv && s.kgUge && Math.sign(mv - v) === Math.sign(s.kgUge) ? Math.ceil((mv - v) / s.kgUge) : null }));
}

// ---------------- træning ----------------
/** Beregnet 1RM (Epley). Kun for højst 12 gentagelser, ellers bliver skønnet for usikkert. */
export const e1rm = (kg, reps) => (kg > 0 && reps >= 1 && reps <= 12 ? rund(reps === 1 ? kg : kg * (1 + reps / 30), 1) : null);
export const saetOk = (s) => s && s.ok !== false && num(s.reps) > 0;
const bedst = (o) => Math.max(0, ...(o.saet || []).filter(saetOk).map((s) => e1rm(num(s.kg) || 0, num(s.reps)) || 0));
export const pasVolumen = (t) => Math.round((t.oevelser || []).reduce((a, o) => a + (o.saet || []).filter(saetOk).reduce((b, s) => b + (num(s.kg) || 0) * num(s.reps), 0), 0));
/** Historik for en øvelse: [{ dato, bedst, tung, saet }]. */
export const historik = (H, id) => efterDato(H, "traening").flatMap((t) => { const o = (t.oevelser || []).filter((x) => x.id === id && (x.saet || []).some(saetOk)); if (!o.length) return []; const saet = o.flatMap((x) => x.saet).filter(saetOk); return [{ dato: t.dato, bedst: Math.max(...o.map(bedst)), tung: Math.max(...saet.map((s) => num(s.kg) || 0)), reps: Math.max(...saet.map((s) => num(s.reps))), saet }]; });
/** Rekorder pr. øvelse: tungeste løft og højeste beregnede 1RM (uden kg: flest gentagelser). */
export function rekorder(H) { const out = {}; for (const t of efterDato(H, "traening")) for (const o of t.oevelser || []) for (const s of (o.saet || []).filter(saetOk)) { const r = (out[o.id] ||= { id: o.id, kg: 0, e1rm: 0, reps: 0 }), kg = num(s.kg) || 0, e = e1rm(kg, num(s.reps)) || 0; if (kg > r.kg) { r.kg = kg; r.kgReps = num(s.reps); r.dato = t.dato; } if (e > r.e1rm) { r.e1rm = e; r.e1rmDato = t.dato; } if (num(s.reps) > r.reps) r.reps = num(s.reps); } return out; }
/** Er dette pas bedre end alt før? → øvelser med ny rekord. */
export function nyeRekorder(H, pas) { const foer = rekorder((H || []).filter((x) => x.id !== pas.id && !(x.slags === "traening" && x.dato > pas.dato))), nu = rekorder([{ ...pas, slags: "traening" }]); return Object.values(nu).filter((r) => foer[r.id] && (r.e1rm > foer[r.id].e1rm || r.kg > foer[r.id].kg || (!r.kg && r.reps > foer[r.id].reps))).map((r) => ({ ...r, foer: foer[r.id] })); }
/** Hårde sæt pr. muskel i en periode. En hjælpemuskel tæller halvt. EX = øvelser pr. id. */
export function saetPrMuskel(H, EX, fra, til) { const out = {}; for (const t of efterDato(H, "traening")) if (t.dato >= fra && t.dato <= til) for (const o of t.oevelser || []) { const e = EX[o.id], n = (o.saet || []).filter(saetOk).length; if (!e) continue; for (const m of e.prim) out[m] = (out[m] || 0) + n; for (const m of e.sek || []) out[m] = (out[m] || 0) + n / 2; } return out; }
/** Øvelser, der står stille: mindst fire pas over tre uger, og de seneste tre er ikke bedre end det før. */
export function staarStille(H, idag = dag()) { const ids = new Set(af(H, "traening").flatMap((t) => (t.oevelser || []).map((o) => o.id))); return [...ids].filter((id) => { const h = historik(H, id).filter((x) => x.bedst && dageMellem(x.dato, idag) <= 70); if (h.length < 5 || dageMellem(h[0].dato, h.at(-1).dato) < 21) return false; const nye = h.slice(-3), gl = h.slice(0, -3); return Math.max(...nye.map((x) => x.bedst)) <= Math.max(...gl.map((x) => x.bedst)) * 1.005; }); }
export function ugeTraening(H, idag = dag()) { const m = mandag(idag), l = efterDato(H, "traening").filter((t) => t.dato >= m && t.dato <= plusDage(m, 6)); return { antal: l.length, minutter: l.reduce((a, t) => a + (num(t.min) || 0), 0), volumen: l.reduce((a, t) => a + pasVolumen(t), 0), saet: l.reduce((a, t) => a + (t.oevelser || []).reduce((b, o) => b + (o.saet || []).filter(saetOk).length, 0), 0) }; }

// ---------------- søvn og restitution ----------------
const belast = (t) => (num(t.min) || 45) * (num(t.rpe) || 6);
/** Belastning de seneste 7 dage mod ugesnittet i de 28 dage før. Kræver fire ugers historik. */
export function belastning(H, idag = dag()) { const l = efterDato(H, "traening").filter((t) => t.dato <= idag), sum = (fra, til) => l.filter((t) => { const d = dageMellem(t.dato, idag); return d >= fra && d < til; }).reduce((a, t) => a + belast(t), 0), nu = sum(0, 7), foer = sum(7, 35) / 4; return { nu, foer: Math.round(foer), forhold: foer && l.length && dageMellem(l[0].dato, idag) >= 28 ? rund(nu / foer, 2) : null }; }
/** Restitution 0-100 med grunde. Jarvis' eget skøn, ikke en måling og ikke en diagnose. null = for lidt data. */
export function restitution(H, idag = dag()) {
  const s = efterDato(H, "soevn").filter((x) => { const d = dageMellem(x.dato, idag); return d >= 0 && d < 30; }), nye = s.filter((x) => dageMellem(x.dato, idag) < 3), grunde = []; let point = 0, vaegt = 0;
  const med = (v, w, tekst) => { point += klem(v, 0, 1) * w; vaegt += w; if (tekst) grunde.push(tekst); };
  const t = nye.map((x) => num(x.timer)).filter((x) => x != null); if (t.length) { const g = snit(t); med((g - 4.5) / 3, 45, g < 7 ? `Du har sovet ${tal(g, 1)} timer i snit. Voksne anbefales mindst 7.` : `Søvn: ${tal(g, 1)} timer i snit.`); }
  const e = nye.map((x) => num(x.energi)).filter((x) => x != null); if (e.length) med((snit(e) - 1) / 4, 20, snit(e) < 2.6 ? "Du har skrevet lav energi." : "");
  const tr = nye.map((x) => num(x.traethed)).filter((x) => x != null); if (tr.length) med(1 - (snit(tr) - 1) / 4, 15, snit(tr) > 3.4 ? "Du har skrevet, at du er træt." : "");
  const hv = s.map((x) => num(x.hvilepuls)).filter(Boolean), nu = nye.map((x) => num(x.hvilepuls)).filter(Boolean); if (hv.length >= 8 && nu.length) { const f = snit(nu) - median(hv); med(1 - (f - 1) / 7, 10, f >= 4 ? `Hvilepulsen er ${tal(f)} slag over det normale for dig.` : ""); }
  const b = belastning(H, idag); if (b.forhold != null) med(1 - (b.forhold - 1.1) / 0.8, 10, b.forhold > 1.5 ? `Du har trænet ${tal((b.forhold - 1) * 100)} % mere end normalt den seneste uge.` : "");
  if (vaegt < 40) return null; const score = Math.round(point / vaegt * 100);
  return { score, ord: score >= 70 ? "Klar" : score >= 45 ? "Lidt træt" : "Brug for ro", grunde: grunde.filter(Boolean) };
}
/** Pearsons r. Kræver mindst 8 par. */
export function sammenhaeng(par) { const l = par.filter((p) => p[0] != null && p[1] != null), n = l.length; if (n < 8) return { n, r: null }; const a = snit(l.map((p) => p[0])), b = snit(l.map((p) => p[1])), s = (f) => l.reduce((x, p) => x + f(p), 0), d = Math.sqrt(s((p) => (p[0] - a) ** 2) * s((p) => (p[1] - b) ** 2)); return { n, r: d ? rund(s((p) => (p[0] - a) * (p[1] - b)) / d, 2) : null }; }
/** De sammenhænge, der kan ses i brugerens egne tal. */
export function sammenhaenge(H) {
  const S = new Map(efterDato(H, "soevn").map((x) => [x.dato, x])), T = efterDato(H, "traening"), dage = [...S.keys()], f = (k) => (d) => num(S.get(d)?.[k]);
  const norm = (() => { const h = {}; return (t) => { const v = (t.oevelser || []).map((o) => { const b = bedst(o); if (!b) return null; const l = (h[o.id] ||= []); const r = l.length ? b / snit(l.slice(-4)) : null; l.push(b); return r; }).filter(Boolean); return v.length ? snit(v) : null; }; })();
  const yd = T.map((t) => [t.dato, norm(t)]), kc = (d) => indtag(H, d)[0] || null, vol = new Map(T.map((t) => [t.dato, belast(t)]));
  return [["Søvn og styrke i træningen", yd.map(([d, y]) => [f("timer")(d), y])], ["Kalorier og energi dagen efter", dage.map((d) => [kc(plusDage(d, -1)), f("energi")(d)])], ["Træningsmængde og træthed dagen efter", dage.map((d) => [vol.get(plusDage(d, -1)) || 0, f("traethed")(d)])], ["Søvn og energi", dage.map((d) => [f("timer")(d), f("energi")(d)])], ["Protein og styrke i træningen", yd.map(([d, y]) => [indtag(H, plusDage(d, -1))[1] || null, y])]]
    .map(([navn, par]) => ({ navn, ...sammenhaeng(par) }));
}
export const rOrd = (r) => { const a = Math.abs(r); return a < 0.2 ? "ingen tydelig sammenhæng" : `${a < 0.4 ? "svag" : a < 0.6 ? "nogen" : "tydelig"} sammenhæng: ${r > 0 ? "de stiger sammen" : "når den ene stiger, falder den anden"}`; };

// ---------------- coachen ----------------
/** Det, Jarvis selv lægger mærke til. Hvert punkt har evt. et forslag, som brugeren skal sige ja til. Ingen AI. Ren funktion. */
export function indsigter(H, p, { idag = dag(), EX = {} } = {}) {
  const out = [], g = graenser(p || {}), m = p && dagsmaal(p), t = vaegtTrend(H, idag);
  if (!p) return [{ id: "profil", alvor: 2, titel: "Lav din profil", tekst: "Så kan Jarvis regne dit behov og lave planer.", go: "profil" }];
  if (g.lukket === "spis") return [];
  if (m && t.nok) {
    const plan = m.delta * 7 / KG, op = ["byg", "styrke"].includes(p.maal), ned = ["fedttab", "konkurrence"].includes(p.maal), f = maaltForbrug(H, p, idag);
    const forslag = (d) => ({ felt: "justering", vaerdi: rund((num(p.justering) || 0) + d), tekst: `${d > 0 ? "Hæv" : "Sænk"} dagens mål med ${Math.abs(d)} kcal` });
    if (op && t.kgUge < plan - 0.12) out.push({ id: "vaegt", alvor: 2, titel: Math.abs(t.kgUge) < 0.08 ? "Vægten står stille" : "Vægten stiger langsommere end planen", tekst: `${tal(t.kgUge, 2)} kg om ugen mod planens ${tal(plan, 2)}. ${f ? `Dine tal tyder på et forbrug på ca. ${tal(f.kcal)} kcal.` : "Registrér mad i 10 dage, så regner Jarvis dit rigtige forbrug."}`, forslag: forslag(150) });
    else if (op && t.kgUge > plan + 0.25) out.push({ id: "vaegt", alvor: 2, titel: "Vægten stiger hurtigere end planen", tekst: `${tal(t.kgUge, 2)} kg om ugen mod planens ${tal(plan, 2)}. En del af det kan blive fedt.`, forslag: forslag(-150) });
    else if (ned && t.kgUge > plan + 0.2) out.push({ id: "vaegt", alvor: 2, titel: "Vægten falder langsommere end planen", tekst: `${tal(t.kgUge, 2)} kg om ugen mod planens ${tal(plan, 2)}. ${m.kcal <= m.bmr + 100 ? "Målet er allerede lavt, så Jarvis sænker det ikke." : "Tjek først, om alt er skrevet ned."}`, forslag: m.kcal > m.bmr + 250 ? forslag(-100) : null });
    else if (t.pct < -1) out.push({ id: "vaegt", alvor: 3, titel: "Du taber dig hurtigt", tekst: `${tal(-t.pct, 1)} % af kropsvægten om ugen. Det koster ofte muskler. Spis mere, og tal med din læge, hvis det ikke er meningen.`, forslag: forslag(200) });
    else if (["hold", "recomp", "sund"].includes(p.maal) && Math.abs(t.kgUge) > 0.3) out.push({ id: "vaegt", alvor: 1, titel: "Vægten flytter sig", tekst: `${tal(t.kgUge, 2)} kg om ugen, selv om målet er at holde den.`, forslag: forslag(t.kgUge > 0 ? -150 : 150) });
  }
  if (m) { const l = [1, 2, 3, 4, 5, 6, 7].map((i) => indtag(H, plusDage(idag, -i))).filter((n) => n[0] >= m.bmr * 0.7), lav = l.filter((n) => n[1] < m.protein * 0.85); if (l.length >= 3 && lav.length >= 3) out.push({ id: "protein", alvor: 2, titel: "Du får for lidt protein", tekst: `Under målet på ${m.protein} g i ${lav.length} af ${l.length} dage. Snittet er ${tal(snit(l.map((n) => n[1])))} g.`, go: "kost" }); }
  if (!g.lukket) {
    const still = staarStille(H, idag).filter((id) => EX[id]); if (still.length) out.push({ id: "stille", alvor: 1, titel: `${EX[still[0]].navn} står stille`, tekst: `Ingen fremgang i de seneste tre pas${still.length > 1 ? ` – det samme gælder ${still.length - 1} andre øvelser` : ""}. Prøv et let uge-program eller et andet antal gentagelser.`, go: "traening" });
    const pr = (H || []).find((x) => x.id === "program"); if (pr) { const u = Math.floor(dageMellem(pr.start || idag, idag) / 7); if (u >= (pr.uger || 8)) out.push({ id: "program", alvor: 1, titel: "Programmet er kørt til ende", tekst: `Du har fulgt det i ${u} uger. Lad Jarvis se på resultaterne og lave det næste.`, go: "traening" }); const sid = efterDato(H, "traening").at(-1); if ((!sid || dageMellem(sid.dato, idag) > 7) && u >= 1) out.push({ id: "pause", alvor: 1, titel: "Du har ikke trænet i over en uge", tekst: "Skal ugen lægges om, så den passer bedre?", go: "traening" }); }
    const kp = (H || []).find((x) => x.id === "kostplan"); if (m && kp && kp.uge < mandag(idag)) out.push({ id: "madplan", alvor: 1, titel: "Der er ingen madplan for ugen", tekst: "Jarvis kan lave en ny ud fra det, du kunne lide sidst.", go: "madplan" });
  }
  const sv = efterDato(H, "soevn").filter((x) => { const d = dageMellem(x.dato, idag); return d >= 0 && d < 7 && num(x.timer) != null; }), kort = sv.filter((x) => num(x.timer) < 6.5); if (kort.length >= 3) out.push({ id: "soevn", alvor: 2, titel: "Du sover for lidt", tekst: `Under 6,5 timer i ${kort.length} af de seneste ${sv.length} nætter. Varer det ved, så tal med din læge.`, go: "ro" });
  return out.sort((a, b) => b.alvor - a.alvor);
}
/** Kort opsummering til chatten. Bruges kun, når brugeren har sagt ja til det (profil.ai). */
export function kontekst(H, idag = dag()) {
  const p = profilAf(H); if (!p?.ai) return ""; const g = graenser(p); if (g.lukket === "spis") return "Brugeren har oplyst en spiseforstyrrelse. Giv ingen tal, mål eller planer for mad, vægt eller træning. Henvis venligt til egen læge.";
  if (g.lukket) return "Brugeren har oplyst en særlig situation, hvor sundhedsråd kræver faglig vejledning. Giv ingen tal, mål eller planer for mad, vægt eller træning. Henvis venligt til egen læge eller jordemoder.";
  const m = dagsmaal(p), t = vaegtTrend(H, idag), u = ugeTraening(H, idag), r = restitution(H, idag), i = indtag(H, idag);
  return ["Brugerens Health & Performance-data (brug dem, og gæt ikke på mere):", `Profil: ${[p.alder && `${p.alder} år`, p.hoejde && `${p.hoejde} cm`, p.vaegt && `${tal(p.vaegt, 1)} kg`, MAAL[p.maal]?.navn].filter(Boolean).join(", ")}.`, m && `Mål i snit pr. dag: ${m.kcal} kcal, ${m.protein} g protein, ${m.kulhydrat} g kulhydrat, ${m.fedt} g fedt.`, i[0] && `I dag spist: ${tal(i[0])} kcal, ${tal(i[1])} g protein.`, t.nok && `Vægt: ${t.nu} kg, ${tal(t.kgUge, 2)} kg/uge.`, `Trænet ${u.antal} gange i denne uge.`, r && `Restitution (skøn): ${r.score}/100.`, (p.undgaa || []).length && `Spiser ikke: ${p.undgaa.join(", ")}.`, (p.allergier || []).length && `Allergier: ${p.allergier.join(", ")}.`, g.raad.join(" "), "Du er ikke læge eller autoriseret diætist. Sygdom, medicin og symptomer hører til hos lægen."].filter(Boolean).join("\n");
}
const SUNDHEDSSPOERGSMAAL = /\b(?:health|(?:sundhed|kost|ernæring|madplan|træning|træne|styrke|søvn|restitution|vægt|krop|tilskud|kreatin|protein|kalori)[\p{L}]*)\b/iu;
export function chatKontekst(H, tekst, { small = false, privat = false, vedhaeftning = false } = {}) {
  return !small && privat && !vedhaeftning && SUNDHEDSSPOERGSMAAL.test(String(tekst || "")) ? kontekst(H) : "";
}
/** Profil-forslag fra det, brugeren allerede har fortalt Jarvis (fri tekst). */
export function profilFraTekst(txt = "") {
  const t = String(txt), g = (re) => num(t.match(re)?.[1]), out = {}; const cm = g(/(\d{3})\s*cm/i), kg = g(/(\d{2,3}(?:[.,]\d)?)\s*kg/i), aar = g(/(\d{2})\s*år(?![\p{L}])/iu);
  if (cm > 120 && cm < 230) out.hoejde = cm; if (kg > 30 && kg < 300) out.vaegt = kg; if (aar >= 12 && aar < 100) out.alder = aar;
  if (/muskelopbyg|muskelmasse|bygge muskl/i.test(t)) out.maal = "byg"; else if (/tabe (mig|sig)|vægttab|fedttab/i.test(t)) out.maal = "fedttab";
  const u = t.match(/(?:spiser ikke|bryder sig ikke om|kan ikke lide)\s*:?\s*([^.\n]+)/i)?.[1]; if (u) out.undgaa = u.split(/,|\beller\b|\bog\b/).map((x) => x.trim().toLowerCase()).filter((x) => x && x.length < 30);
  return out;
}
