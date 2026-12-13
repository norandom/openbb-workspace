import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Host } from "~/components/Widgets/Monitor/Host";
import { SlotContext } from "~/components/Widgets/Monitor/Surface";
import { type MonitorRequest, pin, requestDigest } from "~/lib/monitor/contract";
import { monitorRoute } from "~/lib/monitor/workspace";
import { example, req, start } from "./example";
import { provision } from "./navigationFixture";

const local = {
  items: { outer: { data: provision() } },
  updateTabData: vi.fn(),
  updateWidget: (_id, widget) => {
    const copy = local.items.outer.data;
    copy.widgets = copy.widgets.map((w) => (w.id === widget.id ? widget : w));
  },
};
vi.mock("~/lib/state/app", () => ({ useAppStore: { getState: () => local } }));
vi.mock("~/lib/state/sharedApp", () => ({
  useSharedAppStore: { getState: () => ({ sharedItems: {} }) },
}));
vi.mock("~/lib/contexts/TabContext", () => ({
  useTabContext: () => ({ tabId: "outer", currentTab: "01-macro", isShared: false }),
}));
vi.mock("~/components/Widgets/Monitor/IssuerBoundary", () => ({
  IssuerBoundary: ({ children }) => children,
  useOpenIssuer: () => undefined,
}));
vi.mock("~/components/General/Table/Chart/echarts/EChartsHost", () => ({
  EChartsHost: () => <div>Plot</div>,
}));
Object.assign(HTMLDialogElement.prototype, {
  showModal() {
    this.open = true;
  },
  close() {
    this.open = false;
  },
});
const auth = { user: { token: "current", uuid: "person" } };
vi.mock("~/lib/state/auth", () => ({
  useAuthStore: Object.assign((select) => select(auth), { getState: () => auth }),
}));
afterEach(() => vi.unstubAllGlobals());

async function response(r: MonitorRequest) {
  const key = r.members[0];
  const data = example("rate_bp", ["3", "4"], "100", "(4 × 100) − (3 × 100) bp");
  data.capabilities = data.capabilities.filter((c) => c.dimension !== "timing");
  data.request_digest = await requestDigest(r);
  data.generation = r.generation;
  data.evaluation_id = key + r.generation;
  for (const row of data.observations)
    row.candidate.key = row.candidate.identifier = key;
  for (const cap of data.capabilities) cap.instrument = key;
  data.findings[0].mark.instrument = key;
  return data;
}
function mount(load: (request: MonitorRequest) => Promise<Response>, members = ["A"]) {
  const copy = provision();
  local.items.outer.data = copy;
  Object.assign(copy.widgets[0].storage.monitor, { window: req.window });
  Object.assign(copy.widgets[0].storage.monitor.view, {
    members,
    active: members,
    selected: "A",
    horizon: "window",
  });
  const slot = monitorRoute(copy, new URLSearchParams())!;
  const send = vi.fn(async (url: string, options: RequestInit) => {
    if (url.endsWith("capabilities")) return new Response(null, { status: 503 });
    if (url.startsWith("/docs/"))
      return new Response(
        readFileSync("public/docs/market-monitor-methods.md", "utf8"),
      );
    expect(options.headers).toMatchObject({ Authorization: "Bearer current" });
    if (url.endsWith("export")) return new Response(null, { status: 503 });
    if (url.endsWith("resolve"))
      return Response.json({
        ...pin,
        candidates: [
          {
            ...example("rate_bp").observations[0].candidate,
            key: "C",
            identifier: "C",
          },
        ],
      });
    return load(JSON.parse(String(options.body)));
  });
  vi.stubGlobal("fetch", send);
  const view = render(
    <SlotContext.Provider value={slot}>
      <Host instanceId={slot.active.widget_id} />
    </SlotContext.Provider>,
  );
  return { send, ...view };
}
it("links the checked change, source, authenticated export and refresh without stale values", async () => {
  const pending = Promise.withResolvers<Response>();
  const { send, container } = mount(async (r) =>
    r.generation === 1 ? Response.json(await response(r)) : pending.promise,
  );
  await screen.findByText("Plot");
  expect(screen.getByText(/1\/1 eligible/)).toBeVisible();
  const verify = () => container.querySelector('[data-area="verify"]')!;
  expect(verify()).toHaveTextContent("window.rate_bp");
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`${start} · rate`) }));
  expect(verify()).toHaveTextContent(start);
  fireEvent.click(screen.getByText("Export selection"));
  await screen.findByText(/Blocked · check access/);
  expect(send.mock.calls.at(-1)?.[0]).toMatch(/export$/);
  fireEvent.click(screen.getByText("Refresh"));
  expect(screen.getByText("Plot")).toBeVisible();
  expect(screen.getByText("Prior data · Updating")).toBeVisible();
  expect(
    screen.getByRole("button", {
      name: "Prior data · Updating · 1/1 eligible · Coverage",
    }),
  ).toBeVisible();
  pending.resolve(new Response(null, { status: 429 }));
  await screen.findByText("throttling");
  expect(verify()).not.toHaveTextContent(start);
});

