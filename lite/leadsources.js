// Hvor firmaerne kommer fra: CVR-registret (når loginnet er sat op) + åbne kortdata + websøgning – slået sammen uden dubletter.
import { findPlaces } from "./osm.js";

/** Landsdele → postnumre. Bruges, når der søges bredere end en by. */
export const LANDSDELE = [
  [/hele landet|hele danmark|^danmark$/, [[1000, 9990]]], [/nordjylland/, [[7700, 7790], [7900, 7990], [9000, 9990]]], [/midtjylland|midt- og vestjylland/, [[6900, 7680], [7800, 7884], [8000, 8990]]],
  [/vestjylland/, [[6800, 6990], [7400, 7680]]], [/østjylland/, [[7100, 7160], [8000, 8990]]], [/sønderjylland/, [[6100, 6560]]], [/syddanmark|sydjylland/, [[5000, 5985], [6000, 7330]]],
  [/^jylland|hele jylland/, [[6000, 9990]]], [/fyn/, [[5000, 5985]]], [/nordsjælland/, [[2950, 3670]]], [/hovedstaden|storkøbenhavn/, [[1000, 3790]]], [/sjælland/, [[4000, 4990]]], [/bornholm/, [[3700, 3790]]],
];

/** "8800", "8000-8270", "Midtjylland" → postnummer-intervaller. Tom = skal slås op. Ren funktion. */
export function postnumreAf(omraade) {
  const t = String(omraade || "").toLowerCase().trim();
  const iv = [...t.matchAll(/\b(\d{4})\s*(?:-|–|til)\s*(\d{4})\b/g)].map((m) => [Number(m[1]), Number(m[2])]).filter(([a, b]) => a <= b);
  if (iv.length) return iv;
  const nr = [...t.matchAll(/\b([1-9]\d{3})\b/g)].map((m) => [Number(m[1]), Number(m[1])]);
  if (nr.length) return nr;
  return LANDSDELE.find(([re]) => re.test(t))?.[1] || [];
}

/** Postnumrene i en by eller inden for `km` af den. Slår op, når teksten ikke selv siger det. Kaster ikke. */
export async function postnumre(omraade, km = 0, f = globalThis.fetch) {
  const fast = postnumreAf(omraade);
  if (fast.length && !(km > 0 && fast.length === 1 && fast[0][0] === fast[0][1])) return fast;
  try {
    const h = (await (await f(`https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: `${omraade}, Danmark`, format: "json", limit: "1", countrycodes: "dk", addressdetails: "1" })}`, { headers: { Accept: "application/json" } })).json())?.[0];
    if (!h) return fast;
    try {
      const r = await f(`https://api.dataforsyningen.dk/postnumre?cirkel=${Number(h.lon)},${Number(h.lat)},${Math.max(3, Math.min(60, Number(km) || 0)) * 1000}`);
      if (r.ok) { const l = (await r.json()).map((p) => Number(p.nr)).filter((n) => n >= 1000); if (l.length) return l.map((n) => [n, n]); }
    } catch { /* adressetjenesten er nede – brug byens eget postnummer */ }
    const p = Number(h.address?.postcode); if (p >= 1000) return [[p, p]];
  } catch { /* kortet er nede */ }
  return fast;
}

const ren = (s) => String(s || "").toLowerCase().replace(/\b(aps|a\/s|i\/s|ivs|k\/s|p\/s|amba|smba)\b|[^\p{L}\p{N}]/gu, "");
const tlf = (s) => String(s || "").replace(/\D/g, "").slice(-8);
/** Slå lister sammen. CVR-poster kommer først og beholder deres felter; kortet udfylder hullerne. Ren funktion. */
export function saml(...lister) {
  const ud = [];
  for (const x of lister.flat()) {
    if (!x?.navn) continue;
    const m = ud.find((y) => (x.cvr && y.cvr && String(x.cvr) === String(y.cvr)) || (ren(x.navn) && ren(x.navn) === ren(y.navn) && (!(x.cvr && y.cvr))) || (tlf(x.telefon).length === 8 && tlf(x.telefon) === tlf(y.telefon) && !(x.cvr && y.cvr)));
    if (m) { for (const k of ["telefon", "email", "web", "adresse", "branche"]) m[k] ||= x[k]; } else ud.push({ ...x });
  }
  return ud;
}

