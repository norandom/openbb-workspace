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

export { end, example, req, revision, start, unknown };
