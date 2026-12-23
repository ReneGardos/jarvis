// Flere ønsker i én sætning, uden AI: "tegn en strand med en palme og en båd", "tegn et hus, et træ og en sol, og få solen til at stå op".
// Sætningen deles i led, og hvert led udføres oven på det forrige. Forstås bare ét led ikke, røres intet, og AI'en får hele sætningen. Ren funktion.
import { applyOps } from "./sketch.js";
import { LIB, quickDraw } from "./sketch-lib.js";
import { quickBack } from "./sketch-back.js";
import { quickDrawMove } from "./sketch-move.js";

const VERB = /^(?:tegn|tegne|lav|lave|tilføj|sæt|indsæt|læg|kom|gør|farv|mal|flyt|ryk|skub|drej|vip|spejlvend|vend|slet|fjern|få|lad|stop|skift|kopiér|kopier|gruppér|grupper|del|saml|send|placer)(?= )/;
const COUNTED = /^(?:en|et|én|ét|to|tre|fire|fem|seks|syv|otte|ni|ti|nogle|et par|mange|\d{1,2}) /;
const NEAR = /^(.*(?:ved siden af|foran|bagved|bag|over|under|oven på|ovenpå))(?: (?:den|det|dem))?$/;
/**
 * run(led, scene) → { ops, say, name } eller null er de almindelige hurtige kommandoer.
 * → { scene, says, names, acts } eller null.
 */
export function quickChain(text, scene, run) {
  const raw = String(text || "").toLowerCase().replace(/["“”']/g, "").replace(/\s+/g, " ").trim().replace(/^(?:jarvis,? )?(?:kan du |vil du |prøv at )?(?:lige )?/, "");
  const bits = [], seps = [];
  let rest = raw, m;
  while ((m = /\s*[,.;!]+\s*(?:(?:og |så |derefter |bagefter )+)?|\s+(?:og så|og|med|derefter|bagefter)\s+/.exec(rest))) { bits.push(rest.slice(0, m.index).trim()); seps.push(/^\s*[,.;!]/.test(m[0]) ? " og " : ` ${m[0].trim()} `); rest = rest.slice(m.index + m[0].length); }
  if (rest.trim()) bits.push(rest.trim());
  if (bits.length < 2 || bits.length > 14 || bits.some((b) => !b)) return null;
  let sc = scene, drew = false; const says = [], names = [];
  const step = (seg) => {
    let t = seg.replace(/^(?:så|også) /, "");
    const near = sc.last && NEAR.exec(t); if (near && sc.objects?.[sc.last]) t = `${near[1]} ${sc.last}`;   // "… og et træ ved siden af" = ved siden af det sidste
    if (says.length && !VERB.test(t) && / til at \S/.test(t)) t = `få ${t}`;      // "få solen til at stå op og bilen til at køre"
    const noun = COUNTED.test(t);
    if (!VERB.test(t) && !(noun && drew) && names.length === 0 && !says.length) return null;
    if (noun) t = `tegn ${t}`;
    return quickBack(t) || quickDrawMove(t, sc) || quickDraw(t, sc) || run(t, sc);
  };
  for (let i = 0; i < bits.length;) {
    let hit = null, used = 0;
    for (let n = Math.min(4, bits.length - i); n >= 1 && !hit; n--) {      // længste led først: "himmel og græs", "gruppér huset og træet"
      if (n === bits.length) continue;
      const seg = bits.slice(i, i + n).reduce((a, b, j) => a + (j ? seps[i + j - 1] : "") + b, "");
      hit = step(seg); used = n;
    }
    if (!hit) return null;
    const r = applyOps(sc, hit.ops), made = (hit.ops.objects || []).map((o) => o.name).filter((n) => r.scene.objects[n]);
    sc = { ...r.scene, last: hit.name || r.scene.last };
    if (made.length || hit.ops.back) drew = true;
    names.push(...(made.length ? made : hit.names || [hit.name]).filter(Boolean)); says.push(hit.say); i += used;
  }
  // mange store ting på én gang: gør de nye mindre, så de kan stå ved siden af hinanden
  const fresh = [...new Set(names)].filter((n) => sc.objects[n] && !scene.objects?.[n]);
  const onGround = fresh.filter((n) => !LIB[n.replace(/\d+$/, "")]?.spot), sum = onGround.reduce((a, n) => a + sc.objects[n].w + 20, 0);
  const row = onGround.map((n) => sc.objects[n]).sort((a, b) => a.x - b.x), crowded = row.some((f, i) => i && f.x < row[i - 1].x + row[i - 1].w - 1);
  if ((sum > 960 || crowded) && onGround.length > 1 && !(scene.shapes || []).length && !/(?:^| )(?:foran|bag|bagved|på|ovenpå|under|over|i)(?= )/.test(raw.replace(/på himlen|i midten/g, ""))) {
    const k = Math.min(1, 960 / sum); let x = (1000 - sum * k) / 2 + 10 * k;
    const order = [...onGround].sort((a, b) => sc.objects[a].x - sc.objects[b].x);
    sc = applyOps(sc, { transform: order.map((name) => { const f = sc.objects[name], w = f.w * k, h = f.h * k, to = [x + w / 2, f.y + f.h - h / 2]; x += w + 20 * k; return { name, scale: k, to }; }) }).scene;
  }
  return { scene: sc, says, names: [...new Set(names)].filter((n) => sc.objects[n]), moved: (sc.acts || []) !== (scene.acts || []) && JSON.stringify(sc.acts || []) !== JSON.stringify(scene.acts || []) };
}
