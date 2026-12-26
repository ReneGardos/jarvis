// Byggeansøgning: de oplysninger og tegninger, en ansøgning om byggetilladelse skal indeholde (BR18 § 10), samlet ud fra tegningen.
// ansoegningsData = tallene (arealer, bebyggelsesprocent, højde, afstand til skel). ansoegningsTjek = hvad er på plads, hvad mangler.
// Tjekket er vejledende: kommunen afgør sagen, og lokalplan og servitutter kan stille andre krav end bygningsreglementet.
// Rene funktioner.
import { facade, floorsOf, stacked } from "./cad.js";
import { outerBox, skelDistances } from "./cad-plan.js";
import { omrids, polyAreal } from "./inst-grund.js";

const r1 = (v) => Math.round(v * 10) / 10, dk = (v, d = 1) => (v == null || !Number.isFinite(+v) ? "–" : (Math.round(v * 10 ** d) / 10 ** d).toFixed(d).replace(".", ","));
// Byggeretten for fritliggende enfamiliehuse (BR18 kap. 8): gælder, når lokalplanen ikke siger andet
export const BYGGERET = { pct: 30, etager: 2, hoejde: 8.5, skel: 2.5, skraa: 1.4 };
/** De kapitler i BR18, der normalt krydses af i den tekniske erklæring for et enfamiliehus eller en tilbygning til det. */
export const KAPITLER = [["2", "Adgangsforhold"], ["4", "Afløb"], ["5", "Brand"], ["9", "Bygningens indretning"], ["11", "Energiforbrug"], ["13", "Forureninger"], ["14", "Fugt og vådrum"], ["15", "Konstruktioner"], ["17", "Lydforhold"], ["18", "Lys og udsyn"], ["19", "Termisk indeklima og installationer til varme- og køleanlæg"], ["21", "Vand"], ["22", "Ventilation"]];

/** Nøgletal til ansøgningen. Arealer i m², højder og afstande i m. */
export function ansoegningsData(m) {
  const P = m.projekt || {}, site = m.site || {}, O = omrids(m), ob = outerBox(m), n = floorsOf(m);
  const hus = r1(polyAreal(O) / 1e6), udhuse = r1((site.udhuse || []).reduce((s, u) => s + (u.areal || (u.pts ? polyAreal(u.pts) / 1e6 : 0)), 0));
  const grund = site.grundPts?.length >= 3 ? r1(polyAreal(site.grundPts) / 1e6) : site.grund || null;
  // Garager, carporte, udhuse og lignende: de første 50 m² regnes ikke med i etagearealet (BR18's beregningsregler)
  const etage = r1(hus * n), medregnet = r1(etage + Math.max(0, udhuse - 50)), pct = grund ? r1((medregnet / grund) * 100) : null;
  let hoejde = null; try { hoejde = r1((Math.max(...["south", "east", "north", "west"].map((s) => facade(stacked(m), s).top)) + 150) / 1000); } catch { /* skrå vægge */ }
  const skel = skelDistances(m), naer = skel[0] ? Math.round(skel[0].d / 10) / 100 : null, ny = (m.walls || []).some((w) => w.phase === "ny") || !!m.annex;
  return { navn: P.navn || "", adresse: P.adresse || site.adresse || "", matrikel: P.matrikel || site.matrikel || "", bygherre: P.bygherre || "", beskrivelse: P.beskrivelse || "",
    arbejde: P.arbejde || (ny ? "Tilbygning til enfamiliehus" : m.meta?.eksisterende ? "Ombygning af enfamiliehus" : "Nyt enfamiliehus"), anvendelse: P.anvendelse || "Helårsbeboelse, fritliggende enfamiliehus",
    grund, hus, udhuse, etager: n, etageareal: etage, medregnet, pct, maksPct: site.byggeret?.bebygpct ?? BYGGERET.pct, pctKilde: site.byggeret?.kilde || "BR18's byggeret",
    hoejde, skel: naer, skelAlle: skel.slice(0, 4).map((s) => Math.round(s.d / 10) / 100), maksVedSkel: naer != null ? r1(naer * BYGGERET.skraa) : null, laengde: r1(Math.max(ob.w, ob.d) / 1000), bredde: r1(Math.min(ob.w, ob.d) / 1000),
    nord: site.frame?.theta != null, kloak: !!site.kloak, kloakForslag: !!site.kloak?.forslag, klasse: { konstruktion: P.konstruktionsklasse || "", brand: P.brandklasse || "" } };
}

/**
 * Tjekliste for ansøgningen. → [{ id, gruppe, level: "ok" | "bad" | "warn" | "info", title, text }]
 * "bad" = strider mod byggeretten eller mangler helt; "warn" = bør rettes, før der søges; "info" = skal du selv tage stilling til.
 */
