// Service worker: gør appen installérbar og brugbar offline. AI-modellerne caches af WebLLM/transformers selv.
const CACHE = "jarvis-lite-v98";
const SHELL = ["./", "index.html", "style.css", "app.js", "core.js", "build.js", "voice.js", "day-brief.js", "mic.js", "voice-nav.js", "code.js", "cad.js", "cad-ui.js", "cad-edit.js", "cad-editor-ui.js", "orchestrator.js", "research.js", "functions.js", "icons.js", "calc.js", "search.js", "md.js", "selfedit.js", "business.js", "n8n-ui.js", "firms.js", "live-blocks.js", "users.js", "brief.js", "manager.js", "tools.js", "manager-ui.js", "account.js", "account-ui.js", "dashboard.js", "agents-ui.js", "seo-ui.js", "sync.js", "push.js", "commands.js", "shortcuts-ui.js", "meeting.js", "native.js", "patterns.js", "reply.js", "cron.js", "routines-ui.js", "improve-ui.js", "computer-ui.js", "hud.js", "mail-ui.js", "chat-actions.js", "pages-ui.js", "dash-layout.js", "widget-lib.js", "widget-ui.js", "biz-ops.js", "pdf.js", "plan.js", "bolig.js", "forretning.js", "clean-ops.js", "clean-ui.js", "team-ui.js", "manager-page.js", "n8n-ui.js", "menu-layout.js", "apps-ui.js", "knowledge/br18.js", "pulse.js", "blocks.js", "dnd.js", "studio.js", "look.js", "orb.js", "company.js", "company-ui.js", "chat-more.js", "bills.js", "shell.js",
  "llm-worker.js", "asr-worker.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" }))))); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k.startsWith("jarvis-lite")).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.origin === location.origin) {
    // Netværk først (nye versioner), cache som fallback offline
    // cache: "no-cache" = spørg altid serveren (billigt 304), så browserens HTTP-cache aldrig giver en gammel version
    e.respondWith(fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" }).then((r) => { if (!r.ok) return r; const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); return r; })
      .catch(() => caches.match(e.request)));
  } else if (/esm\.run|cdn\.jsdelivr\.net/.test(url.host)) {
    // Biblioteker fra CDN caches, så appen virker offline efter første besøg
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
      const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); return r; })));
  }
});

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
