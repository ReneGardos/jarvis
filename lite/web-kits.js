// Webstudie – udseender. Et helt websted samles af ét indhold (tekster) og ét udseende (kit). Designet er lavet på forhånd;
// AI'en skriver kun teksterne (lille JSON), så resultatet er pænt, også med en svag model. Rene funktioner, ingen DOM.
// Alt om kunden er enten brugerens egne ord eller en tydelig pladsholder – aldrig opdigtede anmeldelser, tal eller priser.
import { escHtml as e } from "./web-edit.js";

// ---------------- Baggrundskunst (SVG), indtil der er rigtige billeder ----------------
const rnd = (s) => () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0) >>> 0) / 4294967296;
export function art(kind, seed, [a, b, c, d], w = 1200, h = 900) {
  const r = rnd(seed * 7919 + 13), n = (lo, hi) => Math.round(lo + r() * (hi - lo)), id = "k" + seed;
  const open = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice">`;
  if (kind === "lys") return `${open}<defs><filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${w / 9}"/></filter><filter id="${id}n"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2"/><feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .10 0"/></filter></defs><rect width="${w}" height="${h}" fill="${a}"/><g filter="url(#${id})">${[b, c, d, b].map((x) => `<ellipse cx="${n(0, w)}" cy="${n(0, h)}" rx="${n(w * .18, w * .36)}" ry="${n(h * .2, h * .42)}" fill="${x}"/>`).join("")}</g><rect width="${w}" height="${h}" filter="url(#${id}n)"/></svg>`;
  if (kind === "buer") { const cx = n(w * .3, w * .7); return `${open}<rect width="${w}" height="${h}" fill="${a}"/>${[1, .8, .6, .4, .2].map((k, i) => `<path d="M${cx - w * .5 * k} ${h} V${h - h * .42 * k} a${w * .5 * k} ${w * .5 * k} 0 0 1 ${w * k} 0 V${h} Z" fill="${[b, c, d, a, b][i]}"/>`).join("")}<circle cx="${n(w * .1, w * .9)}" cy="${h * .17}" r="${w * .07}" fill="${d}"/></svg>`; }
  if (kind === "fliser") { const s = w / 6, out = []; for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) { const f = [a, b, c, d][n(0, 3)], g = [a, b, c, d][n(0, 3)], k = n(0, 3); out.push(`<rect x="${x}" y="${y}" width="${s + 1}" height="${s + 1}" fill="${f}"/>` + (k === 0 ? `<circle cx="${x + s / 2}" cy="${y + s / 2}" r="${s / 2}" fill="${g}"/>` : k === 1 ? `<path d="M${x} ${y} a${s} ${s} 0 0 1 ${s} ${s} H${x} Z" fill="${g}"/>` : k === 2 ? `<path d="M${x} ${y + s} L${x + s} ${y} V${y + s} Z" fill="${g}"/>` : "")); } return open + out.join("") + "</svg>"; }
  if (kind === "blade") return `${open}<rect width="${w}" height="${h}" fill="${a}"/>${Array.from({ length: 15 }, (_, i) => { const x = n(-40, w), y = n(h * .1, h), L = n(h * .3, h * .7), t = n(-60, 60); return `<path d="M0 0 C ${L * .32} ${-L * .3} ${L * .3} ${-L * .75} 0 ${-L} C ${-L * .3} ${-L * .75} ${-L * .32} ${-L * .3} 0 0 Z" transform="translate(${x} ${y + 80}) rotate(${t})" fill="${[b, c, d][i % 3]}" opacity=".9"/>`; }).join("")}</svg>`;
  return `${open}<rect width="${w}" height="${h}" fill="${a}"/>${Array.from({ length: 9 }, (_, i) => { const y = h * (.18 + i * .1); return `<path d="M0 ${y} C ${w * .25} ${y - n(30, 140)} ${w * .4} ${y + n(20, 140)} ${w * .62} ${y - n(0, 60)} S ${w * .9} ${y + n(-80, 80)} ${w} ${y - n(0, 60)} V${h} H0 Z" fill="${[b, c, d][i % 3]}" opacity="${(.35 + i * .07).toFixed(2)}"/>`; }).join("")}</svg>`;
}

