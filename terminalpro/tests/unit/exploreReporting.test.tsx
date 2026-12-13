// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useReportingNews } from "~/components/Widgets/CompanyDocuments/useCompanyDocuments";
import { Reporting } from "~/components/Widgets/Monitor/Reporting";
import type { EventsDocumentsAccess } from "~/lib/eventsDocuments/reader";

vi.mock("~/components/Widgets/CompanyDocuments/useCompanyDocuments", () => ({
  useReportingNews: vi.fn(),
}));
const window = {
  start: "2024-01-01",
  end: "2024-03-05",
  cutoff: "2024-03-05T00:00:00Z",
  zone: "UTC",
};
const access = {} as EventsDocumentsAccess;
const article = {
  ordinal: 0,
  generation: 1,
  title: "Issuer headline",
  date: "2024-03-01T10:00:00",
  publisher: "Publisher",
  symbol: "GLD",
  url: "https://example.org/article",
  content_status: "metadata_only" as const,
};
const report = {
  status: "empty" as const,
  rows: [],
  unverifiedRows: [article],
  ambiguousCount: 1,
  hasNextPage: false,
  interval: window,
  retry: vi.fn(),
};
const direct = { kind: "direct", key: "fmp:NYSE:GLD", symbol: "GLD" } as const;
beforeEach(() => {
  vi.mocked(useReportingNews).mockReturnValue(report);
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(cleanup);
it("shows civil-time headlines separately even when no verified stories were returned", () => {
  render(
    <Reporting
      {...{ role: "equities" as const }}
      instrument={direct.key}
      window={window}
      direct={direct}
      access={access}
    />,
  );
  const region = screen.getByRole("region", { name: "Related news" });
  expect(
    within(region).getByRole("link", { name: article.title }).getAttribute("href"),
  ).toBe(article.url);
  expect(region.textContent).toContain("Publication zone unverified");
  expect(region.textContent).toContain("Publisher");
  expect(region.textContent).toContain("2024-01-01");
  fireEvent.click(screen.getByRole("button", { name: "Expand related news" }));
  expect(screen.getByRole("dialog", { name: "Related news" })).toBeTruthy();
});

it("requires a resolved proxy and a relationship, scopes the query and removes it", async () => {
  const match = {
    kind: "listing",
    ticker: "GLD",
    identifier: "GLD",
    key: "fmp:NYSE:GLD",
    exchange: "NYSE",
    provider: "fmp",
    issuer: "Gold fund",
  };
  const resolve = vi.fn().mockResolvedValue({ candidates: [match] });
  const topic = { role: "macro" as const, instrument: "fred:DFII10", window };
  render(<Reporting {...topic} resolve={resolve} access={access} />);
  expect(vi.mocked(useReportingNews).mock.lastCall?.[0].listing).toBeNull();
  const opener = screen.getByRole("button", { name: "Expand related news" });
  fireEvent.click(opener);
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByRole("searchbox", { name: "Search FMP listings" }), {
    target: { value: "GLD" },
  });
  expect(resolve).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Find listings" }));
  fireEvent.click(await dialog.findByRole("button", { name: /GLD · Gold fund/ }));
  const use = dialog.getByRole("button", { name: "Use proxy" });
  expect((use as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(dialog.getByRole("textbox", { name: "Proxy relationship" }), {
    target: { value: "Gold exposure" },
  });
  fireEvent.click(use);
  expect(vi.mocked(useReportingNews).mock.lastCall?.[0]).toMatchObject({
    ...topic,
    listing: { key: match.key, kind: "proxy", relationship: "Gold exposure" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Remove proxy" }));
  expect(vi.mocked(useReportingNews).mock.lastCall?.[0].listing).toBeNull();
  fireEvent.keyDown(dialog.getByRole("button", { name: "Close" }), { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(opener);
});

it.each([
  ["unavailable", "No related news coverage."],
  ["denied", "News access denied."],
  ["failure", "News temporarily unavailable."],
  ["empty", "No verified stories in this interval."],
] as const)("identifies %s coverage", (status, message) => {
  vi.mocked(useReportingNews).mockReturnValue({
    ...report,
    status,
    unverifiedRows: [],
  });
  const topic = { role: "equities" as const, instrument: direct.key, window };
  render(<Reporting {...topic} direct={direct} access={access} />);
  expect(screen.getByRole("status").textContent).toBe(message);
  if (status === "failure") {
    fireEvent.click(screen.getByRole("button", { name: "Retry news" }));
    expect(report.retry).toHaveBeenCalled();
  }
});

const stores = vi.hoisted(() => {
  const item = {
    id: "widget",
    widgetId: "qopenbb_market_monitor",
    type: "qopenbb_market_monitor",
    sourceId: "local",
    disabled: false,
  };
  const sharedItems = { copy: { data: { widgets: [item] } } };
  const user = { uuid: "owner", token: "token" };
  const source = {
    id: "local",
    url: "/data",
    widgets: { news_company_fmp_obb: {} } as Record<string, object>,
  };
  const permission = {
    permissions: { backends: [{ uuid: "local", access: "access" }] },
    hasAccess: vi.fn((_source: string, _widget: string) => true),
  };
  return { item, sharedItems, user, source, permission };
});
vi.mock("~/lib/state/auth", () => ({
  useAuthStore: Object.assign(
    (select: (state: { user: typeof stores.user }) => unknown) =>
      select({ user: stores.user }),
    { getState: () => ({ user: stores.user }) },
  ),
}));
vi.mock("~/lib/state/app", () => ({
  useAppStore: { getState: () => ({ items: {} }) },
}));
vi.mock("~/lib/state/sharedApp", () => ({
  useSharedAppStore: { getState: () => ({ sharedItems: stores.sharedItems }) },
}));
vi.mock("~/lib/state/backendConnector", () => ({
  useBackendConnectorStore: {
    getState: () => ({
      getApiSourceById: (id: string) => (id === "local" ? stores.source : undefined),
    }),
  },
}));
vi.mock("~/lib/state/permissions", () => ({
  usePermissionsStore: { getState: () => stores.permission },
}));
vi.mock("~/components/Widget.context", () => ({
  useWidgetContext: () => ({
    widget: stores.item,
    activeDashboardId: "copy",
    isShared: true,
  }),
}));
vi.mock("~/lib/eventsDocuments/access", () => ({
  subscribeStoryAccess: () => () => {},
}));
vi.mock("~/lib/api", () => ({
  currentSessionFetch: () => ({ isCurrent: () => true }),
}));

it("rechecks the monitor owner, registered source and shared dashboard and widget grants", async () => {
  const { monitorNewsAccess } = await import(
    "~/components/Widgets/Monitor/ReportingAccess"
  );
  const guard = monitorNewsAccess({
    copy: "copy",
    shared: true,
    id: "widget",
    sourceId: "local",
    owner: "owner",
    token: "token",
  });
  expect(guard.hasDashboardAccess()).toBe(true);
  expect(guard.hasSourceAccess("local")).toBe(true);
  expect(guard.hasWidgetAccess("local", "news_company_fmp_obb")).toBe(true);
  expect(guard.hasWidgetAccess("local", "other")).toBe(false);
  stores.permission.hasAccess.mockReturnValue(false);
  expect(guard.hasSourceAccess("local")).toBe(false);
  expect(guard.hasWidgetAccess("local", "news_company_fmp_obb")).toBe(false);
  stores.item.disabled = true;
  expect(guard.hasDashboardAccess()).toBe(false);
  stores.item.disabled = false;
  stores.user.uuid = "replacement";
  expect(guard.hasDashboardAccess()).toBe(false);
});

it("starts from the newest page again after changing the local chart window", () => {
  vi.mocked(useReportingNews).mockReturnValue({ ...report, hasNextPage: true });
  const props = {
    role: "equities" as const,
    instrument: direct.key,
    window,
    direct,
    access,
  };
  const { rerender } = render(<Reporting {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Expand related news" }));
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Next news page" }),
  );
  expect(vi.mocked(useReportingNews).mock.lastCall?.[0].page).toBe(1);
  rerender(<Reporting {...props} window={{ ...window, start: "2024-02-01" }} />);
  expect(vi.mocked(useReportingNews).mock.lastCall?.[0]).toMatchObject({
    page: 0,
    window: { start: "2024-02-01" },
  });
});

it("distinguishes an unregistered feed from a denied grant on the registered feed", async () => {
  const { MonitorReporting } = await import(
    "~/components/Widgets/Monitor/ReportingAccess"
  );
  stores.user.uuid = "owner";
  stores.permission.hasAccess.mockImplementation(
    (_source, widget) => widget === stores.item.widgetId,
  );
  delete stores.source.widgets.news_company_fmp_obb;
  const props = {
    copy: "copy",
    role: "macro" as const,
    instrument: "fred:DFII10",
    window,
    resolve: vi.fn(),
  };
  const { rerender } = render(<MonitorReporting {...props} />);
  expect(screen.getByText("No related news coverage.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Expand related news" }));
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(vi.mocked(useReportingNews).mock.lastCall?.[0].listing).toBeNull();
  stores.source.widgets.news_company_fmp_obb = {};
  rerender(<MonitorReporting {...props} />);
  expect(screen.getByText("News access denied.")).toBeTruthy();
  expect(vi.mocked(useReportingNews).mock.lastCall?.[0].listing).toBeNull();
});
