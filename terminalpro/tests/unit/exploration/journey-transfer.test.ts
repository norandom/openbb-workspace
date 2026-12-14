import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  mark,
  watchlist,
} from "../../../../../../verification/market-monitor/tests/journey-contracts/examples";
import { normalizeDefinition } from "../../../src/lib/exploration/journey/mappings";
import { createTransfer } from "../../../src/lib/exploration/journey/transfer";
import type {
  DestinationId,
  Inputs,
  Selection,
} from "../../../src/lib/exploration/journey/types";

const widgets = JSON.parse(
  readFileSync("../../../contracts/widgets.json", "utf8"),
);
const price = "equity_price_historical_fmp_obb";
const news = "news_company_fmp_obb";
const income = "equity_fundamental_income_fmp_obb";
const ratios = "equity_fundamental_ratios_fmp_obb";
const fred = "economy_fred_series_fred_obb";
const estimates = "equity_estimates_historical_fmp_obb";
const allowed = { discoverable: true, available: true };
const definition = (id: string, raw = widgets[id]) =>
  normalizeDefinition(id, raw, "widget-v1", allowed)!;
const period = { start: "2024-12-01", end: "2025-03-01" };
const listing = { ...watchlist, period };
const macro: Selection = {
  ...listing,
  subject: {
    kind: "series",
    institution: "Federal Reserve Board",
    dataset: "FRED",
    seriesKey: "DFII10",
  },
  inputs: { provider: "fred", frequency: "d", transform: "pch" },
  field: "rate",
};

function setup() {
  const context = {
    catalog: [price, news, income, ratios, fred].map((id) => definition(id)),
    accessRevision: "grant-1",
    localAccess: {
      "dated-evidence": allowed,
      "chart-editor": allowed,
      "research-chart": allowed,
    },
  };
  const transfer = createTransfer(() => context);
  function preview(input: Selection, id: DestinationId, edits: Inputs = {}) {
    const choice = transfer.discover(input).find((c) => c.destination === id)!;
    return transfer.preview(input, choice, edits);
  }
  function plan(input: Selection, id: DestinationId, edits: Inputs = {}) {
    const result = preview(input, id, edits);
    if (!result.ok) throw new Error(result.reason);
    return result.value;
  }
  return { context, transfer, preview, plan };
}

describe("catalog transfer previews", () => {
  it("uses the installed ID and endpoint, checks descriptor drift, and hides private choices", () => {
    expect(widgets[estimates].name).toBe(widgets[price].name);
    expect(
      normalizeDefinition(estimates, widgets[estimates], "v1", allowed),
    ).toBeNull();
    expect(
      normalizeDefinition(price, widgets[estimates], "v1", allowed),
    ).toBeNull();
    const { context, transfer } = setup();
    context.catalog = context.catalog.map((d) =>
      d.id === news
        ? { ...d, discoverable: false }
        : d.id === price
          ? {
              ...d,
              parameters: d.parameters.filter((p) => p.name !== "interval"),
            }
          : d,
    );
    const choices = transfer.discover(listing);
    expect(choices.some((c) => c.destination === news)).toBe(false);
    expect(
      choices.find((c) => c.destination === price)?.unavailableReason,
    ).toBeTruthy();
    expect(
      choices.find((c) => c.destination === fred)?.unavailableReason,
    ).toBeTruthy();
  });
  it("retains the verified listing and exposes the catalog's inclusive 31-day news limit and paging", () => {
    expect(
      widgets[news].params.find(
        (p: { paramName: string }) => p.paramName === "start_date",
      ).description,
    ).toContain("31 days inclusive");
    const { plan, preview } = setup();
    const p = plan(listing, news);
    expect(p.subject).toEqual(listing.subject);
    expect(p.inputs).toMatchObject({
      window: { start: "2025-01-30", end: period.end },
      page: 0,
      limit: 10,
      provider: "fmp",
    });
    expect(p.changes).toContainEqual({
      key: "window",
      before: period,
      after: p.inputs.window,
      disposition: "changed",
    });
    expect(preview(listing, news, { page: 100 }).ok).toBe(false);
    expect(
      preview(listing, news, { window: { ...period, end: "2025-02-31" } }).ok,
    ).toBe(false);
    expect(plan(listing, price).inputs).toMatchObject({
      interval: "1d",
      adjustment: "splits_only",
      window: period,
    });
  });
  it("requires a fiscal count when absent and keeps fiscal choices across compatible views", () => {
    const { plan, transfer } = setup();
    const p = plan(listing, income);
    expect(p).toMatchObject({
      acquisition: "request",
      field: "revenue",
      missing: ["limit"],
      inputs: { period: "annual" },
    });
    expect(transfer.confirm(p).ok).toBe(false);
    expect(p.changes).toContainEqual({
      key: "window",
      before: period,
      after: null,
      disposition: "dropped",
    });
    expect(plan(mark, ratios).inputs).toMatchObject({
      period: "annual",
      limit: 5,
      ttm: "exclude",
    });
  });
  it("requires explicit proxy selection even when the previous view has a saved proxy", () => {
    const { plan, transfer } = setup();
    const series = {
      ...macro,
      inputs: { ...macro.inputs, proxy: listing.subject },
    };
    const pending = plan(series, price);
    expect(pending.missing).toContain("proxy");
    expect(transfer.confirm(pending).ok).toBe(false);
    const p = plan(series, price, { proxy: listing.subject });
    expect(p.subject).toEqual(listing.subject);
    expect(p.changes).toContainEqual({
      key: "subject",
      before: series.subject,
      after: listing.subject,
      disposition: "changed",
    });
    expect(transfer.confirm(p).ok).toBe(true);
    expect(plan(series, fred).inputs).toMatchObject({
      frequency: "d",
      transform: "pch",
      aggregation_method: "eop",
      use_cache: true,
    });
  });
  it("reuses selected observations and never requests on preview, cancellation, denial or incompatible edits", () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const { plan, preview, transfer, context } = setup();
      expect(plan(mark, "dated-evidence")).toMatchObject({
        acquisition: "reuse",
        source: { rows: mark.rows },
      });
      const p = plan(listing, price);
      expect(preview(listing, price, { interval: "1m" }).ok).toBe(false);
      context.catalog = context.catalog.map((d) =>
        d.id === price ? { ...d, available: false } : d,
      );
      expect(transfer.confirm(p)).toEqual({ ok: false, reason: "denied" });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  });
});

