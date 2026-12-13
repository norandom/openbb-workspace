import type { ExportSelection } from "~/lib/exploration/exportRows";
import {
  exportResult,
  type MonitorRequest,
  type Snapshot,
} from "../../../lib/monitor/contract";
import { requireMatch } from "./amounts";
import { type Display, matchesDisplay, project } from "./display";

type Projection = ReturnType<typeof project>;

export function resolveDisplay(display: Display, projection: Projection) {
  const pool = display.finding ? projection.results : projection.levels;
  return pool.find(
    (d) =>
      matchesDisplay(d, display) &&
      JSON.stringify(d.finding) === JSON.stringify(display.finding),
  );
}

function selection({ scope, active, selected, comparison }: MonitorRequest) {
  if (scope === "monitor" || scope === "cohort") return new Set(active);
  requireMatch(["history", "context", "comparison"].includes(scope) && selected);
  if (scope !== "comparison") return new Set([selected]);
  requireMatch(comparison && comparison !== selected);
  return new Set([selected, comparison]);
}

function exclusions(s: Snapshot, scope: MonitorRequest["scope"], keys: Set<string>) {
  const issues =
    scope === "monitor" || scope === "cohort"
      ? s.cohorts.flatMap((c) => c.exclusions)
      : [];
  for (const f of s.failures) {
    if (scope !== "monitor" && f.scope !== scope && f.scope !== "history") continue;
    for (const instrument of f.instruments) {
      if (keys.has(instrument))
        issues.push({ instrument, reason: `${f.scope}.${f.code}` });
    }
  }
  return [...new Map(issues.map((issue) => [JSON.stringify(issue), issue])).values()];
}

function permitted(s: Snapshot, keys: Set<string>) {
  requireMatch(keys.size);
  for (const key of keys) {
    const access = s.capabilities.filter(
      (c) => c.instrument === key && c.dimension === "redistribution",
    );
    requireMatch(
      access.length === 1 &&
        access[0].status === "available" &&
        access[0].operations.includes("export"),
    );
  }
  requireMatch(
    !s.failures.some(
      (f) => f.code === "consistency_defect" && f.instruments.some((i) => keys.has(i)),
    ),
  );
}

function rows(
  s: Snapshot,
  req: MonitorRequest,
  projection: Projection,
  keys: Set<string>,
) {
  const { scope, window } = req;
  const group = scope === "comparison" || scope === "cohort";
  const operands = new Set(
    projection.results
      .filter((d) => d.mark.scope === scope)
      .flatMap((d) => d.sources.map((o) => o.key)),
  );
  if (group)
    requireMatch(
      !projection.blocked.some(
        (b) => b.mark.scope === scope && b.reason === "consistency_defect",
      ),
    );
  const levels = new Map(projection.levels.map((d) => [d.sources[0].key, d.exportRow]));
  const expected = new Map<string, NonNullable<Display["exportRow"]>>();
  const marks = new Set<string>();
  for (const o of s.observations) {
    if (!keys.has(o.candidate.key)) continue;
    if (
      group
        ? !operands.has(o.key)
        : o.observed < window.start || o.observed > window.end
    )
      continue;
    const row = levels.get(o.key);
    requireMatch(row);
    const mark = JSON.stringify(row.mark);
    requireMatch(!marks.has(mark) && !expected.has(o.key));
    marks.add(mark);
    expected.set(o.key, row);
  }
  requireMatch(expected.size);
  if (scope === "comparison")
    requireMatch(
      new Set([...expected.values()].map((r) => r.mark.instrument)).size === keys.size,
    );
  return expected;
}

function verifyResponse(
  scale: Display["scale"],
  s: Snapshot,
  req: MonitorRequest,
  projection: Projection,
  raw: unknown,
) {
  const result = exportResult.parse(raw);
  requireMatch(
    result.status === "exported" &&
      result.scale === scale &&
      result.scope === req.scope &&
      result.revision === s.revision,
  );
  const keys = selection(req);
  permitted(s, keys);
  const expected = rows(s, req, projection, keys);
  requireMatch(
    JSON.stringify([...expected.values()]) === JSON.stringify(result.rows) &&
      JSON.stringify(exclusions(s, req.scope, keys)) ===
        JSON.stringify(result.exclusions),
  );
  const signedRows = new Map(
    Array.from(expected.keys(), (id, index) => [id, result.rows[index]] as const),
  );
  return { result, signedRows };
}

export function checkedExport(
  display: Display,
  s: Snapshot,
  req: MonitorRequest,
  raw: unknown,
) {
  const projection = project(s, display.scale, req);
  requireMatch(resolveDisplay(display, projection));
  return verifyResponse(display.scale, s, req, projection, raw).result;
}

export function scopedExport(
  scope: ExportSelection,
  scale: Display["scale"],
  s: Snapshot,
  req: MonitorRequest,
  raw: unknown,
) {
  const { result, signedRows } = verifyResponse(
    scale,
    s,
    req,
    project(s, scale, req),
    raw,
  );
  const observations = new Map(s.observations.map((o) => [o.key, o]));
  requireMatch(
    scope.rowIds.length && new Set(scope.rowIds).size === scope.rowIds.length,
  );
  const sourceRevisions: string[] = [];
  const selected = scope.rowIds.map((id) => {
    const row = signedRows.get(id);
    const source = observations.get(id);
    requireMatch(row && source);
    sourceRevisions.push(source.revision ?? source.content_sha256);
    return row;
  });
  return { ...result, ...scope, window: req.window, sourceRevisions, rows: selected };
}
