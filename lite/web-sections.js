// Webstudie – færdige sektioner, der sættes ind uden AI (rene funktioner). De bruger sidens egne farver via variabler.
// Alt indhold er tydelige pladsholdere: aldrig opdigtede kunder, udtalelser eller tal.
import { elementAt, parentOf, tags } from "./web-edit.js";
import { cssVars, roleOf } from "./web-theme.js";
import { FUNK_CSS, FUNK_CSS_CODE, FUNK_JS, FUNK_JS_CODE, FUNK_SECTIONS } from "./web-funk.js";

export const SECTIONS_FILE = "sektioner.css";
const box = (seed, label) => `<div class="jx-img" style="--h:${seed}" role="img" aria-label="${label}"><span>${label}</span></div>`;

export const SECTIONS = {
  ...FUNK_SECTIONS,
  forside: { label: "Stor forside", sub: "Nordlys og ord for ord", html: `<section class="jx jx-full">
  <div class="jx-hero" data-fx="aurora"><div><h2 data-fx="words">Skriv dit løfte til kunden her</h2><p data-fx="blur">En sætning om, hvem du hjælper, og hvad de får ud af det.</p><p class="jx-acts" data-fx="reveal"><a class="jx-btn" href="#kontakt">Kontakt os</a></p></div></div>
</section>` },
  historie: { label: "Rulle-historie", sub: "Kort, der lægger sig oven på hinanden", html: `<section class="jx jx-story">
  <article><h3>Først</h3><p>Fortæl, hvordan det ser ud, inden kunden ringer til jer.</p></article>
  <article><h3>Så</h3><p>Fortæl, hvad I gør, og hvorfor det virker.</p></article>
  <article><h3>Til sidst</h3><p>Fortæl, hvad kunden står med bagefter.</p></article>
</section>` },
  rulleband: { label: "Rullebånd", sub: "Store ord, der kører forbi", html: `<section class="jx jx-full jx-band">
  <div data-fx="marquee"><span>Første ydelse</span><span>Anden ydelse</span><span>Tredje ydelse</span><span>Dit område</span></div>
</section>` },
  hold: { label: "Holdet", sub: "Billeder af jer", html: `<section class="jx">
  <h2 data-fx="reveal">Dem, du møder</h2>
  <div class="jx-team" data-fx="stagger">
    <figure>${box(15, "Portræt")}<figcaption><b>Navn</b>Hvad laver personen?</figcaption></figure>
    <figure>${box(190, "Portræt")}<figcaption><b>Navn</b>Hvad laver personen?</figcaption></figure>
    <figure>${box(260, "Portræt")}<figcaption><b>Navn</b>Hvad laver personen?</figcaption></figure>
  </div>
</section>` },
  ydelser: { label: "Ydelser", sub: "Ét stort og tre små felter", html: `<section class="jx jx-bento">
  <h2 data-fx="reveal">Det kan vi hjælpe med</h2>
  <div class="jx-cells" data-fx="stagger">
    <article class="big"><h3>Din vigtigste ydelse</h3><p>Beskriv kort, hvad kunden får, og hvorfor det er nemt at vælge jer.</p></article>
    <article><h3>Ydelse to</h3><p>En sætning om, hvad den indeholder.</p></article>
    <article><h3>Ydelse tre</h3><p>En sætning om, hvad den indeholder.</p></article>
    <article class="wide"><h3>Ydelse fire</h3><p>En sætning om, hvad den indeholder.</p></article>
  </div>
</section>` },
  foerefter: { label: "Før og efter", sub: "Træk i stregen", html: `<section class="jx">
  <h2 data-fx="reveal">Før og efter</h2>
  <div class="jx-ba" data-fx="zoom">
    ${box(20, "Billede før")}
    ${box(150, "Billede efter")}
    <input type="range" min="0" max="100" value="50" aria-label="Træk for at sammenligne før og efter" oninput="this.parentNode.style.setProperty('--x', this.value + '%')">
  </div>
</section>` },
  galleri: { label: "Galleri", sub: "Billeder, man bladrer i", html: `<section class="jx jx-full">
  <h2 data-fx="reveal">Seneste opgaver</h2>
  <div class="jx-strip" tabindex="0" role="group" aria-label="Billeder">
    <figure>${box(210, "Billede 1")}<figcaption>Hvad ser vi her?</figcaption></figure>
    <figure>${box(35, "Billede 2")}<figcaption>Hvad ser vi her?</figcaption></figure>
    <figure>${box(120, "Billede 3")}<figcaption>Hvad ser vi her?</figcaption></figure>
    <figure>${box(280, "Billede 4")}<figcaption>Hvad ser vi her?</figcaption></figure>
  </div>
</section>` },
  priser: { label: "Priser", sub: "Tre pakker", html: `<section class="jx" id="priser">
  <h2 data-fx="reveal">Priser</h2>
  <div class="jx-prices" data-fx="stagger">
    <article><h3>Lille</h3><p class="jx-amount">0.000 kr.</p><ul><li>Det første, der er med</li><li>Det andet</li></ul><a class="jx-btn line" href="#kontakt">Vælg Lille</a></article>
    <article class="top"><h3>Mellem</h3><p class="jx-amount">0.000 kr.</p><ul><li>Alt fra Lille</li><li>Det, de fleste mangler</li><li>En ting mere</li></ul><a class="jx-btn" href="#kontakt">Vælg Mellem</a></article>
    <article><h3>Stor</h3><p class="jx-amount">0.000 kr.</p><ul><li>Alt fra Mellem</li><li>Til de store opgaver</li></ul><a class="jx-btn line" href="#kontakt">Vælg Stor</a></article>
  </div>
  <p class="jx-note">Skriv, om priserne er med eller uden moms.</p>
</section>` },
  forloeb: { label: "Forløb", sub: "Trin på en tidslinje", html: `<section class="jx jx-two">
  <h2 data-fx="reveal">Sådan foregår det</h2>
  <ol class="jx-steps">
    <li data-fx="right"><h3>Du skriver til os</h3><p>Hvad sker der, når kunden henvender sig?</p></li>
    <li data-fx="right"><h3>Vi kommer forbi</h3><p>Hvad aftaler I, og hvornår kender kunden prisen?</p></li>
    <li data-fx="right"><h3>Opgaven bliver løst</h3><p>Hvordan afslutter I, og hvad får kunden bagefter?</p></li>
  </ol>
</section>` },
  tal: { label: "Tal", sub: "Tæller op, når de ses", html: `<section class="jx jx-nums">
  <div><b data-fx="count">00</b><span>år i branchen</span></div>
  <div><b data-fx="count">000</b><span>løste opgaver</span></div>
  <div><b data-fx="count">00 km</b><span>så langt kører vi</span></div>
</section>` },
  udtalelse: { label: "Kundens ord", sub: "Én stor udtalelse", html: `<section class="jx">
  <figure class="jx-quote" data-fx="blur"><blockquote>Skriv kundens egne ord her. Spørg om lov først.</blockquote><figcaption>Kundens navn, by</figcaption></figure>
</section>` },
  faq: { label: "Spørgsmål og svar", sub: "Folder ud", html: `<section class="jx jx-two" id="faq">
  <h2 data-fx="reveal">Det bliver vi tit spurgt om</h2>
  <div class="jx-faq">
    <details name="faq" open><summary>Hvad koster det?</summary><p>Skriv dit svar her.</p></details>
    <details name="faq"><summary>Hvor hurtigt kan I komme?</summary><p>Skriv dit svar her.</p></details>
    <details name="faq"><summary>Hvilke områder dækker I?</summary><p>Skriv dit svar her.</p></details>
  </div>
</section>` },
  opfordring: { label: "Opfordring", sub: "Stor farvet flade med knap", html: `<section class="jx jx-full">
  <div class="jx-call" data-fx="aurora"><h2 data-fx="words">Klar til at komme i gang?</h2><a class="jx-btn inv" href="tel:+4500000000" data-fx="magnetic">Ring til os</a></div>
</section>` },
  kontakt: { label: "Kontakt", sub: "Formular, der åbner en mail", html: `<section class="jx jx-two" id="kontakt">
  <div><h2 data-fx="reveal">Skriv til os</h2><p>Telefon: <a href="tel:+4500000000">00 00 00 00</a></p><p>Mail: <a href="mailto:din@mail.dk">din@mail.dk</a></p></div>
  <form class="jx-form" data-mail="din@mail.dk" onsubmit="event.preventDefault();var d=new FormData(this);location.href='mailto:'+this.dataset.mail+'?subject='+encodeURIComponent('Henvendelse fra hjemmesiden')+'&amp;body='+encodeURIComponent('Navn: '+d.get('navn')+'\\nKontakt: '+d.get('svar')+'\\n\\n'+d.get('besked'))">
    <label>Navn<input name="navn" autocomplete="name" required></label>
    <label>Telefon eller mail<input name="svar" required></label>
    <label>Besked<textarea name="besked" rows="4" required></textarea></label>
    <button class="jx-btn">Send besked</button>
  </form>
</section>` },
  aabent: { label: "Åbningstider", sub: "Tider og adresse", html: `<section class="jx jx-two">
  <div><h2 data-fx="reveal">Find os</h2><p>Gadenavn 00, 0000 By</p><a class="jx-btn line" href="https://www.google.com/maps/search/?api=1&amp;query=0000+By" target="_blank" rel="noopener">Vis på kort</a></div>
  <dl class="jx-hours"><div><dt>Mandag til torsdag</dt><dd>00.00–00.00</dd></div><div><dt>Fredag</dt><dd>00.00–00.00</dd></div><div><dt>Lørdag og søndag</dt><dd>Lukket</dd></div></dl>
</section>` },
  video: { label: "Video", sub: "Din egen videofil eller et link", html: `<section class="jx">
  <h2 data-fx="reveal">Se, hvordan vi arbejder</h2>
  <a class="jx-video" href="https://www.youtube.com/" target="_blank" rel="noopener" data-fx="zoom">${box(200, "Billede fra videoen")}<b>Afspil video</b></a>
</section>` },
};

