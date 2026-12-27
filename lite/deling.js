// Fælles projekter: holder et delt projekt ens hos alle deltagere.
//
// state.delte[projekt-id] er denne enheds kopi af det, serveren har: { seq, role, me, members, items, koe, her, fejl, vent, grav }.
//   items  det, serveren har (key → { kind, id, title, data, rev, by, at })
//   koe    ændringer til ting, der ikke bor i et værktøj her (andres opgaver, delte samtaler, sletninger)
//   her    ting, der er lagt ind i et værktøj på denne enhed, så en forskel betyder "rettet her"
// Rettes den samme ting to steder på én gang, går intet tabt: den ene udgave gemmes som en kopi.
import { SLAGS, aabenNu, egne, iVaerktoej, noegle } from "./projekt.js";
import { cleanDesign } from "./grafik.js";
import { hash, markConvDeleted } from "./sync.js";
import { normalizeDoc } from "./docs.js";

const P = "/api/shared-projects", F = "/api/project-files";
const DELES = ["tegning", "model3d", "beregning", "dokument", "hjemmeside", "regning", "ejendom", "moede", "sag", "plan", "design", "faktura", "tilbud", "boligsag", "animation", "bordfelt", "investering", "teknik", "fil", "opgave"];
const FLYGTIG = ["updated", "updatedAt", "dato", "billede", "folder", "embedding", "tokens", "bilag", "mangler"];
export const aftryk = (d) => { const o = { ...(d || {}) }; for (const k of FLYGTIG) delete o[k]; return hash(o); };

