// Den åbne feedback-side (feedback.html#kode): kan kun sende. Står for sig selv, så folk uden login ikke henter hele Jarvis.
import { MAX_IMG, guessKind } from "./meld.js";
import { enhedNavn } from "./fejl.js";
const BACKEND = "https://jarvis-backend-gilt-seven.vercel.app";
const $ = (id) => document.getElementById(id), code = location.hash.slice(1);
let kind = "", img = null;
const err = (t) => { $("err").textContent = t; $("err").classList.toggle("hidden", !t); };
document.querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => { kind = b.dataset.kind; document.querySelectorAll("[data-kind]").forEach((x) => x.setAttribute("aria-checked", x === b)); }));
const load = (file) => new Promise((ok, no) => { const i = new Image(), u = URL.createObjectURL(file); i.onload = () => { URL.revokeObjectURL(u); ok(i); }; i.onerror = () => no(new Error("ukendt billedformat")); i.src = u; });
$("pick").onclick = () => $("file").click();
$("file").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { const i = await load(f); img = null; for (const px of [1400, 1000, 700, 480]) { const k = Math.min(1, px / Math.max(i.width, i.height)), c = document.createElement("canvas"); c.width = Math.round(i.width * k); c.height = Math.round(i.height * k); c.getContext("2d").drawImage(i, 0, 0, c.width, c.height); const d = c.toDataURL("image/jpeg", 0.8); if (d.length <= MAX_IMG) { img = d; break; } }
    if (!img) throw new Error("det er for stort"); const t = new Image(); t.src = img; t.alt = "Vedhæftet billede"; $("thumb").replaceChildren(t); err(""); } catch (x) { err(`Billedet kunne ikke bruges: ${x.message}.`); }
};
$("send").onclick = async () => {
  const text = $("text").value.trim(); if (text.length < 3) { err("Skriv kort, hvad det handler om."); return $("text").focus(); }
  const b = $("send"); b.disabled = true; b.textContent = "Sender …"; err("");
  try {
    // text/plain: så browseren ikke først skal spørge serveren om lov (CORS-forespørgsel)
    const r = await fetch(`${BACKEND}/api/fb/${encodeURIComponent(code || "x")}`, { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify({ text, kind: kind || guessKind(text), name: $("name").value, contact: $("contact").value, hjemmeside: $("hjemmeside").value, image: img, device: `${enhedNavn(navigator.userAgent, navigator.maxTouchPoints)}, ${innerWidth}×${innerHeight}` }) });
    const d = await r.json().catch(() => ({})); if (!r.ok || !d.ok) throw new Error(d.text || "Serveren svarede ikke.");
    $("form").classList.add("hidden"); $("done").classList.remove("hidden");
  } catch (x) { err(/fetch|load failed|network/i.test(x.message) ? "Der er ingen forbindelse lige nu. Teksten er her stadig, så prøv igen om lidt." : x.message); }
  b.disabled = false; b.textContent = "Send feedback";
};
$("again").onclick = () => { $("text").value = ""; img = null; $("thumb").replaceChildren(); $("done").classList.add("hidden"); $("form").classList.remove("hidden"); $("text").focus(); };
if (!code) err("Linket mangler sin kode. Bed om at få det sendt igen.");
