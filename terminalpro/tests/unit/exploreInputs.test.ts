import { expect, it } from "vitest";
import { chartDates, reportingTopic } from "~/lib/monitor/explorationInputs";

const shared = {
  start: "2024-01-01",
  end: "2024-03-05",
  cutoff: "2024-03-04T20:00:00Z",
  zone: "UTC",
};

it("keeps local dates separate from the shared window and retains the as-of boundary", () => {
  const bounds = { start: "2024-02-01", end: "2024-03-01" };
  const result = chartDates(shared, bounds);
  bounds.end = "2024-03-02";
  expect(result).toEqual({ ...shared, start: "2024-02-01", end: "2024-03-01" });
  expect(Object.isFrozen(result)).toBe(true);
  expect(chartDates(shared)).toEqual(shared);
  expect(() => chartDates(shared, { ...bounds, start: "2024-02-30" })).toThrow();
  expect(() => chartDates(shared, { ...bounds, start: "2024-03-03" })).toThrow();
});

it("retains the selected topic and never fills in an absent proxy", () => {
  const input = {
    role: "macro" as const,
    instrument: "fred:DFII10",
    window: { ...shared },
  };
  expect(reportingTopic(input, null, 0).listing).toBeNull();
  const proxy = {
    kind: "proxy" as const,
    key: "fmp:NYSE_ARCA:GLD:USD:fund",
    symbol: "GLD",
    relationship: "Analyst-selected gold fund",
  };
  const topic = reportingTopic(input, proxy, 1);
  proxy.symbol = "IAU";
  input.window.end = "2024-04-04";
  expect(topic.listing?.symbol).toBe("GLD");
  expect(topic.window.end).toBe("2024-03-05");
  expect([topic, topic.listing, topic.window].every(Object.isFrozen)).toBe(true);
  expect(() => reportingTopic(input, { ...proxy, relationship: " " }, 0)).toThrow();
  expect(() =>
    reportingTopic(
      input,
      { kind: "direct", key: "fmp:NYSE_ARCA:GLD:USD:fund", symbol: "GLD" },
      0,
    ),
  ).toThrow();
  expect(() => reportingTopic(input, null, -1)).toThrow();
});
