import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";
import type { ExploreEntry } from "~/components/General/Table/Chart/ExploreEntry";
import { project } from "~/components/Widgets/Monitor/display";
import { useHistory } from "~/components/Widgets/Monitor/History";
import { historyPoints } from "~/components/Widgets/Monitor/historyOptions";
import { monitorOpening, Watchlist } from "~/components/Widgets/Monitor/Tables";
import { explorationFixtures } from "./exploration/fixtures";
import { example, req, revision } from "./monitor/example";

type Entry = ComponentProps<typeof ExploreEntry>;
let picked: Entry;
let restore: (() => void) | undefined;
let saved: Entry["source"] | undefined;
const evaluate = vi.hoisted(() => vi.fn());
const resolve = vi.hoisted(() => vi.fn());
const auth = { user: { token: "session", uuid: "analyst" } };
vi.mock("~/lib/state/auth", () => ({
  useAuthStore: Object.assign((select) => select(auth), { getState: () => auth }),
}));
vi.mock("~/components/Widgets/Monitor/guide", () => ({
  verifiedGuide: async () => "checked",
}));
vi.mock("~/lib/monitor/transport", () => ({
  monitorTransport: () => ({ resolve, evaluate }),
}));
vi.mock("~/components/General/Table/Chart/ExploreEntry", () => ({
  useReopenSource: () => saved,
  ExploreEntry: (props: Entry) => (
    <button
      type="button"
      onClick={() => {
        picked = props;
        restore = props.captureReturn?.();
      }}
    >
      Explore
    </button>
  ),
}));
vi.mock("~/components/General/Table/Chart/echarts/EChartsHost", () => ({
  EChartsHost: () => null,
}));
const sample = explorationFixtures.paired.left;
const id = "fred:DFII10";
const data = example(
  "rate_bp",
  sample.map((r) => r.amount),
);
const request = {
  ...req,
  role: "macro" as const,
  selected: id,
  members: [id],
  active: [id],
  window: {
    ...explorationFixtures.handoff.opening.dates,
    cutoff: explorationFixtures.handoff.opening.cutoff.timestamp,
    zone: explorationFixtures.handoff.opening.cutoff.zone,
  },
};
data.observations.forEach((row, i) => {
  row.key = sample[i].ref.rowId;
  row.observed = row.session = sample[i].ref.period;
  row.provider = row.candidate.provider = "fred";
  row.candidate.key = id;
  row.candidate.identifier = "DFII10";
});
for (const cap of data.capabilities) cap.instrument = id;
const projected = project(data, "native", request);
const row = {
  id,
  group: "",
  name: "Real yield",
  unit: "percent",
  last: "1.81",
  previous: "",
  window: "",
  date: sample[2].ref.period,
};
function Monitor({ edition = revision }: { edition?: string }) {
  const view = useHistory(
    projected,
    request,
    edition,
    undefined,
    undefined,
    undefined,
    true,
  );
  return (
    <section className="monitor-surface">
      <Watchlist rows={[row]} selected={id} rowExplore={view.rowExplore} />
      <section aria-label="History">{view.history}</section>
      {view.source}
    </section>
  );
}
it("carries identical checked evidence from a row and history and restores the opener", async () => {
  const { rerender } = render(<Monitor />);
  fireEvent.click(screen.getByRole("button", { name: /2024-02-29/ }));
  const history = await within(
    screen.getByRole("region", { name: "History" }),
  ).findByRole("button", { name: "Explore" });
  const table = within(screen.getByRole("table", { name: "Watchlist" })).getByRole(
    "button",
    { name: "Explore" },
  );
  expect(resolve).not.toHaveBeenCalled();
  history.focus();
  fireEvent.click(history);
  const mark = picked.frame;
  expect(picked.capture?.selection).toMatchObject({
    origin: "mark",
    field: data.observations[0].field,
    subject: { seriesKey: "DFII10" },
    rows: [{ rowId: sample[1].ref.rowId }],
  });
  expect(mark.selection.rows.map((r) => [r.ref.rowId, r.amount])).toEqual(
    sample.map((r) => [r.ref.rowId, r.amount]),
  );
  expect(mark.selection.inspector?.rows[0].ref.rowId).toBe(sample[1].ref.rowId);
  expect(picked.source).toMatchObject({
    instrument: id,
    start: request.window.start,
    end: request.window.end,
    cutoff: request.window.cutoff,
  });
  table.focus();
  fireEvent.click(table);
  expect(picked.frame.selection).toEqual(mark.selection);
  expect(picked.capture?.selection).toMatchObject({
    origin: "watchlist-row",
    rows: [{ rowId: sample[2].ref.rowId }],
  });
  history.focus();
  restore?.();
  expect(table).toHaveFocus();
  resolve.mockResolvedValue({ candidates: [data.observations[0].candidate] });
  expect(
    await mark.research.authorize(
      "dated-evidence",
      mark.selection.rows,
      new AbortController().signal,
    ),
  ).toBe(true);
  rerender(<Monitor edition={"f".repeat(64)} />);
  expect(screen.queryAllByRole("button", { name: "Explore" })).toHaveLength(0);
  expect(mark.research.signal.aborted).toBe(true);
});
it("revokes the opening when a provider no longer grants the selected instrument", async () => {
  resolve.mockResolvedValue({ candidates: [] });
  render(<Monitor />);
  fireEvent.click(
    await within(screen.getByRole("region", { name: "History" })).findByRole("button", {
      name: "Explore",
    }),
  );
  const { research, selection } = picked.frame;
  await act(async () =>
    expect(
      await research.authorize(
        "dated-evidence",
        selection.rows,
        new AbortController().signal,
      ),
    ).toBe(false),
  );
  expect(research.signal.aborted).toBe(true);
});