// ---------------- Forslag til indhold pr. branche ----------------
const T = (s) => s.split("|").map((x) => { const [t, b] = x.split(":"); return { t: t.trim(), b: (b || "").trim() }; });
export const BRANCHES = [
  { id: "rengoering", rx: /reng[øo]r|vindue|hovedreng|cleaning|flytte/i, kit: "farver", loefte: "Kom hjem til rent", under: "Vi gør rent hos private og firmaer. Samme hænder hver gang, og du kender prisen på forhånd.", knap: "Få en pris",
    ydelser: T("Fast rengøring: Hver uge eller hver anden, på en dag der passer dig.|Hovedrengøring: Når hele huset skal have en ordentlig tur.|Flytterengøring: Klar til aflevering, også i skabe og ovn.|Vinduer: Inde og ude, uden striber."), trin: T("Du fortæller om opgaven: Hvor stort er der, og hvad betyder mest?|Du får en fast pris: Vi kommer forbi eller ser billeder.|Vi gør rent: Er noget ikke i orden, retter vi det."),
    faq: T("Skal jeg være hjemme?: Nej. Skriv her, hvordan I håndterer nøgler.|Har I selv udstyr med?: Skriv her, hvad I har med, og hvad kunden skal have.|Hvad hvis jeg skal aflyse?: Skriv her, hvor sent man kan melde afbud."), foto: ["bright clean scandinavian living room, morning light, no people", "sparkling clean kitchen counter with sunlight", "clean window with view to green garden"] },
  { id: "haandvaerk", rx: /t[øo]mrer|snedker|mur|maler|vvs|elektriker|tag|bygge|h[åa]ndv[æa]rk|renover|kloak|entrepren[øo]r|smed/i, kit: "solid", loefte: "Ordentligt arbejde. Aftalt pris.", under: "Vi bygger, reparerer og renoverer. Du får én kontaktperson, fra første møde til vi fejer efter os.", knap: "Få et tilbud",
    ydelser: T("Renovering: Køkken, bad eller hele huset, i den rækkefølge der giver mening.|Tag og facade: Tæt, isoleret og pænt at se på.|Tilbygning: Fra tegning til nøgle.|Reparation: De små opgaver, andre ikke gider."), trin: T("Vi ser på det: Vi kommer ud, måler op og siger, hvad vi ville gøre.|Du får et skriftligt tilbud: Med pris, tidsplan og hvad der er med.|Vi går i gang: Du ved hver uge, hvor langt vi er."),
    faq: T("Hvornår kan I starte?: Skriv her, hvor lang ventetid I typisk har.|Er I omfattet af en garantiordning?: Skriv her, hvilken ordning I er med i.|Kan jeg få håndværkerfradrag?: Skriv her, hvad kunden kan få fradrag for i år."), foto: ["carpenter workshop with wooden beams, natural light, no faces", "modern wooden house extension under construction", "close up of craftsman hands measuring wood"] },
  { id: "mad", rx: /restaurant|caf[eé]|pizza|bager|mad|catering|bar|kok|k[øo]kken|burger|sushi/i, kit: "fremtid", loefte: "Sæt dig ned. Vi laver maden.", under: "Få gode retter, lavet fra bunden, og et bord, du gerne må blive siddende ved.", knap: "Bestil bord",
    ydelser: T("Frokost: Skriv her, hvad I serverer, og hvornår.|Aften: Skriv her, om I har en fast menu.|Selskaber: Skriv her, hvor mange I har plads til.|Ud af huset: Skriv her, hvordan man bestiller."), trin: T("Vælg en aften: Ring, eller skriv til os.|Sig til om allergier: Så tager vi højde for det.|Kom sultne: Vi klarer resten."),
    faq: T("Har I vegetariske retter?: Skriv jeres svar her.|Må man tage børn med?: Skriv jeres svar her.|Kan man parkere?: Skriv jeres svar her."), foto: ["moody restaurant table with candle light and rustic food", "chef plating a dish, close up, no face", "fresh ingredients on dark wooden table"] },
  { id: "velvaere", rx: /fris[øo]r|sk[øo]nhed|massage|yoga|terapi|klinik|negle|spa|wellness|behandl|psykolog|tandl[æa]ge|fysio/i, kit: "rolig", loefte: "En time, hvor ingen skal noget af dig", under: "Rolige behandlinger i et rum, hvor telefonen gerne må ligge i tasken.", knap: "Book en tid",
    ydelser: T("Første gang: Vi taler om, hvad du har brug for, inden vi går i gang.|Den korte: Når du har en pause midt på dagen.|Den lange: God tid, og intet program bagefter.|Gavekort: Til en, der trænger."), trin: T("Du booker: Vælg en tid, der passer dig.|Du kommer: Der er te, og der er ro.|Du går igen: Med et godt råd til derhjemme."),
    faq: T("Hvad hvis jeg bliver syg?: Skriv her, hvordan man melder afbud.|Hvor lang tid tager det?: Skriv her, hvor længe en tid varer.|Kan jeg betale med kort?: Skriv jeres svar her."), foto: ["calm spa room with linen, soft daylight, plants", "stone and water, soft light, minimal", "folded towels and eucalyptus on wooden bench"] },
  { id: "butik", rx: /butik|shop|s[æa]lg|varer|t[øo]j|blomst|webshop|produkt|smykke|m[øo]bel/i, kit: "magasin", loefte: "Ting, der er værd at eje længe", under: "Et lille udvalg, valgt et stykke ad gangen. Kom forbi, eller skriv, hvis du leder efter noget bestemt.", knap: "Besøg butikken",
    ydelser: T("Nyt på hylden: Skriv her, hvad der lige er kommet hjem.|Det faste: Skriv her, hvad folk kommer tilbage efter.|Gaver: Vi pakker ind og skriver kortet.|Bestilling: Vi skaffer det gerne, hvis vi kan."), trin: T("Kig ind: Ingen presser dig til noget.|Spørg: Vi ved, hvor tingene kommer fra.|Tag det med: Eller få det sendt."),
    faq: T("Kan man bytte?: Skriv her, hvad jeres regler er.|Sender I?: Skriv her, hvortil, og hvad det koster.|Hvornår har I åbent?: Skriv jeres åbningstider her."), foto: ["small design shop interior, warm light, ceramics on shelves", "handmade ceramic vase on linen, studio light", "wrapped gift with natural paper and string"] },
  { id: "kreativ", rx: /foto|kunst|musik|design|portfolio|cv|tatover|film|band|dj|skribent|arkitekt/i, kit: "fremtid", loefte: "Jeg laver billeder, der bliver hængende", under: "Skriv her, hvad du laver, og hvem du gerne vil lave det for.", knap: "Skriv til mig",
    ydelser: T("Udvalgt arbejde: Beskriv et projekt, du er stolt af.|Et andet projekt: Hvad var opgaven, og hvad blev resultatet?|Noget helt nyt: Hvad arbejder du på lige nu?|Bestil noget: Hvad kan man hyre dig til?"), trin: T("Vi taler sammen: Om idéen, tiden og pengene.|Jeg viser en retning: Så du kan sige til tidligt.|Du får det færdige: I de formater, du skal bruge."),
    faq: T("Hvad koster det?: Skriv her, hvordan du sætter prisen.|Hvem ejer rettighederne?: Skriv dit svar her.|Hvor hurtigt kan du?: Skriv dit svar her."), foto: ["abstract cinematic light through studio smoke, dark", "artist studio with large canvas, window light", "camera on wooden table, dramatic light"] },
  { id: "andet", rx: /./, kit: "solid", loefte: "Skriv dit løfte til kunden her", under: "En eller to sætninger om, hvem du hjælper, og hvad de får ud af det.", knap: "Kontakt os",
    ydelser: T("Det vigtigste, du laver: Beskriv det med dine egne ord.|Det næste: En sætning er nok.|Det tredje: En sætning er nok.|Noget særligt: Hvad laver kun I?"), trin: T("Kunden skriver: Hvad sker der først?|I aftaler: Hvornår kender kunden prisen?|I leverer: Hvordan slutter det?"),
    faq: T("Et spørgsmål, du tit får?: Skriv svaret her.|Et til?: Skriv svaret her.|Hvad koster det?: Skriv svaret her."), foto: ["modern danish office with daylight, no people", "team table with notebooks from above, no faces", "calm nordic landscape, morning"] },
];
export const branchOf = (text) => BRANCHES.find((b) => b.rx.test(String(text || "")));

