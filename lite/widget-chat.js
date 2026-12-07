// Kort fra chatten uden om AI'en: "læg vejret i Aarhus på forsiden", "lav et kort med mine fakturaer", "fjern elpris fra forsiden".
// Forstår Jarvis selv beskeden, lægges kortet på med det samme (gratis, hurtigt, virker altid). Ellers designer AI'en kortet.
import { save, state } from "./core.js";
import { myWidgets } from "./who.js";
import { LIB, builtinFor, parseIntent, widgetAsk } from "./widget-lib.js";
import { addWidget, autoFill, designWidget, dropCache, libWidget, snack } from "./widget-ui.js";
import { WIDGETS, cardTitle, cwKey, setCardShown } from "./dashboard.js";

export { widgetAsk };
const customs = () => myWidgets(state.settings.customWidgets);

/** Udfører en kort-bestilling. Returnerer { reply, widget? }. go bruges til knappen "Vis". */
export async function runWidgetAsk(ask, { go } = {}) {
  if (ask.action === "remove") return remove(ask.subject, go);
  const builtin = builtinFor(ask.subject);
  const best = parseIntent(ask.subject)[0];
  if (builtin && WIDGETS[builtin] && (!best || ["mail", "revenue", "ai", "topcustomers"].includes(best.type))) {
    setCardShown(builtin, true);
    done(`“${WIDGETS[builtin]}” vises på forsiden`, go, () => setCardShown(builtin, false));
    return { reply: `✅ **${WIDGETS[builtin]}** vises nu på forsiden.` };
  }
  let w;
  if (best) {
    const cfg = await autoFill(best.type, best.cfg);
    w = addWidget(libWidget(best.type, best.title !== LIB[best.type].title ? best.title : autoTitle(best.type, cfg), cfg));
  } else {
    w = await designWidget(ask.subject);
    if (w.kind === "lib") w = libWidget(w.type, w.title, await autoFill(w.type, w.cfg));
    addWidget(w);
  }
  done(`“${w.title}” er lagt på forsiden`, go, () => { state.settings.customWidgets = (state.settings.customWidgets || []).filter((x) => x.id !== w.id); dropCache(w.id); save("settings"); });
  return { reply: `✅ **${w.title}** er lagt på forsiden${w.kind === "lib" && LIB[w.type]?.fields?.length ? " – tryk på kortet for at ændre det" : ""}.`, widget: w };
}

function autoTitle(type, cfg) {
  const p = cfg.city?.name;
  return p ? `${LIB[type].title} · ${p}` : type === "github" && cfg.repo ? `GitHub · ${cfg.repo.split("/")[1]}` : type === "elpris" && cfg.area ? `Elpris · ${cfg.area}` : LIB[type].title;
}

function remove(subject, go) {
  const t = String(subject || "").toLowerCase();
  const type = parseIntent(subject)[0]?.type;
  const hit = [...customs()].reverse().find((w) => w.title.toLowerCase().includes(t) || (type && w.type === type));
  if (hit) {
    state.settings.customWidgets = (state.settings.customWidgets || []).filter((x) => x !== hit); dropCache(hit.id); save("settings");
    done(`“${hit.title}” er fjernet`, go, () => { state.settings.customWidgets = [...(state.settings.customWidgets || []), hit]; save("settings"); });
    return { reply: `🗑 **${hit.title}** er fjernet fra forsiden.` };
  }
  const b = builtinFor(subject) || Object.keys(WIDGETS).find((k) => WIDGETS[k].toLowerCase() === t);
  if (b) { setCardShown(b, false); done(`“${cardTitle(b)}” er skjult`, go, () => setCardShown(b, true)); return { reply: `🗑 **${cardTitle(b)}** er taget af forsiden. Du kan få det tilbage under ▦.` }; }
  return { reply: `Jeg kan ikke finde et kort, der hedder “${subject}”. Dine kort: ${[...Object.values(WIDGETS), ...customs().map((w) => w.title)].join(", ")}.` };
}

function done(msg, go, undo) {
  snack(msg, [["Vis", () => go?.("home")], ["Fortryd", () => { undo(); go?.("home"); }]]);
}
export { cwKey };
