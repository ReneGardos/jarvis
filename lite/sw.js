// Service worker: gør appen installérbar og brugbar offline. AI-modellerne caches af WebLLM/transformers selv.
const CACHE = "jarvis-lite-v496";
const SHELL = ["./", "index.html", "style.css", "studio.css", "cad.css", "luft-ting.js", "ude-plan.js", "plan-paa-foto.js", "nav.css", "nav.js", "nav-ui.js", "analyse-ui.js", "analyse.js", "cad-lag.js", "drej-hus.js", "naboer.js", "tagetage.js", "afstand.js", "bindinger.js", "plantaenk.js", "afstand-ord.js", "afstand-ui.js", "loft.js", "teknik-model.js", "terraen.js", "web-card.js", "web-compose.js", "web-funk.js", "web-knobs.js", "web-make.js", "web-prog.js", "web-spil.js", "snitvalg.js", "myndighed.js", "lab.css", "lab-vil.js", "lab-styrke.js", "lab-form.js", "lab-skitse.js", "lab-opt.js", "lab-fem3d.js", "lab-arbejder.js", "lab-geo.js", "lab-mat.js", "lab-dele.js", "lab-modeller.js", "lab-ingenioer.js", "lab-stress.js", "lab-laering.js", "lab-roer.js", "lab-konstruktoer.js", "lab-ret.js", "lab-makker.js", "lab-bibliotek.js", "lab-byg-selv.js", "lab-produktion.js", "lab-calc.js", "lab-fem.js", "lab-skil.js", "lab-tegn.js", "lab-eksport.js", "lab-projekt.js", "lab-ord.js", "lab-view.js", "lab-ui.js", "teknik.css", "teknik.js", "teknik-3d.js", "teknik-ui.js", "teknik-pleje.js", "teknik-lyd.js", "marketing.css", "samtaler.css", "print3d.css", "samtaler.js", "samtaler-ui.js", "projekt.js", "projekt-ui.js", "projekt-ord.js", "projekt-kilder.js", "projekt-find.js", "projekt-viden.js", "projekt-traek.js", "deling.js", "husk.js", "fonts/unbounded.woff2", "fonts/hanken.woff2", "marketing-img/s.webp", "marketing-img/megafon.webp", "marketing.js", "marketing-views.js", "marketing-ui.js", "marketing-logo.js", "marketing-live.js", "marketing-calendar.js", "marketing-connect.js", "marketing-inbox.js", "vendor/three.module.min.js", "vendor/pdf-lib.esm.min.js", "cad-3d-parts.js", "svg-pdf.js", "konstruktion.js", "render-soft.js", "tegningssaet.js", "bim.js", "xlsx.js", "foto-blender.js", "foto-blender.py", "foto-gpu.js", "foto-grund.js", "foto-vis.js", "arkitekt-ord.js", "arkitekt-ui.js", "arkitekt-plan.js", "app.js", "core.js", "build.js", "voice.js", "day-brief.js", "mic.js", "budget.js", "docs.js", "docs-make.js", "docs-ui.js", "image-help.js", "own-ai.js", "own-ai-ui.js", "ai-center.js", "ai-center-ui.js", "chat-recover.js", "chat-turns.js", "live.js", "system.js", "system-ui.js", "infra.js", "infra-ui.js", "qr.js", "bench.js", "whatsnew.js", "bots.js", "bots-ui.js", "command.js", "command-ui.js", "live-ui.js", "route.js", "serverplan.js", "serverplan-ui.js", "persona.js", "memkind.js", "jura.js", "jura-run.js", "tjek-smart.js", "tts-worker.js", "piper-phonemize.js", "voice-nav.js", "gor-det.js", "tegning-voice.js", "code.js", "cad.js", "levels.js", "etageplan.js", "nyetage.js", "plan-trace.js", "plan-pixels.js", "plan-improve.js", "finishes.js", "finish-ui.js", "plan-improve-ui.js", "site-attach.js", "cad-ops.js", "cad-ui.js", "cad-edit.js", "cad-naeste.js", "cad-pen.js", "cad-fang.js", "cad-editor-ui.js", "cad-items.js", "cad-drop.js", "cad-drop-ui.js", "cad-dyn.js", "cad-greb-ui.js", "cad-build.js", "cad-plan.js", "cad-projects.js", "holo-edit.js", "case-ui.js", "addr-suggest.js", "kloak.js", "aerial.js", "aerial-measure.js", "roof-segment.js", "measure-ui.js", "cad-annot.js", "design.js", "design-pro.js", "design-pro-ui.js", "design-udstyr.js", "design-motor.js", "design-mere-ui.js", "design-ark.js", "design-ui.js", "drawing-import.js", "dxf-import.js", "case-folder.js", "zip.js", "ejendom.js", "ejendom-ui.js", "footprint.js", "roof3d.js", "omrids.js", "tegning-chat.js", "tegning-chat-ui.js", "sun.js", "dsm.js", "interior.js", "install.js", "inst-grund.js", "inst-ret.js", "fag.js", "inst-beregn.js", "situationsplan.js", "vvs.js", "ansoegning.js", "ansoegning-ui.js", "plan-variants.js", "cad-audit.js", "print3d.js", "print3d-geo.js", "orchestrator.js", "research.js", "functions.js", "icons.js", "calc.js", "search.js", "md.js", "selfedit.js", "business.js", "n8n-ui.js", "firms.js", "live-blocks.js", "users.js", "brief.js", "manager.js", "tools.js", "manager-ui.js", "account.js", "account-ui.js", "admin-users.js", "login-gate.js", "onboarding.js", "dashboard.js", "agents-ui.js", "seo-ui.js", "sync.js", "push.js", "commands.js", "shortcuts-ui.js", "meeting.js", "native.js", "patterns.js", "reply.js", "cron.js", "when.js", "routines-ui.js", "improve-ui.js", "computer-ui.js", "hud.js", "mail-ui.js", "mail-ai.js", "mail-brief.js", "email-kit.js", "email-ui.js", "chat-actions.js", "pages-ui.js", "dash-layout.js", "widget-lib.js", "widget-ui.js", "dash-pro.js", "widget-chat.js", "holo-room.js", "holo-hands.js", "holo-cad.js", "fejl.js", "holo-info.js", "site-elements.js", "biz-ops.js", "pdf.js", "plan.js", "bolig.js", "forbind-ui.js", "forbind.js", "docread.js", "estates-find.js", "estates-chat.js", "estates-ui.js", "estates.js", "bolig-kort.js", "reno-plan.js", "skycomputer.js", "forretning.js", "trader.js", "leads.js", "ads.js", "waiting.js", "anim.js", "anim-ui.js", "yt-studio.js", "yt-studio-ui.js", "clean-ops.js", "clean-ui.js", "team-ui.js", "manager-page.js", "menu-layout.js", "univers.js", "univers-ui.js", "apps-ui.js", "knowledge/br18.js", "pulse.js", "blocks.js", "dnd.js", "studio.js", "look.js", "orb.js", "company.js", "company-ui.js", "agent-chat.js", "agent-chat-ui.js", "agent-auto.js", "chat-more.js", "bills.js", "shell.js", "cores.js", "dev-core.js", "dev-ui.js", "github-connect.js", "connections-ui.js", "connections.js", "hub-ui.js", "hub.js", "accounts.js", "artifacts.js", "artifacts-ui.js", "smart.js", "analysis-ui.js", "who.js", "update.js", "card-page.js", "ansog.js", "ansog-run.js", "ansog-ui.js", "docwrite.js", "media.js", "intel.js", "imgedit.js", "imgedit-ui.js", "house-learn.js", "train.js", "train-run.js", "house-auto.js", "osm.js", "web-core.js", "web-edit.js", "web-fx.js", "web-templates.js", "web-sections.js", "web-theme.js", "web-pages.js", "web-form.js", "web-kits.js", "web-play.js", "web-preview.js", "web-editor.js", "web-ui.js", "own-voice.js", "voice-settings.js", "phone.js", "phone-ui.js", "callcenter.js", "cad-nav.css", "cad-lys.css", "cad-nav.js", "cad-find.js", "cad-vis.js", "cad-skarp.js", "cad-have.js", "cad-kamera.js", "tanke.js", "forslag.js", "cad-detaljer.js", "dev-auto.js", "luft-snap.js", "luft-model.js", "luft-foto.js", "luft-eget.js", "luft-ui.js", "detalje.js", "detalje-ui.js", "ark-noter.js", "styring-core.js", "styring-live.js", "styring-ui.js", "styring.css", "leadsources.js", "infra-home.js", "objekt.js", "skema.js", "flere.js", "flere3d.js", "scene-saml.js", "familier.js", "komponent-ord.js", "skema-ui.js", "vaegopslag.js", "ring.js", "leadcheck.js", "enheder.js", "enheder-ui.js", "maal-ui.js", "llm-worker.js", "asr-worker.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "settings.js", "widget-detail.js", "invest.js", "invest-bud.js", "invest-plan.js", "invest-ui.js", "invest-plus.js", "invest-plus-ui.js", "sketch.js", "sketch-lib.js", "sketch-back.js", "sketch-move.js", "sketch-chain.js", "sketch-3d.js", "say.js", "laert.js", "form3d-worker.js", "bord-om.js", "form3d-view.js", "form3d-ord.js", "form3d-lib.js", "form3d.js", "tolk.js", "bord-ui.js", "bord-graf.js", "bord-data.js", "bord-design.js", "maal.js", "maal-3d.js", "bord.js", "sketch-view3d.js", "sketch-paint.js", "sketch-ui.js", "live-voice.js", "anim-voice.js", "print3d-core.js", "print3d-view.js", "print3d-pro.js", "print3d-foto.js", "print3d-viden.js", "print3d-byg.js", "print3d-styrke.js", "print3d-liv.js", "form3d-flade.js", "form3d-figur.js", "write.js", "write-ui.js", "grafik.js", "grafik-templates.js", "grafik-render.js", "grafik-ui.js", "grafik-pdf.js", "imagegen.js", "gallery.js", "biz.css", "biz-vil.js", "biz-regn.js", "biz-score.js", "biz-labs.js", "biz-projekt.js", "biz-motor.js", "biz-kort.js", "biz-run.js", "byggesag.js", "byggesag-ui.js", "ejd.js", "ejd-ui.js", "ejd-chat.js", "bolig-case-ui.js", "ejd-plan.js", "ejd-plan-ui.js", "ejd-hus.js", "ejd-center-ui.js", "ejd-hent.js", "ejd-bank.js", "lab-cam.js", "lab-cam-ui.js", "lab-indsigt.js"];
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => (k !== CACHE && k.startsWith("jarvis-lite")) || k === PREVIEW_CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
// ---------------- Preview af en udviklingsgren ----------------
// Udviklingsvinduet åbner appen i en iframe på ./__preview__/<ejer>/<repo>/<commit>/index.html. Alle filer under den sti
// hentes fra den commit i GitHub i stedet for fra den udgivne app – så man ser ændringen, før den udgives.
// (Egen sti i stedet for ?parameter: så har hver fil sin egen adresse, og browseren kan ikke genbruge appens filer.)
const PREVIEW_RE = /^__preview__\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})\/([0-9a-f]{7,40}|main)\/(.*)$/;
const PREVIEW_CACHE = "jarvis-preview";
const TYPES = { js: "text/javascript", mjs: "text/javascript", css: "text/css", html: "text/html", json: "application/json",
  webmanifest: "application/manifest+json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
  webp: "image/webp", gif: "image/gif", ico: "image/x-icon", txt: "text/plain", md: "text/plain", wasm: "application/wasm" };
