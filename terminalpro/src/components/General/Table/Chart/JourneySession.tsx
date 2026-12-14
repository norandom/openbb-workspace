import {
  lazy,
  Suspense,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { OverlayContainerContext } from "~/components/ds/dialogs/Dialog";
import isEqual from "lodash.isequal";
import { isNative } from "~/lib/exploration/journey/mappings";
import { createPortal } from "react-dom";
import {
  activeStep,
  createHistory,
  historyReducer,
} from "~/lib/exploration/journey/history";
import { createTransfer } from "~/lib/exploration/journey/transfer";
import type { ConfirmedPlan, Snapshot } from "~/lib/exploration/journey/types";
import { Explore } from "./Explore";
import { ExploreResearchWidget } from "./ExploreResearchWidget";
import type { JourneyEntry } from "./JourneyEntryContext";
import type { JourneyDestinationProps } from "./JourneyHost";
import { JourneyMenu } from "./JourneyMenu";
import { displayValue } from "./JourneyPreview";
import { useJourneyLibrary } from "./JourneyLibrary";
import { useExploreAccess } from "./useExploreAccess";
import "./journey.css";

const JourneyDestination = lazy(() =>
  import("./JourneyDestination").then((m) => ({ default: m.JourneyDestination })),
);

type Props = {
  entry: JourneyEntry;
  close: () => void;
  renderDestination?: (props: JourneyDestinationProps) => ReactNode;
};

function openingTree(entry: JourneyEntry) {
  const { selection, focus } = entry;
  const snapshot: Snapshot = {
    chart: null,
    axes: { x: null, y: [] },
    comparison: selection.inputs.benchmark ?? null,
    filters: [],
    selectedKeys: selection.rows.map((r) => r.rowId),
    window: selection.inputs.window ?? selection.period,
    scroll: { top: 0, left: 0 },
    focus,
  };
  return createHistory({
    id: crypto.randomUUID(),
    destination: entry.source.widget,
    selection,
    stamp: selection.stamp,
    snapshot,
  });
}

function Destination({
  entry,
  plan,
  close,
  renderDestination,
  ...rest
}: JourneyDestinationProps & Pick<Props, "renderDestination" | "close">) {
  const { frame } = entry;
  if (plan.destination === "chart-editor")
    return (
      <Explore
        {...frame}
        returnFocus={entry.trigger}
        onClose={close}
        onReturn={entry.restore}
        personal={{
          origin: entry.origin,
          source: entry.source,
          research: frame.research,
        }}
      />
    );
  if (plan.destination === "dated-evidence" || plan.destination === "research-chart")
    return (
      <ExploreResearchWidget
        widget={plan.destination}
        rows={frame.selection.rows}
        cutoff={frame.cutoff}
        next={() => null}
      />
    );
  if (renderDestination) return <>{renderDestination({ entry, plan, ...rest })}</>;
  return (
    <Suspense fallback={<p role="status">Opening widget…</p>}>
      <JourneyDestination
        key={rest.tree.activeId}
        {...rest}
        entry={entry}
        plan={plan}
      />
    </Suspense>
  );
}

export default function JourneySession(props: Props) {
  const { entry } = props;
  const [independent, setIndependent] = useState<JourneyEntry>();
  useLayoutEffect(() => {
    const scope = new AbortController();
    const research = entry.frame.research.independent?.(scope) ?? entry.frame.research;
    setIndependent({ ...entry, frame: { ...entry.frame, research } });
    return () => scope.abort();
  }, [entry]);
  return independent ? (
    <AuthorizedSession {...props} independent={independent} />
  ) : null;
}

function AuthorizedSession(props: Props & { independent: JourneyEntry }) {
  const { independent, close } = props;
  const allowed = useExploreAccess(independent.frame.research, close);
  const readContext = useJourneyLibrary(independent);
  const context = readContext();
  useLayoutEffect(() => {
    if (!context.accessRevision) close();
  }, [context.accessRevision, close]);
  if (!allowed || !context.accessRevision) return null;
  return <Companion {...props} readContext={readContext} />;
}

function Companion({
  entry,
  close,
  readContext,
  renderDestination,
  independent,
}: Props &
  Pick<JourneyDestinationProps, "readContext"> & { independent: JourneyEntry }) {
  const transfer = useMemo(() => createTransfer(readContext), [readContext]);
  const [tree, setTree] = useState(() => openingTree(entry));
  const [active, setActive] = useState<ConfirmedPlan>();
  const native = !!active && isNative(active.destination);
  useLayoutEffect(() => {
    if (native) return;
    const signal = entry.frame.research.signal;
    if (signal.aborted) {
      close();
      return;
    }
    signal.addEventListener("abort", close);
    return () => signal.removeEventListener("abort", close);
  }, [native, entry, close]);
  const [message, report] = useState("");
  const [waiting, wait] = useState(false);
  const scope = useRef<AbortController>();
  const panel = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const dialog = panel.current!;
    dialog.showModal();
    dialog.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
    return () => {
      scope.current?.abort();
      dialog.close();
    };
  }, []);
  useLayoutEffect(() => {
    if (active) heading.current?.focus();
  }, [active]);
  function finish() {
    scope.current?.abort();
    panel.current?.close();
    close();
    entry.restore();
  }
  async function confirm(plan: ConfirmedPlan) {
    if (scope.current) return;
    const controller = new AbortController();
    scope.current = controller;
    wait(true);
    report("");
    const current = entry.frame;
    const signal = AbortSignal.any([controller.signal, current.research.signal]);
    try {
      const kind =
        plan.destination === "research-chart" ? "research-chart" : "dated-evidence";
      const permitted = await current.research.authorize(
        kind,
        current.selection.rows,
        signal,
      );
      if (signal.aborted) return;
      if (!permitted) {
        report("Access to this destination is unavailable.");
        return;
      }
      const catalog = readContext();
      if (
        !isEqual(entry.readOpening(), plan.source) ||
        catalog.accessRevision !== plan.accessRevision ||
        (plan.definitionRevision !== null &&
          !catalog.catalog.some(
            (d) =>
              d.id === plan.destination &&
              d.available &&
              d.revision === plan.definitionRevision,
          ))
      ) {
        report("The plan changed. Choose the destination again to review it.");
        return;
      }
      const root = tree.steps.get(tree.rootId)!;
      const parent =
        tree.activeId === root.id
          ? tree
          : historyReducer(tree, {
              type: "breadcrumb",
              id: root.id,
              snapshot: activeStep(tree).snapshot,
            });
      setTree(
        historyReducer(parent, {
          type: "open",
          snapshot: root.snapshot,
          child: {
            id: crypto.randomUUID(),
            destination: plan.destination,
            selection: entry.selection,
            stamp: entry.selection.stamp,
            snapshot: root.snapshot,
          },
        }),
      );
      setActive(plan);
    } catch {
      if (!signal.aborted) report("Could not check access. Retry the confirmation.");
    } finally {
      scope.current = undefined;
      if (!signal.aborted) wait(false);
    }
  }
  const catalog = readContext().catalog;
  const label =
    active &&
    (catalog.find((d) => d.id === active.destination)?.title ??
      transfer
        .discover(entry.selection)
        .find((c) => c.destination === active.destination)?.title);
  return createPortal(
    <dialog
      ref={panel}
      className="qopenbb-journey"
      aria-label="Temporary investigation"
      onCancel={(e) => {
        e.preventDefault();
        finish();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (
          e.key === "Escape" &&
          !(
            e.target instanceof Element &&
            e.target.closest('[role="dialog"], [role="listbox"]')
          )
        ) {
          e.preventDefault();
          finish();
        }
      }}
      onKeyUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <header>
        <h2 ref={heading} tabIndex={-1}>
          {label ?? "Related analyses"}
        </h2>
        <button type="button" onClick={finish}>
          Return to source
        </button>
      </header>
      <p>
        {displayValue(entry.selection.subject)} · {entry.selection.field} ·{" "}
        {displayValue(entry.selection.period)}
      </p>
      <p>
        {entry.selection.stamp.source} · {entry.selection.stamp.dataset} ·{" "}
        {entry.selection.stamp.revision}
      </p>
      {active ? (
        <>
          <OverlayContainerContext.Provider value={panel.current ?? undefined}>
            <Destination
              entry={native ? independent : entry}
              plan={active}
              tree={tree}
              readContext={readContext}
              close={close}
              renderDestination={renderDestination}
            />
          </OverlayContainerContext.Provider>
          <button type="button" onClick={() => setActive(undefined)}>
            Explore source selection
          </button>
        </>
      ) : (
        <fieldset disabled={waiting}>
          <JourneyMenu
            source={entry.selection}
            transfer={transfer}
            catalog={catalog}
            confirm={confirm}
            cancel={finish}
          />
        </fieldset>
      )}
      {waiting && <p role="status">Checking access…</p>}
      {message && <p role="alert">{message}</p>}
    </dialog>,
    document.getElementById("workarea") ?? document.body,
  );
}