/** Variabler, der peger på sidens egne farver (rolle → sidens variabel), så sektionerne ligner resten. */
export function sectionsCss(files) {
  const by = {}; for (const [k, v] of cssVars(files)) { const r = roleOf(k, v); if (r && !by[r]) by[r] = k; }
  const v = (role, fb) => `var(--jx-${role === "radius" ? "r" : role}, ${by[role] ? `var(${by[role]}, ${fb})` : fb})`;
  return `/* Færdige sektioner fra Jarvis. Farverne kommer fra siden selv eller fra tema.css. */
.jx { --b: ${v("brand", "#1f4fd1")}; --i: ${v("ink", "#14181f")}; --m: ${v("muted", "#56606e")}; --l: ${v("line", "#dfe3ea")}; --s: ${v("soft", "#eef1f6")}; --hot: ${v("hot", "#ffb547")}; --rr: ${v("radius", "18px")};
  width: min(1120px, 100% - 40px); margin: 0 auto; padding: clamp(56px, 9vw, 120px) 0; box-sizing: border-box; color: var(--i); text-align: left; }
.jx *, .jx *::before { box-sizing: border-box; } .jx h2 { font-size: clamp(30px, 4.6vw, 54px); line-height: 1.06; letter-spacing: -.02em; margin: 0 0 clamp(24px, 4vw, 48px); max-width: 18ch; text-wrap: balance; } .jx h1 { font-size: clamp(38px, 6.4vw, 80px); line-height: 1.02; letter-spacing: -.03em; margin: 0 0 24px; text-wrap: balance; } .jx h3 { font-size: 22px; line-height: 1.2; margin: 0; } .jx p { margin: 0; }
.jx a:not(.jx-btn) { color: inherit; } .jx :focus-visible { outline: 3px solid var(--hot); outline-offset: 3px; }
.jx-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 50px; padding: 0 24px; border-radius: 999px; border: 2px solid var(--b); background: var(--b); color: #fff; font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; transition: filter .2s; } .jx-btn:hover { filter: brightness(1.12); } .jx-btn.line { background: none; color: inherit; border-color: var(--l); } .jx-btn.inv { background: #fff; border-color: #fff; color: #14181f; }
.jx-img { display: grid; place-items: center; aspect-ratio: 4 / 3; border-radius: var(--rr); background: linear-gradient(140deg, hsl(var(--h) 38% 62%), hsl(calc(var(--h) + 40) 42% 38%)); color: #fff; } .jx img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: var(--rr); display: block; } .jx-img span { background: rgba(0,0,0,.55); padding: 6px 12px; border-radius: 999px; font-size: 14px; }
.jx-full { width: 100%; } .jx-full > h2 { margin-inline: max(20px, calc((100% - 1120px) / 2)); max-width: none; } .jx-two { display: grid; grid-template-columns: 1fr 1.25fr; gap: clamp(28px, 6vw, 80px); } .jx-two > div:first-child { display: grid; gap: 14px; align-content: start; justify-items: start; } .jx-two > div:first-child h2 { margin-bottom: 8px; }
.jx-cells { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; } .jx-cells article { background: var(--s); border-radius: var(--rr); padding: 26px; display: grid; gap: 8px; align-content: end; min-height: 190px; } .jx-cells .big { grid-column: span 2; grid-row: span 2; background: var(--b); color: #fff; } .jx-cells .big h3 { font-size: clamp(28px, 3.4vw, 42px); } .jx-cells .wide { grid-column: span 2; }
.jx-ba { --x: 50%; position: relative; border-radius: var(--rr); overflow: hidden; } .jx-ba > .jx-img, .jx-ba > img { aspect-ratio: 16 / 9; border-radius: 0; } .jx-ba > .jx-img span { margin-right: 50%; } .jx-ba > :nth-child(2) { position: absolute; inset: 0; clip-path: inset(0 0 0 var(--x)); } .jx-ba > .jx-img:nth-child(2) span { margin: 0 0 0 50%; }
.jx-ba::after { content: ""; position: absolute; inset: 0 auto 0 var(--x); width: 4px; margin-left: -2px; background: #fff; pointer-events: none; } .jx-ba input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: ew-resize; touch-action: pan-y; } .jx-ba:focus-within { outline: 3px solid var(--hot); }
.jx-strip { display: flex; gap: 16px; overflow-x: auto; scroll-snap-type: x mandatory; padding: 0 max(20px, calc((100% - 1120px) / 2)) 16px; } .jx-strip figure { flex: 0 0 min(440px, 80vw); margin: 0; scroll-snap-align: center; } .jx-strip figcaption { padding: 10px 2px; color: var(--m); }
.jx-prices { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; align-items: end; } .jx-prices article { border: 1px solid var(--l); border-radius: var(--rr); padding: 28px; display: grid; gap: 18px; } .jx-prices .top { background: var(--b); color: #fff; border-color: var(--b); padding-block: 48px; } .jx-prices .top .jx-btn { background: #fff; border-color: #fff; color: #14181f; } .jx-amount { font-size: 34px; font-weight: 700; font-variant-numeric: tabular-nums; } .jx-prices ul { margin: 0; padding-left: 20px; display: grid; gap: 6px; } .jx .jx-note { color: var(--m); margin-top: 18px; }
.jx-steps { list-style: none; margin: 0; padding: 0; } .jx-steps li { position: relative; padding: 0 0 44px 40px; display: grid; gap: 8px; } .jx-steps li::before { content: ""; position: absolute; left: 0; top: 6px; width: 16px; height: 16px; border-radius: 50%; background: var(--b); } .jx-steps li:not(:last-child)::after { content: ""; position: absolute; left: 7px; top: 30px; bottom: 2px; width: 2px; background: var(--l); } .jx-steps p { color: var(--m); }
.jx-nums { display: flex; flex-wrap: wrap; gap: 32px clamp(40px, 9vw, 120px); } .jx-nums div { display: grid; } .jx-nums b { font-size: clamp(48px, 8vw, 92px); line-height: 1; letter-spacing: -.03em; font-variant-numeric: tabular-nums; } .jx-nums span { color: var(--m); }
.jx-quote { margin: 0; } .jx-quote blockquote { margin: 0; font-size: clamp(28px, 4.8vw, 58px); line-height: 1.16; letter-spacing: -.02em; text-wrap: balance; } .jx-quote figcaption { margin-top: 24px; color: var(--m); }
.jx-faq details { border-bottom: 1px solid var(--l); } .jx-faq summary { cursor: pointer; padding: 20px 0; font-size: 20px; font-weight: 600; } .jx-faq p { padding: 0 0 22px; color: var(--m); max-width: 60ch; }
.jx-call { background: var(--b); color: #fff; padding: clamp(64px, 11vw, 150px) 20px; display: grid; justify-items: center; gap: 30px; text-align: center; --fx-a: var(--hot); } .jx-call h2 { margin: 0; font-size: clamp(38px, 7vw, 88px); max-width: 14ch; }
.jx-form { display: grid; gap: 16px; } .jx-form label { display: grid; gap: 6px; font-weight: 600; } .jx-form input, .jx-form textarea { width: 100%; min-height: 50px; padding: 12px 14px; border: 1px solid var(--l); border-radius: min(var(--rr), 14px); background: transparent; color: inherit; font: inherit; font-weight: 400; }
.jx-hours { margin: 0; } .jx-hours div { display: flex; justify-content: space-between; gap: 20px; padding: 16px 0; border-bottom: 1px solid var(--l); } .jx-hours dd { margin: 0; font-variant-numeric: tabular-nums; font-weight: 600; }
.jx-video { position: relative; display: block; } .jx-video .jx-img, .jx-video img { aspect-ratio: 16 / 9; } .jx-video b { position: absolute; left: 24px; bottom: 24px; background: #fff; color: #14181f; border-radius: 999px; padding: 14px 24px; }
.jx-hero { min-height: min(86svh, 820px); display: grid; align-items: center; padding: 60px max(20px, calc((100% - 1120px) / 2)); --fx-a: var(--b); --fx-b: var(--hot); } .jx-hero > div { display: grid; gap: 26px; justify-items: start; } .jx-hero h2 { margin: 0; font-size: clamp(46px, 9.6vw, 124px); line-height: .98; max-width: 11ch; } .jx-hero p { font-size: clamp(18px, 2.2vw, 24px); max-width: 38ch; }
.jx-story { display: grid; gap: 28px; } .jx-story article { position: sticky; top: calc(90px + var(--n, 0) * 18px); min-height: 52svh; border-radius: var(--rr); padding: clamp(26px, 5vw, 64px); background: var(--s); display: grid; align-content: end; gap: 14px; box-shadow: 0 -12px 40px rgba(0,0,0,.12); } .jx-story article:nth-child(2) { --n: 1; background: var(--b); color: #fff; } .jx-story article:nth-child(3) { --n: 2; background: var(--hot); color: #1f0f08; } .jx-story h3 { font-size: clamp(38px, 7vw, 84px); line-height: 1; letter-spacing: -.03em; } .jx-story p { font-size: clamp(18px, 2.2vw, 24px); max-width: 34ch; }
@supports (animation-timeline: view()) { @media (prefers-reduced-motion: no-preference) { .jx-story article:not(:last-child) { animation: jx-back linear both; animation-timeline: view(); animation-range: exit-crossing 0% exit-crossing 100%; } } } @keyframes jx-back { to { transform: scale(.92); filter: brightness(.7); } }
.jx-band { padding-block: 34px; border-block: 1px solid var(--l); font-size: clamp(34px, 6.4vw, 88px); font-weight: 700; letter-spacing: -.03em; white-space: nowrap; } .jx-band span:nth-child(even) { color: transparent; -webkit-text-stroke: 1.5px var(--i); }
.jx-team { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; } .jx-team figure { margin: 0; } .jx-team .jx-img, .jx-team img { aspect-ratio: 4 / 5; } .jx-team figcaption { display: grid; padding: 12px 2px; color: var(--m); } .jx-team b { color: var(--i); font-size: 19px; }
@media (max-width: 760px) { .jx-team { grid-template-columns: 1fr 1fr; } .jx-two, .jx-prices { grid-template-columns: 1fr; } .jx-cells { grid-template-columns: 1fr 1fr; } .jx-cells article { padding: 20px; min-height: 150px; } .jx-ba > .jx-img, .jx-ba > img { aspect-ratio: 4 / 5; } }
`;
}

