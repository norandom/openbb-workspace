import { createContext } from "react";
import { captureView, type Capture } from "~/lib/exploration/journey/capture";
import type { InvestigationRecipe, RecipeSource } from "~/lib/exploration/recipe";
import type { ExploreFrame } from "./ExploreEntry";

export interface JourneyEntry extends Capture {
  readOpening: () => Capture["selection"] | undefined;
  frame: ExploreFrame;
  source: RecipeSource;
  origin: InvestigationRecipe["origin"];
  trigger: HTMLButtonElement;
  restore: () => void;
}

export const JourneyEntryContext = createContext<
  ((entry: JourneyEntry) => void) | null
>(null);

export function journeyOpening(
  frame: ExploreFrame,
  source: RecipeSource,
  capture: Capture,
) {
  const selection = captureView(frame.selection, capture);
  if (!selection) return;
  if (source.widget !== "qopenbb_market_monitor")
    return { source, frame: { ...frame, selection } };
  const instrument = capture.selection.rows[0]?.instrument;
  if (instrument !== source.instrument && instrument !== source.comparison) return;
  const comparison =
    instrument === source.instrument ? source.comparison : source.instrument;
  const subject = capture.selection.subject;
  const label = subject.kind === "listing" ? subject.symbol : subject.seriesKey;
  // The checked export closure still verifies the original evaluation request.
  return {
    source: { ...source, instrument, comparison },
    frame: {
      ...frame,
      selection,
      title: `Explore ${label}`,
      benchmark: comparison ?? undefined,
    },
  };
}
