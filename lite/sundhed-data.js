// Health & Performance – adgang til brugerens poster (state.health) og de handlinger, som siden og chatten deler.
import { save, state, uid } from "./core.js";
import * as R from "./sundhed-regn.js";
import { alleMad, laesMad, naering } from "./sundhed-mad.js";
import { indkoeb, lavUge } from "./sundhed-kostplan.js";
import { lavProgram } from "./sundhed-program.js";
export const H = () => (Array.isArray(state.health) ? state.health : (state.health = []));
export const gemt = () => save("health");
export const profil = () => R.profilAf(H());
/** Profilen med den nyeste målte vægt og fedtprocent, så alt regnes af de samme tal. */
export function P() { const p = profil(); if (!p) return null; const v = R.seneste(H(), "vaegt"), f = R.seneste(H(), "fedt"); return { ...p, vaegt: v?.v ?? p.vaegt, fedt: f?.v ?? p.fedt ?? null }; }
export const hent = (id) => H().find((x) => x.id === id) || null;
export function gem(post) { const p = R.gemPost(H(), post); gemt(); return p; }
export function slet(id) { const i = H().findIndex((x) => x.id === id); if (i >= 0) { H().splice(i, 1); gemt(); } }
export const nyId = (p) => `${p}:${uid()}`;
/** Skriv et mål for en dag. Det, brugeren selv skriver, markeres som egen måling og overskrives ikke udefra. */
export function maal(slags, dato, felter, kilde = "oplyst") { const id = `${slags === "krop" ? "k" : "s"}:${dato}`, gl = hent(id), rene = Object.fromEntries(Object.entries(felter).filter(([, v]) => v !== "" && v != null).map(([k, v]) => [k, R.num(v) ?? v])); if (!Object.keys(rene).length) return null; return gem({ id, slags, dato, ...rene, kilde: gl?.kilde && gl.kilde !== kilde ? "blandet" : kilde, auto: (gl?.auto || []).filter((k) => !(k in rene)) }); }
export const TYPE = () => { const t = new Date().getHours(); return t < 10 ? "m" : t < 14 ? "f" : t < 17 ? "s" : t < 21 ? "a" : "s"; };
export function spis(dato, maaltid, f, g, extra = {}) { return gem({ id: nyId("m"), slags: "mad", dato, maaltid, navn: f.navn, key: f.key || null, g, n: naering(f, g).map((x) => R.rund(x, 1)), kilde: f.kilde || "database", skoen: true, ...extra }); }
/** "200 g kylling og en banan" → registreret. */
export function spisTekst(tekst, dato = R.dag(), maaltid = TYPE()) { const { fund, ukendt } = laesMad(tekst, H()); const poster = fund.map((x) => spis(dato, maaltid, x.f, x.g, { skoen: x.skoen })); return { poster, ukendt }; }
/** Nye planer erstatter aldrig en plan uden et ja: er der en i forvejen, lægges den nye som forslag. */
export function foreslaa(plan) { if (hent(plan.id)) return { forslag: true, post: gem({ ...plan, id: `forslag:${plan.id}`, slags: "forslag", type: plan.slags }) }; return { forslag: false, post: gem(plan) }; }
export function godkend(id) { const f = hent(`forslag:${id}`); if (!f) return null; const { type, createdAt, updatedAt, ...r } = f, gl = hent(id); if (gl) gem({ ...gl, id: nyId(id === "program" ? "gp" : "gk"), slags: `gammel_${gl.slags}`, afloest: R.dag() }); slet(id); slet(`forslag:${id}`); return gem({ ...r, id, slags: type }); }
export function nyMadplan(frø = Math.floor(Math.random() * 1e6)) { const p = P(), i = R.dag(); if (!p || !R.dagsmaal(p)) return null; const nu = R.mandag(i); return lavUge(p, H(), { uge: R.ugedag(i) >= 5 ? R.plusDage(nu, 7) : nu, frø }); }
export const nytProgram = (over = {}) => { const p = P(); return p ? lavProgram({ ...p, ...over }, { start: R.dag() }) : null; };
export function lavIndkoeb(valg = {}) { const k = hent("kostplan"); if (!k) return null; const gl = new Map((hent("indkoeb")?.varer || []).map((v) => [v.key, v.ok])); return gem({ id: "indkoeb", slags: "indkoeb", uge: k.uge, varer: indkoeb(k, H(), valg).map((v) => ({ ...v, ok: !!gl.get(v.key) && hent("indkoeb")?.uge === k.uge })) }); }
export const M = () => alleMad(H());
/** Madplanens dag, hvis datoen ligger i planens uge. */
export function planDag(dato) { const k = hent("kostplan"); if (!k) return null; const d = R.dageMellem(k.uge, dato); return d >= 0 && d < 7 ? { plan: k, d, dag: k.dage[d] } : null; }
/** Dagens pas i programmet, eller null på en hviledag. */
export function pasPaa(dato) { const p = hent("program"); if (!p) return null; return p.pas.find((x) => x.d === R.ugedag(dato)) || null; }
export const STOETTE = "Du har oplyst, at mad eller krop kan være svært. Derfor viser Jarvis ingen tal, mål eller planer her. Tal med din egen læge. Landsforeningen mod spiseforstyrrelser og selvskade har også rådgivning på lmsos.dk.";
export const LUKKET = { spis: STOETTE, gravid: "Du er gravid eller ammer. Kost, vægt og træning skal derfor aftales med din læge eller jordemoder. Jarvis laver ingen planer eller mål.", ung: "Du er under 18. Jarvis laver ingen kalorie- eller vægtmål. Tal med en træner, en voksen eller din læge." };