/** Indhold fra andre: tegn, der kan bryde ud af HTML, byttes, for tegne- og 3D-siderne viser navne mange steder. */
const TEGN = { "<": "‹", ">": "›", '"': "”", "'": "’", "`": "´" };
const sikker = (t) => t.replace(/[<>"'`]/g, (c) => TEGN[c]);
export function rens(v, dybde = 0) {
  if (typeof v === "string") return sikker(v);
  if (!v || typeof v !== "object" || dybde > 40) return typeof v === "object" ? null : v;
  if (Array.isArray(v)) return v.map((x) => rens(x, dybde + 1));
  return Object.fromEntries(Object.entries(v).filter(([k]) => k !== "__proto__").map(([k, x]) => [sikker(k), rens(x, dybde + 1)]));
}
const vaelg = (o, ks) => Object.fromEntries(ks.filter((k) => o?.[k] !== undefined && o[k] !== null).map((k) => [k, o[k]]));
const SMAA = new Set(["info", "opgave", "fil"]);
const tekst = (v, n) => String(v ?? "").slice(0, n), OKID = /^[A-Za-z0-9_.:-]{1,80}$/;

/** Det, der sendes, og det, der modtages. Kun kendte felter for de små ting. */
export function ud(k, x) {
  if (SMAA.has(k) || k === "samtale") return ind(k, "", x || {});
  if (k === "hjemmeside") { const { checkpoints, redo, ...r } = x || {}; return JSON.parse(JSON.stringify(r)); }      // versionerne bliver på enheden
  return JSON.parse(JSON.stringify(x ?? {}));
}
/** Kode og billeder i en hjemmeside skal frem præcis, som de er (de vises kun i en lukket ramme). Alt andet renses. */
const filer = (o) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([k, v]) => typeof v === "string" && k !== "__proto__").map(([k, v]) => [k.slice(0, 300), v]));
export function ind(k, id, d) {
  if (!d || typeof d !== "object") return null;
  if (k === "info") { const L = (v) => (Array.isArray(v) ? v : []), mp = L(d.mapper).filter((m) => OKID.test(m?.id) && m.navn).slice(0, 100).map((m) => ({ id: m.id, navn: sikker(tekst(m.navn, 60)), ...(OKID.test(m.over || "") ? { over: m.over } : {}) }));
    return { ...vaelg(rens(d), ["type", "color"]), name: tekst(d.name, 60), instructions: tekst(d.instructions, 20000), mapper: mp,
      plads: Object.fromEntries(Object.entries(d.plads && typeof d.plads === "object" ? d.plads : {}).filter(([a, b]) => a.length <= 120 && a !== "__proto__" && OKID.test(b)).slice(0, 3000).map(([a, b]) => [sikker(a), b])),
      ...(d.raekke && typeof d.raekke === "object" && Object.keys(d.raekke).length ? { raekke: Object.fromEntries(Object.entries(d.raekke).filter(([a, b]) => a.length <= 120 && a !== "__proto__" && Number.isInteger(b)).slice(0, 3000).map(([a, b]) => [sikker(a), b])) } : {}),
      ...(L(d.kommentarer).length ? { kommentarer: L(d.kommentarer).filter((q) => OKID.test(q?.id) && typeof q.key === "string" && q.tekst).slice(-400).map((q) => ({ id: q.id, key: sikker(tekst(q.key, 120)), tekst: tekst(q.tekst, 1000), af: Number.isInteger(q.af) ? q.af : 0, t: Number.isFinite(q.t) ? q.t : 0 })) } : {}),
      ...(d.trin && typeof d.trin === "object" && Object.keys(d.trin).length ? { trin: Object.fromEntries(Object.entries(d.trin).filter(([a, b]) => /^[a-z]{2,20}$/.test(a) && (b === "ja" || b === "nej")).slice(0, 60)) } : {}),
      budget: L(d.budget).filter((b) => OKID.test(b?.id) && b.tekst).slice(0, 500).map((b) => ({ id: b.id, tekst: sikker(tekst(b.tekst, 120)), beloeb: Number.isFinite(+b.beloeb) ? +b.beloeb : 0, betalt: b.betalt === true })) }; }
  if (k === "opgave") return { ...rens(vaelg(d, ["due", "priority", "createdAt"])), title: tekst(d.title, 200), done: d.done === true, ...(Number.isInteger(d.til) && d.til > 0 ? { til: d.til } : {}) };
  if (k === "fil") return { ...rens(vaelg(d, ["fil", "size", "createdAt"])), title: tekst(d.title, 200), text: tekst(d.text, 40000), source: tekst(d.source || d.title, 200) };
  if (k === "samtale") return { title: tekst(d.title, 120), messages: (Array.isArray(d.messages) ? d.messages : []).filter((m) => typeof m?.content === "string" && m.content.trim() && ["user", "assistant"].includes(m.role)).slice(-400).map((m) => ({ role: m.role, content: tekst(m.after && !m.afterPriv ? `${m.content}\n\n${m.after}` : m.content, 60000), ts: +m.ts || 0, ...(m.role === "user" && Number.isInteger(m.af) ? { af: m.af } : {}) })) };
  if (k === "hjemmeside") { const { files, published, checkpoints, redo, ...r } = d; return { ...rens(r), id, files: filer(files), ...(published ? { published: filer(published) } : {}) }; }
  if (k === "dokument") return JSON.parse(JSON.stringify({ ...normalizeDoc({ ...d, id }, { now: +d.updatedAt || Date.now() }), id }));   // smider ukendt og HTML væk, men holder teksten ordret
  if (k === "design") return JSON.parse(JSON.stringify({ ...cleanDesign({ ...d, id }, +d.updatedAt || Date.now()), id }));
  return { ...rens(d), id };
}

const boks = (s, f) => { const c = ((s.delte ||= {})[f.delt.id] ||= { seq: 0, items: {} }); for (const k of ["items", "koe", "her", "fejl", "vent", "grav"]) c[k] ||= {}; return c; };
/** Tingen i værktøjet her – kun hvis den hører til projektet. Ellers kunne en deltager overskrive ens private ting med et kendt id. */
const taget = (s, f, k, id) => (k === "info" ? f : egne(s, f).some((t) => t.k === k && t.id === id) ? iVaerktoej(s, k, id) : null);
/** Er tingen åben på skærmen lige nu? Så må den ikke skiftes ud under hænderne på én. */
const AKTIV = { tegning: (s) => s.settings.cadProjectId, beregning: (s) => s.settings.labAktiv, model3d: (s) => s.settings.print3d?.doc?.id, hjemmeside: (s) => s.settings.currentProject, design: () => { try { return localStorage.getItem("jarvis_grafik_cur"); } catch { return ""; } } };
const aaben = (s, k, id, side) => side && (SLAGS[k]?.side === side || (k === "hjemmeside" && side === "web")) && (AKTIV[k] ? AKTIV[k](s) === id : aabenNu.ting?.k === k && aabenNu.ting.id === id);