/** Indhold ud fra navn og beskrivelse – før AI'en har skrevet noget. */
export function baseContent({ name = "", about = "", phone = "", mail = "", place = "" } = {}) {
  const b = branchOf(`${name} ${about}`);
  return { navn: name || "Dit firma", loefte: b.loefte, under: b.under, knap: b.knap, ydelser: b.ydelser, omT: `Hvem er ${name || "vi"}?`, omB: about && about.length > 60 ? about : "Skriv her, hvem I er, hvor I kommer fra, og hvorfor I laver det, I laver.",
    trin: b.trin, faq: b.faq, tlf: phone || "00 00 00 00", mail: mail || "din@mail.dk", sted: place || "0000 By", foto: b.foto, branche: b.id };
}
/** Prompt til AI'en: kun tekster, i et fast format. */
export function contentMessages(c, about) {
  return [{ role: "system", content: `Du skriver tekster til en dansk hjemmeside. Skriv som et menneske: konkret, venligt, korte sætninger, du-form. Ingen floskler ("skræddersyet", "i verdensklasse", "passion"), ingen udråbstegn.
Du må KUN bruge oplysninger fra brugeren. Opfind aldrig kunder, udtalelser, priser, årstal, antal, certifikater, garantier eller adresser. Mangler et svar, så skriv "Skriv her, …" med det, brugeren selv skal udfylde.
Svar KUN med JSON i præcis denne form: {"loefte":"højst 7 ord","under":"1-2 sætninger","knap":"2-3 ord","ydelser":[{"t":"1-3 ord","b":"1 sætning"} x4],"omT":"kort overskrift","omB":"2-4 sætninger","trin":[{"t":"2-4 ord","b":"1 sætning"} x3],"faq":[{"t":"spørgsmål?","b":"svar"} x3],"foto":["engelsk billedbeskrivelse uden personer, tekst eller logo" x3]}` },
    { role: "user", content: `Navn: ${c.navn}\nBeskrivelse fra brugeren: ${String(about || "").slice(0, 1500)}\n\nUdkast, du skal gøre bedre og mere præcist:\n${JSON.stringify({ loefte: c.loefte, under: c.under, knap: c.knap, ydelser: c.ydelser, trin: c.trin, faq: c.faq })}` }];
}
/** Fletter AI'ens JSON ind i indholdet. Alt, der ikke passer i formen, bliver stående som før. */
export function mergeContent(c, text) {
  let j; try { j = JSON.parse(String(text).match(/\{[\s\S]*\}/)[0]); } catch { return null; }
  const s = (v, max) => (typeof v === "string" && v.trim() && !/lorem ipsum/i.test(v) ? v.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, max) : null);
  const list = (v, n, old, tm = 60, bm = 260) => { const l = Array.isArray(v) ? v.map((x) => ({ t: s(x?.t, tm), b: s(x?.b, bm) })).filter((x) => x.t && x.b).slice(0, n) : []; return l.length === n ? l : old; };
  return { ...c, loefte: s(j.loefte, 70) || c.loefte, under: s(j.under, 260) || c.under, knap: s(j.knap, 26) || c.knap, omT: s(j.omT, 70) || c.omT, omB: s(j.omB, 700) || c.omB,
    ydelser: list(j.ydelser, 4, c.ydelser), trin: list(j.trin, 3, c.trin), faq: list(j.faq, 3, c.faq, 110, 400), foto: Array.isArray(j.foto) && j.foto.length === 3 && j.foto.every((x) => s(x, 200)) ? j.foto.map((x) => s(x, 200)) : c.foto };
}

