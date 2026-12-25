// Webstudie – animationsbibliotek (ren tekst + rene funktioner, ingen DOM). Projektet får to almindelige filer, fx.css og fx.js,
// og animationer sættes på et element med data-fx="…". Virker uden AI, uden npm og på GitHub Pages.
// Respekterer "reducér bevægelse", og siden er fuldt synlig, hvis JavaScript er slået fra.

/** Effekterne brugeren kan vælge. group: ind | hover | liv | baggrund */
export const EFFECTS = [
  { id: "reveal", label: "Glid op", group: "ind" }, { id: "left", label: "Fra venstre", group: "ind" }, { id: "right", label: "Fra højre", group: "ind" },
  { id: "zoom", label: "Zoom ind", group: "ind" }, { id: "blur", label: "Skarp ind", group: "ind" }, { id: "wipe", label: "Afslør", group: "ind" },
  { id: "stagger", label: "En ad gangen", group: "ind" }, { id: "words", label: "Ord for ord", group: "ind" },
  { id: "tilt", label: "3D-vip", group: "hover" }, { id: "magnetic", label: "Magnet", group: "hover" }, { id: "spot", label: "Lyskegle", group: "hover" }, { id: "lift", label: "Løft", group: "hover" },
  { id: "count", label: "Tæl op", group: "liv" }, { id: "typing", label: "Skrivemaskine", group: "liv" }, { id: "marquee", label: "Rullebånd", group: "liv" },
  { id: "float", label: "Svæv", group: "liv" }, { id: "shine", label: "Skinnende tekst", group: "liv" }, { id: "parallax", label: "Dybde", group: "liv" },
  { id: "aurora", label: "Nordlys", group: "baggrund" }, { id: "particles", label: "Partikler", group: "baggrund" }, { id: "grid", label: "Lysende net", group: "baggrund" },
];
export const FX_GROUPS = { ind: "Kommer ind", hover: "Når man peger", liv: "Bevæger sig", baggrund: "Baggrund" };
export const FX_FILES = ["fx.css", "fx.js"];
const IDS = new Set(EFFECTS.map((e) => e.id));
/** Kun én effekt pr. gruppe – to indgange på samme element ville slås om det samme. */
const groupOf = (id) => EFFECTS.find((e) => e.id === id)?.group;

