// Forbindelsen mellem fjernsyn og dem, der styrer (telefon, tablet, computer – gerne flere på én gang).
// Direkte (WebRTC-datakanal), når netværket tillader det – ellers gennem serverens postkasse.
// Postkassen bærer også selve opkaldet til den direkte forbindelse, så der ikke skal åbnes porte eller installeres noget.
import { ApiError, api } from "./account.js";
import { cleanMsg, coalesce } from "./skaerm-core.js";

const ICE = [{ urls: "stun:stun.l.google.com:19302" }];
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const open = (dc) => dc?.readyState === "open";

export class Link {
  /** role: "tv" (fjernsynet) eller "ctl" (en, der styrer). on(msg) får hver besked, status(state, why) hver ændring. */
  constructor({ id, role, on = () => {}, status = () => {}, rtc = true }) {
    Object.assign(this, { id, role, peer: role === "tv" ? "ctl" : "tv", on, status, state: "connecting", out: [], last: 0, alive: false, online: false, tries: 0,
      c: Math.random().toString(36).slice(2, 10),               // denne styrende enheds eget mærke, så svar ikke blandes sammen
      peers: new Map(), ctls: new Map(),                        // kun fjernsynet: direkte forbindelser og hvem der styrer lige nu
      useRtc: rtc && typeof RTCPeerConnection !== "undefined" });
  }

  set(state, why = "") { if (state === this.state && !why) return; this.state = state; try { this.status(state, why); } catch (e) { console.warn(e); } }

  start() {
    this.alive = true; this.loop();
    if (this.role === "ctl") { if (this.useRtc) this.call(); this.pingT = setInterval(() => this.send({ k: "ping", c: this.c }), 20000); }
    return this;
  }

  stop() { this.alive = false; clearTimeout(this.sendT); clearTimeout(this.callT); clearInterval(this.pingT); this.hang(); }

  direct() { return this.role === "tv" ? [...this.peers.values()].some((p) => open(p.dc)) : open(this.dc); }

  /** Fjernsynet: er der nogen, der styrer uden direkte forbindelse? Så skal posten også bruges. */
  lonely() {
    const now = Date.now();
    for (const [c, t] of this.ctls) if (now - t > 50000) this.ctls.delete(c);
    return !this.direct() || [...this.ctls.keys()].some((c) => !open(this.peers.get(c)?.dc));
  }

  quiet() { return this.role === "tv" ? !this.lonely() : this.direct(); }

  // ---------- ud
  /** Send en besked. Bevægelser lægges sammen, så køen aldrig vokser. */
  send(msg) {
    if (!this.alive) return;
    if (msg.k === "hello" && this.role === "ctl") msg = { ...msg, c: this.c };
    if (this.out.length > 600) this.out = this.out.filter((m) => m.k !== "move" && m.k !== "at" && m.k !== "scroll").slice(-400);   // fjernsynet er væk: gem ikke en uendelig kø
    coalesce(this.out, msg);
    if (this.direct() && this.role === "ctl") return this.flush();
    if (!this.sendT) this.sendT = setTimeout(() => this.flush(), msg.k === "move" || msg.k === "scroll" || msg.k === "at" ? 90 : 0);
  }

  flush() {
    clearTimeout(this.sendT); this.sendT = null;
    if (!this.out.length || !this.alive) return;
    if (this.role === "tv") {                                   // til alle, der styrer: direkte hvor det kan lade sig gøre, ellers posten
      const list = this.out; this.out = [];
      for (const p of this.peers.values()) if (open(p.dc)) for (const m of list) { try { p.dc.send(JSON.stringify(m)); } catch {} }
      if (this.lonely()) this.posting = (this.posting || Promise.resolve()).then(() => this.mail(list));
      return;
    }
    if (this.direct()) { const list = this.out; this.out = []; for (const m of list) { try { this.dc.send(JSON.stringify(m)); } catch { this.mail([m]); } } return; }
    if (this.posting) return;                                  // ét kald ad gangen: rækkefølgen bevares, og resten lægges sammen imens
    const list = this.out.splice(0, 40);                       // serveren tager højst 80 ad gangen
    this.posting = this.mail(list).finally(() => { this.posting = null; if (this.out.length) this.sendT = setTimeout(() => this.flush(), 60); });
  }

  async mail(msgs) {
    try { await api(`/api/tv/${this.id}/send`, { method: "POST", body: { to: this.peer, msgs }, timeoutMs: 15000 }); }
    catch (e) { if (e instanceof ApiError && [401, 404, 410].includes(e.status)) this.closed(e.message); else console.warn("fjernsyn, send:", e.message); }
  }

  // ---------- ind
  async loop() {
    let fails = 0;
    while (this.alive) {
      try {
        const r = await api(`/api/tv/${this.id}/recv?as=${this.role}&after=${this.last}&wait=${this.quiet() ? 0 : 8}`, { timeoutMs: 20000 });
        if (!this.alive) return;
        fails = 0; this.last = r.last || this.last; this.online = !!r.online;
        for (const m of r.msgs || []) this.take(m);
        if (!this.direct()) this.set(this.role === "tv" || this.online ? "relay" : "offline");
        if (this.quiet()) await sleep(4000);                   // posten bruges kun til nye opkald, mens de direkte forbindelser kører
      } catch (e) {
        if (!this.alive) return;
        if (e instanceof ApiError && [401, 404, 410].includes(e.status)) return this.closed(e.message);
        if (++fails >= 3 && !this.direct()) this.set("offline");
        await sleep(Math.min(8000, 600 * fails));
      }
    }
  }

