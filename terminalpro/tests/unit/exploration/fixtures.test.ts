import { describe, expect, it } from "vitest";
import { explorationFixtures, validateFixtureRows } from "./fixtures";

describe("shared exploration fixtures", () => {
  const { dated, fiscal, paired, historical, scope, news, handoff } =
    explorationFixtures;

  it("preserves equal-date rows and rejects duplicate identities and the wrong edition", () => {
    expect(dated.rows.map(({ ref }) => ref.period)).toEqual([
      "2024-02-28",
      "2024-02-29",
      "2024-02-29",
      "2024-03-04",
    ]);
    expect(validateFixtureRows(dated.rows, dated.revision)).toBe("ready");
    expect(validateFixtureRows(dated.duplicateRows, dated.revision)).toBe(
      "duplicate-row",
    );
    expect(validateFixtureRows(dated.wrongEditionRows, dated.revision)).toBe(
      "wrong-edition",
    );
    expect(
      dated.rows
        .filter(({ ref }) => ref.period === "2024-02-29")
        .map(({ ref }) => ref.rowId),
    ).toEqual(dated.expectedSelectedRowIds);
  });

  it("retains fiscal semantics and a fixed historical edition", () => {
    expect(fiscal.rows.map(({ ref }) => ref.period)).toEqual([
      "FY2023",
      "FY2024",
      "FY2025",
    ]);
    expect(fiscal.rows.map(({ amount }) => amount)).toEqual([
      "-120.00",
      "28.50",
      "36.00",
    ]);
    expect(fiscal.expectedSelectedRowIds).toEqual(["annual:2023", "annual:2024"]);
    expect(
      historical.rows.every(({ ref }) => ref.revision === historical.revision),
    ).toBe(true);
    expect(historical.liveAcquisition).toBe("explicit-only");
  });

  it("records exact pair identities and independent gaps for the two series", () => {
    const matchedDates = paired.left
      .filter(({ ref }) => paired.right.some((row) => row.ref.period === ref.period))
      .map(({ ref }) => ref.period);
    expect(matchedDates).toEqual(paired.expected.pairs.map(({ period }) => period));
    expect(paired.expected.pairs[0].rowIds).toEqual(["yield:0228", "gold:0228"]);
    expect(paired.expected.leftOnlyDates).toEqual(["2024-02-29"]);
    expect(paired.expected.rightOnlyDates).toEqual(["2024-03-01"]);
    expect(paired.expected.scale).toBe("separate");
  });

  it("records the opening selection and complete return target for the seven Apps", () => {
    expect(Object.keys(handoff.returnTargets)).toHaveLength(7);
    for (const target of Object.values(handoff.returnTargets)) {
      expect(target).toMatchObject({
        app: expect.any(String),
        tab: expect.any(String),
        widget: expect.any(String),
        activeRow: expect.any(String),
        viewport: { start: expect.any(String), end: expect.any(String) },
        scroll: expect.any(Number),
        focusKey: expect.any(String),
      });
      expect(Object.isFrozen(target.viewport)).toBe(true);
    }
    expect(handoff.opening.selectedRowIds).toEqual(dated.expectedSelectedRowIds);
    expect(handoff.inspect.refs.map(({ rowId }) => rowId)).toEqual(
      handoff.opening.selectedRowIds,
    );
    expect(handoff.actions.filter.rowIds).toEqual(handoff.opening.selectedRowIds);
    expect(Object.isFrozen(handoff.opening.selectedRowIds)).toBe(true);
    expect(Object.isFrozen(dated.rows[0].ref)).toBe(true);
  });

  it("separates same-account logins and covers denial and explicit news proxies", () => {
    expect(scope.baseline.subject).toBe(scope.changedLogin.subject);
    expect(scope.baseline.monitorScope).not.toBe(scope.changedLogin.monitorScope);
    expect(scope.expected).toEqual({
      sameLogin: "reuse",
      changedLogin: "acquire",
      missingScope: "uncached",
      changedGrant: "denied",
      changedRevision: "acquire",
    });
    expect(news.listing).toMatchObject({
      widget: "news_company_fmp_obb",
      limits: { days: 31, items: 10 },
    });
    expect(news.macro.withProxy.label).toBe("Related listing");
    expect(news.macro.removedProxy).toBe("unavailable");
    expect(news.denied.expected).toBe("denied");
  });
});
