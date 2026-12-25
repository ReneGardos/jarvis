import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../core.js";
import { runControl, controlHelpFor } from "../chat-actions.js";
import { osmTags, overpassQuery, parseOsm, findPlaces } from "../osm.js";
import { meetingIcs, findLead } from "../leads.js";

const OSM = { elements: [
  { type: "node", lat: 56.45, lon: 9.4, tags: { name: "Viborg Tømrer ApS", craft: "carpenter", phone: "+45 86 00 00 00", website: "viborgtomrer.dk", "addr:street": "Håndværkervej", "addr:housenumber": "1", "addr:postcode": "8800", "addr:city": "Viborg" } },
  { type: "way", center: { lat: 56.46, lon: 9.41 }, tags: { name: "Uden Kontakt Snedkeri", craft: "joiner" } },
  { type: "node", tags: { name: "Hansen Byg", "contact:email": "post@hansenbyg.dk", "contact:website": "javascript:alert(1)", email: "" } },
  { type: "node", tags: { name: "viborg tømrer aps" } }, { type: "node", tags: { craft: "carpenter" } } ] };

test("branche → kort-mærker, og forespørgslen indeholder kun tal og kendte mærker", () => {
  assert.deepEqual(osmTags("Tømrere"), [["craft", "carpenter"], ["craft", "joiner"]]); assert.deepEqual(osmTags("en god tandlæge"), [["amenity", "dentist"], ["healthcare", "dentist"]]);
  assert.deepEqual(osmTags("rumraketter"), []);
  const q = overpassQuery([["craft", "carpenter"], ['x"];evil', 'y"]("']], [56.4, 9.3, 56.5, 9.5]);
  assert.match(q, /^\[out:json\]\[timeout:20\];\(nwr\["craft"="carpenter"\]\["name"\]\(56\.40000,9\.30000,56\.50000,9\.50000\);nwr\["xevil"="y"\]/); assert.doesNotMatch(q, /evil'|"\]\(""/);
  assert.equal(overpassQuery([["craft", "carpenter"]], [1, 2, "x", 4]), ""); assert.equal(overpassQuery([], [1, 2, 3, 4]), "");
});

test("kortets svar: navn, kontakt og adresse – uden dubletter, uden navnløse og uden farlige links", () => {
  const p = parseOsm(OSM);
  assert.deepEqual(p.map((x) => x.navn), ["Viborg Tømrer ApS", "Hansen Byg", "Uden Kontakt Snedkeri"]);            // flest kontaktoplysninger først
  assert.equal(p[0].web, "https://viborgtomrer.dk/"); assert.equal(p[0].adresse, "Håndværkervej 1, 8800 Viborg"); assert.equal(p[0].lat, 56.45);
  assert.equal(p[1].email, "post@hansenbyg.dk"); assert.equal(p[1].web, ""); assert.equal(p[2].lat, 56.46);
  assert.deepEqual(parseOsm(null), []); assert.deepEqual(parseOsm({}), []);
});

test("findPlaces: slår området op, spørger kortet og tåler fejl", async () => {
  const kald = [];
  const f = async (url, o) => { kald.push([url, o?.body || ""]); return url.includes("nominatim") ? { ok: true, json: async () => [{ boundingbox: ["56.40", "56.50", "9.30", "9.50"], display_name: "Viborg, Region Midtjylland" }] } : { ok: true, json: async () => OSM }; };
  const r = await findPlaces("tømrer", "Viborg", f);
  assert.equal(r.places.length, 3); assert.equal(r.omraade, "Viborg"); assert.match(kald[0][0], /countrycodes=dk/); assert.match(decodeURIComponent(kald[1][1]), /\(56\.40000,9\.30000,56\.50000,9\.50000\)/);   // syd, vest, nord, øst
  assert.equal((await findPlaces("rumraketter", "Viborg", f)).grund, "ukendt branche"); assert.equal((await findPlaces("tømrer", "", f)).grund, "mangler område");
  assert.equal((await findPlaces("tømrer", "Ingensteder", async () => ({ ok: true, json: async () => [] }))).grund, "ukendt område");
  assert.equal((await findPlaces("tømrer", "Viborg", async () => { throw new Error("net"); })).grund, "kortet svarer ikke");
});

test("fra chatten: kortet bruges først (ingen websøgning), CVR beriger, og firmaer uden for CVR får en advarsel", async () => {
  state.settings.leads = undefined;
  let soegt = 0;
  const cvr = { "viborg tømrer aps": { navn: "Viborg Tømrer ApS", cvr: 1, adresse: "Håndværkervej 1, 8800 Viborg", branche: "Tømrer", ansatte: "5-9", telefon: "", email: "", startdato: "2015", status: "aktiv" } };
  const deps = { isConnected: () => true, places: async () => ({ places: parseOsm(OSM) }), research: { cvr: async (q) => { const c = cvr[q.toLowerCase()]; if (!c) throw new Error("x"); return c; } },
    api: { search: async () => { soegt++; return { answer: "", sources: [] }; } }, applyAction: (a) => `Opgave: ${a.title}` };
  const r = await runControl({ tool: "lead_find", branche: "tømrer", omraade: "Viborg", antal: 2 }, deps);
  assert.ok(r.ok, r.text); assert.equal(soegt, 0); assert.match(r.text, /åbne kortdata/);
  const v = findLead(state.settings.leads.list, "viborg"), h = findLead(state.settings.leads.list, "hansen");
  assert.equal(v.telefon, "+45 86 00 00 00"); assert.equal(v.web, "https://viborgtomrer.dk/"); assert.equal(v.cvr, 1);        // CVR + kortets telefon
  assert.equal(h.email, "post@hansenbyg.dk"); assert.ok(h.ikke_i_cvr); assert.ok(h.why.some((w) => /Ikke fundet i CVR/.test(w)));
  assert.equal(findLead(state.settings.leads.list, "uden kontakt"), null);                                                       // hverken CVR eller kontakt → ikke med
  // kortet tomt → websøgning som før
  state.settings.leads = undefined;
  const r2 = await runControl({ tool: "lead_find", branche: "tømrer", omraade: "Viborg" }, { ...deps, places: async () => ({ places: [] }), api: { search: async () => { soegt++; return { answer: "", sources: [{ title: "Viborg Tømrer ApS | forside" }] }; } } });
  assert.ok(r2.ok, r2.text); assert.equal(soegt, 1); assert.doesNotMatch(r2.text, /kortdata/);
  // møde: status, opgave og kalenderfil – ingen invitation
  const m = await runControl({ tool: "lead_meeting", lead: "viborg", tid: "2026-12-15T10:00" }, deps);
  assert.ok(m.ok, m.text); assert.match(m.text, /lagt som opgave/); assert.match(m.html, /data:text\/calendar/); assert.equal(findLead(state.settings.leads.list, "viborg").status, "moede");
  assert.equal((await runControl({ tool: "lead_meeting", lead: "viborg", tid: "snart" }, deps)).ok, false);
  assert.match(controlHelpFor("book et møde med Hansen Byg"), /lead_meeting/);
});

test("kalenderfilen er gyldig: lokal tid, sluttid, påmindelse og beskyttede tegn", () => {
  const ics = meetingIcs({ titel: "Møde med Hansen, Søn; Co", start: "2026-12-15T10:00", minutter: 45, sted: "Vej 1, Viborg", uid: "abc", nu: new Date("2026-12-08T18:00:00Z") });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/); assert.match(ics, /DTSTART:20261215T100000\r\n/); assert.match(ics, /DTEND:20261215T104500\r\n/); assert.match(ics, /UID:abc@jarvis/);
  assert.ok(ics.includes(String.raw`SUMMARY:Møde med Hansen\, Søn\; Co`), ics); assert.match(ics, /TRIGGER:-PT30M/); assert.match(ics, /END:VCALENDAR$/); assert.match(ics, /DTSTAMP:20261208T180000Z/);
  assert.equal(meetingIcs({ titel: "x", start: "vrøvl" }), "");
});
