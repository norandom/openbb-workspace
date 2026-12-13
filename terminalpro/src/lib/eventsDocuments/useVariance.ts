import { useEffect, useState } from "react";
import { createEvaluationClient } from "../modeling/evaluationClient";
import { useAuthStore } from "../state/auth";
import type { CalendarProjection, CalendarRow } from "./calendar";
import { readVarianceRun, type VarianceRun } from "./variance";
import { varianceRequest } from "./varianceRequest";

export type CheckedReport = {
  row?: CalendarRow;
  phase: "idle" | "pending" | "unavailable" | "ready";
  reason?: string;
  run?: VarianceRun;
};

export function useVariance(
  projection: CalendarProjection | undefined,
  owner: string | undefined,
  mayCompare: (row: CalendarRow) => boolean,
) {
  const [selected, select] = useState<CalendarRow>();
  const [attempt, retry] = useState(0);
  const [completed, setCompleted] = useState<CheckedReport>();
  const rows = projection?.rows;
  const row =
    rows?.length === 1
      ? rows[0]
      : selected && rows?.includes(selected)
        ? selected
        : undefined;
  const eligible = !!row && mayCompare(row);
  useEffect(() => {
    if (!row || !projection || !owner || !eligible) return;
    const abort = new AbortController();
    const client = createEvaluationClient(() => {
      const user = useAuthStore.getState().user;
      return user?.uuid === owner ? user.token : undefined;
    });
    setCompleted(undefined);
    async function evaluate() {
      try {
        const sent = varianceRequest(row!, projection!);
        const raw = await client.evaluateSnapshot(sent, abort.signal);
        const run = readVarianceRun(raw, sent, row!, owner!);
        if (!abort.signal.aborted) setCompleted({ row, phase: "ready", run });
      } catch (error) {
        if (!abort.signal.aborted)
          setCompleted({
            row,
            phase: "unavailable",
            reason:
              error instanceof Error && error.name !== "ZodError"
                ? error.message
                : "The model response could not be verified.",
          });
      }
    }
    queueMicrotask(() => {
      if (!abort.signal.aborted) void evaluate();
    });
    return () => abort.abort();
  }, [row, projection, owner, attempt, eligible]);
  let report: CheckedReport = { phase: "idle" };
  if (row && !owner)
    report = {
      row,
      phase: "unavailable",
      reason: "Open an owned dashboard to evaluate this report.",
    };
  else if (row && !eligible)
    report = {
      row,
      phase: "unavailable",
      reason: "A verified pre-publication estimate vintage is required.",
    };
  else if (row) report = completed?.row === row ? completed : { row, phase: "pending" };
  return {
    report,
    select,
    retry: () => {
      setCompleted(undefined);
      retry((n) => n + 1);
    },
  };
}
