import { Button } from "~/components/ds/atoms/Button";
import isEqual from "lodash.isequal";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ConfirmedPlan } from "~/lib/exploration/journey/types";
import type { DestinationBinding } from "./journeyAcquisition";
import { branchSource, useJourneyBranch } from "./JourneyBranch";
import { JourneyWidget } from "./JourneyWidget";
import type { DestinationReceipt } from "./journeyResponse";
import type { JourneyPage, NumericReceipt, DocumentReceipt } from "./JourneyWorkspace";
import { useJourneyWorkspace } from "./JourneyWorkspace";

export function matchesReceipt(
  previous: DestinationReceipt,
  current: DestinationReceipt,
) {
  if (previous.status === "documents" && current.status === "documents")
    return (
      previous.revision === current.revision &&
      isEqual(
        previous.documents.items.map(({ generation, ...item }) => item),
        current.documents.items.map(({ generation, ...item }) => item),
      )
    );
  if (previous.status !== "numeric" || current.status !== "numeric") return false;
  return (
    isEqual(previous.stamp, current.stamp) &&
    isEqual(previous.view.rows, current.view.rows)
  );
}
export function CheckedReceipt({
  binding,
  receipt,
  plan,
  owner,
  children,
  recheck,
}: {
  binding: DestinationBinding;
  receipt: DestinationReceipt;
  plan: ConfirmedPlan;
  owner?: JourneyPage;
  children?: ReactNode;
  recheck: (signal: AbortSignal) => Promise<boolean>;
}) {
  const workspace = useJourneyWorkspace();
  const page = owner ?? workspace?.page;
  const [accepted, accept] = useState<DestinationReceipt>();
  const [error, fail] = useState(false);
  const reviewing = useRef<AbortController>();
  useLayoutEffect(() => () => reviewing.current?.abort(), []);
  const previous = receipt.status === "numeric" ? page?.receipt : page?.document;
  const changed = previous && !matchesReceipt(previous, receipt);
  const edition = (r: DestinationReceipt) =>
    r.status === "numeric" ? r.stamp.revision : r.revision;
  if (changed && accepted !== receipt)
    return (
      <section aria-label="Changed observations">
        <p role="alert">
          Source observations changed. Review the current edition before replacing this
          selection.
        </p>
        <p>
          {edition(previous)} → {edition(receipt)} ·{" "}
          {receipt.status === "numeric"
            ? receipt.view.rows.length
            : receipt.documents.items.length}{" "}
          records
        </p>
        {!children && (
          <button
            onClick={async () => {
              if (reviewing.current) return;
              const request = new AbortController();
              reviewing.current = request;
              try {
                const allowed = await recheck(request.signal);
                if (!request.signal.aborted) {
                  if (allowed) accept(receipt);
                  else fail(true);
                }
              } catch {
                if (!request.signal.aborted) fail(true);
              } finally {
                reviewing.current = undefined;
              }
            }}
          >
            Use reviewed observations
          </button>
        )}
        {children && <p>Return to the source step to review the replacement.</p>}
        {error && <p role="alert">The source or permission changed during review.</p>}
      </section>
    );
  if (children) return <>{children}</>;
  if (receipt.status === "documents")
    return <AcquiredDocuments receipt={receipt} binding={binding} />;
  return <AcquiredGrid binding={binding} receipt={receipt} plan={plan} />;
}
function AcquiredGrid({
  binding,
  receipt,
  plan,
}: {
  binding: DestinationBinding;
  receipt: NumericReceipt;
  plan: ConfirmedPlan;
}) {
  const workspace = useJourneyWorkspace();
  const branch = useJourneyBranch();
  const fields = [...new Set(receipt.view.rows.map((r) => r.ref.field))];
  const saved = workspace?.step.selection.field;
  const [field, setField] = useState(
    saved && fields.includes(saved) ? saved : (plan.field ?? fields[0]),
  );
  const rows = receipt.view.rows.filter((r) => r.ref.field === field);
  const source = branchSource(
    plan.subject,
    { ...plan.inputs, cutoff: null },
    receipt.view,
    rows,
    workspace?.step.id,
  );
  useLayoutEffect(() => {
    if (
      source &&
      workspace &&
      (workspace.page?.receipt !== receipt || workspace.step.selection.field !== field)
    )
      workspace.register(receipt, source.selection);
  }, [workspace, receipt, source, field]);
  return (
    <>
      {workspace && (
        <>
          <label>
            Measure
            <select value={field} onChange={(e) => setField(e.target.value)}>
              {fields.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <Button
            size="xs"
            variant="secondary"
            disabled={!source}
            onClick={() => source && branch?.(source)}
          >
            Add data
          </Button>
        </>
      )}
      <JourneyWidget
        binding={binding}
        receipt={receipt}
        onChart={
          workspace && source
            ? () => branch?.({ ...source, choice: "chart-editor" })
            : undefined
        }
      />
    </>
  );
}

function AcquiredDocuments({
  binding,
  receipt,
}: {
  binding: DestinationBinding;
  receipt: DocumentReceipt;
}) {
  const workspace = useJourneyWorkspace();
  useLayoutEffect(() => {
    if (!workspace?.page || workspace.page.document === receipt) return;
    const dates = receipt.documents.items.map((item) => item.date.slice(0, 10)).sort();
    const period = { start: dates[0] ?? null, end: dates.at(-1) ?? null };
    const stamp = {
      source: "FMP",
      dataset: binding.dataset,
      revision: receipt.revision,
      coverage: period,
      cutoff: null,
      availableAsOf: null,
      rows: [],
    };
    workspace.register(receipt, {
      ...workspace.step.selection,
      inputs: { ...binding.plan.inputs, cutoff: null },
      subject: binding.plan.subject,
      field: "title",
      period,
      stamp,
      rows: [],
    });
  }, [workspace, receipt, binding]);
  return <JourneyWidget binding={binding} receipt={receipt} />;
}
