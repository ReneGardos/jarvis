// Siden, fjernsynet åbner (tv.html): viser en kode, venter på et ja fra telefonen, og starter så hele appen som skærm.
import { ApiError, adopt, api, token } from "./account.js";
import { qrSvg } from "./qr.js";
import { TV_KEY, appBase, castFromHash, fmtCode } from "./skaerm-core.js";

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const say = (text, bad = false) => { const s = $("state"); s.textContent = text; s.className = "state" + (bad ? " bad" : " wait"); };
let run = 0;

function linked() { try { const t = JSON.parse(localStorage.getItem(TV_KEY) || "null"); return !!(t && t.id && token()); } catch { return false; } }

async function enter(r) {
  await adopt(r);                                              // en anden konto må ikke tage over på en enhed med andres data
  localStorage.setItem(TV_KEY, JSON.stringify({ id: r.link, name: r.name || "", phone: r.phone || "" }));
  say("Forbundet. Starter Jarvis …");
  location.replace("./");
}

async function waitFor(me, id, secret) {
  let fails = 0;
  while (me === run) {
    await sleep(1500);
    try {
      const r = await api(`/api/tv/${id}/wait`, { method: "POST", body: { secret }, tok: null, timeoutMs: 15000 });
      fails = 0;
      if (r.status === "linked") return enter(r);
    } catch (e) {
      if (me !== run) return;
      if (e.code === "device_owned") return say("Denne browser bruges allerede af en anden Jarvis-konto. Log den ud først, eller brug en anden browser.", true);
      if (e instanceof ApiError && [404, 410].includes(e.status)) return castFromHash(location.hash) ? say("Forbindelsen udløb. Start den igen fra telefonen.", true) : start();
      if (++fails > 5) say("Ingen forbindelse til Jarvis-serveren. Prøver igen …", true);
    }
  }
}

async function start() {
  const me = ++run;
  $("code").innerHTML = "<small>Henter en kode …</small>"; $("qr").innerHTML = "";
  for (let n = 0; me === run; n++) {
    try {
      const r = await api("/api/tv/start", { method: "POST", body: {}, tok: null, timeoutMs: 15000 });
      if (me !== run) return;
      $("code").textContent = fmtCode(r.code);
      $("qr").innerHTML = qrSvg(`${appBase()}#tv=${r.code}`, 320);
      say("Venter på din telefon");
      return waitFor(me, r.id, r.secret);
    } catch (e) {
      say(e instanceof ApiError && e.status === 429 ? "For mange forsøg herfra. Vent et øjeblik." : "Ingen forbindelse til Jarvis-serveren. Prøver igen …", true);
      await sleep(Math.min(15000, 2000 * (n + 1)));
    }
  }
}

if (linked()) location.replace("./");
else {
  try { const why = sessionStorage.getItem("jarvis_tv_why"); if (why) { sessionStorage.removeItem("jarvis_tv_why"); $("foot").textContent = why; } } catch {}
  $("again").onclick = () => start();
  const cast = castFromHash(location.hash);
  if (cast) { history.replaceState(null, "", location.pathname); $("code").innerHTML = "<small>Forbinder til din telefon …</small>"; $("again").hidden = true; waitFor(++run, cast.id, cast.secret); }
  else start();
}