function skriv(s, f, k, id, data, roert) {
  if (k === "info") { Object.assign(f, data); roert.add("folders"); return; }
  const S = SLAGS[k], L = S.liste(s), gl = L.find((x) => x.id === id); if (S.laes) return;
  const x = S.mappe ? { ...gl, ...data, id, folder: f.id } : k === "hjemmeside" ? { ...data, id, ...(gl?.checkpoints ? { checkpoints: gl.checkpoints } : {}), ...(gl?.redo ? { redo: gl.redo } : {}) } : { ...data, id };
  S.saet(s, gl ? L.map((q) => (q === gl ? x : q)) : [x, ...L]); roert.add(S.gem);
  if (k === "tegning" && s.settings.cadProjectId === id) s.settings.cadModel = data.model;
  if (k === "model3d" && s.settings.print3d?.doc?.id === id) { const { billede, dato, ...doc } = x; Object.assign(s.settings.print3d, { doc, hist: [doc], hi: 0 }); }
}
/** Begge har skrevet i "Det skal Jarvis vide": behold mine linjer, og læg de andres nye linjer til. */
export function flet(min = "", deres = "") { const har = new Set(min.split("\n").map((l) => l.trim())); return [min, ...deres.split("\n").filter((l) => l.trim() && !har.has(l.trim()))].filter(Boolean).join("\n"); }

// ---------------- Fælles samtaler ----------------
const mk = (m) => `${m.ts || 0}|${m.role}`, delbar = (m) => ["user", "assistant"].includes(m.role) && typeof m.content === "string" && !!m.content.trim();
/** En besked fra en anden. fremmed: dens handlinger må aldrig udføres eller tilbydes her – de er skrevet på en andens konto. */
export const fremmed = (m) => ({ role: m.role, content: m.content, ts: m.ts, ...(m.af ? { af: m.af } : {}), done: true, fremmed: true });
/** Trevejs-fletning af beskeder. basis = det, serveren havde sidst. Egne beskeder beholder deres billeder, filer og kilder. Ren funktion. */
export function fletSamtale(min = [], deres = [], basis = []) {
  const R = new Map(deres.map((m) => [mk(m), m])), B = new Map(basis.map((m) => [mk(m), m])), L = new Set(min.map(mk)), fra = deres[0]?.ts || 0; let sidst = 0;
  const ud = min.filter((m) => !(delbar(m) && B.has(mk(m)) && !R.has(mk(m)) && (m.ts || 0) >= fra)).map((m) => { const r = delbar(m) && R.get(mk(m)), b = B.get(mk(m)); if (r && b && r.content !== b.content && b.content === tekst(m.content, 60000)) m.content = r.content; sidst = m.ts || sidst; return [sidst, m]; });
  for (const m of deres) if (!L.has(mk(m)) && !B.has(mk(m))) ud.push([m.ts, fremmed(m)]);
  return ud.sort((a, b) => a[0] - b[0]).map(([, m]) => m);
}
const skrevet = (v) => (v.messages || []).some((m) => m.role === "user" && !m.fremmed);
/** En fælles samtale er ikke delt længere: har man selv skrevet i den, beholder man sin kopi. Ellers forsvinder den. */
function slipSamtale(s, v) { delete v.faelles; if (skrevet(v)) { v.folder = null; v.updatedAt = Date.now(); } else { s.conversations = s.conversations.filter((x) => x !== v); markConvDeleted(v.id); } }

