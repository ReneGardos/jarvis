// AI-modelcentrets datakilde: hvilke udbydere og modeller gatewayen kan bruge lige nu, pris-politikken og helbred.
// Sender ALDRIG nøgler – kun om de er sat. Kun Jarvis' egne adresser må spørge (samme allowlist som chatten).
import { clientIp, gate, hit, json, rateLimited } from "./_guard.js";
import { gatewayState } from "./_providers.js";

export const config = { runtime: "edge" };

export default async function handler(req) {
  const g = gate(req, { methods: "GET, OPTIONS" });
  if (g.res) return g.res;
  const rl = hit("models:" + clientIp(req), [{ n: 30, ms: 60_000 }]);
  if (!rl.ok) return rateLimited(rl.retryAfter, g.cors);
  return json(gatewayState(process.env), 200, { ...g.cors, "Cache-Control": "no-store" });
}
