// Landskab og bevægelse i Lærredets 3D-visning. moveBody er en ren funktion; landscape bygger three.js-ting ud fra BACKS.
import { H } from "./sketch.js";
import { BACKS, GROUND } from "./sketch-back.js";
import { moveFrame } from "./sketch-move.js";

const PATH = new Set(["kør", "gå", "flyv", "svøm", "sejl"]);
/**
 * Hvordan en ting skal flyttes i rummet på tidspunkt k (0–1), i forhold til hvor den står: { dx, dy, dz, yaw, roll, sx, sy }.
 * dy er opad. Ting, der kører/går/flyver, tager en rundtur på jorden (en cirkel ind i billedet) og kigger den vej, de bevæger sig.
 */
export function moveBody(f, a, k, name = "", i = 0) {
  const o = moveFrame(f, a, k, name, i, H), laps = a.laps || 1;
  const body = { dx: o.x + o.w / 2 - f.x - f.w / 2, dy: f.y + f.h / 2 - o.y - o.h / 2, dz: 0, yaw: 0, roll: (-((o.rot || 0) - (f.rot || 0)) * Math.PI) / 180, sx: o.w / f.w, sy: o.h / f.h };
  if (PATH.has(a.act)) {
    const at = moveFrame(f, a, 0.001, name, i, H), start = moveFrame(f, a, 0, name, i, H), dir = Math.sign(at.x - start.x) || 1, v = Math.PI * 2 * ((k * laps) % 1), R = 330 + f.w * 0.3;
    body.dx = dir * R * Math.sin(v); body.dz = -R * (1 - Math.cos(v)); body.yaw = dir * v;
    if (!!o.flip !== !!f.flip) body.sx *= -1;                          // René har sagt den modsatte retning: vend tingen
  }
  if (a.act === "op" || a.act === "ned") body.dz = -700;               // solen står op langt væk, bag jorden
  return body;
}
/**
 * Lever delen, når tingen bevæger sig? → { how, at } – how: "hjul" | "vinge" | "fold" | "ben", at: omdrejningspunktet i tingens 0–100
 * ("" = delens egen midte eller overkant) – ellers null. Ren funktion.
 */
export function partLife(name, act, id) {
  const kind = String(name || "").replace(/\d+$/, "");
  if (act === "kør" && /^fælg/.test(id)) return { how: "hjul" };
  if (act === "gå" && /^ben\d/.test(id) && (kind === "hund" || kind === "menneske")) return { how: "ben" };
  if (["flyv", "svæv"].includes(act) && kind === "fugl" && /^vinge/.test(id)) return { how: "vinge", at: [50, 54] };
  if (["flyv", "svæv"].includes(act) && kind === "sommerfugl" && /^(vinge|prik)/.test(id)) return { how: "fold", at: [50, 50] };
  return null;
}
/** Delens drejning (x, y, z i radianer) på tidspunkt k. side: -1/1 = venstre/højre vinge eller for/bag. Går op i videoens længde. Ren funktion. */
export function partTurn(how, k, laps = 1, side = 1) {
  const T = Math.PI * 2 * laps * k;
  if (how === "hjul") return [0, 0, -T * 5];
  if (how === "ben") return [0, 0, Math.sin(T * 6) * 0.35 * side];
  if (how === "vinge") return [(0.75 + 0.65 * Math.sin(T * 12)) * side, 0, 0];
  if (how === "fold") return [0, (0.55 + 0.5 * Math.sin(T * 12)) * side, 0];
  return [0, 0, 0];
}
/** Er 3D for tungt til telefonen? ms = gennemsnit pr. billede. 0 = fuld, 1 = lavere opløsning, 2 = også uden skygger. Ren funktion. */
export const easier = (ms, level) => (ms > 45 && level < 2 ? level + 1 : level);

/** Ting, der selv lyser (ingen skygge). */
export const glows = (name) => /^(?:sol|måne|stjerne)\d*$/.test(name || "");
/** Farven i horisonten (tåge), så jorden går blødt over i himlen. */
export const hazeOf = (kind) => BACKS[kind]?.sky.at(-1) || "#0b1220";
/** Hvor jorden ligger på lærredet: under det, der står længst nede. Ren funktion. */
export function groundLine(scene) {
  if (!BACKS[scene.back]?.ground) return null;
  const low = scene.shapes.reduce((m, s) => Math.max(m, s.kind === "rect" ? s.y + s.h : s.kind === "circle" ? s.cy + s.r : s.kind === "ellipse" ? s.cy + s.ry : s.points ? Math.max(...s.points.map((p) => p[1])) : 0), 0);
  return Math.max(GROUND, Math.min(H, low));
}

const rnd = (i, k) => { const x = Math.sin(i * 91.7 + k * 217.3) * 24634.6345; return x - Math.floor(x); };
/** Himmel, jord, hav, stjerner, sne og by omkring tegningen. y = jordens højde i rummet. Returnerer en T.Group (tom, hvis der ingen baggrund er). */
export function landscape(T, kind, y) {
  const g = new T.Group(), b = BACKS[kind]; if (!b) return g;
  // himlen: en stor kugle med himlens farver fra top til horisont
  const cv = document.createElement("canvas"); cv.width = 4; cv.height = 256; const c = cv.getContext("2d");
  const gr = c.createLinearGradient(0, 40, 0, b.ground ? 136 : 256); b.sky.forEach((x, i) => gr.addColorStop(i / Math.max(1, b.sky.length - 1), x)); c.fillStyle = gr; c.fillRect(0, 0, 4, 256);
  const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
  const dome = new T.Mesh(new T.SphereGeometry(9000, 24, 32), new T.MeshBasicMaterial({ map: tex, side: T.BackSide, fog: false, depthWrite: false })); dome.position.y = b.ground ? y : 0; g.add(dome);
  const disc = (r, col, yy) => { const m = new T.Mesh(new T.CircleGeometry(r, 64), new T.MeshStandardMaterial({ color: col, roughness: 1, metalness: 0 })); m.rotation.x = -Math.PI / 2; m.position.y = yy; m.receiveShadow = true; g.add(m); return m; };
  if (b.sea) disc(8900, b.sea[0], y - 14);
  if (b.ground) disc(b.sea ? 1300 : 8900, b.ground[0], y - 1);
  const dots = (n, size, col, r0, r1, low) => {
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const a = rnd(i, 1) * Math.PI * 2, r = r0 + rnd(i, 2) * (r1 - r0), e = low + rnd(i, 3) * (Math.PI / 2 - low); p.set([Math.cos(a) * Math.cos(e) * r, (b.ground ? y : 0) + Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r], i * 3); }
    const geo = new T.BufferGeometry(); geo.setAttribute("position", new T.BufferAttribute(p, 3));
    g.add(new T.Points(geo, new T.PointsMaterial({ color: col, size, sizeAttenuation: false, fog: false })));
  };
  if (b.stars) dots(700, 2.2, 0xffffff, 7000, 8000, b.ground ? 0.04 : -Math.PI / 2);
  if (b.flakes) dots(500, 4, 0xffffff, 300, 2600, 0.02);
  if (b.city) for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2, r = 2300 + rnd(i, 1) * 900, h = 300 + rnd(i, 2) * 900, w = 200 + rnd(i, 3) * 160;
    const m = new T.Mesh(new T.BoxGeometry(w, h, w), new T.MeshStandardMaterial({ color: i % 2 ? "#9fb0c2" : "#8c9fb3", roughness: 0.9 })); m.position.set(Math.cos(a) * r, y + h / 2, Math.sin(a) * r); m.rotation.y = -a; g.add(m);
  }
  return g;
}
