import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LiveReview } from "~/components/Widgets/EquityAnalysis/LiveReview";
import {
  IssuerBoundary,
  IssuerDefaults,
  useOpenIssuer,
} from "~/components/Widgets/Monitor/IssuerBoundary";
import { SlotContext } from "~/components/Widgets/Monitor/Surface";
import { pin } from "~/lib/monitor/contract";
import { issuerIntent } from "~/lib/monitor/intent";
import type { MonitorSlot } from "~/lib/monitor/slot";
import { example, req } from "./example";

const stock = {
  kind: "listing",
  ticker: "A",
  provider: "fmp",
  identifier: "A",
  issuer: "Firm",
  exchange: "NYSE",
  currency: "USD",
  instrument_type: "stock",
  share_class: { reason: "unknown" },
  exposure: { reason: "unknown" },
  key: `fmp:NYSE:A:USD:${"a".repeat(64)}`,
} as const;
const id = stock.key;
const request = { ...req, selected: id, active: [id], members: [id] };
function evaluated() {
  const snapshot = example();
  for (const o of snapshot.observations) {
    o.candidate = stock;
    o.provider = "fmp";
  }
  for (const c of snapshot.capabilities) c.instrument = id;
  return snapshot;
}
it("keeps the exact evaluated stock, selection, tab and time", () => {
  const snapshot = evaluated();
  expect(issuerIntent("annual_review", id, "tab", request, snapshot)).toEqual({
    destination: "annual_review",
    origin_tab: "tab",
    origin_row: id,
    window: req.window,
    listing: stock,
  });
  expect(
    issuerIntent("annual_review", id, "tab", { ...request, selected: null }, snapshot),
  ).toBeUndefined();
  snapshot.observations[0].candidate = { ...stock, instrument_type: "fund" };
  expect(
    issuerIntent("company_research", id, "tab", request, snapshot),
  ).toBeUndefined();
  snapshot.observations[0].candidate = stock;
  snapshot.capabilities = [];
  expect(
    issuerIntent("company_research", id, "tab", request, snapshot),
  ).toBeUndefined();
});

vi.mock("~/lib/state/auth", () => {
  const state = { user: { token: "current" } };
  return {
    useAuthStore: Object.assign(
      (select: (s: typeof state) => unknown) => select(state),
      { getState: () => state },
    ),
  };
});
vi.mock("~/components/Widgets/EquityAnalysis/Chart", () => ({ default: () => null }));
function annual(exchange: string | null) {
  const periodEnd = "2025-12-31";
  const field = "operating_cash_flow";
  return Response.json(
    {
      version: 1,
      mode: "live",
      symbol: "A",
      exchange,
      name: "Firm",
      standard: null,
      observedAt: "2026-03-03T22:00:00Z",
      periodEnds: [periodEnd],
      lines: [
        {
          id: field,
          label: "Operating cash flow",
          note: "Annual",
          points: [
            {
              periodEnd,
              provider: 45,
              exact: "45",
              currency: "USD",
              field,
              source:
                "/api/v1/equity/fundamental/cash?limit=5&period=annual&provider=fmp&symbol=A",
            },
          ],
        },
      ],
      limitations: [],
      runs: [],
      providerChecks: [],
      withholding: "No model decision.",
    },
    { headers: { "X-Method-Sha256": "c".repeat(64) } },
  );
}
const results = vi.hoisted(() => ({ symbol: "A" }));
vi.mock("~/components/Widgets/CompanyResearch/usePeerObservations", () => ({
  peerContext: () => "context",
  peerEndpoint: () => "endpoint",
  usePeerObservations: ({ config }: { config: { peers: unknown[] } }) => ({
    jobs: [{ id: "job", dataset: "metrics", peer: config.peers[0] }],
    active: ["job"],
  }),
  usePeerDataset: () => ({
    status: "success",
    evidence: {
      originalRows: [{ symbol: results.symbol, amount: "observed" }],
      metadata: {
        status: "known",
        value: { effective_query: { symbol: "A" }, provider: "fmp", fields: {} },
      },
    },
  }),
}));
const slot = {
  active: { role: "equities", tab_id: "tab", view: { selected: id } },
  state: { window: request.window },
} as MonitorSlot;
function Launcher() {
  const open = useOpenIssuer(request, evaluated());
  return (
    <>
      <button type="button" onClick={() => open?.("annual_review", id)}>
        Annual
      </button>
      <button type="button" onClick={() => open?.("company_research", id)}>
        Research
      </button>
    </>
  );
}
function mount() {
  return render(
    <SlotContext.Provider value={slot}>
      <IssuerBoundary>
        <Launcher />
      </IssuerBoundary>
    </SlotContext.Provider>,
  );
}
const catalog = {
  issuer_annual_review: { endpoint: "annual/start" },
  company_research: { type: "company_research", widgetId: "company_research" },
};
function server(
  rows: unknown[] = [stock],
  widgets: unknown = catalog,
  exchange: string | null = "NYSE",
) {
  const fetch = vi.fn(async (url: string | URL) =>
    String(url).includes("annual/live")
      ? annual(exchange)
      : Response.json(
          url === "/data/widgets.json" ? widgets : { ...pin, candidates: rows },
        ),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
afterEach(() => {
  history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  results.symbol = "A";
});
it.each([
  "Annual",
  "Research",
])("waits for time acknowledgement and identity before mounting %s", async (name) => {
  const fetch = server();
  mount();
  fireEvent.click(screen.getByText(name));
  expect(screen.getByText(/2026-03-03T22:00:00Z/)).toBeTruthy();
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(/Continue/));
  expect(
    await screen.findByText(
      name === "Annual" ? "Calculation guide ↗" : "Peer observations",
    ),
  ).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(name === "Annual" ? 3 : 2);
  fireEvent.click(screen.getByText(/Return to Market Monitor/));
  expect(screen.queryByText("Calculation guide ↗")).toBeNull();
  expect(screen.queryByText("Peer observations")).toBeNull();
  expect(location.search).toBe("");
});
it.each([
  [{ ...stock, key: `${id}b` }],
  [{ ...stock, currency: "GBP" }],
  [stock, { ...stock, key: `${id}b` }],
  [],
])("withholds ambiguous, lost or mismatched identities %#", async (...rows) => {
  server(rows);
  mount();
  fireEvent.click(screen.getByText("Annual"));
  fireEvent.click(screen.getByText(/Continue/));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Calculation guide ↗")).toBeNull();
});
it("withholds default results after reload and lets the analyst return", () => {
  const fetch = server();
  const first = mount();
  fireEvent.click(screen.getByText("Annual"));
  first.unmount();
  mount();
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(/Return to Market Monitor/));
  expect(location.search).toBe("");
});
it("blocks a missing catalog and another company's peer observations", async () => {
  const fetch = server([], {});
  const first = mount();
  fireEvent.click(screen.getByText("Research"));
  fireEvent.click(screen.getByText(/Continue/));
  await screen.findByRole("alert");
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText(/Return to Market Monitor/));
  first.unmount();
  results.symbol = "OTHER";
  server();
  mount();
  fireEvent.click(screen.getByText("Research"));
  fireEvent.click(screen.getByText(/Continue/));
  expect(await screen.findByText(/identity mismatch/i)).toBeTruthy();
  expect(screen.queryByText(/OTHER/)).toBeNull();
});

