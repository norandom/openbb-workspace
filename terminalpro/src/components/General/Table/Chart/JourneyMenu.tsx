import { useId, useLayoutEffect, useRef, useState } from "react";
import { Button } from "~/components/ds/atoms/Button";
import { Input } from "~/components/ds/atoms/Input";
import { LibraryRow } from "~/components/ds/molecules/LibraryList";
import SearchResultsNotFound from "~/components/General/SearchResultsNotFound";
import Icon from "~/components/Icon";
import {
  moveWidgetSearchFocus,
  searchWidgets,
  widgetSearchIndex,
} from "~/components/LayoutAuth/Search/widgetSearch";
import { news } from "~/lib/exploration/journey/mappings";
import type { createTransfer } from "~/lib/exploration/journey/transfer";
import type {
  Choice,
  ConfirmedPlan,
  Definition,
  Selection,
} from "~/lib/exploration/journey/types";
import { JourneyPreview } from "./JourneyPreview";
import type { JourneySeriesChoice } from "./journeySeries";

export type Planner = ReturnType<typeof createTransfer>;
type Props = {
  source: Selection;
  initial?: Choice["destination"];
  transfer: Planner;
  catalog: readonly Definition[];
  confirm: (plan: ConfirmedPlan) => void;
  cancel: () => void;
  series?: readonly JourneySeriesChoice[];
  onSeries?: (key: string) => void;
  seriesOnly?: boolean;
};

type SearchRow = {
  key: string;
  name: string;
  outcome: string;
  reason?: string | null;
  select: () => void;
};

function ResultRow({ row }: { row: SearchRow }) {
  const hint = useId();
  return (
    <LibraryRow className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <Button
        size="sm"
        variant="ghost"
        type="button"
        data-search-result
        disabled={!!row.reason}
        aria-describedby={hint}
        className="h-auto max-w-full whitespace-normal break-words text-start disabled:text-ds-text-caption"
        onClick={row.select}
      >
        {row.name}
      </Button>
      <span id={hint} className="body-xs-regular min-w-0 break-words text-ds-text-caption">
        {row.reason || row.outcome}
      </span>
    </LibraryRow>
  );
}

function outcome(id: Choice["destination"]) {
  if (id === news) return "Open temporary document view";
  if (id === "dated-evidence") return "Open temporary evidence table";
  if (id === "chart-editor" || id === "research-chart") return "Open temporary chart";
  return "Open temporary widget";
}

export function JourneyMenu({
  source,
  transfer,
  catalog,
  confirm,
  cancel,
  initial,
  series = [],
  onSeries,
  seriesOnly,
}: Props) {
  const [query, search] = useState("");
  const available = seriesOnly ? [] : transfer.discover(source, catalog);
  const [choice, choose] = useState(() =>
    available.find((c) => c.destination === initial),
  );
  const input = useRef<HTMLInputElement>(null);
  const selected =
    choice && available.find((c) => c.destination === choice.destination);
  const preview = choice && selected && !selected.unavailableReason;
  useLayoutEffect(() => {
    if (!preview) input.current?.focus();
  }, [preview]);
  if (choice && preview)
    return (
      <JourneyPreview
        key={choice.destination}
        choice={choice}
        source={source}
        transfer={transfer}
        definition={catalog.find((d) => d.id === choice.destination)}
        confirm={confirm}
        back={() => choose(undefined)}
        cancel={cancel}
      />
    );
  const seriesRows = onSeries
    ? series.map((s) => ({
        key: s.key,
        name: s.label,
        keywords: s.label.replaceAll("_", " "),
        reason: s.reason,
        outcome: "Add series to chart",
        select: () => onSeries(s.key),
      }))
    : [];
  const widgets = available.map((c) => ({
    key: c.destination,
    name: c.title,
    keywords: [c.destination, c.destination.replaceAll("_", " ")],
    reason: c.unavailableReason,
    outcome: outcome(c.destination),
    select: () => choose(c),
  }));
  const all = [...seriesRows, ...widgets];
  const rows = searchWidgets(widgetSearchIndex(all), query, all);
  return (
    <section
      aria-label="Widget search"
      onKeyDown={(event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp")
          moveWidgetSearchFocus(event, [
            ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
              "button[data-search-result]",
            ),
          ]);
      }}
      className="qopenbb-journey-picker flex min-h-0 flex-col gap-2 rounded border border-surface-divider bg-surface-card p-2.5"
    >
      <Input
        ref={input}
        size="sm"
        type="search"
        aria-label="Search destinations"
        prefix={<Icon id="search" className="size-4" />}
        placeholder="Search for widgets or series"
        value={query}
        onChange={search}
        onKeyDown={(event) => {
          if (event.key === "Enter" && rows.length === 1 && !rows[0].reason) {
            event.preventDefault();
            rows[0].select();
          }
        }}
      />
      {seriesOnly && <p>Select one measure in the chart to open another widget.</p>}
      {choice && (
        <p role="status">
          {selected?.unavailableReason ?? "This destination is no longer available."}
        </p>
      )}
      <div className="min-h-0 max-h-[50dvh] overflow-y-auto">
        {rows.map((row) => (
          <ResultRow key={row.key} row={row} />
        ))}
        {!rows.length && (
          <SearchResultsNotFound
            firstMessage="No matching widgets or series"
            secondMessage=""
            extraClassName="min-h-20"
          />
        )}
      </div>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="self-end"
        onClick={cancel}
      >
        Cancel
      </Button>
    </section>
  );
}
