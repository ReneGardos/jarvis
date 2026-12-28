// Forretningsmotoren – et automatiseringsforløb som fil til n8n (Import from File). AI'en vælger trin fra en fast liste; koden bygger noderne.
// Filen er slået fra (active: false) og indeholder aldrig adgangskoder. Adresser, der ikke er https, erstattes af et felt, brugeren selv udfylder. Ren kode.
const tx = (v, n = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n), L = (v) => (Array.isArray(v) ? v : []);
export const TRINTYPER = { hent: "henter data fra en adresse", send: "sender data til en adresse", hvis: "går kun videre, hvis et felt passer", saet: "sætter et felt", mail: "sender en mail", vent: "venter et antal timer" };
export const START = { webhook: "når Jarvis eller et andet system kalder det", dagligt: "hver dag på et klokkeslæt", ugentligt: "hver mandag på et klokkeslæt" };
const felt = (v) => tx(v, 40).replace(/[^\p{L}\p{N}_]/gu, "_") || "felt", UDFYLD = "https://example.com/ret-denne-adresse";
/** Udtryk ({{ … }}) fra AI'en fjernes; kun {felt} bliver til et opslag i data. */
const tekst = (v, n = 1500) => { const s = String(v ?? "").slice(0, n).replace(/\{\{|\}\}/g, "").replace(/^=+/, ""); return /\{[\p{L}\p{N}_]+\}/u.test(s) ? "=" + s.replace(/\{([\p{L}\p{N}_]+)\}/gu, (_, f) => `{{ $json.${f} }}`) : s; };
export function rensForloeb(j = {}) {
  const t = L(j.trin).filter((x) => x && TRINTYPER[x.type]).slice(0, 12).map((x) => ({ type: x.type, navn: tx(x.navn, 60) || TRINTYPER[x.type], url: /^https:\/\/[^\s"'<>{}]+$/i.test(x.url || "") ? x.url : "", felt: x.felt ? felt(x.felt) : "", vaerdi: tx(x.vaerdi, 200), til: tx(x.til, 120), emne: tx(x.emne, 160), tekst: String(x.tekst ?? "").slice(0, 1500), timer: Math.max(1, Math.min(720, Math.round(Number(x.timer) || 24))) }));
  return { navn: tx(j.navn, 80) || "Forløb fra Jarvis", formaal: tx(j.formaal, 300), start: START[j.start] ? j.start : "webhook", kl: Math.max(0, Math.min(23, Math.round(Number(j.kl) || 7))), trin: t };
}
/** Det, brugeren selv skal gøre, før forløbet virker. */
export function mangler(f) { const m = []; for (const t of f.trin) { if (["hent", "send"].includes(t.type) && !t.url) m.push(`Adressen i “${t.navn}”`); if (t.type === "mail") m.push(`Afsender og SMTP-login i “${t.navn}”${/@/.test(t.til) || /\{/.test(t.til) ? "" : ", og hvem mailen skal til"}`); if (t.type === "hvis" && !t.felt) m.push(`Feltet i “${t.navn}”`); } return [...new Set(m)]; }
export function tilN8n(forloeb) {
  const f = rensForloeb(forloeb), id = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, brugt = new Set(), unik = (n) => { let x = n, i = 2; while (brugt.has(x)) x = `${n} ${i++}`; brugt.add(x); return x; };
  const sti = f.navn.toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "jarvis";
  const start = f.start === "webhook" ? { type: "n8n-nodes-base.webhook", typeVersion: 2, parameters: { httpMethod: "POST", path: sti, responseMode: "onReceived", options: {} }, webhookId: id(900) }
    : { type: "n8n-nodes-base.scheduleTrigger", typeVersion: 1.2, parameters: { rule: { interval: [f.start === "ugentligt" ? { field: "weeks", triggerAtDay: [1], triggerAtHour: f.kl } : { field: "days", triggerAtHour: f.kl }] } } };
  const node = (t) => ({
    hent: () => ({ type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, parameters: { method: "GET", url: t.url || UDFYLD, options: {} } }),
    send: () => ({ type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, parameters: { method: "POST", url: t.url || UDFYLD, sendBody: true, specifyBody: "json", jsonBody: "={{ JSON.stringify($json) }}", options: {} } }),
    hvis: () => ({ type: "n8n-nodes-base.if", typeVersion: 2, parameters: { conditions: { options: { caseSensitive: false, leftValue: "", typeValidation: "loose" }, conditions: [{ id: "1", leftValue: `={{ $json.${t.felt || "felt"} }}`, rightValue: tekst(t.vaerdi, 200), operator: { type: "string", operation: "equals" } }], combinator: "and" }, options: {} } }),
    saet: () => ({ type: "n8n-nodes-base.set", typeVersion: 3.4, parameters: { assignments: { assignments: [{ id: "1", name: t.felt || "felt", value: tekst(t.vaerdi, 200), type: "string" }] }, includeOtherFields: true, options: {} } }),
    mail: () => ({ type: "n8n-nodes-base.emailSend", typeVersion: 2.1, parameters: { fromEmail: "", toEmail: tekst(t.til, 120), subject: tekst(t.emne, 160), emailFormat: "text", text: tekst(t.tekst), options: {} } }),
    vent: () => ({ type: "n8n-nodes-base.wait", typeVersion: 1.1, parameters: { amount: t.timer, unit: "hours" }, webhookId: id(901) }),
  }[t.type]());
  const nodes = [{ ...start, id: id(1), name: unik("Start"), position: [0, 0] }, ...f.trin.map((t, i) => ({ ...node(t), id: id(i + 2), name: unik(t.navn), position: [(i + 1) * 240, 0] }))], connections = {};
  nodes.slice(0, -1).forEach((n, i) => { connections[n.name] = { main: [[{ node: nodes[i + 1].name, type: "main", index: 0 }]] }; });      // "hvis": første udgang er sand; den anden stopper
  const m = mangler(f); nodes.push({ id: id(500), name: unik("Læs mig"), type: "n8n-nodes-base.stickyNote", typeVersion: 1, position: [0, -260], parameters: { width: 460, height: 220, content: `## ${f.navn}\n${f.formaal}\n\n**Før du slår det til:**\n${(m.length ? m : ["Kør det én gang med testdata"]).map((x) => `- ${x}`).join("\n")}` } });
  return { name: f.navn, nodes, connections, active: false, settings: { executionOrder: "v1" }, pinData: {}, meta: {} };
}
