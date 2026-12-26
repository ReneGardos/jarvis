// Webstudie – sektioner, der KAN noget: bestilling med kurv, booking, prisberegner, nyheder, filtrerbart galleri og nedtælling.
// Priser, dage og tider læses fra den synlige tekst, så man retter dem ved at trykke på siden. Alt sendes som en almindelig besked
// (til Jarvis, når "Beskeder fra siden" er slået til – ellers som mail). Ingen betaling og ingen løfter om ledige tider.
export const FUNK_JS = "funktioner.js", FUNK_CSS = "funktioner.css";
const pic = (h, l) => `<div class="jx-img" style="--h:${h}" role="img" aria-label="${l}"><span>${l}</span></div>`;
const who = `<label>Navn<input name="navn" autocomplete="name" required></label>
    <label>Telefon eller mail<input name="svar" required></label>`;
const vare = (n, h) => `<article data-vare>${pic(h, "Billede af varen")}<h3>Vare ${n}</h3><p>Skriv kort, hvad det er.</p><p class="jf-pris">100 kr.</p><button class="jx-btn line" type="button" data-laeg>Læg i kurv</button></article>`;
const op = (t, k, h) => `<figure data-type="${k}"><button type="button" data-stor aria-label="Vis billedet stort">${pic(h, "Billede")}</button><figcaption>${t}</figcaption></figure>`;

