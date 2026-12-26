// Regner det fine net til en 3D-model ud ved siden af skærmen (se fineMesh i form3d-view.js) – og afstandsfeltet til en hentet fil.
import { NET, meshForm } from "./form3d.js";
import { fieldOf } from "./form3d-view.js";
import { felt, midt } from "./print3d-pro.js";
onmessage = (e) => {
  if (e.data.felt) { let f = null; try { f = felt(e.data.felt, e.data.n); } catch (x) { console.warn("form3d", x); } return postMessage({ felt: f }, f ? [f.d.buffer] : []); }
  if (e.data.styrke) { const { m, S, o } = e.data.styrke; return void import("./print3d-styrke.js").then((K) => { const q = midt(m), g = felt(q, 100); postMessage({ svar: K.styrke(g, S, o, (f) => postMessage({ frem: f })) }); }).catch((x) => postMessage({ fejl: x.message })); }
  const { id, spec, res, loft, texts, nets } = e.data; for (const k in nets) NET.set(k, nets[k]); let m = null; try { m = meshForm(spec, { res, loft, ao: true, field: (t, s) => texts[t] && fieldOf(texts[t], s) }); } catch (x) { console.warn("form3d", x); } postMessage({ id, m }, m ? [m.pos.buffer, m.tri.buffer] : []);
};
