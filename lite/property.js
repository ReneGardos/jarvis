// Boliganalyse: byggeret, tilbygningsøkonomi, købscases og rapport. Rene funktioner (testes i node);
// data hentes af serveren (/api/property/*). Alle beløb i DKK. Vurderinger er vejledende og siges altid som sådan.

export const DEFAULTS = {
  bebygpctParcelhus: 30,   // BR18 § 170: parcelhuse højst 30 % (gælder når lokalplan/kommuneplan ikke siger andet)
  bebygpctSommerhus: 15,   // BR18 § 172
  byggeprisTilbygning: 19000, // kr./m² inkl. moms, typisk tilbygning i træ, nøglefærdig (2026-niveau, Midtjylland)
  vaerdiFaktor: 0.85,      // tilbygget m² sælges typisk lidt under områdets m²-pris
  handelsomkostninger: 0.04,
};

const r0 = (n) => (n == null || !isFinite(n) ? null : Math.round(n));
export const kr = (n) => (n == null || !isFinite(n) ? "–" : Math.round(n).toLocaleString("da-DK") + " kr");
const m2 = (n) => (n == null || !isFinite(n) ? "–" : Math.round(n).toLocaleString("da-DK") + " m²");

/** Hvor meget må der bygges? etageareal = grund × bebyggelsesprocent. */
export function buildingRights({ grund, boligareal, kaelder = 0, bebygpct, kilde, zone, type = "villa" } = {}) {
  if (!grund) return { ok: false, grund: null, note: "Grundarealet kendes ikke – byggeretten kan ikke regnes." };
  const fallback = zone === "sommerhusområde" || type === "fritidshus" ? DEFAULTS.bebygpctSommerhus : DEFAULTS.bebygpctParcelhus;
  const pct = bebygpct || fallback;
  const tilladt = grund * pct / 100;
  // Kælder tæller som udgangspunkt ikke med i etagearealet (BR18 bilag 2), så kun boligarealet bruges.
  const brugt = boligareal || 0;
  const ledig = Math.max(0, tilladt - brugt);
  return { ok: true, grund, pct, pctKilde: bebygpct ? (kilde || "plan") : `BR18 (${fallback} %)`, tilladt: r0(tilladt), brugt: r0(brugt), ledig: r0(ledig),
    udnyttelse: r0((brugt / tilladt) * 100), kaelder: kaelder || 0 };
}

/** Tilbygning: hvad koster den, og hvad er den værd? */
export function extensionCase({ ledig, kvmPris, kvm, byggepris = DEFAULTS.byggeprisTilbygning, vaerdiFaktor = DEFAULTS.vaerdiFaktor } = {}) {
  if (!ledig || ledig < 8) return { mulig: false, note: ledig != null ? `Kun ${m2(ledig)} byggeret tilbage – en tilbygning giver næppe mening.` : "Byggeretten kendes ikke." };
  const areal = Math.min(kvm || 40, ledig);
  const pris = areal * byggepris;
  const vaerdi = kvmPris ? areal * kvmPris * vaerdiFaktor : null;
  const gevinst = vaerdi != null ? vaerdi - pris : null;
  return { mulig: true, areal: r0(areal), pris: r0(pris), vaerdi: r0(vaerdi), gevinst: r0(gevinst), afkastPct: vaerdi != null ? r0((gevinst / pris) * 100) : null,
    giverMening: gevinst != null ? gevinst > 0 : null,
    note: gevinst == null ? "Mangler m²-priser i området for at vurdere værdien." : gevinst > 0 ? "Tilbygningen ser ud til at kunne betale sig ved salg." : "Tilbygningen koster mere end den tilfører i salgsværdi – byg kun for egen brug." };
}

