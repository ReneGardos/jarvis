// Tegning lytter med: når Tegning er åben, går hver sætning fra Jarvis' stemme direkte til tegningen – den rettes, mens du ser på den.
// Styrer siden gennem dens egne felter og knapper (samme vej som når du skriver), så Tegning selv er uændret.
import { $, save, state, toast } from "./core.js";
import { register, queue } from "./live-voice.js";
import { DEL_NAVN, erSnak, findTegning, nytHus, omTegning, tegningOrdre } from "./gor-det.js";

const app = () => document.querySelector(".cad-app");
export const live = () => document.body.dataset.tab === "tegning" && !!app() && !!$("#cadAsk");
const harVaegge = () => !!state.settings.cadModel?.walls?.length;
const dialog = () => document.getElementById("arkSpoerg");
const koe = queue();
let deps = { go: () => {}, chat: null };
/** app.js giver navigation og chat (så et almindeligt spørgsmål stadig får svar). */
export const wire = (d) => { deps = { ...deps, ...d }; };

function msg(t) { const m = $("#cadMsg"); if (m) m.textContent = t; }
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** Åbn et projekt (eller den åbne tegning) i Tegning – fra en hvilken som helst side. */
export function aabnTegning(id, pane = "") {
  const p = id ? (state.settings.cadProjects || []).find((x) => x.id === id) : null;
  if (id && !p) return false;
  if (p) { state.settings.cadProjectId = p.id; state.settings.cadModel = p.model; dispatchEvent(new CustomEvent("jarvis:model", { detail: p.model })); }
  state.settings.cadPane = pane || "plan"; save("settings");
  deps.go("tegning");
  return true;
}
export const findCtx = (side = "") => ({ projects: state.settings.cadProjects || [], currentId: state.settings.cadProjectId, aaben: harVaegge(), side });

/** Vis en anden del af tegningen (3D, facader, ingeniør …). */
export function visDel(pane) {
  const b = app()?.querySelector(`[data-pane="${pane}"]`); if (!b) return false;
  b.click(); msg(`Viser ${DEL_NAVN[pane] || pane}.`); return true;
}

/** Send en sætning til tegningen og vent, til den er udført (eller højst 60 sek.). */
async function ret(besked, ny) {
  const felt = $("#cadPrompt"), form = $("#cadAsk"), mode = $("#cadMode"); if (!felt || !form) return;
  const vil = ny ? "Ny" : "Ret"; if (mode && mode.textContent.trim() !== vil) mode.click();
  const foer = `“${besked}” – arbejder …`; msg(foer); felt.value = besked;
  form.requestSubmit();
  const t0 = Date.now(); let rolig = 0, sidst = foer;
  while (live() && Date.now() - t0 < 60000) {
    await pause(150);
    if (dialog()) { dialog().querySelector("[data-ja]")?.click(); await pause(200); msg(($("#cadMsg")?.textContent || "").replace(/Se før og efter.*/, "") + " Udført – sig “fortryd”, hvis det ikke var det, du mente."); break; }   // talt ordre: gør det, og lad "fortryd" være vejen tilbage
    const nu = $("#cadMsg")?.textContent || "";
    if (nu !== foer && !/…\s*$|\.\.\.\s*$/.test(nu)) { if (nu === sidst) { if (++rolig >= 3) break; } else { sidst = nu; rolig = 0; } }
  }
  if (!live()) return;
  if (($("#cadMsg")?.textContent || "") === foer) msg("Det tog for lang tid. Prøv at sige det igen, lidt kortere.");
  const svar = ($("#cadMsg")?.textContent || "").trim(); if (svar && !app()?.querySelector('[data-pane="plan"]')?.matches('[aria-selected="true"], .on')) toast(svar.slice(0, 160), 4500);   // i 3D og på arkene ses beskedlinjen ikke altid
}

function tryk(act) { const b = document.querySelector(`#planEditor [data-act="${act}"]`); if (!b) return false; b.click(); return true; }

/** Er sætningen Tegnings egen (også når andre sider ellers ville tage den, fx "tegn et hus …" som Bordet plejer at få)? */
export function tager(text) {
  if (findTegning(text, findCtx("tegning"))) return true;
  const o = tegningOrdre(text, { harVaegge: harVaegge(), dialog: !!dialog() });
  return !!o && !!(o.pane || o.undo || o.redo || o.ja || o.nej || nytHus(text) || omTegning(text));
}

/** Fra en anden side: åbn Tegning, og gør det, der blev sagt. */
export async function sigTil(text) {
  if (!live()) { deps.go("tegning"); for (let i = 0; i < 80 && !live(); i++) await pause(100); await pause(500); }
  hear(text);
}

/** Én sætning fra stemmen (eller fra en test). */
export function hear(text) {
  koe(async () => {
    if (!live()) return;
    const f = findTegning(text, findCtx("tegning"));
    if (f) { if (f.ingen) return msg(f.say); if (f.id && f.id !== state.settings.cadProjectId) { aabnTegning(f.id, f.pane); await pause(300); return msg(f.say); } if (f.pane) visDel(f.pane); return msg(f.say); }
    const o = tegningOrdre(text, { harVaegge: harVaegge(), dialog: !!dialog() }); if (!o) return;
    if (o.ja) return void dialog()?.querySelector("[data-ja]")?.click();
    if (o.nej) return void dialog()?.querySelector("[data-nej]")?.click();
    dialog()?.querySelector("[data-nej]")?.click();
    if (o.undo) return msg(tryk("undo") ? "Fortrudt." : "Der er ikke noget at fortryde her.");
    if (o.redo) return msg(tryk("redo") ? "Gjort om igen." : "Der er ikke noget at gøre om.");
    if (o.pane) return void (visDel(o.pane) || msg("Den del findes ikke for denne tegning."));
    await ret(o.besked, o.ny);
  });
}

register({ name: "tegning", live, hear: (t) => { hear(t); }, wants: (t) => !erSnak(t), ok: (t) => !!findTegning(t, findCtx("tegning")) || !!tegningOrdre(t)?.pane,
  vocab: () => { const m = state.settings.cadModel, rum = (m?.labels || []).map((l) => l.text || l.name).filter(Boolean).slice(0, 8).join(", ");
    return `Vi retter en byggetegning af et hus.${rum ? " Rum: " + rum + "." : ""} Flyt badets østvæg 50 centimeter. Sæt et vindue i stuen mod syd. Fjern væggen mellem køkken og stue. Gør stuen en meter bredere. Tilføj et værelse. Vis huset i 3D. Vis facaderne. Vis snittet. Lav byggetegninger. Lav ingeniørberegninger. Find den sidste byggetegning. Fortryd.`.slice(0, 480); } });
