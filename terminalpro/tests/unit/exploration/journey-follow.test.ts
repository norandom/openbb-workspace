import { expect, it } from "vitest";
import { createFollowMember } from "~/lib/exploration/journey/follow";
import { mark } from "../../../../../../verification/market-monitor/tests/journey-contracts/examples";

it("keeps the last confirmed receipt when a newer listing is pending at detach", () => {
  const member = createFollowMember<string>();
  const msft = member.begin();
  member.confirm(msft, "MSFT rows");
  const aapl = member.begin();
  expect(msft.signal.aborted).toBe(true);
  expect(member.detach()).toBe("MSFT rows");
  expect(aapl.signal.aborted).toBe(true);
  expect(member.confirm(aapl, "late AAPL")).toBe(false);
  expect(member.detach()).toBe("MSFT rows");
});

it("refuses a late reply even when the provider ignores abort, and disposes receipts", () => {
  const member = createFollowMember<typeof mark>();
  const stale = member.begin();
  const live = member.begin();
  expect(live.generation).toBeGreaterThan(stale.generation);
  expect(member.confirm(stale, mark)).toBe(false);
  expect(member.detach()).toBeUndefined();
  member.dispose();
  expect(member.confirm(live, mark)).toBe(false);
});
