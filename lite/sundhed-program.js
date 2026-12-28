// Health & Performance – træningsprogrammer. Faste regler ud fra mål, dage, tid, udstyr, erfaring og skader. Ingen AI.
import { harUdstyr, MUSKLER, OEVELSER } from "./sundhed-oevelser.js";
import { DAGE, e1rm, graenser, historik, num, saetOk } from "./sundhed-regn.js";
export const TMAAL = { byg: "Muskelopbygning", styrke: "Maksimal styrke", fedttab: "Fedttab", kondi: "Kondition", eksplosiv: "Eksplosivitet", funktion: "Funktionel træning", mobil: "Mobilitet", calis: "Calisthenics", sport: "Atletisk form" };
const FRA = { byg: "byg", fedttab: "fedttab", recomp: "byg", hold: "byg", styrke: "styrke", udhold: "kondi", sport: "sport", sund: "funktion", konkurrence: "byg" };
export const tmaalFor = (p) => (TMAAL[p?.tmaal] ? p.tmaal : FRA[p?.maal] || "byg");
export const ERF = { 1: "Under et halvt år", 2: "Et halvt til to år", 3: "Over to år" };
// Reps, pause i sekunder og RIR (gentagelser i reserve) for store og små øvelser
const DOSIS = { byg: { stor: [6, 10, 120], lille: [10, 15, 75] }, styrke: { stor: [3, 6, 180], lille: [8, 12, 90] }, fedttab: { stor: [6, 10, 105], lille: [10, 15, 60] }, eksplosiv: { stor: [3, 5, 150], lille: [8, 12, 75] }, funktion: { stor: [8, 12, 75], lille: [10, 15, 60] }, calis: { stor: [5, 12, 120], lille: [8, 15, 75] }, sport: { stor: [4, 8, 120], lille: [8, 12, 75] } };
// Hvert pas er en liste af pladser: de første valg, der passer, bliver brugt
const P = {
  bryst1: ["baenkpres", "haandpres", "brystmaskine", "armboej"], bryst2: ["skraapres", "brystmaskine", "haandpres", "armboej"], bryst3: ["flyes", "brystmaskine", "armboej"], loddret: ["haeng", "nedtraek", "enarmsroning", "omvendtroning"], vandret: ["stangroning", "siddroning", "enarmsroning", "omvendtroning"], vandret2: ["siddroning", "enarmsroning", "omvendtroning"], skulder: ["militaer", "skulderpres", "pike"], side: ["sideloeft", "kabelside"], bagsk: ["facepull", "bagskulder"], bi: ["curl", "stangcurl", "hammer"], bi2: ["skraacurl", "hammer", "curl"], tri: ["triceppush", "overtriceps", "smalarm"], tri2: ["overtriceps", "dips", "triceppush", "smalarm"],
  knae: ["squat", "benpres", "goblet", "kropssquat"], knae2: ["benpres", "bulgarsk", "goblet", "lunges", "kropssquat"], hofte: ["rdl", "doedloeft", "hipthrust", "glidecurl", "baekkenloeft"], hofte2: ["hipthrust", "rdl", "baekkenloeft"], bagl: ["bencurl", "glidecurl", "rdl", "baekkenloeft"], forl: ["benstraek", "bulgarsk", "lunges"], laeg: ["laegmaskine", "laegstaaende"], mave: ["kabelcrunch", "haengloeft", "deadbug", "planke"], mave2: ["planke", "deadbug"], hop: ["boxhop", "swing", "kropssquat"], sving: ["swing", "boxhop", "hipthrust", "baekkenloeft"], trk: ["haeng", "omvendtroning", "nedtraek"], dip: ["dips", "smalarm", "armboej"], pres: ["armboej", "haandpres"], pik: ["pike", "skulderpres"], bul: ["bulgarsk", "lunges", "kropssquat"], stk: ["doedloeft", "rdl", "hipthrust", "baekkenloeft"],
};
const PAS = {
  A: ["Hele kroppen A", "knae bryst1 vandret side hofte bi mave"], B: ["Hele kroppen B", "stk skulder loddret bryst2 knae2 tri mave2"], C: ["Hele kroppen C", "knae2 bryst2 vandret2 bagl side bi2 tri2"],
  over1: ["Overkrop A", "bryst1 vandret skulder loddret side bi tri"], over2: ["Overkrop B", "bryst2 loddret bryst3 vandret2 side bagsk bi2 tri2"], under1: ["Underkrop A", "knae hofte forl bagl laeg mave"], under2: ["Underkrop B", "stk knae2 bagl hofte2 laeg mave2"],
  pres: ["Pres: bryst, skuldre, triceps", "bryst1 skulder bryst2 side bryst3 tri tri2"], traek: ["Træk: ryg og biceps", "loddret vandret vandret2 bagsk bi bi2"], ben: ["Ben og mave", "knae hofte knae2 bagl laeg mave"],
  eks1: ["Kraft og hop A", "hop knae bryst1 vandret mave"], eks2: ["Kraft og hop B", "sving stk skulder loddret bul"], cal1: ["Træk og ben", "trk bul vandret bagl mave"], cal2: ["Pres og kerne", "dip pres pik mave2 mave"],
};
const DELING = { 1: ["A"], 2: ["A", "B"], 3: ["A", "B", "C"], 4: ["over1", "under1", "over2", "under2"], 5: ["over1", "under1", "pres", "traek", "ben"], 6: ["pres", "traek", "ben", "pres", "traek", "ben"] };
const KDAG = { 1: ["lang"], 2: ["lang", "interval"], 3: ["rolig", "interval", "lang"], 4: ["rolig", "interval", "rolig", "lang"], 5: ["rolig", "interval", "rolig", "tempo", "lang"], 6: ["rolig", "interval", "rolig", "tempo", "rolig", "lang"] };
const STDDAGE = { 1: [2], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5] };
const OPV = { over: ["5 min. let cardio, til du er varm", "Rotation af brystryg, 8 pr. side", "2-3 opvarmningssæt i første øvelse: 40, 60 og 80 % af arbejdsvægten"], under: ["5 min. let cykel eller rask gang", "Dyb squat-hvile, 30 sek.", "2-3 opvarmningssæt i første øvelse: 40, 60 og 80 % af arbejdsvægten"] };
const NED = ["3-5 min. rolig gang, til pulsen er nede", "Stræk det, der føles stramt, 30 sek. pr. side"];
/** Hvor lang tid tager passet? Ca. 40 sek. pr. sæt + pauser + opvarmning. */
export const pasMinutter = (o) => Math.round(8 + o.reduce((a, x) => a + (x.min || x.saet * ((x.slags === "tid" ? 40 : 40) + x.pause) / 60), 0));
const kondi = (type, uge, p) => { const m = { rolig: ["Rolig tur", 30, "Du skal kunne tale i hele sætninger."], lang: ["Lang tur", 45, "Roligt tempo hele vejen. Gå, når du har brug for det."], tempo: ["Tempo", 30, "10 min. roligt, 15 min. hårdt men jævnt, 5 min. roligt."], interval: ["Intervaller", 32, "10 min. roligt. 6 gange 2 min. hårdt og 2 min. roligt. 5 min. roligt."] }[type]; const start = +p.erfaring === 1 ? 0.7 : 1, id = [p.loebeform || "loeb", "loeb", "cykel", "gang"].find((x) => OEVELSER[x] && harUdstyr(OEVELSER[x], p.udstyr || "center") && !OEVELSER[x].b.some((b) => (p.skader || []).includes(b))) || "gang"; return { navn: m[0], slags: "kondi", o: [{ id, slags: "kondi", saet: 1, min: Math.min(Math.round(m[1] * start), Math.max(20, (num(p.tid) || 60) - 5)), note: m[2], pause: 0 }] }; };
const HOVED = ["bryst", "ryg", "skuldre", "forlaar", "baglaar", "balder"];
/** Skær et pas til tiden: først sæt fra bunden, så små øvelser. En øvelse, der er ene om en hovedmuskel, bliver altid. Fokusmuskler skæres sidst. */
function skaerTil(o, tid, fokus) {
  const x = o.map((y) => ({ ...y })), f = (y) => OEVELSER[y.id].prim.some((m) => fokus.includes(m)), fri = (y) => !OEVELSER[y.id].prim.some((m) => HOVED.includes(m) && !x.some((z) => z !== y && OEVELSER[z.id].prim.includes(m)));
  for (let g = 0; g < 60 && pasMinutter(x) > tid; g++) { const saet = x.filter((y) => y.saet > (g < 6 ? 3 : 2)), ud = x.filter((y) => fri(y)); const s = saet.filter((y) => !f(y)).at(-1) || saet.at(-1), fler = (y) => x.filter((z) => OEVELSER[z.id].prim[0] === OEVELSER[y.id].prim[0]).length, u = ud.filter((y) => !f(y)).at(-1) || [...ud].sort((a, b) => fler(a) - fler(b) || x.indexOf(a) - x.indexOf(b)).at(-1); if (s && (g % 2 === 0 || !u || x.length <= 4)) s.saet--; else if (u && x.length > 3) x.splice(x.indexOf(u), 1); else if (s) s.saet--; else break; }
  return x;
}
/** Lav et program. Ren funktion. null = må ikke laves (se graenser). */
export function lavProgram(p, { start, uger } = {}) {
  if (graenser(p).lukket) return null;
  const maal = tmaalFor(p), dage = (p.traeningsdage || []).length ? [...p.traeningsdage].sort() : STDDAGE[Math.max(1, Math.min(6, +p.dage || 3))], n = Math.max(1, Math.min(6, dage.length)), erf = +p.erfaring || 1, tid = num(p.tid) || 60, udstyr = p.udstyr || "center", skader = p.skader || [], D = DOSIS[maal] || DOSIS.byg;
  const ok = (e) => harUdstyr(e, udstyr) && (maal !== "calis" || ["krop", "ophaeng"].includes(e.udstyr)) && !e.b.some((b) => skader.includes(b)) && (e.niv <= erf + 1 || e.udstyr === "krop") && !(erf === 1 && e.niv === 3); let pas;
  if (maal === "kondi") pas = KDAG[n].map((t) => kondi(t, 1, p));
  else if (maal === "mobil") pas = dage.map((_, i) => ({ navn: i % 2 ? "Mobilitet: ryg og skuldre" : "Mobilitet: hofter og ankler", slags: "mob", o: (i % 2 ? ["kattekam", "brystaabner", "skulderkredse", "deadbug", "planke"] : ["dybsquat", "hofteaabner", "baekkenloeft", "kattekam", "lunges"]).filter((id) => ok(OEVELSER[id])).map((id) => ({ id, saet: 2, reps: "8-10 rolige eller 30-60 sek.", rir: null, pause: 30, slags: "mob" })) }));
  else {
    const del = maal === "eksplosiv" || maal === "sport" ? dage.map((_, i) => (maal === "sport" && i % 3 === 2 ? "A" : i % 2 ? "eks2" : "eks1")) : maal === "calis" ? dage.map((_, i) => (i % 2 ? "cal2" : "cal1")) : DELING[n];
    const brugtUge = {}, fokus = p.fokus || [];
    pas = del.map((k) => { const [navn, sl] = PAS[k], i = new Set(), o = [];
      for (const s of sl.split(" ")) { const kand = P[s].filter((id) => !i.has(id) && ok(OEVELSER[id])); const id = maal === "styrke" ? kand[0] : kand.sort((a, b) => (brugtUge[a] || 0) - (brugtUge[b] || 0) || P[s].indexOf(a) - P[s].indexOf(b))[0]; if (!id) continue; const e = OEVELSER[id], stor = e.slags === "stor", [lo, hi, pause] = D[stor ? "stor" : "lille"] || D.lille; i.add(id); brugtUge[id] = (brugtUge[id] || 0) + 1;
        const krop = e.udstyr === "krop" || e.udstyr === "ophaeng", hop = ["boxhop", "swing"].includes(id); o.push({ id, saet: Math.max(2, (erf === 1 ? 2 : 3) + (stor && o.length < 2 ? 1 : 0)), ...(e.slags === "tid" ? { reps: "30-45 sek." } : hop ? { lo: 3, hi: 5 } : { lo: krop && maal !== "calis" ? Math.max(6, lo) : lo, hi: krop ? Math.max(hi, 15) : hi }), rir: hop ? null : erf === 1 ? 3 : stor ? 2 : 1, pause, slags: e.slags }); }
      return { navn, slags: "styrke", o }; });
    // Fokusmuskler får et ekstra sæt. Er der ikke tid, skæres der fra bunden.
    if (fokus.length) for (const x of pas) for (const o of x.o) if (OEVELSER[o.id].prim.some((m) => fokus.includes(m))) o.saet = Math.min(5, o.saet + 1);
    for (const x of pas) x.o = skaerTil(x.o, tid, fokus);
    if (maal === "fedttab") for (const x of pas) if (pasMinutter(x.o) + 12 <= tid) x.o.push({ ...kondi("rolig", 1, p).o[0], min: Math.min(20, tid - pasMinutter(x.o)), note: "Rolig kondition til sidst." });
  }
  pas = pas.map((x, i) => ({ id: `p${i}`, d: dage[i], dag: DAGE[dage[i]], ...x, opvarm: x.slags === "styrke" ? OPV[/Underkrop|Ben/.test(x.navn) ? "under" : "over"] : [], ned: x.slags === "mob" ? [] : NED, min: pasMinutter(x.o) }));
  const model = maal === "mobil" ? "Samme øvelser hver uge. Gå lidt dybere, når det føles let." : maal === "kondi" ? "Læg højst 10 % til den samlede tid om ugen. Hver fjerde uge er kortere." : erf === 1 ? "Lineær: læg den mindste vægtskive på, hver gang du når alle gentagelser i alle sæt." : maal === "styrke" ? "Bølger: uge 1 let, uge 2 tungere, uge 3 tungest, uge 4 let. Derefter begynder du 2,5 % højere." : "Dobbelt progression: læg gentagelser på, til alle sæt når toppen af intervallet. Læg så vægt på, og begynd fra bunden igen.";
  return { id: "program", slags: "program", navn: `${TMAAL[maal]}, ${n} ${n === 1 ? "dag" : "dage"}`, maal, start, uger: uger || (erf === 1 ? 12 : 8), pas, model, let: erf === 1 && maal !== "kondi" ? null : 4, ro: ["Mindst 48 timer, før samme muskel trænes hårdt igen", "Sov mindst 7 timer", maal === "mobil" ? "" : "Hver fjerde uge: halvt så mange sæt, hvis du er træt"].filter(Boolean) };
}
/** Hårde sæt pr. muskel om ugen i programmet (hjælpemuskler tæller halvt). */
export const programSaet = (pr) => { const s = {}; for (const x of pr.pas) for (const o of x.o) { const e = OEVELSER[o.id]; if (!e || o.slags === "kondi" || o.slags === "mob") continue; for (const m of e.prim) s[m] = (s[m] || 0) + o.saet; for (const m of e.sek) s[m] = (s[m] || 0) + o.saet / 2; } return s; };
export const ugeNr = (pr, idag) => Math.max(1, Math.floor((new Date(idag) - new Date(pr.start || idag)) / 6048e5) + 1);
export const letUge = (pr, idag) => !!pr.let && ugeNr(pr, idag) % pr.let === 0;
/** Kort passet ned til de minutter, der er. De store øvelser bliver, små øvelser slås sammen to og to (supersæt). Ren funktion. */
export function kortPas(pas, min) {
  const x = JSON.parse(JSON.stringify(pas)); if (x.slags === "kondi") { x.o[0].min = Math.max(10, min - 5); x.min = pasMinutter(x.o); return x; }
  const tid = () => pasMinutter(x.o); let g = 0; while (tid() > min && g++ < 40) { const l = x.o.filter((o) => o.slags === "lille" && o.pause > 30); if (l.length >= 2 && !x.super) { l.forEach((o) => { o.pause = 30; o.super = true; }); x.super = true; continue; } const m = x.o.filter((o) => o.saet > 2).at(-1); if (m) { m.saet--; continue; } if (x.o.length > 2) { x.o.pop(); continue; } break; }
  x.min = tid(); x.kort = true; return x;
}
const runde = (kg, e) => { const t = e.udstyr === "stang" || e.udstyr === "maskine" || e.udstyr === "kabel" ? 2.5 : kg >= 10 ? 2 : 1; return Math.max(t, Math.round(kg / t) * t); };
/** Hvad skal der på stangen næste gang? Ud fra sidste pas og reglen i programmet. */
export function naeste(H, o, { let: lt = false } = {}) {
  const e = OEVELSER[o.id], h = historik(H, o.id).at(-1), saet = lt ? Math.max(1, Math.ceil(o.saet / 2)) : o.saet; if (!e || o.lo == null) return { saet, tekst: o.reps || (o.min ? `${o.min} min.` : "") };
  if (!h) return { saet, reps: o.lo, kg: null, tekst: e.udstyr === "krop" || e.udstyr === "ophaeng" ? "Første gang: stop, når du har 2-3 gentagelser tilbage." : `Første gang: find en vægt, du kan tage ${o.hi} gange med 2-3 tilbage.` };
  const kg = h.tung, ved = h.saet.filter((s) => (num(s.kg) || 0) >= kg * 0.98 && saetOk(s)), reps = ved.map((s) => num(s.reps)), lav = Math.min(...reps), alle = ved.length >= Math.min(2, o.saet) && lav >= o.hi, trin = e.udstyr === "vaegt" ? (kg >= 20 ? 2 : 1) : kg >= 60 && /forlaar|balder|baglaar/.test(e.prim.join()) ? 5 : 2.5;
  if (lt) return { saet, reps: o.lo, kg: kg ? runde(kg * 0.9, e) : 0, tekst: "Let uge: halvt så mange sæt og lidt lettere." };
  if (alle) return kg ? { saet, reps: o.lo, kg: runde(kg + trin, e), op: true, tekst: `Du nåede ${o.hi} i alle sæt. Læg ${trin} kg på.` } : { saet, reps: Math.min(30, lav + 1), kg: 0, op: true, tekst: "Toppen er nået. Vælg en sværere udgave, eller tag vægt på." };
  if (lav < o.lo - 1 && kg) return { saet, reps: o.lo, kg: runde(kg * 0.93, e), tekst: `Sidst blev det ${lav}. Gå lidt ned, og byg op igen.` };
  return { saet, reps: Math.min(o.hi, lav + 1), kg, tekst: `Samme vægt som sidst. Prøv én gentagelse mere (sidst ${reps.join(", ")}).` };
}
/** Kritik af et pas bagefter: volumen, rekorder og næste gang. */
export const visDosis = (o) => (o.min ? `${o.min} min.` : `${o.saet} × ${o.reps || `${o.lo}-${o.hi}`}`);
export { e1rm, MUSKLER };