it("links an indexed comparison to both checked inputs and the verified method", () => {
  const snapshot = example("indexed", ["2.000", "3.000"], "150", "100 × 3.000 / 2.000");
  const [a, b] = ["fmp:NYSE_ARCA:GLD:USD:fund", "fmp:NYSE_ARCA:IAU:USD:fund"];
  const query = { ...req, selected: a, comparison: b, members: [a, b], active: [a, b] };
  const f = snapshot.findings[0];
  if (f.status !== "checked") throw Error("missing fixture finding");
  f.mark.scope = "comparison";
  f.mark.measure = "indexed";
  f.mark.instrument = a;
  const peer = structuredClone(f);
  peer.mark.instrument = b;
  peer.operands.forEach((o) => {
    o.observation_key += "b";
  });
  snapshot.findings.push(peer);
  for (const cap of snapshot.capabilities) cap.instrument = a;
  snapshot.capabilities.push(
    ...snapshot.capabilities.map((c) => ({ ...c, instrument: b })),
  );
  for (const o of snapshot.observations) {
    o.candidate.key = a;
    o.provider = o.candidate.provider = "fmp";
  }
  snapshot.observations.push(
    ...snapshot.observations.map((o) => ({
      ...o,
      key: `${o.key}b`,
      candidate: { ...o.candidate, key: b },
    })),
  );
  const projection = project(snapshot, "native", query);
  const mark = historyPoints(projection, query, revision).find(
    (p) => p.display.mark.instrument === b,
  )!;
  const opening = monitorOpening(projection, mark, query, revision)!;
  expect(opening.selection.rows.map((r) => r.amount)).toEqual([
    "2.000",
    "3.000",
    "2.000",
    "3.000",
  ]);
  expect(opening.selection.inspector?.rows.map((r) => r.ref.rowId)).toEqual([
    "k0b",
    "k1b",
  ]);
  expect(opening.selection.inspector?.derivation).toMatchObject({
    formula: f.expression,
    result: "150",
    method: { id: "indexed", digest: snapshot.guide_sha256 },
    check: "passed",
  });
  expect(
    monitorOpening(
      {
        ...projection,
        levels: projection.levels.map((d, i) =>
          i === 0 ? { ...d, mark: { ...d.mark, revision: "damaged" } } : d,
        ),
      },
      mark,
      query,
      revision,
    ),
  ).toBeUndefined();
});

it("replays the saved request in its own frame without changing the monitor", async () => {
  const instrument = "fred:NFCI";
  saved = {
    widget: "qopenbb_market_monitor",
    instrument,
    comparison: null,
    role: "macro",
    ...explorationFixtures.handoff.opening.dates,
    cutoff: request.window.cutoff,
  };
  const replay = structuredClone(data);
  replay.observations.forEach((o) => {
    o.candidate.key = instrument;
    o.candidate.identifier = "NFCI";
  });
  replay.capabilities.forEach((c) => {
    c.instrument = instrument;
  });
  evaluate.mockResolvedValue(replay);
  try {
    render(<Monitor />);
    const history = within(screen.getByRole("region", { name: "History" }));
    fireEvent.click(await history.findByRole("button", { name: "Explore" }));
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(evaluate.mock.calls[0][0]).toMatchObject({
      selected: instrument,
      members: [instrument],
      window: request.window,
    });
    expect(picked.savedTarget).toBe(true);
    expect(picked.source).toEqual(saved);
    expect(
      picked.frame.selection.rows.every((r) => r.ref.instrument === instrument),
    ).toBe(true);
    expect(history.getByText(/DFII10 .*Percent/, { selector: "strong" })).toBeVisible();
  } finally {
    saved = undefined;
  }
});

it("resolves the same instrument and date to its immutable amount in each edition", () => {
  function evidence(edition: string, amount: string) {
    const snapshot = structuredClone(data);
    snapshot.revision = edition;
    snapshot.observations[0].amount = amount;
    const projection = project(snapshot, "native", request);
    const mark = historyPoints(projection, request, edition)[0];
    const opening = monitorOpening(projection, mark, request, edition)!;
    return opening.selection.inspector!.rows[0];
  }
  const original = evidence(revision, "1.820");
  const revised = evidence("b".repeat(64), "1.830");
  expect(original.ref.rowId).toBe(revised.ref.rowId);
  expect(original.ref.period).toBe(revised.ref.period);
  expect(original.ref.instrument).toBe(revised.ref.instrument);
  expect(original.sourceLink).not.toBe(revised.sourceLink);
  for (const row of [original, revised]) {
    expect(row.sourceLink).toBe(
      `#monitor-evidence/${row.ref.revision}/${encodeURIComponent(row.ref.rowId)}`,
    );
  }
  expect([original.amount, revised.amount]).toEqual(["1.820", "1.830"]);
});