it("never mounts saved settings when an issuer marker has no overlay", () => {
  const defaults = vi.fn(() => <p>Saved company</p>);
  const Default = defaults;
  history.replaceState(null, "", "/?monitor-issuer=1");
  const guarded = render(
    <IssuerDefaults>
      <Default />
    </IssuerDefaults>,
  );
  expect(defaults).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toBeTruthy();
  guarded.unmount();
  history.replaceState(null, "", "/");
  render(
    <IssuerDefaults>
      <Default />
    </IssuerDefaults>,
  );
  expect(screen.getByText("Saved company")).toBeTruthy();
});
it("returns on browser Back and denies replay on Forward", async () => {
  const fetch = server();
  mount();
  fireEvent.click(screen.getByText("Annual"));
  expect(location.search).toBe("?monitor-issuer=1");
  history.back();
  await waitFor(() => expect(screen.queryByText(/Continue/)).toBeNull());
  history.forward();
  await screen.findByRole("alert");
  expect(fetch).not.toHaveBeenCalled();
});
it("does not display stale results after denied access", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json(catalog))
      .mockResolvedValueOnce(new Response("", { status: 403 })),
  );
  mount();
  fireEvent.click(screen.getByText("Annual"));
  fireEvent.click(screen.getByText(/Continue/));
  await screen.findByRole("alert");
  expect(screen.queryByText("Calculation guide ↗")).toBeNull();
});

it.each([
  "NASDAQ",
  null,
])("blocks same-symbol annual responses from exchange %s", async (exchange) => {
  server([stock], catalog, exchange);
  mount();
  fireEvent.click(screen.getByText("Annual"));
  fireEvent.click(screen.getByText(/Continue/));
  await screen.findByRole("alert");
  expect(screen.queryByText("Calculation guide ↗")).toBeNull();
  expect(screen.getByText(/Return to Market Monitor/)).toBeTruthy();
});
it("allows an ordinary standalone annual review with no known venue", async () => {
  server([stock], catalog, null);
  render(
    <LiveReview
      base={new URL("/data/", location.origin).href}
      symbol="A"
      method="/method"
    />,
  );
  expect(await screen.findByText("Calculation guide ↗")).toBeTruthy();
});
