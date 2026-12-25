// Den levende skærm: henter billeder (WebSocket, ellers HTTPS), tegner dem og sender mus, fingre og tastatur tilbage.
import { api, backendUrl, token } from "./account.js";
import { clampView, keyEvent, toScreen, unpack, zoomAt } from "./styring-core.js";

const CLOSED = 4410, LOGIN = 4401;

// willReadFrequently: lærredet tegnes uden grafikkort – på nogle Android-enheder blev det ellers sort
export class Live {
  /** on(state) kaldes ved hver ændring: { phase: "connecting|live|paused|closed|error", mine, who, why, via, live } */
  constructor(canvas, box, { client, name, on = () => {} }) {
    Object.assign(this, { canvas, box, client, name, on, ctx: canvas.getContext("2d", { willReadFrequently: true }), view: { z: 1, x: 0, y: 0 }, drag: false, frames: 0, out: [], sid: null, st: { phase: "idle" }, screen: null });
    this.gestures();
    this.vis = () => (document.hidden ? this.drop() : this.sid && this.connect());
    document.addEventListener("visibilitychange", this.vis);
    this.ro = new ResizeObserver(() => { this.layout(); this.quality(); }); this.ro.observe(box);
  }

  set(patch) { this.st = { ...this.st, ...patch }; try { this.on(this.st); } catch (e) { console.warn(e); } }

  open(sid) { this.sid = sid; this.tries = 0; this.noWs = this.noWs || false; this.view = { z: 1, x: 0, y: 0 }; this.set({ phase: "connecting", why: "", note: "" }); this.connect();
    this.slowT = setTimeout(() => this.st.phase === "connecting" && this.set({ why: "Computeren har ikke svaret endnu. Er den vågen og på nettet?" }), 15000); }

  drop() { this.run = null; clearTimeout(this.timer); clearTimeout(this.slowT); try { this.ws?.close(); } catch {} this.ws = null; }

  close() { this.drop(); this.sid = null; this.screen = null; this.set({ phase: "idle" }); }

  destroy() { this.close(); document.removeEventListener("visibilitychange", this.vis); this.ro.disconnect(); }

  connect() {
    this.drop();
    const run = (this.run = {});                              // et nyt objekt pr. forbindelse: gamle svar kan aldrig nå ind
    if (this.noWs || typeof WebSocket === "undefined") return this.poll(run);
    const ws = (this.ws = new WebSocket(backendUrl().replace(/^http/, "ws") + `/api/remote/view?session=${this.sid}`));
    ws.binaryType = "arraybuffer";
    let got = false;
    const giveUp = setTimeout(() => { if (!got) { try { ws.close(); } catch {} } }, 8000);
    ws.onopen = () => { ws.send(JSON.stringify({ token: token(), client: this.client, name: this.name })); this.quality(true); };
    ws.onmessage = (m) => {
      if (this.run !== run) return;
      got = true; this.tries = 0;
      if (typeof m.data === "string") return this.state(JSON.parse(m.data), "direkte");
      this.frame(new Uint8Array(m.data));
    };
    ws.onclose = (e) => {
      clearTimeout(giveUp);
      if (this.run !== run) return;
      if (e.code === CLOSED) return this.ended();
      if (e.code === LOGIN) return this.set({ phase: "error", why: "Log ind igen for at se skærmen" });
      if (!got && ++this.tries >= 2) { this.noWs = true; return this.poll(run); }   // netværket tillader ikke WebSocket
      this.set({ phase: "connecting" });
      this.timer = setTimeout(() => this.run === run && this.connect(), Math.min(8000, 400 * 2 ** this.tries));
    };
  }

  /** Reservevejen: ét kald pr. billede. */
  async poll(run) {
    let after = 0, fails = 0;
    while (this.run === run && this.sid) {
      const q = this.wanted();
      try {
        const r = await fetch(`${backendUrl()}/api/remote/${this.sid}/frame?client=${this.client}&name=${encodeURIComponent(this.name)}&after=${after}&seen=${this.st.phase === "paused" ? "paused" : "open"}|${this.seen || ""}&w=${q.w}&fps=${Math.min(4, q.fps)}`,
          { headers: { Authorization: "Bearer " + token() }, credentials: "omit" });
        if (this.run !== run) return;
        if (r.status === 410 || r.status === 404) return this.ended();
        if (r.status === 401) return this.set({ phase: "error", why: "Log ind igen for at se skærmen" });
        if (r.status === 200) {
          const u8 = new Uint8Array(await r.arrayBuffer()), { meta, jpeg } = unpack(u8);
          this.seen = `${meta.mine ? 1 : 0}|${encodeURIComponent(meta.who || "")}`;
          this.state(meta, "HTTPS");
          if (jpeg.length) { after = +r.headers.get("x-frame") || after + 1; this.frame(u8); }   // uden billede = kun ny tilstand (pause, styring)
        } else if (r.status !== 204) throw new Error("HTTP " + r.status);
        fails = 0;
      } catch (e) {
        if (++fails > 6) return this.set({ phase: "error", why: "Kan ikke få forbindelse til serveren" });
        await new Promise((ok) => setTimeout(ok, 500 * fails));
      }
    }
  }

