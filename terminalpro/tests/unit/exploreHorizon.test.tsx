import { readFileSync } from "node:fs";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Host } from "~/components/Widgets/Monitor/Host";
import { SlotContext } from "~/components/Widgets/Monitor/Surface";
import { type MonitorRequest, requestDigest } from "~/lib/monitor/contract";
import { monitorSlot } from "~/lib/monitor/slot";
import { end, example, req, start, unknown } from "./monitor/example";
import { provision } from "./monitor/navigationFixture";

const local = {
  items: { outer: { data: provision() } },
  updateTabData: vi.fn(),
  updateWidget: (_id, widget) => {
    const copy = local.items.outer.data;
    const index = copy.widgets.findIndex((w) => w.id === widget.id);
    if (index >= 0) copy.widgets[index] = widget;
  },
};
vi.mock("~/lib/state/app", () => ({ useAppStore: { getState: () => local } }));
vi.mock("~/lib/state/sharedApp", () => ({
  useSharedAppStore: { getState: () => ({ sharedItems: {} }) },
}));
let activeTab = "01-macro";
vi.mock("~/lib/contexts/TabContext", () => ({
  useTabContext: () => ({ tabId: "outer", currentTab: activeTab, isShared: false }),
}));
vi.mock("~/components/Widgets/Monitor/IssuerBoundary", () => ({
  IssuerBoundary: ({ children }) => children,
  useOpenIssuer: () => undefined,
}));
vi.mock("~/components/General/Table/Chart/echarts/EChartsHost", () => ({
  EChartsHost: () => <div>Plot</div>,
}));
const auth = { user: { token: "current", uuid: "person" } };
vi.mock("~/lib/state/auth", () => ({
  useAuthStore: Object.assign((select) => select(auth), { getState: () => auth }),
}));
Object.assign(HTMLDialogElement.prototype, {
  showModal() {
    this.open = true;
  },
  close() {
    this.open = false;
  },
});
afterEach(() => vi.unstubAllGlobals());

