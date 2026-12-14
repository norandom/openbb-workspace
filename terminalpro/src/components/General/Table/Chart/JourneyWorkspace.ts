import { createContext, useContext, useRef, useState } from "react";
import {
  activeStep,
  createHistory,
  historyReducer,
  type HistoryAction,
} from "~/lib/exploration/journey/history";
import type {
  ConfirmedPlan,
  FocusTarget,
  Selection,
  Snapshot,
  SavedTree,
  Tree,
} from "~/lib/exploration/journey/types";
import type { Inspection, SelectionView } from "~/lib/exploration/selection";
import type { JourneyEntry } from "./JourneyEntryContext";
import type { DestinationReceipt } from "./journeyResponse";

export type DocumentReceipt = Extract<DestinationReceipt, { status: "documents" }>;
export type NumericReceipt = Extract<DestinationReceipt, { status: "numeric" }>;
export type JourneyPage = {
  plan: ConfirmedPlan;
  separateCurrent: boolean;
  view?: SelectionView;
  nativeOwner?: string;
  revisit?: boolean;
  receipt?: NumericReceipt;
  document?: DocumentReceipt;
  parentReceipt?: NumericReceipt;
  inspection?: Extract<Inspection, { status: "ready" }> | null;
  markSelected?: boolean;
};
export function openingSnapshot(selection: Selection, focus: FocusTarget): Snapshot {
  return {
    chart: null,
    axes: { x: null, y: [] },
    comparison: selection.inputs.benchmark ?? null,
    filters: [],
    selectedKeys: selection.rows.map((r) => r.rowId),
    window: selection.inputs.window ?? selection.period,
    scroll: { top: 0, left: 0 },
    focus,
  };
}
type Nav = Exclude<HistoryAction["type"], "open" | "capture">;
function openingTree(entry: JourneyEntry) {
  return createHistory({
    id: crypto.randomUUID(),
    destination: entry.source.widget,
    selection: entry.selection,
    stamp: entry.selection.stamp,
    snapshot: openingSnapshot(entry.selection, entry.focus),
  });
}
function restoredTree(saved: SavedTree): Tree {
  return {
    activeId: saved.activeId,
    rootId: saved.rootId,
    steps: new Map(
      saved.steps.map((step) => {
        const stamp = { ...step.stamp, rows: [] };
        const selection = { ...step, origin: step.selectionOrigin, stamp, rows: [] };
        return [step.id, { ...step, selection, stamp }];
      }),
    ),
  };
}
export function useJourneyState(entry: JourneyEntry | SavedTree) {
  const [tree, setTree] = useState(() =>
    "version" in entry ? restoredTree(entry) : openingTree(entry),
  );
  const pages = useRef(new Map<string, JourneyPage>()).current;
  const rootEditor = useRef<Pick<JourneyPage, "inspection" | "markSelected">>({});
  const capture = useRef<() => Partial<Snapshot>>();
  const location = useRef<() => Partial<Snapshot>>();
  const step = activeStep(tree);
  const page = pages.get(step.id);
  function snapshot() {
    return {
      ...step.snapshot,
      ...capture.current?.(),
      ...location.current?.(),
    };
  }
  function readTree() {
    return historyReducer(tree, { type: "capture", snapshot: snapshot() });
  }
  function navigate(type: Nav, id?: string) {
    if (page) page.revisit = true;
    setTree(historyReducer(tree, { type, id, snapshot: snapshot() } as HistoryAction));
  }
  function open(next: JourneyPage, selected = next.plan.source, parked = false) {
    if (page) page.revisit = true;
    const id = crypto.randomUUID();
    pages.set(id, {
      ...next,
      parentReceipt: next.nativeOwner
        ? pages.get(next.nativeOwner)?.receipt
        : undefined,
    });
    const selection = {
      ...selected,
      subject: next.plan.subject,
      inputs: {
        ...next.plan.inputs,
        ...(next.separateCurrent && { cutoff: null }),
      },
    };
    setTree(
      historyReducer(tree, {
        type: "open",
        snapshot: parked ? step.snapshot : snapshot(),
        child: {
          id,
          destination: next.plan.destination,
          selection,
          stamp: selected.stamp,
          snapshot: openingSnapshot(selection, { kind: "heading" }),
        },
      }),
    );
  }
  function register(receipt: DestinationReceipt, selected: Selection) {
    if (!page) return;
    if (receipt.status === "documents") page.document = receipt;
    else page.receipt = receipt;
    // Observed cadence describes a receipt. Keep the native query controls for replay.
    selected = {
      ...selected,
      inputs: {
        ...selected.inputs,
        ...page.plan.inputs,
        cutoff: selected.stamp.cutoff,
      },
    };
    const steps = new Map(tree.steps);
    steps.set(step.id, {
      ...step,
      selection: selected,
      stamp: selected.stamp,
      snapshot: {
        ...step.snapshot,
        selectedKeys: selected.rows.map((r) => r.rowId),
        window: selected.period,
      },
    });
    setTree({ ...tree, steps });
  }
  return {
    tree,
    step,
    pages,
    page,
    rootEditor,
    capture,
    location,
    navigate,
    open,
    register,
    readTree,
    park: (overrides?: Partial<Snapshot>) =>
      setTree(
        historyReducer(tree, {
          type: "capture",
          snapshot: { ...snapshot(), ...overrides },
        }),
      ),
  };
}
export type JourneyWorkspace = ReturnType<typeof useJourneyState>;
export const JourneyWorkspaceContext = createContext<JourneyWorkspace | null>(null);
export const useJourneyWorkspace = () => useContext(JourneyWorkspaceContext);
