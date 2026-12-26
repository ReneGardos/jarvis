// Webstudie – flere programmer og en app som udgangspunkt. Al data ligger på brugerens egen enhed (localStorage).
// Kilderne er String.raw uden skabelonstrenge indeni. Eksempler er tomme eller tydelige pladsholdere.
const BASE = (v) => `:root { ${v} }
* { box-sizing: border-box; } body { margin: 0; min-height: 100vh; background: var(--bg); color: var(--ink); font: 17px/1.5 "Avenir Next", Avenir, "Segoe UI", system-ui, sans-serif; } h1, h2, h3, p { margin: 0; } button, input, select, textarea { font: inherit; color: inherit; } button { min-height: 46px; padding: 0 18px; border: 1px solid var(--line); border-radius: var(--r); background: var(--card); font-weight: 600; cursor: pointer; } input, select, textarea { width: 100%; min-height: 48px; padding: 10px 13px; border: 1px solid var(--line); border-radius: var(--r); background: var(--card); } label { display: grid; gap: 6px; color: var(--muted); font-size: 15px; min-width: 0; } label > * { color: var(--ink); font-size: 17px; } .hoved { background: var(--brand); border-color: var(--brand); color: #fff; } :focus-visible { outline: 3px solid var(--hot); outline-offset: 2px; } [hidden] { display: none !important; }
`;
const COMMON = String.raw`const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const tal = (s) => { const n = parseFloat(String(s).replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const vis = (n, d = 2) => n.toLocaleString("da-DK", { maximumFractionDigits: d });
const hent = (k, f) => { try { return JSON.parse(localStorage.getItem(k)) || f; } catch { return f; } };
const iDag = (d = new Date()) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
const dansk = (s, o = { day: "numeric", month: "short" }) => new Date(s + "T12:00").toLocaleDateString("da-DK", o);
/** Gem en fil. Regneark i Excel: semikolon og BOM, så æ, ø og å er rigtige. Formler fra tekstfelter gøres ufarlige. */
const csv = (navn, rows) => { const c = (v) => { let t = String(v ?? ""); if (/^[=+\-@\t]/.test(t) && !/^-?[\d.,]+$/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; }; const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map((r) => r.map(c).join(";")).join("\r\n")], { type: "text/csv" })); a.download = navn; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
`;

