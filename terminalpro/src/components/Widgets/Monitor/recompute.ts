import type { MonitorRequest, Snapshot } from "../../../lib/monitor/contract";
import { type Amount, difference, exact, ratio, requireMatch, times } from "./amounts";

import { chainBreak } from "./chainBreak";

export type Observation = Snapshot["observations"][number];
export type Finding = Extract<Snapshot["findings"][number], { status: "checked" }>;
const hundred = exact("100");

export function unitOf(row: Observation) {
  if (typeof row.currency !== "string") return row.unit;
  return row.unit === "currency/share"
    ? `${row.currency}/share`
    : `${row.unit} (${row.currency})`;
}
function factor(row: Observation, method: string) {
  const scale = exact(row.scale);
  requireMatch(scale.n > 0n);
  if (row.candidate.kind === "series") {
    const unit = row.unit.toLowerCase();
    if (method === "rate_bp") {
      requireMatch(unit === "percent" || unit === "decimal");
      return times(scale, unit === "percent" ? hundred : exact("10000"));
    }
    requireMatch(
      /^index( |$)/.test(unit) && ["points", "return_pct", "indexed"].includes(method),
    );
  } else {
    requireMatch(
      typeof row.currency === "string" && !["rate_bp", "points"].includes(method),
    );
    if (row.candidate.kind === "listing") {
      requireMatch(
        row.currency === row.candidate.currency &&
          row.field === "close" &&
          row.unit === "currency/share" &&
          row.basis === "splits_only" &&
          typeof row.session === "string",
      );
    } else requireMatch(["native", "return_pct", "indexed", "spread"].includes(method));
  }
  return scale;
}
function civilDay(instant: string, zone: string) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(new Date(instant));
}
function micros(instant: string) {
  const fraction = instant.match(/\.(\d+)/)?.[1] ?? "";
  return BigInt(Date.parse(instant)) * 1000n + BigInt(fraction.padEnd(6, "0").slice(3));
}
function date(row: Observation) {
  const day =
    row.observed.length === 10 ? row.observed : civilDay(row.observed, row.zone);
  requireMatch(typeof row.session !== "string" || row.session === day);
  return day;
}
function validateDates(
  f: Finding,
  rows: Observation[],
  s: Snapshot,
  req: MonitorRequest,
) {
  const { start, end, cutoff } = req.window;
  const last = f.mark.observed;
  requireMatch(start <= last && last <= end);
  const cohort = f.mark.scope === "cohort";
  const previous = cohort
    ? req.horizon === "previous"
    : f.mark.measure.startsWith("previous.");
  if (cohort) {
    const group = s.cohorts.filter((g) => g.included.includes(rows[0].candidate.key));
    requireMatch(
      group.length === 1 &&
        group[0].horizon === req.horizon &&
        group[0].end === last &&
        group[0].start === date(rows[0]),
    );
  }
  if (previous) requireMatch(date(rows[0]) < last);
  for (const row of rows) {
    const day = date(row);
    requireMatch(
      (previous || start <= day) && day <= last && last <= civilDay(cutoff, row.zone),
    );
    if (row.observed.length > 10) requireMatch(micros(row.observed) <= micros(cutoff));
    if (typeof row.calendar !== "string") continue;
    const calendar = s.calendars.find((c) => c.key === row.calendar);
    requireMatch(
      calendar && calendar.zone === row.zone && calendar.sessions.includes(day),
    );
    // Cohort endpoints use the intersection of member calendars.
    if (previous && !cohort && day < last)
      requireMatch(!calendar.sessions.some((d) => day < d && d < last));
  }
}
function pair(a: Observation, b: Observation, end: string) {
  for (const key of [
    "candidate",
    "field",
    "basis",
    "unit",
    "currency",
    "cadence",
    "calendar",
    "provider",
    "institution",
    "operation",
    "zone",
  ] as const) {
    requireMatch(JSON.stringify(a[key]) === JSON.stringify(b[key]));
  }
  requireMatch(difference(exact(a.scale), exact(b.scale)).n === 0n);
  requireMatch(date(b) === end && (a.key === b.key || date(a) < end));
}
function change(
  f: Finding,
  rows: Observation[],
  values: Amount[],
  terms: string[],
  req: MonitorRequest,
) {
  const { method_id: method, mark } = f;
  if (mark.scope === "chain") {
    requireMatch(rows.length === 2 && !chainBreak(rows[0], rows[1]));
    return {
      amount: difference(values[1], values[0]),
      expression: `${terms[1]} − ${terms[0]}`,
      unit: unitOf(rows[0]),
    };
  }
  const relative = method === "relative_pp";
  requireMatch(rows.length === (relative ? 4 : 2));
  pair(rows[0], rows[1], mark.observed);
  requireMatch(mark.instrument === rows[0].candidate.key);
  const [a, b, c, d] = terms;
  const [start, end, base, close] = values;
  if (relative) {
    pair(rows[2], rows[3], mark.observed);
    requireMatch(
      mark.instrument === req.selected && rows[2].candidate.key === req.comparison,
    );
    requireMatch(
      date(rows[0]) === date(rows[2]) && rows[0].cadence === rows[2].cadence,
    );
    requireMatch(
      req.currency_mode === "local_returns" || rows[0].currency === rows[2].currency,
    );
    return {
      amount: times(hundred, difference(ratio(end, start), ratio(close, base))),
      expression: `100 × (${b} / ${a} − ${d} / ${c}) pp`,
      unit: "pp",
    };
  }
  if (method === "indexed")
    return {
      amount: times(hundred, ratio(end, start)),
      expression: `100 × ${b} / ${a}`,
      unit: "index",
    };
  if (method === "return_pct")
    return {
      amount: times(hundred, difference(ratio(end, start), exact("1"))),
      expression: `100 × (${b} / ${a} − 1) %`,
      unit: "%",
    };
  requireMatch(["native", "rate_bp", "points"].includes(method));
  const suffix = method === "rate_bp" ? " bp" : method === "points" ? " points" : "";
  return {
    amount: difference(end, start),
    expression: `${b} − ${a}${suffix}`,
    unit: suffix.trim() || unitOf(rows[0]),
  };
}
function breadth(f: Finding, rows: Observation[], values: Amount[], s: Snapshot) {
  const { mark, method_id: method } = f;
  const keys = new Set(rows.map((r) => r.candidate.key));
  const groups = s.cohorts.filter(
    (g) => g.included.length === keys.size && g.included.every((id) => keys.has(id)),
  );
  requireMatch(groups.length === 1 && mark.scope === "cohort");
  const [group] = groups;
  const size = keys.size;
  const stride = group.start === group.end ? 1 : 2;
  requireMatch(group.end === mark.observed && rows.length === stride * size);
  requireMatch(JSON.stringify(group.exclusions) === JSON.stringify(f.exclusions));
  const counts = {
    advancing: 0,
    unchanged: 0,
    declining: 0,
    excluded: group.exclusions.length,
  };
  for (let i = 0; i < rows.length; i += stride) {
    const a = rows[i];
    const b = rows[i + stride - 1];
    requireMatch(group.included[i / stride] === a.candidate.key);
    requireMatch(
      a.candidate.kind === "listing" &&
        mark.instrument === `watchlist:${a.candidate.instrument_type}`,
    );
    pair(a, b, group.end);
    requireMatch(date(a) === group.start && a.basis === group.basis);
    const move = difference(ratio(values[i + stride - 1], values[i]), exact("1")).n;
    counts[move > 0n ? "advancing" : move < 0n ? "declining" : "unchanged"]++;
  }
  if (method === "advancing_fraction")
    return {
      amount: ratio(exact(String(counts.advancing)), exact(String(size))),
      expression: `${counts.advancing} / ${size}`,
      unit: "fraction",
    };
  requireMatch(Object.hasOwn(counts, method));
  const count = counts[method as keyof typeof counts];
  const expression =
    method === "excluded"
      ? `${group.members.length} − ${size}`
      : `count(${method}) = ${count} of ${size}`;
  return { amount: exact(String(count)), expression, unit: "count" };
}
function expanded<T>(items: T[], method: string) {
  const size = method === "relative_pp" ? 4 : 2;
  return items.length === size / 2 ? items.flatMap((item) => [item, item]) : items;
}
export function recompute(
  f: Finding,
  rows: Observation[],
  s: Snapshot,
  req: MonitorRequest,
) {
  const { mark, method_id: method } = f;
  requireMatch(
    mark.revision === s.revision &&
      exact(f.residual).n === 0n &&
      exact(f.tolerance).n === 0n,
  );
  if (mark.scope === "chain") {
    requireMatch(
      req.role === "commodities" &&
        method === "spread" &&
        rows.length === 2 &&
        rows.every((o) => req.active.includes(o.candidate.key)) &&
        mark.instrument === rows[0].candidate.key &&
        mark.observed === rows[0].observed &&
        mark.measure === `spread.${rows[1].candidate.key}` &&
        !s.failures.some((f) => f.scope === "chain"),
    );
  } else if (mark.scope === "history") {
    requireMatch(
      [`window.${method}`, `previous.${method}`].includes(mark.measure) &&
        ["native", "rate_bp", "points", "return_pct"].includes(method),
    );
  } else {
    requireMatch(
      mark.measure === method &&
        (mark.scope === "comparison"
          ? ["indexed", "relative_pp"].includes(method)
          : mark.scope === "cohort"),
    );
  }
  validateDates(f, rows, s, req);
  const values = rows.map((row, i) => {
    const op = f.operands[i];
    const multiplier = factor(row, method);
    requireMatch(
      op.amount === row.amount && !difference(exact(op.factor), multiplier).n,
    );
    return times(exact(row.amount), multiplier);
  });
  const terms = f.operands.map((o) =>
    o.factor === "1" ? o.amount : `(${o.amount} × ${o.factor})`,
  );
  const result =
    mark.scope === "cohort" && method !== "return_pct"
      ? breadth(f, rows, values, s)
      : change(
          f,
          expanded(rows, method),
          expanded(values, method),
          expanded(terms, method),
          req,
        );
  requireMatch(
    result.expression === f.expression &&
      !difference(result.amount, exact(f.value)).n &&
      !difference(result.amount, exact(f.independent)).n,
  );
  return result;
}