// ---------------- Fælles dele ----------------
const tel = (c) => `tel:${c.tlf.replace(/[^\d+]/g, "")}`;
const img = (n, alt, cls = "", lazy = true) => `<img${cls ? ` class="${cls}"` : ""} src="img/${n}.svg" alt="${e(alt)}"${lazy ? ' loading="lazy"' : ""}>`;
const nav = (c) => `<header class="top"><div class="wrap bar"><a class="logo" href="index.html">${e(c.navn)}</a><nav><a href="#ydelser">Det laver vi</a><a href="#om">Om os</a><a href="#kontakt">Kontakt</a></nav><a class="btn small" href="${tel(c)}">Ring</a></div></header>`;
const faq = (c) => `<section class="wrap sec faq"><h2 data-fx="reveal">Godt at vide</h2><div>${c.faq.map((x, i) => `<details name="faq"${i ? "" : " open"}><summary>${e(x.t)}</summary><p>${e(x.b)}</p></details>`).join("")}</div></section>`;
const contact = (c) => `<section class="contact" id="kontakt"><div class="wrap sec"><div class="cinfo"><h2 data-fx="words">${e(c.knap)}</h2><p><a href="${tel(c)}">${e(c.tlf)}</a></p><p><a href="mailto:${e(c.mail)}">${e(c.mail)}</a></p><p>${e(c.sted)}</p></div>
    <form data-mail="${e(c.mail)}"><label>Navn<input name="navn" autocomplete="name" required></label><label>Telefon eller mail<input name="svar" required></label><label>Hvad drejer det sig om?<textarea name="besked" rows="4" required></textarea></label><button class="btn">Send</button><p class="svar" role="status"></p></form></div></section>
  <footer class="wrap foot"><span>© ${e(c.navn)}</span><a href="#top">Til toppen</a></footer>`;
const BASE = `* { box-sizing: border-box; } html { scroll-behavior: smooth; scroll-padding-top: 84px; } body { margin: 0; background: var(--bg); color: var(--ink); overflow-x: clip; -webkit-font-smoothing: antialiased; }
h1, h2, h3, p, figure, ol, ul { margin: 0; padding: 0; } h1, h2, h3 { text-wrap: balance; } img { display: block; width: 100%; object-fit: cover; } a { color: inherit; } ol, ul { list-style: none; } button, input, textarea { font: inherit; } :focus-visible { outline: 3px solid var(--hot); outline-offset: 3px; }
.wrap { width: min(1240px, 100% - 40px); margin-inline: auto; } .sec { padding-block: clamp(72px, 11vw, 160px); } .top { position: sticky; top: 0; z-index: 20; } .bar { display: flex; align-items: center; gap: 28px; min-height: 72px; } .logo { margin-right: auto; text-decoration: none; font-size: 22px; line-height: 1.1; } nav { display: flex; gap: 26px; } nav a { text-decoration: none; padding: 12px 0; } nav a:hover { text-decoration: underline; text-underline-offset: 6px; }
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 56px; padding: 0 30px; border: 0; background: var(--brand); color: #fff; text-decoration: none; font-weight: 600; cursor: pointer; transition: transform .2s, filter .2s; } .btn:hover { filter: brightness(1.12); } .btn:active { transform: scale(.97); } .btn.small { min-height: 44px; padding: 0 20px; }
.contact .wrap { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(36px, 7vw, 100px); } .cinfo { display: grid; gap: 10px; align-content: start; } .cinfo h2 { margin-bottom: 18px; } .cinfo p { font-size: clamp(20px, 2.4vw, 30px); } form { display: grid; gap: 18px; } label { display: grid; gap: 8px; font-weight: 600; } input, textarea { width: 100%; min-height: 54px; padding: 14px 16px; border: 1.5px solid var(--line); border-radius: var(--r); background: var(--card); color: var(--ink); font-weight: 400; } .svar:empty { display: none; }
.faq { display: grid; grid-template-columns: 1fr 1.5fr; gap: clamp(28px, 6vw, 90px); } details { border-top: 1.5px solid var(--line); } details:last-child { border-bottom: 1.5px solid var(--line); } summary { cursor: pointer; padding: 22px 0; font-size: 21px; font-weight: 600; } details p { padding: 0 0 26px; color: var(--muted); max-width: 58ch; } .foot { display: flex; justify-content: space-between; gap: 16px; padding-block: 34px 48px; color: var(--muted); }
@media (max-width: 820px) { nav { display: none; } .contact .wrap, .faq { grid-template-columns: 1fr; } }
`;
const JS = `// Kontaktformularen åbner en færdig mail. Slå "Beskeder fra siden" til i Webstudiet for at få dem direkte i Jarvis.
for (const form of document.querySelectorAll("form[data-mail]")) form.addEventListener("submit", (e) => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(form));
  location.href = "mailto:" + form.dataset.mail + "?subject=" + encodeURIComponent("Henvendelse fra hjemmesiden") + "&body=" + encodeURIComponent("Navn: " + d.navn + "\\nKontakt: " + d.svar + "\\n\\n" + d.besked);
  form.querySelector(".svar").textContent = "Din mail er klar. Tryk send i dit mailprogram.";
});
`;
const y4 = (c, f) => c.ydelser.map(f).join("");

