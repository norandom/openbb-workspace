import {
  type ContextType,
  forwardRef,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { useComposeRefs } from "~/hooks/useRefHooks";
import { inspectedExport } from "~/lib/exploration/exportRows";
import type { SourceRow } from "~/lib/exploration/selection";
import type { ApplicationChartReady } from "./application/applicationChartSessionTypes";
import { ExploreControls } from "./ExploreControls";
import { ExportButton, PlotExportContext } from "./ExploreExport";
import { ExploreLinkContext } from "./ExploreLinks";
import { ExploreSources } from "./ExploreSources";
import {
  EChartsHost,
  type EChartsHostHandle,
  type EChartsHostProps,
} from "./echarts/EChartsHost";
import { withExploreNavigator } from "./echarts/navigatorCommand";
import { comparisonOptions } from "./exploreComparisonOptions";
import { exploreKeyboardPlan } from "./exploreKeyboardPlan";
import { bindExploreOptions, projectExploreMarks } from "./exploreMarks";

interface Props extends EChartsHostProps {
  ready?: ApplicationChartReady;
  family: string;
}

export const ExploreChartHost = forwardRef<EChartsHostHandle, Props>(
  function ExploreChartHost({ ready, family, ...props }, ref) {
    const links = useContext(ExploreLinkContext);
    if (!links) return <EChartsHost {...props} ref={ref} />;
    return (
      <BoundChartHost
        {...props}
        ready={ready}
        family={family}
        links={links}
        ref={ref}
      />
    );
  },
);

function comparisonLabel(series: [SourceRow, SourceRow], side: 0 | 1) {
  const ref = series[side].ref;
  const other = series[1 - side].ref;
  if (ref.instrument !== other.instrument) return ref.instrument;
  return ref.source !== other.source ? ref.source : ref.field;
}

function useBoundFrame(
  plan: ReturnType<typeof projectExploreMarks> | undefined,
  inspection: NonNullable<ContextType<typeof ExploreLinkContext>>["inspection"],
  rawOptions: EChartsHostProps["options"],
  ready: ApplicationChartReady | undefined,
) {
  // Selection paint also advances the host's monotonic revision within this mount.
  const sequence = useRef(0);
  return useMemo(() => {
    const revision = ++sequence.current;
    const marks = plan?.marks;
    if (!marks || !plan.bySeries) return { revision, options: {} };
    const selected = new Set(inspection?.rows.map((row) => row.ref.rowId));
    const ids = new Map<string, string>();
    const options = bindExploreOptions(
      ready && "comparison" in plan && plan.comparison
        ? comparisonOptions(rawOptions, ready, plan.comparison)
        : rawOptions,
      plan.bySeries,
      (markId) => {
        const id = JSON.stringify([marks.revision, markId]);
        ids.set(id, markId);
        return id;
      },
      selected,
    );
    return {
      revision,
      options: withExploreNavigator(options),
      ids,
      keyboard: exploreKeyboardPlan(ready, options, plan.bySeries, marks),
    };
  }, [plan, inspection, rawOptions, ready]);
}

const BoundChartHost = forwardRef<
  EChartsHostHandle,
  Props & {
    links: NonNullable<ContextType<typeof ExploreLinkContext>>;
  }
>(function BoundChartHost({ ready, family, links, ...props }, ref) {
  const exportPlotted = useContext(PlotExportContext);
  const inspection = exportPlotted?.useInspection ? links.inspection : null;
  const view = links.view;
  const plan = useMemo(
    () => ready && projectExploreMarks(ready, family, view),
    [ready, family, view],
  );
  const active = useRef(plan);
  const reconcile = links.reconcile;
  useLayoutEffect(() => {
    active.current = plan;
    if (plan) reconcile(view, plan.marks);
    return () => {
      active.current = undefined;
    };
  }, [plan, view, reconcile]);
  const host = useRef<EChartsHostHandle>(null);
  const combined = useComposeRefs(ref, host);
  const frame = useBoundFrame(plan, links.inspection, props.options, ready);
  return (
    <div className="explore-plot">
      <ExploreControls host={host} enabled={Boolean(plan?.marks?.bindings.length)} />
      {exportPlotted && plan?.marks?.bindings.length ? (
        <ExportButton
          key={JSON.stringify([
            plan.marks.revision,
            links.inspection?.binding.markId,
            links.filters,
          ])}
          label={
            inspection ? "Export inspected observations" : "Export plotted observations"
          }
          current={() =>
            !exportPlotted.signal.aborted &&
            (exportPlotted.current?.() ?? true) &&
            active.current === plan &&
            links.isCurrent()
          }
          prepare={(signal) => {
            const marks = plan.marks!;
            const selected = inspection
              ? inspectedExport(
                  marks,
                  links.inspectedAs === "mark" ? marks : view,
                  inspection,
                )
              : marks;
            return exportPlotted.run(selected, JSON.parse(links.filters), signal);
          }}
        />
      ) : null}
      {plan && "comparison" in plan && plan.comparison && (
        <section aria-label="Series alignment">
          {plan.comparison.frequency
            ? `Exact-date alignment · ${plan.comparison.frequency}`
            : "Same earnings release"}{" "}
          · {plan.comparison.matched} matched ·{" "}
          {comparisonLabel(plan.comparison.series, 0)} only {plan.comparison.leftOnly} ·{" "}
          {comparisonLabel(plan.comparison.series, 1)} only {plan.comparison.rightOnly}.
          Original values. No forward fill or rebasing.
        </section>
      )}
      {plan?.marks && <ExploreSources bindings={plan.marks.bindings} />}
      <section aria-label="Chart viewport" tabIndex={-1} className="explore-viewport">
        <EChartsHost
          {...props}
          options={frame.options}
          revision={frame.revision}
          keyboardNavigation={frame.keyboard}
          ref={combined}
          projectLegendSelection={undefined}
          projectNavigationWindow={undefined}
          projectPointer={undefined}
          hierarchyHover={undefined}
          legendPagination={undefined}
          onDatumSelect={(id) => {
            const markId = frame.ids?.get(id);
            const marks = plan?.marks;
            if (!markId || !marks || active.current !== plan) return;
            const inspected = marks.inspect({
              kind: "inspect",
              revision: marks.revision,
              markId,
            });
            if (inspected.status === "ready")
              links.selectMark(view, inspected, plan.label);
          }}
        />
        {plan && "reason" in plan && plan.reason && (
          <p
            role="status"
            className="absolute inset-0 flex items-center justify-center p-4"
          >
            {plan.reason}
          </p>
        )}
      </section>
    </div>
  );
});