it("retries only failed series and preserves the successful publication", async () => {
  const load = vi.fn(async (r: MonitorRequest) =>
    r.members.includes("B")
      ? new Response(null, { status: 429 })
      : Response.json(await response(r)),
  );
  mount(load, ["A", "B"]);
  await screen.findByText("Plot");
  expect(screen.getByText(/1\/2 eligible/)).toBeVisible();
  fireEvent.click(screen.getByText(/1\/2 eligible/));
  fireEvent.click(screen.getByRole("button", { name: /retry B/i }));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(3));
  expect(load.mock.calls[2][0].members).toEqual(["B"]);
  expect(screen.getByText("Plot")).toBeVisible();
});
it("binds lower-panel evidence to its owner and withdraws it after filtering", async () => {
  const { container } = mount(
    async (r) => Response.json(await response(r)),
    ["A", "B"],
  );
  await screen.findByText(/2\/2 eligible/);
  const moves = container.querySelectorAll(".macro-changes button");
  fireEvent.click(moves[1]);
  expect(container.querySelector('[data-area="verify"] h2')).toHaveTextContent(
    "Verify · B",
  );
  expect(container.querySelector('[data-area="source"]')).toHaveTextContent("B");
  fireEvent.click(screen.getByText("Filter"));
  fireEvent.click(screen.getByRole("button", { name: /✓ B/ }));
  expect(container.querySelector('[data-area="verify"] h2')).toHaveTextContent(
    "Verify · A",
  );
  expect(container.querySelectorAll(".macro-changes button")).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("Scale"), { target: { value: "million" } });
  expect(container.querySelector('[data-area="history"]')).toHaveTextContent("million");
});
it("searches, adds and selects a series while the old evaluation is pending", async () => {
  const first = Promise.withResolvers<Response>();
  const load = vi.fn(async (r: MonitorRequest) =>
    r.selected === "A" ? first.promise : Response.json(await response(r)),
  );
  const { container } = mount(load);
  fireEvent.click(screen.getByText(/Find instrument/));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "C" } });
  fireEvent.click(await screen.findByText(/p · C · series/));
  fireEvent.click(screen.getByText("+ Add row"));
  await screen.findByText("Plot");
  expect(container.querySelector('[data-area="verify"] h2')).toHaveTextContent(
    "Verify · C",
  );
  first.resolve(Response.json(await response(load.mock.calls[0][0])));
  await vi.dynamicImportSettled();
  expect(container.querySelector('[data-area="history"] h2')).toHaveTextContent(
    "C · Bank",
  );
});
it("clears every group on access revocation", async () => {
  let revoked = false;
  mount(
    async (r) =>
      revoked ? new Response(null, { status: 401 }) : Response.json(await response(r)),
    ["A", "B"],
  );
  await screen.findByText(/2\/2 eligible/);
  revoked = true;
  fireEvent.click(screen.getByText("Refresh"));
  await screen.findByText(/Sign in/);
  expect(screen.queryByText("Plot")).toBeNull();
  expect(screen.queryByText("Export selection")).toBeNull();
});

it("keeps the original labeled Macro plot and shows a retry time when another tab consumed the refresh budget", async () => {
  const retryAt = new Date(Date.now() + 60000).toISOString();
  const load = vi.fn(async (r: MonitorRequest) => {
    const data = await response(r);
    if (r.generation === 1) return Response.json(data);
    return Response.json({
      ...data,
      capabilities: data.capabilities.filter((c) => c.dimension === "access"),
      receipts: [],
      observations: [],
      findings: [],
      failures: [
        {
          scope: "history",
          code: "throttling",
          instruments: r.members,
          retryable: true,
          retry_at: retryAt,
        },
        {
          scope: "curve",
          code: "unsupported_feed",
          instruments: r.members,
          retryable: false,
        },
        {
          scope: "calendar",
          code: "unsupported_feed",
          instruments: r.members,
          retryable: false,
        },
      ],
    });
  });
  mount(load);
  await screen.findByText("Plot");
  fireEvent.click(screen.getByText("Refresh"));
  const summary = await screen.findByRole("button", {
    name: "Prior data · Issues · 1/1 eligible · Coverage",
  });
  expect(summary).toHaveTextContent(/eligible · Issues$/);
  fireEvent.click(summary);
  expect(screen.getByText(/Prior data.*A.*2026-03-03T22:00:00/)).toBeVisible();
  expect(screen.getByText("Plot")).toBeVisible();
  expect(screen.getByText(new RegExp(`retry after ${retryAt}`))).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Retry A/i }));
  expect(load).toHaveBeenCalledTimes(2);
});

it("shows one prior state for six pending series and keeps their original acquisition times in Coverage", async () => {
  const members = ["A", "B", "C", "D", "E", "F"];
  let refreshing = false;
  const { container } = mount(async (r) => {
    if (refreshing) return new Promise<Response>(() => {});
    const data = await response(r);
    const stamp = `2026-03-03T22:0${members.indexOf(r.members[0])}:00Z`;
    for (const row of [...data.observations, ...data.receipts]) row.acquired = stamp;
    return Response.json(data);
  }, members);
  await screen.findByText(/6\/6 eligible/);
  refreshing = true;
  fireEvent.click(screen.getByText("Refresh"));
  const summary = screen.getByRole("button", {
    name: "Prior data · Updating · 6/6 eligible · Coverage",
  });
  expect(summary).toHaveTextContent("Prior data");
  expect(container.querySelector(".monitor-controls")).not.toHaveTextContent(
    "last acquired",
  );
  fireEvent.click(summary);
  const dialog = screen.getByRole("dialog", { name: "Coverage" });
  members.forEach((id, i) => {
    expect(dialog).toHaveTextContent(
      `Prior data · ${id} · acquired 2026-03-03T22:0${i}:00Z`,
    );
  });
});