function previewOf(url) {
  const scope = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scope)) return null;
  const m = url.pathname.slice(scope.length).match(PREVIEW_RE);
  return m ? { repo: `${m[1]}/${m[2]}`, ref: m[3], rel: decodeURIComponent(m[4] || "") } : null;
}
async function previewFetch(p) {
  let rel = p.rel;
  if (!rel || rel.endsWith("/")) rel += "index.html";
  if (rel.split("/").some((x) => x === ".." || x === ".")) return new Response("Ugyldig sti", { status: 400 });
  const src = `https://raw.githubusercontent.com/${p.repo}/${p.ref}/lite/${rel}`;
  const pinned = p.ref !== "main";
  const cache = await caches.open(PREVIEW_CACHE);
  let r = pinned ? await cache.match(src) : null;
  if (!r) {
    r = await fetch(src, { cache: pinned ? "force-cache" : "no-cache" });
    if (r.ok && pinned) cache.put(src, r.clone());
  }
  if (!r.ok) return new Response(`Preview: ${rel} findes ikke i ${p.ref}`, { status: r.status, headers: { "content-type": "text/plain; charset=utf-8" } });
  const ext = (rel.split(".").pop() || "").toLowerCase();
  const type = (TYPES[ext] || "application/octet-stream") + (/^(text|application\/(json|manifest))/.test(TYPES[ext] || "") ? "; charset=utf-8" : "");
  if (ext === "html") {
    const flag = `<script>self.__JARVIS_PREVIEW__=${JSON.stringify(p.ref)};</script>`;
    const html = (await r.text()).replace(/<head([^>]*)>/i, (h) => h + flag);
    return new Response(html, { headers: { "content-type": type, "cache-control": "no-store" } });
  }
  return new Response(await r.arrayBuffer(), { headers: { "content-type": type, "cache-control": "no-store" } });
}
// Møbellag og møbelkatalog. Egen liste, så samtidige ændringer ikke støder sammen.
const SHELL_MOEBEL = ["moebler-flere.js", "moebel-katalog.js", "moebel-lag.js", "moebel-lag-ui.js", "opstillinger-flere.js", "indret-levende.js", "indret-smart-ui.js", "indret-smart.js", "cad-funktion.js", "cad-samling.js", "cad-valg-ui.js", "cad-valg.js"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL_MOEBEL))));

