// Fanen Ingeniør: overslaget vist i almindeligt sprog. Svaret først, mellemregningerne ét tryk væk.
import { esc } from "./core.js";
import { beregn, planBaerende, VALG_ING, valgAf } from "./ingenioer.js";
import { floorsOf } from "./cad.js";
import { levelName } from "./levels.js";

const STATUS = { ok: ["I orden i overslaget", "ok"], stram: ["Lige på grænsen", "stram"], for: ["Skal løses", "for"], info: ["Til orientering", "info"] };
const aabne = new Set();

/** ctx: { get, setModel, openViewer } */
export function renderIngenioer(host, ctx) {
  const m = ctx.get(); let r; try { r = beregn(m); } catch (e) { host.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const v = valgAf(m), igen = () => renderIngenioer(host, ctx), slem = r.dele.filter((d) => d.status === "for").length, stram = r.dele.filter((d) => d.status === "stram").length, n = floorsOf(m);
  host.innerHTML = `<div class="ing"><div class="card"><h3>Bygningsingeniør</h3><p class="ing-svar ${slem ? "for" : stram ? "stram" : "ok"}">${slem ? `${slem} ${slem === 1 ? "ting skal løses" : "ting skal løses"} på tegningen` : stram ? "Det hele går op, men noget er lige på grænsen" : "Dimensionerne går op i overslaget"}</p>${r.raad.length ? `<ul class="ing-raad">${r.raad.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}<p class="ing-forb">${esc(r.forbehold)}</p>
    <div class="ing-valg">${Object.entries(VALG_ING).map(([k, q]) => `<label><span>${q.navn}</span><select data-ing="${k}">${Object.entries(q.valg).map(([a, t]) => `<option value="${a}"${v[k] === a ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`).join("")}</div></div>
    <div class="card"><h3>Bærende dele</h3>${r.dele.map((d) => `<details class="ing-del ${STATUS[d.status][1]}" data-del="${d.id}"${aabne.has(d.id) ? " open" : ""}><summary><span class="ing-t"><b>${esc(d.titel)}</b><small>${esc(d.svar)}</small></span><span class="ing-s">${d.util != null && d.util < 9 ? `${Math.round(d.util * 100)} %` : ""}<i>${STATUS[d.status][0]}</i></span></summary>${d.util != null ? `<div class="ing-bar" role="img" aria-label="Udnyttelse ${Math.round(Math.min(d.util, 9) * 100)} procent"><i style="width:${Math.min(100, d.util * 100)}%"></i></div>` : ""}<table><tbody>${d.linjer.map(([a, b, c]) => `<tr><th>${esc(a)}</th><td>${esc(b)}</td><td>${esc(c)}</td></tr>`).join("")}</tbody></table>${d.snit ? `<p class="muted">${esc(d.snit)}</p>` : ""}</details>`).join("")}</div>
    <div class="card"><h3>Hvilke vægge bærer?</h3>${Array.from({ length: n }, (_, k) => `<figure><button type="button" class="ing-plan" data-plan="${k}" aria-label="Vis ${esc(levelName(k))} i fuld skærm">${planBaerende(m, r, k)}</button><figcaption>${n > 1 ? esc(levelName(k)) : "Stueplan"}</figcaption></figure>`).join("")}
      ${r.vaegge.some((w) => w.baerer) ? r.vaegge.filter((w) => w.baerer).map((w) => `<div class="ing-v"><b>Væggen ${/^ved /.test(w.mellem) ? "" : "mellem "}${esc(w.mellem)}</b><p>Bærer ${esc(w.hvad)}${n > 1 ? ` (${esc(levelName(w.k).toLowerCase())})` : ""}. Skal den åbnes, kræver det cirka:</p><ul>${w.aabninger.map((a) => `<li>Åbning på ${a.L.toLocaleString("da-DK", { maximumFractionDigits: 1 })} m: ${esc(a.bjaelke)}. Hver ende trykker med ${Math.ceil(a.tryk)} kN og skal stå på et fundament</li>`).join("")}</ul></div>`).join("") : `<p>Ingen indervægge bærer efter beregningen. Få det bekræftet, før du fjerner en væg.</p>`}<p class="muted">En væg, der ikke bærer efter tegningen, kan godt gøre det i virkeligheden – især i ældre huse.</p></div>
    <div class="card"><h3>Det er ikke regnet med</h3><ul class="ing-raad">${r.antagelser.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div></div>`;
  host.querySelectorAll("[data-ing]").forEach((s) => (s.onchange = () => { ctx.setModel({ ...ctx.get(), ing: { ...(ctx.get().ing || {}), [s.dataset.ing]: s.value } }); igen(); }));
  host.querySelectorAll("[data-del]").forEach((d) => (d.ontoggle = () => (d.open ? aabne.add(d.dataset.del) : aabne.delete(d.dataset.del))));
  host.querySelectorAll("[data-plan]").forEach((b) => (b.onclick = () => ctx.openViewer(planBaerende(m, r, +b.dataset.plan), "Bærende vægge")));
}
