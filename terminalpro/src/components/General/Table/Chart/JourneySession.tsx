import { useAdmission } from "./JourneyAdmission";
import { JourneySave } from "./JourneySave";
import {
  lazy,
  Suspense,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { OverlayContainerContext } from "~/components/ds/dialogs/Dialog";
import { isNative } from "~/lib/exploration/journey/mappings";
import { createTransfer } from "~/lib/exploration/journey/transfer";
import type { Step } from "~/lib/exploration/journey/types";
import "./journey.css";
import { MonitorFollowContext } from "./MonitorFollowContext";
import { JourneyBranchContext, type BranchSource } from "./JourneyBranch";
import type { JourneyEntry } from "./JourneyEntryContext";
import type { JourneyDestinationProps } from "./JourneyHost";
import { useJourneyLibrary } from "./JourneyLibrary";
import { JourneyLocal } from "./JourneyLocal";
import { JourneyMenu } from "./JourneyMenu";
import { JourneyNavigation, useJourneyLocation } from "./JourneyNavigation";
import { displayValue } from "./JourneyPreview";
import { JourneyWorkspaceContext, useJourneyState } from "./JourneyWorkspace";
import { useExploreAccess } from "./useExploreAccess";

const JourneyFollow = lazy(() =>
  import("./JourneyFollow").then((m) => ({ default: m.JourneyFollow })),
);
const JourneyDestination = lazy(() =>
  import("./JourneyDestination").then((m) => ({
    default: m.JourneyDestination,
  })),
);

type Props = {
  entry: JourneyEntry;
  close: () => void;
  renderDestination?: (props: JourneyDestinationProps) => ReactNode;
};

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

type CompanionProps = Props &
  Pick<JourneyDestinationProps, "readContext"> & { independent: JourneyEntry };
function Companion(props: CompanionProps) {
  const { entry, independent, close, readContext } = props;
  const workspace = useJourneyState(entry);
  const { tree, step, page } = workspace;
  const transfer = useMemo(() => createTransfer(readContext), [readContext]);
  const [menu, choose] = useState<BranchSource>();
  const [minimized, minimize] = useState(false);
  const monitor = useContext(MonitorFollowContext);
  const [following, showFollow] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (minimized) launcher.current?.focus({ preventScroll: true });
  }, [minimized]);
  const panel = useRef<HTMLDialogElement>(null);
  useJourneyLocation(workspace, panel, minimized);
  const source = menu ?? {
    selection: entry.selection,
    view: entry.frame.selection,
  };
  const admission = useAdmission(props, workspace, source, () => choose(undefined));
  const root = step.id === tree.rootId;
  useLayoutEffect(() => {
    if (following || !root || tree.steps.size > 1) return;
    const signal = entry.frame.research.signal;
    if (signal.aborted) {
      close();
      return;
    }
    signal.addEventListener("abort", close);
    return () => signal.removeEventListener("abort", close);
  }, [following, root, tree.steps.size, entry, close]);
  function finish() {
    panel.current?.close();
    close();
    entry.restore();
  }
  function title(s: Step) {
    if (s.id === tree.rootId) return "Source selection";
    const plan = workspace.pages.get(s.id)?.plan;
    const label =
      readContext().catalog.find((d) => d.id === s.destination)?.title ??
      (plan &&
        transfer.discover(plan.source).find((c) => c.destination === s.destination)
          ?.title) ??
      s.destination;
    const subject =
      s.selection.subject.kind === "listing"
        ? s.selection.subject.symbol
        : s.selection.subject.seriesKey;
    const suffix = workspace.pages.get(s.id)?.separateCurrent ? " · Current data" : "";
    return label + " · " + subject + " · " + s.selection.field + suffix;
  }
  function park() {
    if (page) page.revisit = true;
    workspace.park();
    minimize(true);
  }
  function companionArea(editor: ReactNode) {
    return (
      <>
        {following && monitor?.target && createPortal(
          <Suspense fallback={<p role="status">Opening companions…</p>}>
            <JourneyFollow readContext={readContext} />
          </Suspense>,
          monitor.target,
        )}
        {createPortal(editor, document.getElementById("workarea") ?? document.body)}
      </>
    );
  }
  if (minimized)
    return companionArea(
      <button ref={launcher} onClick={() => minimize(false)}>
        Reopen investigation
      </button>,
    );
  const destination = page && {
    entry: independent,
    tree,
    plan: page.plan,
    readContext,
  };
  return companionArea(
    <dialog
      ref={panel}
      className="qopenbb-journey"
      aria-label="Temporary investigation"
      onCancel={(e) => {
        e.preventDefault();
        if (menu) choose(undefined);
        else finish();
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
          if (menu) choose(undefined);
          else finish();
        }
      }}
      onKeyUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <JourneyWorkspaceContext.Provider value={workspace}>
        <JourneyBranchContext.Provider
          value={(current) => {
            workspace.park();
            choose(current);
          }}
        >
          <header>
            <h2 tabIndex={-1}>{root ? "Related analyses" : title(step)}</h2>
            <JourneySave entry={independent} workspace={workspace} readContext={readContext} />
            <button onClick={park}>Minimize</button>
            {monitor && entry.selection.subject.kind === "listing" && (
              <button
                onClick={() => {
                  showFollow(true);
                  park();
                }}
              >
                Monitor companions
              </button>
            )}
            <button onClick={finish}>Return to source</button>
          </header>
          <JourneyNavigation
            workspace={workspace}
            title={title}
            change={() => choose(undefined)}
          />
          <p>
            {displayValue(step.selection.subject)} · {step.selection.field} ·{" "}
            {displayValue(step.selection.period)}
          </p>
          <p>
            {step.stamp.source} · {step.stamp.dataset} · {step.stamp.revision}
          </p>
          {root || menu ? (
            <fieldset disabled={admission.waiting}>
              <JourneyMenu
                key={step.id}
                initial={menu?.choice}
                source={source.selection}
                transfer={transfer}
                catalog={readContext().catalog}
                confirm={admission.confirm}
                cancel={menu ? () => choose(undefined) : finish}
              />
            </fieldset>
          ) : (
            destination && (
              <OverlayContainerContext.Provider value={panel.current ?? undefined}>
                <Suspense fallback={<p role="status">Opening widget…</p>}>
                  {isNative(destination.plan.destination) ? (
                    props.renderDestination ? (
                      props.renderDestination(destination)
                    ) : (
                      <JourneyDestination key={step.id} {...destination} />
                    )
                  ) : (
                    <JourneyLocal key={step.id} {...destination} />
                  )}
                </Suspense>
              </OverlayContainerContext.Provider>
            )
          )}
          {admission.waiting && <p role="status">Checking access…</p>}
          {admission.message && <p role="alert">{admission.message}</p>}
        </JourneyBranchContext.Provider>
      </JourneyWorkspaceContext.Provider>
    </dialog>,
  );
}