  take(raw) {
    const m = cleanMsg(raw);
    if (!m) return;
    if (m.k === "rtc") return void this.signal(m);
    if (this.role === "tv" && (m.k === "hello" || m.k === "ping") && m.c) this.ctls.set(m.c, Date.now());
    try { this.on(m); } catch (e) { console.warn("fjernsyn:", e); }
  }

  closed(why) { if (!this.alive) return; this.stop(); this.set("closed", why || "Forbindelsen blev afbrudt"); try { this.on({ k: "bye", why: why || "" }); } catch {} }

  // ---------- den direkte forbindelse
  drop() { try { this.dc?.close(); } catch {} try { this.pc?.close(); } catch {} this.dc = this.pc = null; }

  hang() {
    for (const p of this.peers.values()) { try { p.dc?.close(); } catch {} try { p.pc?.close(); } catch {} }
    this.peers.clear(); this.drop();
  }

  /** Den styrende ende: én kanal til fjernsynet. */
  wire(dc) {
    this.dc = dc;
    dc.onopen = () => { this.tries = 0; this.set("direct"); this.flush(); };
    dc.onmessage = (e) => { try { this.take(JSON.parse(e.data)); } catch {} };
    dc.onclose = () => { if (this.dc !== dc) return; this.dc = null; if (!this.alive) return; this.set(this.online ? "relay" : "offline"); this.flush(); this.again(); };
  }

  again() { if (this.role !== "ctl" || !this.alive || !this.useRtc) return; clearTimeout(this.callT); this.callT = setTimeout(() => this.call(), Math.min(60000, 3000 * 2 ** Math.min(4, this.tries))); }

  /** Hele beskrivelsen på én gang (ingen dryppende kandidater): færre beskeder gennem postkassen. */
  async describe(pc) {
    if (pc.iceGatheringState !== "complete") await Promise.race([new Promise((ok) => { pc.onicegatheringstatechange = () => pc.iceGatheringState === "complete" && ok(); }), sleep(2500)]);
    return pc.localDescription.sdp;
  }

  async call() {
    if (!this.alive || this.direct()) return;
    this.drop();
    const n = (this.n = (this.n || 0) + 1); this.tries++;
    try {
      const pc = (this.pc = new RTCPeerConnection({ iceServers: ICE }));
      pc.onconnectionstatechange = () => { if (this.pc === pc && ["failed", "disconnected"].includes(pc.connectionState)) { this.drop(); this.set(this.online ? "relay" : "offline"); this.again(); } };
      this.wire(pc.createDataChannel("jarvis"));
      await pc.setLocalDescription(await pc.createOffer());
      const sdp = await this.describe(pc);
      if (this.pc !== pc) return;
      await this.mail([{ k: "rtc", t: "offer", n, c: this.c, sdp }]);
      setTimeout(() => { if (this.pc === pc && !this.direct()) { this.drop(); this.again(); } }, 12000);          // intet svar: bliv på serveren, og prøv igen senere
    } catch (e) { console.warn("fjernsyn, direkte:", e.message); this.drop(); this.again(); }
  }

  async signal(m) {
    try {
      if (m.t === "offer" && this.role === "tv" && this.useRtc) {              // fjernsynet: én forbindelse pr. styrende enhed
        const c = m.c || "x", old = this.peers.get(c);
        if (old) { try { old.dc?.close(); } catch {} try { old.pc?.close(); } catch {} }
        if (this.peers.size > 6) { const first = this.peers.keys().next().value, f = this.peers.get(first); try { f.pc?.close(); } catch {} this.peers.delete(first); }
        const pc = new RTCPeerConnection({ iceServers: ICE }), p = { pc, dc: null };
        this.peers.set(c, p); this.ctls.set(c, Date.now());
        const gone = () => { if (this.peers.get(c) === p) this.peers.delete(c); if (this.alive && !this.direct()) this.set("relay"); };
        pc.ondatachannel = (e) => { p.dc = e.channel; p.dc.onopen = () => this.set("direct", "ny"); p.dc.onmessage = (x) => { try { this.take(JSON.parse(x.data)); } catch {} }; p.dc.onclose = gone; };
        pc.onconnectionstatechange = () => { if (["failed", "disconnected", "closed"].includes(pc.connectionState)) { try { pc.close(); } catch {} gone(); } };
        await pc.setRemoteDescription({ type: "offer", sdp: m.sdp });
        await pc.setLocalDescription(await pc.createAnswer());
        const sdp = await this.describe(pc);
        if (this.peers.get(c) === p) await this.mail([{ k: "rtc", t: "answer", n: m.n, c, sdp }]);
      } else if (m.t === "answer" && this.role === "ctl" && this.pc && m.n === this.n && (!m.c || m.c === this.c) && this.pc.signalingState === "have-local-offer") {
        await this.pc.setRemoteDescription({ type: "answer", sdp: m.sdp });
      }
    } catch (e) { console.warn("fjernsyn, direkte:", e.message); }
  }
}
