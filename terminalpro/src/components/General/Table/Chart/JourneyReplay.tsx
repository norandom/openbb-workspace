import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { subscribeStoryAccess } from "~/lib/eventsDocuments/access";
import { journeyRowsDigest } from "~/lib/exploration/journey/recipe";
import type { SavedStep, SavedTree } from "~/lib/exploration/journey/types";
import "./journey.css";
import { LocalContent } from "./JourneyLocal";
import { JourneyNavigation, useJourneyLocation } from "./JourneyNavigation";
import { replayAccess } from "./journeyReplayAccess";
import {
  selectedEvidence,
  sourceEvidence,
  unavailable,
  type ReplayEvidence,
} from "./journeyReplayEvidence";
import { replaySettings } from "./journeyReplaySettings";
import { chartSeriesView } from "./journeySeriesData";
import { JourneyWidget } from "./JourneyWidget";
import { JourneyWorkspaceContext, useJourneyState } from "./JourneyWorkspace";

function local(step: SavedStep) {
  const id = step.destination;
  return id === "chart-editor" ||
    id === "research-chart" ||
    id === "dated-evidence"
    ? id
    : undefined;
}

type Edition = Pick<ReplayEvidence, "revision" | "digest"> & {
  coverage: SavedStep["period"];
};
type Review = { id: string; edition: Edition; before: Edition };
type Outcome = {
  withheld?: boolean;
  current?: ReplayEvidence;
  review?: Review;
  error?: string;
};
export async function acquireReplay(
  recipe: SavedTree,
  step: SavedStep,
  accepted: ReadonlyMap<string, Edition>,
  scope: AbortController,
  receipts = new Map<string, ReplayEvidence>(),
): Promise<Outcome> {
  const path = [step];
  while (local(path[0]) || path[0].evidenceFrom) {
    const parent = recipe.steps.find((s) => s.id === path[0].parentId);
    if (!parent) throw unavailable();
    path.unshift(parent);
  }
  let current: ReplayEvidence | undefined;
  for (const member of path) {
    scope.signal.throwIfAborted();
    if (member.evidenceFrom) {
      const access = replayAccess(recipe, member.destination);
      if (
        member.id !== step.id ||
        !current?.view ||
        !access?.context.catalog.some(
          (d) => d.id === member.destination && d.available && d.revision,
        )
      )
        throw unavailable();
      return { withheld: true };
    }
    const reviewed = receipts.get(member.id);
    if (reviewed) current = reviewed;
    else if (local(member)) {
      if (!current?.view) throw unavailable();
      const receipt = current.receipt;
      current = {
        ...(await selectedEvidence(member, current.view, false)),
        receipt,
      };
      if (
        member.destination === "chart-editor" &&
        receipt?.status === "numeric"
      ) {
        const axes =
          replaySettings(member.snapshot, receipt.view)?.axes.y ?? [];
        const chart = chartSeriesView(current.view!, receipt.view, axes);
        if (chart !== current.view)
          current = {
            ...current,
            view: chart,
            digest: await journeyRowsDigest(chart.rows),
          };
      }
    } else current = await sourceEvidence(recipe, member, scope);
    receipts.set(member.id, current);
    const before = accepted.get(member.id) ?? member.stamp;
    const dates =
      current.view?.rows.map((r) => r.ref.period) ??
      (current.receipt?.status === "documents"
        ? current.receipt.documents.items.map((d) => d.date.slice(0, 10))
        : []);
    dates.sort();
    const edition = {
      revision: current.revision,
      digest: current.digest,
      coverage: { start: dates[0] ?? null, end: dates.at(-1) ?? null },
    };
    if (
      before.revision !== edition.revision ||
      before.digest !== edition.digest
    )
      return { review: { id: member.id, before, edition } };
  }
  return { current };
}

function describe(edition: Edition) {
  return `${edition.coverage.start ?? "Unknown"} – ${edition.coverage.end ?? "Unknown"} · ${edition.revision ?? "Unknown revision"} · ${edition.digest.slice(0, 12)}`;
}