async function shellFetch(e) {
  // Netværk først (nye versioner), cache som fallback offline
  // cache: "no-cache" = spørg altid serveren (billigt 304), så browserens HTTP-cache aldrig giver en gammel version
  return fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" }).then((r) => { if (!r.ok) return r; const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request));
}

// Tegningens ark. Står midt i filen, langt fra CACHE og de andre lister, så samtidige ændringer ikke støder sammen.
const SHELL_ARK = ["siddemoebler.js", "stilarter.js", "moebler-mere.js", "opstillinger-mere.js", "omraade.js", "omraade-rum.js", "omraade-ui.js", "indret-auto.js", "indret-ui.js", "del-rum.js", "lofte.js", "moebler-nordisk.js", "opstillinger-nordisk.js", "omraade-ord.js", "detaljer.js", "br18-tjek.js", "planer.js", "svg-dxf.js"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL_ARK))));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.origin === location.origin) {
    const p = previewOf(url);
    e.respondWith(p ? previewFetch(p).catch((err) => new Response("Preview fejlede: " + err.message, { status: 502 })) : shellFetch(e));
  } else if (/esm\.run|cdn\.jsdelivr\.net/.test(url.host)) {
    // Biblioteker fra CDN caches, så appen virker offline efter første besøg
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
      const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); return r; })));
  }
});

