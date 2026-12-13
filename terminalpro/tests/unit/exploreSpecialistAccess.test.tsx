import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SpecialistEntry } from "~/components/General/Table/Chart/SpecialistEntry";
import type { ResearchAccess } from "~/lib/exploration/research";
import { evidenceLink } from "~/lib/exploration/specialist";

const fixture = vi.hoisted(() => ({
  user: { uuid: "test", token: "test-session" },
  widget: {
    id: "plot",
    sourceId: "source",
    widgetId: "issuer_annual_review",
    isSharedWidget: true,
  },
  get: vi.fn(),
  allowed: true,
  access: undefined as ResearchAccess | undefined,
}));
vi.mock("~/lib/state/auth", () => ({
  useAuthStore: Object.assign(
    (selector: (s: unknown) => unknown) => selector(fixture),
    { getState: () => fixture },
  ),
}));
vi.mock("~/lib/state/backendConnector", () => ({
  useBackendConnectorStore: (selector: (s: unknown) => unknown) =>
    selector({ getApiSourceById: () => ({ widgets: { issuer_annual_review: {} } }) }),
}));
vi.mock("~/lib/state/permissions", () => ({
  usePermissionsStore: (selector: (s: unknown) => unknown) =>
    selector({
      permissions: { backends: [{ uuid: "source", access: "access" }] },
      hasAccess: () => fixture.allowed,
    }),
}));
vi.mock("~/api/dashboard.api", () => ({ getOwnedDashboards: fixture.get }));
vi.mock("~/components/Widget.context", () => ({
  useWidgetContext: () => ({ activeDashboardId: "dashboard", widget: fixture.widget }),
}));
vi.mock("~/lib/contexts/TabContext", async () => ({
  TabContext: (await import("react")).createContext({ tabId: "dashboard" }),
}));
vi.mock("~/components/General/Table/Chart/ExploreEntry", () => ({
  ExploreEntry: ({ frame }: { frame: { research: ResearchAccess } }) => {
    fixture.access = frame.research;
    return <button type="button">Explore</button>;
  },
}));
const day = "2024-12-31";
const ref = {
  source: "FMP",
  instrument: "XYZ",
  dataset: "income",
  field: "revenue",
  basis: "annual",
  currency: "USD",
  unit: "currency",
  period: day,
  scale: "1",
  revision: "test",
  rowId: "one",
};
const row = { ref, amount: "11", sourceLink: evidenceLink(ref) };
function entry() {
  return (
    <SpecialistEntry
      title="Income"
      rows={[row]}
      source={{
        symbol: "XYZ",
        widget: "issuer_annual_review",
        field: "revenue",
        edition: "live",
        start: day,
        end: day,
        cutoff: day,
      }}
    />
  );
}
afterEach(cleanup);
it("checks current widget ownership and rejects altered or revoked evidence during a handoff", async () => {
  const mounted = render(entry());
  const access = fixture.access!;
  const verify = (r = row) =>
    access.authorize("dated-evidence", [r], new AbortController().signal);
  const owned = {
    owned: { dashboard: { content: { data: { widgets: [fixture.widget] } } } },
  };
  fixture.get.mockResolvedValue(owned);
  expect(await verify()).toBe(true);
  expect(await verify({ ...row, amount: "12" })).toBe(false);
  let finish!: () => void;
  fixture.get.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve(owned);
    }),
  );
  const pending = verify();
  fixture.allowed = false;
  mounted.rerender(entry());
  expect(access.signal.aborted).toBe(true);
  finish();
  expect(await pending).toBe(false);
  fixture.allowed = true;
  mounted.rerender(entry());
  fixture.get.mockResolvedValue({ owned: {} });
  const grant = fixture.access!;
  await act(async () => {
    expect(
      await grant.authorize("dated-evidence", [row], new AbortController().signal),
    ).toBe(false);
  });
  expect(grant.signal.aborted).toBe(true);
});