export const FX_CSS = `/* Animationer (lavet af Jarvis). Brug: <h1 data-fx="words">, <div data-fx="reveal tilt">. */
.fx-on, .fx-on body { overflow-x: clip; }
.fx-on [data-fx~="reveal"]:not(.fx-in) { opacity: 0; transform: translateY(34px); }
.fx-on [data-fx~="left"]:not(.fx-in) { opacity: 0; transform: translateX(-48px); }
.fx-on [data-fx~="right"]:not(.fx-in) { opacity: 0; transform: translateX(48px); }
.fx-on [data-fx~="zoom"]:not(.fx-in) { opacity: 0; transform: scale(.88); }
.fx-on [data-fx~="blur"]:not(.fx-in) { opacity: 0; filter: blur(14px); }
.fx-on [data-fx~="wipe"]:not(.fx-in) { clip-path: inset(0 100% 0 0); }
.fx-on [data-fx~="stagger"] > .fx-item:not(.fx-in) { opacity: 0; transform: translateY(28px); }
.fx-move { transition: opacity calc(.8s * var(--fx-t, 1)) cubic-bezier(.16,1,.3,1), transform calc(.9s * var(--fx-t, 1)) cubic-bezier(.16,1,.3,1), filter calc(.8s * var(--fx-t, 1)) ease, clip-path calc(1s * var(--fx-t, 1)) cubic-bezier(.7,0,.2,1); transition-delay: calc(var(--fx-d, 0ms) + var(--fx-wait, 0ms)); }
.fx-w { display: inline-block; overflow: hidden; vertical-align: bottom; padding-bottom: .12em; margin-bottom: -.12em; }
.fx-w > span { display: inline-block; transition: transform calc(.9s * var(--fx-t, 1)) cubic-bezier(.16,1,.3,1); transition-delay: calc(var(--fx-d, 0ms) + var(--fx-wait, 0ms)); }
.fx-on [data-fx~="words"]:not(.fx-in) .fx-w > span { transform: translateY(110%); }
[data-fx~="lift"] { transition: transform .3s cubic-bezier(.16,1,.3,1), box-shadow .3s; }
[data-fx~="lift"]:hover { transform: translateY(-6px); box-shadow: 0 22px 48px rgba(0,0,0,.18); }
.fx-tilt { transition: transform .25s ease-out; will-change: transform; }
[data-fx~="spot"] { position: relative; }
[data-fx~="spot"]::after { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; opacity: 0; transition: opacity .3s;
  background: radial-gradient(260px circle at var(--fx-x, 50%) var(--fx-y, 50%), rgba(255,255,255,.22), transparent 70%); }
[data-fx~="spot"]:hover::after { opacity: 1; }
[data-fx~="float"] { animation: fx-float 6s ease-in-out infinite; }
@keyframes fx-float { 50% { transform: translateY(-14px); } }
[data-fx~="shine"] { background: linear-gradient(100deg, currentColor 30%, var(--fx-shine, #f5c451) 48%, currentColor 66%) 0 0 / 250% 100%; -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; animation: fx-shine 5s linear infinite; }
@keyframes fx-shine { from { background-position: 120% 0; } to { background-position: -120% 0; } }
[data-fx~="marquee"] { overflow: hidden; -webkit-mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent); mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent); }
.fx-track { display: flex; width: max-content; animation: fx-marquee var(--fx-speed, 28s) linear infinite; }
.fx-track > div { display: flex; align-items: center; gap: var(--fx-gap, 48px); padding-right: var(--fx-gap, 48px); flex: none; }
[data-fx~="marquee"]:hover .fx-track { animation-play-state: paused; }
@keyframes fx-marquee { to { transform: translateX(-50%); } }
.fx-caret::after { content: "|"; margin-left: .05em; animation: fx-blink 1s steps(1) infinite; }
@keyframes fx-blink { 50% { opacity: 0; } }
[data-fx~="aurora"], [data-fx~="particles"], [data-fx~="grid"] { position: relative; isolation: isolate; overflow: hidden; }
[data-fx~="aurora"]::before { content: ""; position: absolute; inset: -30%; z-index: -1; pointer-events: none; filter: blur(60px); opacity: .55; animation: fx-aurora 18s ease-in-out infinite alternate;
  background: radial-gradient(38% 44% at 26% 32%, var(--fx-a, #6d5efc), transparent), radial-gradient(34% 42% at 74% 28%, var(--fx-b, #17c3b2), transparent), radial-gradient(42% 40% at 52% 78%, var(--fx-c, #f5a524), transparent); }
@keyframes fx-aurora { 50% { transform: translate(5%, -4%) rotate(12deg) scale(1.08); } to { transform: translate(-5%, 4%) rotate(-10deg); } }
[data-fx~="grid"]::before { content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none; opacity: .5; background: linear-gradient(currentColor 1px, transparent 1px) 0 0 / 56px 56px, linear-gradient(90deg, currentColor 1px, transparent 1px) 0 0 / 56px 56px;
  -webkit-mask-image: radial-gradient(260px circle at var(--fx-x, 50%) var(--fx-y, 30%), #000, transparent); mask-image: radial-gradient(260px circle at var(--fx-x, 50%) var(--fx-y, 30%), #000, transparent); }
.fx-canvas { position: absolute; inset: 0; width: 100%; height: 100%; z-index: -1; pointer-events: none; }
.fx-progress { position: fixed; top: 0; left: 0; right: 0; height: 3px; z-index: 9999; transform-origin: 0 0; transform: scaleX(0); background: var(--fx-bar, linear-gradient(90deg, #6d5efc, #17c3b2)); }
@media (prefers-reduced-motion: reduce) {
  [data-fx], [data-fx] *, [data-fx]::before, .fx-track { animation: none !important; transition: none !important; }
}
`;