export const KITS = {
  fremtid: { label: "Filmisk", sub: "Mørk, stor og dramatisk", art: "lys", colors: ["#0b0c10", "#3a1d5c", "#c2512f", "#123b52"],
    vars: "--bg: #0b0c10; --card: #15171e; --soft: #1b1e27; --ink: #f3f1ec; --muted: #a9adb8; --line: #2d313c; --brand: #c2410c; --hot: #ffb454; --r: 4px;",
    css: `body { font: 18px/1.6 "Helvetica Neue", Helvetica, Arial, sans-serif; } h1 { font-size: clamp(58px, 13vw, 190px); line-height: .88; letter-spacing: -.055em; font-weight: 700; } h2 { font-size: clamp(40px, 7.4vw, 108px); line-height: .94; letter-spacing: -.045em; font-weight: 700; } h3 { font-size: clamp(28px, 4.6vw, 64px); line-height: 1; letter-spacing: -.035em; font-weight: 600; }
.top { background: linear-gradient(var(--bg), transparent); } .logo { font-weight: 700; letter-spacing: -.03em; } .btn { border-radius: 999px; } .hero { position: relative; min-height: 100svh; margin-top: -72px; display: grid; align-items: end; padding: 120px 0 56px; isolation: isolate; } .hero > img { position: absolute; inset: 0; height: 100%; z-index: -2; } .hero::after { content: ""; position: absolute; inset: 0; z-index: -1; background: linear-gradient(transparent 30%, var(--bg)); } .hero .low { display: flex; flex-wrap: wrap; gap: 28px 60px; align-items: end; margin-top: 36px; } .hero .low p { max-width: 40ch; font-size: clamp(18px, 1.8vw, 23px); }
.rows > li { border-top: 1px solid var(--line); display: grid; grid-template-columns: 1.3fr 1fr; gap: 16px 48px; align-items: center; padding: clamp(26px, 3.6vw, 48px) 0; transition: padding .4s cubic-bezier(.16,1,.3,1), color .3s; } .rows > li:hover { padding-left: 28px; color: var(--hot); } .rows p { color: var(--muted); max-width: 42ch; } .about { position: relative; } .about img { height: clamp(420px, 78vh, 900px); } .about .txt { max-width: 760px; margin: -120px 0 0 auto; background: var(--bg); padding: clamp(28px, 5vw, 72px) 0 0 clamp(28px, 5vw, 72px); display: grid; gap: 22px; position: relative; } .about p { color: var(--muted); font-size: 20px; }
.steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 40px; margin-top: 56px; } .steps h3 { font-size: 30px; margin-bottom: 12px; } .steps p { color: var(--muted); } .contact { background: var(--brand); color: #fff; } .contact input, .contact textarea { background: transparent; color: #fff; border-color: rgba(255,255,255,.5); } .contact .btn { background: #fff; color: #14110d; }
@media (max-width: 820px) { .rows > li, .steps { grid-template-columns: 1fr; } .about .txt { margin-left: 40px; } }`,
    html: (c) => `<section class="hero">${img("forside", "", "", false)}<div class="wrap"><h1 data-fx="words">${e(c.loefte)}</h1><div class="low"><p data-fx="blur">${e(c.under)}</p><a class="btn" href="#kontakt" data-fx="magnetic">${e(c.knap)}</a></div></div></section>
    <section class="wrap sec" id="ydelser"><ul class="rows">${y4(c, (x) => `<li data-fx="reveal"><h3>${e(x.t)}</h3><p>${e(x.b)}</p></li>`)}</ul></section>
    <section class="about" id="om">${img("om", "", "")}<div class="wrap"><div class="txt"><h2 data-fx="reveal">${e(c.omT)}</h2><p>${e(c.omB)}</p></div></div></section>
    <section class="wrap sec"><h2 data-fx="reveal">Sådan gør vi</h2><ol class="steps" data-fx="stagger">${c.trin.map((x) => `<li><h3>${e(x.t)}</h3><p>${e(x.b)}</p></li>`).join("")}</ol></section>` },

  magasin: { label: "Magasin", sub: "Elegant med store billeder", art: "blade", colors: ["#e6dfd2", "#6e7f5e", "#b9a58a", "#3f4f3f"],
    vars: "--bg: #fbfaf6; --card: #ffffff; --soft: #ece7db; --ink: #1d211c; --muted: #5f655b; --line: #d6d0c1; --brand: #3f4f3f; --hot: #d98e5f; --r: 0px;",
    css: `body { font: 19px/1.65 "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif; } h1, h2, h3 { font-weight: 400; letter-spacing: -.025em; } h1 { font-size: clamp(52px, 9.6vw, 150px); line-height: .92; } h2 { font-size: clamp(38px, 5.4vw, 78px); line-height: 1; } h3 { font-size: clamp(25px, 2.6vw, 36px); line-height: 1.1; }
.top { background: var(--bg); } .logo { font-size: 27px; } nav, .btn, label, .foot { font-family: "Avenir Next", Avenir, "Segoe UI", system-ui, sans-serif; font-size: 16px; } .hero { display: grid; grid-template-columns: 7fr 5fr; align-items: end; } .hero > * { grid-row: 1; } .hero .pic { grid-column: 2; } .hero .pic img { height: min(82vh, 860px); } .hero .say { grid-column: 1 / 3; z-index: 1; padding-bottom: 7vh; pointer-events: none; } .hero .say > * { pointer-events: auto; } .hero h1 { max-width: 8.5ch; } .hero p { max-width: 34ch; margin: 30px 0 32px; font-size: 21px; }
.feat { display: grid; grid-template-columns: repeat(12, 1fr); gap: clamp(28px, 4vw, 64px) 32px; margin-top: 64px; } .feat li { grid-column: span 5; display: grid; gap: 14px; align-content: start; } .feat li:nth-child(even) { grid-column: 7 / span 6; margin-top: 110px; } .feat img { aspect-ratio: 4 / 5; margin-bottom: 10px; } .feat li:nth-child(even) img { aspect-ratio: 1; } .feat p { color: var(--muted); max-width: 40ch; }
.about { background: var(--soft); } .about .wrap { display: grid; grid-template-columns: 1fr 1.4fr; gap: 40px clamp(40px, 8vw, 130px); } .about p { font-size: clamp(22px, 2.3vw, 32px); line-height: 1.42; } .steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 32px; border-top: 1px solid var(--ink); padding-top: 28px; margin-top: 48px; } .steps p { color: var(--muted); margin-top: 10px; } .contact { background: var(--brand); color: #fff; } .contact input, .contact textarea { background: transparent; color: #fff; border: 0; border-bottom: 1px solid rgba(255,255,255,.6); padding-inline: 0; } .contact .btn { background: #fff; color: #1d211c; }
@media (max-width: 820px) { .hero { grid-template-columns: 1fr; } .hero .pic { grid-column: 1; margin-left: 22vw; } .hero .pic img { height: 74svh; } .hero .say { grid-column: 1; } .hero p { background: var(--bg); padding: 14px 14px 0 0; margin: 22px 0 20px; } .feat li, .feat li:nth-child(even) { grid-column: 1 / -1; margin: 0; } .feat li:nth-child(even) { padding-left: 16vw; } .about .wrap, .steps { grid-template-columns: 1fr; } }`,
    html: (c) => `<section class="wrap hero"><div class="pic" data-fx="wipe">${img("forside", "", "", false)}</div><div class="say"><h1 data-fx="words">${e(c.loefte)}</h1><p>${e(c.under)}</p><a class="btn" href="#kontakt">${e(c.knap)}</a></div></section>
    <section class="wrap sec" id="ydelser"><h2 data-fx="reveal">Det finder du hos os</h2><ul class="feat">${c.ydelser.map((x, i) => `<li data-fx="reveal">${i < 2 ? img(i ? "to" : "et", "") : ""}<h3>${e(x.t)}</h3><p>${e(x.b)}</p></li>`).join("")}</ul></section>
    <section class="about" id="om"><div class="wrap sec"><h2 data-fx="reveal">${e(c.omT)}</h2><p>${e(c.omB)}</p></div></section>
    <section class="wrap sec"><h2 data-fx="reveal">Sådan foregår det</h2><ol class="steps">${c.trin.map((x) => `<li><h3>${e(x.t)}</h3><p>${e(x.b)}</p></li>`).join("")}</ol></section>` },

  farver: { label: "Frisk", sub: "Klare farver og runde former", art: "fliser", colors: ["#ffd166", "#1b6b5a", "#ff8a5c", "#d7f0e4"],
    vars: "--bg: #fff9ec; --card: #ffffff; --soft: #d7f0e4; --ink: #10302a; --muted: #48645d; --line: #cfdccf; --brand: #1b6b5a; --hot: #ffd166; --r: 28px;",
    css: `body { font: 19px/1.55 ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", Nunito, system-ui, sans-serif; } h1, h2, h3 { font-weight: 800; letter-spacing: -.035em; } h1 { font-size: clamp(54px, 10vw, 150px); line-height: .92; } h2 { font-size: clamp(40px, 6vw, 88px); line-height: .96; } h3 { font-size: clamp(26px, 2.8vw, 38px); line-height: 1.04; }
.top { padding: 12px 0; } .bar { background: var(--card); border-radius: 999px; padding: 0 12px 0 26px; min-height: 64px; box-shadow: 0 8px 30px rgba(16,48,42,.09); } .logo { font-weight: 800; } .btn { border-radius: 999px; } .hero { background: var(--hot); border-radius: var(--r); display: grid; grid-template-columns: 1.25fr 1fr; overflow: hidden; margin-top: 6px; min-height: min(78vh, 800px); color: #10302a; } .hero .say { padding: clamp(28px, 5vw, 76px); display: grid; align-content: center; justify-items: start; gap: 26px; } .hero p { max-width: 34ch; font-size: clamp(19px, 1.8vw, 24px); } .hero .pic { position: relative; } .hero .pic img { height: 100%; border-radius: 50% 0 0 50% / 50% 0 0 50%; }
.bento { display: grid; grid-template-columns: repeat(6, 1fr); gap: 16px; margin-top: 48px; } .bento li { border-radius: var(--r); padding: clamp(24px, 3vw, 40px); min-height: 270px; display: grid; align-content: space-between; gap: 30px; background: var(--soft); grid-column: span 2; } .bento li:nth-child(1) { grid-column: span 4; background: var(--brand); color: #fff; } .bento li:nth-child(1) h3 { font-size: clamp(38px, 5vw, 74px); } .bento li:nth-child(3) { background: var(--hot); color: #10302a; } .bento li:nth-child(4) { grid-column: span 4; background: var(--card); }
.about .wrap { display: grid; grid-template-columns: 1fr 1.2fr; gap: clamp(32px, 6vw, 90px); align-items: center; } .about img { aspect-ratio: 1; border-radius: 50%; } .about p { font-size: 21px; margin-top: 22px; color: var(--muted); } .steps { counter-reset: s; display: grid; gap: 14px; margin-top: 44px; } .steps li { display: grid; grid-template-columns: 1fr 1.4fr; gap: 10px 32px; align-items: center; background: var(--card); border-radius: var(--r); padding: clamp(22px, 3vw, 38px); } .steps p { color: var(--muted); } .contact { background: var(--soft); border-radius: var(--r) var(--r) 0 0; } details { border: 0; background: var(--card); border-radius: 22px; padding: 0 24px; margin-bottom: 10px; } details:last-child { border: 0; }
@media (max-width: 820px) { .hero { grid-template-columns: 1fr; } .hero .pic img { height: 300px; border-radius: 50% 50% 0 0 / 60% 60% 0 0; } .bento li, .bento li:nth-child(n) { grid-column: 1 / -1; min-height: 190px; } .about .wrap, .steps li { grid-template-columns: 1fr; } }`,
    html: (c) => `<section class="wrap hero"><div class="say"><h1 data-fx="words">${e(c.loefte)}</h1><p>${e(c.under)}</p><a class="btn" href="#kontakt" data-fx="magnetic">${e(c.knap)}</a></div><div class="pic">${img("forside", "", "", false)}</div></section>
    <section class="wrap sec" id="ydelser"><h2 data-fx="reveal">Hvad kan vi hjælpe med?</h2><ul class="bento" data-fx="stagger">${y4(c, (x) => `<li><h3>${e(x.t)}</h3><p>${e(x.b)}</p></li>`)}</ul></section>
    <section class="about" id="om"><div class="wrap"><div data-fx="zoom">${img("om", "")}</div><div><h2 data-fx="reveal">${e(c.omT)}</h2><p>${e(c.omB)}</p></div></div></section>
    <section class="wrap sec"><h2 data-fx="reveal">Så nemt er det</h2><ol class="steps">${c.trin.map((x) => `<li data-fx="reveal"><h3>${e(x.t)}</h3><p>${e(x.b)}</p></li>`).join("")}</ol></section>` },

  solid: { label: "Solid", sub: "Kraftig og til at stole på", art: "bjerge", colors: ["#d9dcd6", "#8b978f", "#e8b21c", "#2b3330"],
    vars: "--bg: #f1f2ee; --card: #ffffff; --soft: #e0e3dc; --ink: #171b19; --muted: #545c57; --line: #b9c0b8; --brand: #171b19; --hot: #f2bd1d; --r: 2px;",
    css: `body { font: 18px/1.55 "Helvetica Neue", Helvetica, Arial, sans-serif; } h1, h2, h3 { font-family: "Avenir Next Condensed", "Arial Narrow", "Roboto Condensed", Impact, sans-serif; font-stretch: condensed; font-weight: 800; letter-spacing: -.02em; } h1 { font-size: clamp(64px, 13.4vw, 210px); line-height: .84; } h2 { font-size: clamp(46px, 7.6vw, 112px); line-height: .88; } h3 { font-size: clamp(32px, 3.6vw, 50px); line-height: .95; }
.top { background: var(--bg); border-bottom: 3px solid var(--ink); } .logo { font-weight: 800; font-size: 24px; } .btn.small, .hero .btn { background: var(--hot); color: #171b19; } .hero { display: grid; grid-template-columns: 1.5fr 1fr; border-bottom: 3px solid var(--ink); } .hero .say { padding: clamp(34px, 6vw, 90px) clamp(20px, 4vw, 60px) clamp(34px, 5vw, 70px) max(20px, calc((100vw - 1240px) / 2)); display: grid; gap: 34px; align-content: space-between; justify-items: start; } .hero p { font-size: clamp(19px, 1.8vw, 24px); max-width: 38ch; } .hero .pic { border-left: 3px solid var(--ink); } .hero .pic img { height: 100%; min-height: 380px; }
.table { margin-top: 48px; border: 3px solid var(--ink); display: grid; grid-template-columns: 1fr 1fr; background: var(--ink); gap: 3px; } .table li { background: var(--bg); padding: clamp(24px, 4vw, 56px); display: grid; gap: 14px; align-content: start; min-height: 220px; transition: background .25s, color .25s; } .table li:hover { background: var(--hot); color: #171b19; } .table li:hover p { color: inherit; } .table p { color: var(--muted); max-width: 36ch; font-size: 19px; }
.about { background: var(--hot); color: #171b19; } .about .wrap { display: grid; grid-template-columns: 1.2fr 1fr; gap: clamp(30px, 6vw, 90px); align-items: end; } .about p { font-size: 21px; } .steps { margin-top: 48px; } .steps li { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 40px; padding: 30px 0; border-top: 3px solid var(--ink); align-items: baseline; } .steps p { font-size: 20px; color: var(--muted); } .contact { background: var(--ink); color: var(--bg); } .contact .btn { background: var(--hot); color: #171b19; } details, details:last-child { border-color: var(--ink); border-width: 3px 0 0; } summary { font-size: 23px; }
@media (max-width: 820px) { .hero, .about .wrap, .steps li, .table { grid-template-columns: 1fr; } .hero .pic { border-left: 0; border-top: 3px solid var(--ink); } .table li { min-height: 0; } }`,
    html: (c) => `<section class="hero"><div class="say"><h1 data-fx="words">${e(c.loefte)}</h1><p>${e(c.under)}</p><a class="btn" href="#kontakt">${e(c.knap)}</a></div><div class="pic" data-fx="wipe">${img("forside", "", "", false)}</div></section>
    <section class="wrap sec" id="ydelser"><h2 data-fx="reveal">Det laver vi</h2><ul class="table">${y4(c, (x) => `<li><h3>${e(x.t)}</h3><p>${e(x.b)}</p></li>`)}</ul></section>
    <section class="about" id="om"><div class="wrap sec"><h2 data-fx="reveal">${e(c.omT)}</h2><p>${e(c.omB)}</p></div></section>
    <section class="wrap sec"><h2 data-fx="reveal">Fra første opkald til færdig</h2><ol class="steps">${c.trin.map((x) => `<li data-fx="reveal"><h3>${e(x.t)}</h3><p>${e(x.b)}</p></li>`).join("")}</ol></section>` },

  rolig: { label: "Rolig", sub: "Blød, luftig og stille", art: "buer", colors: ["#efe6e1", "#d9b8ab", "#a8b5a2", "#f6d9b8"],
    vars: "--bg: #f8f4f1; --card: #ffffff; --soft: #efe4de; --ink: #33292a; --muted: #6f605f; --line: #ddcfc8; --brand: #7a4f4a; --hot: #f0c08e; --r: 18px;",
    css: `body { font: 19px/1.7 "Avenir Next", Avenir, "Segoe UI", system-ui, sans-serif; } h1, h2, h3 { font-family: Optima, Candara, "Gill Sans", "Segoe UI", sans-serif; font-weight: 400; letter-spacing: -.02em; } h1 { font-size: clamp(46px, 7.6vw, 112px); line-height: 1; } h2 { font-size: clamp(36px, 4.8vw, 68px); line-height: 1.06; } h3 { font-size: clamp(25px, 2.3vw, 32px); line-height: 1.15; }
.top { background: color-mix(in srgb, var(--bg) 86%, transparent); backdrop-filter: blur(16px); } .logo { font-family: Optima, Candara, sans-serif; font-size: 25px; } .btn { border-radius: 999px; font-weight: 500; } .hero { text-align: center; padding-top: clamp(36px, 6vw, 80px); display: grid; justify-items: center; gap: 28px; } .hero h1 { max-width: 13ch; } .hero p { max-width: 42ch; color: var(--muted); font-size: 21px; } .hero .arch { width: min(620px, 86vw); margin-top: 30px; border-radius: 999px 999px 0 0; overflow: hidden; } .hero .arch img { aspect-ratio: 4 / 5; }
.soft { background: var(--soft); } .four { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(36px, 5vw, 72px) clamp(36px, 8vw, 130px); margin-top: 60px; } .four li { display: grid; gap: 10px; } .four p { color: var(--muted); max-width: 36ch; } .soft h2 { max-width: 14ch; } .about .wrap { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(36px, 8vw, 120px); align-items: center; } .about img { aspect-ratio: 3 / 4; border-radius: 999px; } .about p { margin-top: 24px; color: var(--muted); font-size: 21px; }
.steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 32px; text-align: center; margin-top: 56px; } .steps li { background: var(--card); border-radius: 999px 999px var(--r) var(--r); padding: 100px 30px 44px; display: grid; gap: 10px; } .steps p { color: var(--muted); } .mid { text-align: center; } .contact { background: var(--soft); }
@media (max-width: 820px) { .four, .about .wrap, .steps { grid-template-columns: 1fr; } .steps li { padding: 84px 34px 44px; } }`,
    html: (c) => `<section class="wrap hero"><h1 data-fx="blur">${e(c.loefte)}</h1><p data-fx="reveal">${e(c.under)}</p><a class="btn" href="#kontakt">${e(c.knap)}</a><div class="arch" data-fx="zoom">${img("forside", "", "", false)}</div></section>
    <section class="soft" id="ydelser"><div class="wrap sec"><h2 data-fx="reveal">Vælg det, du har brug for</h2><ul class="four" data-fx="stagger">${y4(c, (x) => `<li><h3>${e(x.t)}</h3><p>${e(x.b)}</p></li>`)}</ul></div></section>
    <section class="about" id="om"><div class="wrap sec"><div data-fx="reveal">${img("om", "")}</div><div><h2 data-fx="reveal">${e(c.omT)}</h2><p>${e(c.omB)}</p></div></div></section>
    <section class="wrap sec mid"><h2 data-fx="reveal">Sådan er det at komme her</h2><ol class="steps" data-fx="stagger">${c.trin.map((x) => `<li><h3>${e(x.t)}</h3><p>${e(x.b)}</p></li>`).join("")}</ol></section>` },
};
export const kitOrder = (text) => { const b = branchOf(text)?.kit; return [b, ...Object.keys(KITS).filter((k) => k !== b)]; };