export function ansoegningsTjek(m, D = ansoegningsData(m)) {
  const ud = [], add = (gruppe, id, level, title, text) => ud.push({ id, gruppe, level, title, text });
  // 1. Oplysninger
  add("Oplysninger", "adresse", D.adresse ? "ok" : "bad", "Ejendommens adresse", D.adresse || "Skriv adressen under Projekt, eller sæt adressen på tegningen (nålen øverst).");
  add("Oplysninger", "matrikel", D.matrikel ? "ok" : "warn", "Matrikelnummer", D.matrikel || "Mangler. Det står i tingbogen og på boligejer.dk – skriv det under Projekt.");
  add("Oplysninger", "bygherre", D.bygherre ? "ok" : "warn", "Ejer/bygherre", D.bygherre || "Mangler. Skriv navnet under Projekt. Ansøger du for en anden, skal du have en fuldmagt.");
  add("Oplysninger", "beskrivelse", D.beskrivelse ? "ok" : "warn", "Beskrivelse af arbejdet", D.beskrivelse || `Mangler. Skriv et par linjer under Projekt, fx "${D.arbejde} på ${dk(D.hus)} m² i ${D.etager} plan".`);
  add("Oplysninger", "anvendelse", "ok", "Benyttelse", D.anvendelse);
  // 2. Tegninger
  add("Tegninger", "situation", m.site?.grundPts?.length >= 3 ? "ok" : "bad", "Situationsplan med skel", m.site?.grundPts?.length >= 3 ? `Grund ${dk(D.grund, 0)} m², afstande til skel er målt.${D.nord ? " Nordpil er sat efter kortet." : " Nord er ikke kendt – tjek nordpilen."}` : "Skellet er ikke hentet. Sæt adressen på tegningen, så kommer grund, skel og afstande med.");
  add("Tegninger", "plan", "ok", "Plantegninger", `${D.etager} plan med mål, rum og arealer i 1:100.`);
  add("Tegninger", "facader", D.hoejde != null ? "ok" : "warn", "Facader og snit med højder", D.hoejde != null ? `Fire facader og to snit med koter. Højeste punkt ${dk(D.hoejde)} m over terræn.` : "Højden kan ikke regnes – tjek, at ydervæggene er lukket.");
  add("Tegninger", "afloeb", D.kloak ? (D.kloakForslag ? "warn" : "ok") : "warn", "Afløbsplan", D.kloak ? (D.kloakForslag ? "Jarvis' forslag er med. Kloakmesteren retter den til og står for den endelige plan." : "Kloakken er aflæst fra kommunens tegning.") : "Ikke lavet endnu. Åbn Kloak, og tryk Lav kloakforslag – så kommer den med i sættet.");
  // 3. Byggeretten
  if (D.pct != null) add("Byggeret", "pct", D.pct <= D.maksPct ? "ok" : "bad", "Bebyggelsesprocent", `${dk(D.pct)} % (${dk(D.medregnet)} m² etageareal på ${dk(D.grund, 0)} m² grund). Grænsen er ${D.maksPct} % (${D.pctKilde}).${D.pct > D.maksPct ? " Det kræver en helhedsvurdering eller dispensation." : ""}`);
  else add("Byggeret", "pct", "warn", "Bebyggelsesprocent", "Grundens areal mangler, så procenten kan ikke regnes. Sæt adressen på tegningen.");
  add("Byggeret", "etager", D.etager <= BYGGERET.etager ? "ok" : "bad", "Etager", `${D.etager} ${D.etager > 1 ? "etager" : "etage"} (højst ${BYGGERET.etager}).`);
  if (D.hoejde != null) add("Byggeret", "hoejde", D.hoejde <= BYGGERET.hoejde ? "ok" : "bad", "Højde", `${dk(D.hoejde)} m over terræn (højst ${dk(BYGGERET.hoejde)} m).`);
  if (D.skel != null) {
    add("Byggeret", "skel", D.skel >= BYGGERET.skel ? "ok" : "bad", "Afstand til skel", `${dk(D.skel, 2)} m til nærmeste skel (mindst ${dk(BYGGERET.skel)} m for beboelse).${D.skel < BYGGERET.skel ? " Flyt huset, eller søg om en helhedsvurdering." : ""}`);
    if (D.hoejde != null) add("Byggeret", "skraa", D.hoejde <= D.maksVedSkel + 0.001 ? "ok" : "warn", "Højde i forhold til skel", `Højden må højst være ${String(BYGGERET.skraa).replace(".", ",")} × afstanden til skel = ${dk(D.maksVedSkel)} m. Huset er ${dk(D.hoejde)} m.${D.hoejde > D.maksVedSkel ? " Kippen ligger normalt længere fra skel end facaden – mål afstanden fra kippen på snittet." : ""}`);
  } else add("Byggeret", "skel", "warn", "Afstand til skel", "Skellet mangler, så afstanden kan ikke måles.");
  // 4. Det, du selv skal tage stilling til
  add("Teknik", "klasser", D.klasse.konstruktion && D.klasse.brand ? "ok" : "info", "Konstruktions- og brandklasse", D.klasse.konstruktion && D.klasse.brand ? `${D.klasse.konstruktion} og ${D.klasse.brand}.` : "Skal oplyses i ansøgningen. Et almindeligt enfamiliehus er typisk konstruktionsklasse 1 (KK1) og brandklasse 1 (BK1) – få det bekræftet af din rådgiver.");
  add("Teknik", "erklaering", "info", "Teknisk erklæring", `I Byg og Miljø krydser du af, hvilke kapitler i BR18 byggeriet er omfattet af. For et enfamiliehus er det normalt kapitel ${KAPITLER.map((k) => k[0]).join(", ")}.`);
  add("Teknik", "dok", "info", "Dokumentation ved færdigmelding", "Statik, energiramme (Be18), brandforhold og kloakmesterens færdigmelding indsendes, når byggeriet er færdigt – ikke med ansøgningen.");
  add("Teknik", "plan", "info", "Lokalplan og servitutter", "Tjek lokalplanen (plandata.dk) og tinglyste servitutter. De kan stille krav om tag, facader, højde og placering, som går forud for bygningsreglementet.");
  return ud;
}
/** Kort status: hvor mange punkter er på plads, og kan der søges? */
export function ansoegningsStatus(tjek) { const tael = (l) => tjek.filter((t) => t.level === l).length, bad = tael("bad"), warn = tael("warn"); return { ok: tael("ok"), bad, warn, info: tael("info"), klar: bad === 0 && warn === 0, tekst: bad ? `${bad} ting skal rettes, før du kan søge` : warn ? `${warn} ting mangler stadig` : "Klar til at sende" }; }