/** Én række fra serveren. Ren bortset fra state; roert samler de lagre, der skal gemmes. */
export function modtag(s, f, row, { side = "", nyId, roert = new Set(), nyt = [] } = {}) {
  const c = boks(s, f), k = row.kind, id = String(row.id), key = noegle(k, id), gl = c.items[key];
  if (gl && row.rev <= gl.rev || (c.grav[key] || 0) >= row.rev) return;
  if (k === "samtale") {
    const v = (s.conversations || []).find((x) => String(x.id) === id && x.folder === f.id && !x.privat && (x.faelles || row.created_by === c.me));
    roert.add("delte"); delete c.koe[key];
    if (row.deleted) { delete c.items[key]; delete c.her[key]; c.grav[key] = row.rev; if (v?.faelles) { slipSamtale(s, v); roert.add("conversations"); } return; }
    const d = ind(k, id, row.data); if (!d) return;
    c.items[key] = { kind: k, id, title: tekst(row.title, 200), data: d, rev: row.rev, by: row.updated_by, af: row.created_by, at: row.at }; nyt.push(row);
    if (v) { v.messages = fletSamtale(v.messages, d.messages, gl?.data?.messages); if (d.title && (!gl || gl.data.title === v.title)) v.title = d.title; v.updatedAt = Date.now(); roert.add("conversations"); }
    return;
  }
  const T = taget(s, f, k, id), rettet = !!T && (gl && c.her[key] ? aftryk(ud(k, T)) !== aftryk(gl.data) : (SLAGS[k]?.tid(T) || 0) > (Date.parse(row.at) || 0));
  if (row.deleted) {
    delete c.items[key]; delete c.koe[key]; delete c.her[key]; delete c.vent[key]; c.grav[key] = row.rev; roert.add("delte");
    f.ting = (f.ting || []).filter((t) => !(t.k === k && t.id === id)); roert.add("folders");
    const S = SLAGS[k]; if (!T || !S) return;
    const min = row.created_by === c.me;
    if (k === "fil" && (min || rettet)) { T.folder = null; roert.add(S.gem); }
    else if (S.mappe || (!min && !rettet)) { S.saet(s, S.liste(s).filter((x) => x.id !== id)); roert.add(S.gem); }
    return;
  }
  const data = ind(k, id, row.data); if (!data) return;
  const gemRk = () => { delete c.vent[key]; c.items[key] = { kind: k, id, title: tekst(row.title, 200), data, rev: row.rev, by: row.updated_by, af: row.created_by, at: row.at }; roert.add("delte"); };
  if (!T) { gemRk(); return void nyt.push(row); }
  if (aftryk(ud(k, T)) === aftryk(data)) { gemRk(); c.her[key] = 1; return; }
  if (!rettet) {
    if (aaben(s, k, id, side)) { c.vent[key] = row; roert.add("delte"); return; }        // skiftes, når siden forlades
    gemRk(); skriv(s, f, k, id, data, roert); c.her[key] = 1; return void nyt.push(row);
  }
  // Rettet begge steder
  gemRk(); c.her[key] = 1; nyt.push(row);
  if (k === "info") {            // mine rettelser bliver, og de andres nye mapper, placeringer og budgetlinjer lægges til
    const saml = (min = [], deres = []) => [...min, ...deres.filter((x) => !min.some((y) => y.id === x.id))];
    Object.assign(f, { instructions: flet(f.instructions, data.instructions), mapper: saml(f.mapper, data.mapper), budget: saml(f.budget, data.budget), ...(data.trin || f.trin ? { trin: { ...data.trin, ...(f.trin || {}) } } : {}), ...(data.kommentarer || f.kommentarer ? { kommentarer: saml(f.kommentarer, data.kommentarer) } : {}), plads: { ...data.plads, ...(f.plads || {}) }, ...(data.raekke || f.raekke ? { raekke: { ...data.raekke, ...(f.raekke || {}) } } : {}) }); roert.add("folders"); return; }
  if (SLAGS[k].laes) return;                                                             // tilbud og fakturaer rettes kun i firmaet
  if (SLAGS[k].mappe) return;                                                            // en opgave eller fil: min udgave sendes bagefter
  const S = SLAGS[k], kopi = S.omdoeb({ ...structuredClone(T), id: nyId() }, `${S.titel(T)} (min udgave)`);
  S.saet(s, [kopi, ...S.liste(s)]); f.ting = [...(f.ting || []), { k, id: kopi.id, at: Date.now() }]; roert.add("folders"); roert.add(S.gem);
  if (k === "tegning" && s.settings.cadProjectId === id) s.settings.cadProjectId = kopi.id;
  if (k === "beregning" && s.settings.labAktiv === id) s.settings.labAktiv = kopi.id;
  if (k === "model3d" && s.settings.print3d?.doc?.id === id) s.settings.print3d.doc.id = kopi.id;
  skriv(s, f, k, id, data, roert);
}

