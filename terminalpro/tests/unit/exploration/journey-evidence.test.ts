import { describe, expect, it } from "vitest";
import {
  classifyEvidence,
  compareEvidence,
  verifyEvidence,
  type EvidenceResponse,
} from "~/lib/exploration/journey/evidence";
import {
  createSelection,
  type ObservationRef,
} from "~/lib/exploration/selection";

const ref: ObservationRef = {
  source: "fred",
  dataset: "series",
  instrument: "DFII10",
  field: "value",
  period: "2025-01-03",
  basis: "level",
  unit: "percent",
  currency: null,
  scale: "1",
  revision: "v1",
  rowId: "a",
  frequency: "daily",
};
const expected = {
  source: ref.source,
  dataset: ref.dataset,
  instrument: ref.instrument,
  cutoff: null,
};
const access = { allowed: true, revision: "grant", currentAllowed: true };
function result(rows = [ref], revision = "v1") {
  const view = createSelection({
    revision: "display",
    rowIds: rows.map((r) => r.rowId),
    rows: rows.map((r) => ({ ref: r, amount: "1.5", sourceLink: "#source" })),
    bindings: [
      { markId: "point", refs: [rows[0], ...rows.slice(1)], method: null },
    ],
  });
  if (view.status !== "ready") throw Error(view.reason);
  const periods = rows.map((r) => r.period).sort();
  return {
    status: "ready" as const,
    stamp: {
      ...expected,
      revision,
      rows,
      availableAsOf: null,
      coverage: { start: periods[0], end: periods.at(-1)! },
    },
    view,
    selectionRevision: view.revision,
  };
}

