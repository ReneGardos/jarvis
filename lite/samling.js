// Værktøjerne samlet i familier. Menuen ("Mere"), sidemenuen og linjen øverst på siderne bygger alle på denne liste.
// index.html er stadig registret over værktøjer (navn, ikon, hjælpetekst). Et værktøj, der ikke står i en familie her,
// får sin egen familie med navnet på sin gruppe i index.html – så nye værktøjer forsvinder aldrig.
//
// Felter: id, cat (afsnit i menuen), navn, ikon, linje (hvad kan man), alle (værktøjer i rækkefølge),
// kort (egne, korte navne på fanerne), hub (true = familien har en oversigtsside i stedet for en egen side).

export const KATEGORIER = ["Dig", "Virksomhed", "Byggeri og bolig", "Skab", "Viden og hjælp", "Jarvis"];

/** To indgange til præcis den samme side: kun den ene vises. */
export const DUBLET = { agents: "company" };

export const FAMILIER = [
  { id: "f-dag", cat: "Dig", navn: "Din dag", ikon: "calendar", linje: "Det vigtigste nu, opgaver og regninger", alle: ["dag", "status", "tasks", "bills"], kort: { dag: "I dag", status: "Status" } },
  { id: "f-post", cat: "Dig", navn: "Post", ikon: "mail", linje: "Alle konti samlet, og svar i din stil", alle: ["indbakke", "mail", "reply"], kort: { indbakke: "Samlet indbakke", mail: "Mail", reply: "Svar på besked" } },
  { id: "f-samtale", cat: "Dig", navn: "Telefon og møder", ikon: "headset", linje: "Jarvis ringer, tager telefonen og skriver referat", alle: ["telefon", "meeting"] },
  { id: "f-job", cat: "Dig", navn: "Jobsøgning", ikon: "briefcase", linje: "Find job, ansøg og send", alle: ["job"] },

  { id: "f-firma", cat: "Virksomhed", navn: "Firma", ikon: "building", linje: "Kunder, tilbud, faktura og rengøring", alle: ["firma", "rengtilbud", "rengtjek"], kort: { firma: "Overblik", rengtilbud: "Rengøringstilbud", rengtjek: "Rengøringstjekliste" } },
  { id: "salg", cat: "Virksomhed", navn: "Salg", ikon: "trend", linje: "Find kunder, følg op og hold øje med konkurrenter", alle: ["venter", "leads", "mineleads", "konvertering", "annoncer", "annonceom"], hub: true },
  { id: "f-marketing", cat: "Virksomhed", navn: "SUCCESS MARKETING", ikon: "megaphone", linje: "AI-bureau: kampagner, opslag, SEO og leads", alle: ["marketing"] },

  { id: "f-tegning", cat: "Byggeri og bolig", navn: "Tegning", ikon: "cube", linje: "Hus i 2D og 3D, og byggesag ud fra en adresse", alle: ["tegning", "byggesag"], kort: { tegning: "Tegn" } },
  { id: "f-lab", cat: "Byggeri og bolig", navn: "Engineering Lab", ikon: "gear", linje: "Maskiner, stål og træ: 3D, beregning og tegninger", alle: ["lab"] },
  { id: "f-print", cat: "Byggeri og bolig", navn: "3D-print", ikon: "box", linje: "Byg med ord, og send til printeren", alle: ["print3d"] },
  { id: "f-bolig", cat: "Byggeri og bolig", navn: "Bolig", ikon: "home", linje: "Marked, købscases og dine egne ejendomme", alle: ["bolig", "ejendomme"] },
  { id: "f-teknik", cat: "Byggeri og bolig", navn: "Teknik og reparation", ikon: "eye", linje: "Tag et billede: hvad er det, og hvad er der galt?", alle: ["teknik", "teknikfejl", "teknikviden"] },
  { id: "f-beregn", cat: "Byggeri og bolig", navn: "Beregnere", ikon: "ruler", linje: "Byggeri, materialer, moms og lån",
    alle: ["build", "uvaerdi", "varmetab", "tag", "trappe", "materialer", "beton", "gulv", "maling", "terrasse", "fald", "dagslys", "ventilation", "co2", "moms", "timepris", "laan"] },

  { id: "f-web", cat: "Skab", navn: "Web og apps", ikon: "code", linje: "Byg, udgiv og tjek hjemmesider og apps", alle: ["code", "apps", "pages", "seo"], kort: { apps: "GitHub-apps" } },
  { id: "f-tekst", cat: "Skab", navn: "Dokumenter", ikon: "file", linje: "Tal eller skriv, og få det færdigt til print", alle: ["skriv", "docs", "dokument", "forretningsplan"], kort: { docs: "Mine dokumenter", dokument: "Med ét ønske" } },
  { id: "f-design", cat: "Skab", navn: "Design og billeder", ikon: "image", linje: "Flyers, opslag, CV og AI-billeder", alle: ["grafik", "images"] },
  { id: "f-video", cat: "Skab", navn: "Video og animation", ikon: "play", linje: "Tegn med stemmen, animér og lav YouTube", alle: ["laerred", "animationer", "youtube"], kort: { youtube: "YouTube" } },
  { id: "f-bord", cat: "Skab", navn: "Bordet", ikon: "grid", linje: "Træk tegning, 3D, graf og PDF frem med stemmen", alle: ["bord"] },

  { id: "f-research", cat: "Viden og hjælp", navn: "Research og viden", ikon: "search", linje: "Mange kilder med kontrol, og det Jarvis har lært", alle: ["intel", "know"] },
  { id: "hjaelp", cat: "Viden og hjælp", navn: "Jura og tjek", ikon: "scale", linje: "Lov, aftaler, klager, svindel og firmaer", alle: ["jura", "lovopslag", "aftaletjek", "klagebrev", "minesager", "svindel", "firmatjek"], hub: true },
  { id: "f-invest", cat: "Viden og hjælp", navn: "Investering", ikon: "chart", linje: "Marked, dine papirer og målte bud", alle: ["invest", "investbud", "aktier", "kursalarm", "traderscan", "tidsmaskine", "papirkonto"], kort: { invest: "Overblik" } },

  { id: "f-agenter", cat: "Jarvis", navn: "Agenter", ikon: "bot", linje: "Ansatte agenter, rutiner og genveje", alle: ["company", "routines", "shortcuts"], kort: { company: "Agenter" } },
  { id: "f-styring", cat: "Jarvis", navn: "Styring", ikon: "cpu", linje: "Computere, skyen og apparaterne derhjemme", alle: ["computer", "enheder", "skycomputer", "hjemmet"] },
  { id: "f-forbind", cat: "Jarvis", navn: "Forbindelser", ikon: "key", linje: "Mail, bank, kalender, GitHub og Mac", alle: ["forbindelser", "forbind"], kort: { forbindelser: "Alle forbindelser", forbind: "Trin for trin" } },
  { id: "f-indstil", cat: "Jarvis", navn: "Indstillinger", ikon: "gear", linje: "Konto, stemme, udseende og brugere", alle: ["more", "voice", "account", "users"], kort: { more: "Generelt", voice: "Stemme" } },
  { id: "f-udvikling", cat: "Jarvis", navn: "Jarvis udvikler sig", ikon: "spark", linje: "Bed om ændringer, og se nye forslag", alle: ["dev", "improve"] },
];

