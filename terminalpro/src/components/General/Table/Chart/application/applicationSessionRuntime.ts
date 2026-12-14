import cloneDeep from "lodash/cloneDeep";
import isEqual from "lodash.isequal";
import { isFunnelFamily } from "../compatibility/funnelContracts";
import type {
  ChartModel,
  ChartStorageOutput,
  RuntimeOptions,
} from "../compatibility/legacyTypes";
import { isCartesianFamily, isHorizontalCartesianFamily } from "../echarts/cartesianTypes";
import { selectOptionBaseline } from "../compatibility/optionState";
import { isHierarchyChartFamily, isOrdinaryCapture } from "./applicationSessionGuards";
import {
  sessionBaseline,
  sessionRange,
  sessionSetup,
} from "./applicationSessionSelection";
import type {
  ApplicationSessionContext,
  ApplicationSessionInputs,
  ApplicationSessionLocal,
  ApplicationSessionState,
} from "./applicationSessionTypes";
import {
  readAxisSettings,
  resetAxisSettings,
  restoreAxisSettings,
} from "./axisPersistence";
import { initializeComboSession } from "./comboSessionAssignments";
import { rebuildComboAxes } from "./comboSessionLifecycle";
import { type ApplicationChartFamily, isComboChartFamily } from "./comboSessionTypes";
import { selectHierarchySetup } from "./hierarchySetupSelection";
import { observationSnapshotPolicy } from "./histogramCapture";
import { isPieChartFamily } from "./pieSessionTypes";
import { isRadarChartFamily } from "./radarSessionProjection";
import { isRadialChartFamily } from "./radialSessionProjection";
import { isRangeChartFamily } from "./rangeSessionTypes";
import { sankeySetupKey, storedSankeySetup } from "./sankeySelection";
import { advanceSessionStamp } from "./sessionState";
import { DEFAULT_SETUP_CATEGORY } from "./setupTypes";

export const sessionAssignmentKey = (
  storage: ChartStorageOutput,
  address: ApplicationSessionInputs["address"],
) => {
  const partition = storage[address.stateKey] as RuntimeOptions | undefined;
  const model = (partition?.chartModel ?? storage.chartModel) as ChartModel | undefined;
  return JSON.stringify([
    model?.seriesChartTypes ?? null,
    model ? Object.hasOwn(model, "seriesGroupType") : false,
    model?.seriesGroupType,
  ]);
};
export const sessionDataKey = <F extends ApplicationChartFamily>(
  input: ApplicationSessionInputs<F>,
) =>
  JSON.stringify([
    input.dataRevision,
    input.range,
    input.categoryColumnId,
    input.columns,
    input.rangePolicy,
    input.initialAxes,
  ]);
export const sessionAppearanceKey = <F extends ApplicationChartFamily>(
  input: ApplicationSessionInputs<F>,
) =>
  JSON.stringify([
    input.theme,
    input.generated,
    input.precision,
    input.hierarchyThemePalette,
    input.heatmapThemePaint,
    input.funnelThemePaint,
  ]);
export const sessionActionKey = (storage: ChartStorageOutput) =>
  JSON.stringify([
    Boolean(storage.chartNavigatorEnabled),
    Boolean(storage.chartMiniChartEnabled),
    Boolean(storage.chartBarFillEnabled),
  ]);
