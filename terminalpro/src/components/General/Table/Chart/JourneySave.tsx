import isEqual from "lodash.isequal";
import { useEffect, useRef, useState } from "react";
import {
  encodeJourney,
  journeyRowsDigest,
  journeyNewsDigest,
} from "~/lib/exploration/journey/recipe";
import { isNative } from "~/lib/exploration/journey/mappings";
import { createPersonal } from "~/lib/exploration/personal";
import type { TransferContext } from "~/lib/exploration/journey/transfer";
import type { JourneyEntry } from "./JourneyEntryContext";
import type { JourneyWorkspace } from "./JourneyWorkspace";

export async function savedWorkspace(entry: JourneyEntry, workspace: JourneyWorkspace) {
  const tree = workspace.readTree();
  const holdings = new Map<string, string>();
  const digests = new Map<string, string>();
  for (const step of tree.steps.values()) {
    const page = workspace.pages.get(step.id);
    if (page?.document) {
      digests.set(step.id, await journeyNewsDigest(page.document.documents));
      continue;
    }
    const holding =
      isNative(step.destination) &&
      page?.plan.inputs.cutoff &&
      !page.separateCurrent &&
      !page.receipt &&
      step.parentId;
    if (holding) holdings.set(step.id, holding);
    const view =
      step.id === tree.rootId
        ? entry.frame.selection
        : isNative(step.destination) && !holding
          ? page?.receipt?.view
          : page?.view;
    const index = new Map(view?.rows.map((r) => [r.ref.rowId, r]));
    const rows = step.selection.rows.map((ref) => {
      const current = index.get(ref.rowId);
      if (!current || !isEqual(ref, current.ref))
        throw Error("Open each step to verify its observations before saving.");
      return current;
    });
    digests.set(step.id, await journeyRowsDigest(rows));
  }
  const result = encodeJourney(tree, { ...entry, digests, holdings });
  if (!result.ok)
    throw Error("The investigation exceeds 16 KiB or contains unsupported settings.");
  return result.value;
}

export function JourneySave({
  entry,
  workspace,
  readContext,
}: {
  entry: JourneyEntry;
  workspace: JourneyWorkspace;
  readContext: () => TransferContext;
}) {
  const busy = useRef(false);
  const scope = useRef<AbortController>();
  const pending = useRef<{ identity: string; id: string; widgetId: string }>();
  const [saving, wait] = useState(false);
  const [message, report] = useState("");
  const [id, saved] = useState("");
  useEffect(() => {
    const next = new AbortController();
    scope.current = next;
    return () => next.abort();
  }, []);
  async function save() {
    if (busy.current || !scope.current) return;
    const signal = AbortSignal.any([entry.frame.research.signal, scope.current.signal]);
    busy.current = true;
    wait(true);
    report("");
    saved("");
    try {
      const recipe = await savedWorkspace(entry, workspace);
      const allowed = await entry.frame.research.authorize(
        "dated-evidence",
        entry.frame.selection.rows,
        signal,
      );
      signal.throwIfAborted();
      const grants = readContext();
      if (
        !allowed ||
        !grants.accessRevision ||
        recipe.steps.some((step) => {
          if (step.id === recipe.rootId) return false;
          if (isNative(step.destination))
            return !grants.catalog.some(
              (d) => d.id === step.destination && d.available && d.discoverable,
            );
          const local = step.destination;
          return (
            !(
              local === "chart-editor" ||
              local === "research-chart" ||
              local === "dated-evidence"
            ) || !grants.localAccess[local]?.available
          );
        })
      )
        throw Error("Permission changed. This investigation could not be saved.");
      const identity = JSON.stringify(recipe);
      if (pending.current?.identity !== identity)
        pending.current = {
          identity,
          id: crypto.randomUUID(),
          widgetId: crypto.randomUUID(),
        };
      const result = await createPersonal({ ...pending.current, signal, recipe });
      signal.throwIfAborted();
      saved(result);
      pending.current = undefined;
    } catch (error) {
      if (!signal.aborted)
        report(
          error instanceof Error && !("isAxiosError" in error)
            ? error.message
            : "Could not save this investigation. Try again.",
        );
    } finally {
      busy.current = false;
      if (!signal.aborted) wait(false);
    }
  }
  return (
    <>
      <button disabled={saving} onClick={save}>
        Save personal investigation
      </button>
      {message && <span role="alert">{message}</span>}
      {id && (
        <span role="status">
          Personal copy saved. <a href={`/app/${id}`}>Open personal copy</a>
        </span>
      )}
    </>
  );
}
