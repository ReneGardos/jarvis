// Fanen Analyse: dagslys, sol, klima, modeltjek og varianter. Svaret først, tallene bagefter. Regnearbejdet ligger i analyse.js.
import { esc } from "./core.js";
import { floorsOf } from "./cad.js";
import { levelName } from "./levels.js";
import * as A from "./analyse.js";
export { faneFraTekst } from "./analyse.js";

const FANER = [["overblik", "Overblik"], ["lys", "Dagslys"], ["sol", "Sol"], ["klima", "Klima"], ["tjek", "Modeltjek"], ["var", "Varianter"]];
let fane = "overblik", etage = 0, dag = 80, husk = new WeakMap();
const kr = (v) => `${v < 0 ? "−" : ""}${Math.abs(Math.round(v)).toLocaleString("da-DK")} kr.`, dk = A.dk;
/** Hvert svar regnes én gang pr. tegning. */
const G = (m, k, f) => { let h = husk.get(m); if (!h) husk.set(m, (h = {})); return k in h ? h[k] : (h[k] = f()); };
const lys = (m, k) => G(m, "lys" + k, () => A.dagslys(m, k)), sol = (m, d) => G(m, "sol" + d, () => A.solplan(m, d)), kli = (m) => G(m, "klima", () => A.klimaForslag(m)), tjek = (m) => G(m, "tjek", () => A.modeltjek(m)), ret = (m) => G(m, "ret", () => A.retninger(m));
export const visFane = (f) => { if (FANER.some(([k]) => k === f)) fane = f; };

/** ctx: { get, setModel, openViewer, toast } */
export function renderAnalyse(host, ctx) {
  const m = ctx.get(), igen = () => renderAnalyse(host, ctx); if (!m.walls?.length) { host.innerHTML = `<div class="empty">Tegn eller beskriv et hus først.</div>`; return; }
  const n = floorsOf(m); if (etage >= n) etage = 0;
  host.innerHTML = `<div class="an"><div class="an-faner" role="tablist" aria-label="Analyse">${FANER.map(([k, t]) => `<button type="button" role="tab" data-fane="${k}" aria-selected="${k === fane}">${t}</button>`).join("")}</div><div class="an-krop" aria-live="polite"><p class="muted">Regner …</p></div></div>`;
  host.querySelectorAll("[data-fane]").forEach((b) => (b.onclick = () => { fane = b.dataset.fane; igen(); })); host.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  const krop = host.querySelector(".an-krop"), min = fane; setTimeout(() => { if (!krop.isConnected || fane !== min) return; try { krop.innerHTML = VIS[fane](m, n); } catch (e) { console.warn("analyse", e); krop.innerHTML = `<div class="card"><h3>Kunne ikke regnes</h3><p>${esc(e.message)}</p><p class="muted">Tjek, at ydervæggene er lukket hele vejen rundt.</p></div>`; return; } bind(krop, m, ctx, igen); }, 20);
}
const plan = (svg, titel) => `<button type="button" class="an-plan" data-stor="${esc(titel)}" aria-label="Vis ${esc(titel.toLowerCase())} i fuld skærm">${svg}</button>`;
const etager = (n) => (n > 1 ? `<div class="an-valg" role="group" aria-label="Etage">${Array.from({ length: n }, (_, k) => `<button type="button" data-etage="${k}" aria-pressed="${k === etage}">${esc(levelName(k))}</button>`).join("")}</div>` : "");
const omgFelt = (m) => `<label class="an-felt">Omgivelser<select data-omg>${Object.entries(A.OMGIVELSER).map(([k, v]) => `<option value="${k}"${v === A.omgOf(m) ? " selected" : ""}>${v.navn}</option>`).join("")}</select></label>`;
const kort = (f, titel, tal, tekst, st) => `<button type="button" class="an-kort ${st}" data-til="${f}"><small>${titel}</small><b>${tal}</b><span>${tekst}</span></button>`;

