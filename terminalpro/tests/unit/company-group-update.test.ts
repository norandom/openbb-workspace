import { expect, it } from "vitest";
import type { WidgetT } from "~/components/types";
import type { CompanyContext } from "~/components/General/Table/NavBar/companySelection.contract";
import { applyCompanyGroupSymbol } from "~/lib/companyResearch/companyGroupUpdate";
import type { Item } from "~/lib/state/app";

const sourceKey = '["fmp-source","https://example.test/data"]';
const oldSelection = {
  version: 1, sourceKey, symbol: "AAPL", provider: "fmp", name: "Apple Inc.",
  exchange: null, exchangeShortName: null, currency: null, listingId: null, issuerId: null,
  retrievedAt: null, selectedAt: "2026-10-30T12:00:00Z",
};
const context = { symbol: "AAPL", sourceKey, provider: "fmp" } as CompanyContext;

it("updates an unmounted member and clears only its valid prior listing", () => {
  const member = (id: string, groupId: string, companySelection: unknown) => ({
    id, paramGroups: { symbol: groupId }, storage: {
      params: { symbol: "AAPL", period: "quarter" }, companySelection, showSourceTable: true,
    },
  }) as WidgetT;
  const otherSource = { ...oldSelection, sourceKey: '["old-source","https://other.test/data"]' };
  const widgets = [member("offscreen", "issuer", oldSelection), member("conflict", "issuer", otherSource),
    member("unrelated", "other", oldSelection)];
  const tab = { data: { groups: [{ id: "issuer", groupById: "symbol", type: "param", value: "AAPL" }],
    widgets } } as Item;

  expect(applyCompanyGroupSymbol(tab, context, "issuer", "AAPL")).toBe(tab);
  const updated = applyCompanyGroupSymbol(tab, context, "issuer", "MSFT");
  expect(updated.data.groups[0].value).toBe("MSFT");
  expect(updated.data.widgets[0].storage).toEqual({
    params: { symbol: "MSFT", period: "quarter" }, showSourceTable: true,
  });
  expect(updated.data.widgets[1].storage.companySelection).toBe(otherSource);
  expect(updated.data.widgets[2]).toBe(widgets[2]);
  expect(tab.data.widgets[0].storage.companySelection).toBe(oldSelection);
});