/** Finder stedet: efter det valgte elements hele sektion, ellers sidst i indholdet (før bunden). */
export function insertPoint(html, off = null) {
  if (off != null) {
    let cur = Number(off);
    for (let i = 0; i < 60; i++) {
      const up = parentOf(html, cur); if (up == null) break;
      const p = elementAt(html, up); if (!p) break;
      if (p.name === "main" || p.name === "body") { const e = elementAt(html, cur); if (e && e.name !== "footer" && e.name !== "main") return e.end; break; }
      cur = up;
    }
  }
  const list = tags(html), at = (n, close) => list.filter((t) => t.name === n && t.close === close).at(-1);
  const main = at("main", true); if (main) return main.start;
  const foot = list.filter((t) => t.name === "footer" && !t.close).at(-1); if (foot) return foot.start;
  const script = list.find((t) => t.name === "script" && !t.close && html.slice(0, t.start).includes("<body")), body = at("body", true);
  return script?.start ?? body?.start ?? html.length;
}
/** Sætter en sektion ind på siden. Returnerer positionen for den nye sektion (eller null). */
export function insertSection(files, page, key, off = null) {
  const s = SECTIONS[key], h = files[page]; if (!s || h == null) return null;
  let code = s.html;
  for (const id of ["kontakt", "priser", "faq", "bestil", "booking", "beregner", "nyheder"]) if (new RegExp(`\\sid=["']${id}["']`).test(h)) code = code.replace(` id="${id}"`, "");
  const at = insertPoint(h, off), up = "../".repeat(page.split("/").length - 1);
  let out = h.slice(0, at).replace(/[ \t]*$/, "") + "\n"; const pos = out.length;
  out += code + "\n" + h.slice(at);
  let shift = 0;
  if (!/href=["'][^"']*sektioner\.css["']/i.test(out)) {
    const link = `  <link rel="stylesheet" href="${up}${SECTIONS_FILE}">\n`, i = out.search(/[ \t]*<link[^>]*tema\.css|<\/head>/i);
    if (i >= 0) { out = out.slice(0, i) + link + out.slice(i); shift = link.length; }
  }
  if (FUNK_SECTIONS[key]) {
    if (!/href=["'][^"']*funktioner\.css["']/i.test(out)) { const l = `  <link rel="stylesheet" href="${up}${FUNK_CSS}">\n`, m = /[ \t]*<link[^>]*sektioner\.css[^>]*>\n?/i.exec(out); if (m) { const e = m.index + m[0].length; out = out.slice(0, e) + l + out.slice(e); shift += l.length; } }
    if (s.funk && !/src=["'][^"']*funktioner\.js["']/i.test(out)) { const l = `  <script src="${up}${FUNK_JS}"></script>\n`, i = out.toLowerCase().lastIndexOf("</body>"); out = i >= 0 ? out.slice(0, i) + l + out.slice(i) : out + l; }
    files[FUNK_CSS] ??= FUNK_CSS_CODE; if (s.funk) files[FUNK_JS] ??= FUNK_JS_CODE;
  }
  files[page] = out;
  files[SECTIONS_FILE] ??= sectionsCss(files);
  return pos + shift;
}