const VIS = {
  overblik(m, n) {
    const D = Array.from({ length: n }, (_, k) => lys(m, k)).flatMap((d) => d.rum).filter((r) => r.ophold), moerk = D.filter((r) => !r.ok), S = sol(m, 80), K = kli(m), F = tjek(m), slem = F.filter((q) => q.slem > 1).length, T = S.terrasser[0], R = ret(m), raad = [];
    if (slem) raad.push(["tjek", `${slem} ${slem === 1 ? "fejl" : "fejl"} i modellen bør rettes`]); for (const r of moerk.slice(0, 2)) raad.push(["lys", `${r.navn} er for mørkt. Kun ${r.andel} % af gulvet får nok lys`]);
    if (R.bedst.v) raad.push(["sol", `Drejes huset ${R.bedst.v}°, får terrassen ${dk(R.bedst.terrasse ?? 0)} timers sol i stedet for ${dk(R.alle[0].terrasse ?? 0)}`]); if (K.forslag[0]) raad.push(["klima", `${K.forslag[0].navn} sænker klimaaftrykket med ${dk(K.forslag[0].spar, 2)}`]);
    return `<div class="an-net">${kort("lys", "Dagslys", `${D.length - moerk.length} af ${D.length}`, "opholdsrum har nok lys", moerk.length ? "stram" : "ok")}${kort("sol", "Sol 21. marts", T ? `${dk(T.timer)} timer` : `${dk(S.have)} timer`, T ? "på terrassen" : "i haven i gennemsnit", (T ? T.timer : S.have) >= 5 ? "ok" : "stram")}${kort("klima", "Klimaaftryk", dk(K.nu.total, 1), `kg CO₂ pr. m² pr. år. Grænsen er ${dk(K.nu.krav, 1)}`, K.nu.ok ? "ok" : "for")}${kort("tjek", "Modeltjek", slem ? `${slem} fejl` : "I orden", F.length - slem ? `${F.length - slem} ting at se på` : "intet andet at se på", slem ? "for" : F.length ? "stram" : "ok")}</div>
      <div class="card"><h3>Det giver mest</h3>${raad.length ? `<ol class="an-raad">${raad.map(([f, t]) => `<li><button type="button" data-til="${f}">${esc(t)}</button></li>`).join("")}</ol>` : "<p>Huset klarer sig godt på alle fire punkter.</p>"}</div>
      <p class="muted an-note">Tallene er overslag til at vælge den bedste løsning tidligt. De kan ikke bruges som dokumentation til kommunen.</p>`;
  },
  lys(m, n) {
    const D = lys(m, etage), O = D.rum.filter((r) => r.ophold), moerk = O.filter((r) => !r.ok);
    return `<div class="card"><h3>${moerk.length ? `${moerk.length === 1 ? "Ét rum er" : `${moerk.length} rum er`} for mørkt` : O.length ? "Alle opholdsrum har nok lys" : "Ingen opholdsrum på etagen"}</h3><p>Grøn, gul og orange har nok dagslys. Blå er for mørkt. Tallet er den del af gulvet, der får nok.</p>${etager(n)}${plan(A.dagslysSVG(D), "Dagslys")}${omgFelt(m)}</div>
      <div class="card"><h3>Rum for rum</h3><div class="an-liste">${O.map((r) => `<div class="${r.ok ? "ok" : "for"}"><span><b>${esc(r.navn)}</b><small>Glas: ${dk(r.pct)} % af gulvet</small></span><span class="an-bar" role="img" aria-label="${r.andel} procent af gulvet har nok lys"><i style="width:${r.andel}%"></i></span><em>${r.andel} %</em></div>`).join("")}</div>
      <p class="muted">Kravet er 300 lux på mindst halvdelen af gulvet i mindst halvdelen af dagslystimerne (BR18 § 379). Det svarer til en dagslysfaktor på ca. 2,1 %. Naboer er regnet ens hele vejen rundt efter det, du vælger.</p></div>`;
  },
  sol(m) {
    const S = sol(m, dag), R = ret(m), T = S.terrasser[0];
    return `<div class="card"><h3>${T ? `Terrassen får ${dk(T.timer)} timers sol` : `Haven får ${dk(S.have)} timers sol i gennemsnit`}</h3><div class="an-valg" role="group" aria-label="Dag">${A.DAGE.map(([d, t]) => `<button type="button" data-dag="${d}" aria-pressed="${d === dag}">${t}</button>`).join("")}</div>${plan(A.solSVG(S), "Soltimer")}<p class="muted">Solen står højt nok over naboerne i ${dk(S.dagslaengde)} timer den dag. Hus, udhuse og træer kaster skygge. Naboer regnes ens hele vejen rundt.</p>${omgFelt(m)}</div>
      <div class="card"><h3>Sol ind i rummene</h3><div class="an-liste to">${S.rum.map((r) => `<div class="${r.timer >= 1.5 ? "ok" : "stram"}"><span><b>${esc(r.navn)}</b></span><em>${r.timer ? `kl. ${A.kl(r.fra)}–${A.kl(r.til)}` : "ingen sol"}</em></div>`).join("")}</div></div>
      <div class="card"><h3>${R.bedst.v ? `Huset ville få mest sol, hvis det blev drejet ${R.bedst.v}°` : "Huset vender rigtigt"}</h3><div class="an-tabel"><table><thead><tr><th>Drejet</th><th>Terrasse</th><th>Stue og køkken</th><th></th></tr></thead><tbody>${R.alle.map((q) => `<tr${q === R.bedst ? ' class="bedst"' : ""}><th>${q.v ? `${q.v}°` : "Som nu"}</th><td>${q.terrasse == null ? "–" : `${dk(q.terrasse)} t`}</td><td>${dk(q.ophold)} t</td><td>${q.model ? `<button type="button" class="btn sm${q === R.bedst ? "" : " ghost"}" data-drej="${q.v}">Drej huset</button>` : ""}</td></tr>`).join("")}</tbody></table></div><p class="muted">Målt 21. marts. Grader er mod uret.${R.kan ? ` ${esc(R.kan)}` : R.alle.find((q) => q.fejl)?.fejl ? ` ${esc(R.alle.find((q) => q.fejl).fejl)}` : " Skal du have garage eller 1. sal, så lav dem først og drej huset bagefter."}${m.site?.frame?.theta == null ? " Adressen er ikke hentet, så nord er sat til opad på tegningen." : ""}</p></div>`;
  },
  klima(m) {
    const { nu: K, forslag } = kli(m), mx = Math.max(...K.dele.map((d) => d.pr), K.drift, 0.01), H = Math.max(K.total, K.krav) * 1.12;
    return `<div class="card"><h3>${K.ok ? "Under grænsen" : "Over grænsen"}: ${dk(K.total, 1)} kg CO₂ pr. m² pr. år</h3><div class="an-maal ${K.ok ? "ok" : "for"}" role="img" aria-label="${dk(K.total, 1)} ud af højst ${dk(K.krav, 1)}"><i style="width:${(K.total / H) * 100}%"></i><u style="left:${(K.krav / H) * 100}%"><s>${dk(K.krav, 1)}</s></u></div><p>Hele huset: ${dk(K.ton, 0)} ton over 50 år. Grænsen for enfamiliehuse er 6,7 nu, 6,0 fra 2027 og 5,4 fra 2029.</p>
      <label class="an-felt">Varme<select data-varme>${Object.entries(A.VARMEKLIMA).map(([k, v]) => `<option value="${k}"${k === K.varme ? " selected" : ""}>${v.navn}</option>`).join("")}</select></label></div>
      <div class="card"><h3>Her kommer det fra</h3><div class="an-liste">${[...K.dele, { navn: "Strøm og varme i 50 år", pr: K.drift }].sort((a, b) => b.pr - a.pr).map((d) => `<div><span><b>${esc(d.navn)}</b>${d.skoen ? "<small>Fast skøn</small>" : ""}</span><span class="an-bar"><i style="width:${(d.pr / mx) * 100}%"></i></span><em>${dk(d.pr, 2)}</em></div>`).join("")}</div></div>
      <div class="card"><h3>Det kan sænke aftrykket</h3>${forslag.length ? `<div class="an-forslag">${forslag.map((f) => `<div><b>${esc(f.navn)}</b><p>Fra ${dk(K.total, 1)} til ${dk(f.total, 1)}${f.pris ? `. Materialer: ${f.pris > 0 ? "ca. " + kr(f.pris) + " dyrere" : "ca. " + kr(-f.pris) + " billigere"}` : ""}${f.advarsel ? `. ${esc(f.advarsel)}` : ""}.</p><button type="button" class="btn sm" data-brug="${f.id}">Brug på huset</button></div>`).join("")}</div>` : "<p>Ingen af de andre opbygninger, Jarvis kender, giver mindre på dette hus.</p>"}</div>
      <details class="card an-mere"><summary>Sådan er det regnet</summary><p>Materialer, udskiftning i 50 år, bortskaffelse og energi til drift. Transport og byggeplads har deres egen grænse og er ikke med. Tallene for materialer er fra bygningsreglementets tabel 7. Vinduesruder, indvendige døre og installationer er skøn.${K.skoen.length ? ` Skøn på dette hus: ${esc(K.skoen.join(", "))}.` : ""} Energien er et forenklet overslag på ${K.kwh} kWh varme pr. m² om året og ikke en Be18-beregning.</p><ul>${A.KLIMAKILDER.map(([t, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join("")}</ul></details>`;
  },
  tjek(m, n) {
    const F = tjek(m), her = F.filter((q) => q.k === etage), slem = F.filter((q) => q.slem > 1).length, kan = F.filter((q) => q.ret);
    return `<div class="card"><h3>${slem ? `${slem} ${slem === 1 ? "fejl" : "fejl"} og ${F.length - slem} ting at se på` : F.length ? `Ingen fejl, men ${F.length} ting at se på` : "Ingen fejl fundet"}</h3>${etager(n)}${plan(A.tjekSVG(m, F, etage), "Modeltjek")}${kan.length ? `<button type="button" class="btn" data-retalt>Ret ${kan.length === 1 ? "den ene, Jarvis kan rette" : `de ${kan.length}, Jarvis kan rette`}</button>` : ""}</div>
      ${her.length ? `<div class="card"><h3>${n > 1 ? esc(levelName(etage)) : "Fund"}</h3><ol class="an-fund">${her.map((q) => `<li class="${q.slem > 1 ? "for" : "stram"}"><i>${q.id}</i><span><b>${esc(q.titel)}</b><p>${esc(q.tekst)}</p>${q.ret ? `<button type="button" class="btn sm ghost" data-ret="${q.id}">${esc(q.ret.tekst)}</button>` : ""}</span></li>`).join("")}</ol></div>` : F.length ? `<div class="card"><p>Ingen fund på denne etage.</p></div>` : ""}`;
  },
  var(m) {
    const L = m.varianter || [], nu = G(m, "noegle", () => A.noegle(m)), S = [{ id: "", navn: "Tegningen nu", tal: nu }, ...L], RAEK = [["dagslys", "Gulv med nok lys", (v) => `${v} %`, 1], ["sol", "Sol på terrassen", (v) => `${dk(v)} t`, 1], ["klima", "Klimaaftryk", (v) => dk(v, 2), -1], ["kwh", "Varme pr. m²", (v) => `${v} kWh`, -1], ["fejl", "Fejl i modellen", (v) => String(v), -1], ["areal", "Areal", (v) => `${dk(v)} m²`, 0], ["pris", "Materialer", (v) => kr(v), -1]];
    return `<div class="card"><h3>Sammenlign løsninger</h3><p>Gem tegningen, som den er nu. Lav den så om, og se hvad der bliver bedre.</p><form class="an-gem"><input name="navn" maxlength="40" placeholder="Navn, fx Stor stue" aria-label="Navn på varianten"><button class="btn" type="submit"${L.length >= A.MAKS_VARIANTER ? " disabled" : ""}>Gem som variant</button></form>${L.length >= A.MAKS_VARIANTER ? `<p class="muted">Der er plads til ${A.MAKS_VARIANTER}. Slet en for at gemme en ny.</p>` : ""}</div>
      ${L.length ? `<div class="card"><div class="an-tabel"><table><thead><tr><th></th>${S.map((v) => `<th>${esc(v.navn)}</th>`).join("")}</tr></thead><tbody>${RAEK.map(([k, t, f, retn]) => { const T = S.map((v) => v.tal[k]).filter((v) => v != null), bedst = retn ? (retn > 0 ? Math.max(...T) : Math.min(...T)) : null, forskel = new Set(T).size > 1; return `<tr><th>${t}</th>${S.map((v) => `<td${forskel && retn && v.tal[k] === bedst ? ' class="bedst"' : ""}>${v.tal[k] == null ? "–" : f(v.tal[k])}</td>`).join("")}</tr>`; }).join("")}<tr><th></th>${S.map((v) => `<td>${v.id ? `<button type="button" class="btn sm" data-skift="${v.id}">Skift til</button> <button type="button" class="btn sm ghost" data-slet="${v.id}">Slet</button>` : ""}</td>`).join("")}</tr></tbody></table></div><p class="muted">Grøn er bedst i rækken. Priserne er vejledende og kun for materialer.</p></div>` : ""}`;
  },
};
function bind(krop, m, ctx, igen) {
  const saet = (x, t) => { ctx.setModel(x); if (t) ctx.toast?.(t); igen(); }, paa = (s, f) => krop.querySelectorAll(s).forEach((b) => (b.onclick = () => f(b)));
  paa("[data-til]", (b) => { fane = b.dataset.til; igen(); }); paa("[data-etage]", (b) => { etage = +b.dataset.etage; igen(); }); paa("[data-dag]", (b) => { dag = +b.dataset.dag; igen(); }); paa("[data-stor]", (b) => ctx.openViewer(b.innerHTML, b.dataset.stor));
  paa("[data-brug]", (b) => { const f = kli(m).forslag.find((x) => x.id === b.dataset.brug); if (f) saet(f.model, `Huset er ændret: ${f.navn.toLowerCase()}`); }); paa("[data-ret]", (b) => { const q = tjek(m).find((x) => x.id === +b.dataset.ret); if (q) saet(A.retFejl(m, q.ret), "Rettet"); });
  // Ret alt: én ad gangen, og tjek igen bagefter, fordi et møbel, der flyttes, kan ændre de andre fund
  paa("[data-retalt]", () => { let x = m, antal = 0; for (let i = 0; i < 12; i++) { const q = A.modeltjek(x).find((z) => z.ret); if (!q) break; const y = A.retFejl(x, q.ret); if (y === x) break; x = y; antal++; } saet(x, `${antal} ${antal === 1 ? "ting" : "ting"} rettet`); });
  paa("[data-skift]", (b) => { const v = m.varianter.find((x) => x.id === b.dataset.skift); saet(A.brugVariant(m, b.dataset.skift), `Tegningen er nu "${v.navn}". Fortryd virker som altid`); }); paa("[data-slet]", (b) => saet(A.sletVariant(m, b.dataset.slet), "Varianten er slettet"));
  paa("[data-drej]", (b) => { const q = ret(m).alle.find((x) => x.v === +b.dataset.drej); if (q?.model) saet(q.model, `Huset er drejet ${q.v}°. Fortryd virker som altid`); });
  const og = krop.querySelector("[data-omg]"); if (og) og.onchange = () => saet({ ...m, analyse: { ...(m.analyse || {}), omgivelser: og.value } });
  const s = krop.querySelector("[data-varme]"); if (s) s.onchange = () => saet({ ...m, analyse: { ...(m.analyse || {}), varme: s.value } }); const g = krop.querySelector(".an-gem"); if (g) g.onsubmit = (e) => { e.preventDefault(); try { saet(A.gemVariant(m, g.navn.value.trim()), "Varianten er gemt"); } catch (er) { ctx.toast?.(er.message); } };
}
