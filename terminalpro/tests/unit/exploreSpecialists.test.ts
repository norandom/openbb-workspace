import { describe, expect, it } from "vitest";
import { type SpecialistSource, source } from "~/lib/exploration/recipe";
import { evidenceLink, specialistSelection } from "~/lib/exploration/specialist";

const period = "2024-06-30";
const annual: SpecialistSource = {
  widget: "issuer_annual_review",
  symbol: "MSFT",
  field: "net_income",
  edition: "historical",
  start: period,
  end: period,
  cutoff: "2025-02-01",
};
const ref = {
  instrument: "MSFT",
  source: "FMP",
  dataset: "income",
  field: annual.field,
  period,
  basis: "annual",
  unit: "million",
  currency: "USD",
  scale: "1000000",
  revision: "synthetic-v1",
  rowId: "income-1",
};
const row = { ref, amount: "-7.10", sourceLink: evidenceLink(ref) };
describe("Specialist evidence", () => {
  it("binds an exact value and rejects incomplete or ambiguous evidence", () => {
    const view = specialistSelection([row], annual);
    expect(view?.rows).toEqual([row]);
    expect(specialistSelection([row], { ...annual, symbol: "META" })).toBeUndefined();
    expect(
      specialistSelection([{ ...row, ref: { ...ref, scale: "0" } }], annual),
    ).toBeUndefined();
    expect(specialistSelection([row, row], annual)).toBeUndefined();
    for (const field of [
      "instrument",
      "source",
      "dataset",
      "field",
      "period",
      "basis",
      "unit",
      "scale",
      "revision",
      "rowId",
    ]) {
      expect(
        specialistSelection([{ ...row, ref: { ...ref, [field]: "  " } }], annual),
      ).toBeUndefined();
    }
    expect(specialistSelection([{ ...row, amount: "NaN" }], annual)).toBeUndefined();
    expect(
      specialistSelection(
        [{ ...row, sourceLink: "#monitor-evidence/wrong/row" }],
        annual,
      ),
    ).toBeUndefined();
    expect(
      specialistSelection([{ ...row, sourceLink: "javascript:alert(1)" }], annual),
    ).toBeUndefined();
    expect(
      specialistSelection([row], { ...annual, start: "2024-07-01", end: "2024-12-31" }),
    ).toBeUndefined();
  });
  it("allowlists source settings and preserves historical boundaries", () => {
    expect(source.parse(annual)).toEqual(annual);
    for (const extra of [
      { widget: "other" },
      { symbol: "" },
      { field: "https://invalid" },
      { raw: [row] },
      { token: "value" },
      { peers: ["MSFT"] },
      { widget: "qopenbb_gallery_line", edition: "live" },
    ]) {
      expect(source.safeParse({ ...annual, ...extra }).success).toBe(false);
    }
  });
});

import { nativeEdition } from "~/components/General/Table/nativeEdition";
import { nativeGallery, nativeIncome } from "./exploration/nativeFixtures";

it("isolates starter and fixed gallery identities and rejects missing provenance", () => {
  const starter = "equity_fundamental_income_fmp_obb";
  expect(nativeEdition(starter, nativeIncome)?.kind).toBe("income");
  expect(nativeEdition("qopenbb_gallery_line", nativeGallery)?.kind).toBe("gallery");
  for (const [id, item] of [
    [starter, nativeGallery],
    ["qopenbb_gallery_line", nativeIncome],
    [starter, { ...nativeIncome, acquiredAt: null }],
    ["qopenbb_gallery_line", { ...nativeGallery, originalResponse: {} }],
  ] as const) {
    expect(nativeEdition(id, item)).toBeUndefined();
  }
});