export const FUNK_SECTIONS = {
  bestil: { label: "Webshop", sub: "Varer og kurv. Bestillingen kommer som besked", icon: "box", funk: true, html: `<section class="jx jf-shop" id="bestil">
  <h2 data-fx="reveal">Bestil her</h2>
  <div class="jf-varer">
    ${[["et", 20], ["to", 160], ["tre", 260]].map(([n, h]) => vare(n, h)).join("\n    ")}
  </div>
  <form class="jx-form jf-kurv" data-mail="din@mail.dk" data-jf="bestil" hidden>
    <h3>Din bestilling</h3>
    <ul data-linjer></ul>
    <p class="jf-ialt">I alt <b data-ialt>0 kr.</b></p>
    <input type="hidden" name="bestilling"><input type="hidden" name="i_alt">
    ${who}
    <label>Besked<textarea name="besked" rows="3"></textarea></label>
    <button class="jx-btn">Send bestilling</button>
    <p class="jx-note">Du betaler ikke nu. Vi svarer og aftaler betaling og levering.</p>
  </form>
</section>` },
  booking: { label: "Book en tid", sub: "Kunden vælger dag og klokkeslæt", icon: "calendar", funk: true, html: `<section class="jx jx-two" id="booking">
  <div><h2 data-fx="reveal">Book en tid</h2><p data-dage>Åbent mandag, tirsdag, onsdag, torsdag og fredag</p><p data-tider>Tider: 8.00, 10.00, 12.30 og 14.00</p></div>
  <form class="jx-form" data-mail="din@mail.dk" data-jf="booking">
    <div class="jf-kal"><div class="jf-hd"><button type="button" data-md="-1" aria-label="Forrige måned">‹</button><b data-maaned></b><button type="button" data-md="1" aria-label="Næste måned">›</button></div><div class="jf-dage" data-kal></div></div>
    <div class="jf-tider" data-valg role="group" aria-label="Klokkeslæt"></div>
    <input type="hidden" name="oensket_tid">
    <p data-valgt role="status">Vælg en dag i kalenderen.</p>
    ${who}
    <label>Hvad drejer det sig om?<textarea name="besked" rows="3"></textarea></label>
    <button class="jx-btn">Bed om tiden</button>
    <p class="jx-note">Tiden er din, når vi har bekræftet den.</p>
  </form>
</section>` },
  beregner: { label: "Prisberegner", sub: "Kunden ser en cirkapris med det samme", icon: "tag", funk: true, html: `<section class="jx jx-two" id="beregner">
  <div><h2 data-fx="reveal">Hvad koster det cirka?</h2><p>Træk i skyderen, og vælg det, du har brug for.</p><p class="jf-stor" data-resultat role="status">0 kr.</p><p class="jx-note">Prisen er vejledende. Skriv, om den er med moms.</p></div>
  <form class="jx-form" data-mail="din@mail.dk" data-jf="beregner">
    <label>Størrelse <output data-antal></output><input type="range" name="stoerrelse" min="10" max="300" step="5" value="80" data-maengde data-enhed="m²"></label>
    <p class="jf-l"><span>Pris pr. m²</span><b data-pr>100 kr.</b></p>
    <p class="jf-l"><span>Fast pris for at komme</span><b data-fast>500 kr.</b></p>
    <label class="jf-t"><input type="checkbox" data-tilvalg><span>Første tilvalg</span><b>1.000 kr.</b></label>
    <label class="jf-t"><input type="checkbox" data-tilvalg><span>Andet tilvalg</span><b>2.000 kr.</b></label>
    <input type="hidden" name="valgt"><input type="hidden" name="cirkapris">
    ${who}
    <label>Besked<textarea name="besked" rows="3"></textarea></label>
    <button class="jx-btn">Få et rigtigt tilbud</button>
  </form>
</section>` },
  nyheder: { label: "Nyheder", sub: "Indlæg, der folder sig ud", icon: "book", html: `<section class="jx" id="nyheder">
  <h2 data-fx="reveal">Nyt fra os</h2>
  <div class="jf-nyt">
    <details open><summary>${pic(200, "Billede")}<span><small>Skriv datoen</small><b>Overskrift på den nyeste nyhed</b></span></summary><p>Skriv nyheden her. Fortæl, hvad der er sket, og hvad det betyder for kunden.</p></details>
    <details><summary>${pic(40, "Billede")}<span><small>Skriv datoen</small><b>Overskrift på en ældre nyhed</b></span></summary><p>Skriv nyheden her.</p></details>
    <details><summary>${pic(130, "Billede")}<span><small>Skriv datoen</small><b>Overskrift på en tredje nyhed</b></span></summary><p>Skriv nyheden her.</p></details>
  </div>
</section>` },
  opgaver: { label: "Galleri med filter", sub: "Vælg type, og se billederne stort", icon: "grid", funk: true, html: `<section class="jx" data-jf-galleri>
  <h2 data-fx="reveal">Se, hvad vi har lavet</h2>
  <div class="jf-filter" role="group" aria-label="Vis"><button type="button" aria-pressed="true" data-vis="">Alle</button><button type="button" aria-pressed="false" data-vis="a">Type et</button><button type="button" aria-pressed="false" data-vis="b">Type to</button></div>
  <div class="jf-gal">
    ${[["a", 210], ["b", 30], ["a", 120], ["b", 280], ["a", 350], ["b", 170]].map(([k, h]) => op("Hvad ser vi her?", k, h)).join("\n    ")}
  </div>
</section>` },
  nedtaelling: { label: "Nedtælling", sub: "Til åbning, tilbud eller en fest", icon: "clock", funk: true, html: `<section class="jx jf-ned" data-jf-ned>
  <h2 data-fx="reveal">Vi åbner snart</h2>
  <p>Dato: <time data-til>31-12-2027</time></p>
  <div data-ur role="timer"><div><b>0</b><span>dage</span></div><div><b>0</b><span>timer</span></div><div><b>0</b><span>minutter</span></div><div><b>0</b><span>sekunder</span></div></div>
</section>` },
};

