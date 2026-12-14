import { useWidgetContext } from "~/components/Widget.context";
import { useBackendConnectorStore } from "~/lib/state/backendConnector";
import { checkedBinding } from "./journeyAcquisition";
import isEqual from "lodash.isequal";
import { useLayoutEffect, useRef, useState } from "react";
import { createTransfer } from "~/lib/exploration/journey/transfer";
import type { ConfirmedPlan } from "~/lib/exploration/journey/types";
import type { JourneyEntry } from "./JourneyEntryContext";
import type { JourneyDestinationProps } from "./JourneyHost";
import type { BranchSource } from "./JourneyBranch";
import type { JourneyWorkspace } from "./JourneyWorkspace";
export function useAdmission(
  {
    entry,
    independent,
    readContext,
  }: {
    entry: JourneyEntry;
    independent: JourneyEntry;
    readContext: JourneyDestinationProps["readContext"];
  },
  workspace: JourneyWorkspace,
  source: BranchSource,
  onOpen: () => void,
) {
  const [message, report] = useState("");
  const [waiting, wait] = useState(false);
  const scope = useRef<AbortController>();
  const sourceId = useWidgetContext().widget.sourceId;
  const root = workspace.step.id === workspace.tree.rootId;
  useLayoutEffect(() => {
    report("");
    wait(false);
    return () => {
      scope.current?.abort();
      scope.current = undefined;
    };
  }, [workspace.step.id, source.selection]);
  async function confirm(plan: ConfirmedPlan) {
    if (scope.current || source.seriesOnly) return;
    const controller = new AbortController();
    scope.current = controller;
    const grant = (root ? entry : independent).frame.research;
    const signal = AbortSignal.any([controller.signal, grant.signal]);
    wait(true);
    report("");
    try {
      const kind =
        plan.destination === "research-chart" ? "research-chart" : "dated-evidence";
      const permitted = await grant.authorize(kind, entry.frame.selection.rows, signal);
      if (signal.aborted) return;
      if (!permitted) {
        report("Access to this destination is unavailable.");
        return;
      }
      const context = readContext();
      const owner = source.owner ? workspace.pages.get(source.owner) : undefined;
      if (
        source.owner &&
        (!owner?.receipt ||
          !sourceId ||
          !checkedBinding({
            plan: owner.plan,
            opening: owner.plan.source,
            context,
            stepId: source.owner,
            source: useBackendConnectorStore.getState().getApiSourceById(sourceId),
          }))
      ) {
        report("The source changed. Return to the source step to review it.");
        return;
      }
      const choice = createTransfer(readContext)
        .discover(source.selection)
        .find((c) => c.destination === plan.destination);
      if (
        !choice ||
        choice.unavailableReason ||
        choice.definitionRevision !== plan.definitionRevision ||
        (root && !isEqual(entry.readOpening(), entry.selection)) ||
        !isEqual(source.selection, plan.source) ||
        context.accessRevision !== plan.accessRevision
      ) {
        report("The plan changed. Choose the destination again to review it.");
        return;
      }
      workspace.open(
        {
          plan,
          separateCurrent: false,
          view: source.view,
          nativeOwner: source.owner,
        },
        plan.source,
        true,
      );
      onOpen();
    } catch {
      if (!signal.aborted) report("Could not check access. Retry the confirmation.");
    } finally {
      if (scope.current === controller) {
        scope.current = undefined;
        if (!signal.aborted) wait(false);
      }
    }
  }
  return { confirm, message, waiting };
}
