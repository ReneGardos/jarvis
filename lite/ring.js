// "Jarvis, bestil bord hos Latin fredag kl. 19 til fire" – find nummeret, sig hvad der sker, og ring, når brugeren siger ja.
// Fuldautomatisk (René, 25/12): har brugeren SELV bedt om opkaldet og selv nævnt stedet eller nummeret, og er der ét sikkert fund,
// ringer Jarvis efter STOP_MS uden at spørge. "Stop" når altid at virke i den tid. I alle andre tilfælde (AI'en fandt på stedet,
// flere steder at vælge imellem, en gammel besked) spørges der først. Samme bestilling ringes aldrig op to gange.
import { esc, save, state, toast } from "./core.js";
import * as P from "./phone.js";
import { fraSide, sammeFirma } from "./leads.js";
import { osmTags, overpassQuery, parseOsm, udvid } from "./osm.js";

export const FRIST = 3 * 60_000;
export const STOP_MS = 8000;
const IGEN = 15 * 60_000;
let venter = null, sidste = 0, ur = null;          // { id, at, to, sted, opgave } eller { id, at, valg: [...], opgave }

const cifre = (n) => String(n || "").replace(/\D/g, "").replace(/^(00)?45(?=\d{8}$)/, "");
/** Et almindeligt dansk nummer (eller et udenlandsk med +). 90-numre er overtakserede, og alarmnumre ringes aldrig op. Ren funktion. */
export function godtNummer(n) {
  const s = String(n || "").trim(), d = cifre(s);
  if (/^\+(?!45)/.test(s.replace(/\s/g, ""))) return d.length >= 7 && d.length <= 15;
  return /^[2-9]\d{7}$/.test(d) && !d.startsWith("90");
}

