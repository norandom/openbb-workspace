import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { projectExploreTable } from "~/components/General/Table/Chart/exploreProjection";
import { PeerObservations } from "~/components/Widgets/CompanyResearch/PeerObservations";
import type {
  PeerJob,
  PeerObservationsProps,
} from "~/components/Widgets/CompanyResearch/usePeerObservations";
import { parseFinancialEvidence } from "~/lib/companyResearch/financialEnvelope";
import type { SpecialistSource } from "~/lib/exploration/recipe";
import type { SourceRow } from "~/lib/exploration/selection";
import { cutoff, day, group, source } from "./fixtures/specialistCallers";

const peers = ["MSFT", "META"].map((symbol) => ({
  identity: {
    symbol,
    sourceKey: source.sourceKey,
    provider: "fmp" as const,
    name: symbol,
    currency: "USD",
    exchange: "NASDAQ",
    exchangeShortName: "NASDAQ",
    listingId: null,
    issuerId: null,
  },
  rationale: "Comparable",
}));
const props: PeerObservationsProps = {
  config: { version: 1, peers, period: "annual", limit: 2 },
  source,
  origin: { symbol: group.value, sourceKey: source.sourceKey },
};
const jobs: PeerJob[] = peers.map((peer) => ({
  peer,
  id: peer.identity.symbol,
  url: "/metrics",
  dataset: "metrics",
}));
function receipt(symbol: string, date = day, amount = "-2.0100") {
  return parseFinancialEvidence(symbol, {
    results: [
      { symbol, period_ending: date, ev_to_sales: amount, fiscal_period: "FY" },
    ],
    extra: {
      results_metadata: {
        __qopenbb_financial__: {
          schema_version: 1,
          provider: "fmp",
          dataset: "equity/fundamental/metrics",
          retrieved_at: cutoff,
          source: {},
          bounds: { returned_count: 1 },
          effective_query: { symbol, period: "annual" },
          observation_date_field: "period_ending",
          fields: {
            ev_to_sales: {
              definition: "Enterprise value to sales",
              period_basis: "annual",
              unit: "multiple",
              scale: 1,
              availability: "available",
              value_origin: "provider_calculation",
            },
          },
        },
      },
    },
  });
}
let receipts = jobs.map((job) => receipt(job.id));
vi.mock("~/components/Widgets/CompanyResearch/usePeerObservations", () => ({
  peerContext: () => "",
  peerEndpoint: () => "/metrics",
  usePeerObservations: () => ({
    jobs,
    active: [],
    busy: false,
    settle: vi.fn(),
    refresh: 0,
    reload: vi.fn(),
  }),
  usePeerDataset: (job: PeerJob) => ({
    status: "success",
    evidence: receipts[jobs.indexOf(job)],
  }),
}));
vi.mock("~/components/General/Table/Chart/SpecialistEntry", () => ({
  SpecialistEntry: ({
    rows,
    source,
    savedTarget,
  }: {
    rows: SourceRow[];
    source: SpecialistSource;
    savedTarget: boolean;
  }) => (
    <output aria-label="Opening">
      {JSON.stringify({ rows, source, savedTarget })}
    </output>
  ),
}));
afterEach(() => {
  cleanup();
  receipts = jobs.map((job) => receipt(job.id));
});
it("binds the dated peer set and keeps local exclusions independent of dashboard configuration", async () => {
  render(<PeerObservations {...props} />);
  const opening = await screen.findByLabelText("Opening");
  const selected = () => JSON.parse(opening.textContent!);
  expect(selected().source).toMatchObject({
    widget: "company_research",
    edition: "live",
    symbol: "AAPL",
    peers: ["MSFT", "META"],
    field: "ev_to_sales",
    start: day,
    end: day,
    cutoff,
  });
  expect(projectExploreTable(selected().rows)).toMatchObject({
    initialFamily: "groupedColumn",
    initialColumns: [
      "period",
      expect.stringContaining("MSFT"),
      expect.stringContaining("META"),
    ],
  });
  expect(selected().rows[0]).toMatchObject({
    amount: "-2.0100",
    ref: { instrument: "MSFT", scale: "1", period: day },
    sourceLink: expect.stringMatching(/^#monitor-evidence\//),
  });
  fireEvent.click(screen.getByLabelText("Compare META"));
  expect(selected().source.peers).toEqual(["MSFT"]);
  expect(props.config.peers).toHaveLength(2);
});
it("withholds unmatched fiscal dates while keeping individual evidence visible", async () => {
  receipts[1] = receipt("META", "2024-07-01");
  render(<PeerObservations {...props} />);
  expect(await screen.findByText(/Incompatible periods/)).toBeTruthy();
  expect(screen.queryByLabelText("Opening")).toBeNull();
  expect(screen.getAllByText("Original row and metadata evidence")).toHaveLength(2);
});
it("restores a saved peer subset and refuses a foreign receipt", async () => {
  const replay: SpecialistSource = {
    widget: "company_research",
    edition: "live",
    symbol: "AAPL",
    field: "ev_to_sales",
    peers: ["META"],
    start: day,
    end: day,
    cutoff,
  };
  const view = render(<PeerObservations {...props} replay={replay} />);
  expect(
    JSON.parse((await screen.findByLabelText("Opening")).textContent!),
  ).toMatchObject({ savedTarget: true, source: { peers: ["META"] } });
  receipts[1] = receipt("OTHER");
  view.rerender(<PeerObservations {...props} replay={replay} />);
  expect(screen.queryByLabelText("Opening")).toBeNull();
});
it("withholds a missing fiscal basis without suppressing inspectable evidence", async () => {
  const evidence = receipts[1];
  if (evidence.metadata.status !== "known") throw new Error("Missing fixture evidence");
  evidence.metadata.value.fields.ev_to_sales.period_basis = null;
  render(<PeerObservations {...props} />);
  expect(await screen.findByText(/Incompatible periods/)).toBeTruthy();
  expect(screen.queryByLabelText("Opening")).toBeNull();
  expect(screen.getAllByText("Original row and metadata evidence")).toHaveLength(2);
});
it("withholds mismatched source origins", () => {
  render(
    <PeerObservations {...props} origin={{ ...props.origin!, sourceKey: "foreign" }} />,
  );
  expect(screen.queryByRole("region", { name: "Peer comparison" })).toBeNull();
});
it("assigns distinct evidence IDs when a peer symbol is rebound to a different listing", async () => {
  const original = jobs[1];
  const view = render(<PeerObservations {...props} />);
  const id = () =>
    JSON.parse(screen.getByLabelText("Opening").textContent!).rows[1].ref.rowId;
  await screen.findByLabelText("Opening");
  const before = id();
  const replacement = {
    ...original.peer,
    identity: { ...original.peer.identity, listingId: "new-listing" },
  };
  try {
    jobs[1] = { ...original, id: "new-peer-request", peer: replacement };
    view.rerender(
      <PeerObservations
        {...props}
        config={{ ...props.config, peers: [peers[0], replacement] }}
      />,
    );
    await screen.findByLabelText("Opening");
    expect(id()).not.toBe(before);
    expect(id()).toContain("new-listing");
  } finally {
    jobs[1] = original;
  }
});
it.each([
  ["exchange", "OTHER"],
  ["exchange_short_name", "OTHER"],
  ["listing_id", "wrong-listing"],
  ["issuerId", "wrong-issuer"],
])("rejects contradictory %s evidence", async (key, value) => {
  const original = jobs[1];
  const peer = {
    ...original.peer,
    identity: {
      ...original.peer.identity,
      listingId: "right-listing",
      issuerId: "right-issuer",
    },
  };
  jobs[1] = { ...original, peer };
  try {
    receipts[1].originalRows[0][key] = value;
    render(
      <PeerObservations
        {...props}
        config={{ ...props.config, peers: [peers[0], peer] }}
      />,
    );
    expect(await screen.findByText(/Listing identity mismatch/)).toBeTruthy();
    expect(screen.queryByLabelText("Opening")).toBeNull();
  } finally {
    jobs[1] = original;
  }
});
it.each([
  "measure",
  "date",
])("resolves the selected %s to remaining peers after exclusion", async (kind) => {
  const earlier = "2023-06-30";
  receipts[1] = receipt("META", earlier);
  if (kind === "measure") {
    const meta = receipts[1].metadata;
    if (meta.status !== "known") throw new Error("Missing metadata");
    meta.value.fields.margin = { ...meta.value.fields.ev_to_sales };
    receipts[1].originalRows[0].margin = 0.25;
  }
  render(<PeerObservations {...props} />);
  fireEvent.change(screen.getByLabelText(`Comparison ${kind}`), {
    target: { value: kind === "measure" ? "margin" : earlier },
  });
  fireEvent.click(screen.getByLabelText("Compare META"));
  const selected = JSON.parse((await screen.findByLabelText("Opening")).textContent!);
  expect(selected.source).toMatchObject({
    peers: ["MSFT"],
    field: "ev_to_sales",
    start: day,
    end: day,
  });
});
it.each([
  { field: "missing_metric" },
  { start: "2023-06-30", end: "2023-06-30" },
])("keeps unavailable saved selections exact", (overrides) => {
  const replay: SpecialistSource = {
    widget: "company_research",
    edition: "live",
    symbol: "AAPL",
    peers: ["MSFT"],
    field: "ev_to_sales",
    start: day,
    end: day,
    cutoff,
    ...overrides,
  };
  render(<PeerObservations {...props} replay={replay} />);
  expect(screen.getByText(/Incompatible periods/)).toBeTruthy();
  expect(screen.queryByLabelText("Opening")).toBeNull();
});