/** Indhold + udseende → færdige filer. `photos` = { forside, om, et, to } som data-URL'er (ellers tegnet baggrund). */
export function buildSite(c, kitId, photos = {}) {
  const k = KITS[kitId] || KITS.solid, seed = [...c.navn].reduce((a, x) => a + x.charCodeAt(0), 7);
  const letter = e((c.navn[0] || "J").toUpperCase()), desc = c.under.slice(0, 155), title = `${c.navn} – ${c.loefte.replace(/[.!]+$/, "")}`.slice(0, 68);
  const files = {
    "index.html": `<!doctype html>
<html lang="da" id="top">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${e(title)}</title>
  <meta name="description" content="${e(desc).replace(/"/g, "&quot;")}">
  <meta property="og:title" content="${e(title).replace(/"/g, "&quot;")}">
  <meta property="og:description" content="${e(desc).replace(/"/g, "&quot;")}">
  <meta property="og:type" content="website">
  <link rel="icon" href="icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="style.css">
</head>
<body>
  ${nav(c)}
  <main>
    ${k.html(c)}
    ${faq(c)}
  ${contact(c).replace("\n  <footer", "\n  </main>\n  <footer")}
  <script src="script.js"></script>
</body>
</html>
`,
    "style.css": `/* Udseende: ${k.label} */\n:root { ${k.vars} }\n${BASE}${k.css}\n`, "script.js": JS,
    "icon.svg": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${/--brand: (#\w+)/.exec(k.vars)[1]}"/><text x="32" y="45" font-family="system-ui,sans-serif" font-size="36" font-weight="700" text-anchor="middle" fill="#fff">${letter}</text></svg>\n` };
  for (const [i, n] of ["forside", "om", "et", "to"].entries()) {
    if (!files["index.html"].includes(`img/${n}.svg`)) continue;
    const ph = photos[n], ext = ph && (/^data:image\/(\w+)/.exec(ph)?.[1] || "jpg").replace("jpeg", "jpg");
    if (ph) { files[`img/${n}.${ext}`] = ph; files["index.html"] = files["index.html"].replaceAll(`img/${n}.svg`, `img/${n}.${ext}`); } else files[`img/${n}.svg`] = art(k.art, seed + i * 31, k.colors, i === 0 ? 1600 : 1200, i === 0 ? 1200 : 1200);
  }
  return files;
}