/** Det, der er lavet eller rettet her, og som serveren ikke har endnu. */
export function aendret(s, f, slettet, optaget) {
  const c = boks(s, f); if (c.role === "viewer") return [];
  const out = new Map(), base = (key) => c.items[key]?.rev ?? c.grav[key] ?? 0;
  const med = (k, id, x, titel) => {
    const key = noegle(k, id), r = c.items[key], data = ud(k, x), h = aftryk(data); if (c.vent[key] || c.fejl[key]?.h === h) return;
    if (r && aftryk(r.data) === h) { c.her[key] = 1; return; }
    if (r && !c.her[key] && (SLAGS[k]?.tid(x) || 0) <= (Date.parse(r.at) || 0)) return;   // en gammel udgave fra en anden enhed
    out.set(key, { kind: k, id, title: tekst(titel, 200), data, base: base(key), h });
  };
  med("info", "info", f, f.name);
  for (const { k, id } of egne(s, f)) { const x = DELES.includes(k) && iVaerktoej(s, k, id); if (x) med(k, id, x, SLAGS[k].titel(x) || SLAGS[k].navn); }
  // Samtaler i projektet deles, som de er lige nu, og følger med, når der skrives videre. "Kun mig" (privat) holder en samtale ude.
  const mine = new Map((s.conversations || []).map((v) => [String(v.id), v]));
  for (const v of mine.values()) if (v.folder === f.id && !v.temp && !v.privat && v.messages?.length) {
    const key = noegle("samtale", v.id), r = c.items[key]; if (v.faelles ? !r : r && r.af !== c.me) continue; if (optaget?.(v.id)) continue;      // Jarvis er midt i et svar
    const data = ud("samtale", v); for (const m of data.messages) if (m.role === "user" && !m.af) m.af = c.me; const h = aftryk(data); if (!data.messages.length || (r && aftryk(r.data) === h) || c.fejl[key]?.h === h) continue;
    out.set(key, { kind: "samtale", id: String(v.id), title: tekst(v.title || "Samtale", 200), data, base: base(key), h });
  }
  for (const r of Object.values(c.items)) { const v = r.kind === "samtale" && r.af === c.me ? mine.get(r.id) : null; if (v ? v.folder !== f.id || v.privat : r.kind === "samtale" && r.af === c.me && slettet?.(r.id)) out.set(noegle("samtale", r.id), { kind: "samtale", id: r.id, title: r.title, base: r.rev, deleted: true }); }
  for (const [key, q] of Object.entries(c.koe)) out.set(key, { kind: q.kind, id: q.id, title: tekst(q.title, 200), base: base(key), ...(q.deleted ? { deleted: true } : { data: q.data, h: aftryk(q.data) }) });
  return [...out.values()];
}
/** Pakker på højst 2,8 MB (Vercel tager 4,5 MB pr. kald). */
const STOR = 1.8e6;
export function pakker(L, max = 2.8e6) { const ud = []; let n = Infinity; for (const x of L) { const z = JSON.stringify(x.send || x.data || "").length * 1.1 + 300; if (n + z > max || ud.at(-1)?.length >= 100) { ud.push([]); n = 0; } ud.at(-1).push(x); n += z; } return ud; }

