import { type MonitorRequest, pin, type Snapshot } from "../../../lib/monitor/contract";
import {
  type Amount,
  decimal,
  exact,
  format,
  places,
  requireMatch,
  type Scale,
  shift,
  times,
} from "./amounts";
import { chainBreak } from "./chainBreak";
import { type Finding, type Observation, recompute, unitOf } from "./recompute";

export type { Scale };

type Mark = Finding["mark"];
type Blocked = { mark: Mark; reason: string };

function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function timing(s: Snapshot, sources: Observation[]) {
  const statuses = sources.map((o) => {
    const cap = s.capabilities.find(
      (c) => c.instrument === o.candidate.key && c.dimension === "timing",
    );
    return cap?.status === "unavailable" ? cap.reason : "unknown";
  });
  return [...new Set(statuses)].join(" · ");
}
function render(
  s: Snapshot,
  scale: Scale,
  mark: Mark,
  sources: Observation[],
  finding: Finding | null,
  raw: Amount,
  nativeUnit: string,
) {
  const applies =
    !finding || finding.method_id === "native" || finding.method_id === "points";
  const effective = applies ? scale : "native";
  const scaled = shift(raw, effective);
  const unit = (effective === "native" ? "" : `${effective} `) + nativeUnit;
  const movement =
    !!finding &&
    ["rate_bp", "native", "points", "return_pct", "relative_pp", "spread"].includes(
      finding.method_id,
    );
  const formatValue = format(
    scaled,
    nativeUnit === "bp",
    nativeUnit === "count",
    movement,
  );
  const row = sources[0];
  const expression = finding?.expression ?? `${row.amount} × ${row.scale}`;
  const formula =
    effective === "native" ? expression : `(${expression}) / 10^${places[effective]}`;
  const text = `${formatValue.label} ${unit}`;
  const currencies = [
    ...new Set(
      sources.flatMap((o) => (typeof o.currency === "string" ? [o.currency] : [])),
    ),
  ];
  return {
    mark,
    sources,
    finding,
    raw,
    scaled,
    scale,
    unit,
    ...formatValue,
    currencies,
    tooltip: [
      mark.instrument,
      mark.observed,
      mark.measure,
      text,
      formatValue.direction,
    ].join(" · "),
    substitution: `${formula} ≈ ${text}`,
    source: "validated",
    arithmetic: finding ? "checked" : "not applicable",
    freshness: timing(s, sources),
    guide_sha256: s.guide_sha256,
    evaluation_id: s.evaluation_id,
    method_version: s.method_version,
    exportRow: finding
      ? null
      : {
          mark,
          field: row.field,
          amount: decimal(scaled),
          unit: nativeUnit,
          basis: row.basis,
        },
  };
}
export type Display = ReturnType<typeof render>;
type Rendered = Pick<
  Display,
  | "mark"
  | "label"
  | "coordinate"
  | "unit"
  | "tooltip"
  | "direction"
  | "substitution"
  | "scale"
  | "sources"
  | "guide_sha256"
  | "evaluation_id"
  | "precision"
  | "raw"
  | "scaled"
  | "exportRow"
>;
export function matchesDisplay(expected: Display, actual: Rendered) {
  return (
    expected.guide_sha256 === pin.guide_sha256 &&
    expected.guide_sha256 === actual.guide_sha256 &&
    expected.evaluation_id === actual.evaluation_id &&
    expected.precision === actual.precision &&
    expected.raw.n === actual.raw?.n &&
    expected.raw.d === actual.raw?.d &&
    expected.scaled.n === actual.scaled?.n &&
    expected.scaled.d === actual.scaled?.d &&
    JSON.stringify(expected.exportRow) === JSON.stringify(actual.exportRow) &&
    expected.label === actual.label &&
    expected.tooltip === actual.tooltip &&
    expected.coordinate === actual.coordinate &&
    expected.unit === actual.unit &&
    expected.direction === actual.direction &&
    expected.scale === actual.scale &&
    expected.substitution === actual.substitution &&
    JSON.stringify(expected.mark) === JSON.stringify(actual.mark) &&
    JSON.stringify(expected.sources) === JSON.stringify(actual.sources)
  );
}
function validateSource(s: Snapshot, row: Observation, req: MonitorRequest) {
  const id = row.candidate.key;
  requireMatch(
    req.members.includes(id) &&
      row.provider === row.candidate.provider &&
      exact(row.scale).n > 0n,
  );
  requireMatch(
    s.capabilities.some(
      (c) =>
        c.instrument === id &&
        c.dimension === "access" &&
        c.status === "available" &&
        c.operations.includes("evaluate"),
    ),
  );
  if (row.candidate.kind === "listing")
    requireMatch(row.currency === row.candidate.currency);
}
function checkedSource(s: Snapshot, lookup: Map<string, Observation>, key: string) {
  const row = lookup.get(key);
  requireMatch(row);
  const id = row.candidate.key;
  requireMatch(
    s.capabilities.some(
      (c) =>
        c.instrument === id &&
        c.dimension === "method" &&
        c.status === "available" &&
        c.evidence_revision === pin.guide_sha256,
    ),
  );
  requireMatch(
    !s.failures.some(
      (f) => f.code === "consistency_defect" && f.instruments.includes(id),
    ),
  );
  return row;
}
function level(
  s: Snapshot,
  scale: Scale,
  req: MonitorRequest,
  row: Observation,
  mark: Mark,
) {
  validateSource(s, row, req);
  return render(
    s,
    scale,
    mark,
    [row],
    null,
    times(exact(row.amount), exact(row.scale)),
    unitOf(row),
  );
}
// The client has already validated the request digest, receipts and schema.
// Copy once so later transport mutations cannot change the approved display.
export function project(snapshot: Snapshot, scale: Scale, req: MonitorRequest) {
  const s = structuredClone(snapshot);
  const levels: Display[] = [];
  const results: Display[] = [];
  const blocked: Blocked[] = [];
  const lookup = new Map<string, Observation>();
  const valid =
    s.guide_sha256 === pin.guide_sha256 &&
    req.guide_sha256 === pin.guide_sha256 &&
    s.generation === req.generation &&
    s.method_version === req.method_version &&
    Object.hasOwn(places, scale);
  for (const row of s.observations) {
    const mark = {
      scope: req.scope,
      instrument: row.candidate.key,
      observed: row.observed,
      measure: row.field,
      revision: s.revision,
    };
    try {
      if (!valid) continue;
      levels.push(level(s, scale, req, row, mark));
      lookup.set(row.key, row);
    } catch {
      blocked.push({ mark, reason: "consistency_defect" });
    }
  }
  for (const f of s.findings) {
    const { mark } = f;
    if (f.status === "blocked") {
      blocked.push({ mark, reason: f.reason });
      continue;
    }
    try {
      requireMatch(valid);
      const rows = f.operands.map((o) => checkedSource(s, lookup, o.observation_key));
      if (mark.scope === "chain" && f.method_id === "spread" && rows.length === 2) {
        const reason = chainBreak(rows[0], rows[1]);
        if (reason) {
          blocked.push({ mark, reason });
          continue;
        }
      }
      const { amount, unit } = recompute(f, rows, s, req);
      results.push(render(s, scale, mark, rows, f, amount, unit));
    } catch {
      blocked.push({ mark, reason: "consistency_defect" });
    }
  }
  return freeze({ levels, results, blocked });
}
