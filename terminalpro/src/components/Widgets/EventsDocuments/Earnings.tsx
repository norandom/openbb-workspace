import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import type { CalendarProjection, CalendarRow } from "~/lib/eventsDocuments/calendar";
import type {
  ControlsProps,
  EventsDocumentsSnapshot,
} from "~/lib/eventsDocuments/controller";
import type { CalendarField } from "~/lib/eventsDocuments/evidence";
import type { Choices } from "~/lib/eventsDocuments/selection";
import type { useVariance } from "~/lib/eventsDocuments/useVariance";
import type { SpecialistSource } from "~/lib/exploration/recipe";
import {
  CalendarScope,
  calendarStatus,
  DisplayControls,
  SourceDetail,
} from "./EarningsDetails";
import { MeasureChart, type Release, ReleaseMeasure, Variance } from "./EarningsFigure";
import {
  controlClass,
  labels,
  measureKeys,
  measures,
  rowKey,
  rowTitle,
  units,
} from "./earningsPresentation";
import type { ReleaseIdentity } from "./releaseIdentity";

export type EarningsProps = {
  replay?: SpecialistSource;
  identifyRelease?: (ordinal: number) => ReleaseIdentity | undefined;
  state: EventsDocumentsSnapshot["slots"]["calendar"];
  projection?: CalendarProjection;
  symbol: string;
  review?: ReturnType<typeof useVariance>;
  display: Choices["charts"];
  onDisplayChange: ControlsProps["onChartDisplayChange"];
  onRetry: () => void;
};

type Inspection = { rowKey: string; field: CalendarField };

type RowProps = {
  row: CalendarRow;
  review?: EarningsProps["review"];
  display: Choices["charts"];
  inspect: (row: CalendarRow, field: CalendarField, button: HTMLButtonElement) => void;
  selection: CalendarField | undefined;
  detail?: ReactNode;
  release?: Release;
};

