import { seriesKey } from "~/lib/exploration/alignment";
import type { TransferContext } from "~/lib/exploration/journey/transfer";
import type { JourneyWorkspace } from "./JourneyWorkspace";
import { compatibleSeries } from "./journeySeriesData";

export type { JourneySeriesChoice } from "./journeySeriesData";

export function useJourneySeries(
  workspace: JourneyWorkspace,
  readContext: () => TransferContext,
  close: () => void,
) {
  const page = workspace.page;
  const receipt = page?.parentReceipt?.view;
  const primary = page?.view;
  const step = workspace.step;
  function allowed() {
    const current = readContext();
    const owner = page?.nativeOwner && workspace.pages.get(page.nativeOwner);
    return (
      !!owner &&
      page?.plan.accessRevision === current.accessRevision &&
      current.catalog.some(
        (d) => d.id === owner.plan.destination && d.available && d.discoverable,
      )
    );
  }
  const groups =
    step.destination === "chart-editor" && receipt && primary && allowed()
      ? compatibleSeries(primary, receipt)
      : new Map<never, never>();
  const axes = step.snapshot.axes;
  const atLimit = axes.y.length >= 2;
  const choices = [...groups.values()]
    .map(({ choice }) =>
      atLimit && !choice.reason
        ? {
            ...choice,
            reason:
              "Two series are already plotted. Remove one in Set Up to add another.",
          }
        : choice,
    )
    .filter((choice) => !axes.y.includes(choice.key));
  function add(key: string) {
    const group = groups.get(key);
    const first = primary?.rows[0];
    if (
      atLimit ||
      !allowed() ||
      !first ||
      !group ||
      group.choice.reason ||
      axes.y.includes(key)
    )
      return;
    const y = [...new Set([seriesKey(first.ref), ...axes.y, key])];
    workspace.park({ axes: { x: axes.x ?? "period", y } });
    close();
  }
  return { choices, add };
}
