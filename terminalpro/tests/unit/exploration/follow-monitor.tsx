import { useMemo, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { ExploreEntry } from "~/components/General/Table/Chart/ExploreEntry";
import { WidgetContext } from "~/components/Widget.context";
import { SlotContext, Surface } from "~/components/Widgets/Monitor/Surface";
import { monitorAccess } from "~/components/Widgets/Monitor/Tables";
import { TabContext } from "~/lib/contexts/TabContext";
import { createSelection } from "~/lib/exploration/selection";
import { pin } from "~/lib/monitor/contract";
import { candidate } from "~/lib/monitor/evidence";
import type { MonitorSlot } from "~/lib/monitor/slot";
import { mark } from "../../../../../../verification/market-monitor/tests/journey-contracts/examples";
import { app } from "../monitor/app";

export const origin = {
  id: "monitor",
  type: "table",
  widgetId: "qopenbb_market_monitor",
  sourceId: "installed",
} as const;
const symbols = ["MSFT", "AAPL"];
const key = (symbol: string) => "fmp:NASDAQ:" + symbol + ":USD:common";
function resolvedListing(ticker: string) {
  return candidate.parse({
    key: key(ticker),
    kind: "listing",
    provider: "fmp",
    identifier: ticker,
    ticker,
    issuer: ticker,
    exchange: "NASDAQ",
    currency: "USD",
    instrument_type: "stock",
    share_class: "common",
    exposure: "equity",
  });
}
export function resolveFixture(init: RequestInit, ambiguous = false) {
  const match = resolvedListing(JSON.parse(String(init.body)).text);
  return Response.json({
    ...pin,
    candidates: ambiguous
      ? [match, { ...match, key: match.key + "-other" }]
      : [match],
  });
}
const members = symbols.map(key);
const day = mark.rows[0].period;
const rows = symbols.map((symbol) => ({
  id: key(symbol),
  name: symbol,
  group: "Equities",
  unit: "USD",
  last: "1",
  previous: "1",
  window: "1",
  date: day,
}));
export function FollowMonitor() {
  const [selected, select] = useState(members[0]);
  const slot = {
    active: {
      widget_id: "monitor",
      role: "equities",
      view: {
        ...app.tabs["02-equities"].layout[0].state.storage.monitor.view,
        selected,
        members,
        active: members,
      },
    },
    state: { window: { start: day, end: day, cutoff: day } },
  } as unknown as MonitorSlot;
  const entry = useMemo(() => {
    const symbol = selected.split(":")[2];
    const ref = {
      ...mark.rows[0],
      rowId: selected,
      instrument: selected,
      field: "close",
    };
    const view = createSelection({
      revision: symbol,
      rows: [{ ref, amount: "1", sourceLink: "#price" }],
      rowIds: [selected],
      bindings: [],
    });
    if (view.status !== "ready") throw Error(view.reason);
    const selection = {
      ...mark,
      origin: "watchlist-row" as const,
      field: "close",
      subject: { ...mark.subject, symbol, listingId: selected },
      rows: [ref],
      inputs: { interval: "1d", adjustment: "splits_only" },
      stamp: { ...mark.stamp, cutoff: day, rows: [ref] },
    };
    const frame = {
      title: symbol,
      selection: view,
      cutoff: day,
      research: monitorAccess(
        {
          originals: new Map([
            [selected, { candidate: resolvedListing(symbol) }],
          ]),
          index: new Map([[selected, view.rows[0]]]),
        } as Parameters<typeof monitorAccess>[0],
        "equities",
        new AbortController(),
      ),
    };
    return (
      <ExploreEntry
        label="Explore selected listing"
        frame={frame}
        capture={{ selection, focus: { kind: "row", key: selected } }}
        source={{
          widget: origin.widgetId,
          role: "equities",
          instrument: selected,
          comparison: null,
          start: day,
          end: day,
          cutoff: day,
        }}
      />
    );
  }, [selected]);
  return (
    <MemoryRouter>
      <TabContext.Provider
        value={{ tabId: "desk", currentTab: "equities" } as never}
      >
        <WidgetContext.Provider
          value={
            {
              widget: origin,
              activeDashboardId: "desk",
              uuid: origin.id,
            } as never
          }
        >
          <SlotContext.Provider value={slot}>
            <Surface
              instanceId="monitor"
              onSelect={select}
              rows={rows}
              rowExplore={entry}
            />
          </SlotContext.Provider>
        </WidgetContext.Provider>
      </TabContext.Provider>
    </MemoryRouter>
  );
}
