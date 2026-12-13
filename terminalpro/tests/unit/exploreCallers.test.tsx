import { describe, expect, it } from "vitest";
import { peerOrigin } from "~/components/Widgets/CompanyResearch/peerOrigin";
import {
  historicalAnnual,
  liveAnnual,
} from "~/components/Widgets/EquityAnalysis/annualEvidence";
import { releaseIdentity } from "~/components/Widgets/EventsDocuments/releaseIdentity";
import {
  archive,
  day,
  digest,
  group,
  line,
  live,
  liveLine,
  projection,
  source,
} from "./fixtures/specialistCallers";

describe("specialist caller evidence", () => {
  it("binds signed historical amounts and report pages before display scaling", () => {
    const result = historicalAnnual(archive, line, "/review.json");
    expect(result?.rows.map((r) => [r.amount, r.ref.period, r.ref.scale])).toEqual([
      ["-2", day, "1000000"],
      ["-3", day, "1000000"],
    ]);
    expect(result?.rows[1].sourceLink).toBe(
      "https://www.microsoft.com/report.pdf#page=45",
    );
    expect(
      historicalAnnual({ ...archive, periodEnds: [] }, line, "/review.json"),
    ).toBeUndefined();
  });
  it("retains live decimal text, rejects unidentified source editions", () => {
    expect(liveAnnual(live, liveLine, digest)?.rows[0].amount).toBe("-2.0100");
    expect(liveAnnual(live, liveLine, "")).toBeUndefined();
  });
  it("rejects unresolved peer origins and foreign receipts", () => {
    expect(peerOrigin(undefined, null)).toBeUndefined();
    expect(releaseIdentity(undefined, "MSFT", 0)).toBeUndefined();
  });
});

it("retains the original dashboard company independently of peer order", () => {
  expect(peerOrigin([group], source)).toEqual({
    symbol: "AAPL",
    sourceKey: source.sourceKey,
  });
  expect(peerOrigin([group, { ...group, value: "MSFT" }], source)).toBeUndefined();
  expect(peerOrigin([{ ...group, value: "" }], source)).toBeUndefined();
});

it("qualifies an estimate only against its identified release publication", () => {
  const timely = projection("2024-07-20T12:59:59Z");
  const actual = releaseIdentity(timely, "MSFT", 0);
  expect(actual).toMatchObject({
    estimateEligible: true,
    sourceLink: "https://example.test/release",
  });
  expect(actual?.targetId).toBe(releaseIdentity(timely, "MSFT", 0)?.targetId);
  expect(releaseIdentity(projection(), "MSFT", 0)?.estimateEligible).toBe(false);
  expect(
    releaseIdentity(projection("2024-07-20T13:00:01Z"), "MSFT", 0)?.estimateEligible,
  ).toBe(false);
  expect(releaseIdentity(timely, "META", 0)).toBeUndefined();
  expect(releaseIdentity(timely, "MSFT", 1)).toBeUndefined();
});
