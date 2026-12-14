import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useWidgetContext } from "~/components/Widget.context";
import { createPersonal } from "~/lib/exploration/personal";
import type { InvestigationRecipe } from "~/lib/exploration/recipe";
import {
  captureChart,
  type EditorCapture,
  recipeFields,
} from "~/lib/exploration/recipeFields";
import type { ResearchAccess } from "~/lib/exploration/research";
import type { SelectionView } from "~/lib/exploration/selection";
import { getStateKey } from "../communityState";
import { useAgGridContext } from "../hooks/useTableContext";

export type PersonalSettings = Pick<InvestigationRecipe, "origin" | "source"> & {
  research: ResearchAccess;
  initial?: EditorCapture;
};
export const PersonalContext = createContext<PersonalSettings | undefined>(undefined);

export function useCapture() {
  const { getWidget } = useWidgetContext();
  const { gridRef } = useAgGridContext();
  return (): EditorCapture => {
    const widget = getWidget?.();
    const storage = widget?.storage;
    const partition = storage?.[getStateKey(widget)];
    const model = partition?.chartModel ?? storage?.chartModel;
    const family = model?.chartType;
    const columns = (partition?.[family]?.cellRange ?? model?.cellRange)?.columns;
    const api = gridRef.current?.api;
    if (!api || api.isDestroyed() || !family || !Array.isArray(columns))
      throw new Error("Wait for the current editor settings.");
    return { family, columns, filters: api.getFilterModel() };
  };
}

function useRequestLifetime(scope: ResearchAccess | undefined) {
  const current = useRef<AbortController | null>(null);
  useEffect(() => {
    const request = new AbortController();
    current.current = request;
    const abort = () => request.abort();
    scope?.signal.addEventListener("abort", abort);
    if (scope?.signal.aborted) abort();
    return () => {
      scope?.signal.removeEventListener("abort", abort);
      abort();
    };
  }, [scope?.signal]);
  return current;
}

export function SavePersonal({ selection }: { selection: SelectionView }) {
  const personal = useContext(PersonalContext);
  const capture = useCapture();
  const lifetime = useRequestLifetime(personal?.research);
  const busy = useRef(false);
  const pending = useRef<{ recipe: string; id: string; widgetId: string }>();
  const [message, report] = useState("");
  const [id, saved] = useState("");
  const [saving, setSaving] = useState(false);
  if (!personal) return null;
  async function save() {
    const signal = lifetime.current?.signal;
    if (!signal || !personal || busy.current || signal.aborted) return;
    busy.current = true;
    setSaving(true);
    report("");
    saved("");
    try {
      const current = capture();
      const { ids, coverage } = await recipeFields(selection);
      if (
        (await personal.research.authorize(
          "dated-evidence",
          selection.rows,
          signal,
        )) !== true
      )
        throw new Error("Permission denied for the current source.");
      signal.throwIfAborted();
      const recipe = {
        version: 1 as const,
        origin: personal.origin,
        source: personal.source,
        chart: captureChart(current, ids),
        coverage,
      };
      const identity = JSON.stringify(recipe);
      if (pending.current?.recipe !== identity)
        pending.current = {
          recipe: identity,
          id: crypto.randomUUID(),
          widgetId: crypto.randomUUID(),
        };
      const result = await createPersonal({ ...pending.current, recipe, signal });
      if (!signal.aborted) {
        saved(result);
        pending.current = undefined;
      }
    } catch (error) {
      if (!signal.aborted)
        report(
          error instanceof Error && !("isAxiosError" in error)
            ? error.message
            : "Could not save this investigation. Try again.",
        );
    } finally {
      busy.current = false;
      if (!signal.aborted) setSaving(false);
    }
  }
  return (
    <>
      <button type="button" disabled={saving} onClick={save}>
        Save as personal copy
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
