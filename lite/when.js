// "Kør kun, hvis …" for rutiner, der startes udefra (webhook). Samme regler som serveren (backend/app/services/conditions.py).
export const OPS = { "=": "er", "!=": "er ikke", ">": "er større end", "<": "er mindre end", ">=": "er mindst", "<=": "er højst",
  contains: "indeholder", "!contains": "indeholder ikke", exists: "findes", "!exists": "findes ikke" };
const NO_VALUE = new Set(["exists", "!exists"]);
export const needsValue = (op) => !NO_VALUE.has(op);

/** Rækker fra editoren → {match, rules} eller null (ingen gyldige regler). */
export function whenFrom(rows, match = "all") {
  const rules = (rows || []).map((r) => ({ field: String(r.field || "").trim().slice(0, 120), op: r.op, value: needsValue(r.op) ? String(r.value ?? "").trim().slice(0, 200) : "" }))
    .filter((r) => r.field && OPS[r.op]).slice(0, 10);
  return rules.length ? { match: match === "any" ? "any" : "all", rules } : null;
}

/** "ordre.total er større end 1000 og kunde indeholder klinik" */
export function describeWhen(w) {
  if (!w?.rules?.length) return "";
  return w.rules.map((r) => `${r.field} ${OPS[r.op] || r.op}${needsValue(r.op) ? ` ${r.value}` : ""}`).join(w.match === "any" ? " eller " : " og ");
}

export function ruleRowHTML(esc, r = { field: "", op: ">", value: "" }) {
  return `<div class="row rt-rule"><input class="grow" data-w="field" placeholder="Felt, fx ordre.total" value="${esc(r.field)}" maxlength="120"/>
    <select data-w="op">${Object.entries(OPS).map(([k, v]) => `<option value="${k}" ${k === r.op ? "selected" : ""}>${v}</option>`).join("")}</select>
    <input data-w="value" placeholder="Værdi" value="${esc(r.value)}" maxlength="200" style="max-width:110px"/>
    <button class="btn ghost sm" type="button" data-w-del aria-label="Fjern betingelse">✕</button></div>`;
}
