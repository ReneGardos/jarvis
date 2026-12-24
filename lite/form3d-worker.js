// Regner det fine net til en 3D-model ud ved siden af skærmen (se fineMesh i form3d-view.js).
import { meshForm } from "./form3d.js";
import { fieldOf } from "./form3d-view.js";
onmessage = (e) => { const { id, spec, res, texts } = e.data; let m = null; try { m = meshForm(spec, { res, field: (t, s) => texts[t] && fieldOf(texts[t], s) }); } catch (x) { console.warn("form3d", x); } postMessage({ id, m }, m ? [m.pos.buffer, m.tri.buffer] : []); };
