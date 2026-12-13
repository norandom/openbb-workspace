import { describe, expect, it } from "vitest";
import {
  createSelection,
  inspectSelection,
  reviseSelection,
} from "../../../src/lib/exploration/selection";
import { explorationFixtures } from "./fixtures";

const { dated, handoff } = explorationFixtures;
const opening = {
  revision: handoff.opening.viewRevision,
  rows: dated.rows,
  rowIds: handoff.opening.selectedRowIds,
  bindings: [handoff.inspect],
};

function open(input: Parameters<typeof createSelection>[0] = opening) {
  const view = createSelection(input);
  if (view.status !== "ready") throw new Error(view.reason);
  return view;
}

describe("exploration selection", () => {
  it("resolves copied marks through sorted rows, preserving order and decimal text", () => {
    const view = open({
      ...opening,
      rows: [...opening.rows].reverse(),
      bindings: [structuredClone(handoff.inspect)],
    });
    const inspection = inspectSelection(view, handoff.actions.inspect);
    expect(inspection).toMatchObject({
      status: "ready",
      rows: [dated.rows[1], dated.rows[2]],
      derivation: null,
    });
    expect(view.included).toBe(2);
    expect(view.excluded).toBe(2);
    expect(inspectSelection(view, handoff.actions.lateInspect)).toEqual({
      status: "rejected",
      reason: "stale-revision",
    });
  });

  it("rejects duplicate and unresolved row IDs", () => {
    expect(createSelection({ ...opening, rows: dated.duplicateRows })).toMatchObject({
      status: "rejected",
      reason: "duplicate-row",
    });
    expect(createSelection({ ...opening, rowIds: ["missing"] })).toMatchObject({
      status: "rejected",
      reason: "unresolved-row",
    });
    expect(
      createSelection({ ...opening, rowIds: ["yield:0229", "yield:0229"] }),
    ).toMatchObject({
      status: "rejected",
      reason: "duplicate-row",
    });
  });

  it.each([
    { institution: "Synthetic institution" },
    { frequency: "monthly" },
  ])("rejects a mark with mismatched source metadata %o", (metadata) => {
    const [first, second] = handoff.inspect.refs;
    const attributed = { ...first, ...metadata };
    const view = open({
      ...opening,
      bindings: [{ ...handoff.inspect, refs: [attributed, second] }],
    });
    expect(inspectSelection(view, handoff.actions.inspect)).toEqual({
      status: "rejected",
      reason: "invalid-binding",
    });
  });

  it("blocks incomplete or semantically different bindings", () => {
    const original = handoff.inspect.refs[0];
    for (const field of Object.keys(original) as (keyof typeof original)[]) {
      const wrongRef = { ...original, [field]: "changed" };
      const view = open({
        ...opening,
        bindings: [{ ...handoff.inspect, refs: [wrongRef, handoff.inspect.refs[1]] }],
      });
      expect(inspectSelection(view, handoff.actions.inspect)).toMatchObject({
        status: "rejected",
      });
    }
    for (const refs of [[original, original], []] as const) {
      const view = open({
        ...opening,
        bindings: [
          { ...handoff.inspect, refs: refs as unknown as typeof handoff.inspect.refs },
        ],
      });
      expect(inspectSelection(view, handoff.actions.inspect)).toMatchObject({
        status: "rejected",
      });
    }
  });

  it("rotates the revision after every edit and clears excluded marks", () => {
    const view = open();
    const before = inspectSelection(view, handoff.actions.inspect);
    const next = reviseSelection(
      view,
      { ...opening, rowIds: ["yield:0228", "yield:0304"] },
      before,
    );
    expect(next).toMatchObject({
      status: "ready",
      inspector: null,
      excluded: 2,
      inspectionExcluded: true,
    });
    if (next.status !== "ready") throw new Error(next.reason);
    expect(inspectSelection(next, handoff.actions.inspect)).toMatchObject({
      reason: "stale-revision",
    });
    const reset = reviseSelection(next, opening);
    expect(reset.status).toBe("ready");
    if (reset.status !== "ready") throw new Error(reset.reason);
    expect(new Set([view.revision, next.revision, reset.revision]).size).toBe(3);
  });

  it("reconciles an inspection through sorting and clears it when a source value changes", () => {
    const view = open();
    const before = inspectSelection(view, handoff.actions.inspect);
    const sorted = reviseSelection(
      view,
      {
        ...opening,
        rows: [...opening.rows].reverse(),
        rowIds: [...opening.rowIds].reverse(),
      },
      before,
    );
    expect(sorted).toMatchObject({
      status: "ready",
      inspector: { rows: [dated.rows[1], dated.rows[2]] },
      inspectionExcluded: false,
    });
    if (sorted.status !== "ready") throw new Error(sorted.reason);
    const changed = reviseSelection(
      sorted,
      {
        ...opening,
        rows: [
          dated.rows[0],
          { ...dated.rows[1], amount: "1.84" },
          dated.rows[2],
          dated.rows[3],
        ],
      },
      sorted.inspector ?? undefined,
    );
    expect(changed).toMatchObject({
      status: "ready",
      inspector: null,
      inspectionExcluded: true,
    });
  });

  it("retains the current inspection across consecutive edits and reports its exclusion", () => {
    const view = open();
    const inspected = reviseSelection(
      view,
      opening,
      inspectSelection(view, handoff.actions.inspect),
    );
    if (inspected.status !== "ready") throw new Error(inspected.reason);
    const sorted = reviseSelection(inspected, {
      ...opening,
      rowIds: [...opening.rowIds].reverse(),
    });
    expect(sorted).toMatchObject({
      status: "ready",
      inspector: { rows: [dated.rows[1], dated.rows[2]] },
      inspectionExcluded: false,
    });
    if (sorted.status !== "ready") throw new Error(sorted.reason);
    const filtered = reviseSelection(sorted, {
      ...opening,
      rowIds: ["yield:0228", "yield:0304"],
    });
    expect(filtered).toMatchObject({
      status: "ready",
      inspector: null,
      inspectionExcluded: true,
    });
  });

  it("rejects malformed source amounts and missing source locations", () => {
    for (const invalid of [
      { ...dated.rows[1], amount: "unavailable" },
      { ...dated.rows[1], sourceLink: "" },
    ]) {
      expect(createSelection({ ...opening, rows: [invalid, dated.rows[2]] })).toEqual({
        status: "rejected",
        reason: "invalid-source",
      });
    }
  });

  it("requires the exact method and source rows for a verified derived result", () => {
    const method = { id: "synthetic-method", digest: "synthetic-digest" };
    const binding = { ...handoff.inspect, method };
    const derivation = {
      markId: binding.markId,
      method,
      methodLink: "/docs/method#revision",
      inputs: [dated.rows[1], dated.rows[2]],
      result: "1.845",
      formula: "(a+b)/2",
      substitution: "(1.840+1.850)/2",
      check: "passed" as const,
    };
    const input = { ...opening, bindings: [binding] };
    expect(inspectSelection(open(input), handoff.actions.inspect)).toMatchObject({
      reason: "invalid-method",
    });
    const accepted = open({ ...input, derivations: [derivation] });
    expect(inspectSelection(accepted, handoff.actions.inspect)).toMatchObject({
      status: "ready",
      derivation,
    });
    for (const invalid of [
      { ...derivation, check: "failed" as const },
      { ...derivation, method: { ...method, digest: "changed" } },
      { ...derivation, inputs: [{ ...dated.rows[1], amount: "1.84" }, dated.rows[2]] },
      { ...derivation, inputs: [dated.rows[2], dated.rows[1]] },
    ]) {
      const view = open({ ...input, derivations: [invalid] });
      expect(inspectSelection(view, handoff.actions.inspect)).toEqual({
        status: "rejected",
        reason: "invalid-method",
      });
      expect(view.rows).toHaveLength(2);
    }
  });

  it("snapshots accepted rows and bindings without retaining mutable inputs", () => {
    const rows = structuredClone(opening.rows).map((row) => ({
      ...row,
      amount: String(row.amount),
    }));
    const view = open({ ...opening, rows });
    rows[1].amount = "5000.00";
    expect(inspectSelection(view, handoff.actions.inspect)).toMatchObject({
      rows: [dated.rows[1], dated.rows[2]],
    });
    expect(Object.isFrozen(view.rows[0].ref)).toBe(true);
  });
});