/** Hent og send for ét projekt. → { nyt: rækker fra andre, roert: lagre, der skal gemmes } */
export async function synkProjekt(s, f, { api, side = "", nyId, foerFil = async () => {}, foerTing = async () => {}, slettet, optaget }) {
  const roert = new Set(), nyt = [], c = boks(s, f), sti = `${P}/${f.delt.id}/items`, valg = { side, nyId, roert, nyt };
  for (const [key, row] of Object.entries(c.vent)) { const [k] = key.split(":"); if (!aaben(s, k, String(row.id), side) || aftryk(ud(k, iVaerktoej(s, k, String(row.id)))) !== aftryk(c.items[key]?.data)) modtag(s, f, row, { ...valg, side: "" }); }
  for (let runde = 0; runde < 4; runde++) {
    for (let r = { more: true }; r.more;) {
      r = await api(`${sti}?since=${c.seq}`);
      Object.assign(c, { me: r.me, members: r.members, role: r.role });
      if (f.delt.role !== r.role) { f.delt = { ...f.delt, role: r.role }; roert.add("folders"); }
      for (const row of r.items) { if (row.data?.$stor) row.data = JSON.parse(await (await hentFil(api, String(row.data.$stor))).text()); modtag(s, f, row, valg); }
      if (r.items.length) roert.add("delte");
      c.seq = r.seq;
    }
    let L = aendret(s, f, slettet, optaget); if (!L.length) break;
    for (const x of L) if (x.kind === "fil" && !x.deleted) { await foerFil(f, x.id); const k = iVaerktoej(s, "fil", x.id); if (k) { x.data = ud("fil", k); x.h = aftryk(x.data); } }
    for (const x of L) if (!x.deleted && x.kind === "model3d") { const b = await foerTing(f, x); if (b) x.data = { ...x.data, bilag: b }; }
    // Det, der er for stort til ét kald, sendes som en fil i dele – så kommer alt frem, uanset størrelse (op til serverens grænse pr. fil)
    for (const x of L) if (!x.deleted) { const t = JSON.stringify(x.data); if (t.length <= STOR) continue;
      try { x.send = { $stor: await sendFil(api, new Blob([t]), "indhold.json", f.delt.id) }; }
      catch (e) { if (!e?.status) throw e; c.fejl[noegle(x.kind, x.id)] = { h: x.h, t: String(e.message || e) }; roert.add("delte"); x.drop = true; } }
    L = L.filter((x) => !x.drop); if (!L.length) break;
    let igen = false;
    for (const pk of pakker(L)) {
      const res = (await api(sti, { method: "PUT", body: { items: pk.map(({ h, send, drop, ...x }) => (send ? { ...x, data: send } : x)) } })).results || [];
      res.forEach((q, i) => {
        const x = pk[i], key = noegle(x.kind, x.id); roert.add("delte");
        if (q.conflict) { igen = true; return; }
        if (q.error) { c.fejl[key] = { h: x.h, t: q.error }; delete c.koe[key]; return; }
        delete c.fejl[key]; delete c.koe[key];
        if (x.deleted) { delete c.items[key]; delete c.her[key]; if (q.rev) c.grav[key] = q.rev; return; }
        c.items[key] = { kind: x.kind, id: x.id, title: x.title, data: x.data, rev: q.rev, by: c.me, af: c.items[key]?.af ?? c.me, at: new Date().toISOString() };
        if (x.kind === "info" || taget(s, f, x.kind, x.id)) c.her[key] = 1;
      });
    }
    if (!igen) break;
  }
  return { nyt: nyt.filter((r) => r.updated_by !== c.me), roert };
}

