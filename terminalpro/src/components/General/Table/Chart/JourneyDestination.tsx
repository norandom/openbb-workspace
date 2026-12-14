import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { useWidgetContext } from "~/components/Widget.context";
import { createTransfer } from "~/lib/exploration/journey/transfer";
import { useBackendConnectorStore } from "~/lib/state/backendConnector";
import {
  checkedBinding,
  controlEdits,
  readDestination,
  type ReadResult,
  type ReadBinding,
} from "./journeyAcquisition";
import type { JourneyDestinationProps } from "./JourneyHost";
import { JourneyPreview } from "./JourneyPreview";
import { JourneyWidget } from "./JourneyWidget";
import type { ConfirmedPlan } from "~/lib/exploration/journey/types";

const messages = {
  cutoff: "Historical availability cannot be verified.",
  changed:
    "The source, widget definition or access changed. Review the transfer again.",
  denied: "Access to this destination is unavailable.",
  empty: "The provider returned no observations for these inputs.",
  invalid: "The response could not be verified against the confirmed inputs.",
  temporary: "The provider request failed. Retry this destination.",
};
function useBoundRead(props: JourneyDestinationProps, plan: ConfirmedPlan) {
  const { entry, tree, readContext } = props;
  const {
    widget: { sourceId },
  } = useWidgetContext();
  return useCallback(() => {
    if (entry.frame.research.signal.aborted || !sourceId) return;
    return checkedBinding({
      plan,
      opening: entry.selection,
      context: readContext(),
      source: useBackendConnectorStore.getState().getApiSourceById(sourceId),
      stepId: tree.activeId,
    });
  }, [entry, plan, tree.activeId, sourceId, readContext]);
}
function Response({
  plan,
  read,
  separateCurrent,
  entry,
}: Pick<JourneyDestinationProps, "plan" | "entry"> & {
  read: ReadBinding;
  separateCurrent: boolean;
}) {
  const [attempt, retry] = useState(0);
  const [state, set] = useState<{
    value: ReadResult;
    identity: ReadBinding;
    attempt: number;
  }>();
  useLayoutEffect(() => {
    const request = new AbortController();
    const signal = AbortSignal.any([request.signal, entry.frame.research.signal]);
    async function acquire() {
      const authorized = () =>
        entry.frame.research.authorize(
          "dated-evidence",
          entry.frame.selection.rows,
          signal,
        );
      let value: ReadResult = { status: "denied" };
      if (await authorized()) {
        value = await readDestination(plan, read, signal, undefined, separateCurrent);
        if (!signal.aborted && !(await authorized())) value = { status: "denied" };
        if (!signal.aborted && !read()) value = { status: "changed" };
      }
      if (!signal.aborted) set({ value, identity: read, attempt });
    }
    void acquire().catch(() => {
      if (!signal.aborted)
        set({ value: { status: "temporary" }, identity: read, attempt });
    });
    return () => request.abort();
  }, [entry, read, plan, attempt, separateCurrent]);
  const binding = read();
  if (!binding) return <p role="alert">{messages.changed}</p>;
  const value =
    state?.identity === read && state.attempt === attempt ? state.value : undefined;
  if (!value) return <p role="status">Acquiring observations…</p>;
  if (value.status === "numeric" || value.status === "documents")
    return (
      <>
        <p>
          {value.status === "numeric" ? value.stamp.revision : value.revision} · Current
          provider edition
        </p>
        <JourneyWidget binding={binding} receipt={value} />
      </>
    );
  return (
    <>
      <p role="status">{messages[value.status]}</p>
      {value.status === "temporary" && (
        <button onClick={() => retry((n) => n + 1)}>Retry</button>
      )}
    </>
  );
}
export function JourneyDestination(props: JourneyDestinationProps) {
  const [plan, apply] = useState(props.plan);
  const [editing, edit] = useState(false);
  const [current, openCurrent] = useState(false);
  const read = useBoundRead(props, plan);
  const planner = useMemo(() => createTransfer(props.readContext), [props.readContext]);
  const definition = props.readContext().catalog.find((d) => d.id === plan.destination);
  const binding = read();
  if (!binding || !definition) return <p role="alert">{messages.changed}</p>;
  const choice = planner
    .discover(plan.source)
    .find((c) => c.destination === plan.destination);
  if (editing && choice)
    return (
      <JourneyPreview
        source={plan.source}
        choice={choice}
        transfer={planner}
        definition={definition}
        initialEdits={controlEdits(
          plan,
          definition.parameters.map((p) => p.name),
        )}
        confirm={(p) => {
          apply(p);
          edit(false);
          openCurrent(false);
        }}
        cancel={() => edit(false)}
        back={() => edit(false)}
      />
    );
  return (
    <section aria-label={definition.title}>
      <p>
        {definition.parameters
          .map((p) => [p.name, binding.params[p.name] ?? "—"].join(" "))
          .join(" · ")}
      </p>
      <button type="button" onClick={() => edit(true)}>
        Edit widget inputs
      </button>
      {plan.inputs.cutoff && !current ? (
        <>
          <p role="status">
            Availability as of {plan.inputs.cutoff} is unverified. Historical values are
            withheld.
          </p>
          <button type="button" onClick={() => openCurrent(true)}>
            Open separate current-data view
          </button>
        </>
      ) : (
        <section aria-label="Current data">
          {current && (
            <button type="button" onClick={() => openCurrent(false)}>
              Return to historical view
            </button>
          )}
          <Response
            separateCurrent={current}
            plan={plan}
            read={read}
            entry={props.entry}
          />
        </section>
      )}
    </section>
  );
}