describe("journey evidence", () => {
  it("verifies every contributor independently of the local selection revision", () => {
    const actual = result();
    expect(verifyEvidence(actual.stamp, actual.view).ok).toBe(true);
    expect(classifyEvidence(expected, actual, access).status).toBe("ready");
    for (const bad of [
      { ...actual, selectionRevision: "earlier" },
      { ...actual, stamp: { ...actual.stamp, source: "other" } },
      {
        ...actual,
        stamp: { ...actual.stamp, rows: [{ ...ref, releaseId: "other" }] },
      },
      {
        ...actual,
        view: {
          ...actual.view,
          bindings: [
            {
              ...actual.view.bindings[0],
              refs: [{ ...ref, rowId: "unknown" }],
            },
          ],
        },
      },
    ])
      expect(
        classifyEvidence(expected, bad as EvidenceResponse, access).status,
      ).not.toBe("ready");
  });
  it("requires bound review for replacement, including saved selections", () => {
    const prior = result().stamp;
    const actual = result([{ ...ref, revision: "v2" }], "v2");
    const request = {
      ...expected,
      previous: { stamp: prior, selectionKeys: ["a"] },
    };
    const changed = classifyEvidence(request, actual, access);
    if (changed.status !== "changed") throw Error(changed.status);
    expect(changed.review.before.revision).toBe("v1");
    expect(changed.review.after.revision).toBe("v2");
    expect(
      classifyEvidence(request, actual, access, changed.review),
    ).toMatchObject({ status: "ready", mode: "replacement" });
    expect(
      classifyEvidence(
        request,
        result([{ ...ref, revision: "v3" }], "v3"),
        access,
        changed.review,
      ).status,
    ).toBe("changed");
    expect(
      classifyEvidence(
        request,
        actual,
        { ...access, revision: "new" },
        changed.review,
      ).status,
    ).toBe("changed");
    expect(
      classifyEvidence(
        {
          ...expected,
          previous: {
            stamp: { ...prior, revision: null },
            selectionKeys: ["a"],
          },
        },
        result(),
        access,
      ).status,
    ).toBe("changed");
    expect(
      classifyEvidence(
        { ...expected, previous: { stamp: prior, selectionKeys: ["b"] } },
        result(),
        access,
      ).status,
    ).toBe("changed");
  });
  it("withholds unproven historical evidence until consent to a separate current view", () => {
    const request = { ...expected, cutoff: "2025-01-05T00:00:00Z" };
    const actual = result();
    const withheld = classifyEvidence(request, actual, access);
    if (withheld.status !== "cutoff" || !withheld.review) throw Error();
    expect(
      classifyEvidence(request, actual, access, withheld.review),
    ).toMatchObject({
      status: "ready",
      mode: "separate-current",
      stamp: { cutoff: null },
    });
    expect(
      classifyEvidence(
        request,
        actual,
        { ...access, currentAllowed: false },
        withheld.review,
      ),
    ).toMatchObject({ status: "cutoff", review: null });
    const stamp = {
      ...actual.stamp,
      cutoff: request.cutoff,
      availableAsOf: "2025-01-04T22:00:00Z",
    };
    expect(
      classifyEvidence(request, { ...actual, stamp }, access),
    ).toMatchObject({ status: "ready", mode: "historical" });
    const late = {
      ...actual,
      stamp: { ...stamp, availableAsOf: "2025-01-05T01:00:00Z" },
    };
    const unavailable = classifyEvidence(request, late, access);
    if (unavailable.status !== "cutoff" || !unavailable.review) throw Error();
    expect(classifyEvidence(request, late, access, unavailable.review)).toEqual(
      { status: "request-current" },
    );
  });
  it("classifies failures without exposing protected evidence or permitting an unauthorized retry", () => {
    expect(
      classifyEvidence(expected, result(), { ...access, allowed: false }),
    ).toEqual({ status: "denied", retry: false });
    for (const recoverable of [true, false]) {
      const response = { status: "temporary" as const, recoverable };
      expect(classifyEvidence(expected, response, access)).toEqual({
        status: "temporary",
        retry: recoverable,
      });
      expect(
        classifyEvidence(expected, response, { ...access, allowed: false }),
      ).toEqual({ status: "denied", retry: false });
    }
    expect(
      classifyEvidence(expected, { status: "missing", cause: "empty" }, access),
    ).toEqual({ status: "missing", cause: "empty", retry: false });
  });
  it("aligns authorized series on exact dates and discloses contributor identities and incompatible units", () => {
    const left = classifyEvidence(expected, result(), access);
    const right = classifyEvidence(
      { ...expected, instrument: "PCE" },
      result([
        {
          ...ref,
          instrument: "PCE",
          unit: "index",
          rowId: "b",
          period: "2025-01-04",
        },
      ]),
      access,
    );
    if (left.status !== "ready" || right.status !== "ready") throw Error();
    expect(compareEvidence(left, right)).toMatchObject({
      status: "ready",
      matched: 0,
      leftOnly: 1,
      rightOnly: 1,
      sameScale: false,
      dates: [
        { left: { ref: { rowId: "a" } } },
        { right: { ref: { rowId: "b" } } },
      ],
    });
  });
});

it("retains the checked transformation, exact input rows and verified method for each plotted value", () => {
  const actual = result([ref, { ...ref, period: "2025-01-04", rowId: "b" }]);
  const method = { id: "sum", digest: "sum-v1" };
  const proof = {
    markId: "point",
    method,
    methodLink: "#sum",
    inputs: actual.view.rows,
    result: "3.0",
    formula: "a + b",
    substitution: "1.5 + 1.5",
    check: "passed" as const,
  };
  const view = createSelection({
    revision: actual.selectionRevision,
    rows: actual.view.rows,
    rowIds: ["a", "b"],
    bindings: [{ ...actual.view.bindings[0], method }],
    derivations: [proof],
  });
  if (view.status !== "ready") throw Error(view.reason);
  const ready = classifyEvidence(expected, { ...actual, view }, access);
  if (ready.status !== "ready") throw Error(ready.status);
  expect(
    ready.view.inspect({
      kind: "inspect",
      revision: view.revision,
      markId: "point",
    }),
  ).toMatchObject({
    rows: actual.view.rows,
    derivation: proof,
  });
  const tampered = {
    ...view,
    rows: view.rows.map((row) => ({ ...row, amount: "99" })),
  };
  expect(
    classifyEvidence(expected, { ...actual, view: tampered }, access).status,
  ).toBe("invalid");
});

