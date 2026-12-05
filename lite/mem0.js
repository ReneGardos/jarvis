// Hukommelse efter Mem0-algoritmen (port af mem0ai/mem0 til JavaScript). Ingen afhængigheder.
// Mem0 (mem0ai/mem0) gør to ting bedre end "gem alt nyt": den sammenligner nye fakta med de eksisterende
// og vælger ADD, UPDATE, DELETE eller NONE – så hukommelsen ikke fyldes med dubletter og modsigelser.
export const MEM0_PROMPT = `Du styrer brugerens langtidshukommelse. Du får EKSISTERENDE minder (med id) og en ny samtale.
Udtræk varige fakta om BRUGEREN (præferencer, kunder, priser, aftaler, personer, projekter, vaner, beslutninger). Ignorer småsnak og det assistenten selv foreslog.
Sammenlign med de eksisterende minder og svar KUN med JSON:
{"ops":[{"op":"ADD","text":"kort selvstændig sætning"},{"op":"UPDATE","id":"…","text":"ny samlet sætning"},{"op":"DELETE","id":"…"}]}
UPDATE når en ny oplysning ændrer/præciserer et minde (fx ny pris). DELETE når brugeren siger noget der gør mindet forkert. Tom liste hvis intet nyt.`;

/** Anvender Mem0-operationer på listen af minder. Ren funktion (returnerer ny liste + antal ændringer). */
export function applyMemoryOps(memories, ops, { now = Date.now(), uid = () => now.toString(36) + Math.random().toString(36).slice(2, 6) } = {}) {
  let list = [...memories];
  const seen = new Set(list.map((m) => norm(m.content)));
  let added = 0, updated = 0, deleted = 0;
  for (const o of (Array.isArray(ops) ? ops : []).slice(0, 6)) {
    const text = String(o?.text || "").trim().slice(0, 300);
    const op = String(o?.op || "").toUpperCase();
    if (op === "ADD" && text.length > 8 && !seen.has(norm(text))) {
      list.unshift({ id: uid(), content: text, importance: 0.6, auto: true, createdAt: now }); seen.add(norm(text)); added++;
    } else if (op === "UPDATE" && text.length > 8) {
      const i = list.findIndex((m) => m.id === o.id);
      if (i >= 0 && norm(list[i].content) !== norm(text)) { list[i] = { ...list[i], content: text, updatedAt: now }; updated++; }
    } else if (op === "DELETE") {
      const i = list.findIndex((m) => m.id === o.id && m.auto);            // slet kun minder Jarvis selv har lært
      if (i >= 0) { list.splice(i, 1); deleted++; }
    }
  }
  return { memories: list, added, updated, deleted };
}
const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