export const FX_JS = `/* Animationer (lavet af Jarvis). Sæt data-fx på et element – se fx.css. <body data-fx-progress> giver en læselinje øverst. */
(function () {
  var root = document.documentElement;
  var calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var ENTER = ["reveal", "left", "right", "zoom", "blur", "wipe", "words", "stagger"];
  var io = null, done = new WeakSet();
  function has(el, name) { return (" " + el.getAttribute("data-fx") + " ").indexOf(" " + name + " ") >= 0; }

  function show(el) {
    if (has(el, "stagger")) Array.prototype.forEach.call(el.children, function (c, i) { c.style.setProperty("--fx-d", Math.min(i, 12) * 90 + "ms"); c.classList.add("fx-in"); });
    el.classList.add("fx-in");
    if (has(el, "count")) count(el);
    if (has(el, "typing")) type(el);
  }
  function words(el) {
    var i = 0;
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (n) {
        if (n.nodeType === 1 && !n.classList.contains("fx-w")) return walk(n);
        if (n.nodeType !== 3 || !n.textContent.trim()) return;
        var f = document.createDocumentFragment();
        n.textContent.split(/(\\s+)/).forEach(function (t) {
          if (!t.trim()) return f.appendChild(document.createTextNode(t));
          var o = document.createElement("span"), s = document.createElement("span");
          o.className = "fx-w"; s.textContent = t; s.style.setProperty("--fx-d", i++ * 55 + "ms"); o.appendChild(s); f.appendChild(o);
        });
        n.replaceWith(f);
      });
    })(el);
  }
  function count(el) {
    var full = el.textContent, m = full.match(/\\d[\\d.]*(?:,\\d+)?/); if (!m) return;
    var dec = (m[0].split(",")[1] || "").length, to = parseFloat(m[0].replace(/\\./g, "").replace(",", ".")), t0 = performance.now();
    var dots = /\\.\\d{3}/.test(m[0]);
    (function step(t) {
      var p = Math.min(1, (t - t0) / 1600), v = to * (1 - Math.pow(1 - p, 4));
      el.textContent = p === 1 ? full : full.replace(m[0], v.toLocaleString("da-DK", { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: dots }));
      if (p < 1) requestAnimationFrame(step);
    })(t0);
  }
  function type(el) {
    var full = el.textContent, i = 0; el.setAttribute("aria-label", full); el.style.minHeight = el.offsetHeight + "px"; el.textContent = ""; el.classList.add("fx-caret");
    (function tick() { el.textContent = full.slice(0, ++i); if (i < full.length) setTimeout(tick, 38); else setTimeout(function () { el.classList.remove("fx-caret"); }, 1600); })();
  }
  function marquee(el) {
    var a = document.createElement("div"), t = document.createElement("div"); t.className = "fx-track";
    while (el.firstChild) a.appendChild(el.firstChild);
    t.appendChild(a); el.appendChild(t);
    if (calm) return;
    var base = a.innerHTML, n = 0; while (a.offsetWidth && a.offsetWidth < el.offsetWidth && n++ < 8) a.insertAdjacentHTML("beforeend", base);
    var b = a.cloneNode(true); b.setAttribute("aria-hidden", "true"); t.appendChild(b);
  }
  function pointer(el, fn, leave) {
    el.addEventListener("pointermove", function (e) { var r = el.getBoundingClientRect(); fn(e.clientX - r.left, e.clientY - r.top, r, e); });
    if (leave) el.addEventListener("pointerleave", leave);
  }
  function particles(el) {
    var c = document.createElement("canvas"), x = c.getContext("2d"), pts = [], W, H, on = true; c.className = "fx-canvas"; c.setAttribute("aria-hidden", "true"); el.prepend(c);
    function size() { var d = Math.min(2, devicePixelRatio || 1); W = el.clientWidth; H = el.clientHeight; c.width = W * d; c.height = H * d; x.setTransform(d, 0, 0, d, 0, 0);
      pts = Array.from({ length: Math.min(90, Math.round(W * H / 11000)) }, function () { return { x: Math.random() * W, y: Math.random() * H, a: (Math.random() - .5) * .35, b: (Math.random() - .5) * .35 }; }); }
    function draw() {
      x.clearRect(0, 0, W, H); x.fillStyle = x.strokeStyle = getComputedStyle(el).color;
      pts.forEach(function (p, i) {
        p.x = (p.x + p.a + W) % W; p.y = (p.y + p.b + H) % H; x.globalAlpha = .55; x.beginPath(); x.arc(p.x, p.y, 1.6, 0, 7); x.fill();
        for (var j = i + 1; j < pts.length; j++) { var q = pts[j], d = Math.hypot(p.x - q.x, p.y - q.y); if (d < 110) { x.globalAlpha = (1 - d / 110) * .28; x.beginPath(); x.moveTo(p.x, p.y); x.lineTo(q.x, q.y); x.stroke(); } }
      });
      if (on && !calm) requestAnimationFrame(draw);
    }
    size(); draw(); addEventListener("resize", size);
    new IntersectionObserver(function (es) { var v = es[0].isIntersecting; if (v && !on) { on = true; draw(); } else if (!v) on = false; }).observe(el);
  }
  function setup(el) {
    if (done.has(el)) return; done.add(el);
    if (has(el, "marquee")) marquee(el);
    if (has(el, "particles")) particles(el);
    if (has(el, "spot") || has(el, "grid")) pointer(el, function (px, py) { el.style.setProperty("--fx-x", px + "px"); el.style.setProperty("--fx-y", py + "px"); });
    if (calm) { el.classList.add("fx-in"); return; }
    if (has(el, "words")) words(el);
    if (has(el, "stagger")) Array.prototype.forEach.call(el.children, function (c) { c.classList.add("fx-item"); });
    var enter = ENTER.some(function (n) { return has(el, n); });
    if (enter || has(el, "count") || has(el, "typing")) {
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        if (has(el, "stagger")) Array.prototype.forEach.call(el.children, function (c) { c.classList.add("fx-move"); });
        if (enter) el.classList.add("fx-move");
        io.observe(el);
      }); });
    }
    if (has(el, "tilt") && matchMedia("(hover: hover)").matches) {
      pointer(el, function (px, py, r) { el.classList.add("fx-tilt"); el.style.transform = "perspective(900px) rotateX(" + (-(py / r.height - .5) * 12).toFixed(2) + "deg) rotateY(" + ((px / r.width - .5) * 14).toFixed(2) + "deg) scale(1.02)"; }, function () { el.style.transform = ""; });
    }
    if (has(el, "magnetic") && matchMedia("(hover: hover)").matches) {
      pointer(el, function (px, py, r) { el.style.transform = "translate(" + ((px - r.width / 2) * .28).toFixed(1) + "px," + ((py - r.height / 2) * .38).toFixed(1) + "px)"; }, function () { el.style.transition = "transform .5s cubic-bezier(.16,1.6,.3,1)"; el.style.transform = ""; });
    }
  }
  function scan(n) { if (n.nodeType !== 1) return; if (n.hasAttribute("data-fx")) setup(n); Array.prototype.forEach.call(n.querySelectorAll("[data-fx]"), setup); }
  function scroll() {
    var y = scrollY;
    if (!calm) Array.prototype.forEach.call(document.querySelectorAll('[data-fx~="parallax"]'), function (el) {
      var r = el.parentElement.getBoundingClientRect(); el.style.translate = "0 " + ((r.top + r.height / 2 - innerHeight / 2) * -.12).toFixed(1) + "px";
    });
    if (bar) bar.style.transform = "scaleX(" + y / Math.max(1, root.scrollHeight - innerHeight) + ")";
  }
  var bar = null, wait = false;
  function start() {
    if (!("IntersectionObserver" in window)) return;
    if (!calm) root.classList.add("fx-on");
    io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); show(e.target); } }); }, { threshold: .12, rootMargin: "0px 0px -6% 0px" });
    if (document.body.hasAttribute("data-fx-progress")) { bar = document.createElement("div"); bar.className = "fx-progress"; bar.setAttribute("aria-hidden", "true"); document.body.appendChild(bar); }
    scan(document.body);
    new MutationObserver(function (ms) { ms.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, scan); }); }).observe(document.body, { childList: true, subtree: true });
    addEventListener("scroll", function () { if (!wait) { wait = true; requestAnimationFrame(function () { wait = false; scroll(); }); } }, { passive: true });
    scroll();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
`;

