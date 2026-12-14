import { useCallback, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { useWidgetContext } from "~/components/Widget.context";
import { createTransfer } from "~/lib/exploration/journey/transfer";
import type { ConfirmedPlan } from "~/lib/exploration/journey/types";
import { useBackendConnectorStore } from "~/lib/state/backendConnector";
import {
  checkedBinding,
  controlEdits,
  readDestination,
  type ReadBinding,
  type ReadResult,
} from "./journeyAcquisition";
import type { JourneyDestinationProps } from "./JourneyHost";
import { JourneyPreview } from "./JourneyPreview";
import { CheckedReceipt, matchesReceipt } from "./JourneyReceipt";
import { useJourneyWorkspace, type JourneyPage } from "./JourneyWorkspace";

const messages = {
  cutoff: "Historical availability cannot be verified.",
  changed:
    "The source, widget definition or access changed. Review the transfer again.",
  denied: "Access to this destination is unavailable.",
  empty: "The provider returned no observations for these inputs.",
  invalid: "The response could not be verified against the confirmed inputs.",
  temporary: "The provider request failed. Retry this destination.",
};
function useBoundRead(
  props: JourneyDestinationProps,
  plan: ConfirmedPlan,
  ownerId?: string,
) {
  const { entry, tree, readContext } = props;
  const workspace = useJourneyWorkspace();
  const opening =
    workspace?.pages.get(ownerId ?? tree.activeId)?.plan.source ?? entry.selection;
  const {
    widget: { sourceId },
  } = useWidgetContext();
  return useCallback(() => {
    if (entry.frame.research.signal.aborted || !sourceId) return;
    return checkedBinding({
      plan,
      opening,
      context: readContext(),
      source: useBackendConnectorStore.getState().getApiSourceById(sourceId),
      stepId: ownerId ?? tree.activeId,
    });
  }, [entry, plan, tree.activeId, sourceId, readContext, ownerId, opening]);
}
function Response({
  plan,
  read,
  separateCurrent,
  entry,
  owner,
  children,
  reuse,
}: Pick<JourneyDestinationProps, "plan" | "entry"> & {
  read: ReadBinding;
  separateCurrent: boolean;
  owner?: JourneyPage;
  reuse?: JourneyPage["receipt"];
  children?: ReactNode;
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
        value =
          reuse ??
          (await readDestination(plan, read, signal, undefined, separateCurrent));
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
  }, [entry, read, plan, attempt, separateCurrent, reuse]);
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
        <CheckedReceipt
          binding={binding}
          receipt={value}
          plan={plan}
          owner={owner}
          recheck={async (review) => {
            const signal = AbortSignal.any([entry.frame.research.signal, review]);
            const allowed = await entry.frame.research.authorize(
              "dated-evidence",
              entry.frame.selection.rows,
              signal,
            );
            if (!allowed || signal.aborted) return false;
            const current = await readDestination(
              plan,
              read,
              signal,
              undefined,
              separateCurrent,
            );
            return (
              (current.status === "numeric" || current.status === "documents") &&
              matchesReceipt(value, current) &&
              (await entry.frame.research.authorize(
                "dated-evidence",
                entry.frame.selection.rows,
                signal,
              )) &&
              !signal.aborted &&
              !!read()
            );
          }}
        >
          {children}
        </CheckedReceipt>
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
export function JourneyCheckedLocal({
  owner,
  ownerId,
  children,
  ...props
}: JourneyDestinationProps & {
  owner: JourneyPage;
  ownerId: string;
  children: ReactNode;
}) {
  const read = useBoundRead(props, owner.plan, ownerId);
  const page = useJourneyWorkspace()?.page;
  return (
    <Response
      read={read}
      plan={owner.plan}
      entry={props.entry}
      separateCurrent={owner.separateCurrent}
      owner={owner}
      reuse={page?.revisit ? undefined : page?.parentReceipt}
    >
      {children}
    </Response>
  );
}
export function JourneyDestination(props: JourneyDestinationProps) {
  const workspace = useJourneyWorkspace();
  const [localPlan, apply] = useState(props.plan);
  const [editing, edit] = useState(false);
  const [localCurrent, openCurrent] = useState(false);
  const plan = workspace?.page?.plan ?? localPlan;
  const current = workspace?.page?.separateCurrent ?? localCurrent;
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
          if (workspace) workspace.open({ plan: p, separateCurrent: false });
          else apply(p);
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
          <button
            type="button"
            onClick={() =>
              workspace
                ? workspace.open({ plan, separateCurrent: true })
                : openCurrent(true)
            }
          >
            Open separate current-data view
          </button>
        </>
      ) : (
        <section aria-label="Current data">
          {current && (
            <button
              type="button"
              onClick={() =>
                workspace ? workspace.navigate("back") : openCurrent(false)
              }
            >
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
