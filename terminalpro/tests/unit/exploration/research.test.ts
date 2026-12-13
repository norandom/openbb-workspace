import { expect, it } from "vitest";
import { researchChart } from "~/lib/exploration/research";
import { explorationFixtures } from "./fixtures";

const { dated, paired, fiscal } = explorationFixtures;

it("passes each source's original decimal observations to its compatible native research axis", () => {
  for (const [rows, axis] of [
    [paired.left, "percent"],
    [paired.right, "price_usd"],
  ] as const) {
    const chart = researchChart(rows);
    expect(chart.status).toBe("ready");
    if (chart.status !== "ready") throw new Error(chart.reason);
    expect(chart.axis).toBe(axis);
    expect(
      chart.series[0].points.map((point) => [point.label, point.value, point.display]),
    ).toEqual(rows.map(({ ref, amount }) => [ref.period, amount, amount]));
  }
});

it("withholds charts that would silently merge a date or change scale, time, units or basis", () => {
  const row = dated.rows[0];
  const incompatible = [
    dated.rows,
    fiscal.rows,
    [row, paired.right[0]],
    [row, { ...row, ref: { ...row.ref, period: "FY2023" } }],
    [row, { ...row, ref: { ...row.ref, basis: "forecast" } }],
    [row, { ...row, ref: { ...row.ref, frequency: "weekly" } }],
    [{ ...row, ref: { ...row.ref, scale: "1000" } }],
    [{ ...row, amount: "1".repeat(310) }],
  ];
  for (const rows of incompatible)
    expect(researchChart(rows).status).toBe("unavailable");
});

it("keeps legends short and distinct for different editions of one field", () => {
  const row = dated.rows[0];
  const chart = researchChart([
    row,
    { ...row, ref: { ...row.ref, revision: "another-edition" } },
  ]);
  if (chart.status !== "ready") throw new Error(chart.reason);
  expect(chart.series.map(({ label }) => label)).toEqual([
    "DFII10 · value",
    "DFII10 · value (2)",
  ]);
  expect(chart.series[1].description).toContain("another-edition");
});
