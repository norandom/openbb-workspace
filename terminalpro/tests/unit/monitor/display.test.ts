import { expect, it } from "vitest";
import {
  matchesDisplay,
  project,
} from "../../../src/components/Widgets/Monitor/display";
import { pin, request, snapshot } from "../../../src/lib/monitor/contract";

const unknown = { reason: "unknown" };
const start = "2026-03-02";
const end = "2026-03-03";
const acquired = `${end}T22:00:00Z`;
const req = request.parse({
  ...pin,
  role: "equities",
  generation: 1,
  method_version: "v1",
  members: ["A"],
  active: ["A"],
  selected: "A",
  comparison: null,
  horizon: "window",
  scope: "history",
  window: { start, end, cutoff: acquired, zone: "UTC" },
  currency_mode: "same_currency",
});
const receipt = {
  key: "r",
  provider: "p",
  operation: "close",
  content_sha256: "d".repeat(64),
  acquired,
};
const revision = "a".repeat(64);
function example(
  method_id = "native",
  amounts = ["3", "4.005"],
  value: unknown = "1.005",
  expression = "4.005 − 3",
) {
  const rate = method_id === "rate_bp";
  const observations = amounts.map((amount, i) => ({
    ...receipt,
    key: `k${i}`,
    field: rate ? "rate" : "close",
    institution: "Bank",
    receipts: ["r"],
    revision: null,
    amount,
    scale: "1",
    unit: rate ? "Percent" : "currency/share",
    currency: rate ? unknown : "USD",
    basis: rate ? "native" : "splits_only",
    cadence: "Daily",
    observed: i ? end : start,
    zone: "UTC",
    session: i ? end : start,
    calendar: unknown,
    published: unknown,
    vintage: unknown,
    candidate: {
      key: "A",
      provider: "p",
      identifier: "A",
      ...(rate
        ? { kind: "series", cadence: "Daily", seasonal_adjustment: unknown }
        : {
            kind: "listing",
            ticker: "A",
            issuer: "Firm",
            exchange: "X",
            currency: "USD",
            instrument_type: "stock",
            share_class: unknown,
            exposure: unknown,
          }),
    },
  }));
  return snapshot.parse({
    ...pin,
    generation: 1,
    method_version: "v1",
    revision,
    request_digest: revision,
    evaluation_id: "test",
    observations,
    receipts: [receipt],
    calendars: [],
    failures: [],
    cohorts: [],
    capabilities: [
      { instrument: "A", dimension: "timing", status: "unavailable", reason: "stale" },
      ...["access", "method"].map((dimension) => ({
        instrument: "A",
        dimension,
        status: "available",
        operations: ["evaluate"],
        evidence_revision: pin.guide_sha256,
      })),
    ],
    findings: [
      {
        status: "checked",
        method_id,
        mark: {
          scope: "history",
          measure: `window.${method_id}`,
          instrument: "A",
          observed: end,
          revision,
        },
        operands: observations.map((o) => ({
          observation_key: o.key,
          amount: o.amount,
          factor: rate ? "100" : "1",
        })),
        exclusions: [],
        expression,
        value,
        independent: value,
        tolerance: "0",
        residual: "0",
      },
    ],
  });
}
it("binds exact sources to labels, tooltip, substitution and export", () => {
  const s = example();
  const {
    levels,
    results: [result],
  } = project(s, "native", req);
  expect(result).toMatchObject({
    label: "+1.01",
    coordinate: 1.005,
    unit: "USD/share",
    freshness: "stale",
    arithmetic: "checked",
    direction: "up",
    sources: s.observations,
  });
  expect(result.tooltip).toContain("+1.01 USD/share");
  expect(result.substitution).toContain("4.005 − 3");
  expect(levels[1]).toMatchObject({ label: "4.01", direction: "positive" });
  expect(levels[1].tooltip).not.toContain("up");
  expect(levels[1].exportRow).toMatchObject({
    amount: "4.005",
    unit: "USD/share",
    mark: { revision, observed: end },
  });
  expect(matchesDisplay(result, result)).toBe(true);
  for (const mismatch of [
    { label: "+1.00" },
    { tooltip: "-1.01" },
    { unit: "EUR" },
    { mark: levels[1].mark },
    { coordinate: 1.01 },
    { guide_sha256: "a".repeat(64) as typeof pin.guide_sha256 },
    { sources: levels[1].sources },
    { substitution: "4 − 3" },
    { raw: { n: 1n, d: 1n } },
  ]) {
    expect(matchesDisplay(result, { ...result, ...mismatch })).toBe(false);
  }
  s.observations[0].amount = "0";
  expect(result.sources[0].amount).toBe("3");
  expect(Object.isFrozen(result.sources[0])).toBe(true);
});
it("shifts native amounts while preserving small signs and source precision", () => {
  const s = example("native", ["4.005", "3"], "-1.005", "3 − 4.005");
  expect(project(s, "native", req).results[0].label).toBe("-1.01");
  for (const scale of ["million", "billion"] as const) {
    const {
      levels,
      results: [result],
    } = project(s, scale, req);
    expect(result).toMatchObject({
      label: "-0.00",
      direction: "down",
      unit: `${scale} USD/share`,
    });
    expect(result.substitution).toContain(scale);
    expect(levels[0].sources[0].amount).toBe("4.005");
    expect(levels[0].exportRow?.amount).toBe(
      scale === "million" ? "0.000004005" : "0.000000004005",
    );
  }
});
it("keeps bp precision and ratios independent of price scale", () => {
  const rate = example(
    "rate_bp",
    ["2", "2.000001"],
    "0.0001",
    "(2.000001 × 100) − (2 × 100) bp",
  );
  expect(project(rate, "million", req).results[0]).toMatchObject({
    label: "+0.0001",
    unit: "bp",
  });
  const ratio = example(
    "return_pct",
    ["3", "4"],
    { numerator: "100", denominator: "3" },
    "100 × (4 / 3 − 1) %",
  );
  expect(project(ratio, "billion", req).results[0]).toMatchObject({
    label: "+33.33",
    unit: "%",
  });
});
it("blocks disagreement even below display precision", () => {
  for (const damage of [
    (s: ReturnType<typeof example>) => {
      s.guide_sha256 = "b".repeat(64) as typeof pin.guide_sha256;
    },
    (s: ReturnType<typeof example>) => {
      s.findings[0].mark.revision = "c".repeat(64);
    },
    (s: ReturnType<typeof example>) => {
      s.findings[0].operands[0].factor = "2";
    },
    (s: ReturnType<typeof example>) => {
      s.observations[0].amount = "3.00001";
    },
    (s: ReturnType<typeof example>) => {
      s.findings[0].expression = "4 − 3";
    },
    (s: ReturnType<typeof example>) => {
      s.findings[0].independent = "1.00501";
    },
    (s: ReturnType<typeof example>) => {
      s.findings[0].value = "1.005000000000000000000001";
    },
  ]) {
    const s = example();
    damage(s);
    const output = project(s, "native", req);
    expect(output.results).toHaveLength(0);
    expect(output.blocked).toHaveLength(1);
  }
});
it("checks one-session breadth against the eligible denominator", () => {
  const s = example(
    "advancing_fraction",
    ["3", "3"],
    { numerator: "0", denominator: "1" },
    "0 / 1",
  );
  const f = s.findings[0];
  f.mark = {
    ...f.mark,
    scope: "cohort",
    instrument: "watchlist:stock",
    measure: f.method_id,
  };
  f.operands.shift();
  s.cohorts = [
    {
      members: ["A"],
      included: ["A"],
      exclusions: [],
      start: end,
      end,
      basis: "splits_only",
      membership: unknown,
      horizon: "window",
    },
  ];
  const request = { ...req, window: { ...req.window, start: end } };
  expect(project(s, "million", request).results[0]).toMatchObject({
    label: "0.00",
    direction: "zero",
    unit: "fraction",
  });
  f.expression = "0 / 2";
  expect(project(s, "native", request).results).toEqual([]);
});
it("checks above safe integer precision and refuses a changed date", () => {
  const s = example(
    "native",
    ["9007199254740993", "9007199254740993.005"],
    "0.005",
    "9007199254740993.005 − 9007199254740993",
  );
  expect(project(s, "native", req).results[0].label).toBe("+0.01");
  s.findings[0].mark.observed = start;
  expect(project(s, "native", req).results).toEqual([]);
});
it("rejects a previous-year operand on a window mark and requires the end inside the requested dates", () => {
  const s = example();
  const first = s.observations[0];
  first.session = first.observed = "2025-01-02";
  expect(project(s, "native", req).results).toEqual([]);
  const previous = { ...req, window: { ...req.window, start: end } };
  s.findings[0].mark.measure = "previous.native";
  first.session = first.observed = start;
  expect(project(s, "native", previous).results[0].sources[0]).toEqual(first);
  expect(
    project(s, "native", { ...req, window: { ...req.window, end: start } }).results,
  ).toEqual([]);
});
it("checks cutoff instants and window days in the source zone", () => {
  const s = example();
  for (const o of s.observations) o.zone = "America/New_York";
  const last = s.observations[1];
  last.observed = "2026-03-04T00:00:00.000002Z";
  const at = (cutoff: string) =>
    project(s, "native", { ...req, window: { ...req.window, cutoff } }).results;
  expect(at(last.observed)).toHaveLength(1);
  expect(at("2026-03-04T00:00:00.000001Z")).toHaveLength(0);
  last.observed = end;
  expect(at("2026-03-03T02:00:00Z")).toHaveLength(0);
});
it("retains the preceding cohort session only on a previous horizon", () => {
  const s = example(
    "return_pct",
    ["3", "4"],
    { numerator: "100", denominator: "3" },
    "100 × (4 / 3 − 1) %",
  );
  const f = s.findings[0];
  f.mark = { ...f.mark, scope: "cohort", measure: f.method_id };
  s.cohorts = [
    {
      members: ["A"],
      included: ["A"],
      exclusions: [],
      start,
      end,
      basis: "splits_only",
      membership: unknown,
      horizon: "previous",
    },
  ];
  const request = {
    ...req,
    horizon: "previous" as const,
    window: { ...req.window, start: end },
  };
  expect(project(s, "native", request).results[0].sources).toEqual(s.observations);
  s.cohorts[0].horizon = "window";
  expect(project(s, "native", { ...request, horizon: "window" }).results).toEqual([]);
});
it("checks previous history against the supplied source calendar", () => {
  const s = example();
  s.findings[0].mark.measure = "previous.native";
  for (const o of s.observations) o.calendar = "cal";
  s.calendars = [
    {
      key: "cal",
      revision: "r",
      zone: "UTC",
      cadence: "Daily",
      start,
      end,
      sessions: [start, end],
      holidays: [],
      delay_seconds: 0,
    },
  ];
  const previous = { ...req, window: { ...req.window, start: end } };
  expect(project(s, "native", previous).results).toHaveLength(1);
  s.observations[0].session = s.observations[0].observed = "2025-01-02";
  expect(project(s, "native", previous).results).toHaveLength(0);
});