  async ended() {
    let why = "Skærmen blev lukket";
    try { why = (await api(`/api/remote/${this.sid}`)).reason || why; } catch {}
    this.drop(); this.sid = null; this.set({ phase: "closed", why });
  }

  state(s, via) {
    if (s.state === "closed") return this.set({ phase: "closed", why: s.why || "" });
    this.set({ phase: s.state === "paused" ? "paused" : this.screen ? "live" : "connecting", mine: s.mine, who: s.who, note: s.note || "", via, ...(s.live === undefined ? {} : { live: s.live }) });
  }

  frame(u8) {
    this.next = u8;
    if (this.drawing) return;                                  // langsom enhed: spring til det nyeste billede
    this.drawing = true;
    (async () => {
      while (this.next) {
        const cur = this.next; this.next = null;
        try {
          const { meta, jpeg } = unpack(cur);
          const bmp = await createImageBitmap(new Blob([jpeg], { type: "image/jpeg" }));
          if (!this.sid) { bmp.close(); break; }
          if (this.canvas.width !== bmp.width || this.canvas.height !== bmp.height) { this.canvas.width = bmp.width; this.canvas.height = bmp.height; }
          this.ctx.drawImage(bmp, 0, 0); bmp.close(); this.frames++;
          const first = !this.screen || this.screen.w !== meta.w || this.screen.h !== meta.h;
          this.screen = meta; if (first) this.layout();
          if (this.st.phase === "connecting") this.set({ phase: "live" });
        } catch (e) { console.warn("billede:", e); }
      }
      this.drawing = false;
    })();
  }

  // ---------- størrelse
  wanted() { const w = this.box.clientWidth * Math.min(2, devicePixelRatio || 1) * Math.min(2, this.view.z); return { w: Math.round(Math.min(1920, Math.max(960, w)) / 160) * 160, fps: this.box.clientWidth < 600 ? 6 : 10 }; }

  quality(force) { const q = this.wanted(), k = q.w + "/" + q.fps; if ((force || k !== this.qk) && this.ws?.readyState === 1) { this.qk = k; this.ws.send(JSON.stringify({ q })); } }

  layout() {
    if (!this.screen) return;
    const W = this.box.clientWidth, H = this.box.clientHeight, k = Math.min(W / this.screen.w, H / this.screen.h);
    this.canvas.style.width = this.screen.w * k + "px"; this.canvas.style.height = this.screen.h * k + "px";
    this.view = clampView(this.view, { width: this.screen.w * k, height: this.screen.h * k }); this.apply();
  }

  apply() { this.canvas.style.transform = `translate(${this.view.x}px,${this.view.y}px) scale(${this.view.z})`; }

  /** Lærredets kasse UDEN zoom (transform-origin 0 0). */
  base() { const r = this.canvas.getBoundingClientRect(); return { left: r.left - this.view.x, top: r.top - this.view.y, width: r.width / this.view.z, height: r.height / this.view.z }; }

  // ---------- input
  send(...ev) {
    if (!this.sid || !this.st.mine || this.st.phase === "paused") return false;
    for (const e of ev) { const l = this.out.at(-1); if (e.k === "move" && l?.k === "move") this.out[this.out.length - 1] = e; else this.out.push(e); }
    if (!this.flushT) this.flushT = setTimeout(() => this.flush(), ev[0]?.k === "move" ? 33 : 0);
    else if (ev[0]?.k !== "move") { clearTimeout(this.flushT); this.flushT = setTimeout(() => this.flush(), 0); }
    return true;
  }

  async flush() {
    this.flushT = null;
    const ev = this.out; this.out = [];
    if (!ev.length) return;
    if (this.ws?.readyState === 1) return this.ws.send(JSON.stringify({ in: ev }));
    this.q = (this.q || Promise.resolve()).then(() => this.sid && api(`/api/remote/${this.sid}/input`, { method: "POST", body: { client: this.client, name: this.name, events: ev } })).catch((e) => console.warn("input:", e.message));
  }

