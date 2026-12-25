// System-siden (rene funktioner): én række pr. del af Jarvis med en vurdering – ok, advarsel, fejl eller ikke i brug.
// Alt bygger på rigtige svar fra serverne; en del, der ikke kan nås, siges som det er.
export const TONE_TEXT = { ok: "Virker", warn: "Bør ses på", bad: "Virker ikke", idle: "Ikke i brug", wait: "Tjekker…" };

const row = (id, name, tone, text, hint = "") => ({ id, name, tone, text, hint });

/**
 * r: { online, appVersion, backend: {ok, version, database} | {error}, system: svar fra /api/system/health | {error},
 *      gateway: {ok, state} | {ok:false, reason}, own: null | {ok, error}, loggedIn }
 * → [{id, name, tone, text, hint}] i fast rækkefølge.
 */
export function rows(r = {}) {
  const out = [];
  out.push(row("app", "Appen", r.online === false ? "warn" : "ok",
    `${r.appVersion ? "Version v" + r.appVersion : "Version ukendt"}${r.online === false ? " · enheden er offline" : ""}`,
    r.online === false ? "Det, du skriver, gemmes på enheden og sendes, når der er forbindelse igen." : ""));

  if (!r.loggedIn) {
    out.push(row("server", "Server", "idle", "Ikke logget ind", "Log ind under Konto for at bruge agenter, planer og synkronisering."));
  } else if (!r.backend) {
    out.push(row("server", "Server", "wait", "Tjekker…"));
  } else if (r.backend.error) {
    out.push(row("server", "Server", "bad", "Kan ikke nås", "Agenter, planer og synkronisering venter, til serveren svarer igen."));
  } else {
    out.push(row("server", "Server", "ok", `Svarer · version ${r.backend.version || "?"}`));
    out.push(row("db", "Database", r.backend.database ? "ok" : "bad", r.backend.database ? "Svarer" : "Svarer ikke"));
  }

  const s = r.system;
  if (r.loggedIn && s && !s.error) {
    out.push(row("heartbeat", "Baggrundskørsel", s.heartbeat?.tone || "warn", s.heartbeat?.text || "Ukendt",
      s.heartbeat?.tone === "ok" ? "" : "Hjerteslaget hvert 15. minut skubber agenter, rutiner og planer, når appen er lukket."));
    out.push(row("jobs", "Agenter og opgaver", s.jobs?.tone || "ok", s.jobs?.text || "", s.jobs?.waiting ? `${s.jobs.waiting} venter på dit ja.` : ""));
    out.push(row("devices", "Computere", s.devices?.tone || "idle", s.devices?.text || ""));
    if (s.browser) out.push(row("browser", "Serverbrowser", s.browser.tone || "idle", s.browser.text || "",
      s.browser.tone === "warn" ? "Jarvis læser så sider uden JavaScript; skærmbilleder kræver skycomputeren eller din Mac." : ""));
  } else if (r.loggedIn && s?.error && !r.backend?.error) {
    out.push(row("jobs", "Agenter og opgaver", s.error === "old" ? "idle" : "warn", s.error === "old" ? "Serveren er ikke opdateret til System-siden endnu" : "Kunne ikke hente status"));
  }

  const g = r.gateway;
  if (!g) out.push(row("ai", "AI-modeller", "wait", "Tjekker…"));
  else if (!g.ok) out.push(row("ai", "AI-modeller", g.reason === "old" ? "ok" : "bad",
    g.reason === "old" ? "Chat-serveren svarer (ældre version uden modeloversigt)" : g.reason === "offline" ? "Chat-serveren kan ikke nås" : "Chat-serveren svarede med en fejl"));
  else {
    const ps = g.state?.providers || [];
    const models = (p) => new Set(Object.values(p.tiers || {}).flat()).size || 1;
    const ready = ps.filter((p) => p.enabled && !p.pausedSeconds && (p.cooling || []).length < models(p));
    const enabled = ps.filter((p) => p.enabled);
    const tone = !enabled.length ? "bad" : ready.length ? (ready.length < 2 ? "warn" : "ok") : "warn";
    const text = !enabled.length ? "Ingen AI-udbyder er sat op" : `${ready.length} af ${enabled.length} udbydere klar`;
    out.push(row("ai", "AI-modeller", tone, text, tone === "warn" && enabled.length < 2 ? "Med kun én gratis udbyder står chatten stille, når dens loft er nået. Læg en gratis Gemini- eller Mistral-nøgle ind." : ""));
  }

  if (r.own) out.push(row("own", "Egen AI-server", r.own.ok ? "ok" : "bad", r.own.ok ? "Svarer" : r.own.error || "Svarer ikke"));
  return out;
}

/** Samlet vurdering øverst. */
export function overall(list = []) {
  if (list.some((x) => x.tone === "bad")) return { tone: "bad", text: "Noget virker ikke" };
  if (list.some((x) => x.tone === "warn")) return { tone: "warn", text: "Det meste virker – noget bør ses på" };
  if (list.some((x) => x.tone === "wait")) return { tone: "wait", text: "Tjekker…" };
  return { tone: "ok", text: "Alt virker" };
}
