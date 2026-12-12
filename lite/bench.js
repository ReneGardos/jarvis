// Benchmark (rene funktioner): tal fra POST /api/bench/run og GET /api/bench – vises på System-siden.
const pct = (x) => (x == null ? "–" : `${Math.round(x * 100)} %`);

/** Samlet linje for en kørsel. */
export function summaryLine(run) {
  const s = run?.summary || {};
  if (!s.tasks) return "Ingen opgaver kørt";
  const parts = [`${s.passed}/${s.tasks} bestået (${pct(s.success_rate)})`, `snit ${String(s.avg_seconds ?? "–").replace(".", ",")} sek.`];
  if (s.recovery_rate != null) parts.push(`gendannet ${pct(s.recovery_rate)}`);
  parts.push(`${s.model_calls ?? 0} modelkald`, s.cost_dkk ? `${String(s.cost_dkk).replace(".", ",")} kr.` : "0 kr.");
  return parts.join(" · ");
}

/** Rækker til tabellen: [{id, category, ok, text}] */
export function resultRows(run) {
  return (run?.results || []).map((r) => ({ id: r.id, category: r.category, ok: !!r.ok,
    text: r.status === "skipped" ? "sprunget over (tidsgrænse)" : r.ok ? `${String(r.seconds).replace(".", ",")} sek.${r.attempts > 1 ? ` · ${r.attempts} forsøg` : ""}` : (r.note || r.status) }));
}

/** Udvikling: succesrate for de seneste kørsler (ældste først) – til en lille kurve/række. */
export function trend(runs) {
  return (runs || []).slice(0, 10).reverse().map((r) => ({ at: String(r.at || "").slice(0, 16).replace("T", " "), rate: r.summary?.success_rate ?? null }));
}