async function reply(r: MonitorRequest) {
  const localChart = r.window.start !== start;
  const amount = localChart ? "2" : "3";
  const data = example(
    "rate_bp",
    [amount, "4"],
    localChart ? "200" : "100",
    `(4 × 100) − (${amount} × 100) bp`,
  );
  data.capabilities = data.capabilities.filter((c) => c.dimension !== "timing");
  data.observations[0].observed = data.observations[0].session = localChart
    ? "2026-02-04"
    : start;
  data.generation = r.generation;
  data.evaluation_id += r.generation;
  data.request_digest = await requestDigest(r);
  return Response.json(data);
}
function mount(
  load = vi.fn(reply),
  comparison: string | null = null,
  equities = false,
) {
  activeTab = equities ? "02-equities" : "01-macro";
  const copy = provision();
  local.items.outer.data = copy;
  const { storage } = copy.widgets[0];
  if (!("monitor" in storage)) throw new Error("Missing monitor in fixture");
  Object.assign(storage.monitor, {
    window: equities ? { ...req.window, start: "2026-02-01" } : req.window,
  });
  const selectedStorage = copy.widgets[equities ? 1 : 0].storage;
  if (!("monitor" in selectedStorage)) throw new Error("Missing selected monitor");
  Object.assign(selectedStorage.monitor.view, {
    selected: "A",
    members: equities ? ["A", "B", "C"] : comparison ? ["A", comparison] : ["A"],
    active: equities ? ["A", "B", "C"] : ["A"],
    comparison,
    horizon: "window",
  });
  const slot = monitorSlot(copy, activeTab)!;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, options: RequestInit) => {
      if (url.endsWith("capabilities")) return new Response(null, { status: 503 });
      if (url.startsWith("/docs/"))
        return new Response(
          readFileSync("public/docs/market-monitor-methods.md", "utf8"),
        );
      return load(JSON.parse(String(options.body)));
    }),
  );
  render(
    <SlotContext.Provider value={slot}>
      <Host instanceId={slot.active.widget_id} />
    </SlotContext.Provider>,
  );
  return { load, saved: () => monitorSlot(copy)?.state.window };
}
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const area = (label: string) => screen.getByRole("region", { name: label });
it("recomputes the local window, links its operands and keeps shared dates until explicitly applied", async () => {
  const { load, saved } = mount();
  await screen.findByText("Plot");
  const sharedRow = area("Watchlist").textContent;
  click("Chart range");
  click("1M");
  await waitFor(() =>
    expect(area("verify")).toHaveTextContent("(4 × 100) − (2 × 100) bp"),
  );
  expect(load.mock.calls.at(-1)?.[0]).toMatchObject({
    scope: "history",
    selected: "A",
    members: ["A"],
    window: { ...req.window, start: "2026-02-03" },
  });
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Eligible observations 2026-02-04 to 2026-03-03",
  );
  expect(screen.getByRole("dialog")).toHaveTextContent(/partial coverage/i);
  expect(area("source")).toHaveTextContent("2026-02-04");
  expect(area("source")).not.toHaveTextContent(start);
  expect(area("Watchlist").textContent).toEqual(sharedRow);
  expect(saved()).toEqual(req.window);
  click("Apply to all tabs");
  expect(saved()).toEqual({ ...req.window, start: "2026-02-03" });
});
it("discards a late range and clears both publications when refresh loses access", async () => {
  const late = Promise.withResolvers<Response>();
  let deny = false;
  const load = vi.fn(async (r: MonitorRequest) => {
    if (deny) return new Response(null, { status: 403 });
    return r.window.start === "2026-02-03" ? late.promise : reply(r);
  });
  mount(load);
  await screen.findByText("Plot");
  click("Chart range");
  click("1M");
  const first = load.mock.calls.at(-1)![0];
  expect(screen.queryByText("Plot")).toBeNull();
  click("3M");
  await screen.findByText("Plot");
  await act(async () => late.resolve(await reply(first)));
  expect(screen.getByRole("dialog")).toHaveTextContent("Chart range 2025-12-03");
  click("Close");
  deny = true;
  click("Refresh");
  await screen.findByText(/Sign in/);
  expect(screen.queryByText("Plot")).toBeNull();
  expect(
    within(area("verify")).queryByRole("button", { name: "Export selection" }),
  ).toBeNull();
  expect(
    load.mock.calls
      .slice(-2)
      .map(([r]) => r.window.start)
      .sort(),
  ).toEqual(["2025-12-03", start]);
});
it("asks the evaluator for both comparison inputs at the chart bounds and reports unsupported coverage", async () => {
  const load = vi.fn(async (_r: MonitorRequest) => new Response(null, { status: 422 }));
  mount(load, "B");
  click("Chart range");
  click("3Y");
  await waitFor(() =>
    expect(load.mock.calls.at(-1)?.[0]).toMatchObject({
      scope: "comparison",
      members: ["A", "B"],
      selected: "A",
      comparison: "B",
      window: { start: "2023-03-03", end },
    }),
  );
  await waitFor(() =>
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Eligible coverage unavailable",
    ),
  );
  expect(screen.queryByText("Plot")).toBeNull();
});
it("waits for the fresh shared acquisition, then evaluates the chart without another forced refresh", async () => {
  const refresh = Promise.withResolvers<Response>();
  const load = vi.fn(async (r: MonitorRequest) =>
    r.generation === 3 ? refresh.promise : reply(r),
  );
  mount(load);
  await screen.findByText("Plot");
  click("Chart range");
  click("1M");
  await waitFor(() => expect(area("verify")).toHaveTextContent("(2 × 100)"));
  click("Close");
  click("Refresh");
  expect(screen.queryByText("Plot")).toBeNull();
  expect(load.mock.calls).toHaveLength(3);
  const forced = load.mock.calls.at(-1)![0];
  expect(forced.window).toEqual(req.window);
  await act(async () => refresh.resolve(await reply(forced)));
  await waitFor(() => expect(area("verify")).toHaveTextContent("(2 × 100)"));
  expect(load.mock.calls.map(([r]) => r.window.start)).toEqual([
    start,
    "2026-02-03",
    start,
    "2026-02-03",
  ]);
  const calls = vi
    .mocked(fetch)
    .mock.calls.filter(([url]) => String(url).endsWith("evaluate"));
  expect(
    calls.map(([, options]) => new Headers(options?.headers).get("X-QOpenBB-Refresh")),
  ).toEqual([null, null, "manual", null]);
});
it("withdraws the shared publication when chart acquisition reports a revoked instrument grant", async () => {
  const load = vi.fn(async (r: MonitorRequest) => {
    const response = await reply(r);
    if (r.window.start === start) return response;
    const data = await response.json();
    return Response.json({
      ...data,
      observations: [],
      findings: [],
      receipts: [],
      capabilities: [
        {
          instrument: "A",
          dimension: "access",
          status: "unavailable",
          reason: "entitlement",
        },
      ],
      failures: [
        { scope: "history", instruments: ["A"], code: "entitlement", retryable: false },
      ],
    });
  });
  mount(load);
  await screen.findByText("Plot");
  click("Chart range");
  click("1M");
  await waitFor(() =>
    expect(screen.getByRole("dialog")).toHaveTextContent("entitlement"),
  );
  expect(area("Watchlist")).toHaveTextContent("entitlement");
  expect(area("Watchlist")).not.toHaveTextContent("100 bp");
  expect(screen.queryByText("Plot")).toBeNull();
});
it("uses the indexed comparison formula and benchmark source at the chart window", async () => {
  const load = vi.fn(async (r: MonitorRequest) => {
    const data = example("indexed", ["2", "3"], "150", "100 × 3 / 2");
    const first = data.findings[0];
    first.mark.scope = "comparison";
    first.mark.measure = "indexed";
    const second = structuredClone(first);
    second.mark.instrument = "B";
    for (const op of second.operands) op.observation_key += "b";
    data.findings.push(second);
    // The local evaluator returned a checked history change at the same endpoint too.
    data.findings.push(example("native", ["2", "3"], "1", "3 − 2").findings[0]);
    data.capabilities.push(
      ...data.capabilities.map((c) => ({ ...c, instrument: "B" })),
    );
    data.observations.push(
      ...data.observations.map((o) => ({
        ...o,
        key: `${o.key}b`,
        candidate: { ...o.candidate, key: "B", identifier: "B" },
      })),
    );
    data.generation = r.generation;
    data.evaluation_id += r.generation;
    data.request_digest = await requestDigest(r);
    return Response.json(data);
  });
  mount(load, "B");
  await screen.findByText("Plot");
  click("Chart range");
  click("1M");
  await screen.findByText("Plot");
  click("Close");
  expect(area("verify")).toHaveTextContent("100 × 3 / 2");
  expect(area("verify")).toHaveTextContent("150.00 index");
  fireEvent.click(within(area("source")).getByRole("button", { name: /^B ·/ }));
  expect(area("verify")).toHaveTextContent("Verify · B");
  expect(area("verify")).toHaveTextContent("100 × 3 / 2");
  expect(area("source")).toHaveTextContent("2026-02-03");
  expect(area("verify")).toHaveTextContent("2026-02-03");
});
async function equityReply(r: MonitorRequest) {
  const full = r.window.start === "2026-02-01";
  const included = r.active.filter((id) => full || id !== "C");
  const count = String(included.length);
  const base = full ? "4" : "2";
  const value = full ? "25" : "150";
  const data = example("return_pct", [base, "5"], value, `100 × (5 / ${base} − 1) %`);
  const first = data.findings[0];
  if (first.status !== "checked") throw Error("Missing history fixture");
  data.observations[0].observed = data.observations[0].session = r.window.start;
  data.capabilities = r.members.flatMap((id) =>
    data.capabilities
      .filter((c) => c.dimension !== "timing")
      .map((c) => ({ ...c, instrument: id })),
  );
  data.observations = included.flatMap((id) =>
    data.observations.map((o) => ({
      ...o,
      key: id + o.key,
      candidate: { ...o.candidate, key: id, identifier: id },
    })),
  );
  const exclusions = r.active
    .filter((id) => !included.includes(id))
    .map((instrument) => ({ instrument, reason: "missing_endpoint" }));
  data.cohorts = [
    {
      members: r.active,
      included,
      exclusions,
      horizon: r.horizon,
      basis: "splits_only",
      membership: unknown,
      start: r.window.start,
      end: r.window.end,
    },
  ];
  data.findings = included.map((id) => ({
    ...first,
    mark: { ...first.mark, instrument: id },
    operands: first.operands.map((o) => ({
      ...o,
      observation_key: id + o.observation_key,
    })),
  }));
  data.findings.push({
    ...first,
    mark: {
      ...first.mark,
      scope: "cohort",
      measure: "advancing",
      instrument: "watchlist:stock",
    },
    method_id: "advancing",
    expression: `count(advancing) = ${count} of ${count}`,
    value: count,
    independent: count,
    exclusions,
    operands: data.observations.map((o) => ({
      observation_key: o.key,
      amount: o.amount,
      factor: "1",
    })),
  });
  data.generation = r.generation;
  data.evaluation_id += r.generation;
  data.request_digest = await requestDigest(r);
  return Response.json(data);
}
it("keeps all three stocks in shared breadth while the chart uses its own return and evidence dates", async () => {
  mount(vi.fn(equityReply), null, true);
  await screen.findByText("Plot");
  click("Breadth");
  expect(screen.getByRole("button", { name: "Advancing 3 / 3" })).toBeVisible();
  click("Chart range");
  click("1M");
  await waitFor(() => expect(area("verify")).toHaveTextContent("100 × (5 / 2 − 1) %"));
  click("Close");
  expect(area("context")).toHaveTextContent("Shared 2026-02-01 – 2026-03-03");
  click("Advancing 3 / 3");
  expect(area("verify")).toHaveTextContent("count(advancing) = 3 of 3");
  expect(area("verify")).toHaveTextContent("Shared 2026-02-01 – 2026-03-03");
  expect(area("source")).toHaveTextContent("Shared 2026-02-01 – 2026-03-03");
  expect(area("source")).toHaveTextContent("C · close");
  click("Back to history");
  expect(area("verify")).toHaveTextContent("Chart 2026-02-03 – 2026-03-03");
  expect(area("source")).toHaveTextContent("Chart 2026-02-03 – 2026-03-03");
  expect(area("verify")).toHaveTextContent("100 × (5 / 2 − 1) %");
  click("Chart range");
  click("Apply to all tabs");
  click("Close");
  await screen.findByText("2 eligible · 1 excluded");
  click("Breadth");
  expect(screen.getByRole("button", { name: "Advancing 2 / 2" })).toBeVisible();
});
