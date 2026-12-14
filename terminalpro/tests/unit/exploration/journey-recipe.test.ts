import { expect, it, vi } from "vitest";
import { acquireReplay } from "~/components/General/Table/Chart/JourneyReplay";
import { seriesKey } from "~/lib/exploration/alignment";
import { createHistory } from "~/lib/exploration/journey/history";
import {
  decodeJourney,
  encodeJourney,
  journeyNewsDigest,
  journeyRowsDigest,
} from "~/lib/exploration/journey/recipe";
import type { ObservationRef, Snapshot } from "~/lib/exploration/journey/types";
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
  subject: {
    ...mark.subject,
    listingId: JSON.stringify(["fmp", "NASDAQ", "MSFT"]),
  },
};
const axis = seriesKey(row);
const snapshot = {
  chart: "groupedColumn",
  axes: { x: "period", y: [axis] },
  window: period,
  filters: [
    {
      column: axis,
      model: { filterType: "number", type: "greaterThan", filter: 3 },
    },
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

it("restores a selected second series only on the same underlying statement row and saved axis", () => {
  const copy = saved();
  const child = copy.steps[1];
  const field = "gross_profit";
  const secondary = seriesKey({ ...row, field });
  const point = [row.dataset, row.instrument, field, period.end, 0];
  function withSelection(axis: string, key: unknown[]) {
    const snapshot = {
      ...child.snapshot,
      axes: { x: "period", y: [axis] },
      selectedKeys: [JSON.stringify(key)],
    };
    return decodeJourney({
      ...copy,
      steps: [copy.steps[0], { ...child, snapshot }],
    });
  }
  expect(withSelection(secondary, point).ok).toBe(true);
  expect(withSelection(axis, point).ok).toBe(false);
  expect(withSelection(secondary, [...point.slice(0, 4), 1]).ok).toBe(false);
});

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
  expect(encodeJourney(tree, { ...context, digests: new Map() }).ok).toBe(
    false,
  );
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
    return {
      ...copy,
      steps: [copy.steps[0], { ...last, selectionKeys: keys }],
    };
  }
  const bytes = () =>
    new TextEncoder().encode(JSON.stringify(current())).length;
  while (16384 - bytes() > 125) keys.push(`k${keys.length}`.padEnd(120, "k"));
  const remaining = 16384 - bytes();
  keys.push("v".repeat(remaining - 3));
  expect(bytes()).toBe(16384);
  expect(decodeJourney(current()).ok).toBe(true);
  const larger = {
    ...current(),
    steps: current().steps.map((s, i) =>
      i
        ? {
            ...s,
            inputs: { ...s.inputs, basis: s.inputs.basis!.replace("a", "á") },
          }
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
  expect(JSON.stringify(result.value)).not.toContain(
    "ephemeral-evaluation-handle",
  );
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
    await journeyNewsDigest({
      clipped: false,
      items: [{ ...item, generation: 18 }],
    }),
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
  expect(
    decodeJourney({ ...copy, source: { ...source, symbol: "IBM" } }).ok,
  ).toBe(false);
  const single = createHistory({
    ...opening,
    snapshot: {
      ...snapshot,
      focus: { kind: "control", key: "Private headline text" },
    },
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
  expect(decodeJourney({ ...copy, steps: [conflicting, child] }).ok).toBe(
    false,
  );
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
])(
  "checks FMP discovery's exchange-qualified identity %s %s",
  (venue, listingId, valid) => {
    const copy = saved();
    const [a, b] = copy.steps;
    const subject = { ...a.subject, venue, listingId };
    expect(decodeJourney({ ...copy, steps: [{ ...a, subject }, b] }).ok).toBe(
      valid,
    );
  },
);

it.each(["native", "fred"])(
  "checks each %s date against selection and stamp windows, allowing sparse observations",
  (kind) => {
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
      return decodeJourney({
        ...copy,
        source,
        activeId: basis.id,
        steps: [step],
      }).ok;
    }
    expect(replay([dates.start, dates.end])).toBe(true);
    expect(replay(["1990-06-30"])).toBe(false);
    expect(replay(["2025-01-07"], dates, { ...dates, end: "2025-01-06" })).toBe(
      false,
    );
    expect(replay(["2025-01-07"], { ...dates, start: "2025-01-08" })).toBe(
      false,
    );
    expect(
      replay(
        ["2025-02-30"],
        { ...dates, end: "2025-03-01" },
        { ...dates, end: "2025-03-01" },
      ),
    ).toBe(false);
  },
);

it("reads the private widget through the versioned reader, rejecting malformed v2 data", async () => {
  const { readPersonalRecipe } = await import(
    "~/lib/exploration/personalRecipe"
  );
  expect(readPersonalRecipe(saved())).toEqual(saved());
  expect(() => readPersonalRecipe({ ...saved(), rows: [] })).toThrow();
});

it("ties a historical holding step to the parent observation stamp and selected keys", () => {
  const copy = saved();
  const [income, chart] = copy.steps;
  const holding = {
    ...chart,
    destination: "equity_fundamental_ratios_fmp_obb",
    evidenceFrom: income.id,
    inputs: { ...chart.inputs, cutoff: period.end },
  };
  const decode = (step: typeof holding) =>
    decodeJourney({ ...copy, steps: [income, step] }).ok;
  expect(decode(holding)).toBe(true);
  expect(
    decode({ ...holding, stamp: { ...holding.stamp, digest: "f".repeat(64) } }),
  ).toBe(false);
  expect(decode({ ...holding, evidenceFrom: holding.id })).toBe(false);
  expect(decode({ ...holding, field: "unrelated" })).toBe(false);
  expect(decode({ ...holding, selectionKeys: ["other"] })).toBe(false);
});

it("reopens a historical holding after verifying the parent without requesting historical native values", async () => {
  const source = await import(
    "~/components/General/Table/Chart/journeyReplayEvidence"
  );
  const access = await import(
    "~/components/General/Table/Chart/journeyReplayAccess"
  );
  const copy = saved();
  const [income, chart] = copy.steps;
  const holding = {
    ...chart,
    destination: "equity_fundamental_ratios_fmp_obb" as const,
    evidenceFrom: income.id,
    inputs: { ...chart.inputs, cutoff: period.end },
  };
  const recipe = { ...copy, steps: [income, holding] };
  const read = vi.spyOn(source, "sourceEvidence").mockResolvedValue({
    digest: income.stamp.digest,
    revision: income.stamp.revision,
    view: { rows: [] } as never,
  });
  const grant = vi.spyOn(access, "replayAccess").mockReturnValue({
    context: {
      catalog: [
        { id: holding.destination, revision: "valid", available: true },
      ],
    },
  } as never);
  try {
    expect(
      await acquireReplay(recipe, holding, new Map(), new AbortController()),
    ).toEqual({ withheld: true });
    expect(read.mock.calls.map((call) => call[1].id)).toEqual([income.id]);
    grant.mockReturnValue(undefined);
    await expect(
      acquireReplay(recipe, holding, new Map(), new AbortController()),
    ).rejects.toThrow("unavailable");
  } finally {
    read.mockRestore();
    grant.mockRestore();
  }
});

it("accepts the exact reviewed receipt when the provider timestamps each request", async () => {
  const source = await import(
    "~/components/General/Table/Chart/journeyReplayEvidence"
  );
  const copy = saved();
  const root = copy.steps[0];
  const receipts = new Map();
  let requests = 0;
  const read = vi
    .spyOn(source, "sourceEvidence")
    .mockImplementation(async () => ({
      digest: "b".repeat(64),
      revision: String(++requests),
    }));
  try {
    const first = await acquireReplay(
      copy,
      root,
      new Map(),
      new AbortController(),
      receipts,
    );
    const review = first.review!;
    const confirmed = await acquireReplay(
      copy,
      root,
      new Map([[root.id, review.edition]]),
      new AbortController(),
      receipts,
    );
    expect(confirmed.current?.revision).toBe("1");
    expect(read).toHaveBeenCalledTimes(1);
    expect(
      (
        await acquireReplay(
          copy,
          root,
          new Map([[root.id, review.edition]]),
          new AbortController(),
        )
      ).review?.edition.revision,
    ).toBe("2");
  } finally {
    read.mockRestore();
  }
});

it("saves a cutoff-bearing local editor as selected observations", async () => {
  const { savedWorkspace } = await import(
    "~/components/General/Table/Chart/JourneySave"
  );
  const view = { rows: [{ ref: row, amount: "9", sourceLink: "#row" }] };
  const recipe = await savedWorkspace(
    { ...context, frame: { selection: view } } as never,
    {
      readTree: () => tree,
      pages: new Map([
        [
          "chart",
          {
            view,
            plan: { inputs: { cutoff: period.end } },
            separateCurrent: false,
          },
        ],
      ]),
    } as never,
  );
  expect(recipe.steps[1].evidenceFrom).toBeUndefined();
  expect(recipe.steps[1].stamp.digest).toBe(await journeyRowsDigest(view.rows));
});

it("checks origin ownership against the current dashboard before reading the widget", async () => {
  const { freshOrigin } = await import(
    "~/components/General/Table/Chart/journeyReplayAccess"
  );
  const { useAppStore } = await import("~/lib/state/app");
  const { useAuthStore } = await import("~/lib/state/auth");
  const { useBackendConnectorStore } = await import(
    "~/lib/state/backendConnector"
  );
  const api = await import("~/api/dashboard.api");
  const recipe = saved();
  const data = {
    widgets: [
      { id: origin.widget, widgetId: source.widget, sourceId: "backend" },
    ],
  };
  useAuthStore.setState({ user: { uuid: "owner", token: "test" } as never });
  useBackendConnectorStore.setState({
    apiSources: [
      {
        id: "backend",
        widgets: { [source.widget]: { widgetId: source.widget } },
      },
    ] as never,
  });
  useAppStore.setState({ items: { [origin.dashboard]: { data } } as never });
  const owned = vi.spyOn(api, "getOwnedDashboards");
  const check = () => freshOrigin(recipe, new AbortController().signal);
  try {
    owned.mockResolvedValue({ owned: {} } as never);
    expect(await check()).toBeUndefined();
    const record = {
      creator: true,
      is_shared: true,
      content: { index: origin.dashboard, data },
    };
    owned.mockResolvedValue({
      owned: { [origin.dashboard]: { ...record, creator: false } },
    } as never);
    expect(await check()).toBeUndefined();
    owned.mockResolvedValue({ owned: { [origin.dashboard]: record } } as never);
    expect(await check()).toEqual(data);
    owned.mockResolvedValue({
      owned: { [origin.dashboard]: { ...record, is_shared: false } },
    } as never);
    expect(await check()).toEqual(data);
  } finally {
    owned.mockRestore();
  }
});

it("requires a current provider or exchange-qualified identifier on independent listing replay", async () => {
  const { listingMatches } = await import(
    "~/components/General/Table/Chart/journeyReplayEvidence"
  );
  const current = {
    provider: "fmp",
    ticker: "MSFT",
    identifier: "MSFT",
    exchange: "NASDAQ",
    key: "fmp:NASDAQ:MSFT:USD:common",
  };
  for (const listingId of [
    current.key,
    "MSFT",
    '["fmp","NASDAQ","MSFT"]',
    "fmp:NASDAQ:MSFT",
    "fmp:MSFT:NASDAQ",
    "fmp:symbol:MSFT:exchange:NASDAQ",
  ])
    expect(listingMatches({ ...mark.subject, listingId }, current)).toBe(true);
  for (const listingId of [
    "opaque-unrelated",
    "fmp:NASDAQ:MSFT:EUR:common",
    "fmp:MSFT:NYSE",
  ])
    expect(listingMatches({ ...mark.subject, listingId }, current)).toBe(false);
  expect(
    listingMatches(
      { ...mark.subject, listingId: "MSFT" },
      { ...current, exchange: "NYSE" },
    ),
  ).toBe(false);
});

it("withholds a FRED origin whose current declaration no longer has the verified endpoint", async () => {
  const { sourceEvidence } = await import(
    "~/components/General/Table/Chart/journeyReplayEvidence"
  );
  const access = await import(
    "~/components/General/Table/Chart/journeyReplayAccess"
  );
  const reader = await import("~/components/General/Table/fredExploration");
  const id = "economy_fred_series_fred_obb";
  const recipe = saved();
  const data = {
    ...recipe,
    source: {
      widget: id,
      symbol: "DFII10",
      start: null,
      end: null,
      cutoff: "2025-01-01",
    },
  } as const;
  const step = { ...recipe.steps[0], destination: id } as const;
  const fresh = vi
    .spyOn(access, "freshOrigin")
    .mockResolvedValue({ widgets: [] } as never);
  const grant = vi.spyOn(access, "replayAccess").mockReturnValue({
    source: { id: "backend", url: window.location.origin + "/data" },
    originAvailable: true,
    context: {
      catalog: [{ id, available: true, revision: "", parameters: [] }],
    },
  } as never);
  const fetcher = vi.spyOn(reader, "acquire");
  try {
    await expect(
      sourceEvidence(data, step, new AbortController()),
    ).rejects.toThrow("unavailable");
    expect(fetcher).not.toHaveBeenCalled();
  } finally {
    fresh.mockRestore();
    grant.mockRestore();
    fetcher.mockRestore();
  }
});

it("rebinds saved columns only to one matching financial series across editions", async () => {
  const { replaySettings } = await import(
    "~/components/General/Table/Chart/journeyReplaySettings"
  );
  const current = { ...row, revision: "2026-03-02T00:00:00Z" };
  const view = (refs: ObservationRef[]) =>
    ({ rows: refs.map((ref) => ({ ref })) }) as never;
  const key = seriesKey(current);
  expect(replaySettings(snapshot, view([current]))).toMatchObject({
    axes: { x: "period", y: [key] },
    filters: [{ column: key }],
    focus: {
      kind: "control",
      key: JSON.stringify(["gridcell", "income", 0, row.rowId, key]),
    },
  });
  expect(
    replaySettings(snapshot, view([{ ...current, unit: "different" }])),
  ).toBeUndefined();
  expect(
    replaySettings(
      snapshot,
      view([current, { ...current, revision: "2026-03-03T00:00:00Z" }]),
    ),
  ).toBeUndefined();
});
