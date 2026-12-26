// "Gør det, jeg siger": find den rigtige byggetegning, den rigtige del af Tegning, og afgør om en ordre handler om huset.
// Rene funktioner uden AI, så det sker med det samme. Bruges af voice.js, tegning-voice.js og chatten.
import { wish } from "./say.js";

export const norm = (s) => String(s || "").toLowerCase().replace(/(\d)\s*-?\s*d(?![\p{L}\d])/gu, "$1d").replace(/(?<!\p{L})(bygge|arkitekt|hus|plan|bygnings|ingeniør)[ -](?=(?:tegning|beregning)\p{L}*)/gu, "$1").replace(/[.!?,;:"'“”’]+/g, " ").replace(/\s+/g, " ").trim();
const HEN = "(?:åbn|åben|vis|find|hent|se|tag|giv|kom|kast|smid|send|før|bring|hop|spring|gå|skift|naviger|lad|sæt|put|træk|start)";
const START = new RegExp(`^(?:jarvis )?(?:(?:kan|vil|gider) du |prøv (?:lige )?at |jeg vil (?:gerne )?(?:have )?(?:at du )?)?(?:lige )?(?:${HEN}|jeg vil (?:gerne )?(?:se|ind|over|hen|tilbage)|hvor er|hvor blev)(?!\\p{L})`, "u");
const STAERK = /(?<!\p{L})(?:byggetegning|hustegning|plantegning|arkitekttegning|bygningstegning)\p{L}*|(?<!\p{L})(?:huset|hus|projektet|projekt|boligen|byggeprojekt\p{L}*)(?!\p{L})/u;
const SVAG = /(?<!\p{L})(?:tegning|tegningen|tegninger|tegningerne)(?!\p{L})/u;
const ORDEN = [[/(?<!\p{L})(?:sidste|seneste|senest|nyeste|sidst)(?!\p{L})/u, 0], [/(?<!\p{L})(?:forrige|næstsidste|næst sidste|den før)(?!\p{L})/u, 1], [/(?<!\p{L})(?:første|ældste)(?!\p{L})/u, -1]];
const MINDE = /(?<!\p{L})(?:jeg|vi|du|den) (?:lige |sidst |senest |netop )?(?:lavede|har lavet|tegnede|har tegnet|bad|har bedt|fik|arbejdede|var i gang|sad med|havde)(?!\p{L})|(?<!\p{L})fra (?:i går|i dag|før|tidligere|sidst|i morges)(?!\p{L})/u;
const FYLD = new Set("den det de en et min mit mine jeg du vi har havde bad bedt om dig lige sidst lavede lavet tegnede tegnet fik inde på i af til fra med der som hedder navnet kaldet over under ind ud frem op igen mig os der lærred lærredet bordet bord tegning tegningen tegninger byggetegning byggetegningen byggetegninger hustegning hustegningen plantegning plantegningen arkitekttegning arkitekttegningen hus huset projekt projektet boligen sidste seneste nyeste forrige første ældste gang nu tak for også og er var blev hvor at kan vil skal går gik gå se vis find åbn åben hent tag giv kom kast smid send hop spring skift gerne have 3d 2d".split(" "));

/** Dele af Tegning, man kan bede om ved navn. Rækkefølgen betyder noget: "byggetegninger" før "plan". */
const DELE = [
  ["sider", /byggetegning\p{L}*|arkitekttegning\p{L}*|bygningstegning\p{L}*|fra alle sider|alle (?:fire )?sider/u, "Byggetegninger"],
  ["saet", /tegningssæt\p{L}*/u, "Tegningssæt"], ["ansoeg", /byggeansøgning\p{L}*/u, "Byggeansøgning"],
  ["ing", /ingeniør\p{L}*|statik\p{L}*|statisk\p{L}*|bæreevne\p{L}*|konstruktionsberegning\p{L}*/u, "Ingeniør"],
  ["3d", /(?<![\p{L}\d])(?:3d|tre d|tredimension\p{L}*)(?!\p{L})/u, "3D"],
  ["facader", /facade\p{L}*/u, "Facader"], ["snit", /(?<!\p{L})(?:snit|snittet|snittene|tværsnit\p{L}*|længdesnit\p{L}*)(?!\p{L})/u, "Snit"],
  ["tag", /(?<!\p{L})(?:taget|tagplan\p{L}*|tagkonstruktion\p{L}*)(?!\p{L})/u, "Tag"],
  ["inst", /installation\p{L}*|(?<!\p{L})(?:el|vvs|ventilation\p{L}*)(?:plan\p{L}*|tegning\p{L}*)?(?!\p{L})/u, "Installationer"], ["kloak", /kloak\p{L}*|afløbsplan\p{L}*/u, "Kloak"],
  ["indret", /indretning\p{L}*|møbler\p{L}*/u, "Indretning"], ["forbedr", /planløsning\p{L}*/u, "Planløsning"],
  ["vtyper", /vægtype\p{L}*/u, "Vægtyper"], ["opslag", /vægopslag\p{L}*/u, "Vægopslag"], ["skema", /(?<!\p{L})(?:skema\p{L}*|dørskema\p{L}*|vinduesskema\p{L}*)(?!\p{L})/u, "Skemaer"],
  ["rum", /rumliste\p{L}*|rumoversigt\p{L}*/u, "Rum"], ["tilbyg", /tilbygning\p{L}*/u, "Tilbygning"], ["eksport", /eksport\p{L}*/u, "Eksport"],
  ["build", /(?<!\p{L})(?:udseende\p{L}*|materialer\p{L}*)(?!\p{L})/u, "Udseende"],
  ["plan", /(?<!\p{L})(?:planen|plan|grundplan\p{L}*|plantegning\p{L}*|ovenfra|2d)(?!\p{L})/u, "Plan"],
];
export const DEL_NAVN = Object.fromEntries(DELE.map(([k, , n]) => [k, n]));
/** Hvilken del af Tegning nævnes? ("3d", "facader", "ing" …) eller "". */
export function tegningDel(text) { const t = norm(text); for (const [k, re] of DELE) if (re.test(t)) return k; return ""; }

const navnOrd = (t) => norm(t).split(" ").filter((w) => w.length >= 3 && !FYLD.has(w) && !/^\d+$/.test(w));
const kendeOrd = (p) => norm([p.name, p.model?.site?.adresse, p.model?.meta?.adresse, p.model?.meta?.objekt?.navn, p.model?.meta?.objekt?.type].filter(Boolean).join(" ")).split(" ");
const ligner = (w, k) => k === w || (w.length >= 4 && (k.startsWith(w) || w.startsWith(k) && k.length >= 4)) || (w.length >= 5 && k.length >= 5 && w.replace(/(?:erne|ene|en|et|er|e)$/, "") === k.replace(/(?:erne|ene|en|et|er|e)$/, ""));

/**
 * "Find den sidste byggetegning, jeg bad om" · "åbn tegningen af carporten" · "vis huset på Tingvejen i 3D".
 * projects = state.settings.cadProjects (nyeste først eller med updated), currentId = det åbne projekt,
 * aaben = der ligger en tegning åben, som ikke er gemt som projekt endnu, side = den side, der lytter med.
 * → null (ikke en ordre om at finde en tegning) · { ingen: true, say } · { id, navn, pane, say }
 */
export function findTegning(text, { projects = [], currentId = null, aaben = false, side = "", now = Date.now() } = {}) {
  const t = norm(wish(text)); if (!t || t.length > 140 || !START.test(t)) return null;
  const staerk = STAERK.test(t), svag = SVAG.test(t); if (!staerk && !svag) return null;
  if (/(?<!\p{L})(?:ny|nyt|nye|en ny|et nyt)(?!\p{L})/u.test(t) || /(?<!\p{L})(?:hus|tegning) på \d/u.test(t)) return null;      // "tegn et nyt hus" er ikke at finde
  const orden = ORDEN.find(([re]) => re.test(t))?.[1], minde = MINDE.test(t), ord = navnOrd(t.replace(START, "")).filter((w) => !tegningDel(w));
  const liste = [...projects].filter((p) => p?.model).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const medNavn = ord.length ? liste.map((p) => [p, ord.filter((w) => kendeOrd(p).some((k) => ligner(w, k))).length]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]) : [];
  const navngivet = ord.length > 0 && /(?:tegning\p{L}*|projekt\p{L}*|huset|hus) (?:af|med|der hedder|som hedder|til|fra|på|over|kaldet)(?!\p{L})/u.test(t);
  if (!staerk && orden === undefined && !minde && !medNavn.length && !navngivet) return null;                                                 // "åbn tegning" = bare siden
  if (!staerk && ["bord", "laerred"].includes(side) && !medNavn.length && !navngivet) return null;                                              // "vis den sidste tegning" på Bordet er Bordets egen
  if (staerk && orden === undefined && !minde && !medNavn.length && !/(?:byggetegning|hustegning|arkitekttegning|bygningstegning|plantegning)\p{L}*|projektet|huset/u.test(t)) return null;
  const pane = tegningDel(t.replace(/plantegning\p{L}*|byggetegning\p{L}*|arkitekttegning\p{L}*|bygningstegning\p{L}*/gu, " ")), i = /i går/.test(t) ? 1 : /i dag|i morges/.test(t) ? 0 : null;
  if (!liste.length) return aaben ? { id: null, navn: "tegningen", pane, say: "Her er din tegning." } : { ingen: true, say: "Du har ingen byggetegninger endnu. Sig fx: tegn et hus på 140 kvadratmeter med fire værelser." };
  const dag = (ts) => Math.floor((new Date(now).setHours(0, 0, 0, 0) - new Date(ts || 0).setHours(0, 0, 0, 0)) / 864e5);
  const pkt = (n) => String(n).replace(/[. ]+$/, "");
  let p = null, note = "";
  if (medNavn.length) p = medNavn[0][0];
  else if (ord.length && orden === undefined && !minde && (navngivet || liste.length > 1)) return { ingen: true, say: `Jeg fandt ingen tegning med “${ord.join(" ")}”. ${liste.length > 1 ? "De nyeste er" : "Du har"} ${liste.slice(0, 3).map((x) => pkt(x.name)).join(", ")}.` };
  if (!p && i !== null) { p = liste.find((x) => dag(x.updated) === i) || null; if (!p) note = ` Jeg fandt ingen fra ${i ? "i går" : "i dag"}, så her er den nyeste.`; }
  if (!p) p = orden === 1 ? liste.find((x) => x.id !== currentId && x !== liste[0]) || liste[1] || liste[0] : orden === -1 ? liste.at(-1) : orden === 0 || minde ? liste[0] : liste.find((x) => x.id === currentId) || liste[0];
  return { id: p.id, navn: p.name, pane, say: `Her er ${pkt(p.name)}${pane ? " – " + DEL_NAVN[pane] : ""}.${note}` };
}

const RET = /^(?:flyt|sæt|indsæt|tilføj|fjern|slet|gør|lav|tegn|ret|ændr|skift|byt|byg|drej|spejl|forlæng|forkort|udvid|formindsk|forstør|del|slå|læg|mal|indret|møbler|omdøb|kald|beregn|regn|tjek|kontroll?er|dimensioner|vis|åbn|åben|gå|hop|kast|find|giv)(?!\p{L})/u;
const HUSORD = /(?<!\p{L})(?:huset|husets|boligen|byggetegning\p{L}*|arkitekttegning\p{L}*|bygningstegning\p{L}*|plantegning\p{L}*|hustegning\p{L}*|facade\p{L}*|snittet|tagkonstruktion\p{L}*|taget|tagets|ydervæg\p{L}*|skillevæg\p{L}*|væggen|væggene|vægge|vinduet|vinduerne|vindue|døren|dørene|terrassedør\p{L}*|stuen|køkkenet|badeværelset|soveværelset|børneværelset|værelserne|entréen|entreen|bryggerset|gangen|kontoret|carporten|tilbygningen|1 sal|første sal|etagen|statik\p{L}*|ingeniørberegning\p{L}*|bæreevne\p{L}*|3d tegning\p{L}*|rummene|grunden|skel\p{L}*)(?!\p{L})/u;
/** Handler ordren om hustegningen (så Jarvis skal hoppe over i Tegning og gøre det dér)? */
export function omTegning(text) {
  const t = norm(wish(text)); if (!t || t.length > 260) return false;
  if (/^(?:tegn|lav|design|byg|opret|skits) (?:mig )?(?:en|et) (?!ny)/u.test(t) && !/byggetegning|arkitekttegning|ingeniørberegning|statik/u.test(t)) return false;   // "tegn en raket" hører til andre steder
  return RET.test(t) && HUSORD.test(t);
}

const NYTHUS = /^(?:tegn|lav|design|byg|opret|skits) (?:mig )?(?:et|en) (?:\p{L}+ ){0,2}(?:hus|sommerhus|parcelhus|rækkehus|typehus|træhus|lejlighed|villa|bolig|anneks|carport|garage|skur|tilbygning|badeværelse|køkken|værelse|stue)(?!\p{L})/u;
/** "Tegn et hus på 140 kvadratmeter" – en ny tegning. */
export const nytHus = (text) => NYTHUS.test(norm(wish(text)));

const SPOERG = /^(?:hvad|hvem|hvornår|hvorfor|hvordan|hvilke[nt]?|hvor (?:meget|mange|lang|stor)|er der|er det|kan man|må man|fortæl|forklar)(?!\p{L})/u;
/** Et almindeligt spørgsmål, som ikke handler om tegningen → chatten skal svare, ikke Tegning. */
export const erSnak = (text) => { const t = norm(wish(text)); return SPOERG.test(t) && !HUSORD.test(t) && !/tegning|kvadratmeter|m2|areal|rum|væg|mål/u.test(t); };

/**
 * Én sætning sagt i Tegning → hvad skal der ske?
 *   { ja } / { nej }         svar på "Skal ændringen udføres?"
 *   { undo } / { redo }
 *   { pane }                 vis en anden del (3D, facader, ingeniør …)
 *   { besked, ny }           ret tegningen (ny = start en ny tegning)
 */
export function tegningOrdre(text, { harVaegge = true, dialog = false } = {}) {
  const besked = wish(text).trim(), t = norm(besked); if (!t) return null;
  if (dialog && /^(?:ja|jo|jep|ok|okay|udfør|gør det|det er (?:fint|rigtigt|godt)|ja tak|kør|bare gør det)(?: tak| da| bare)?$/u.test(t)) return { ja: true };
  if (dialog && /^(?:nej|nix|annull?er|stop|lad være|ikke alligevel|nej tak)$/u.test(t)) return { nej: true };
  if (/^(?:nej )?(?:fortryd|undo|gå (?:et skridt )?tilbage|det var forkert|fjern det (?:igen|sidste)|fortryd (?:det|den)(?: sidste)?(?: ændring)?|ikke sådan)$/u.test(t)) return { undo: true };
  if (/^(?:gendan|gør (?:det )?om igen|fortryd fortryd|redo|sæt det tilbage igen)$/u.test(t)) return { redo: true };
  const del = tegningDel(t);
  if (del && new RegExp(`^(?:${HEN}|jeg vil (?:gerne )?se|tilbage)(?!\\p{L})`, "u").test(t) && t.split(" ").length <= 10 && !/\d\s*(?:cm|mm|m|meter|kvadratmeter)(?!\p{L})|(?<!\p{L})(?:flyt|tilføj|fjern|slet|større|mindre|bredere|smallere|højere|lavere|ny|nyt)(?!\p{L})/u.test(t)
    ) return { pane: del };
  // "Lav arkitekttegninger", "tegn huset fra alle sider" → byggetegningerne (uden mål i sætningen er det ikke en ændring af huset)
  if (del === "sider" && /^(?:lav|tegn|vis|giv|udarbejd|generer)(?!\p{L})/u.test(t) && !/\d/.test(t) && !/(?<!\p{L})(?:ny|nyt|nye)(?!\p{L})/u.test(t)) return { pane: "sider" };
  return { besked, ny: !harVaegge || NYTHUS.test(t) || /^(?:tegn|lav|design|byg|opret|start) (?:mig )?(?:et|en) (?:helt )?(?:nyt|ny)(?!\p{L})/u.test(t) };
}