/** Vejledning til AI-udvikleren (kort – den koster tokens i hvert kald). */
export const FX_GUIDE = `Animationer: sæt data-fx på elementer; fx.css/fx.js tilføjes automatisk (skriv dem ALDRIG selv). Værdier: ${EFFECTS.map((e) => e.id).join(", ")}.
Eksempel: <h1 data-fx="words">, <div class="grid" data-fx="stagger">, <a class="btn" data-fx="magnetic">, <b data-fx="count">1.250</b>, <section class="hero" data-fx="aurora">. Brug dem med smag – højst én indgang pr. element.`;

export const cleanFx = (v) => [...new Set(String(v || "").split(/\s+/).filter((x) => IDS.has(x)))];
/** Slår en effekt til/fra. En ny effekt afløser en anden i samme gruppe. */
export function toggleFx(value, id) {
  const cur = cleanFx(value);
  if (!IDS.has(id)) return cur.join(" ");
  if (cur.includes(id)) return cur.filter((x) => x !== id).join(" ");
  return [...cur.filter((x) => groupOf(x) !== groupOf(id)), id].join(" ");
}

/** Sørger for, at alle sider med data-fx har biblioteket (relative stier fra undermapper). Ændrer files; returnerer ændrede stier. */
export function ensureFx(files) {
  const changed = [];
  const uses = Object.keys(files).filter((p) => !FX_FILES.includes(p) && /\.(html?|jsx?|tsx?|mjs)$/i.test(p) && /data-fx(-progress)?\b/.test(files[p]));
  if (!uses.length) return changed;
  const code = uses.some((p) => !/\.html?$/i.test(p));
  for (const p of Object.keys(files).filter((k) => /\.html?$/i.test(k) && (uses.includes(k) || code))) {
    let h = files[p]; const up = "../".repeat(p.split("/").length - 1);
    if (!/href=["'][^"']*fx\.css["']/i.test(h)) {
      const link = `<link rel="stylesheet" href="${up}fx.css">`;
      h = /<\/head>/i.test(h) ? h.replace(/<\/head>/i, () => `  ${link}\n</head>`) : link + "\n" + h;
    }
    if (!/src=["'][^"']*fx\.js["']/i.test(h)) {
      const s = `<script src="${up}fx.js"></script>`; const i = h.toLowerCase().lastIndexOf("</body>");
      h = i >= 0 ? h.slice(0, i) + `  ${s}\n` + h.slice(i) : h + "\n" + s + "\n";
    }
    if (h !== files[p]) { files[p] = h; changed.push(p); }
  }
  for (const [p, c] of [["fx.css", FX_CSS], ["fx.js", FX_JS]]) if (files[p] !== c) { files[p] = c; changed.push(p); }
  return changed;
}