function EarningsRow({
  row,
  review,
  display,
  inspect,
  selection,
  detail,
  release,
}: RowProps) {
  const headingId = useId();
  return (
    <article aria-labelledby={headingId} className="events-review-release">
      <h3 id={headingId} className="events-review-release-heading">
        {rowTitle(row)}
      </h3>
      {review &&
        (!release || release.identity?.estimateEligible) &&
        review.report.row !== row && (
          <button
            type="button"
            className={controlClass}
            onClick={() => review.select(row)}
          >
            Check this release
          </button>
        )}
      {release && (
        <div>
          <p>
            Publication {release.identity?.publishedAt ?? "Unknown"} · Estimate vintage{" "}
            {release.identity?.estimateVintage ?? "Unknown"}
          </p>
          {!release.identity?.estimateEligible && (
            <p>
              Estimate withheld from comparison until a pre-publication vintage is
              verified.
            </p>
          )}
          {release.identity?.sourceLink && (
            <a href={release.identity.sourceLink} target="_blank" rel="noreferrer">
              Release document
            </a>
          )}
        </div>
      )}
      <details>
        <summary className="cursor-pointer">Report metadata</summary>
        <dl className="events-review-facts">
          <dt>Last updated</dt>
          <dd>{row.lastUpdated ?? "Unknown"}</dd>
          <dt>Fiscal period</dt>
          <dd>{row.fiscalPeriod === "unknown" ? "Unknown" : row.fiscalPeriod}</dd>
          <dt>Source timezone</dt>
          <dd>{row.timezone === "unknown" ? "Unknown" : row.timezone}</dd>
          <dt>Confirmation status</dt>
          <dd>
            {row.confirmationStatus === "unknown" ? "Unknown" : row.confirmationStatus}
          </dd>
        </dl>
      </details>
      <div className="events-review-measures">
        {measureKeys.map((measure) => (
          <div key={measure} className="events-review-panel">
            <h4 className="events-review-measure-heading">{measures[measure].unit}</h4>
            <div className="events-review-comparison">
              {release ? (
                <ReleaseMeasure
                  row={row}
                  measure={measure}
                  release={release}
                  selection={selection}
                  select={(field) =>
                    document.getElementById(`${headingId}-${field}`)?.click()
                  }
                  display={display}
                />
              ) : (
                measures[measure].fields.some(
                  (field) => row.fields[field].mark !== null,
                ) && (
                  <MeasureChart
                    row={row}
                    measure={measure}
                    display={display[measure]}
                  />
                )
              )}
              <div className="events-review-figures">
                <table
                  aria-label={`${measures[measure].title} figures · ${rowTitle(row)}`}
                >
                  <thead>
                    <tr>
                      <th scope="col">Measure</th>
                      <th scope="col">Source figure</th>
                    </tr>
                  </thead>
                  <tbody>
                    {measures[measure].fields.map((field) => {
                      if (
                        release &&
                        field.endsWith("_consensus") &&
                        !release.identity?.estimateEligible
                      )
                        return null;
                      const text = row.fields[field].mark?.exactText ?? "Missing";
                      return (
                        <tr key={field}>
                          <th scope="row" className="align-top">
                            {labels[field]}
                          </th>
                          <td>
                            <button
                              type="button"
                              className={`${controlClass} events-review-value`}
                              aria-label={`${labels[field]} ${text} · ${rowTitle(row)} · inspect source`}
                              id={`${headingId}-${field}`}
                              aria-expanded={selection === field}
                              onClick={(event) =>
                                inspect(row, field, event.currentTarget)
                              }
                            >
                              {text}
                            </button>
                            <p className="text-ds-text-caption">
                              {units(row.fields[field])}
                            </p>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {(!release || release.identity?.estimateEligible) &&
                  review?.report.row === row && (
                    <Variance
                      row={row}
                      measure={measure}
                      finding={review.report.run?.results[measure]}
                      message={
                        review.report.phase === "pending"
                          ? "Independent model check pending."
                          : review.report.reason
                      }
                    />
                  )}
                {measures[measure].fields.some((field) => field === selection) &&
                  detail}
              </div>
            </div>
          </div>
        ))}
      </div>
    </article>
  );
}

export function Earnings({
  identifyRelease,
  replay,
  state,
  projection,
  symbol,
  review,
  display,
  onDisplayChange,
  onRetry,
}: EarningsProps) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>();
  const [inspection, setInspection] = useState<Inspection>();
  const current =
    projection && projection.receipt === state && projection.symbol === symbol
      ? projection
      : undefined;
  const selectedRow = current?.rows.find((row) => inspection?.rowKey === rowKey(row));

  useLayoutEffect(() => {
    if (selectedRow || !trigger.current) return;
    const invoker = trigger.current;
    trigger.current = undefined;
    const activeElement = document.activeElement;
    if (activeElement === document.body || activeElement === invoker) {
      (invoker.isConnected ? invoker : heading.current)?.focus();
    }
    setInspection(undefined);
  }, [selectedRow]);

  function inspect(row: CalendarRow, field: CalendarField, button: HTMLButtonElement) {
    trigger.current = button;
    setInspection({ rowKey: rowKey(row), field });
  }

  return (
    <section className="events-review-panel" aria-label="FMP earnings calendar">
      <h2
        id={id}
        ref={heading}
        tabIndex={-1}
        className="events-review-heading focus:outline focus:outline-2"
      >
        Compare reported earnings with estimates
      </h2>
      <div className="events-review-body">
        <details>
          <summary className="cursor-pointer">Calendar coverage and retrieval</summary>
          <CalendarScope state={state} projection={current} symbol={symbol} />
          <p>FMP supplies the report date. EPS accounting basis is unconfirmed.</p>
        </details>
        <p role="status">{calendarStatus(state, current, symbol)}</p>
        {state.status === "failure" && state.retryable && (
          <button type="button" className={controlClass} onClick={onRetry}>
            Retry FMP earnings calendar
          </button>
        )}
        {review?.report.phase === "unavailable" && (
          <button type="button" className={controlClass} onClick={review.retry}>
            Retry model check
          </button>
        )}
        <DisplayControls display={display} onDisplayChange={onDisplayChange} />
        {current?.rows.map((row) => (
          <EarningsRow
            key={rowKey(row)}
            release={
              identifyRelease
                ? {
                    identity: identifyRelease(row.ordinal),
                    projection: current,
                    replay,
                  }
                : undefined
            }
            row={row}
            review={review}
            display={display}
            inspect={inspect}
            selection={selectedRow === row ? inspection?.field : undefined}
            detail={
              selectedRow === row &&
              inspection && (
                <SourceDetail
                  row={row}
                  field={inspection.field}
                  projection={current}
                  onClose={() => setInspection(undefined)}
                />
              )
            }
          />
        ))}
      </div>
    </section>
  );
}