/** Andre ord, folk søger med. */
export const ORD = {
  tegning: "cad hus plan arkitekt", code: "hjemmeside website kode app byg", apps: "github", mail: "email e-mail gmail outlook", indbakke: "email e-mail kalender", reply: "sms messenger besked",
  tasks: "påmindelse todo huskeliste", bills: "betaling giro e-boks", meeting: "referat optagelse", telefon: "opkald ring", firma: "kunde faktura tilbud medarbejder",
  images: "foto billede redigér", grafik: "canva plakat logo flyer", skriv: "brev tekst diktér pdf", docs: "filer pdf", laan: "bolig rente", moms: "skat", more: "opsætning tema udseende backup",
  voice: "lyd tale stemme klon", account: "login adgangskode nøgler", users: "familie adgang", computer: "mac pc skærm fjernstyring", enheder: "tv lys højttaler sonos smart home", hjemmet: "kamera alarm",
  invest: "aktier krypto bitcoin", jura: "advokat lov", svindel: "phishing scam", print3d: "printer stl", bolig: "hus købe boligkort", ejendomme: "udlejning", know: "br18 hukommelse lær", lab: "maskine stål gear",
  forbind: "bank kalender sms", routines: "automatik automatisk", dev: "ret jarvis selvudvikling",
};

const fold = (s) => String(s || "").toLowerCase().normalize("NFC");