it("revalidates effective defaults and access revisions before accepting the exact plan", () => {
  const { transfer, plan, context } = setup();
  const old = plan(listing, news);
  context.catalog = context.catalog.map((d) =>
    d.id !== news
      ? d
      : {
          ...d,
          parameters: d.parameters.map((p) =>
            p.name === "limit" ? { ...p, defaultValue: 25 } : p,
          ),
        },
  );
  expect(transfer.confirm(old)).toEqual({ ok: false, reason: "changed" });
  const replacement = plan(listing, news);
  expect(replacement.changes).toContainEqual({
    key: "limit",
    before: null,
    after: 25,
    disposition: "defaulted",
  });
  context.accessRevision = "grant-2";
  expect(transfer.confirm(replacement)).toEqual({
    ok: false,
    reason: "changed",
  });
});

it("discloses incompatible periods and trailing basis, rejects unknown defaults, and keeps the historical cutoff", () => {
  const { transfer, plan, context } = setup();
  const fiscal: Selection = {
    ...mark,
    inputs: { ...mark.inputs, period: "q4", ttm: "include" },
    stamp: { ...mark.stamp, cutoff: "2025-03-05" },
  };
  const proposed = plan(fiscal, ratios);
  expect(proposed.inputs.cutoff).toBe("2025-03-05");
  expect(proposed.changes).toEqual(
    expect.arrayContaining([
      { key: "period", before: "q4", after: "annual", disposition: "changed" },
      {
        key: "ttm",
        before: "include",
        after: "exclude",
        disposition: "changed",
      },
    ]),
  );
  context.catalog = context.catalog.map((d) =>
    d.id !== fred
      ? d
      : {
          ...d,
          parameters: d.parameters.map((p) =>
            p.name === "aggregation_method"
              ? { ...p, allowed: ["invented"], defaultValue: "invented" }
              : p,
          ),
        },
  );
  expect(
    transfer.discover(macro).find((c) => c.destination === fred)
      ?.unavailableReason,
  ).toBeTruthy();
  expect(
    transfer.discover(mark).find((c) => c.destination === "research-chart")
      ?.unavailableReason,
  ).toContain("USD share prices");
});

it("drops basis when the same ratios field and period change from including TTM to excluding it", () => {
  const { plan } = setup();
  const fiscal: Selection = {
    ...mark,
    field: "asset_turnover",
    stamp: { ...mark.stamp, dataset: "ratios" },
    inputs: {
      ...mark.inputs,
      period: "annual",
      basis: "trailing",
      ttm: "include",
    },
  };
  const proposed = plan(fiscal, ratios);
  expect(proposed.inputs).toMatchObject({ period: "annual", ttm: "exclude" });
  expect(proposed.changes).toContainEqual({
    key: "basis",
    before: "trailing",
    after: null,
    disposition: "dropped",
  });
});

it("disables Research chart for same-series duplicate dates and preserves Dated evidence", () => {
  const { transfer, preview } = setup();
  const ref = { ...mark.rows[0], unit: "USD/share" };
  const rows = [ref, { ...ref, rowId: "a-different-row-key" }];
  const duplicate = { ...mark, rows, stamp: { ...mark.stamp, rows } };
  expect(
    transfer.discover(duplicate).find((c) => c.destination === "research-chart")
      ?.unavailableReason,
  ).toContain("share a date");
  expect(preview(duplicate, "research-chart")).toEqual({
    ok: false,
    reason: "incompatible",
  });
  expect(preview(duplicate, "dated-evidence").ok).toBe(true);
  const twoSeries = {
    ...duplicate,
    rows: [ref, { ...rows[1], instrument: "fmp:NASDAQ:AAPL" }],
  };
  expect(preview(twoSeries, "research-chart").ok).toBe(true);
});