/** Sammenlign mapperne med serverens liste: nye projekter ind, mistede ud. Kaldes kun med et rigtigt svar fra serveren. */
export function afstem(s, svar) {
  const roert = new Set(), L = new Map((svar.projects || []).map((p) => [p.id, p])), tabt = [];
  for (const f of [...(s.folders || [])]) {
    if (!f.delt) continue; const p = L.get(f.delt.id);
    if (p) { if (p.role !== f.delt.role || p.owner !== f.delt.ejer) { f.delt = { id: p.id, role: p.role, ejer: p.owner }; roert.add("folders"); } continue; }
    slip(s, f, roert); tabt.push(f);
  }
  for (const p of L.values()) if (p.role !== "owner" && !(s.folders || []).some((f) => f.delt?.id === p.id)) {
    s.folders = [{ id: `delt-${p.id}`, name: tekst(p.name, 60), createdAt: Date.now(), delt: { id: p.id, role: p.role, ejer: p.owner } }, ...(s.folders || [])]; roert.add("folders");
  }
  for (const id of Object.keys(s.delte || {})) if (!L.has(id)) { delete s.delte[id]; roert.add("delte"); }
  return { roert, tabt };
}
/** Adgangen er væk. Ejeren beholder projektet som sit eget; hos de andre forsvinder projektet og det, de andre har lavet. */
export function slip(s, f, roert = new Set()) {
  const c = s.delte?.[f.delt.id], ejer = f.delt.role === "owner";
  for (const v of (s.conversations || []).filter((x) => x.faelles && x.folder === f.id)) { if (ejer) delete v.faelles; else slipSamtale(s, v); roert.add("conversations"); }
  if (ejer) for (const r of Object.values(c?.items || {})) if (r.kind === "samtale" && r.af !== c.me && r.data?.messages?.length && !s.conversations.some((x) => String(x.id) === r.id)) { s.conversations.push({ id: r.id, title: r.title, folder: f.id, messages: r.data.messages.map(fremmed), createdAt: r.data.messages[0].ts || Date.now() }); roert.add("conversations"); }
  if (!ejer) {
    for (const r of Object.values(c?.items || {})) { const S = SLAGS[r.kind]; if (S && r.af !== c.me && iVaerktoej(s, r.kind, r.id)) { S.saet(s, S.liste(s).filter((x) => x.id !== r.id)); roert.add(S.gem); } }
    for (const [navn, L] of [["conversations", s.conversations], ["knowledge", s.knowledge], ["tasks", s.tasks]]) for (const x of L || []) if (x.folder === f.id) { x.folder = null; x.updatedAt = Date.now(); roert.add(navn); }
    s.folders = s.folders.filter((x) => x !== f);
  } else if (c) for (const r of Object.values(c.items || {})) {       // det, de andre lagde i, bliver hos ejeren
    const S = SLAGS[r.kind]; if (!S || !r.data || iVaerktoej(s, r.kind, r.id)) continue;
    if (S.laes) { s.knowledge = [{ id: r.id, folder: f.id, kind: "file", title: r.title, text: S.tekst(r.data), category: "Projektfil", source: r.title, createdAt: Date.now() }, ...(s.knowledge || [])]; roert.add("knowledge"); continue; }
    S.saet(s, [S.mappe ? { ...r.data, id: r.id, folder: f.id, ...(r.kind === "fil" ? { kind: "file", category: "Projektfil" } : {}) } : S.udsnit ? { ...r.data, ref: "" } : r.data, ...S.liste(s)]); roert.add(S.gem);
    if (!S.mappe) f.ting = [...(f.ting || []).filter((t) => t.id !== r.id), { k: r.kind, id: r.id, at: Date.now() }];
  }
  if (s.delte) delete s.delte[f.delt.id]; delete f.delt; roert.add("delte"); roert.add("folders");
  return roert;
}

/** Ret eller opret noget, der ikke bor i et værktøj her (en andens opgave, en delt samtale). */
export function iKoe(s, f, kind, id, title, data) { boks(s, f).koe[noegle(kind, id)] = { kind, id, title, data }; }

export const kald = (api) => ({
  liste: () => api(P), opret: (name) => api(P, { method: "POST", body: { name } }), stop: (id) => api(`${P}/${id}`, { method: "DELETE" }),
  inviter: (id, hvem, role) => api(`${P}/${id}/members`, { method: "POST", body: { ...hvem, role } }),
  rolle: (id, m, role) => api(`${P}/${id}/members/${m}`, { method: "PATCH", body: { role } }), fjern: (id, m) => api(`${P}/${id}/members/${m}`, { method: "DELETE" }),
  ja: (id) => api(`${P}/${id}/accept`, { method: "POST" }), forlad: (id) => api(`${P}/${id}/leave`, { method: "POST" }),
});