/** Er det et ja eller nej til opkaldet? Kun korte, tydelige svar tæller – "ja, men gør det til kl. 20" er en rettelse. Ren funktion. */
export function svar(t) {
  const s = String(t || "").toLowerCase().replace(/[.,!?"“”]/g, " ").replace(/\s+/g, " ").trim();
  if (/^(nej|nej tak|stop|stop stop|stop det|vent|annuller|annullér|glem det|lad være|ikke alligevel|nej (ikke|lad være|stop).*)$/.test(s)) return "nej";
  if (/^(ja|jo|jep|ja tak|ja gerne|okay|ok|gør det|ring|ring op|ring bare|ring til dem|ring nu)( (ja|tak|ja tak|gerne|bare|gør det|ring|ring op|ring bare|ring nu|til dem|nu|du må gerne|det må du gerne|jarvis))*$/.test(s)) return "ja";
  return "";
}

const ord = (s) => String(s || "").toLowerCase().replace(/[^a-zæøåé0-9 ]/g, " ").split(/\s+/).filter(Boolean);
/** Har brugeren selv bestilt netop det her opkald? `sagt` = brugerens egne seneste beskeder. Ren funktion. */
export function egenOrdre(sagt, a) {
  const t = " " + ord(sagt).join(" ") + " ";
  if (!/ (ring|ringe|ringer|bestil|bestille|book|booke|afbestil|afbestille|aflys|aflyse|flyt|reserver|reservér|reservere) /.test(t) || / (ikke|måske|hvordan) /.test(t)) return false;
  if (a.nummer || a.to) return cifre(a.nummer || a.to).length >= 8 && cifre(String(sagt)).includes(cifre(a.nummer || a.to));
  const s = ord(a.sted).filter((w) => w.length > 2 && !/^(restaurant|café|cafe|pizzeria|frisør|salon|hos|den|det)$/.test(w));
  return s.length > 0 && s.every((w) => t.includes(` ${w}`));
}

/** "den første", "nummer to" eller navnet → plads på listen (-1 = ingen af dem). Ren funktion. */
export function valgt(t, liste) {
  const s = String(t || "").toLowerCase().replace(/[.,!?]/g, " ").trim();
  if (!s || s.length > 60) return -1;
  const i = [/^(den |nummer |nr )?(første|1|et|en)$/, /^(den |nummer |nr )?(anden|andet|2|to)$/, /^(den |nummer |nr )?(tredje|3|tre)$/, /^(den |nummer |nr )?(fjerde|4|fire)$/].findIndex((re) => re.test(s));
  if (i >= 0) return i < liste.length ? i : -1;
  const m = liste.map((x, j) => (s.includes(x.navn.toLowerCase()) || (s.length > 3 && x.navn.toLowerCase().includes(s)) ? j : -1)).filter((j) => j >= 0);
  return m.length === 1 ? m[0] : -1;
}

const hent = async (url, f) => { const r = await f(url, { headers: { Accept: "application/json" } }); if (!r.ok) throw new Error("kortet svarer ikke"); return r.json(); };
const kort = (q, n) => `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q, format: "json", limit: String(n), countrycodes: "dk", extratags: "1", addressdetails: "1" })}`;

/** Find ét bestemt steds nummer: egne kunder → kortet → stedets hjemmeside → CVR. Returnerer en liste (flere = brugeren vælger). */
export async function findNummer(sted, by, deps, fetchFn = globalThis.fetch) {
  const s = String(sted).toLowerCase().trim();
  const egne = [...(state.business?.customers || []).map((k) => ({ navn: k.name || k.navn || "", telefon: k.phone || k.telefon || k.tlf || "" })), ...(state.settings.leads?.list || []).filter((l) => !l.ring_aldrig)]
    .filter((k) => k.navn && k.navn.toLowerCase() === s && godtNummer(k.telefon));
  if (egne.length) return egne.slice(0, 1).map((k) => ({ navn: k.navn, telefon: k.telefon, adresse: k.adresse || "", kilde: "dine kontakter" }));
  const ud = [];
  try {
    for (const h of await hent(kort([sted, by].filter(Boolean).join(", "), 6), fetchFn)) {
      const t = h.extratags || {}, a = h.address || {}, navn = h.name || String(h.display_name || "").split(",")[0];
      const adresse = [[a.road, a.house_number].filter(Boolean).join(" "), [a.postcode, a.city || a.town || a.village].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      if (!["amenity", "shop", "craft", "office", "healthcare", "leisure", "tourism"].includes(h.class || h.category) || !sammeFirma(sted, { navn, adresse })) continue;
      let telefon = String(t.phone || t["contact:phone"] || t["contact:mobile"] || "").split(/[;,]/)[0].trim(), kilde = "kortet";
      const web = t.website || t["contact:website"] || "";
      if (!godtNummer(telefon) && /^https:\/\//i.test(web) && deps.api?.side) { try { telefon = fraSide((await deps.api.side(web)).text).telefon; kilde = "deres hjemmeside"; } catch { telefon = ""; } }
      if (godtNummer(telefon) && !ud.some((x) => cifre(x.telefon) === cifre(telefon))) ud.push({ navn, telefon, adresse, kilde });
    }
  } catch { /* kortet er nede – prøv CVR */ }
  if (ud.length) return ud.slice(0, 3);
  try {
    const c = await deps.research?.cvr?.(sted);
    if (c && godtNummer(c.telefon) && sammeFirma(sted, c) && (!by || String(c.adresse || "").toLowerCase().includes(String(by).toLowerCase()))) return [{ navn: c.navn, telefon: String(c.telefon), adresse: c.adresse || "", kilde: "CVR" }];
  } catch { /* intet fund */ }
  return [];
}

// Madord → det, der står i navnet eller i kortets (engelske) køkken-mærke
const MAD = [[/pizz/, "pizz"], [/sushi/, "sushi"], [/burger/, "burger"], [/kebab|shawarma/, "kebab"], [/thai/, "thai"], [/kines/, "kines|chinese"], [/indisk/, "indisk|indian"], [/italien/, "ital"],
  [/grill/, "grill"], [/sandwich|smørrebrød/, "sandwich|smørrebrød"], [/vietnam/, "vietnam"], [/mexi/, "mexi"], [/steak|bøf/, "steak|bøf"]];
/** Find steder af en slags ("pizzeria", "frisør") i en by – kun dem med nummer. */
export async function findSlags(slags, by, fetchFn = globalThis.fetch) {
  const s = String(slags || "").toLowerCase(), mad = MAD.find(([re]) => re.test(s))?.[1] || "";
  const tags = mad || /takeaway|mad\b/.test(s) ? [["amenity", "restaurant"], ["amenity", "fast_food"]] : osmTags(s);
  if (!tags.length || !by) return [];
  try {
    const hit = (await hent(kort(by, 1), fetchFn))?.[0]; if (!hit?.boundingbox) return [];
    const [a, b, c, d] = hit.boundingbox.map(Number);
    const q = overpassQuery(tags, udvid([a, c, b, d], 2), 60, mad);
    const r = await fetchFn("https://overpass-api.de/api/interpreter", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(q) });
    if (!r.ok) return [];
    return parseOsm(await r.json()).filter((x) => godtNummer(x.telefon)).slice(0, 3).map((x) => ({ navn: x.navn, telefon: x.telefon, adresse: x.adresse, kilde: "kortet" }));
  } catch { return []; }
}

const navn = () => String(state.settings.profile?.navn || "").trim();
const tel = (n) => String(n).replace(/[^\d+]/g, "");
const ny = (x) => (venter = { id: "r" + Date.now().toString(36) + ++sidste, at: Date.now(), ...x });
export const nulstil = () => { venter = null; clearTimeout(ur); };

/** Vis opkaldet og spørg. */
async function klargoer(s, opgave, auto = null) {
  const hos = s.navn || s.telefon;
  let p;
  try { p = (await P.previewCall(s.telefon, opgave, navn())).preview; }
  catch (e) {
    venter = null;
    const ring = `<a class="btn sm" href="tel:${esc(tel(s.telefon))}">Ring selv til ${esc(s.telefon)}</a>`;
    return { ok: false, text: `Jeg fandt ${hos} på ${s.telefon}, men jeg kan ikke ringe: ${e.message || "telefonen svarer ikke"}`, html: `<p>${ring} <button class="btn sub sm" type="button" data-gopage="telefon">Åbn Telefon</button></p>` };
  }
  const v = ny({ to: p.to, sted: hos, opgave });
  if (auto) {
    state.settings.ringSidst = { key: auto.key, at: Date.now() }; save("settings");
    clearTimeout(ur);
    ur = setTimeout(async () => { if (venter?.id !== v.id) return; const r = await ring(auto.sig); if (!r.ok) auto.sig?.(r.text); else toast(r.text, 5000); }, auto.ms);
    return { ok: true, text: `Jeg ringer til ${hos}${s.adresse ? `, ${s.adresse}` : ""} på ${s.telefon} om lidt. Sig stop, hvis det er forkert.\n${opgave}`,
      html: `<p><button class="btn sub sm" type="button" data-ring="nej:${v.id}">Stop</button> <button class="btn ghost sm" type="button" data-ring="ja:${v.id}">Ring nu</button></p>` };
  }
  return { ok: true, text: `${hos}${s.adresse ? `, ${s.adresse}` : ""}: ${s.telefon}${s.kilde ? ` (fra ${s.kilde})` : ""}.\n${opgave}\nSkal jeg ringe?`,
    html: `<p><button class="btn sm" type="button" data-ring="ja:${v.id}">Ring op</button> <button class="btn ghost sm" type="button" data-ring="nej:${v.id}">Nej</button></p><p class="muted">Jarvis siger først: "${esc(p.first_sentence)}" Højst ${esc(p.max_minutes)} min. Opkaldet koster pr. minut.</p>` };
}

/** Sidste udvej: søg på nettet, og læs nummeret på en side, der handler om stedet. */
async function fraNettet(sted, by, deps) {
  if (!deps.api?.search || !deps.api?.side) return [];
  try {
    const r = await deps.api.search(`${sted} ${by} telefonnummer kontakt`.replace(/\s+/g, " "));
    const navne = ord(sted).filter((w) => w.length > 2);
    for (const s of (r.sources || []).filter((x) => /^https:/.test(x.url || "") && navne.every((w) => ` ${ord(x.title).join(" ")} ${ord(x.url).join(" ")}`.includes(w))).slice(0, 3)) {
      try {
        const t = String((await deps.api.side(s.url)).text || ""), f = fraSide(t).telefon;
        if (godtNummer(f) && navne.every((w) => t.toLowerCase().includes(w)) && (!by || t.toLowerCase().includes(by.toLowerCase()))) return [{ navn: sted, telefon: f, adresse: by, kilde: new URL(s.url).hostname.replace(/^www\./, "") }];
      } catch { /* prøv den næste side */ }
    }
  } catch { /* søgningen svarer ikke */ }
  return [];
}

/** Værktøjet phone_call: find stedet, og ring – eller spørg først, hvis noget er usikkert. */
export async function forbered(a, deps, fetchFn = globalThis.fetch) {
  const key = [a.sted || a.slags, a.nummer || a.to, a.opgave].map((x) => ord(x).join(" ")).join("|"), sidst = state.settings.ringSidst;
  if (sidst && sidst.key === key && Date.now() - sidst.at < IGEN) return { ok: true, text: "Det opkald er allerede sat i gang." };
  nulstil();
  const auto = deps.friskt && egenOrdre(deps.sagt || "", a) ? { key, sig: deps.sig, ms: deps.stopMs || STOP_MS } : null;
  let opgave = String(a.opgave || a.task || "").replace(/\s+/g, " ").trim(); const sted = String(a.sted || "").trim(), by = String(a.by || "").trim(), nummer = String(a.nummer || a.to || "").trim();
  if (opgave.length < 8) return { ok: false, text: "Hvad skal jeg sige, når jeg ringer? Fx dato, klokkeslæt og hvor mange I er." };
  const mit = state.settings.profile?.telefon || state.settings.jobsoeg?.tlf || "";
  if (mit && !opgave.replace(/\D/g, "").includes(cifre(mit))) opgave += ` Spørger de efter et telefonnummer, er det ${mit}.`;
  if (nummer) {
    if (!godtNummer(nummer)) return { ok: false, text: `Jeg ringer ikke til ${nummer}. Det er enten ikke et helt nummer eller et overtakseret nummer.` };
    return klargoer({ navn: sted, telefon: nummer }, opgave, auto);
  }
  if (!sted && !a.slags) return { ok: false, text: "Hvem skal jeg ringe til?" };
  if (!sted && !by) return { ok: false, text: "Hvilken by skal det være i?" };
  let l = sted ? await findNummer(sted, by, deps, fetchFn) : await findSlags(a.slags, by, fetchFn);
  if (!l.length && sted) l = await fraNettet(sted, by, deps);
  if (!l.length) return { ok: false, text: `Jeg kunne ikke finde et telefonnummer til ${sted || a.slags}${by ? ` i ${by}` : ""}. ${sted && !by ? "Hvilken by ligger det i, eller har du nummeret?" : "Har du nummeret?"}` };
  if (l.length === 1) return klargoer(l[0], opgave, sted ? auto : null);
  const v = ny({ valg: l, opgave });
  return { ok: true, text: `Jeg fandt ${l.length}. Hvem skal jeg ringe til?\n${l.map((x, i) => `${i + 1}. ${x.navn}${x.adresse ? `, ${x.adresse}` : ""}`).join("\n")}`,
    html: `<p>${l.map((x, i) => `<button class="btn sub sm" type="button" data-ring="v${i}:${v.id}">${esc(x.navn)}</button>`).join(" ")}</p>` };
}

/** Når opkaldet er slut: sig det, og læg svaret i samtalen, så man kan bygge videre på det ("læg det i kalenderen"). */
function faerdig(o, v, sig) {
  const t = v.error ? `Opkaldet til ${o.sted} gik ikke igennem: ${v.error}` : `Jeg har talt med ${o.sted}. ${v.summary || "Der er ikke noget resumé."}${v.result && v.result !== "løst" ? ` (${v.result})` : ""}`;
  (state.settings.callLog ||= []).unshift({ at: Date.now(), to: o.to, task: o.opgave.slice(0, 200), summary: v.summary || "", error: v.error || "", transcript: (v.transcript || "").slice(0, 3000) });
  state.settings.callLog.length = Math.min(state.settings.callLog.length, 20); save("settings");
  sig?.(t); toast(t, 9000);
  try { if (globalThis.Notification?.permission === "granted") new Notification("Jarvis", { body: t.slice(0, 180) }); } catch { /* ingen notifikationer */ }
}

async function ring(sig) {
  const o = venter; nulstil();                                     // først: et dobbelttryk må ikke give to opkald
  try {
    const r = await P.placeCall(o.to, o.opgave, navn());
    P.watchCall(r.call_id, (v) => faerdig(o, v, sig));
    return { ok: true, text: `Jeg ringer til ${o.sted} nu og siger til, når jeg har svar.` };
  } catch (e) { return { ok: false, text: `Opkaldet kunne ikke startes: ${e.message || e}` }; }
}

/**
 * Brugerens næste besked. null = den handler ikke om opkaldet (og så er opkaldet glemt); ellers et løfte om svaret.
 * Selve afgørelsen er synkron med vilje: chatten tegner svarboblen i samme øjeblik, og må ikke vente på noget her.
 */
export function besked(tekst, sig, nu = Date.now()) {
  if (!venter) return null;
  if (nu - venter.at > FRIST) { venter = null; return null; }
  const s = svar(tekst);
  if (s === "nej") { nulstil(); state.settings.ringSidst = null; return Promise.resolve({ ok: true, text: "Okay, jeg ringer ikke." }); }
  if (venter.valg) { const i = valgt(tekst, venter.valg); if (i >= 0) return klargoer(venter.valg[i], venter.opgave); }
  else if (s === "ja") return ring(sig);
  nulstil();                                                            // en rettelse eller et nyt emne stopper også nedtællingen
  state.settings.ringSidst = null;
  return null;
}

/** Knapperne i kortet: "ja:<id>", "nej:<id>", "v0:<id>". */
export async function knap(vaerdi, sig) {
  const [hvad, id] = String(vaerdi).split(":");
  if (!venter || venter.id !== id || Date.now() - venter.at > FRIST) return { ok: false, text: "Det opkald gælder ikke længere. Sig det igen, så gør jeg det klar." };
  if (hvad === "nej") { nulstil(); state.settings.ringSidst = null; return { ok: true, text: "Okay, jeg ringer ikke." }; }
  if (hvad === "ja" && venter.to) return ring(sig);
  const s = venter.valg?.[Number(hvad.slice(1))];
  return s ? klargoer(s, venter.opgave) : { ok: false, text: "Prøv igen." };
}