/** Hent fra CVR og kortet på samme tid. Returnerer { firmaer, cvr: "ok"|"mangler"|"fejl", fejl, tal } og kaster ikke. */
export async function findAlle(a, deps, f = globalThis.fetch) {
  const branche = String(a.branche || ""), omraade = String(a.omraade || ""), antal = Number(a.antal) || 25, km = Number(a.km) || 0;
  const ansatte = Number(a.min_ansatte) || Number(a.max_ansatte), nye = Number(a.nye_dage) || 0;
  let cvr = "mangler", fejl = "";
  const [reg, kort] = await Promise.all([
    (async () => {
      if (!deps.api?.post) return [];
      try {
        const p = await (deps.postnumre || postnumre)(omraade, km, f); if (!p.length) { cvr = "fejl"; fejl = `Jeg kender ikke postnumrene for ${omraade}`; return []; }
        const r = await deps.api.post("/api/leads/cvr", { branche, postnumre: p.slice(0, 200), antal: Math.min(300, antal * 2 + (Number(a.kendte) || 0)), min_ansatte: Number(a.min_ansatte) || 0, max_ansatte: Number(a.max_ansatte) || 0, nye_dage: nye });
        if (r?.sat_op) cvr = "ok"; return (r?.firmaer || []).map((x) => ({ ...x, kilde: "cvr" }));
      } catch (e) { cvr = "fejl"; fejl = String(e?.message || e).slice(0, 160); return []; }
    })(),
    // Kortet kender hverken ansatte eller startdato – så er kun CVR nok
    (async () => { if (ansatte || nye) return []; try { return ((await (deps.places || ((b, o, x) => findPlaces(b, o, f, x)))(branche, omraade, { km }))?.places || []).map((x) => ({ ...x, kilde: "kort" })); } catch { return []; } })(),
  ]);
  return { firmaer: saml(reg, kort), cvr, fejl, tal: { cvr: reg.length, kort: kort.length } };
}

const celle = (v) => { let s = String(v ?? "").replace(/\s+/g, " ").trim(); if (/^[=+\-@\t]/.test(s) && !/^\+?\d[\d ]*$/.test(s)) s = "'" + s; return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };   // ' foran = kan ikke blive en formel i Excel
/** Hele listen som CSV (semikolon + BOM, så dansk Excel åbner den rigtigt). Ren funktion. */
export function csv(list, status = {}) {
  const K = [["Firma", (l) => l.navn], ["Score", (l) => l.score], ["Status", (l) => status[l.status] || l.status], ["Telefon", (l) => l.telefon], ["E-mail", (l) => l.email], ["Hjemmeside", (l) => l.web], ["Adresse", (l) => l.adresse], ["Branche", (l) => l.branche],
    ["Ansatte", (l) => l.ansatte], ["CVR", (l) => l.cvr], ["Reklamebeskyttet", (l) => (l.reklamebeskyttet ? "Ja" : l.ikke_i_cvr ? "Ukendt" : "Nej")], ["Behov", (l) => l.rapport?.behov || l.hvorfor], ["Tilbyd", (l) => l.rapport?.tilbyd], ["Spørg efter", (l) => l.rapport?.person], ["Ring igen", (l) => l.ring_igen], ["Note", (l) => l.note]];
  return "\ufeff" + [K.map(([n]) => n).join(";"), ...list.map((l) => K.map(([, f]) => celle(f(l))).join(";"))].join("\r\n");
}

export const FILTRE = { alle: "Alle", ring: "Klar til opkald", undersoegt: "Undersøgt", aftalt: "Ring igen", varm: "Interesserede", moede: "Møder", ikke: "Må ikke ringes op" };
/** Filtrér og søg i listen, bedste først. `maa` = maaRinge fra callcenter.js. Ren funktion. */
export function filtrer(list, { filter = "alle", q = "" } = {}, maa = () => ({ ok: true })) {
  const s = q.toLowerCase().trim();
  const F = { alle: () => true, ring: (l) => maa(l).ok && l.status !== "moede", undersoegt: (l) => !!l.rapport, aftalt: (l) => !!l.ring_igen && maa(l).ok, varm: (l) => l.status === "svar", moede: (l) => l.status === "moede", ikke: (l) => !maa(l).ok };
  return (list || []).filter((l) => (F[filter] || F.alle)(l) && (!s || [l.navn, l.branche, l.adresse, l.note, l.cvr].some((x) => String(x || "").toLowerCase().includes(s)))).sort((a, b) => (b.score || 0) - (a.score || 0));
}