export const FUNK_JS_CODE = String.raw`/* Funktioner fra Jarvis: kurv, booking, prisberegner, galleri og nedtælling. Priser, dage og tider læses fra teksten på siden. */
(function () {
  var all = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var one = function (s, r) { return (r || document).querySelector(s); };
  var tal = function (t) { var m = String(t || "").replace(/\s/g, "").match(/\d[\d.]*(,\d+)?/); return m ? parseFloat(m[0].replace(/\.(?=\d{3}(\D|$))/g, "").replace(/\.$/, "").replace(",", ".")) || 0 : 0; };
  var kr = function (n) { return n.toLocaleString("da-DK", { maximumFractionDigits: 2 }) + " kr."; };
  var el = function (tag, text, cls) { var e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
  var sig = function (f, t) { var o = one("[data-jarvis-svar]", f); if (!o) { o = el("p"); o.setAttribute("data-jarvis-svar", ""); o.setAttribute("role", "status"); f.appendChild(o); } o.textContent = t; };

  // Kurv
  all(".jf-shop").forEach(function (s) {
    var form = one("form", s), kurv = [];
    function tegn() {
      var ul = one("[data-linjer]", form), sum = 0; ul.textContent = ""; form.hidden = !kurv.length;
      kurv.forEach(function (k, i) {
        sum += k.pris * k.n; var li = el("li"), a = el("button", "−"), b = el("button", "+"); li.appendChild(el("span", k.navn)); a.type = b.type = "button"; a.setAttribute("aria-label", "En færre " + k.navn); b.setAttribute("aria-label", "En mere " + k.navn);
        a.onclick = function () { if (--k.n < 1) kurv.splice(i, 1); tegn(); }; b.onclick = function () { k.n++; tegn(); }; li.appendChild(a); li.appendChild(el("b", k.n)); li.appendChild(b); li.appendChild(el("strong", kr(k.pris * k.n))); ul.appendChild(li);
      });
      one("[data-ialt]", form).textContent = kr(sum); form.elements.i_alt.value = kr(sum); form.elements.bestilling.value = kurv.map(function (k) { return k.n + " stk. " + k.navn + " à " + kr(k.pris); }).join(", ");
    }
    s.addEventListener("click", function (e) {
      var b = e.target.closest("[data-laeg]"); if (!b) return; var v = b.closest("[data-vare]"), navn = one("h3", v).textContent.trim(), pris = tal(one(".jf-pris", v).textContent), k = kurv.filter(function (x) { return x.navn === navn; })[0];
      if (k) k.n++; else kurv.push({ navn: navn, pris: pris, n: 1 }); tegn(); var t = b.textContent; if (t !== "Lagt i kurven") { b.textContent = "Lagt i kurven"; setTimeout(function () { b.textContent = t; }, 1200); }
    });
    form.addEventListener("reset", function () { kurv = []; setTimeout(function () { tegn(); if (one("[data-jarvis-svar]", form)) form.hidden = false; }, 0); });
  });

  // Booking
  var UGE = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];
  all('form[data-jf="booking"]').forEach(function (f) {
    var s = f.closest("section"), dage = (one("[data-dage]", s) || {}).textContent || "", aabent = UGE.map(function (d) { return dage.toLowerCase().indexOf(d) >= 0; }), tider = ((one("[data-tider]", s) || {}).textContent || "").match(/\d{1,2}[.:]\d{2}/g) || [];
    if (!aabent.some(Boolean)) aabent = [false, true, true, true, true, true, false];
    var nu = new Date(); nu.setHours(0, 0, 0, 0); var m = new Date(nu.getFullYear(), nu.getMonth(), 1), dag = null, tid = "";
    function navn(d) { return d.toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); }
    function vis() {
      f.elements.oensket_tid.value = dag && (tid || !tider.length) ? navn(dag) + (tid ? " kl. " + tid : "") : ""; one("[data-valgt]", f).textContent = !dag ? "Vælg en dag i kalenderen." : tid || !tider.length ? "Du har valgt " + f.elements.oensket_tid.value + "." : "Vælg et klokkeslæt " + navn(dag) + ".";
      var v = one("[data-valg]", f); v.textContent = ""; if (dag) tider.forEach(function (t) { var b = el("button", t); b.type = "button"; b.setAttribute("aria-pressed", t === tid); b.onclick = function () { tid = t; vis(); }; v.appendChild(b); });
    }
    function kal() {
      one("[data-maaned]", f).textContent = m.toLocaleDateString("da-DK", { month: "long", year: "numeric" }); one('[data-md="-1"]', f).disabled = m <= nu; var k = one("[data-kal]", f); k.textContent = "";
      ["ma", "ti", "on", "to", "fr", "lø", "sø"].forEach(function (d) { k.appendChild(el("span", d)); }); for (var i = 0; i < (m.getDay() + 6) % 7; i++) k.appendChild(el("i"));
      var n = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
      for (var q = 1; q <= n; q++) (function (d) { var b = el("button", d.getDate()); b.type = "button"; b.disabled = d <= nu || !aabent[d.getDay()]; b.setAttribute("aria-label", navn(d)); b.setAttribute("aria-pressed", !!dag && +d === +dag); b.onclick = function () { dag = d; tid = ""; kal(); vis(); }; k.appendChild(b); })(new Date(m.getFullYear(), m.getMonth(), q));
    }
    all("[data-md]", f).forEach(function (b) { b.onclick = function () { m = new Date(m.getFullYear(), m.getMonth() + +b.getAttribute("data-md"), 1); kal(); }; }); f.addEventListener("reset", function () { dag = null; tid = ""; setTimeout(function () { kal(); vis(); }, 0); }); kal(); vis();
  });

  // Prisberegner
  all('form[data-jf="beregner"]').forEach(function (f) {
    var s = f.closest("section"), r = one("[data-maengde]", f), enhed = r.getAttribute("data-enhed") || "";
    function regn() {
      var sum = +r.value * tal((one("[data-pr]", f) || {}).textContent) + tal((one("[data-fast]", f) || {}).textContent), valgt = [r.value + " " + enhed];
      all("[data-tilvalg]", f).forEach(function (c) { if (c.checked) { var l = c.closest("label"); sum += tal(one("b", l).textContent); valgt.push(one("span", l).textContent.trim()); } });
      one("[data-antal]", f).textContent = r.value + " " + enhed; one("[data-resultat]", s).textContent = kr(Math.round(sum)); f.elements.valgt.value = valgt.join(", "); f.elements.cirkapris.value = kr(Math.round(sum));
    }
    f.addEventListener("input", regn); f.addEventListener("reset", function () { setTimeout(regn, 0); }); regn();
  });

  // Alt sendes som en besked. Er formularen koblet til Jarvis, tager form.js over.
  window.addEventListener("submit", function (e) {      // window kommer før form.js, så en mangelfuld bestilling aldrig sendes
    var f = e.target, k = f.getAttribute && f.getAttribute("data-jf"); if (!k) return;
    if (k === "booking" && !f.elements.oensket_tid.value) { e.preventDefault(); e.stopImmediatePropagation(); return sig(f, "Vælg først en dag og et klokkeslæt."); }
    if (k === "bestil" && !f.elements.bestilling.value) { e.preventDefault(); e.stopImmediatePropagation(); return sig(f, "Læg først noget i kurven."); }
    if (f.hasAttribute("data-jarvis-form")) return;
    e.preventDefault(); e.stopImmediatePropagation(); if (window.__JARVIS_STORE) return sig(f, "Prøve: beskeden sendes først rigtigt, når siden er udgivet.");
    var t = []; new FormData(f).forEach(function (v, n) { if (typeof v === "string" && v && n.charAt(0) !== "_") t.push(n.replace(/_/g, " ").replace("oensket", "ønsket").replace("stoerrelse", "størrelse") + ": " + v); });
    location.href = "mailto:" + f.getAttribute("data-mail") + "?subject=" + encodeURIComponent({ bestil: "Bestilling", booking: "Ønske om tid", beregner: "Tilbud ønskes" }[k] || "Henvendelse") + "&body=" + encodeURIComponent(t.join("\n")); sig(f, "Din mail er klar. Tryk send i dit mailprogram.");
  }, true);

  // Galleri: filter og stort billede
  all("[data-jf-galleri]").forEach(function (s) {
    s.addEventListener("click", function (e) {
      var v = e.target.closest("[data-vis]"), b = e.target.closest("[data-stor]");
      if (v) { all("[data-vis]", s).forEach(function (x) { x.setAttribute("aria-pressed", x === v); }); all("[data-type]", s).forEach(function (x) { x.hidden = !!v.getAttribute("data-vis") && x.getAttribute("data-type") !== v.getAttribute("data-vis"); }); }
      if (b) {
        var d = el("dialog", null, "jf-stort"), l = all("[data-stor]", s).filter(function (x) { return !x.closest("[hidden]"); }), i = l.indexOf(b), box = el("div"), txt = el("p"), kn = el("div", null, "jf-kn");
        var vis = function (n) { i = (n + l.length) % l.length; box.textContent = ""; box.appendChild(l[i].firstElementChild.cloneNode(true)); txt.textContent = (one("figcaption", l[i].closest("figure")) || {}).textContent || ""; };
        [["‹", "Forrige", function () { vis(i - 1); }], ["Luk", "Luk", function () { d.close(); }], ["›", "Næste", function () { vis(i + 1); }]].forEach(function (k) { var q = el("button", k[0]); q.type = "button"; q.setAttribute("aria-label", k[1]); q.onclick = k[2]; kn.appendChild(q); });
        d.appendChild(box); d.appendChild(txt); d.appendChild(kn); d.onclick = function (ev) { if (ev.target === d) d.close(); }; d.onkeydown = function (ev) { if (ev.key === "ArrowLeft") vis(i - 1); if (ev.key === "ArrowRight") vis(i + 1); }; d.onclose = function () { d.remove(); b.focus(); }; document.body.appendChild(d); vis(i); d.showModal();
      }
    });
  });

  // Nedtælling: datoen står på siden som dag-måned-år
  all("[data-jf-ned]").forEach(function (s) {
    var p = (one("[data-til]", s).textContent.match(/\d+/g) || []).map(Number), til = new Date(p[2], p[1] - 1, p[0]), b = all("[data-ur] b", s);
    function tik() { var n = Math.max(0, Math.floor((til - Date.now()) / 1000)); if (isNaN(n)) n = 0; [Math.floor(n / 86400), Math.floor(n / 3600) % 24, Math.floor(n / 60) % 60, n % 60].forEach(function (v, i) { if (b[i]) b[i].textContent = v; }); if (n) setTimeout(tik, 1000); } tik();
  });
})();
`;

