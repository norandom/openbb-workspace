import { expect, it } from "vitest";
import { project } from "~/components/Widgets/Monitor/display";
import { historyPoints } from "~/components/Widgets/Monitor/historyOptions";
import { monitorOpening } from "~/components/Widgets/Monitor/Tables";
import { monitorCapture } from "~/components/Widgets/Monitor/journeyCapture";
import { nativeEdition } from "~/components/General/Table/nativeEdition";
import { sourceRow } from "~/components/General/Table/nativeTableRows";
import { specialistSelection } from "~/lib/exploration/specialist";
import { nativeIncome } from "./nativeFixtures";
import {
  captureTable,
  nativeInputs,
  tableListing,
  captureView,
} from "~/lib/exploration/journey/capture";
import { createSelection } from "~/lib/exploration/selection";
import { end, example, req, revision, start } from "../monitor/example";

function opening() {
  const snapshot = example();
  const id = "fmp:NASDAQ:MSFT:USD:common";
  for (const o of snapshot.observations) {
    Object.assign(o.candidate, {
      key: id,
      provider: "fmp",
      ticker: "MSFT",
      identifier: "MSFT",
      exchange: "NASDAQ",
    });
    o.provider = "fmp";
  }
  for (const c of snapshot.capabilities) c.instrument = id;
  const request = { ...req, selected: id, active: [id], members: [id] };
  const projection = project(snapshot, "native", request);
  const point = historyPoints(projection, request, revision)[0];
  return { request, data: monitorOpening(projection, point, request, revision)! };
}

it("captures the latest watchlist observation, inspected mark and visible history independently", () => {
  const { request, data } = opening();
  const row = monitorCapture(data, request, "watchlist-row");
  const mark = monitorCapture(data, request, "mark");
  const range = monitorCapture(data, request, "range");
  expect(row?.selection.rows.map((r) => r.period)).toEqual([end]);
  expect(mark?.selection.rows.map((r) => r.period)).toEqual([start]);
  expect(range?.selection.rows.map((r) => r.period)).toEqual([start, end]);
  expect(mark?.selection.subject).toEqual({
    kind: "listing",
    provider: "fmp",
    venue: "NASDAQ",
    symbol: "MSFT",
    listingId: request.selected,
  });
  expect(mark?.selection.inputs.window).toEqual({ start, end });
  expect(mark?.selection.stamp.revision).toBe(revision);
  expect(mark?.focus).toEqual({
    kind: "mark",
    key: data.selection.inspector.binding.markId,
  });
  const original = data.originals.get("k0")!;
  data.originals.set("k0", {
    ...original,
    candidate: { ...original.candidate, identifier: "OTHER" },
  });
  expect(monitorCapture(data, request, "mark")).toBeUndefined();
});

it("uses the chosen FRED table field and exact selected row references", () => {
  const ref = {
    source: "fred",
    dataset: "economy.fred_series",
    instrument: "DFII10",
    field: "DFII10",
    rowId: "key",
    basis: "level",
    unit: "percent",
    currency: null,
    scale: "1",
    revision: "edition",
    period: start,
    institution: "Board",
    frequency: "Daily",
  };
  const rows = [ref, { ...ref, field: "PCE", instrument: "PCE", rowId: "pce" }].map(
    (ref) => ({ ref, amount: "3", sourceLink: "#source" }),
  );
  const view = createSelection({
    revision: "local-view",
    rows,
    rowIds: rows.map((r) => r.ref.rowId),
    bindings: [],
  });
  if (view.status !== "ready") throw Error(view.reason);
  const source = {
    widget: "economy_fred_series_fred_obb",
    symbol: "DFII10,PCE",
    cutoff: end,
    start: null,
    end,
    transform: "pch",
    frequency: "d",
  } as const;
  const capture = captureTable(view, source, "DFII10");
  expect(capture?.selection).toMatchObject({
    origin: "table-row",
    rows: [ref],
    subject: { seriesKey: "DFII10", institution: "Board" },
    inputs: { window: { start: null, end }, frequency: "d", transform: "pch" },
    stamp: { revision: "edition", availableAsOf: null },
  });
  expect(captureTable(view, source, undefined)).toBeUndefined();
});

it("requires a reconciled market identity for native fiscal rows and preserves the actual field and edition", () => {
  const evidence = structuredClone(nativeIncome);
  if (evidence.metadata.status !== "known") throw Error();
  const meta = evidence.metadata.value;
  meta.fields = {
    revenue: { unit: "currency", scale: 1, currency_field: "reported_currency" },
  } as typeof meta.fields;
  meta.effective_query.period = "annual";
  meta.effective_query.limit = 5;
  const widget = "equity_fundamental_income_fmp_obb";
  const edition = nativeEdition(widget, evidence)!;
  const row = sourceRow(edition, evidence.originalRows[0], 0, "revenue")!;
  const source = {
    widget,
    field: row.ref.field,
    symbol: "TEST",
    start: row.ref.period,
    end: row.ref.period,
    cutoff: row.ref.revision,
    edition: "live",
  } as const;
  const view = specialistSelection([row], source)!;
  const listing = tableListing({
    provider: "fmp",
    symbol: "TEST",
    name: "Test",
    exchange: "NASDAQ",
    exchangeShortName: null,
    listingId: "id",
    issuerId: null,
    currency: "USD",
  });
  expect(captureTable(view, source, source.field)).toBeUndefined();
  const capture = captureTable(
    view,
    source,
    source.field,
    listing,
    nativeInputs(meta.effective_query),
  )!;
  expect(capture.selection).toMatchObject({
    subject: { venue: "NASDAQ", listingId: "id" },
    rows: [row.ref],
    field: "revenue",
    stamp: { revision: evidence.acquiredAt, cutoff: null, availableAsOf: null },
    inputs: { period: "annual", limit: 5 },
  });
  const changed = specialistSelection(
    [
      {
        ...row,
        ref: { ...row.ref, revision: "different" },
        sourceLink: "https://source.example/fiscal",
      },
    ],
    source,
  )!;
  expect(captureView(changed, capture)).toBeUndefined();
});