export function nextSessionStamp(
  stamp: ApplicationSessionState["local"]["stamp"],
  change: "data" | "render",
) {
  const result = advanceSessionStamp(stamp, change);
  if (result.status !== "ready") throw new Error("Invalid session revision");
  return result.stamp;
}
export function initialApplicationSession<F extends ApplicationChartFamily>(
  storage: ChartStorageOutput,
  inputs: ApplicationSessionInputs<F>,
  generation: number,
): ApplicationSessionState {
  const partition = storage[inputs.address.stateKey] as RuntimeOptions | undefined;
  const selected = selectOptionBaseline({
    kind: "initialize",
    stateAddress: inputs.address.stateAddress,
    initialChartType: inputs.family,
    partitionModel: partition?.chartModel,
    rootModel: storage.chartModel,
    rootOptions: storage.chartOptions,
  });
  const local = {
    stamp: {
      address: inputs.address,
      generation,
      dataRevision: 0,
      renderRevision: 1,
    },
    baseline: selected.valid
      ? {
          ...selected.value,
          model: isHierarchyChartFamily(inputs.family)
            ? { ...selected.value.model, chartType: selected.value.chartType }
            : selected.value.model,
        }
      : {
          stateAddress: inputs.address.stateAddress,
          chartType: inputs.family,
          model: {},
          options: {},
        },
    range: cloneDeep(inputs.range),
    axes: cloneDeep(inputs.initialAxes),
    manualRotations: { category: undefined, number: undefined },
    sankeySetup: cloneDeep(storedSankeySetup(storage, inputs.address)),
  };
  const context = {
    inputs,
    local,
  };
  let range = local.range;
  let error = selected.valid ? undefined : selected.error;
  try {
    if (
      !(
        isRadialChartFamily(inputs.family) ||
        isRadarChartFamily(inputs.family) ||
        inputs.family === "nightingale" ||
        isPieChartFamily(inputs.family) ||
        inputs.family === "boxPlot" ||
        isFunnelFamily(inputs.family) ||
        inputs.family === "heatmap" ||
        inputs.family === "sankey" ||
        isHierarchyChartFamily(inputs.family)
      )
    )
      local.axes = restoreAxisSettings(local.baseline.model, inputs.initialAxes);
    range = sessionRange(storage, context);
  } catch (failure) {
    error = failure instanceof Error ? failure.message : "Invalid chart range";
  }
  let hydrated: ApplicationSessionLocal = { ...local, range };
  if (isComboChartFamily(inputs.family) && error === undefined) {
    const initialized = initializeComboSession({
      ...context,
      inputs: { ...inputs, family: inputs.family },
      local: hydrated,
    });
    if (initialized.status === "ready") hydrated = initialized.value;
    else if (initialized.status === "invalid")
      error = initialized.diagnostics[0].message;
  }
  return {
    sourceFamily: inputs.family,
    assignmentKey: sessionAssignmentKey(storage, inputs.address),
    sankeySetupKey: sankeySetupKey(storage, inputs.address),
    local: hydrated,
    ...(error === undefined ? {} : { error }),
    dataKey: sessionDataKey(inputs),
    appearanceKey: sessionAppearanceKey(inputs),
    actionKey: sessionActionKey(storage),
    appearance: {
      theme: cloneDeep(inputs.theme),
      generated: cloneDeep(inputs.generated),
      precision: inputs.precision,
      hierarchyThemePalette: cloneDeep(inputs.hierarchyThemePalette),
      heatmapThemePaint: cloneDeep(inputs.heatmapThemePaint),
      funnelThemePaint: cloneDeep(inputs.funnelThemePaint),
    },
  };
}
export function contextFor<F extends ApplicationChartFamily>(
  inputs: ApplicationSessionInputs<F>,
  state: ApplicationSessionState,
): ApplicationSessionContext<F> {
  if (isHierarchyChartFamily(inputs.family) || !isOrdinaryCapture(state.capture))
    throw new Error("Chart is waiting for ordinary displayed rows");
  return {
    inputs: { ...inputs, ...state.appearance },
    local: state.local,
    capture: state.capture,
  };
}
export function synchronizeApplicationSession<F extends ApplicationChartFamily>(
  storage: ChartStorageOutput,
  inputs: ApplicationSessionInputs<F>,
  state: ApplicationSessionState,
): ApplicationSessionState {
  if (
    state.assignmentKey !== undefined &&
    state.assignmentKey !== sessionAssignmentKey(storage, inputs.address)
  )
    return {
      ...initialApplicationSession(storage, inputs, state.local.stamp.generation + 1),
      viewport: state.viewport,
    };
  if (state.pendingFamily && inputs.family !== state.pendingFamily) return state;
  if (
    inputs.family !== state.local.baseline.chartType &&
    inputs.family !== state.sourceFamily
  )
    return {
      ...initialApplicationSession(storage, inputs, state.local.stamp.generation + 1),
      viewport: state.viewport,
    };
  const context = {
    inputs,
    local: state.local,
  };
  let baseline = sessionBaseline(storage, context);
  if (
    state.local.baseline.chartType === "customCombo" &&
    baseline.chartType === state.sourceFamily &&
    isComboChartFamily(baseline.chartType)
  )
    baseline = {
      ...baseline,
      chartType: "customCombo",
      model: { ...baseline.model, chartType: "customCombo" },
    };
  const preference =
    isRadialChartFamily(inputs.family) ||
    isRadarChartFamily(inputs.family) ||
    inputs.family === "nightingale" ||
    isPieChartFamily(inputs.family) ||
    inputs.family === "boxPlot" ||
    isFunnelFamily(inputs.family) ||
    inputs.family === "heatmap" ||
    inputs.family === "sankey" ||
    isHierarchyChartFamily(inputs.family)
      ? undefined
      : readAxisSettings(baseline.model);
  const previousPreference =
    isRadialChartFamily(inputs.family) ||
    isRadarChartFamily(inputs.family) ||
    inputs.family === "nightingale" ||
    isPieChartFamily(inputs.family) ||
    inputs.family === "boxPlot" ||
    isFunnelFamily(inputs.family) ||
    inputs.family === "heatmap" ||
    inputs.family === "sankey" ||
    isHierarchyChartFamily(inputs.family)
      ? undefined
      : readAxisSettings(state.local.baseline.model);
  let axes = isEqual(preference, previousPreference)
    ? state.local.axes
    : preference
      ? restoreAxisSettings(baseline.model, state.local.axes)
      : resetAxisSettings(inputs.initialAxes, state.local.axes);
  // The gallery commits against the previous caller. Its successor supplies
  // the physical category and value axes for the selected orientation.
  if (
    state.pendingFamily === inputs.family &&
    isCartesianFamily(inputs.family) &&
    isHorizontalCartesianFamily(state.sourceFamily ?? "") !==
      isHorizontalCartesianFamily(inputs.family)
  )
    axes = cloneDeep(inputs.initialAxes);
  const range = sessionRange(storage, context);
  const before = runtimeSetup(state.local.baseline.model, state.local.range, context);
  const after = runtimeSetup(baseline.model, range, context);
  const dataKey = sessionDataKey(inputs);
  const appearanceKey = sessionAppearanceKey(inputs);
  const actionKey = sessionActionKey(storage);
  if (
    isRangeChartFamily(inputs.family) &&
    state.dataKey !== dataKey &&
    !preference &&
    baseline.model.categoryAxisType == null
  )
    axes = resetAxisSettings(inputs.initialAxes, axes);
  const dataChanged =
    observationSnapshotPolicy(state.sourceFamily ?? "") !==
      observationSnapshotPolicy(inputs.family) ||
    (state.sourceFamily !== inputs.family &&
      !(isRangeChartFamily(state.sourceFamily) && isRangeChartFamily(inputs.family))) ||
    (inputs.family === "sankey" &&
      state.sankeySetupKey !== sankeySetupKey(storage, inputs.address)) ||
    state.dataKey !== dataKey ||
    !isEqual(before, after) ||
    !isEqual(range, state.local.range);
  const optionsChanged =
    !isEqual(baseline, state.local.baseline) ||
    appearanceKey !== state.appearanceKey ||
    actionKey !== state.actionKey ||
    state.error !== undefined;
  const modelChanged = !isEqual(baseline.model, state.local.baseline.model);
  if (!dataChanged && !optionsChanged)
    return state.pendingFamily || state.sourceFamily !== inputs.family
      ? { ...state, pendingFamily: undefined, sourceFamily: inputs.family }
      : state;
  return {
    ...state,
    dataKey,
    sankeySetupKey: sankeySetupKey(storage, inputs.address),
    captureDiagnostics: dataChanged ? undefined : state.captureDiagnostics,
    appearanceKey,
    actionKey,
    error: undefined,
    appearance: {
      theme: cloneDeep(inputs.theme),
      generated: cloneDeep(inputs.generated),
      precision: inputs.precision,
      hierarchyThemePalette: cloneDeep(inputs.hierarchyThemePalette),
      heatmapThemePaint: cloneDeep(inputs.heatmapThemePaint),
      funnelThemePaint: cloneDeep(inputs.funnelThemePaint),
    },
    capture: dataChanged ? undefined : state.capture,
    pendingFamily: undefined,
    sourceFamily: inputs.family,
    local: {
      ...(dataChanged && "categoryId" in after
        ? rebuildComboAxes({ ...state.local, baseline, range }, after.categoryId)
        : state.local),
      axes,
      baseline,
      sankeySetup: cloneDeep(storedSankeySetup(storage, inputs.address)),
      range,
      stamp: nextSessionStamp(state.local.stamp, dataChanged ? "data" : "render"),
      ...(!isHierarchyChartFamily(inputs.family) &&
      !isFunnelFamily(inputs.family) &&
      inputs.family !== "heatmap" &&
      inputs.family !== "sankey" &&
      (dataChanged || modelChanged)
        ? {
            legendEnabled:
              inputs.family === "waterfall"
                ? state.sourceFamily === "waterfall"
                  ? state.local.legendEnabled
                  : undefined
                : after.seriesIds.length > 1,
          }
        : {}),
    },
  };
}

function runtimeSetup<F extends ApplicationChartFamily>(
  model: ChartModel,
  range: ApplicationSessionLocal["range"],
  context: Pick<ApplicationSessionContext<F>, "inputs" | "local">,
) {
  if (context.inputs.family === "sankey") return { seriesIds: [] };
  if (!isHierarchyChartFamily(context.inputs.family))
    return sessionSetup(model, range, context);
  const result = selectHierarchySetup(
    model,
    range,
    context.inputs.columns.filter((column) => column.id !== DEFAULT_SETUP_CATEGORY),
  );
  if (result.status !== "ready") throw Error(result.diagnostics[0].message);
  return result.value;
}
