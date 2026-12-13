import { useEffect, useState, useSyncExternalStore } from "react";
import DraggableCard from "~/components/DraggableCard";
import { useWidgetContext } from "~/components/Widget.context";
import { useCallbackRef } from "~/hooks/useRefHooks";
import {
  storyAccess,
  subscribeStoryAccess,
  validStorySource,
} from "~/lib/eventsDocuments/access";
import {
  createEventsDocumentsController,
  type EventsDocumentsController,
} from "~/lib/eventsDocuments/controller";
import type { Choices } from "~/lib/eventsDocuments/selection";
import { catalogChoices, storyChoices } from "~/lib/eventsDocuments/state";
import { useVariance } from "~/lib/eventsDocuments/useVariance";
import type { SpecialistSource } from "~/lib/exploration/recipe";
import { useAuthStore } from "~/lib/state/auth";
import { type Source, useBackendConnectorStore } from "~/lib/state/backendConnector";
import { SpecialistReplay } from "../EquityAnalysis/SpecialistReplay";
import { Conclusion } from "./Conclusion";
import { Controls } from "./Controls";
import Documents from "./Documents";
import { Earnings } from "./Earnings";
import { releaseIdentity } from "./releaseIdentity";
import "./review.css";

export default function EventsDocumentsStory() {
  const { widget, activeDashboardId, isShared, isPreview } = useWidgetContext();
  const owner = useAuthStore((state) => state.user?.uuid);
  const source = useBackendConnectorStore((state) =>
    widget.sourceId ? state.getApiSourceById(widget.sourceId) : undefined,
  );
  const valid = validStorySource(widget, source);
  return (
    <DraggableCard title="Events and Documents">
      <div className="events-review">
        {valid ? (
          <StoryInstance
            key={JSON.stringify([
              widget.id,
              valid.id,
              owner,
              activeDashboardId,
              isShared,
              isPreview,
            ])}
            source={valid}
            owner={owner}
          />
        ) : (
          <p role="alert">
            The Events and Documents widget declaration or source is unavailable.
          </p>
        )}
      </div>
    </DraggableCard>
  );
}

function StoryInstance({ source, owner }: { source: Source; owner?: string }) {
  const context = useWidgetContext();
  const getContext = useCallbackRef(() => context);
  const defaults = catalogChoices(source);
  const [initial, setInitial] = useState(() => {
    const saved = context.widget.storage?.eventsDocuments;
    return saved === undefined ? defaults : storyChoices(saved);
  });
  const persist = useCallbackRef((choices: Choices) => {
    const { isShared, isPreview, updateWidget } = getContext();
    const access = storyAccess(getContext, owner);
    const encoded = storyChoices(choices);
    if (
      encoded &&
      !isShared &&
      !isPreview &&
      access.hasDashboardAccess() &&
      access.getSource()?.id === source.id &&
      access.hasSourceAccess(source.id)
    ) {
      updateWidget?.(
        (widget) => ({ ...widget, storage: { eventsDocuments: encoded } }),
        true,
      );
    }
  });

  if (!initial)
    return (
      <>
        <p role="alert">The saved Events and Documents choices are invalid.</p>
        {defaults && (
          <button
            type="button"
            className="self-start underline focus-visible:outline"
            onClick={() => {
              persist(defaults);
              setInitial(defaults);
            }}
          >
            Reset to catalog choices
          </button>
        )}
      </>
    );
  return (
    <SpecialistReplay widget="events_documents_story">
      {(replay) => (
        <ActiveStory
          key={JSON.stringify(replay)}
          replay={replay}
          initial={
            replay
              ? {
                  ...initial,
                  symbol: replay.symbol,
                  calendar: { start_date: replay.start, end_date: replay.end },
                }
              : initial
          }
          owner={owner}
          getContext={getContext}
          persist={persist}
        />
      )}
    </SpecialistReplay>
  );
}

type ActiveProps = {
  initial: Choices;
  replay?: SpecialistSource;
  owner?: string;
  getContext: () => ReturnType<typeof useWidgetContext>;
  persist: (choices: Choices) => void;
};

function ActiveStory({ initial, owner, getContext, persist, replay }: ActiveProps) {
  const [controller] = useState(() =>
    createEventsDocumentsController(initial, storyAccess(getContext, owner)),
  );
  useEffect(() => {
    const unsubscribe = subscribeStoryAccess(controller.syncAccess);
    let saved = controller.getSnapshot().controls.choices;
    const stopPersist = controller.subscribe(() => {
      const { choices } = controller.getSnapshot().controls;
      if (saved === choices) return;
      saved = choices;
      if (!replay) persist(choices);
    });
    controller.start();
    return () => {
      stopPersist();
      unsubscribe();
      controller.stop();
    };
  }, [controller, persist, replay]);
  return <StoryViews replay={replay} controller={controller} />;
}

function StoryViews({
  controller,
  replay,
}: {
  controller: EventsDocumentsController;
  replay?: SpecialistSource;
}) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const { controls, calendar, slots, onRetry } = snapshot;
  const { isShared, isPreview } = useWidgetContext();
  const owner = useAuthStore((state) => state.user?.uuid);
  const review = useVariance(
    calendar,
    isShared || isPreview ? undefined : owner,
    (row) =>
      !!releaseIdentity(calendar, controls.choices.symbol, row.ordinal)
        ?.estimateEligible,
  );
  return (
    <>
      <header className="events-review-context">
        <p>
          <b>{controls.choices.symbol}</b> · FMP · Report window{" "}
          {controls.choices.calendar.start_date} to {controls.choices.calendar.end_date}
        </p>
        <h2>Earnings Review</h2>
        <p>Where did reported EPS and revenue beat or miss the FMP estimate?</p>
      </header>
      <Controls {...controls} />
      <Earnings
        replay={replay}
        identifyRelease={(ordinal) =>
          releaseIdentity(calendar, controls.choices.symbol, ordinal)
        }
        state={slots.calendar}
        projection={calendar}
        symbol={controls.choices.symbol}
        review={review}
        display={controls.choices.charts}
        onDisplayChange={controls.onChartDisplayChange}
        onRetry={() => onRetry("calendar")}
      />
      <section aria-label="Corroborate the release" className="events-review-panel">
        <h2 className="events-review-heading">Corroborate the release</h2>
        <p className="events-review-note">
          Read the filing and call for the reported period. News covers the selected
          publication window.
        </p>
        <Documents snapshot={snapshot} />
      </section>
      <Conclusion snapshot={snapshot} report={review.report} />
    </>
  );
}
