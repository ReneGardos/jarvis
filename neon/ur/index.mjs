// Uret: en planlagt Neon-funktion, der slår Jarvis' hjerteslag, fordi GitHubs planlagte kørsler springer de fleste over.
// Nøglen ligger kun som miljøvariabel (CRON_SECRET_CLOCK) her og på Vercel. To samtidige kald gør intet ekstra:
// hjerteslaget på serveren har sin egen lås.
export default {
  async fetch(req) {
    // Neon fjerner selv X-Neon-*-headere fra kald udefra, så kun den rigtige tidsplan kommer igennem
    if (req.method !== "POST" || !req.headers.get("x-neon-trigger-invocation-id")) return new Response("Ikke tilladt", { status: 403 });
    const url = process.env.JARVIS_URL, key = process.env.CRON_SECRET_CLOCK;
    if (!url || !key) return new Response("Mangler opsætning", { status: 500 });
    try {
      const r = await fetch(`${url}/api/cron/tick`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(290000) });
      console.log("hjerteslag", r.status);
      return new Response(`hjerteslag ${r.status}`, { status: r.ok ? 200 : 502 });
    } catch (e) {
      console.log("hjerteslag fejlede", e.name);
      return new Response("hjerteslag fejlede", { status: 502 });
    }
  },
};
