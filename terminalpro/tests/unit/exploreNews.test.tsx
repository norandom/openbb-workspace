// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useReportingNews } from "~/components/Widgets/CompanyDocuments/useCompanyDocuments";
import { type ReportingTopic, reportingTopic } from "~/lib/monitor/explorationInputs";
import { explorationFixtures } from "./exploration/fixtures";

const transport = vi.hoisted(() => ({ fetch: vi.fn(), isCurrent: () => true }));
vi.mock("~/lib/api", () => ({ currentSessionFetch: () => transport }));
vi.mock("~/components/Widget.context", () => ({}));
vi.mock("~/lib/state/backendConnector", () => ({}));
vi.mock("~/lib/utils/widgetParams", () => ({}));

const fixture = explorationFixtures.news;
const listing = { key: "fmp:NYSE:GLD", symbol: "GLD", kind: "direct" } as const;
const window = {
  start: "2020-01-01",
  end: "2024-03-05",
  zone: fixture.listing.requested.cutoff.zone,
  cutoff: fixture.listing.requested.cutoff.timestamp,
};
const direct = reportingTopic(
  { role: "equities", instrument: listing.key, window },
  listing,
  0,
);
const access = {
  hasDashboardAccess: () => true,
  getSource: () => ({ id: "installed", url: "/data" }),
  hasSourceAccess: () => true,
  hasWidgetAccess: vi.fn(() => true),
};
function article(title: string, date: string, url?: string, id?: string) {
  return { title, date, symbol: "GLD", content_status: "metadata_only", url, id };
}
function headlines(rows: ReturnType<typeof article>[]) {
  return Response.json({
    results: rows,
    extra: {
      results_metadata: {
        __qopenbb_financial__: {
          schema_version: 1,
          provider: "fmp",
          dataset: "news/company",
          source: { endpoint: "news/stock" },
          retrieved_at: "2024-03-06T00:00:00Z",
          effective_query: fixture.listing.expectedQuery,
          bounds: {
            requested_limit: 10,
            effective_limit: 10,
            returned_count: rows.length,
            truncated: null,
            completeness: "unknown",
          },
        },
      },
    },
  });
}
function start(topic = direct) {
  return renderHook(
    ({ topic }: { topic: ReportingTopic }) => useReportingNews(topic, access),
    { initialProps: { topic } },
  );
}
beforeEach(() => {
  transport.fetch.mockReset();
});
afterEach(cleanup);

it("reads the installed listing and returns newest unique safe articles through the zoned cutoff", async () => {
  transport.fetch.mockResolvedValue(
    headlines([
      article("old", "2024-03-03T19:00:00Z", "https://example.org/a#other"),
      article("new", "2024-03-04T22:00:00Z", "https://example.org/a#here", "1"),
      article("duplicate", "2024-03-04T21:59:59Z", "https://example.org/b", "1"),
      article("unsafe destination", "2024-03-04T20:00:00Z", "javascript:void(0)"),
      article("after cutoff", "2024-03-04T22:00:00.000001Z"),
      article("local time", "2024-03-04T04:05:06"),
      article("possibly later", "2024-03-04T10:00:00.000001"),
      article("unknown offset", "2024-03-04T10:00:00-00:00"),
      article("before zoned interval", "2024-02-03T03:00:00Z"),
    ]),
  );
  const { result } = start();
  await waitFor(() => expect(result.current.status).toBe("ready"));
  expect(Object.fromEntries(transport.fetch.mock.calls[0][0].searchParams)).toEqual({
    ...fixture.listing.expectedQuery,
    provider: "fmp",
    page: "0",
    limit: "10",
  });
  expect(access.hasWidgetAccess).toHaveBeenCalledWith(
    "installed",
    fixture.listing.widget,
  );
  expect(result.current.rows.map((r) => r.title)).toEqual([
    "new",
    "unsafe destination",
  ]);
  expect(result.current.rows[1].url).toBeNull();
  expect(result.current.ambiguousCount).toBe(3);
  expect(result.current.unverifiedRows.map((row) => row.title)).toEqual([
    "unknown offset",
    "local time",
  ]);
});

it("bounds dates and paging, never borrows a default listing and cancels obsolete proxy reads", async () => {
  let late!: (r: Response) => void;
  transport.fetch.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        late = resolve;
      }),
  );
  transport.fetch.mockResolvedValue(new Response(null, { status: 204 }));
  const context = {
    role: "macro",
    instrument: "DFII10",
    window: { ...window, cutoff: "2024-03-05T02:00:00Z", start: "2024-03-01" },
  } as const;
  const proxy = {
    ...listing,
    kind: "proxy",
    relationship: fixture.macro.withProxy.relationship,
  } as const;
  const make = (page: number) => reportingTopic(context, proxy, page);
  const { result, rerender } = start(make(99));
  await waitFor(() => expect(transport.fetch).toHaveBeenCalledTimes(1));
  expect(result.current.interval).toMatchObject({
    start: "2024-03-01",
    end: "2024-03-04",
  });
  expect(transport.fetch.mock.calls[0][0].searchParams.get("page")).toBe("99");
  const signal = transport.fetch.mock.calls[0][1] as AbortSignal;
  rerender({ topic: reportingTopic(context, null, 0) });
  expect(result.current.status).toBe("unavailable");
  expect(signal.aborted).toBe(true);
  await act(async () => late(headlines([])));
  expect(result.current.rows).toEqual([]);
  rerender({ topic: make(100) });
  expect(transport.fetch).toHaveBeenCalledTimes(1);
  rerender({ topic: make(1) });
  await waitFor(() => expect(result.current.status).toBe("empty"));
  expect(transport.fetch).toHaveBeenCalledTimes(2);
});

it("distinguishes entitlement failure from temporary failure and retries the same query", async () => {
  transport.fetch.mockResolvedValueOnce(
    Response.json({ code: "entitlement", provider: "fmp" }, { status: 502 }),
  );
  transport.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  transport.fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
  const { result } = start();
  await waitFor(() => expect(result.current.status).toBe("denied"));
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.status).toBe("failure"));
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.status).toBe("empty"));
});

it("prefers a verified publication when an ambiguous row shares its ID or canonical URL", async () => {
  transport.fetch.mockResolvedValue(
    headlines([
      article("unknown by URL", "2024-03-04T07:00:00", "https://example.org/story#top"),
      article("unknown by ID", "2024-03-04T07:30:00", undefined, "fmp-1"),
      article("verified", "2024-03-03T22:00:00Z", "https://example.org/story", "fmp-1"),
      article("independent", "2024-03-04T08:00:00", "https://example.org/other"),
    ]),
  );
  const { result } = start();
  await waitFor(() => expect(result.current.status).toBe("ready"));
  expect(result.current.rows.map((row) => row.title)).toEqual(["verified"]);
  expect(result.current.unverifiedRows.map((row) => row.title)).toEqual([
    "independent",
  ]);
});
