import isEqual from "lodash.isequal";
import { useContext, useEffect, useRef, useState } from "react";
import { useWidgetContext } from "~/components/Widget.context";
import { useTabContext } from "~/lib/contexts/TabContext";
import { loadPersonal } from "~/lib/exploration/personal";
import type { InvestigationRecipe, RecipeSource } from "~/lib/exploration/recipe";
import {
  type EditorCapture,
  recipeFields,
  restoreChart,
} from "~/lib/exploration/recipeFields";
import type { ResearchAccess } from "~/lib/exploration/research";
import { usePersonalReplay } from "~/lib/exploration/usePersonalReplay";
import { useAuthStore } from "~/lib/state/auth";
import { JourneyEntryContext, journeyOpening } from "./JourneyEntryContext";
import type { Capture } from "~/lib/exploration/journey/capture";
import { usePublishMonitorRow } from "./MonitorFollowContext";
import { Explore, type ExploreProps } from "./Explore";

export type ExploreFrame = Pick<
  ExploreProps,
  "title" | "selection" | "cutoff" | "benchmark" | "exportPlotted"
> & { research: ResearchAccess };
type Entry = {
  capture?: Capture;
  frame: ExploreFrame;
  source: RecipeSource;
  savedTarget?: boolean;
  captureReturn?: (mode?: "journey") => () => boolean | void;
  label?: string;
};
type Origin = InvestigationRecipe["origin"];

function useOrigin(): Origin {
  const { tabId, currentTab } = useTabContext();
  const { uuid } = useWidgetContext();
  return { dashboard: tabId, tab: currentTab, widget: uuid ?? "" };
}
function useSaved(enabled: boolean) {
  const origin = useOrigin();
  const replay = usePersonalReplay();
  const user = useAuthStore((s) => s.user);
  const target =
    enabled && replay.widget === origin.widget ? replay.personal : undefined;
  const [result, set] = useState<{
    target: string;
    user: typeof user;
    recipe?: InvestigationRecipe;
    error?: string;
  }>();
  const { dashboard, tab, widget } = origin;
  useEffect(() => {
    if (!target || !user?.token) return;
    const scope = new AbortController();
    loadPersonal(target, scope.signal)
      .then((recipe) => {
        if (recipe.version !== 1) return;
        if (!isEqual(recipe.origin, { dashboard, tab, widget }))
          throw new Error("The saved source link has changed.");
        if (!scope.signal.aborted) set({ target, user, recipe });
      })
      .catch((error) => {
        if (!scope.signal.aborted) set({ target, user, error: error.message });
      });
    return () => scope.abort();
  }, [target, user, dashboard, tab, widget]);
  return target && result?.target === target && result.user === user
    ? result
    : undefined;
}

/** Use the saved query only at its matching, currently authorized origin widget. */
export function useReopenSource() {
  return useSaved(true)?.recipe?.source;
}

type Opening = {
  frame: ExploreFrame;
  source: RecipeSource;
  initial?: EditorCapture;
  restore?: () => boolean | void;
};
type Review = {
  opening: Opening;
  saved: InvestigationRecipe;
  current: InvestigationRecipe["coverage"];
};
function Coverage({
  review,
  accept,
  cancel,
}: {
  review: Review;
  accept: () => void;
  cancel: () => void;
}) {
  const { saved, current } = review;
  return (
    <section aria-label="Changed investigation coverage">
      <p>The source edition, requested settings or available coverage changed.</p>
      <p>
        Saved: {saved.coverage.count} observations, {saved.coverage.start} –{" "}
        {saved.coverage.end} · {saved.source.cutoff}
      </p>
      <p>
        Current: {current.count} observations, {current.start} – {current.end} ·{" "}
        {review.opening.source.cutoff}
      </p>
      <button type="button" onClick={accept}>
        Use current coverage
      </button>
      <button type="button" onClick={cancel}>
        Cancel
      </button>
    </section>
  );
}

async function prepare(
  opening: Opening,
  saved: InvestigationRecipe | undefined,
  signal: AbortSignal,
) {
  const { frame, source } = opening;
  if (
    (await frame.research.authorize("dated-evidence", frame.selection.rows, signal)) !==
    true
  )
    throw new Error("Permission denied for the current source.");
  signal.throwIfAborted();
  if (!saved) return { opening };
  if (saved.source.widget !== source.widget)
    throw new Error("The saved source widget is unavailable.");
  const { coverage, ids } = await recipeFields(frame.selection);
  const restored = { ...opening, initial: restoreChart(saved, ids) };
  return {
    opening: restored,
    review:
      !isEqual(source, saved.source) || coverage.digest !== saved.coverage.digest
        ? { opening: restored, saved, current: coverage }
        : undefined,
  };
}

