import { expect, it } from "vitest";
import { seriesKey } from "~/lib/exploration/alignment";
import { createHistory } from "~/lib/exploration/journey/history";
import {
  decodeJourney,
  encodeJourney,
  journeyNewsDigest,
  journeyRowsDigest,
} from "~/lib/exploration/journey/recipe";
import type { Snapshot } from "~/lib/exploration/journey/types";
import { mark } from "../../../../../../verification/market-monitor/tests/journey-contracts/examples";

const period = mark.period;
const row = {
  ...mark.rows[0],
  dataset: "equity/fundamental/income",
  instrument: "MSFT",
  basis: "annual requested · flow coverage unknown",
  revision: "2026-03-01T00:00:00Z",
  rowId: JSON.stringify([
    "equity/fundamental/income",
    "MSFT",
    "revenue",
    period.end,
    0,
  ]),
};
const source = {
  widget: "equity_fundamental_income_fmp_obb",
  edition: "live",
  symbol: "MSFT",
  field: row.field,
  start: period.start,
  end: period.end,
  cutoff: period.end,
} as const;
const origin = {
  dashboard: "c920734a-09ff-426f-991f-11daf4c60724",
  tab: "Equity",
  widget: "income",
};
const stamp = {
  ...mark.stamp,
  dataset: row.dataset,
  revision: row.revision,
  rows: [row],
};
const selection = {
  ...mark,
  stamp,
  rows: [row],
  inputs: { ...mark.inputs, basis: row.basis },
  subject: { ...mark.subject, listingId: JSON.stringify(["fmp", "NASDAQ", "MSFT"]) },
};
const axis = seriesKey(row);
const snapshot = {
  chart: "groupedColumn",
  axes: { x: "period", y: [axis] },
  window: period,
  filters: [
    { column: axis, model: { filterType: "number", type: "greaterThan", filter: 3 } },
  ],
  comparison: null,
  scroll: { top: 3.25, left: 7 },
  selectedKeys: [row.rowId],
  focus: {
    kind: "control",
    key: JSON.stringify(["gridcell", "income", 0, row.rowId, axis]),
  },
} satisfies Snapshot;
const opening = {
  id: "income",
  destination: source.widget,
  selection,
  stamp,
  snapshot,
};
const root = createHistory(opening);
const tree = {
  ...root,
  activeId: "chart",
  steps: new Map([
    ["income", { ...root.steps.get("income")!, preferredChildId: "chart" }],
    [
      "chart",
      {
        ...opening,
        id: "chart",
        destination: "chart-editor" as const,
        parentId: "income",
        preferredChildId: null,
      },
    ],
  ]),
};
const context = {
  source,
  origin,
  digests: new Map(["income", "chart"].map((id) => [id, "a".repeat(64)])),
};