// ---------------- Originale filer ----------------
const DEL = 2_500_000;
export const b64 = (bytes) => { let t = ""; for (let i = 0; i < bytes.length; i += 32768) t += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(t); };
export async function sendFil(api, blob, name, project_id = null) {
  const r = await api(F, { method: "POST", body: { name, size: blob.size, project_id } });
  for (let n = 0; n < r.parts; n++) await api(`${F}/${r.id}/parts/${n}`, { method: "PUT", body: { data: b64(new Uint8Array(await blob.slice(n * DEL, (n + 1) * DEL).arrayBuffer())) } });
  return r.id;
}
export async function hentFil(api, id) {
  const m = await api(`${F}/${encodeURIComponent(id)}`), dele = [];
  for (let n = 0; n < m.parts; n++) dele.push(Uint8Array.from(atob((await api(`${F}/${encodeURIComponent(id)}/parts/${n}`)).data), (c) => c.charCodeAt(0)));
  return new Blob(dele);
}
export const delFil = (api, id, project_id) => api(`${F}/${encodeURIComponent(id)}/share`, { method: "POST", body: { project_id } });
export const sletFil = (api, id) => api(`${F}/${encodeURIComponent(id)}`, { method: "DELETE" });

// ---------------- Binære bilag (fx nettet bag en hentet STL-fil) ----------------
/** Et objekt med talrækker (Float32Array …) → én Blob, og tilbage igen. */
export function pakBin(o) {
  const buf = [], hoved = JSON.stringify(o, (k, v) => (ArrayBuffer.isView(v) ? { $b: buf.push(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) - 1, t: v.constructor.name, n: v.length } : v));
  const h = new TextEncoder().encode(hoved), fyld = new Uint8Array((8 - ((4 + h.length) % 8)) % 8), dele = [new Uint8Array(new Uint32Array([h.length]).buffer), h, fyld];
  for (const b of buf) dele.push(b, new Uint8Array((8 - (b.length % 8)) % 8));
  return new Blob(dele);
}
const TYPER = { Float32Array, Float64Array, Uint32Array, Uint16Array, Uint8Array, Int32Array, Int16Array, Int8Array };
export function udpakBin(ab) {
  const n = new Uint32Array(ab.slice(0, 4))[0]; let at = 4 + n; at += (8 - (at % 8)) % 8; const steder = [];
  const o = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 4, n)), (k, v) => { if (v && typeof v === "object" && Number.isInteger(v.$b) && TYPER[v.t]) { steder[v.$b] = v; return v; } return v; });
  const lav = (v) => { const T = TYPER[v.t], z = v.n * T.BYTES_PER_ELEMENT, a = new T(ab.slice(v.at, v.at + z)); return a; };
  for (const v of steder) { if (!v) continue; v.at = at; const z = v.n * TYPER[v.t].BYTES_PER_ELEMENT; at += z + ((8 - (z % 8)) % 8); }
  const byt = (x) => { if (x && typeof x === "object") for (const k of Object.keys(x)) { const v = x[k]; if (v && typeof v === "object" && Number.isInteger(v.$b) && TYPER[v.t]) x[k] = lav(v); else byt(v); } return x; };
  return byt(o);
}

/** Det, serveren har læst i en CAD-fil (STEP, STL, DXF, IFC …), som tekst, Jarvis og de andre kan bruge. Ren funktion. */
export function cadTekst(c) {
  if (!c) return ""; const L = (v) => (Array.isArray(v) ? v : []), n = (x) => Number(x).toLocaleString("da-DK", { maximumFractionDigits: 2 });
  return [`${c.format}-fil`, c.size?.length && `Ydre mål: ${c.size.map(n).join(" × ")} ${c.units || ""}`.trim(), ...L(c.facts), ...L(c.parts).slice(0, 60).map((p) => `Del: ${p.name} (${p.count} stk.)`), ...L(c.dimensions).slice(0, 60).map((d) => `Mål: ${d.text || ""} ${n(d.value)} ${d.unit || ""}`.replace(/ +/g, " ").trim()), ...L(c.texts).slice(0, 60).map((t) => `Tekst: ${t}`)].filter((x) => typeof x === "string" && x).join("\n");
}