export const FUNK_CSS_CODE = `/* Funktioner fra Jarvis. Farverne kommer fra sektioner.css. */
.jx [hidden] { display: none !important; } .jx-form [type="range"] { padding: 0; border: 0; accent-color: var(--b); } .jx-form [type="checkbox"] { width: 26px; min-height: 26px; height: 26px; margin: 0; padding: 0; accent-color: var(--b); flex: none; } .jx-note { font-size: 15px; color: var(--m); }
.jf-varer { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 250px), 1fr)); gap: 32px 20px; } .jf-varer article { display: grid; gap: 10px; align-content: start; } .jf-varer p { color: var(--m); } .jf-varer .jf-pris { color: var(--i); font-size: 24px; font-weight: 700; } .jf-varer .jx-btn { justify-self: start; }
.jf-kurv { margin-top: 48px; padding: clamp(22px, 4vw, 44px); background: var(--s); border-radius: var(--rr); max-width: 640px; } .jf-kurv ul { list-style: none; margin: 0; padding: 0; } .jf-kurv li { display: flex; align-items: center; gap: 10px; min-height: 60px; border-bottom: 1px solid var(--l); } .jf-kurv li span { flex: 1; min-width: 0; overflow-wrap: anywhere; } .jf-kurv li button { width: 44px; height: 44px; border: 1px solid var(--l); border-radius: 50%; background: none; color: inherit; font: inherit; font-size: 20px; cursor: pointer; } .jf-kurv li strong { min-width: 84px; text-align: right; font-variant-numeric: tabular-nums; } .jf-ialt { display: flex; justify-content: space-between; font-size: 24px; }
.jf-hd { display: flex; align-items: center; justify-content: space-between; } .jf-hd b::first-letter { text-transform: uppercase; } .jf-kal button, .jf-tider button, .jf-filter button { min-height: 44px; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; border-radius: min(var(--rr), 12px); } .jf-hd button { width: 48px; font-size: 26px; } .jf-dage { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; text-align: center; } .jf-dage span { color: var(--m); font-size: 14px; padding: 6px 0; } .jf-dage button { background: var(--s); font-weight: 600; } .jf-dage button:disabled, .jf-hd button:disabled { background: none; opacity: .35; cursor: default; font-weight: 400; } .jf-dage [aria-pressed="true"], .jf-tider [aria-pressed="true"], .jf-filter [aria-pressed="true"] { background: var(--b) !important; color: #fff; }
.jf-tider, .jf-filter { display: flex; flex-wrap: wrap; gap: 8px; } .jf-tider button, .jf-filter button { padding: 0 20px; background: var(--s); font-weight: 600; } .jf-filter { margin: -14px 0 28px; } .jf-stor { font-size: clamp(56px, 9vw, 112px); line-height: 1; font-weight: 700; letter-spacing: -.04em; font-variant-numeric: tabular-nums; } .jx .jf-l, .jx-form .jf-t { display: flex; align-items: center; gap: 14px; min-height: 48px; border-bottom: 1px solid var(--l); } .jf-l span, .jf-t span { flex: 1; } .jf-t { cursor: pointer; }
.jf-nyt details { border-top: 1px solid var(--l); } .jf-nyt details:last-child { border-bottom: 1px solid var(--l); } .jf-nyt summary { display: grid; grid-template-columns: clamp(92px, 28%, 220px) 1fr; gap: clamp(16px, 4vw, 48px); align-items: center; padding: 22px 0; cursor: pointer; list-style: none; } .jf-nyt summary::-webkit-details-marker { display: none; } .jf-nyt summary span { display: grid; gap: 6px; } .jf-nyt .jx-img span { display: none; } .jf-nyt small { color: var(--m); font-size: 15px; } .jf-nyt b { font-size: clamp(21px, 3vw, 36px); line-height: 1.12; } .jf-nyt details > p { max-width: 62ch; padding: 0 0 30px; }
.jf-gal { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(46%, 290px), 1fr)); gap: 14px; } .jf-gal figure { margin: 0; } .jf-gal button { display: block; width: 100%; padding: 0; border: 0; background: none; font: inherit; cursor: zoom-in; border-radius: var(--rr); overflow: hidden; } .jf-gal button > * { transition: transform .5s cubic-bezier(.16,1,.3,1); } .jf-gal button:hover > * { transform: scale(1.04); } .jf-gal figcaption { padding: 8px 2px; color: var(--m); font-size: 16px; }
.jf-stort { border: 0; padding: 0; background: none; color: #fff; width: min(1100px, 100% - 24px); max-width: none; } .jf-stort::backdrop { background: rgba(8, 10, 14, .9); } .jf-stort .jx-img { display: grid; place-items: center; aspect-ratio: 4 / 3; background: linear-gradient(140deg, hsl(var(--h) 38% 62%), hsl(calc(var(--h) + 40) 42% 38%)); } .jf-stort img { display: block; width: 100%; max-height: 74vh; object-fit: contain; } .jf-stort p { margin: 14px 0; text-align: center; } .jf-kn { display: flex; justify-content: center; gap: 10px; } .jf-kn button { min-width: 60px; min-height: 50px; border: 0; border-radius: 999px; background: #fff; color: #14181f; font: inherit; font-weight: 600; font-size: 18px; cursor: pointer; }
.jf-ned [data-ur] { display: grid; grid-template-columns: repeat(4, auto); justify-content: start; gap: clamp(16px, 5vw, 72px); margin-top: 28px; } .jf-ned [data-ur] div { display: grid; } .jf-ned [data-ur] b { font-size: clamp(44px, 11vw, 140px); line-height: .95; letter-spacing: -.05em; font-variant-numeric: tabular-nums; } .jf-ned span { color: var(--m); } @media (prefers-reduced-motion: reduce) { .jf-gal button > * { transition: none; } }
`;