  key(e) { const ev = keyEvent(e); return ev ? this.send(ev) : false; }

  gestures() {
    const c = this.box, P = new Map(); let g = null, hold = null, wheel = { x: 0, y: 0 };
    const at = (e) => { const p = toScreen(e.clientX, e.clientY, this.base(), this.view); return p; };
    const xy = ({ x, y }) => ({ x: +x.toFixed(5), y: +y.toFixed(5) });
    const steps = (dx, dy, unit, ev) => { wheel.x += dx; wheel.y += dy; const sx = Math.trunc(wheel.x / unit), sy = Math.trunc(wheel.y / unit); if (sx || sy) { wheel.x -= sx * unit; wheel.y -= sy * unit; this.send({ k: "wheel", dx: sx, dy: sy, ...ev }); } };
    c.addEventListener("contextmenu", (e) => e.preventDefault());
    c.addEventListener("pointerdown", (e) => {
      if (!this.screen || e.target.closest("button")) return;
      c.setPointerCapture?.(e.pointerId); c.focus({ preventScroll: true });
      P.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const p = at(e);
      if (e.pointerType === "mouse") { if (p.inside) { g = { mouse: true, b: ["left", "middle", "right"][e.button] || "left" }; this.send({ k: "down", b: g.b, ...xy(p) }); } e.preventDefault(); return; }
      if (P.size === 1) {
        g = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, p, moved: false };
        hold = setTimeout(() => { if (g && !g.moved && P.size === 1) { g.held = true; this.send({ k: "click", b: "right", ...xy(g.p) }); try { navigator.vibrate?.(15); } catch {} } }, 550);
      } else { clearTimeout(hold); if (g?.drag) this.send({ k: "up", ...xy(p) }); const [a, b] = [...P.values()]; g = { two: true, d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; }
    });
    c.addEventListener("pointermove", (e) => {
      if (!this.screen) return;
      const p = at(e);
      if (e.pointerType === "mouse") { if (p.inside || g?.mouse) this.send({ k: "move", ...xy(p) }); return; }
      if (!P.has(e.pointerId) || !g) return;
      P.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (g.two && P.size >= 2) {
        const [a, b] = [...P.values()], d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, r = this.base();
        const v = zoomAt(this.view, d / (g.d || 1), cx - r.left, cy - r.top, r);
        this.view = clampView({ ...v, x: v.x + cx - g.cx, y: v.y + cy - g.cy }, r); this.apply();
        Object.assign(g, { d, cx, cy }); return;
      }
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.moved && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 9) return;
      clearTimeout(hold);
      if (!g.moved) { g.moved = true; wheel = { x: 0, y: 0 }; if (this.drag && !g.held) { g.drag = true; this.send({ k: "down", ...xy(g.p) }); } }
      g.x = e.clientX; g.y = e.clientY;
      if (g.held) return;
      if (g.drag) this.send({ k: "move", ...xy(p) });
      else if (this.view.z > 1.02) { this.view = clampView({ ...this.view, x: this.view.x + dx, y: this.view.y + dy }, this.base()); this.apply(); }
      else steps(-dx, dy, 24, xy(g.p));                       // stryg = rul på computeren
    });
    const up = (e) => {
      if (e.pointerType === "mouse") { if (g?.mouse) this.send({ k: "up", b: g.b, ...xy(at(e)) }); g = null; P.delete(e.pointerId); return; }
      clearTimeout(hold);
      if (g && !g.two && P.size === 1) {
        if (g.drag) this.send({ k: "up", ...xy(at(e)) });
        else if (!g.moved && !g.held && e.type === "pointerup" && g.p.inside) this.send({ k: "click", b: "left", ...xy(g.p) });   // to hurtige tryk = dobbeltklik på computeren
      }
      P.delete(e.pointerId); if (!P.size) { g = null; this.quality(); }
    };
    c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
    c.addEventListener("wheel", (e) => { if (!this.screen) return; const p = at(e); if (!p.inside) return; e.preventDefault(); const u = e.deltaMode ? 1 : 40; steps(e.deltaX, -e.deltaY, u, xy(p)); }, { passive: false });
    c.addEventListener("keydown", (e) => { if (e.target !== c || !this.st.mine) return; if (this.key(e)) e.preventDefault(); });
  }
}
