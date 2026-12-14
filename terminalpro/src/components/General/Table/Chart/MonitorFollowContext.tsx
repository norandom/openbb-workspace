import { createContext, useContext, useLayoutEffect, useMemo } from "react";
import { captureView, type Capture } from "~/lib/exploration/journey/capture";
import type { FollowEvent, Selection } from "~/lib/exploration/journey/types";
import type { RecipeSource } from "~/lib/exploration/recipe";
import type { ExploreFrame } from "./ExploreEntry";

export type FollowOpening = FollowEvent & {
  selection: Selection;
  frame: ExploreFrame;
};
function createMonitorFollow(groupId: string) {
  let generation = 0;
  let current: FollowOpening | undefined;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());
  return {
    groupId,
    target: null as HTMLDivElement | null,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read: () => current,
    publish(capture: Capture, frame: ExploreFrame) {
      const listing = capture.selection.subject;
      const selection = captureView(frame.selection, capture);
      if (
        listing.kind !== "listing" ||
        !selection ||
        frame.research.signal.aborted
      )
        return;
      const event = {
        groupId,
        generation: ++generation,
        listing,
        selection: capture.selection,
        frame: { ...frame, selection },
      };
      current = event;
      notify();
      const clear = () => {
        if (current !== event) return;
        current = undefined;
        notify();
      };
      frame.research.signal.addEventListener("abort", clear);
      return () => {
        frame.research.signal.removeEventListener("abort", clear);
        clear();
      };
    },
  };
}
export const MonitorFollowContext = createContext<ReturnType<
  typeof createMonitorFollow
> | null>(null);
export function useMonitorFollow(id: string) {
  return useMemo(() => createMonitorFollow(id), [id]);
}
export function usePublishMonitorRow(
  capture: Capture | undefined,
  frame: ExploreFrame,
  source: RecipeSource,
) {
  const monitor = useContext(MonitorFollowContext);
  const subject = capture?.selection.subject;
  const enabled =
    source.widget === "qopenbb_market_monitor" &&
    capture?.selection.origin === "watchlist-row" &&
    subject?.kind === "listing" &&
    source.instrument === subject.listingId;
  // Monitor paints can recreate equivalent capture objects. Publish only a changed identity or source grant.
  const key = monitor && enabled ? JSON.stringify(capture) : "";
  useLayoutEffect(() => {
    if (key && capture) return monitor?.publish(capture, frame);
  }, [monitor, key, frame.research, frame.selection]);
}
export function MonitorFollowTarget() {
  const monitor = useContext(MonitorFollowContext);
  return (
    <div
      ref={(node) => {
        if (monitor) monitor.target = node;
      }}
    />
  );
}