export const morePrograms = ({ HEAD, ICON }) => {
  const head = (t, d, c) => HEAD(t, d, c).replace(", user-scalable=no", "");
  return {
  timer: {
    name: "Timeseddel", sub: "Start og stop tid på dine opgaver", icon: "clock", kind: "program",
    files: () => ({
      "index.html": `${head("Timeseddel", "Hold styr på timer pr. opgave, og hent dem til Excel.", "#f3f5f0")}
<body>
  <header><h1>Timeseddel</h1><button id="hent" type="button">Hent til Excel</button></header>
  <section id="ur" aria-label="Stopur"><output id="tid">0:00:00</output><form id="start"><input id="opg" list="opgaver" placeholder="Hvad arbejder du på?" aria-label="Opgave" required><datalist id="opgaver"></datalist><button class="hoved" id="knap">Start</button></form></section>
  <main><div class="uge"><button id="for" type="button" aria-label="Forrige uge">‹</button><h2 id="uge"></h2><button id="nae" type="button" aria-label="Næste uge">›</button></div><div id="soejler" role="img"></div><div id="sum"></div>
    <button id="ny" type="button">Skriv timer ind selv</button><div id="liste"></div></main>
  <dialog id="d"><form method="dialog"><h2>Timer</h2><label>Opgave<input name="opg" list="opgaver" required></label><div class="tre"><label>Dag<input name="dag" type="date" required></label><label>Fra<input name="fra" type="time" required></label><label>Til<input name="til" type="time" required></label></div><label>Pause i minutter<input name="pause" inputmode="numeric" value="0"></label><label>Note<input name="note"></label><div class="ned"><button value="slet" id="slet" class="slet" formnovalidate>Slet</button><button value="luk" formnovalidate>Luk</button><button value="gem" class="hoved">Gem</button></div></form></dialog>
  <script type="module" src="app.js"></script>
</body>
</html>
`,
      "app.js": COMMON + String.raw`
let db = hent("timer.v1", { linjer: [], igang: null }), skub = 0, cur = null;
const gem = () => localStorage.setItem("timer.v1", JSON.stringify(db));
const min = (s) => { const [a, b] = s.split(":").map(Number); return a * 60 + b; };
/** Minutter for en linje. Slutter den før den starter, er den gået over midnat. */
export const minutter = (l) => { let m = min(l.til) - min(l.fra); if (m < 0) m += 1440; return Math.max(0, m - (l.pause || 0)); };
const ur = (m) => Math.floor(m / 60) + ":" + String(Math.round(m % 60)).padStart(2, "0"), klok = (d) => String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
const mandag = () => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7 + skub * 7); return d; };
const dage = () => Array.from({ length: 7 }, (_, i) => { const d = mandag(); d.setDate(d.getDate() + i); return iDag(d); });

function tegn() {
  const ds = dage(), uge = db.linjer.filter((l) => ds.includes(l.dag)).sort((a, b) => (b.dag + b.fra).localeCompare(a.dag + a.fra)), pr = ds.map((d) => uge.filter((l) => l.dag === d).reduce((a, l) => a + minutter(l), 0)), top = Math.max(480, ...pr), ialt = pr.reduce((a, b) => a + b, 0);
  $("#uge").textContent = dansk(ds[0]) + " til " + dansk(ds[6]);
  $("#soejler").setAttribute("aria-label", "Timer pr. dag: " + ds.map((d, i) => dansk(d, { weekday: "long" }) + " " + ur(pr[i])).join(", "));
  $("#soejler").innerHTML = ds.map((d, i) => '<div class="' + (d === iDag() ? "nu" : "") + '"><b>' + (pr[i] ? ur(pr[i]) : "") + '</b><i style="height:' + Math.max(2, pr[i] / top * 86) + '%"></i><span>' + dansk(d, { weekday: "short" }) + "</span></div>").join("");
  const opg = {}; for (const l of uge) opg[l.opg] = (opg[l.opg] || 0) + minutter(l);
  $("#sum").innerHTML = "<p><span>I alt</span><strong>" + ur(ialt) + "</strong></p>" + Object.entries(opg).sort((a, b) => b[1] - a[1]).map(([k, m]) => "<p><span>" + esc(k) + "</span><b>" + ur(m) + "</b></p>").join("");
  $("#liste").innerHTML = uge.map((l) => '<button type="button" data-id="' + l.id + '"><b>' + esc(l.opg) + "</b><strong>" + ur(minutter(l)) + "</strong><span>" + dansk(l.dag, { weekday: "short", day: "numeric", month: "short" }) + ", " + l.fra + " til " + l.til + (l.note ? ". " + esc(l.note) : "") + "</span></button>").join("") || "<p>Ingen timer i denne uge. Skriv en opgave, og tryk Start.</p>";
  $("#opgaver").innerHTML = [...new Set(db.linjer.map((l) => l.opg))].map((o) => '<option value="' + esc(o) + '">').join(""); gem(); tik();
}
function tik() { const g = db.igang; document.body.classList.toggle("igang", !!g); $("#knap").textContent = g ? "Stop" : "Start"; if (g) { const s = Math.floor((Date.now() - g.start) / 1000); $("#tid").textContent = Math.floor(s / 3600) + ":" + String(Math.floor(s / 60) % 60).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"); if (document.activeElement !== $("#opg")) $("#opg").value = g.opg; } else $("#tid").textContent = "0:00:00"; }
setInterval(tik, 500);
$("#start").onsubmit = (e) => {
  e.preventDefault(); const o = $("#opg").value.trim(); if (!db.igang) { db.igang = { opg: o, start: Date.now() }; } else { const a = new Date(db.igang.start), b = new Date(); db.linjer.push({ id: Date.now(), opg: o || db.igang.opg, dag: iDag(a), fra: klok(a), til: klok(b), pause: 0, note: "" }); db.igang = null; $("#opg").value = ""; skub = 0; } tegn();
};
function ret(l) { cur = l; const f = $("#d form"); $("#slet").hidden = !l.id; for (const k of ["opg", "dag", "fra", "til", "pause", "note"]) f[k].value = l[k] ?? ""; $("#d").returnValue = "luk"; $("#d").showModal(); }
$("#d").onclose = () => { const f = $("#d form"), v = $("#d").returnValue; if (v === "slet") db.linjer = db.linjer.filter((l) => l !== cur); if (v === "gem") { Object.assign(cur, { opg: f.opg.value.trim(), dag: f.dag.value, fra: f.fra.value, til: f.til.value, pause: Math.max(0, Math.round(tal(f.pause.value))), note: f.note.value.trim() }); if (!cur.id) { cur.id = Date.now(); db.linjer.push(cur); } } tegn(); };
$("#ny").onclick = () => ret({ opg: "", dag: skub ? dage()[0] : iDag(), fra: "08:00", til: "16:00", pause: 30, note: "" }); $("#liste").onclick = (e) => { const b = e.target.closest("[data-id]"); if (b) ret(db.linjer.find((l) => l.id === +b.dataset.id)); };
$("#for").onclick = () => { skub--; tegn(); }; $("#nae").onclick = () => { skub++; tegn(); };
$("#hent").onclick = () => csv("timer.csv", [["Dag", "Opgave", "Fra", "Til", "Pause (min.)", "Timer", "Note"], ...[...db.linjer].sort((a, b) => (a.dag + a.fra).localeCompare(b.dag + b.fra)).map((l) => [l.dag, l.opg, l.fra, l.til, l.pause, vis(minutter(l) / 60), l.note])]);
tegn();
`,
      "style.css": BASE("--bg: #f3f5f0; --card: #ffffff; --soft: #e2e8db; --ink: #18211a; --muted: #55625a; --line: #c9d2c4; --brand: #0f6b4f; --hot: #ff9d3c; --r: 12px;") + `body { max-width: 860px; margin: auto; padding: 0 18px 60px; } header { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 18px 0; } h1 { font-size: 28px; letter-spacing: -.02em; }
#ur { background: #18211a; color: #f3f5f0; border-radius: 26px; padding: clamp(22px, 5vw, 44px); display: grid; gap: 22px; transition: background .4s; } .igang #ur { background: var(--brand); } #tid { font-size: clamp(64px, 17vw, 150px); line-height: .9; font-weight: 700; letter-spacing: -.055em; font-variant-numeric: tabular-nums; } #start { display: flex; gap: 10px; } #start input { background: transparent; border-color: rgba(255,255,255,.45); color: #fff; } #start input::placeholder { color: rgba(255,255,255,.75); } #start button { background: var(--hot); border-color: var(--hot); color: #18211a; min-width: 104px; }
main { padding-top: 34px; display: grid; gap: 22px; } .uge { display: flex; align-items: center; gap: 10px; } .uge h2 { flex: 1; text-align: center; font-size: 21px; } .uge button { font-size: 24px; } #soejler { display: grid; grid-template-columns: repeat(7, 1fr); gap: 8px; height: 210px; } #soejler div { display: grid; grid-template-rows: 1fr auto; position: relative; text-align: center; min-height: 0; } #soejler i { align-self: end; background: var(--soft); border-radius: 8px 8px 3px 3px; background: color-mix(in srgb, var(--brand) 55%, var(--bg)); transition: height .5s cubic-bezier(.16,1,.3,1); } #soejler .nu i { background: var(--brand); } #soejler b { position: absolute; inset: 0 0 auto; font-size: 14px; font-variant-numeric: tabular-nums; } #soejler span { color: var(--muted); font-size: 14px; padding-top: 6px; }
#sum p { display: flex; justify-content: space-between; gap: 16px; padding: 10px 0; border-bottom: 1px solid var(--line); font-variant-numeric: tabular-nums; } #sum strong { font-size: 26px; line-height: 1; } #liste { display: grid; gap: 4px; } #liste button { display: grid; grid-template-columns: 1fr auto; gap: 0 14px; text-align: left; padding: 12px 14px; font-weight: 400; } #liste span { color: var(--muted); grid-column: 1 / -1; font-size: 15px; } #liste p { color: var(--muted); }
dialog { border: 0; border-radius: 22px; padding: 24px; width: min(480px, 100% - 24px); background: var(--bg); color: var(--ink); } dialog::backdrop { background: rgba(10,20,14,.55); } dialog form { display: grid; gap: 16px; } .tre { display: grid; grid-template-columns: 1.4fr 1fr 1fr; gap: 10px; } .ned { display: flex; gap: 8px; } .slet { margin-right: auto; color: #b3261e; } @media (max-width: 480px) { .tre { grid-template-columns: 1fr 1fr; } .tre label:first-child { grid-column: 1 / -1; } }
`,
      "icon.svg": ICON('<circle cx="32" cy="33" r="19" fill="none" stroke="#fff" stroke-width="6"/><path d="M32 21v13l9 6" stroke="#ff9d3c" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>', "#0f6b4f"),
    }),
  },

  kunder: {
    name: "Kundekartotek", sub: "Kunder, noter og hvem du skal ringe til", icon: "people", kind: "program",
    files: () => ({
      "index.html": `${head("Kunder", "Kartotek med noter og påmindelser om, hvem du skal kontakte.", "#f6f2f4")}
<body>
  <aside><header><h1>Kunder</h1><button id="ny" class="hoved" type="button">Ny</button></header><input id="q" type="search" placeholder="Søg i alt" aria-label="Søg i alt"><div id="filtre" role="group" aria-label="Vis"></div><div id="liste"></div><button id="hent" type="button">Hent til Excel</button></aside>
  <main id="kort"></main>
  <script type="module" src="app.js"></script>
</body>
</html>
`,
      "app.js": COMMON + String.raw`
const TRIN = ["Ny", "Kontaktet", "Tilbud sendt", "Kunde", "Hvilende"];       // ret trinene her
let db = hent("kunder.v1", { kunder: [] }), cur = null, filter = "alle";
const gem = () => localStorage.setItem("kunder.v1", JSON.stringify(db)), forfalden = (k) => k.naeste && k.naeste <= iDag();
const FILTRE = { alle: ["Alle", () => true], ring: ["Skal kontaktes", forfalden], kunde: ["Kunder", (k) => k.trin === "Kunde"] };
function liste() {
  const q = $("#q").value.trim().toLowerCase(), l = db.kunder.filter((k) => FILTRE[filter][1](k) && (!q || JSON.stringify([k.navn, k.firma, k.tlf, k.mail, k.by, k.noter.map((n) => n.t)]).toLowerCase().includes(q))).sort((a, b) => (forfalden(b) ? 1 : 0) - (forfalden(a) ? 1 : 0) || a.navn.localeCompare(b.navn, "da"));
  $("#filtre").innerHTML = Object.entries(FILTRE).map(([k, [n, f]]) => '<button type="button" data-f="' + k + '" aria-pressed="' + (k === filter) + '">' + n + " " + db.kunder.filter(f).length + "</button>").join("");
  $("#liste").innerHTML = l.map((k) => '<button type="button" data-id="' + k.id + '" aria-current="' + (k === cur) + '"><b>' + esc(k.navn || "Uden navn") + "</b><i>" + esc(k.trin) + "</i><span>" + esc([k.firma, k.by].filter(Boolean).join(", ")) + (forfalden(k) ? " <em>Kontakt nu</em>" : "") + "</span></button>").join("") || "<p>" + (db.kunder.length ? "Ingen passer til det." : "Tryk Ny for at lave dit første kort.") + "</p>";
}
const felt = (k, n, t = "text", a = "off") => "<label>" + n + '<input data-k="' + k + '" type="' + t + '" autocomplete="' + a + '" value="' + esc(cur[k]) + '"></label>';
function kort() {
  document.body.classList.toggle("aaben", !!cur); if (!cur) { $("#kort").innerHTML = '<p class="tom">Vælg en kunde i listen.</p>'; return liste(); }
  const k = cur, t = k.tlf.replace(/[^\d+]/g, "");
  $("#kort").innerHTML = '<button id="tilbage" type="button">Alle kunder</button><input class="navn" data-k="navn" value="' + esc(k.navn) + '" placeholder="Navn" aria-label="Navn"><div class="trin" role="group" aria-label="Trin">' + TRIN.map((s) => '<button type="button" data-trin="' + s + '" aria-pressed="' + (s === k.trin) + '">' + s + "</button>").join("") + "</div>"
    + '<div class="gor"><a data-tlf ' + (t ? 'href="tel:' + t + '"' : "") + '>Ring</a><a data-sms ' + (t ? 'href="sms:' + t + '"' : "") + '>Sms</a><a data-mail ' + (k.mail ? 'href="mailto:' + esc(k.mail) + '"' : "") + ">Mail</a></div>"
    + '<div class="felter">' + felt("firma", "Firma") + felt("tlf", "Telefon", "tel") + felt("mail", "Mail", "email") + felt("by", "Adresse eller by") + felt("naeste", "Kontakt igen den", "date") + "</div>"
    + '<form id="note"><textarea rows="2" placeholder="Hvad talte I om?" aria-label="Ny note"></textarea><button class="hoved">Gem note</button></form><ol>' + k.noter.map((n, i) => "<li><time>" + dansk(n.d, { day: "numeric", month: "long", year: "numeric" }) + "</time><p>" + esc(n.t) + '</p><button type="button" data-x="' + i + '" aria-label="Slet noten">×</button></li>').join("") + '</ol><button id="slet" type="button">Slet kunden</button>';
  liste();
}
$("#ny").onclick = () => { cur = { id: Date.now(), navn: "", firma: "", tlf: "", mail: "", by: "", trin: TRIN[0], naeste: "", noter: [] }; db.kunder.push(cur); filter = "alle"; $("#q").value = ""; gem(); kort(); $(".navn").focus(); };
$("#q").oninput = liste; $("#filtre").onclick = (e) => { const b = e.target.closest("[data-f]"); if (b) { filter = b.dataset.f; liste(); } }; $("#liste").onclick = (e) => { const b = e.target.closest("[data-id]"); if (b) { cur = db.kunder.find((k) => k.id === +b.dataset.id); kort(); scrollTo(0, 0); } };
$("#kort").addEventListener("input", (e) => { const k = e.target.dataset.k; if (!k) return; cur[k] = e.target.value; gem(); liste(); });
$("#kort").addEventListener("change", (e) => { if (["tlf", "mail"].includes(e.target.dataset.k)) kort(); });
$("#kort").addEventListener("submit", (e) => { e.preventDefault(); const t = $("#note textarea").value.trim(); if (!t) return; cur.noter.unshift({ d: iDag(), t }); gem(); kort(); });
$("#kort").addEventListener("click", (e) => { const d = e.target.dataset; if (e.target.id === "tilbage") { cur = null; kort(); } if (d.trin) { cur.trin = d.trin; gem(); kort(); } if (d.x) { cur.noter.splice(+d.x, 1); gem(); kort(); } if (e.target.id === "slet" && confirm("Slet kunden og alle noter?")) { db.kunder = db.kunder.filter((k) => k !== cur); cur = null; gem(); kort(); } });
$("#hent").onclick = () => csv("kunder.csv", [["Navn", "Firma", "Telefon", "Mail", "By", "Trin", "Kontakt igen", "Seneste note"], ...db.kunder.map((k) => [k.navn, k.firma, k.tlf, k.mail, k.by, k.trin, k.naeste, k.noter[0]?.t || ""])]);
kort();
`,
      "style.css": BASE("--bg: #f6f2f4; --card: #ffffff; --soft: #eadfe5; --ink: #261820; --muted: #6a5761; --line: #d9cad2; --brand: #7b2450; --hot: #e58a2f; --r: 12px;") + `body { display: grid; grid-template-columns: 360px 1fr; } aside { height: 100vh; position: sticky; top: 0; overflow: auto; border-right: 1px solid var(--line); padding: 20px 16px; display: grid; gap: 12px; align-content: start; } aside header { display: flex; justify-content: space-between; align-items: center; } h1 { font-size: 32px; letter-spacing: -.03em; } #filtre, .trin, .gor { display: flex; flex-wrap: wrap; gap: 6px; } #filtre button, .trin button { min-height: 44px; padding: 0 13px; font-size: 15px; border-radius: 999px; } [aria-pressed="true"] { background: var(--ink); color: var(--bg); border-color: var(--ink); }
#liste { display: grid; gap: 2px; } #liste button { display: grid; grid-template-columns: 1fr auto; text-align: left; gap: 0 10px; padding: 11px 12px; border-color: transparent; background: none; font-weight: 400; } #liste button:hover { background: var(--soft); } #liste [aria-current="true"] { background: var(--card); border-color: var(--line); } #liste i { font-style: normal; font-size: 14px; color: var(--muted); } #liste span { grid-column: 1 / -1; color: var(--muted); font-size: 15px; } #liste em { font-style: normal; color: #9a4d00; font-weight: 700; } #liste p { color: var(--muted); padding: 14px 4px; }
main { padding: clamp(20px, 4vw, 60px); display: grid; gap: 22px; align-content: start; max-width: 860px; } .navn { border: 0; background: none; padding: 0; font-size: clamp(38px, 6vw, 72px); font-weight: 700; letter-spacing: -.045em; line-height: 1.05; min-height: 0; } .gor a { display: inline-flex; align-items: center; min-height: 48px; padding: 0 24px; border-radius: var(--r); background: var(--brand); color: #fff; text-decoration: none; font-weight: 600; } .gor a:not([href]) { background: var(--soft); color: var(--muted); } .felter { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 14px; } #note { display: grid; gap: 10px; justify-items: end; } ol { list-style: none; margin: 0; padding: 0; } li { display: grid; grid-template-columns: 1fr auto; padding: 16px 0; border-top: 1px solid var(--line); } li time { color: var(--muted); font-size: 15px; } li p { white-space: pre-wrap; grid-row: 2; } li button { grid-row: 1 / 3; grid-column: 2; border: 0; background: none; font-size: 22px; } #slet { justify-self: start; color: #b3261e; } #tilbage { display: none; justify-self: start; } .tom { color: var(--muted); }
@media (max-width: 820px) { body { grid-template-columns: 1fr; } aside { height: auto; position: static; border: 0; } main { display: none; } .aaben main { display: grid; } .aaben aside { display: none; } #tilbage { display: block; } }
`,
      "icon.svg": ICON('<circle cx="32" cy="24" r="11" fill="#fff"/><path d="M12 54c0-13 9-19 20-19s20 6 20 19z" fill="#e58a2f"/>', "#7b2450"),
    }),
  },

  materialer: {
    name: "Materialeberegner", sub: "Maling, fliser, beton, gips og brædder", icon: "ruler", kind: "program",
    files: () => ({
      "index.html": `${head("Materialer", "Regn ud, hvor meget du skal købe, og saml det på en indkøbsliste.", "#f2efe8")}
<body>
  <header><h1>Hvor meget skal du bruge?</h1><div id="faner" role="group" aria-label="Materiale"></div></header>
  <main><form id="felter"></form><section id="res" aria-live="polite"></section></main>
  <section id="kurv"><h2>Indkøbsliste</h2><ul></ul><div><button id="kopi" type="button">Kopiér listen</button><button id="print" type="button">Print</button><button id="toem" type="button">Tøm</button></div></section>
  <script type="module" src="app.js"></script>
</body>
</html>
`,
      "beregn.js": String.raw`// Al udregning ligger her. felter: [navn, tekst, startværdi, enhed]. regn() giver { linjer: [tekst, tal, enhed, decimaler], koeb, saadan }.
// Rækkeevne og mål står på dåsen eller pakken – ret startværdierne, så de passer til dit produkt.
const op = (n) => Math.ceil(n - 1e-9), spild = (v) => 1 + v.spild / 100;
export const MATERIALER = {
  maling: { navn: "Maling", felter: [["l", "Væggenes samlede længde", 14, "m"], ["h", "Højde", 2.5, "m"], ["fra", "Døre og vinduer", 4, "m²"], ["lag", "Antal lag", 2, "lag"], ["raek", "Rækkeevne (står på dåsen)", 8, "m²/liter"], ["dase", "Størrelse på dåsen", 5, "liter"]],
    regn: (v) => { const m2 = Math.max(0, v.l * v.h - v.fra), li = m2 * v.lag / v.raek, d = op(li / v.dase); return { linjer: [["Areal", m2, "m²", 1], ["Maling", li, "liter", 1]], koeb: [d, "dåser à " + v.dase.toLocaleString("da-DK") + " liter"], saadan: "(længde × højde − døre og vinduer) × lag ÷ rækkeevne" }; } },
  fliser: { navn: "Fliser", felter: [["l", "Længde", 3, "m"], ["b", "Bredde", 2, "m"], ["fl", "Flisens længde", 60, "cm"], ["fb", "Flisens bredde", 30, "cm"], ["spild", "Spild", 10, "%"], ["pk", "Fliser i en pakke", 6, "stk."]],
    regn: (v) => { const m2 = v.l * v.b, n = op(m2 / (v.fl * v.fb / 1e4) * spild(v)); return { linjer: [["Areal", m2, "m²", 1], ["Fliser", n, "stk.", 0]], koeb: [op(n / v.pk), "pakker à " + v.pk + " stk."], saadan: "areal ÷ flisens areal + spild" }; } },
  beton: { navn: "Beton", felter: [["l", "Længde", 4, "m"], ["b", "Bredde", 3, "m"], ["t", "Tykkelse", 10, "cm"], ["spild", "Spild", 5, "%"], ["saek", "Tørbeton pr. m³ (står på sækken)", 2000, "kg"], ["kg", "Vægt pr. sæk", 25, "kg"]],
    regn: (v) => { const m3 = v.l * v.b * v.t / 100 * spild(v); return { linjer: [["Beton", m3, "m³", 2], ["Tørbeton", m3 * v.saek, "kg", 0]], koeb: [op(m3 * v.saek / v.kg), "sække à " + v.kg + " kg"], saadan: "længde × bredde × tykkelse + spild. Fra omkring 1 m³ er en betonbil ofte nemmere." }; } },
  gips: { navn: "Gipsplader", felter: [["l", "Væggens længde", 5, "m"], ["h", "Højde", 2.5, "m"], ["sider", "Sider, der skal beklædes", 2, "sider"], ["lag", "Lag pr. side", 1, "lag"], ["pb", "Pladens bredde", 90, "cm"], ["pl", "Pladens længde", 250, "cm"], ["spild", "Spild", 10, "%"], ["cc", "Afstand mellem stolper", 45, "cm"]],
    regn: (v) => { const m2 = v.l * v.h * v.sider * v.lag, st = op(v.l * 100 / v.cc) + 1; return { linjer: [["Beklædning", m2, "m²", 1], ["Stolper", st, "stk.", 0], ["Skinner i gulv og loft", v.l * 2, "m", 1]], koeb: [op(m2 / (v.pb * v.pl / 1e4) * spild(v)), "gipsplader " + v.pb + " × " + v.pl + " cm"], saadan: "længde × højde × sider × lag ÷ pladens areal + spild" }; } },
  braedder: { navn: "Brædder", felter: [["l", "Længde på terrassen", 5, "m"], ["b", "Bredde på terrassen", 4, "m"], ["br", "Bræddets bredde", 120, "mm"], ["fuge", "Mellemrum", 5, "mm"], ["spild", "Spild", 10, "%"], ["cc", "Afstand mellem strøer", 50, "cm"], ["skr", "Skruer pr. kryds", 2, "stk."]],
    regn: (v) => { const r = op(v.b * 1000 / (v.br + v.fuge)), s = op(v.l * 100 / v.cc) + 1, m = r * v.l * spild(v); return { linjer: [["Rækker brædder", r, "stk.", 0], ["Strøer på " + v.b.toLocaleString("da-DK") + " m", s, "stk.", 0], ["Skruer", r * s * v.skr, "stk.", 0]], koeb: [op(m), "meter brædt"], saadan: "bredde ÷ (brædt + mellemrum) × længde + spild. Brædderne ligger på langs." }; } },
};
`,
      "app.js": "import { MATERIALER } from './beregn.js';\n" + COMMON + String.raw`
let db = hent("materialer.v1", { fane: "maling", v: {}, kurv: [] }), nu = null;
const gem = () => localStorage.setItem("materialer.v1", JSON.stringify(db));
const vaerdier = () => Object.fromEntries(MATERIALER[db.fane].felter.map(([k, , s]) => [k, db.v[db.fane]?.[k] ?? s]));
function fane() {
  const v = vaerdier(); $("#faner").innerHTML = Object.entries(MATERIALER).map(([k, m]) => '<button type="button" data-f="' + k + '" aria-pressed="' + (k === db.fane) + '">' + m.navn + "</button>").join("");
  $("#felter").innerHTML = MATERIALER[db.fane].felter.map(([k, n, , e]) => "<label>" + n + '<span><input data-k="' + k + '" inputmode="decimal" value="' + String(v[k]).replace(".", ",") + '"><i>' + e + "</i></span></label>").join(""); regn();
}
function regn() {
  const v = vaerdier(), m = MATERIALER[db.fane], fejl = m.felter.find(([k]) => !(v[k] > 0) && !["fra", "spild", "fuge"].includes(k)); gem();
  if (fejl) { nu = null; $("#res").innerHTML = "<p>Skriv et tal over 0 i feltet " + fejl[1].toLowerCase() + ".</p>"; return; }
  nu = m.regn(v); $("#res").innerHTML = "<p>Du skal købe</p><output>" + vis(nu.koeb[0], 0) + "</output><p class=\"stor\">" + esc(nu.koeb[1]) + "</p><dl>" + nu.linjer.map(([n, t, e, d]) => "<div><dt>" + esc(n) + "</dt><dd>" + vis(t, d) + " " + e + "</dd></div>").join("") + '</dl><p class="saadan">Sådan er det regnet: ' + nu.saadan + '</p><button id="laeg" class="hoved" type="button">Sæt på listen</button>';
}
const linje = (k) => vis(k.n, 0) + " " + k.t + " (" + k.m + ")";
function kurv() { $("#kurv").hidden = !db.kurv.length; $("#kurv ul").innerHTML = db.kurv.map((k, i) => '<li><label><input type="checkbox" data-i="' + i + '" ' + (k.ok ? "checked" : "") + "><span>" + esc(linje(k)) + "</span></label></li>").join(""); gem(); }
$("#faner").onclick = (e) => { const b = e.target.closest("[data-f]"); if (b) { db.fane = b.dataset.f; fane(); } };
$("#felter").oninput = (e) => { (db.v[db.fane] ||= {})[e.target.dataset.k] = Math.max(0, tal(e.target.value)); regn(); }; $("#felter").onsubmit = (e) => e.preventDefault();
$("#res").onclick = (e) => { if (e.target.id !== "laeg" || !nu) return; db.kurv.push({ n: nu.koeb[0], t: nu.koeb[1], m: MATERIALER[db.fane].navn.toLowerCase() }); kurv(); e.target.textContent = "Sat på listen"; };
$("#kurv").onchange = (e) => { db.kurv[+e.target.dataset.i].ok = e.target.checked; gem(); }; $("#toem").onclick = () => { if (confirm("Tøm indkøbslisten?")) { db.kurv = []; kurv(); } }; $("#print").onclick = () => print();
$("#kopi").onclick = async (e) => { try { await navigator.clipboard.writeText(db.kurv.map(linje).join("\n")); e.target.textContent = "Kopieret"; } catch { e.target.textContent = "Kunne ikke kopiere"; } setTimeout(() => { e.target.textContent = "Kopiér listen"; }, 1800); };
fane(); kurv();
`,
      "style.css": BASE("--bg: #f2efe8; --card: #ffffff; --soft: #dfdacd; --ink: #20221d; --muted: #5d5f55; --line: #c9c4b5; --brand: #b23a1c; --hot: #2f6fa8; --r: 6px;") + `body { padding: 0 clamp(18px, 5vw, 70px) 60px; } header { padding: 30px 0 20px; display: grid; gap: 22px; } h1 { font-size: clamp(38px, 7vw, 84px); line-height: .96; letter-spacing: -.045em; max-width: 12ch; } #faner { display: flex; gap: 8px; flex-wrap: wrap; } [aria-pressed="true"] { background: var(--ink); color: var(--bg); border-color: var(--ink); } main { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(20px, 4vw, 60px); align-items: start; } #felter { display: grid; gap: 14px; } #felter span { display: flex; align-items: center; gap: 10px; } #felter input { flex: 1; font-size: 20px; font-variant-numeric: tabular-nums; } #felter i { font-style: normal; min-width: 5.4em; color: var(--muted); font-size: 15px; }
#res { background: var(--brand); color: #fff; padding: clamp(22px, 4vw, 48px); border-radius: var(--r); display: grid; gap: 6px; justify-items: start; } #res output { font-size: clamp(96px, 15vw, 200px); line-height: .86; font-weight: 700; letter-spacing: -.06em; font-variant-numeric: tabular-nums; } .stor { font-size: 25px; font-weight: 600; } dl { width: 100%; margin: 20px 0 8px; } dl div { display: flex; justify-content: space-between; gap: 16px; padding: 10px 0; border-top: 1px solid rgba(255,255,255,.4); } dd { margin: 0; font-weight: 600; white-space: nowrap; } .saadan { font-size: 15px; } #laeg { background: #fff; color: var(--ink); border-color: #fff; margin-top: 14px; }
#kurv { margin-top: 44px; border-top: 3px solid var(--ink); padding-top: 22px; display: grid; gap: 14px; } #kurv ul { list-style: none; margin: 0; padding: 0; } #kurv li label { display: flex; align-items: center; gap: 14px; min-height: 50px; border-bottom: 1px solid var(--line); } #kurv input { width: 24px; min-height: 24px; accent-color: var(--brand); } #kurv :checked + span { text-decoration: line-through; color: var(--muted); } #kurv div { display: flex; gap: 8px; flex-wrap: wrap; }
@media (max-width: 820px) { main { grid-template-columns: 1fr; } } @media print { header, main, #kurv div { display: none; } #kurv { border: 0; } }
`,
      "icon.svg": ICON('<path d="M8 44 44 8l12 12-36 36z" fill="#fff"/><path d="m18 34 6 6m0-12 8 8m0-16 6 6" stroke="#b23a1c" stroke-width="4"/>', "#b23a1c"),
    }),
  },

  budget: {
    name: "Budget-app", sub: "Se, hvor pengene bliver af", icon: "trend", kind: "app",
    files: () => ({
      "index.html": `${head("Pengene", "En app til dit budget. Alt bliver på din egen telefon.", "#fbf7ff").replace("</head>", `  <link rel="manifest" href="manifest.webmanifest">\n</head>`)}
<body>
  <main id="app"></main>
  <nav aria-label="Menu"><button data-s="nu" type="button">Overblik</button><button data-s="ny" id="plus" type="button" aria-label="Ny udgift">+</button><button data-s="alle" type="button">Alle</button></nav>
  <script type="module" src="app.js"></script>
</body>
</html>
`,
      "app.js": COMMON + String.raw`
const KAT = { mad: ["Mad", "#ff7a59"], bolig: ["Bolig", "#7c5cff"], transport: ["Transport", "#1fa7a0"], sjov: ["Sjov", "#e84d8a"], toej: ["Tøj", "#e0a100"], andet: ["Andet", "#7d7796"] };
let db = hent("budget.v1", { graense: 0, poster: [] }), side = "nu", skub = 0, nyt = { beloeb: "", kat: "mad", tekst: "" };
const gem = () => localStorage.setItem("budget.v1", JSON.stringify(db)), kr = (n) => vis(n, 2) + " kr.";
const maaned = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + skub); return iDag(d).slice(0, 7); };
/** Tal for en måned: brugt i alt, pr. kategori, og hvad der er tilbage pr. dag. */
export function overblik(poster, m, graense, dag = iDag()) {
  const p = poster.filter((x) => x.dag.startsWith(m)), brugt = p.reduce((a, x) => a + x.beloeb, 0), kat = {}; for (const x of p) kat[x.kat] = (kat[x.kat] || 0) + x.beloeb;
  const [y, mm] = m.split("-").map(Number), dage = new Date(y, mm, 0).getDate(), igen = dag.startsWith(m) ? dage - +dag.slice(8) + 1 : 0; return { p, brugt, kat, tilbage: graense - brugt, prDag: igen > 0 ? (graense - brugt) / igen : 0 };
}
function ring(o) {
  const R = 84, C = 2 * Math.PI * R, max = Math.max(db.graense, o.brugt) || 1; let a = 0;
  return '<svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="84" class="spor"/>' + Object.entries(o.kat).sort((m, n) => n[1] - m[1]).map(([k, v]) => { const l = v / max * C, s = '<circle cx="100" cy="100" r="84" stroke="' + KAT[k][1] + '" stroke-dasharray="' + Math.max(0, l - 3) + " " + C + '" stroke-dashoffset="' + -a + '"/>'; a += l; return s; }).join("") + "</svg>";
}
function tegn() {
  document.querySelectorAll("nav button").forEach((b) => b.setAttribute("aria-current", b.dataset.s === side)); const m = maaned(), o = overblik(db.poster, m, db.graense);
  const top = '<header><button data-m="-1" type="button" aria-label="Forrige måned">‹</button><h1>' + new Date(m + "-15").toLocaleDateString("da-DK", { month: "long", year: "numeric" }) + '</h1><button data-m="1" type="button" aria-label="Næste måned">›</button></header>';
  if (side === "nu") $("#app").innerHTML = top + '<div class="ring">' + ring(o) + "<div><span>" + (db.graense ? (o.tilbage < 0 ? "For meget brugt" : "Tilbage") : "Brugt") + "</span><strong>" + vis(Math.abs(db.graense ? o.tilbage : o.brugt), 0) + "</strong><span>kr.</span></div></div>" + (o.prDag > 0 ? '<p class="dag">Du kan bruge ' + kr(Math.floor(o.prDag)) + " om dagen resten af måneden.</p>" : "")
    + '<label class="gr">Beløb til måneden<input id="graense" inputmode="decimal" value="' + (db.graense ? vis(db.graense) : "") + '" placeholder="Fx 6.000"></label><ul class="kat">' + Object.entries(o.kat).sort((a, b) => b[1] - a[1]).map(([k, v]) => "<li><span>" + KAT[k][0] + "</span><b>" + kr(v) + '</b><i style="--w:' + v / o.brugt * 100 + "%;--c:" + KAT[k][1] + '"></i></li>').join("") + "</ul>" + (o.p.length ? "" : '<p class="tom">Tryk + og skriv din første udgift.</p>');
  if (side === "alle") { let d = ""; $("#app").innerHTML = top + '<ul class="alle">' + [...o.p].sort((a, b) => b.dag.localeCompare(a.dag) || b.id - a.id).map((x) => (x.dag !== d ? "<li class=\"d\">" + dansk(d = x.dag, { weekday: "long", day: "numeric", month: "long" }) + "</li>" : "") + '<li><i style="background:' + KAT[x.kat][1] + '"></i><span>' + esc(x.tekst || KAT[x.kat][0]) + "</span><b>" + kr(x.beloeb) + '</b><button type="button" data-x="' + x.id + '" aria-label="Slet">×</button></li>').join("") + "</ul>" + (o.p.length ? '<button id="hent" type="button">Hent til Excel</button>' : '<p class="tom">Ingen udgifter i denne måned.</p>'); }
  if (side === "ny") $("#app").innerHTML = '<form id="f"><h1>Ny udgift</h1><input id="bel" inputmode="decimal" placeholder="0" aria-label="Beløb i kroner" value="' + esc(nyt.beloeb) + '"><div class="valg" role="group" aria-label="Kategori">' + Object.entries(KAT).map(([k, [n, c]]) => '<button type="button" data-kat="' + k + '" aria-pressed="' + (k === nyt.kat) + '" style="--c:' + c + '">' + n + "</button>").join("") + '</div><input id="txt" placeholder="Hvad var det? (kan springes over)" aria-label="Tekst" value="' + esc(nyt.tekst) + '"><p id="fejl" role="alert"></p><button class="hoved">Gem</button></form>';
}
document.addEventListener("click", (e) => {
  const d = e.target.closest("button")?.dataset, id = e.target.id; if (id === "hent") return csv("udgifter.csv", [["Dag", "Kategori", "Tekst", "Beløb"], ...db.poster.map((x) => [x.dag, KAT[x.kat][0], x.tekst, vis(x.beloeb)])]); if (!d) return;
  if (d.s) { side = d.s; const go = () => tegn(); document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches ? document.startViewTransition(go) : go(); if (side === "ny") setTimeout(() => $("#bel")?.focus(), 60); } if (d.m) { skub += +d.m; tegn(); }
  if (d.kat) { nyt.beloeb = $("#bel").value; nyt.tekst = $("#txt").value; nyt.kat = d.kat; tegn(); } if (d.x) { db.poster = db.poster.filter((x) => x.id !== +d.x); gem(); tegn(); }
});
document.addEventListener("submit", (e) => { e.preventDefault(); const b = Math.round(tal($("#bel").value) * 100) / 100; if (!(b > 0)) { $("#fejl").textContent = "Skriv et beløb over 0."; return $("#bel").focus(); } db.poster.push({ id: Date.now(), dag: iDag(), beloeb: b, kat: nyt.kat, tekst: $("#txt").value.trim() }); gem(); nyt = { beloeb: "", kat: nyt.kat, tekst: "" }; skub = 0; side = "nu"; navigator.vibrate?.(12); tegn(); });
document.addEventListener("change", (e) => { if (e.target.id === "graense") { db.graense = Math.max(0, tal(e.target.value)); gem(); tegn(); } });
tegn(); if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
`,
      "sw.js": `const C = "budget-1", F = ["./", "index.html", "style.css", "app.js", "icon.svg", "manifest.webmanifest"];
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(C).then((c) => c.addAll(F))); });
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith("budget-") && x !== C).map((x) => caches.delete(x))))));
self.addEventListener("fetch", (e) => { if (e.request.method === "GET" && new URL(e.request.url).origin === location.origin) e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const k = r.clone(); caches.open(C).then((c) => c.put(e.request, k)); } return r; }).catch(() => caches.match(e.request))); });
`,
      "manifest.webmanifest": JSON.stringify({ name: "Pengene", short_name: "Pengene", start_url: "./", display: "standalone", background_color: "#fbf7ff", theme_color: "#fbf7ff", lang: "da", icons: [{ src: "icon.svg", sizes: "any", type: "image/svg+xml" }] }, null, 2) + "\n",
      "style.css": BASE("--bg: #fbf7ff; --card: #ffffff; --soft: #eae2f6; --ink: #211a33; --muted: #665d7c; --line: #dcd2ec; --brand: #5b3fd6; --hot: #ff7a59; --r: 18px;") + `@media (prefers-color-scheme: dark) { :root { --bg: #16111f; --card: #221b30; --soft: #2d2440; --ink: #f5f0ff; --muted: #b3a8c9; --line: #3b3052; --brand: #6d51e6; } } body { font-family: ui-rounded, "SF Pro Rounded", Nunito, system-ui, sans-serif; } #app { max-width: 520px; margin: auto; padding: calc(16px + env(safe-area-inset-top)) 20px calc(120px + env(safe-area-inset-bottom)); display: grid; gap: 20px; } header { display: flex; align-items: center; justify-content: space-between; } header button { border: 0; font-size: 24px; background: none; } h1 { font-size: 21px; } h1::first-letter { text-transform: uppercase; }
.ring { position: relative; width: min(100%, 340px); margin: auto; } .ring svg { display: block; transform: rotate(-90deg); } .ring circle { fill: none; stroke-width: 22; transition: stroke-dasharray .6s; } .ring .spor { stroke: var(--soft); } .ring div { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; } .ring strong { font-size: 58px; line-height: 1; letter-spacing: -.05em; font-variant-numeric: tabular-nums; } .ring span, .dag, .tom { color: var(--muted); text-align: center; }
ul { list-style: none; margin: 0; padding: 0; } .kat li { display: grid; grid-template-columns: 1fr auto; gap: 6px; padding: 10px 0; } .kat b, .alle b { font-variant-numeric: tabular-nums; } .kat i { grid-column: 1 / -1; height: 12px; border-radius: 9px; background: var(--c); width: max(12px, var(--w)); } .alle li { display: flex; align-items: center; gap: 12px; min-height: 54px; border-bottom: 1px solid var(--line); } .alle .d { min-height: 0; padding: 22px 0 8px; color: var(--muted); font-size: 15px; } .alle i { width: 14px; height: 14px; border-radius: 50%; } .alle span { flex: 1; min-width: 0; overflow-wrap: anywhere; } .alle button { border: 0; background: none; font-size: 20px; color: var(--muted); }
#f { display: grid; gap: 18px; } #bel { border: 0; background: none; font-size: 104px; font-weight: 800; letter-spacing: -.06em; padding: 0; text-align: center; height: 140px; } #bel:focus-visible { outline: 0; box-shadow: 0 4px 0 var(--brand); border-radius: 0; } .valg { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; } .valg button { min-height: 58px; border: 2px solid transparent; background: var(--soft); padding: 0 6px; } .valg [aria-pressed="true"] { border-color: var(--c); background: color-mix(in srgb, var(--c) 22%, var(--card)); } #f .hoved { min-height: 60px; font-size: 20px; } #fejl { color: var(--ink); font-weight: 600; } #fejl:empty { display: none; }
nav { position: fixed; inset: auto 0 0; display: flex; justify-content: center; align-items: center; gap: 22px; padding: 12px 20px calc(14px + env(safe-area-inset-bottom)); background: color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); } nav button { border: 0; background: none; min-width: 104px; color: var(--muted); } nav [aria-current="true"] { color: var(--ink); } #plus { min-width: 66px; width: 66px; height: 66px; padding: 0; border-radius: 50%; background: var(--brand); color: #fff; font-size: 34px; font-weight: 400; }
`,
      "icon.svg": ICON('<circle cx="32" cy="32" r="17" fill="none" stroke="#eae2f6" stroke-width="9"/><path d="M32 15a17 17 0 0 1 17 17" fill="none" stroke="#ff7a59" stroke-width="9"/>', "#5b3fd6"),
    }),
  },
  };
};
