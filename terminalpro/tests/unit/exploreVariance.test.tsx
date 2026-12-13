import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { releaseIdentity } from "~/components/Widgets/EventsDocuments/releaseIdentity";
import { useVariance } from "~/lib/eventsDocuments/useVariance";
import { projection } from "./fixtures/specialistCallers";

const create = vi.hoisted(() => vi.fn(() => ({ evaluateSnapshot: vi.fn() })));
vi.mock("~/lib/modeling/evaluationClient", () => ({ createEvaluationClient: create }));
afterEach(() => {
  cleanup();
  create.mockClear();
});
it("withholds the automatic single-release variance and conclusion when the estimate is not dated", () => {
  const p = projection();
  const { result } = renderHook(() =>
    useVariance(
      p,
      "owner",
      (row) => !!releaseIdentity(p, p.symbol, row.ordinal)?.estimateEligible,
    ),
  );
  expect(result.current.report.phase).toBe("unavailable");
  expect(result.current.report.reason).toContain("pre-publication");
  expect(create).not.toHaveBeenCalled();
});
