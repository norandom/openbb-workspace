import { useId, useLayoutEffect, useRef } from "react";
import type { CalendarProjection, CalendarRow } from "~/lib/eventsDocuments/calendar";
import type { CalendarField } from "~/lib/eventsDocuments/evidence";
import type { FailureCode } from "~/lib/eventsDocuments/reader";
import type { EarningsProps } from "./Earnings";
import {
  controlClass,
  labels,
  measureKeys,
  measures,
  rowTitle,
  units,
} from "./earningsPresentation";

const failureCopy: Record<FailureCode, string> = {
  authentication: "FMP authentication failed.",
  entitlement: "FMP entitlement is required for this calendar.",
  throttling: "FMP rate limited the calendar request.",
  timeout: "The FMP calendar request timed out.",
  invalid_parameters: "The data API rejected the calendar query.",
  invalid_response: "The data API could not validate the FMP calendar response.",
  upstream: "FMP could not supply the earnings calendar.",
  internal_error: "The data API could not complete the calendar request.",
  transport: "The data API could not be reached for the FMP calendar.",
  unavailable: "The data API is unavailable for the FMP calendar.",
  invalid_evidence: "The FMP calendar evidence could not be validated.",
  permission_denied: "Workspace access to the FMP calendar is unavailable.",
  unknown: "The FMP calendar request failed.",
};

const conditions = {
  empty_market: "Empty market calendar for this window.",
  no_issuer_match: (symbol: string) =>
    `FMP returned no calendar rows for ${symbol} in this window.`,
  missing_figures: "Matching rows have no reported figures.",
};

function ReceiptTimes({ receipt }: { receipt: CalendarProjection["receipt"] }) {
  return receipt.httpStatus === 204 ? (
    <>
      <dt>Provider retrieval time unavailable</dt>
      <dd />
      <dt>Local response time</dt>
      <dd>{receipt.respondedAt}</dd>
    </>
  ) : (
    <>
      <dt>Provider retrieval time</dt>
      <dd>{receipt.providerRetrievedAt}</dd>
    </>
  );
}

export function SourceDetail({
  row,
  field,
  projection,
  onClose,
}: {
  row: CalendarRow;
  field: CalendarField;
  projection: CalendarProjection;
  onClose: () => void;
}) {
  const heading = useId();
  const detail = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    detail.current?.focus();
  }, [field, row]);
  const observation = row.fields[field];
  const { receipt } = projection;
  const { start_date, end_date } = receipt.scope.query.parameters;
  const endpoint =
    receipt.httpStatus === 200
      ? receipt.evidence.metadata.value.source.endpoint
      : receipt.scope.route;
  return (
    <section
      ref={detail}
      tabIndex={-1}
      aria-labelledby={heading}
      className="events-review-evidence focus:outline focus:outline-2"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onClose();
      }}
    >
      <h4 id={heading} className="body-sm-semibold">
        {labels[field]} source · {rowTitle(row)}
      </h4>
      <dl className="events-review-facts">
        <dt>Source</dt>
        <dd>FMP · {endpoint}</dd>
        <dt>Listing</dt>
        <dd>{row.symbol}</dd>
        <dt>Report date</dt>
        <dd>{row.reportDate}</dd>
        <dt>Effective calendar window</dt>
        <dd>
          {start_date} to {end_date} inclusive
        </dd>
        <dt>Receipt generation</dt>
        <dd>{row.generation}</dd>
        <dt>Listing result ordinal</dt>
        <dd>{row.ordinal}</dd>
        <dt>Source field</dt>
        <dd>{field}</dd>
        <dt>Exact source value</dt>
        <dd className="break-all">{observation.mark?.exactText ?? "Missing"}</dd>
        <dt>Units</dt>
        <dd>{units(observation)}</dd>
        <ReceiptTimes receipt={receipt} />
      </dl>
      <button type="button" className={controlClass} onClick={onClose}>
        Close source details
      </button>
    </section>
  );
}

export function calendarStatus(
  state: EarningsProps["state"],
  projection: CalendarProjection | undefined,
  symbol: string,
) {
  switch (state.status) {
    case "idle":
      return "Awaiting an earnings calendar query.";
    case "pending":
      return "Loading FMP earnings calendar.";
    case "invalid":
      return `${state.issue.field} · ${state.issue.bounds}`;
    case "failure":
      return failureCopy[state.code];
    case "success":
    case "empty": {
      switch (projection?.reason) {
        case "empty_market":
          return conditions.empty_market;
        case "no_issuer_match":
          return conditions.no_issuer_match(symbol);
        case "missing_figures":
          return conditions.missing_figures;
        case null:
          return "Current FMP earnings calendar.";
        default:
          return "Current calendar evidence is unavailable.";
      }
    }
  }
}

export function CalendarScope({
  state,
  projection,
  symbol,
}: Pick<EarningsProps, "state" | "projection" | "symbol">) {
  const dates = "scope" in state ? state.scope.query.parameters : undefined;
  return (
    <dl className="events-review-facts">
      <dt>Selected listing</dt>
      <dd>{symbol}</dd>
      {dates && (
        <>
          <dt>Effective calendar window</dt>
          <dd>
            {dates.start_date} to {dates.end_date} inclusive
          </dd>
        </>
      )}
      <dt>Source-order cap</dt>
      <dd>{projection?.limit ?? 250} matching rows</dd>
      {projection && (
        <>
          <dt>Listing rows returned</dt>
          <dd>{projection.returnedCount}</dd>
          <dt>Listing result</dt>
          <dd>{projection.clipped ? "Clipping observed" : "Clipping not observed"}</dd>
          <dt>Coverage</dt>
          <dd>Provider coverage unknown</dd>
          <ReceiptTimes receipt={projection.receipt} />
        </>
      )}
    </dl>
  );
}

export function DisplayControls({
  display,
  onDisplayChange,
}: Pick<EarningsProps, "display" | "onDisplayChange">) {
  return (
    <div className="flex flex-wrap gap-3">
      {measureKeys.map((measure) => (
        <label key={measure} className="flex items-center gap-2">
          {measures[measure].title} chart display
          <select
            className={controlClass}
            value={display[measure]}
            onChange={(event) =>
              onDisplayChange(measure, event.target.value === "point" ? "point" : "bar")
            }
          >
            <option value="bar">Bar</option>
            <option value="point">Point</option>
          </select>
        </label>
      ))}
    </div>
  );
}
