// Jarvis Labs – det, Jarvis selv lægger mærke til ved en konstruktion. Alt regnes ud af modellen; intet er gættet af en AI.
import { flyt } from "./lab-geo.js";
const { min, max, hypot, atan, PI, round } = Math, da = (v, n = 1) => v.toLocaleString("da-DK", { maximumFractionDigits: n });
const kryds = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
/** Omridset om punkterne (mod uret). */
export function omrids(P) { const Q = [...new Map(P.map((p) => [`${round(p[0] * 10)},${round(p[1] * 10)}`, p])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (Q.length < 3) return Q; const halv = (L) => { const h = []; for (const p of L) { while (h.length > 1 && kryds(h.at(-2), h.at(-1), p) <= 1e-9) h.pop(); h.push(p); } h.pop(); return h; }; return [...halv(Q), ...halv([...Q].reverse())]; }
/** Står den frit på et gulv: hvor langt kan den vippes, og hvor stor en vandret kraft øverst vælter den?
 *  → { vinkel, kraft, margin, inde, tyngde, fod } eller null, når den ikke har en flade at stå på. */
export function balance(s) {
  if (!s?.tyngde || !(s.masse > 0)) return null; const z0 = s.lo[2], H = s.hi[2] - z0, tol = max(0.3, H * 0.001), P = [];
  for (const k of s.komp) { if (k.lo[2] > z0 + tol) continue; for (const l of s.dele[k.del].legemer) { const n = l.net.pos; for (let i = 0; i < n.length; i += 3) { const p = flyt(k.M, k.at, [n[i], n[i + 1], n[i + 2]]); if (p[2] <= z0 + tol) P.push(p); } } }
  const F = omrids(P); if (F.length < 3) return null; const [x, y, z] = s.tyngde, h = z - z0; let margin = Infinity; F.forEach((a, i) => { const b = F[(i + 1) % F.length], l = hypot(b[0] - a[0], b[1] - a[1]); if (l > 1e-6) margin = min(margin, kryds(a, b, [x, y]) / l); });
  if (!Number.isFinite(margin) || h <= 0) return null; return { margin, inde: margin > 0, vinkel: margin > 0 ? (atan(margin / h) * 180) / PI : 0, kraft: margin > 0 && H > 0 ? (s.masse * 9.81 * margin) / H : 0, tyngde: s.tyngde, fod: F };
}
/** Tallene øverst i overblikket. del = 0-1 af ringen, ton = ok | pas | nej | "" */
export function maalere(p, s, { stress = null, bal = null } = {}) {
  const ud = [], v = p.viden, vr = s.regn.filter((k) => k.udnyt != null).sort((a, c) => c.udnyt - a.udnyt)[0];
  if (v?.ligner != null) ud.push({ k: "ligner", t: "Ligner", v: `${v.ligner} %`, del: v.ligner / 100, ton: v.ligner >= 75 ? "ok" : v.ligner >= 60 ? "pas" : "nej" });
  if (stress) { const t = stress.svagest.taaler; ud.push({ k: "taaler", t: "Tåler", v: t >= 20 ? "20×+" : `${da(Math.floor(t * 10) / 10)}×`, del: min(1, t / 3), ton: t < 1 ? "nej" : stress.robust ? "ok" : "pas" }); }
  else if (vr) ud.push({ k: "udnyt", t: "Udnyttet", v: `${da(vr.udnyt * 100, 0)} %`, del: min(1, vr.udnyt), ton: vr.ok === false ? "nej" : vr.udnyt > 0.9 ? "pas" : "ok" });
  if (p.type === "fri" && bal) ud.push({ k: "vipper", t: "Vipper ved", v: `${da(bal.vinkel, 0)}°`, del: min(1, bal.vinkel / 45), ton: bal.vinkel < 5 ? "nej" : bal.vinkel < 12 ? "pas" : "ok" });
  if (s.masse > 0) ud.push({ k: "masse", t: s.udenVaegt ? "Vægt, mindst" : "Vægt", v: `${da(s.masse, s.masse < 10 ? 2 : 0)} kg`, del: null, ton: "" }); return ud.slice(0, 4);
}
/** Det vigtigste først. → [{ ton, titel, tekst, knap: [handling, tekst, værdi]? }] */
export function indsigter(p, s, { stress = null, bal = null, fejl = [], laast = 0 } = {}) {
  const ud = [], fri = p.type === "fri", ny = (rang, ton, titel, tekst, knap) => ud.push({ rang, ton, titel, tekst, knap });
  if (stress) { const w = stress.svagest, hvad = w.for || w.navn; if (w.taaler < 1) ny(0, "nej", `${hvad} er for svag`, `Den holder kun til ${da(w.taaler * 100, 0)} % af den last, den er regnet til.`, ["maalret", "Find mål, der holder"]); else if (!stress.robust) { const l = stress.linjer.find((q) => q.proever.some((x) => !x.ok)); ny(3, "pas", `${l?.for || hvad} har ikke meget at give af`, `Den holder til den valgte last, men ikke til prøven "${l?.proever.find((x) => !x.ok).navn.toLowerCase()}".`, ["maalret", "Find mål, der holder"]); } else if (w.taaler > 4) ny(7, "ide", "Den er stærkere, end den behøver", `Selv den svageste del tåler ${da(w.taaler, 0)} gange lasten. Du kan spare vægt og materiale.`, ["lettere", "Gør den lettere"]); }
  const d = s.regn.filter((k) => k.ok === false); if (!stress && d.length) ny(1, "nej", d.length === 1 ? "Ét krav er ikke opfyldt" : `${d.length} krav er ikke opfyldt`, d.slice(0, 3).map((k) => k.navn).join(", ") + ".", ["gaa", "Se beregningen", "beregning"]);
  if (fri && fejl.length) ny(2, "nej", fejl.length === 1 ? "Noget passer ikke sammen" : `${fejl.length} ting passer ikke sammen`, fejl[0], ["fryd", "Ryd op"]);
  if (laast) ny(2, "nej", "Den kan ikke samles", `${laast} ${laast === 1 ? "del" : "dele"} kan ikke komme på plads uden at gå gennem andre.`, fri ? ["ordre", "Lad Jarvis rette", "Ret konstruktionen, så alle dele kan samles uden at gå gennem hinanden"] : null);
  if (fri && bal && bal.vinkel < 12) ny(bal.inde ? 4 : 1, bal.vinkel < 5 ? "nej" : "pas", bal.inde ? "Den vælter let" : "Den kan ikke stå selv", bal.inde ? `Står den frit på et gulv, vipper den ved ${da(bal.vinkel, 0)}°, eller når man skubber øverst med ${da(bal.kraft / 9.81, bal.kraft < 100 ? 1 : 0)} kg. Sidder den fast, betyder det ikke noget.` : "Tyngdepunktet ligger uden for det, den står på. Den skal spændes fast.", ["ordre", "Gør den mere stabil", "Gør den mere stabil, når den står frit på et gulv: bredere fod eller lavere tyngdepunkt. Behold funktionen"]);
  if (s.masse > 50) ny(6, "pas", `Den vejer ${da(s.masse, 0)} kg`, "Planlæg løftegrej, eller saml den dér, hvor den skal stå."); else if (s.masse > 25) ny(6, "pas", `Den vejer ${da(s.masse, 0)} kg`, "Vær mindst to om at løfte den.");
  if (fri && !stress && !(s.regn || []).length) ny(5, "pas", "Styrken er ikke regnet", "Der er ingen beregning, der passer til delene endnu.", ["bedre", "Lad Jarvis regne på den"]);
  return ud.sort((a, b) => a.rang - b.rang).slice(0, 5);
}
/** Farven på en del ved en udnyttelse: grøn, gul og rød ved 100 %. */
export function lastFarve(u) { const S = [[0, [47, 158, 122]], [0.55, [126, 196, 96]], [0.8, [240, 196, 70]], [1, [236, 92, 62]], [1.35, [196, 28, 44]]]; const x = max(0, min(1.35, u)); let i = 1; while (i < S.length - 1 && x > S[i][0]) i++; const [a, A] = S[i - 1], [b, B] = S[i], f = (x - a) / (b - a); return `#${A.map((v, j) => round(v + (B[j] - v) * f).toString(16).padStart(2, "0")).join("")}`; }
export const ring = (m) => `<div class="lb-maaler ${m.ton}" style="--p:${m.del == null ? 0 : round(m.del * 100)}%">${m.del == null ? "" : `<svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18"/><circle class="f" cx="22" cy="22" r="18" pathLength="100" stroke-dasharray="${max(2, round(m.del * 100))} 100"/></svg>`}<span><b>${m.v}</b><small>${m.t}</small></span></div>`;