/** Score en annonce som købscase (0–100) med begrundelser. stats = { median_kvm_pris }. */
export function dealScore(l, stats = {}) {
  const why = [];
  let s = 0;
  const med = stats.median_kvm_pris;
  const kvm = l.kvm_pris || (l.pris && l.boligareal ? l.pris / l.boligareal : null);
  let rabat = null;
  if (med && kvm) {
    rabat = (1 - kvm / med) * 100;
    if (rabat > 0) { s += Math.min(45, rabat * 2); why.push(`${Math.round(rabat)} % under områdets m²-pris`); }
    else if (rabat < -15) { s -= 10; why.push(`${Math.round(-rabat)} % over områdets m²-pris`); }
  }
  const rights = l.grundareal ? buildingRights({ grund: l.grundareal, boligareal: l.boligareal, type: l.type }) : null;
  if (rights?.ok && rights.ledig >= 40) { s += Math.min(25, rights.ledig / 4); why.push(`ca. ${m2(rights.ledig)} ubrugt byggeret`); }
  if (l.dage_til_salg >= 180) { s += 12; why.push(`${Math.round(l.dage_til_salg)} dage til salg – plads til forhandling`); }
  else if (l.dage_til_salg >= 90) { s += 6; why.push(`${Math.round(l.dage_til_salg)} dage til salg`); }
  if (l.prisfald_pct && l.prisfald_pct < 0) { s += Math.min(10, -l.prisfald_pct * 1.5); why.push(`prisen er sat ${Math.abs(Math.round(l.prisfald_pct))} % ned`); }
  if (l.byggeaar && l.byggeaar < 1980) { s += 3; why.push(`opført ${l.byggeaar} – renoveringspotentiale (og risiko)`); }
  if (/^[EFG]$/i.test(l.energimaerke || "")) { s += 3; why.push(`energimærke ${l.energimaerke.toUpperCase()} – energirenovering kan løfte værdien`); }
  const score = Math.max(0, Math.min(100, Math.round(s)));
  // Fortjeneste ved at bringe boligen op på områdets median (efter renovering) – meget groft
  const potentiale = med && l.boligareal ? l.boligareal * med - l.pris : null;
  return { score, why, rabatPct: rabat != null ? Math.round(rabat) : null, ledigByggeret: rights?.ledig ?? null, potentiale: r0(potentiale) };
}