// Flere filer til SHELL. Egen linje langt fra CACHE, så to ændringer på samme tid ikke støder sammen om én lang linje.
const SHELL_MERE = ["raadgivere.js", "knowledge/raadgivere.js", "knowledge/raadgivere-flere.js", "knowledge/raadgivere-taenkere.js", "knowledge/tankegange.js", "meld.js", "meld-ui.js", "meld.css", "feedback.html", "feedback-side.js", "skaerm.css", "skaerm-core.js", "skaerm-link.js", "skaerm-ui.js", "skaerm-tv.js", "skaerm-udvid.js", "tv.html", "tv-pair.js", "day.js", "day-ui.js", "vaegtyper.js", "vaegtype-ret.js", "vaegtype-ui.js", "alle-sider.js", "projekttegning.js", "omgivelser.js", "omgivelser-3d.js", "omgivelser-ui.js", "nabohuse.js", "natur.js", "rum-3d.js", "komponent-stykliste.js", "stykliste-ui.js", "komponent-pris.js", "komponent-tegning.js", "fri-form.js", "skraa-ord.js", "bue-vaeg.js"];

const SHELL_SIDER = ["opgaver-ui.js", "viden-ui.js", "sider.css", "samling.js", "samling-ui.js"];

// ---------------- Notifikationer (Web Push) ----------------
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: "Jarvis", body: e.data?.text() || "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Jarvis", {
    body: d.body || "", tag: d.tag || undefined, data: { url: d.url || "./" },
    icon: "icons/icon-192.png", badge: "icons/icon-192.png",
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => c.url.startsWith(self.registration.scope));
    if (open) { open.focus(); return open.navigate ? open.navigate(target).catch(() => open) : open; }
    return self.clients.openWindow(target);
  }));
});
// Huset i Tegning: billeder, udearealer, ingeniør og analyse. Egen liste, så samtidige ændringer ikke rammer den samme linje.
const SHELL_STAB = ["hjem.js", "stab.js", "stab-nu.js", "stab-fam.js", "stab-ui.js", "stab.css"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL_STAB))));
const SHELL_HUS = ["foto-detaljer.js", "foto-stil.js", "foto-rum.js", "vinduer.js", "udeareal.js", "ingenioer.js", "ingenioer-ui.js", "find-bedste.js"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL_HUS))));
// Health & Performance. Egen liste, så samtidige ændringer ikke rammer den samme linje.
const SHELL_SUNDHED = ["sundhed-regn.js", "sundhed-mad.js", "sundhed-opskrifter.js", "sundhed-kostplan.js", "sundhed-oevelser.js", "sundhed-program.js", "sundhed-tilskud.js", "sundhed-data.js", "sundhed-vil.js", "sundhed-chat.js", "sundhed-dele.js", "sundhed-ui.js", "sundhed-ui2.js", "sundhed.css"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL_SUNDHED))));
// Forretningsmotorens nyere filer. Egen liste til sidst, så den ikke støder sammen med andres ændringer.
const SHELL_BIZ = ["biz-n8n.js", "biz-opfoelg.js", "biz-vagt.js", "biz-huller.js"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL_BIZ))));
// Opgaver og godkendelser. Egen liste af samme grund.
const SHELL_OPG = ["opgaver.js", "opgaver-ui.js", "opgaver.css"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL_OPG))));