function useEntryOpening(
  frame: ExploreFrame,
  source: RecipeSource,
  captureReturn: Entry["captureReturn"],
  replayId: string | undefined,
) {
  const [opening, open] = useState<Opening>();
  const [review, preview] = useState<Review>();
  const [message, report] = useState("");
  const [waiting, wait] = useState(false);
  const request = useRef<AbortController | null>(null);
  const signal = frame.research.signal;
  const user = useAuthStore((s) => s.user);
  const revision = frame.selection.openingRevision;
  useEffect(() => {
    function clear() {
      request.current?.abort();
      request.current = null;
      open(undefined);
      preview(undefined);
      report("");
      wait(false);
    }
    clear();
    signal.addEventListener("abort", clear);
    return () => {
      signal.removeEventListener("abort", clear);
      request.current?.abort();
    };
  }, [signal, user, revision, replayId]);
  async function begin(
    saved?: InvestigationRecipe,
    journey?: {
      frame: ExploreFrame;
      source: RecipeSource;
      open: (restore?: Opening["restore"]) => void;
    },
  ) {
    if (request.current || signal.aborted || !user?.token) return;
    const controller = new AbortController();
    request.current = controller;
    wait(true);
    report("");
    try {
      const result = await prepare(
        {
          frame: journey?.frame ?? frame,
          source: journey?.source ?? source,
          restore: captureReturn?.(journey ? "journey" : undefined),
        },
        saved,
        controller.signal,
      );
      if (controller.signal.aborted || signal.aborted) return;
      if (journey) journey.open(result.opening.restore);
      else if (result.review) preview(result.review);
      else open(result.opening);
    } catch (error) {
      if (!controller.signal.aborted) report((error as Error).message);
    } finally {
      if (request.current === controller) {
        request.current = null;
        wait(false);
      }
    }
  }
  return { opening, open, review, preview, message, waiting, begin };
}

export function ExploreEntry({
  frame,
  source,
  capture,
  savedTarget = false,
  captureReturn,
  label = "Explore",
}: Entry) {
  usePublishMonitorRow(capture, frame, source);
  const latestCapture = useRef(capture);
  latestCapture.current = capture;
  const launch = useContext(JourneyEntryContext);
  const saved = useSaved(savedTarget);
  const replay = usePersonalReplay();
  const origin = useOrigin();
  const { opening, open, review, preview, message, waiting, begin } = useEntryOpening(
    frame,
    source,
    captureReturn,
    saved?.target,
  );
  const trigger = useRef<HTMLButtonElement>(null);
  const launched = useRef<InvestigationRecipe>();
  const latest = useRef(begin);
  latest.current = begin;
  useEffect(() => {
    if (!saved?.recipe || launched.current === saved.recipe) return;
    launched.current = saved.recipe;
    void latest.current(saved.recipe);
  }, [saved?.recipe]);
  function start() {
    const button = trigger.current;
    if (!launch || !capture || !origin.widget || saved || !button)
      return begin(saved?.recipe);
    const scoped = journeyOpening(frame, source, capture);
    if (!scoped) return;
    return begin(undefined, {
      ...scoped,
      open: (restore) =>
        launch({
          ...capture,
          ...scoped,
          readOpening: () => latestCapture.current?.selection,
          origin,
          trigger: button,
          restore: () => {
            if (!button.isConnected || frame.research.signal.aborted) return;
            if (restore?.() !== true) button.focus({ preventScroll: true });
          },
        }),
    });
  }
  function close() {
    open(undefined);
    preview(undefined);
    if (saved) replay.dismiss();
  }
  const current = (item: Opening | undefined) =>
    item?.frame.research.signal === frame.research.signal &&
    item.frame.selection.openingRevision === frame.selection.openingRevision &&
    !frame.research.signal.aborted;
  return (
    <>
      <button
        type="button"
        className="qopenbb-explore-entry"
        ref={trigger}
        disabled={waiting || frame.research.signal.aborted}
        onClick={start}
      >
        {label}
      </button>
      {(saved?.error || message) && <span role="alert">{saved?.error || message}</span>}
      {review && current(review.opening) && (
        <Coverage
          review={review}
          accept={() => {
            open(review.opening);
            preview(undefined);
          }}
          cancel={close}
        />
      )}
      {opening && current(opening) && (
        <Explore
          {...opening.frame}
          returnFocus={trigger.current}
          onClose={close}
          onReturn={opening.restore}
          personal={{
            origin,
            source: opening.source,
            research: opening.frame.research,
            initial: opening.initial,
          }}
        />
      )}
    </>
  );
}
