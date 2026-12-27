// Jarvis Labs – tunge beregninger i baggrunden, så siden bliver ved med at svare. Bygger selv delen ud fra parametrene.
import { byg } from "./lab-modeller.js";
import { paaNet, regnDel } from "./lab-fem3d.js";
import { optimer } from "./lab-opt.js";
import { lavProgram } from "./lab-cam.js";
/** Kører et job. Bruges også direkte, hvis enheden ikke kan køre i baggrunden. */
export function job(d, frem) {
  if (d.slags === "cam") { const { store, ...P } = lavProgram(byg(d.type, d.param).dele[d.del], d.valg); return P; }
  if (d.slags === "opt") return optimer(d.type, d.param, d.frie, frem);
  const L = byg(d.type, d.param).dele[d.del].legemer[0], R = regnDel(L, { ...d.krav, fremdrift: frem }), f = R.flade, q = R.paa, sv = R.svaj ? paaNet(R, f.pos, R.svaj).u : null; let sm = 0; if (sv) for (let i = 0; i < sv.length; i += 3) sm = Math.max(sm, Math.hypot(sv[i], sv[i + 1], sv[i + 2]));
  return { pos: f.pos, nor: f.nor, sv: q.sv, u: q.u, svaj: sv, svajM: sm, maksU: R.maksU, maksS: R.maksS, top: R.top, hz: R.hz, elementer: R.elementer, knuder: R.knuder, kasse: R.kasse, tykkelse: R.tykkelse, it: R.it };
}
if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) self.onmessage = (e) => { try { const ud = job(e.data, (f) => self.postMessage({ f })); self.postMessage({ ud }, ud.pos ? [ud.pos.buffer, ud.nor.buffer, ud.sv.buffer, ud.u.buffer] : []); } catch (x) { self.postMessage({ fejl: x.message || String(x) }); } };
