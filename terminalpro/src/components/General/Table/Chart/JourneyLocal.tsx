import {
  lazy,
  Suspense,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Window } from "~/lib/exploration/journey/types";
import {
  reviseSelection,
  type SelectionView,
  type SourceRow,
} from "~/lib/exploration/selection";
import "./explore.css";
import { ExploreResearchWidget } from "./ExploreResearchWidget";
import { branchSource, useJourneyBranch } from "./JourneyBranch";
import { JourneyEditorContext } from "./JourneyEditor";
import { BranchRowExport, JourneyExport } from "./JourneyExport";
import type { JourneyDestinationProps } from "./JourneyHost";
import { chartSeriesView } from "./journeySeriesData";
import { useJourneyWorkspace } from "./JourneyWorkspace";
const Editor = lazy(() =>
  import("./ExploreTable").then((m) => ({ default: m.ExploreTable })),
);
const Checked = lazy(() =>
  import("./JourneyDestination").then((m) => ({
    default: m.JourneyCheckedLocal,
  })),
);

function EvidenceSelection({
  rows,
  select,
}: {
  rows: readonly SourceRow[];
  select: (rows: readonly SourceRow[]) => ReactNode;
}) {
  const workspace = useJourneyWorkspace()!;
  const keys = workspace.step.snapshot.selectedKeys;
  const [key, choose] = useState(keys.length === 1 ? keys[0] : "");
  const selected = key ? rows.filter((r) => r.ref.rowId === key) : rows;
  useLayoutEffect(() => {
    workspace.capture.current = () => ({
      selectedKeys: selected.map((r) => r.ref.rowId),
    });
    return () => {
      workspace.capture.current = undefined;
    };
  });
  return (
    <>
      <label>
        Evidence observation
        <select value={key} onChange={(event) => choose(event.target.value)}>
          <option value="">All observations</option>
          {rows.map(({ ref }) => (
            <option key={ref.rowId} value={ref.rowId}>
              {ref.instrument} · {ref.field} · {ref.period}
            </option>
          ))}
        </select>
      </label>
      {select(selected)}
    </>
  );
}
export function LocalContent({
  view,
  plan,
}: {
  view: SelectionView;
  plan: Pick<JourneyDestinationProps["plan"], "destination">;
}) {
  const workspace = useJourneyWorkspace()!;
  const next = useJourneyBranch();
  const { step, page } = workspace;
  const receipt = page?.parentReceipt?.view;
  const chartView = useMemo(
    () =>
      plan.destination === "chart-editor"
        ? chartSeriesView(view, receipt, step.snapshot.axes.y)
        : view,
    [plan.destination, view, receipt, step.snapshot.axes.y],
  );
  const window = step.snapshot.window;
  const local = plan.destination;
  const rows = useMemo(
    () =>
      chartView.rows.filter(
        (r) =>
          (!window.start || r.ref.period >= window.start) &&
          (!window.end || r.ref.period <= window.end),
      ),
    [chartView, window.start, window.end],
  );
  const select = (subset: readonly SourceRow[]) => {
    const inspected = view.inspector;
    const completeMark =
      step.selection.origin === "mark" &&
      inspected?.rows.length === subset.length &&
      inspected.rows.every(
        (row, index) => row.ref.rowId === subset[index].ref.rowId,
      );
    const source = branchSource(
      step.selection.subject,
      { ...step.selection.inputs, window },
      view,
      subset,
      page?.nativeOwner,
      completeMark ? inspected : null,
    );
    return (
      source && (
        <>
          {next && <button onClick={() => next(source)}>Add data</button>}
          <BranchRowExport view={source.view} />
        </>
      )
    );
  };
  if (local === "chart-editor")
    return (
      <>
        <fieldset>
          <legend>Chart window</legend>
          {(["start", "end"] as const).map((key) => (
            <label key={key}>
              {key}
              <input
                type="date"
                value={window[key] ?? ""}
                onChange={(e) =>
                  workspace.park({
                    window: { ...window, [key]: e.target.value || null },
                  })
                }
              />
            </label>
          ))}
        </fieldset>
        <JourneyEditor view={chartView} rows={rows} window={window} />
      </>
    );
  if (local === "research-chart" || local === "dated-evidence")
    return (
      <ExploreResearchWidget
        widget={local}
        rows={view.rows}
        cutoff={step.selection.inputs.cutoff ?? "Current data"}
        next={
          local === "dated-evidence"
            ? (rows) => <EvidenceSelection rows={rows} select={select} />
            : select
        }
      />
    );
  return null;
}
function JourneyEditor({
  view,
  rows,
  window,
}: {
  view: SelectionView;
  rows: readonly SourceRow[];
  window: Window;
}) {
  const workspace = useJourneyWorkspace()!;
  const saved = (workspace.page ?? workspace.rootEditor.current).inspection;
  const inspection = saved === undefined ? view.inspector : saved;
  const scoped = useMemo(
    () =>
      reviseSelection(view, {
        rows: view.rows,
        rowIds: rows.map((r) => r.ref.rowId),
        bindings: inspection ? [inspection.binding] : view.bindings,
        derivations: inspection?.derivation ? [inspection.derivation] : [],
      }),
    [view, rows, inspection],
  );
  if (scoped.status !== "ready" || !rows.length)
    return <p role="status">No observations in this window.</p>;
  const restored =
    inspection &&
    scoped.inspect({
      kind: "inspect",
      revision: scoped.revision,
      markId: inspection.binding.markId,
    });
  const source = {
    selection: workspace.step.selection,
    view:
      restored?.status === "ready"
        ? { ...scoped, inspector: restored }
        : scoped,
  };
  return (
    <JourneyEditorContext.Provider value={{ window, source }}>
      <div className="qopenbb-explore">
        <Editor key={JSON.stringify(window)} selection={source.view} />
      </div>
    </JourneyEditorContext.Provider>
  );
}
function OpeningCheck({
  props,
  children,
}: {
  props: JourneyDestinationProps;
  children: ReactNode;
}) {
  const [allowed, setAllowed] = useState<boolean>();
  useLayoutEffect(() => {
    const request = new AbortController();
    const grant = props.entry.frame.research;
    const signal = AbortSignal.any([request.signal, grant.signal]);
    grant
      .authorize(
        props.plan.destination === "research-chart"
          ? "research-chart"
          : "dated-evidence",
        props.entry.frame.selection.rows,
        signal,
      )
      .then(
        (ok) => {
          if (!signal.aborted) setAllowed(ok);
        },
        () => {
          if (!signal.aborted) setAllowed(false);
        },
      );
    return () => request.abort();
  }, [props.entry, props.plan]);
  if (allowed === undefined) return <p role="status">Checking access…</p>;
  return allowed ? (
    <>{children}</>
  ) : (
    <p role="alert">Access to this destination is unavailable.</p>
  );
}
export function JourneyLocal(props: JourneyDestinationProps) {
  const { page, pages } = useJourneyWorkspace()!;
  if (!page?.view) return null;
  const grant = props.readContext();
  if (
    grant.accessRevision !== page.plan.accessRevision ||
    !grant.localAccess[props.plan.destination]?.available
  )
    return <p role="alert">Access to this destination is unavailable.</p>;
  let content: ReactNode = (
    <JourneyExport {...props} view={page.view}>
      <LocalContent plan={props.plan} view={page.view} />
    </JourneyExport>
  );
  if (page.nativeOwner) {
    const owner = pages.get(page.nativeOwner);
    if (!owner?.receipt || !page.parentReceipt)
      return <p role="alert">The source observations are unavailable.</p>;
    content = (
      <Checked
        {...props}
        owner={{ ...owner, receipt: page.parentReceipt }}
        ownerId={page.nativeOwner}
      >
        {content}
      </Checked>
    );
  } else content = <OpeningCheck props={props}>{content}</OpeningCheck>;
  return (
    <Suspense fallback={<p role="status">Opening view…</p>}>{content}</Suspense>
  );
}