/** Sorterede købscases i et marked. */
export function rankDeals(listings = [], stats = {}, n = 10) {
  return listings.map((l) => ({ ...l, ...dealScore(l, stats) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, n);
}

/** Komplet analyse af én adresse ud fra serverens data. */
export function analyzeProperty(d, { kvm, byggepris } = {}) {
  const b = d.bolig || {};
  const g = d.plan?.gaeldende || {};
  const rights = buildingRights({ grund: b.grundareal, boligareal: b.boligareal, kaelder: b.kaelder, bebygpct: g.bebyggelsesprocent, kilde: g.bebyggelsesprocent_kilde, zone: d.plan?.zone, type: b.type });
  const kvmPris = d.marked?.median_kvm_pris || null;
  const ext = extensionCase({ ledig: rights.ledig, kvmPris, kvm, byggepris });
  const vaerdi = kvmPris && b.boligareal ? b.boligareal * kvmPris : null;
  const sidste = (b.handler || []).find((h) => h.pris);
  const noter = [];
  if (d.plan?.zone === "landzone") noter.push("Ejendommen ligger i landzone – udvidelser ud over 250 m² samlet boligareal kræver landzonetilladelse.");
  if (g.max_etager) noter.push(`Højst ${g.max_etager} etager (${g.max_etager_kilde}).`);
  if (g.max_hoejde_m) noter.push(`Maks. bygningshøjde ${String(g.max_hoejde_m).replace(".", ",")} m (${g.max_hoejde_m_kilde}).`);
  if (!d.plan?.planer?.length) noter.push("Ingen lokalplan fundet for punktet – BR18's generelle regler gælder (fx 30 % for parcelhuse, 8,5 m højde).");
  if (!b.boligareal) noter.push("Boligens areal er ikke fundet i de åbne data – indtast det for en præcis beregning.");
  return { rights, ext, kvmPris, vaerdi: r0(vaerdi), sidste, noter };
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Rapport som HTML (bruges i chatten og på Bolig-siden). */
export function reportHTML(d, opts = {}) {
  const a = analyzeProperty(d, opts), b = d.bolig || {}, mk = d.marked || {};
  const row = (k, v) => `<tr><td>${k}</td><td style="text-align:right"><b>${v}</b></td></tr>`;
  const comps = (d.handler || []).slice(0, 8).map((h) => `<tr><td>${esc(h.adresse)}</td><td>${esc(h.dato || "")}</td><td style="text-align:right">${kr(h.pris)}</td><td style="text-align:right">${h.kvm_pris ? kr(h.kvm_pris) + "/m²" : "–"}</td></tr>`).join("");
  const deals = rankDeals(d.annoncer || [], mk, 5);
  return `<div class="prop-report">
    <h3 style="margin:0 0 4px">${esc(d.adresse?.adresse || "")}</h3>
    <div class="muted" style="font-size:12px">${[d.plan?.zone, b.type, b.byggeaar && "opført " + b.byggeaar, b.energimaerke && "energimærke " + b.energimaerke].filter(Boolean).map(esc).join(" · ")}</div>
    <table class="room-table">${row("Boligareal", m2(b.boligareal))}${row("Grundareal", m2(b.grundareal))}
      ${row("Bebyggelsesprocent", a.rights.ok ? `${a.rights.pct} % <span class="muted">(${esc(a.rights.pctKilde)})</span>` : "–")}
      ${row("Tilladt etageareal", m2(a.rights.tilladt))}${row("Ledig byggeret", m2(a.rights.ledig))}
      ${row("Områdets m²-pris (median)", a.kvmPris ? kr(a.kvmPris) + `/m² <span class="muted">(${mk.antal} handler)</span>` : "–")}
      ${mk.udvikling_pct_12m != null ? row("Prisudvikling 12 mdr.", `${mk.udvikling_pct_12m > 0 ? "+" : ""}${String(mk.udvikling_pct_12m).replace(".", ",")} %`) : ""}
      ${row("Anslået værdi", a.vaerdi ? kr(a.vaerdi) : "–")}${a.sidste ? row("Seneste handel", `${kr(a.sidste.pris)} (${esc(a.sidste.dato || "")})`) : ""}</table>
    <h4 style="margin:12px 0 4px">Tilbygning</h4>
    ${a.ext.mulig ? `<table class="room-table">${row("Areal", m2(a.ext.areal))}${row("Pris (anslået)", kr(a.ext.pris))}${row("Merværdi ved salg", kr(a.ext.vaerdi))}${row("Gevinst", kr(a.ext.gevinst))}</table>` : ""}
    <div class="muted" style="font-size:12.5px">${esc(a.ext.note)}</div>
    ${a.noter.map((n) => `<div class="muted" style="font-size:12px">• ${esc(n)}</div>`).join("")}
    ${(d.plan?.planer || []).filter((p) => p.dokument).slice(0, 3).map((p) => `<div style="font-size:12.5px"><a href="${esc(p.dokument)}" target="_blank" rel="noopener">${esc(p.type)}: ${esc(p.nr)} ${esc(p.navn)}</a></div>`).join("")}
    ${comps ? `<h4 style="margin:12px 0 4px">Handler i ${esc(d.adresse?.postnr || "")}</h4><table class="room-table"><tbody>${comps}</tbody></table>` : `<div class="muted" style="font-size:12px;margin-top:8px">Ingen handelsdata hentet.</div>`}
    ${deals.length ? `<h4 style="margin:12px 0 4px">Bedste købscases til salg nu</h4>${dealsHTML(deals)}` : ""}
    <div class="muted" style="font-size:11.5px;margin-top:8px">Kilder: ${Object.values(d.kilder || {}).map(esc).join(", ") || "–"}. Vejledende – tjek lokalplanen, BBR og servitutter før køb eller byggeri.${Object.keys(d.fejl || {}).length ? " Ikke hentet: " + Object.keys(d.fejl).map(esc).join(", ") + "." : ""}</div></div>`;
}

export function dealsHTML(deals) {
  return deals.map((x) => `<div class="deal"><div class="row"><b class="grow">${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.adresse)}</a>` : esc(x.adresse)}</b><span class="badge ${x.score >= 50 ? "ok" : "warn"}">${x.score}</span></div>
    <div class="muted" style="font-size:12px">${kr(x.pris)} · ${m2(x.boligareal)} · grund ${m2(x.grundareal)}${x.potentiale > 0 ? ` · potentiale ca. ${kr(x.potentiale)}` : ""}</div>
    <div style="font-size:12.5px">${x.why.map(esc).join(" · ")}</div></div>`).join("");
}

/** Markedsrapport for et postnummer. */
export function marketHTML(d) {
  const mk = d.marked || {}, deals = rankDeals(d.annoncer || [], mk, 10);
  return `<div class="prop-report"><h3 style="margin:0 0 4px">Marked ${esc(d.postnr)} · ${esc(d.type)}</h3>
    <div style="font-size:13px">Median ${mk.median_kvm_pris ? kr(mk.median_kvm_pris) + "/m²" : "–"} (${mk.antal || 0} handler, 24 mdr.)${mk.p25 ? ` · spænd ${kr(mk.p25)}–${kr(mk.p75)}` : ""}${mk.udvikling_pct_12m != null ? ` · ${mk.udvikling_pct_12m > 0 ? "+" : ""}${String(mk.udvikling_pct_12m).replace(".", ",")} % på 12 mdr.` : ""} · ${(d.annoncer || []).length} til salg</div>
    ${deals.length ? `<h4 style="margin:12px 0 4px">Købscases</h4>${dealsHTML(deals)}` : `<div class="muted">Ingen oplagte købscases lige nu.</div>`}
    <div class="muted" style="font-size:11.5px;margin-top:8px">Score: pris under områdets m²-pris, ubrugt byggeret på grunden, liggetid og prisfald. Vejledende.${Object.keys(d.fejl || {}).length ? " Ikke hentet: " + Object.keys(d.fejl).map(esc).join(", ") + "." : ""}</div></div>`;
}