/** Menuens afsnit med familier. defaults = [{cat, items:[{tool, navn, tip, ikon}]}] fra index.html. Ren funktion.
 *  Ukendte værktøjer samles i en familie, der hedder som deres gruppe, og lægges i det afsnit, der ligner, ellers under Skab. */
export function saml(defaults, { hidden = [], custom = [] } = {}) {
  const by = new Map(defaults.flatMap((c) => c.items.map((i) => [i.tool, { ...i, gruppe: c.cat }])));
  const skjul = new Set(hidden), brugt = new Set(Object.keys(DUBLET)), ud = KATEGORIER.map((cat) => ({ cat, items: [] }));
  for (const f of FAMILIER) {
    const alle = f.alle.filter((t) => by.has(t));
    alle.forEach((t) => brugt.add(t));
    const vis = alle.filter((t) => !skjul.has(t)).map((t) => ({ ...by.get(t), kort: f.kort?.[t] || by.get(t).navn }));
    if (vis.length) ud.find((k) => k.cat === f.cat).items.push({ ...f, tool: f.id, alle: vis });
  }
  for (const c of defaults) {
    const nye = c.items.filter((i) => !brugt.has(i.tool) && !skjul.has(i.tool));
    if (!nye.length) continue;
    const hjem = FAMILIER.find((f) => c.items.some((i) => f.alle.includes(i.tool)));
    const k = ud.find((x) => x.cat === (KATEGORIER.includes(c.cat) ? c.cat : hjem?.cat || "Skab"));
    k.items.push({ id: "g-" + c.cat, tool: "g-" + c.cat, cat: k.cat, navn: c.cat, ikon: nye[0].ikon, linje: nye[0].tip || "", alle: nye.map((i) => ({ ...i, kort: i.navn })) });
  }
  if (custom.length) ud.push({ cat: "Mine genveje", items: custom.map((c) => ({ id: c.id, tool: c.id, custom: c, alle: [] })) });
  return ud.filter((k) => k.items.length);
}

/** Hvilken familie hører en side til? */
export const familieFor = (tool) => FAMILIER.find((f) => f.id === tool || f.alle.includes(DUBLET[tool] || tool)) || null;
/** Familiens forside: oversigten, ellers det første værktøj. */
export const forsideFor = (f) => (f.hub ? f.id : f.alle[0]?.tool || f.alle[0]);
export const HUBS = FAMILIER.filter((f) => f.hub).map((f) => f.id);

/** Faner øverst på siden: de af familiens værktøjer, der er rigtige sider. Under to = ingen linje. Ren funktion. */
export function faner(tab, { sider, maa = () => true, navn = (t) => t }) {
  const f = familieFor(tab);
  if (!f || f.hub) return null;
  const alle = f.alle.filter((t) => sider.includes(t) && maa(t)).map((t) => ({ tool: t, navn: f.kort?.[t] || navn(t) }));
  const nu = DUBLET[tab] || tab;
  return alle.length > 1 && alle.some((x) => x.tool === nu) ? { navn: f.navn, nu, alle } : null;
}

/** Passer et værktøj til søgningen? Alle ord skal findes i navn, tip, familie eller andre ord. */
export function passer(q, item, fam) {
  const t = fold([item.navn, item.kort, item.tip, fam?.navn, ORD[item.tool]].join(" "));
  return fold(q).split(/\s+/).filter(Boolean).every((o) => t.includes(o));
}

/** Et rigtigt tal på familien, når der er noget at gøre. Ingen tal = ingen mærkat. Ren funktion. */
export function maerke(id, state, now = new Date()) {
  if (id === "f-dag") {
    const slut = new Date(now); slut.setHours(23, 59, 59, 999);
    const aabne = (state.tasks || []).filter((t) => !t.done), sen = aabne.filter((t) => t.due && new Date(t.due) < now).length;
    if (sen) return { tekst: `${sen} over tid`, slags: "bad" };
    const idag = aabne.filter((t) => t.due && new Date(t.due) <= slut).length;
    if (idag) return { tekst: `${idag} i dag`, slags: "warn" };
    return aabne.length ? { tekst: `${aabne.length} ${aabne.length === 1 ? "åben opgave" : "åbne opgaver"}`, slags: "" } : null;
  }
  if (id === "f-firma") {
    const n = (state.business?.invoices || []).filter((i) => i.status === "sendt").length;
    return n ? { tekst: `${n} ubetalt${n === 1 ? "" : "e"}`, slags: "" } : null;
  }
  return null;
}
