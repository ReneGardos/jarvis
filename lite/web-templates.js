// Webstudie – de avancerede skabeloner (animationer, 3D og mobilapp). fx.css/fx.js tilføjes automatisk af newProject.
// Rent indhold: tal, kunder og anmeldelser er tydelige pladsholdere, som brugeren selv udfylder – aldrig opdigtede udtalelser.
// (Enkelt-anførselstegn i skabelonernes imports: sw.test.js læser linjer, der starter med import … from "./…".)

const HEAD = (title, desc, css = "style.css") => `<!doctype html>
<html lang="da">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${title}</title>
  <meta name="description" content="${desc}">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${desc}">
  <meta property="og:type" content="website">
  <link rel="icon" href="icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="${css}">
</head>`;
const ICON = (c, bg, fg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${bg}"/><text x="32" y="45" font-family="system-ui,sans-serif" font-size="36" font-weight="700" text-anchor="middle" fill="${fg}">${c}</text></svg>\n`;

export const MORE_TEMPLATES = {
  premium: {
    name: "Premium med animationer", sub: "Eksklusiv firmaside, der bevæger sig", icon: "spark", fx: true,
    files: () => ({
      "index.html": `${HEAD("Nordhavn Studio – rum, der føles rigtige", "Vi tegner og indretter boliger og erhverv. Fra første skitse til færdigt rum.")}
<body data-fx-progress>
  <header class="top"><div class="wrap bar">
    <a class="logo" href="index.html">Nordhavn<span>.</span></a>
    <nav><a href="#ydelser">Ydelser</a><a href="#proces">Proces</a><a href="#kontakt">Kontakt</a></nav>
    <a class="btn small" href="#kontakt" data-fx="magnetic">Få et tilbud</a>
  </div></header>
  <main>
    <section class="hero" data-fx="aurora"><div class="wrap">
      <h1 data-fx="words">Rum, der føles rigtige</h1>
      <p class="lead" data-fx="blur">Vi tegner og indretter boliger og erhverv – fra første skitse, til du går ind ad døren.</p>
      <div class="cta" data-fx="reveal"><a class="btn" href="#kontakt">Book en snak</a><a class="link" href="#ydelser">Se, hvad vi laver</a></div>
    </div></section>
    <div class="band" data-fx="marquee"><b>Indretning</b><i></i><b>Lys</b><i></i><b>Materialer</b><i></i><b>Møbler</b><i></i><b>Farver</b><i></i></div>
    <section id="ydelser" class="wrap sec">
      <h2 data-fx="reveal">Tre måder, vi kan hjælpe på</h2>
      <div class="services" data-fx="stagger">
        <article data-fx="spot"><h3>Hele boligen</h3><p>Plan, materialer og møbler i én samlet løsning. Vi følger håndværkerne til dørs.</p></article>
        <article data-fx="spot"><h3>Ét rum</h3><p>Et køkken, et bad eller et kontor, tegnet og prissat, før du beslutter dig.</p></article>
        <article data-fx="spot"><h3>En time med os</h3><p>Tag billeder og mål med. Du går hjem med en konkret plan, du selv kan udføre.</p></article>
      </div>
    </section>
    <section id="proces" class="dark"><div class="wrap sec split">
      <div class="sticky"><h2 data-fx="reveal">Sådan foregår det</h2><p>Du kender prisen, før vi går i gang. Hvert trin kan stå alene.</p></div>
      <ol class="flow">
        <li data-fx="right"><h3>Vi mødes hos dig</h3><p>Vi måler op, lytter og tager billeder. Det tager en time.</p></li>
        <li data-fx="right"><h3>Du får en tegning</h3><p>Plan, farver og materialer, så du kan se rummet for dig.</p></li>
        <li data-fx="right"><h3>Vi bygger det</h3><p>Fast pris og én kontaktperson, til alt er på plads.</p></li>
      </ol>
    </div></section>
    <section id="kontakt" class="wrap sec contact">
      <div><h2 data-fx="reveal">Fortæl os om dit rum</h2><p>Skriv et par linjer, så ringer vi tilbage inden for to hverdage.</p></div>
      <form id="form" data-mail="din@mail.dk">
        <label>Navn<input name="navn" autocomplete="name" required></label>
        <label>Telefon eller mail<input name="svar" required></label>
        <label>Hvad drømmer du om?<textarea name="besked" rows="4" required></textarea></label>
        <button class="btn">Send besked</button>
        <p id="ok" role="status"></p>
      </form>
    </section>
  </main>
  <footer class="wrap foot"><span>© Nordhavn Studio</span><a href="mailto:din@mail.dk">din@mail.dk</a></footer>
  <script src="script.js"></script>
</body>
</html>
`,
      "style.css": `:root { --bg: #f7f5f0; --ink: #16201c; --muted: #5a6660; --brand: #14483a; --hot: #e2673f; --soft: #e9e2d0; --line: #ddd8cc; --fx-a: #f3b08f; --fx-b: #9fd3bd; --fx-c: #f3dfa2; --fx-bar: #e2673f; }
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 80px; }
body { margin: 0; font: 17px/1.65 "Avenir Next", Avenir, "Segoe UI", system-ui, sans-serif; color: var(--ink); background: var(--bg); overflow-x: clip; }
h1, h2, h3 { font-family: "Iowan Old Style", Palatino, Georgia, serif; font-weight: 500; line-height: 1.08; letter-spacing: -.02em; margin: 0; text-wrap: balance; }
h1 { font-size: clamp(48px, 11vw, 132px); } h2 { font-size: clamp(34px, 5vw, 60px); } h3 { font-size: 26px; }
p { margin: 0; } a { color: inherit; } :focus-visible { outline: 3px solid var(--hot); outline-offset: 3px; }
.wrap { width: min(1180px, 100% - 40px); margin-inline: auto; } .sec { padding: clamp(72px, 11vw, 150px) 0; }
.top { position: sticky; top: 0; z-index: 10; background: color-mix(in srgb, var(--bg) 82%, transparent); backdrop-filter: blur(14px); }
.bar { display: flex; align-items: center; gap: 28px; min-height: 68px; } .logo { font: 500 24px/1 "Iowan Old Style", Georgia, serif; text-decoration: none; margin-right: auto; } .logo span { color: var(--hot); }
nav { display: flex; gap: 24px; } nav a { text-decoration: none; padding: 10px 0; } nav a:hover { color: var(--hot); }
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 54px; padding: 0 28px; border: 0; border-radius: 999px; background: var(--brand); color: #fff; font: 600 17px/1 inherit; font-family: inherit; text-decoration: none; cursor: pointer; }
.btn:hover { background: var(--hot); color: #1f0f08; } .btn.small { min-height: 44px; padding: 0 20px; font-size: 15px; }
.hero { min-height: min(88vh, 860px); display: grid; align-items: center; padding: 60px 0; } .lead { font-size: clamp(19px, 2.3vw, 26px); max-width: 32ch; margin: 28px 0 36px; color: var(--muted); }
.cta { display: flex; flex-wrap: wrap; align-items: center; gap: 24px; } .link { padding: 12px 0; text-underline-offset: 6px; }
.band { border-block: 1px solid var(--line); padding: 26px 0; font: 500 clamp(28px, 4vw, 46px)/1.1 "Iowan Old Style", Georgia, serif; } .band i { width: 12px; height: 12px; border-radius: 50%; background: var(--hot); }
.services { display: grid; grid-template-columns: 1.4fr 1fr 1fr; gap: 18px; margin-top: 52px; } .services article { background: var(--brand); color: #fff; border-radius: 28px; padding: 34px; min-height: 300px; display: flex; flex-direction: column; justify-content: flex-end; gap: 12px; }
.services article:nth-child(2) { background: var(--hot); color: #1f0f08; } .services article:nth-child(3) { background: var(--soft); color: var(--ink); }
.dark { background: #10231d; color: #f2efe6; } .split { display: grid; grid-template-columns: 1fr 1.1fr; gap: 60px; } .sticky { position: sticky; top: 120px; align-self: start; display: grid; gap: 18px; } .sticky p, .flow p { color: #b9c7bf; }
.flow { list-style: none; margin: 0; padding: 0; } .flow li { padding: 42px 0; border-top: 1px solid #2c4a3f; display: grid; gap: 10px; }
.contact { display: grid; grid-template-columns: 1fr 1fr; gap: 60px; } .contact > div { display: grid; gap: 16px; align-content: start; } form { display: grid; gap: 18px; } label { display: grid; gap: 6px; font-weight: 600; }
input, textarea { width: 100%; font: inherit; min-height: 52px; padding: 12px 0; border: 0; border-bottom: 2px solid var(--line); background: none; color: inherit; border-radius: 0; } input:focus, textarea:focus { outline: 0; border-color: var(--hot); }
.foot { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 12px; padding: 32px 0 48px; border-top: 1px solid var(--line); color: var(--muted); }
@media (max-width: 800px) { nav { display: none; } .services, .split, .contact { grid-template-columns: 1fr; gap: 28px; } .services { gap: 14px; } .services article { min-height: 210px; } .sticky { position: static; } }
`,
      "script.js": `// Formularen åbner en færdig mail til adressen i data-mail. Skift den til din egen.
const form = document.getElementById("form");
form.addEventListener("submit", (e) => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(form));
  const body = "Navn: " + d.navn + "\\nKontakt: " + d.svar + "\\n\\n" + d.besked;
  location.href = "mailto:" + form.dataset.mail + "?subject=" + encodeURIComponent("Henvendelse fra hjemmesiden") + "&body=" + encodeURIComponent(body);
  document.getElementById("ok").textContent = "Din mail er klar – tryk send i dit mailprogram.";
});
`,
      "icon.svg": ICON("N", "#14483a", "#f7f5f0"),
    }),
  },
  tred: {
    name: "3D-side", sub: "Et 3D-objekt, du kan dreje (Three.js)", icon: "cube", fx: true,
    files: () => ({
      "index.html": `${HEAD("Form 01 – en lampe i ét stykke", "En lampe støbt i ét stykke. Drej den, skift farve og se den fra alle sider.")}
<body>
  <canvas id="scene" aria-label="3D-model af lampen. Træk for at dreje den."></canvas>
  <main>
    <header><b>Form 01</b><a href="#mer">Om lampen</a></header>
    <section class="intro"><h1 data-fx="words">Støbt i ét stykke</h1><p data-fx="blur">Træk i lampen for at dreje den.</p>
      <div class="colors" role="group" aria-label="Farve"><button data-c="#ff6a3d" aria-label="Koral" aria-pressed="true"></button><button data-c="#2f6bff" aria-label="Blå" aria-pressed="false"></button><button data-c="#e9e4d8" aria-label="Sand" aria-pressed="false"></button><button data-c="#1fa37a" aria-label="Grøn" aria-pressed="false"></button></div>
    </section>
    <section id="mer" class="more"><h2 data-fx="reveal">Lyset kommer indefra</h2><p data-fx="reveal">Skærmen er snoet, så lyset fordeler sig blødt uden at blænde. Skriv her, hvad der gør dit produkt særligt.</p>
      <dl data-fx="stagger"><div><dt>Højde</dt><dd>42 cm</dd></div><div><dt>Vægt</dt><dd>1,8 kg</dd></div><div><dt>Lyskilde</dt><dd>LED, 7 W</dd></div></dl></section>
  </main>
  <script type="module" src="main.js"></script>
</body>
</html>
`,
      "main.js": `import * as THREE from 'three';

const canvas = document.getElementById("scene");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50);

// Lampen: en snoet knude i glat plast
const mat = new THREE.MeshPhysicalMaterial({ color: "#ff6a3d", roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.2, emissive: "#ff6a3d", emissiveIntensity: 0.12 });
const lamp = new THREE.Mesh(new THREE.TorusKnotGeometry(1, 0.36, 260, 40, 2, 3), mat);
scene.add(lamp);
const key = new THREE.DirectionalLight("#ffffff", 3.2); key.position.set(3, 5, 4);
const rim = new THREE.DirectionalLight("#7ea2ff", 2.4); rim.position.set(-5, -1, -3);
scene.add(key, rim, new THREE.HemisphereLight("#ffffff", "#3a3f55", 1.1));

function size() {
  const w = innerWidth, h = innerHeight, wide = w > 800;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.position.set(0, 0, wide ? 8 : 10.5); camera.updateProjectionMatrix();
  lamp.position.set(wide ? 1.7 : 0, wide ? 0 : 0.9, 0);
}
addEventListener("resize", size); size();

// Træk for at dreje – med efterløb
let vx = 0, vy = 0.004, drag = null;
canvas.addEventListener("pointerdown", (e) => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener("pointermove", (e) => { if (!drag) return; vy = (e.clientX - drag[0]) * 0.006; vx = (e.clientY - drag[1]) * 0.006; drag = [e.clientX, e.clientY]; lamp.rotation.y += vy; lamp.rotation.x += vx; });
canvas.addEventListener("pointerup", () => { drag = null; });

const target = new THREE.Color(mat.color);
document.querySelectorAll("[data-c]").forEach((b) => {
  b.style.background = b.dataset.c;
  b.onclick = () => { target.set(b.dataset.c); document.querySelectorAll("[data-c]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); };
});

renderer.setAnimationLoop(() => {
  if (!drag && !calm) { lamp.rotation.y += vy; lamp.rotation.x += vx; vx *= 0.95; vy += (0.004 - vy) * 0.03; }
  mat.color.lerp(target, 0.08); mat.emissive.copy(mat.color);
  lamp.scale.setScalar(1 + Math.min(scrollY / innerHeight, 1) * 0.25);
  renderer.render(scene, camera);
});
`,
      "style.css": `* { box-sizing: border-box; } html { scroll-behavior: smooth; }
body { margin: 0; font: 18px/1.6 "Helvetica Neue", Helvetica, Arial, sans-serif; color: #f4f2ee; background: radial-gradient(120% 90% at 70% 20%, #39405c, #171a27 62%) fixed; }
#scene { position: fixed; inset: 0; width: 100%; height: 100%; touch-action: pan-y; cursor: grab; } #scene:active { cursor: grabbing; }
main { position: relative; pointer-events: none; } main a, main button { pointer-events: auto; }
header { display: flex; justify-content: space-between; padding: 22px clamp(20px, 5vw, 64px); } header a { color: inherit; padding: 8px 0; }
.intro { min-height: calc(100svh - 76px); display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 18px; padding: 0 clamp(20px, 5vw, 64px); }
h1 { font-size: clamp(52px, 9vw, 128px); line-height: .95; letter-spacing: -.045em; margin: 0; max-width: 7ch; font-weight: 700; } h2 { font-size: clamp(34px, 5vw, 64px); line-height: 1.02; letter-spacing: -.03em; margin: 0; } p { margin: 0; max-width: 42ch; color: #cfd2de; }
.colors { display: flex; gap: 12px; } .colors button { width: 44px; height: 44px; border-radius: 50%; border: 3px solid transparent; background-clip: padding-box; cursor: pointer; transition: transform .25s; } .colors button[aria-pressed="true"] { border-color: #fff; transform: scale(1.12); }
.more { min-height: 100svh; display: flex; flex-direction: column; justify-content: center; gap: 22px; padding: 80px clamp(20px, 5vw, 64px); max-width: 760px; }
dl { display: flex; flex-wrap: wrap; gap: 14px 48px; margin: 14px 0 0; } dt { color: #a7acbf; font-size: 15px; } dd { margin: 0; font-size: 26px; font-weight: 600; }
:focus-visible { outline: 3px solid #fff; outline-offset: 3px; }
@media (max-width: 800px) { .intro { justify-content: flex-end; padding-bottom: 48px; } }
`,
      "icon.svg": ICON("F", "#ff6a3d", "#171a27"),
    }),
  },
  mobilapp: {
    name: "Mobilapp", sub: "Faner, kort, mørk tilstand – kan installeres", icon: "grid", fx: true,
    files: () => ({
      "index.html": `${HEAD("Dagen – vaner og mål", "Hold styr på dine vaner. Virker uden net og gemmer på din telefon.", "app.css").replace("</head>", `  <meta name="theme-color" content="#f3f1fb" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#14121f" media="(prefers-color-scheme: dark)">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <link rel="manifest" href="manifest.webmanifest">
</head>`)}
<body>
  <main id="screen" aria-live="polite"></main>
  <nav class="tabs" aria-label="Menu"><button data-tab="idag">I dag</button><button data-tab="uge">Ugen</button><button data-tab="om">Vaner</button><span class="pill" aria-hidden="true"></span></nav>
  <script type="module" src="app.js"></script>
</body>
</html>
`,
      "app.js": `const KEY = "dagen.v1";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const today = () => iso(new Date());
let data = JSON.parse(localStorage.getItem(KEY) || "null") || { habits: ["Gå en tur", "Drik vand", "Læs 10 sider"], done: {} };
let tab = "idag";
const screen = document.getElementById("screen"), nav = document.querySelector(".tabs");
const save = () => localStorage.setItem(KEY, JSON.stringify(data));
const doneOn = (d) => (data.done[d] || []).filter((h) => data.habits.includes(h));

const views = {
  idag() {
    const d = doneOn(today()), pct = data.habits.length ? d.length / data.habits.length : 0;
    return \`<h1>\${new Date().toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" })}</h1>
      <div class="ring" style="--p:\${pct}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52"/><circle class="v" cx="60" cy="60" r="52" pathLength="1"/></svg><b>\${d.length} af \${data.habits.length}</b></div>
      <ul class="list">\${data.habits.map((h, i) => \`<li style="--i:\${i}"><button class="habit" data-h="\${i}" aria-pressed="\${d.includes(h)}"><i aria-hidden="true"></i>\${esc(h)}</button></li>\`).join("") || "<li>Tilføj din første vane under Vaner.</li>"}</ul>\`;
  },
  uge() {
    const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return d; });
    return \`<h1>De sidste syv dage</h1><div class="bars">\${days.map((d, i) => { const n = doneOn(iso(d)).length; return \`<div style="--h:\${data.habits.length ? n / data.habits.length : 0};--i:\${i}"><b>\${n}</b><span></span><small>\${d.toLocaleDateString("da-DK", { weekday: "short" })}</small></div>\`; }).join("")}</div>\`;
  },
  om() {
    return \`<h1>Dine vaner</h1><form id="add"><input name="h" aria-label="Ny vane" placeholder="Ny vane" required maxlength="40"><button>Tilføj</button></form>
      <ul class="list">\${data.habits.map((h, i) => \`<li style="--i:\${i}" class="row"><span>\${esc(h)}</span><button class="del" data-del="\${i}">Fjern</button></li>\`).join("")}</ul>\`;
  },
};
function draw() {
  const i = ["idag", "uge", "om"].indexOf(tab);
  nav.style.setProperty("--at", i);
  nav.querySelectorAll("button").forEach((b) => b.setAttribute("aria-current", b.dataset.tab === tab ? "page" : "false"));
  screen.innerHTML = views[tab]();
}
/** Blød overgang mellem faner i browsere, der kan det. */
const go = (t) => { tab = t; document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches ? document.startViewTransition(draw) : draw(); };

nav.addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) go(b.dataset.tab); });
screen.addEventListener("click", (e) => {
  const h = e.target.closest("[data-h]"), del = e.target.closest("[data-del]");
  if (h) {
    const name = data.habits[+h.dataset.h], list = new Set(data.done[today()] || []);
    list.has(name) ? list.delete(name) : list.add(name);
    data.done[today()] = [...list]; save();
    h.setAttribute("aria-pressed", String(list.has(name)));
    const n = doneOn(today()).length, ring = screen.querySelector(".ring");
    ring.style.setProperty("--p", n / data.habits.length); ring.querySelector("b").textContent = n + " af " + data.habits.length;
    navigator.vibrate?.(12);
  }
  if (del) { data.habits.splice(+del.dataset.del, 1); save(); draw(); }
});
screen.addEventListener("submit", (e) => {
  e.preventDefault();
  const v = new FormData(e.target).get("h").trim();
  if (v && !data.habits.includes(v)) { data.habits.push(v); save(); }
  draw();
});
draw();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
`,
      "app.css": `:root { color-scheme: light dark; --bg: #f3f1fb; --card: #fff; --ink: #1c1830; --muted: #655f7d; --brand: #5b3df5; --track: #e0dbf5; }
@media (prefers-color-scheme: dark) { :root { --bg: #14121f; --card: #211d33; --ink: #f1eefc; --muted: #a9a2c4; --brand: #9b86ff; --track: #322c4d; } }
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
body { margin: 0; font: 17px/1.5 ui-rounded, "SF Pro Rounded", system-ui, sans-serif; background: var(--bg); color: var(--ink); }
main { max-width: 560px; margin: 0 auto; padding: calc(28px + env(safe-area-inset-top)) 20px calc(120px + env(safe-area-inset-bottom)); }
h1 { font-size: 30px; line-height: 1.15; margin: 0 0 24px; } h1::first-letter { text-transform: uppercase; }
.ring { position: relative; width: 210px; margin: 0 auto 28px; display: grid; place-items: center; } .ring svg { width: 100%; transform: rotate(-90deg); } .ring b { position: absolute; font-size: 26px; }
circle { fill: none; stroke: var(--track); stroke-width: 12; } .v { stroke: var(--brand); stroke-linecap: round; stroke-dasharray: 1; stroke-dashoffset: calc(1 - var(--p)); opacity: min(1, var(--p) * 100); transition: stroke-dashoffset .7s cubic-bezier(.3,1.4,.5,1); }
.list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; } .list li { animation: in .5s cubic-bezier(.16,1,.3,1) backwards; animation-delay: calc(var(--i, 0) * 60ms); } @keyframes in { from { opacity: 0; transform: translateY(16px); } }
.habit, .row { width: 100%; display: flex; align-items: center; gap: 14px; min-height: 64px; padding: 0 18px; border: 0; border-radius: 20px; background: var(--card); color: inherit; font: inherit; text-align: left; } .habit { cursor: pointer; transition: transform .15s; } .habit:active { transform: scale(.97); }
.habit i { width: 28px; height: 28px; border-radius: 10px; border: 2px solid var(--track); flex: none; display: grid; place-items: center; transition: background .2s, border-color .2s; } .habit i::after { content: ""; width: 12px; height: 7px; border: solid var(--card); border-width: 0 0 3px 3px; transform: rotate(-45deg) scale(0); transition: transform .35s cubic-bezier(.3,1.8,.5,1); margin-top: -4px; }
.habit[aria-pressed="true"] { color: var(--muted); } .habit[aria-pressed="true"] i { background: var(--brand); border-color: var(--brand); } .habit[aria-pressed="true"] i::after { transform: rotate(-45deg) scale(1); }
.bars { display: grid; grid-template-columns: repeat(7, 1fr); gap: 8px; text-align: center; background: var(--card); border-radius: 24px; padding: 20px 14px; } .bars span { display: block; height: 180px; border-radius: 12px; background: linear-gradient(var(--brand), var(--brand)) bottom / 100% calc(var(--h) * 100%) no-repeat var(--track); margin: 8px 0; } .bars small { color: var(--muted); }
form { display: flex; gap: 10px; margin-bottom: 18px; } input { flex: 1; min-width: 0; min-height: 54px; border: 2px solid var(--track); border-radius: 18px; background: var(--card); color: inherit; padding: 0 16px; font: inherit; } form button { border: 0; border-radius: 18px; padding: 0 22px; background: var(--brand); color: var(--bg); font: 700 17px/1 inherit; font-family: inherit; }
.row span { flex: 1; } .del { min-height: 44px; border: 0; background: none; color: var(--muted); font: inherit; }
.tabs { position: fixed; left: 50%; bottom: calc(18px + env(safe-area-inset-bottom)); translate: -50% 0; width: min(380px, 100% - 40px); display: grid; grid-template-columns: repeat(3, 1fr); padding: 6px; border-radius: 26px; background: var(--card); box-shadow: 0 14px 40px rgba(28,24,48,.2); isolation: isolate; view-transition-name: tabs; }
.tabs button { min-height: 50px; border: 0; background: none; color: var(--muted); font: 600 16px/1 inherit; font-family: inherit; transition: color .25s; } .tabs button[aria-current="page"] { color: var(--bg); } .pill { position: absolute; z-index: -1; inset: 6px auto 6px 6px; width: calc((100% - 12px) / 3); border-radius: 20px; background: var(--brand); transform: translateX(calc(var(--at, 0) * 100%)); transition: transform .45s cubic-bezier(.3,1.35,.5,1); }
:focus-visible { outline: 3px solid var(--brand); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { *, *::after { animation: none !important; transition: none !important; } }
`,
      "manifest.webmanifest": `{
  "name": "Dagen – vaner og mål",
  "short_name": "Dagen",
  "start_url": "./",
  "display": "standalone",
  "background_color": "#f3f1fb",
  "theme_color": "#5b3df5",
  "icons": [{ "src": "icon.svg", "sizes": "any", "type": "image/svg+xml" }]
}
`,
      "icon.svg": ICON("D", "#5b3df5", "#ffffff"),
      "sw.js": `const CACHE = "dagen-v1";
const FILES = ["./", "index.html", "app.js", "app.css", "manifest.webmanifest", "icon.svg"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x))))));
// Nettet først, så en ny udgave ses med det samme; uden net bruges den gemte
self.addEventListener("fetch", (e) => { if (e.request.method === "GET") e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request))); });
`,
    }),
  },
};
