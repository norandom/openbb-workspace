import isEqual from "lodash.isequal";
import { Button } from "~/components/ds/atoms/Button";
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
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { OverlayContainerContext } from "~/components/ds/dialogs/Dialog";
import { isNative } from "~/lib/exploration/journey/mappings";
import { createTransfer } from "~/lib/exploration/journey/transfer";
import { useJourneySeries } from "./journeySeries";
import { JourneyHeading, journeyTitle, subjectLabel } from "./JourneyHeading";
import "./journey.css";
import { MonitorFollowContext } from "./MonitorFollowContext";
import { JourneyBranchContext, type BranchSource } from "./JourneyBranch";
import type { JourneyEntry } from "./JourneyEntryContext";
import type { JourneyDestinationProps } from "./JourneyHost";
import { useJourneyLibrary } from "./JourneyLibrary";
import { JourneyExport } from "./JourneyExport";
import { JourneyLocal, LocalContent } from "./JourneyLocal";
import { JourneyMenu } from "./JourneyMenu";
import { JourneyNavigation, useJourneyLocation } from "./JourneyNavigation";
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

function useOpeningAvailable(entry: JourneyEntry, root: boolean) {
  const signal = entry.frame.research.signal;
  const aborted = useSyncExternalStore(
    (listener) => {
      signal.addEventListener("abort", listener);
      return () => signal.removeEventListener("abort", listener);
    },
    () => signal.aborted,
  );
  return !root || (!aborted && isEqual(entry.selection, entry.readOpening()));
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
  const available = useOpeningAvailable(entry, root);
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
    flushSync(close);
    entry.restore();
  }
  const title = journeyTitle(entry, readContext().catalog, workspace);
  const series = useJourneySeries(workspace, readContext, dismissMenu);
  const menuOpener = useRef<HTMLElement>();
  function dismissMenu() {
    choose(undefined);
    requestAnimationFrame(() => {
      const opener = menuOpener.current?.isConnected
        ? menuOpener.current
        : panel.current?.querySelector<HTMLElement>("[data-journey-add]");
      opener?.focus({ preventScroll: true });
    });
  }
  function park() {
    if (page) page.revisit = true;
    workspace.park();
    minimize(true);
  }
  function companionArea(editor: ReactNode) {
    return (
      <>
        {following &&
          monitor?.target &&
          createPortal(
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
      <Button
        size="xs"
        variant="secondary"
        className="qopenbb-journey-launcher"
        ref={launcher}
        onClick={() => minimize(false)}
      >
        Reopen investigation
      </Button>,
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
      open
      className="qopenbb-journey qopenbb-journey-workarea"
      aria-label="Temporary investigation"
      onCancel={(e) => {
        e.preventDefault();
        if (menu) dismissMenu();
        else finish();
      }}
      onKeyDown={(e) => {
        // Workspace owns the appearance shortcut even while the investigation has focus.
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.keyCode === 77)
          return;
        e.stopPropagation();
        if (
          e.key === "Escape" &&
          !(
            e.target instanceof Element &&
            e.target.closest('[role="dialog"], [role="listbox"]')
          )
        ) {
          e.preventDefault();
          if (menu) dismissMenu();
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
            menuOpener.current =
              document.activeElement instanceof HTMLElement
                ? document.activeElement
                : undefined;
            workspace.park();
            choose(current);
          }}
        >
          <JourneyNavigation
            workspace={workspace}
            title={title}
            subject={subjectLabel(entry.selection.subject)}
            change={() => choose(undefined)}
          />
          <JourneyHeading step={step} period={step.selection.period}>
            <JourneySave
              entry={independent}
              workspace={workspace}
              readContext={readContext}
            />
            <Button size="xs" variant="secondary" onClick={park}>
              Minimize
            </Button>
            {monitor && entry.selection.subject.kind === "listing" && (
              <Button
                size="xs"
                variant="secondary"
                onClick={() => {
                  showFollow(true);
                  park();
                }}
              >
                Monitor companions
              </Button>
            )}
            <Button size="xs" variant="secondary" onClick={finish}>
              Return to source
            </Button>
          </JourneyHeading>
          <div hidden={!!menu} className="qopenbb-journey-content">
            <OverlayContainerContext.Provider value={panel.current ?? undefined}>
              <Suspense fallback={<p role="status">Opening widget…</p>}>
                {!available ? (
                  <p role="alert">
                    The source selection changed. Return to the source to explore its
                    current edition.
                  </p>
                ) : root ? (
                  <JourneyExport
                    entry={independent}
                    readContext={readContext}
                    plan={{
                      destination: "chart-editor",
                      accessRevision: readContext().accessRevision,
                    }}
                    view={entry.frame.selection}
                  >
                    <LocalContent
                      plan={{ destination: "chart-editor" }}
                      view={entry.frame.selection}
                    />
                  </JourneyExport>
                ) : (
                  destination &&
                  (isNative(destination.plan.destination) ? (
                    props.renderDestination ? (
                      props.renderDestination(destination)
                    ) : (
                      <JourneyDestination key={step.id} {...destination} />
                    )
                  ) : (
                    <JourneyLocal key={step.id} {...destination} />
                  ))
                )}
              </Suspense>
            </OverlayContainerContext.Provider>
          </div>
          {menu && (
            <fieldset disabled={admission.waiting}>
              <JourneyMenu
                key={step.id}
                initial={menu.choice}
                source={source.selection}
                transfer={transfer}
                catalog={readContext().catalog}
                confirm={admission.confirm}
                cancel={dismissMenu}
                seriesOnly={menu.seriesOnly}
                series={series.choices}
                onSeries={series.add}
              />
            </fieldset>
          )}
          {admission.waiting && <p role="status">Checking access…</p>}
          {admission.message && <p role="alert">{admission.message}</p>}
        </JourneyBranchContext.Provider>
      </JourneyWorkspaceContext.Provider>
    </dialog>,
  );
}
