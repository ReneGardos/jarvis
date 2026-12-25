import test from "node:test";
import assert from "node:assert/strict";
import { boardIntent, cleanPlan, emptyBoard, newPanel, norm } from "../bord.js";
import { indhold } from "../bord-om.js";
import { applyOps, emptyScene } from "../sketch.js";
import { expandLib } from "../sketch-lib.js";
import { formOf } from "../form3d-lib.js";
const scene = applyOps(emptyScene(), expandLib({ lib: [{ kind: "raket", name: "raket", box: [300, 50, 200, 500] }] }, emptyScene())).scene;
const P = { tegning: { kind: "tegning", title: "Raket", scene }, model: { kind: "model", title: "Raket", form: formOf("raket") }, graf: { kind: "graf", title: "Salg", chart: { type: "bar", items: [["Jan", 10], ["Feb", 20]] } }, dok: { kind: "dok", title: "Priser", doc: { title: "Priser", sections: [{ title: "Vinduer", md: "500 kr." }] } }, svar: { kind: "svar", title: "Svar", md: "tekst" } };
const it = (k, t) => { const o = boardIntent(t, newPanel(emptyBoard(), P[k]).board)?.[0]; return !o ? "" : o.op === "omdan" ? o.til : o.op === "form" ? "model" : o.op === "mode" ? { "3d": "model", video: "film", "2d": "tegning" }[o.mode] : o.op === "chart" ? "graf" : o.op === "new" && o.kind === "dok" ? "dok" : o.op + ":" + (o.kind || ""); };
test("alt kan blive til alt – uanset hvordan det bliver sagt", () => {
  const L = { tegning: { model: ["jeg vil gerne have den i 3D", "lav det om til en 3D-model", "gør den til 3D", "i 3D", "den skal være i 3D", "omdan den til en model", "den skal kunne printes", "den skal være 10 cm høj", "vis den bagfra", "lav en 3D-model af den", "lav en 3D-model af tegningen", "jeg skal bruge den til min 3D-printer"], design: ["lav den til en plakat", "lav en plakat ud af den", "lav den om til en flot flyer"], holo: ["lav det om til et hologram"], film: ["lav den om til en video"], dok: ["jeg vil have den som pdf"], andet: ["lav den om til en bil", "gør den til en stor grøn traktor"] },
    model: { tegning: ["lav den om til en tegning", "vis den fladt"], film: ["lav den om til en video"], design: ["lav den om til en plakat"], andet: ["lav den om til en hund"], dok: ["lav den om til en pdf"] },
    graf: { graf: ["lav den om til en tabel", "vis den som en lagkage"], design: ["lav den om til en præsentation"], dok: ["lav den om til en tekst", "gør det til en rapport"], model: ["lav den om til 3D"] },
    dok: { design: ["lav det om til en plakat", "gør dokumentet til en præsentation"], graf: ["lav det om til en graf", "lav det om til en tabel"], punkter: ["sæt det op som en liste"] }, svar: { dok: ["lav det om til en pdf"], graf: ["vis det som en tabel"], design: ["lav det om til en flyer"], tegning: ["tegn det"] } };
  for (const [k, m] of Object.entries(L)) for (const [til, s] of Object.entries(m)) for (const t of s) assert.equal(it(k, t), til, `${k}: ${t}`);
});
test("rettelser og nye ting er ikke omdannelser", () => {
  for (const t of ["lav den til en rød", "gør den rød", "gør den til noget helt andet", "gør den større", "sæt et vindue på", "tegn en bil", "gør vinduet blåt", "lav en raket"]) assert.equal(it("tegning", t), "", t);
  assert.equal(it("tegning", "lav en plakat til julefrokosten"), "new:design"); assert.equal(it("tegning", "lav en pdf om rengøring"), "dok"); assert.equal(boardIntent("lav den om til en plakat", emptyBoard())?.[0]?.op === "omdan", false);
  assert.equal(boardIntent("gør den til en stor grøn traktor", newPanel(emptyBoard(), P.tegning).board)[0].hvad, "stor grøn traktor"); assert.equal(boardIntent("lav det om til en tabel", newPanel(emptyBoard(), P.dok).board)[0].type, "table");
});
test("indholdet kommer med over, og AI'en må selv omdanne", () => {
  const b = newPanel(emptyBoard(), P.dok).board; assert.match(indhold(b.panels[0]), /Vinduer\n500 kr\./); assert.match(indhold(newPanel(emptyBoard(), P.graf).board.panels[0]), /Jan: 10/);
  assert.deepEqual(cleanPlan({ do: [{ op: "omdan", id: "p1", til: "design", hvad: "plakat" }, { op: "omdan", id: "p9", til: "graf" }, { op: "omdan", id: "p1", til: "ukendt" }] }, b).do, [{ op: "omdan", id: "p1", til: "design", hvad: "plakat", said: "plakat" }]); assert.ok(norm("I 3D"));
});