function saved() {
  const result = encodeJourney(tree, context);
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

it("round-trips the linked tree, native row keys, editor columns, filters and grid focus", () => {
  const copy = saved();
  expect(decodeJourney(JSON.parse(JSON.stringify(copy)))).toEqual({
    ok: true,
    value: copy,
  });
  expect(copy.steps[1]).toMatchObject({
    snapshot,
    selectionKeys: [row.rowId],
    stamp: { digest: "a".repeat(64) },
  });
  expect(copy).toMatchObject({
    activeId: "chart",
    origin,
    source,
    steps: [{ preferredChildId: "chart" }, { parentId: "income" }],
  });
  expect(JSON.stringify(copy)).not.toContain('"rows"');
});

it("rejects orphaned, cyclic, duplicate and cross-branch references", () => {
  const copy = saved();
  const [a, b] = copy.steps;
  for (const steps of [
    [a, b, b],
    [a, { ...b, parentId: "gone" }],
    [a, { ...b, parentId: b.id }],
    [{ ...a, parentId: b.id }, b],
    [{ ...a, preferredChildId: a.id }, b],
    [a, { ...b, parentId: null }],
  ])
    expect(decodeJourney({ ...copy, steps }).ok).toBe(false);
  expect(decodeJourney({ ...copy, activeId: "gone" }).ok).toBe(false);
});

it("rejects extra fields, raw and malformed selectors, credentials, URLs and oversized payloads", () => {
  const copy = saved();
  const [a, b] = copy.steps;
  for (const invalid of [
    { ...a, rows: [row] },
    { ...a, inputs: { api_key: "abc" } },
    { ...a, stamp: { ...a.stamp, token: "abc" } },
    { ...a, inputs: { interval: "2d" } },
    { ...a, subject: { ...a.subject, listingId: "https://site.test/a" } },
    { ...a, selectionKeys: [JSON.stringify([row])] },
    { ...a, selectionKeys: [row.rowId, row.rowId] },
    { ...a, snapshot: { ...snapshot, axes: { x: "session=abc", y: [] } } },
  ])
    expect(decodeJourney({ ...copy, steps: [invalid, b] }).ok).toBe(false);
  expect(decodeJourney({ ...copy, steps: Array(100).fill(b) }).ok).toBe(false);
  expect(encodeJourney(tree, { ...context, digests: new Map() }).ok).toBe(false);
});

it("checks observation values even when source revisions and row keys match", async () => {
  const original = { ref: row, amount: "91.2345", sourceLink: "#source" };
  expect(await journeyRowsDigest([original])).toMatch(/^[a-f0-9]{64}$/);
  expect(await journeyRowsDigest([original])).not.toBe(
    await journeyRowsDigest([{ ...original, amount: "91.23" }]),
  );
});

it("measures the exact UTF-8 bytes and rejects an overrun of one byte", () => {
  const copy = saved();
  const last = copy.steps[1];
  const keys = [...last.selectionKeys];
  function current() {
    return { ...copy, steps: [copy.steps[0], { ...last, selectionKeys: keys }] };
  }
  const bytes = () => new TextEncoder().encode(JSON.stringify(current())).length;
  while (16384 - bytes() > 125) keys.push(`k${keys.length}`.padEnd(120, "k"));
  const remaining = 16384 - bytes();
  keys.push("v".repeat(remaining - 3));
  expect(bytes()).toBe(16384);
  expect(decodeJourney(current()).ok).toBe(true);
  const larger = {
    ...current(),
    steps: current().steps.map((s, i) =>
      i
        ? { ...s, inputs: { ...s.inputs, basis: s.inputs.basis!.replace("a", "á") } }
        : s,
    ),
  };
  expect(new TextEncoder().encode(JSON.stringify(larger)).length).toBe(16385);
  expect(decodeJourney(larger).ok).toBe(false);
});

it("persists stable monitor mark coordinates and excludes the request's generation and evaluation handle", () => {
  const raw = JSON.stringify([
    1234,
    "ephemeral-evaluation-handle",
    {
      scope: "comparison",
      instrument: "fmp:NASDAQ:MSFT:USD:common",
      observed: period.end,
      measure: "close",
      revision: "b".repeat(64),
    },
    "native",
  ]);
  const single = createHistory({
    ...opening,
    snapshot: { ...snapshot, focus: { kind: "mark", key: raw } },
  });
  const result = encodeJourney(single, context);
  if (!result.ok) throw Error(result.reason);
  const focus = result.value.steps[0].snapshot.focus;
  expect(focus).toEqual({
    kind: "mark",
    key: JSON.stringify([
      "monitor-mark",
      "comparison",
      "fmp:NASDAQ:MSFT:USD:common",
      period.end,
      "close",
      "b".repeat(64),
      "native",
    ]),
  });
  expect(JSON.stringify(result.value)).not.toContain("ephemeral-evaluation-handle");
  const invalid = {
    ...result.value.steps[0],
    snapshot: { ...snapshot, focus: { kind: "mark", key: raw } },
  };
  expect(decodeJourney({ ...result.value, steps: [invalid] }).ok).toBe(false);
});

it("verifies the document page and ignores the new request generation", async () => {
  const item = {
    symbol: "MSFT",
    date: "2026-03-01T10:00:00Z",
    title: "A filing",
    ordinal: 0,
    generation: 17,
    content_status: "metadata_only",
    url: "https://example.test/filing",
  };
  const digest = await journeyNewsDigest({ clipped: false, items: [item] });
  expect(
    await journeyNewsDigest({ clipped: false, items: [{ ...item, generation: 18 }] }),
  ).toBe(digest);
  expect(
    await journeyNewsDigest({
      clipped: false,
      items: [{ ...item, title: "Updated filing" }],
    }),
  ).not.toBe(digest);
});

it("rejects a root locator that resolves another subject and hides transient focus text", () => {
  const copy = saved();
  expect(decodeJourney({ ...copy, source: { ...source, symbol: "IBM" } }).ok).toBe(
    false,
  );
  const single = createHistory({
    ...opening,
    snapshot: { ...snapshot, focus: { kind: "control", key: "Private headline text" } },
  });
  const result = encodeJourney(single, context);
  if (!result.ok) throw Error(result.reason);
  expect(result.value.steps[0].snapshot.focus).toEqual({ kind: "heading" });
  expect(JSON.stringify(result.value)).not.toContain("headline");
});

it.each([
  "listing",
  "provider",
  "dataset",
  "row issuer",
  "row dataset",
  "row field",
  "proxy",
])("rejects a conflicting %s in an otherwise valid native step", (name) => {
  const copy = saved();
  const [root, child] = copy.steps;
  const nativeKey = JSON.parse(row.rowId);
  if (name === "row issuer") nativeKey[1] = "IBM";
  if (name === "row dataset") nativeKey[0] = "equity/fundamental/ratios";
  if (name === "row field") nativeKey[2] = "dividendYield";
  const selectionKeys = [JSON.stringify(nativeKey)];
  const conflicting = {
    ...root,
    selectionKeys,
    snapshot: { ...root.snapshot, selectedKeys: selectionKeys },
    ...(name === "listing" && {
      subject: { ...root.subject, listingId: "fmp:NYSE:IBM" },
    }),
    ...(name === "provider" && { stamp: { ...root.stamp, source: "fred" } }),
    ...(name === "dataset" && {
      stamp: { ...root.stamp, dataset: "equity/fundamental/ratios" },
    }),
    ...(name === "proxy" && {
      inputs: {
        ...root.inputs,
        proxy: {
          ...mark.subject,
          symbol: "IBM",
          listingId: "fmp:NYSE:IBM",
          venue: "NYSE",
        },
      },
    }),
  };
  expect(decodeJourney({ ...copy, steps: [conflicting, child] }).ok).toBe(false);
});

it("preserves a FRED series origin and its separately acquired FMP proxy branch", () => {
  const copy = saved();
  const [income] = copy.steps;
  const fred = "economy_fred_series_fred_obb";
  const fredSource = {
    widget: fred,
    symbol: "DFII10",
    start: period.start,
    end: period.end,
    cutoff: period.end,
  };
  const subject = {
    kind: "series",
    institution: "Federal Reserve Board",
    seriesKey: "DFII10",
    dataset: "FRED",
  };
  const selectionKeys = [`fred:DFII10:${period.end}:0`];
  const root = {
    ...income,
    id: "macro",
    destination: fred,
    field: "DFII10",
    subject,
    selectionKeys,
    stamp: { ...income.stamp, source: "fred", dataset: "economy.fred_series" },
    inputs: { provider: "fred" },
    snapshot: {
      ...snapshot,
      axes: { x: null, y: [] },
      chart: null,
      filters: [],
      focus: { kind: "heading" },
      selectedKeys: selectionKeys,
    },
    preferredChildId: income.id,
  };
  const child = {
    ...income,
    parentId: root.id,
    preferredChildId: null,
    inputs: { ...income.inputs, provider: "fmp", proxy: income.subject },
  };
  const tree = {
    ...copy,
    source: fredSource,
    rootId: root.id,
    activeId: child.id,
    steps: [root, child],
  };
  expect(decodeJourney(tree).ok).toBe(true);
  expect(
    decodeJourney({
      ...tree,
      steps: [{ ...root, subject: { ...subject, dataset: "income" } }, child],
    }).ok,
  ).toBe(false);
  const wrongKeys = [`fred:PCE:${period.end}:0`];
  expect(
    decodeJourney({
      ...tree,
      steps: [
        {
          ...root,
          selectionKeys: wrongKeys,
          snapshot: { ...root.snapshot, selectedKeys: wrongKeys },
        },
        child,
      ],
    }).ok,
  ).toBe(false);
});

it.each([
  ["NASDAQ", "fmp:symbol:MSFT:exchange:NASDAQ", true],
  ["New York", "fmp:symbol:MSFT:exchange:New%20York", true],
  ["NASDAQ", "fmp:MSFT:NASDAQ", true],
  ["NASDAQ", "fmp:symbol:IBM:exchange:NASDAQ", false],
  ["NASDAQ", "fmp:symbol:MSFT:exchange:NYSE", false],
])("checks FMP discovery's exchange-qualified identity %s %s", (venue, listingId, valid) => {
  const copy = saved();
  const [a, b] = copy.steps;
  const subject = { ...a.subject, venue, listingId };
  expect(decodeJourney({ ...copy, steps: [{ ...a, subject }, b] }).ok).toBe(valid);
});

it.each([
  "native",
  "fred",
])("checks each %s date against selection and stamp windows, allowing sparse observations", (kind) => {
  const copy = saved();
  const [basis] = copy.steps;
  const dates = { start: "2025-01-02", end: "2025-01-09" };
  const source =
    kind === "fred"
      ? {
          widget: "economy_fred_series_fred_obb",
          symbol: "DFII10",
          ...dates,
          cutoff: dates.end,
        }
      : { ...copy.source, ...dates };
  function replay(days: string[], period = dates, coverage = dates) {
    const selectionKeys = days.map((d, i) =>
      kind === "fred"
        ? `fred:DFII10:${d}:${i}`
        : JSON.stringify([row.dataset, row.instrument, row.field, d, i]),
    );
    const step = {
      ...basis,
      period,
      selectionKeys,
      destination: source.widget,
      preferredChildId: null,
      stamp: { ...basis.stamp, coverage },
      snapshot: { ...basis.snapshot, selectedKeys: selectionKeys },
      ...(kind === "fred" && {
        field: "DFII10",
        subject: {
          kind: "series",
          institution: "Board",
          dataset: "FRED",
          seriesKey: "DFII10",
        },
        stamp: {
          ...basis.stamp,
          coverage,
          source: "fred",
          dataset: "economy.fred_series",
        },
      }),
    };
    return decodeJourney({ ...copy, source, activeId: basis.id, steps: [step] }).ok;
  }
  expect(replay([dates.start, dates.end])).toBe(true);
  expect(replay(["1990-06-30"])).toBe(false);
  expect(replay(["2025-01-07"], dates, { ...dates, end: "2025-01-06" })).toBe(false);
  expect(replay(["2025-01-07"], { ...dates, start: "2025-01-08" })).toBe(false);
  expect(
    replay(
      ["2025-02-30"],
      { ...dates, end: "2025-03-01" },
      { ...dates, end: "2025-03-01" },
    ),
  ).toBe(false);
});