function useReplayStep(recipe: SavedTree, step: SavedStep) {
  const [accepted, update] = useState(new Map<string, Edition>());
  const [attempt, retry] = useState(0);
  const scopeKey = useCallback(
    () =>
      JSON.stringify(
        recipe.steps.map((s) => {
          const access = replayAccess(recipe, s.destination);
          return (
            access && [
              access.originAvailable,
              access.context.accessRevision,
              access.source.endpointHeaders,
            ]
          );
        }),
      ),
    [recipe],
  );
  const revision = useSyncExternalStore(subscribeStoryAccess, scopeKey);
  const [result, receive] = useState<{ key: string; value: Outcome }>();
  const sequence = useRef(0);
  const receipts = useRef({
    key: "",
    values: new Map<string, ReplayEvidence>(),
  });
  const key = JSON.stringify([step.id, revision, attempt]);
  useLayoutEffect(() => {
    if (receipts.current.key !== key)
      receipts.current = { key, values: new Map() };
    receive(undefined);
    const scope = new AbortController();
    const generation = ++sequence.current;
    function finish(value: Outcome) {
      if (
        !scope.signal.aborted &&
        generation === sequence.current &&
        scopeKey() === revision
      )
        receive({ key, value });
    }
    void acquireReplay(
      recipe,
      step,
      accepted,
      scope,
      receipts.current.values,
    ).then(finish, () =>
      finish({ error: "This investigation step is unavailable." }),
    );
    return () => scope.abort();
  }, [recipe, step, accepted, key, revision, scopeKey]);
  function review(change: Review) {
    if (scopeKey() !== revision || receipts.current.key !== key) return;
    update((prev) => new Map(prev).set(change.id, change.edition));
  }
  return {
    outcome: result?.key === key ? result.value : undefined,
    review,
    retry: () => retry((n) => n + 1),
  };
}

export default function JourneyReplay({
  recipe,
  close,
}: {
  recipe: SavedTree;
  close: () => void;
}) {
  const workspace = useJourneyState(recipe);
  const { step } = workspace;
  const saved = recipe.steps.find((s) => s.id === step.id)!;
  const { outcome, review, retry } = useReplayStep(recipe, saved);
  const panel = useRef<HTMLDialogElement>(null);
  const verified = outcome?.current;
  const snapshot = verified?.view
    ? replaySettings(step.snapshot, verified.view)
    : step.snapshot;
  const displayed = snapshot
    ? { ...workspace, step: { ...step, snapshot } }
    : workspace;
  useJourneyLocation(displayed, panel, false, verified?.digest);
  const current = snapshot && verified;
  const destination =
    local(saved) ??
    (saved.id === recipe.rootId && saved.snapshot.chart
      ? "chart-editor"
      : undefined);
  const subject =
    saved.subject.kind === "listing"
      ? saved.subject.symbol
      : saved.subject.seriesKey;
  return createPortal(
    <dialog
      className="qopenbb-journey"
      ref={panel}
      aria-label="Personal investigation history"
      onCancel={close}
    >
      <JourneyWorkspaceContext.Provider value={displayed}>
        <header>
          <h2 tabIndex={-1}>Personal investigation</h2>
          <button onClick={close}>Close</button>
        </header>
        <JourneyNavigation
          workspace={workspace}
          title={(s) => {
            let locator = recipe.steps.find(
              (candidate) => candidate.id === s.id,
            );
            while (locator && local(locator)) {
              const parentId = locator.parentId;
              locator = recipe.steps.find(
                (candidate) => candidate.id === parentId,
              );
            }
            const access = locator && replayAccess(recipe, locator.destination);
            return access &&
              !(s.id === step.id && outcome?.error) &&
              (locator?.id !== recipe.rootId || access.originAvailable)
              ? s.destination
              : "Unavailable step";
          }}
          change={() => {}}
        />
        {!snapshot && (
          <p role="alert">
            The saved chart fields are unavailable in this edition.
          </p>
        )}
        {!outcome && <p role="status">Reacquiring observations…</p>}
        {outcome?.withheld && (
          <p>Historical availability is unverified. Values are withheld.</p>
        )}
        {outcome?.error && (
          <>
            <p role="alert">{outcome.error}</p>
            <button onClick={retry}>Retry</button>
          </>
        )}
        {outcome?.review && (
          <section aria-label="Changed observations">
            <p role="alert">
              Source edition or coverage changed. Review the current edition
              before replacing this selection.
            </p>
            <p>
              Saved {describe(outcome.review.before)} · Current{" "}
              {describe(outcome.review.edition)}
            </p>
            <button onClick={() => review(outcome.review!)}>
              Use reviewed observations
            </button>
          </section>
        )}
        {current && (
          <section key={step.id} aria-label="Reacquired investigation step">
            <h3>
              {subject} · {saved.field}
            </h3>
            {destination && current.view ? (
              <LocalContent view={current.view} plan={{ destination }} />
            ) : current.binding && current.receipt ? (
              <JourneyWidget
                binding={current.binding}
                receipt={current.receipt}
              />
            ) : (
              current.view && (
                <LocalContent
                  view={current.view}
                  plan={{ destination: "dated-evidence" }}
                />
              )
            )}
          </section>
        )}
      </JourneyWorkspaceContext.Provider>
    </dialog>,
    document.getElementById("workarea") ?? document.body,
  );
}