it("requires review for changed coverage and upstream identity even with matching saved row IDs", () => {
  const original = result();
  const request = {
    ...expected,
    previous: { stamp: original.stamp, selectionKeys: ["a"] },
  };
  const wider = {
    ...original,
    stamp: {
      ...original.stamp,
      coverage: { ...original.stamp.coverage, start: "2025-01-01" },
    },
  };
  expect(classifyEvidence(request, wider, access).status).toBe("changed");
  const alternate = result([{ ...ref, source: "alternate" }]);
  const response = {
    ...alternate,
    stamp: { ...alternate.stamp, source: "alternate" },
  };
  expect(classifyEvidence(request, response, access)).toMatchObject({
    status: "changed",
    review: { before: { source: "fred" }, after: { source: "alternate" } },
  });
  expect(classifyEvidence(expected, response, access).status).toBe(
    "incompatible",
  );
});

it("compares offset-equivalent instants and availability at the full stated fractional precision", () => {
  const cutoff = "2025-01-05T00:00:00.123456789Z";
  const request = { ...expected, cutoff };
  const actual = result();
  const classify = (receiptCutoff: string, availableAsOf: string) =>
    classifyEvidence(
      request,
      {
        ...actual,
        stamp: { ...actual.stamp, cutoff: receiptCutoff, availableAsOf },
      },
      access,
    ).status;
  expect(
    classify(
      "2025-01-05T01:00:00.123456789+01:00",
      "2025-01-04T19:00:00.123456789-05:00",
    ),
  ).toBe("ready");
  expect(classify(cutoff, "2025-01-05T00:00:00.123456790Z")).toBe("cutoff");
  expect(classify("2025-01-05T00:00:00.123456790Z", cutoff)).toBe("cutoff");
  for (const invalid of [
    "2025-02-29T00:00:00Z",
    "2025-01-05T00:00:00+00:60",
    "2025-01-05T00:00:00.1234567890Z",
    "2025-01-05T24:00:00Z",
    "2025-01-05T00:00:00",
  ]) {
    expect(classify(cutoff, invalid)).toBe("cutoff");
  }
});

function transformed(formula: string, value = "3") {
  const actual = result([ref, { ...ref, period: "2025-01-04", rowId: "b" }]);
  const method = { id: "method", digest: "edition" };
  const proof = {
    markId: "point",
    method,
    methodLink: "#method",
    inputs: actual.view.rows,
    result: value,
    formula,
    substitution: "1.5 + 1.5",
    check: "passed" as const,
  };
  const view = createSelection({
    revision: actual.selectionRevision,
    rows: actual.view.rows,
    rowIds: ["a", "b"],
    bindings: [{ ...actual.view.bindings[0], method }],
    derivations: [proof],
  });
  if (view.status !== "ready") throw Error(view.reason);
  return { ...actual, view };
}

it("requires fresh consent after a verified derivation changes", () => {
  const first = transformed("sum(a,b)");
  const request = {
    ...expected,
    previous: {
      stamp: { ...first.stamp, revision: "old" },
      selectionKeys: ["a", "b"],
    },
  };
  const changed = classifyEvidence(request, first, access);
  if (changed.status !== "changed") throw Error(changed.status);
  expect(
    classifyEvidence(
      request,
      transformed("sum(a,b)", "6"),
      access,
      changed.review,
    ).status,
  ).toBe("changed");
  expect(
    classifyEvidence(request, transformed("a + b"), access, changed.review)
      .status,
  ).toBe("changed");
});

it("withholds comparisons that cannot preserve a transformed value and its lineage", () => {
  const left = classifyEvidence(expected, transformed("sum(a,b)"), access);
  const right = classifyEvidence(
    { ...expected, instrument: "PCE" },
    result([{ ...ref, instrument: "PCE", rowId: "c" }]),
    access,
  );
  if (left.status !== "ready" || right.status !== "ready") throw Error();
  expect(compareEvidence(left, right).status).toBe("unavailable");
});
