import type { WidgetT } from "~/components/types";
import {
  isSelectionValid,
  type CompanyContext,
} from "~/components/General/Table/NavBar/companySelection.contract";
import type { Item } from "~/lib/state/app";

function replaceLinkedIssuer(widget: WidgetT, context: CompanyContext, groupId: string, symbol: string) {
  if (widget.paramGroups?.symbol !== groupId) return widget;
  const { companySelection, ...storage } = widget.storage ?? {};
  // Clear only the prior listing in this group and connection. Saved conflicts still need review.
  const replaced = isSelectionValid(companySelection, context);
  return {
    ...widget,
    storage: {
      ...storage,
      ...(!replaced && companySelection !== undefined ? { companySelection } : {}),
      params: { ...storage.params, symbol },
    },
  };
}

export function applyCompanyGroupSymbol(tab: Item, context: CompanyContext, groupId: string, symbol: string): Item {
  const data = tab.data;
  const group = data?.groups?.find(entry => entry.id === groupId);
  if (!data?.groups || !data.widgets || group?.type !== "param" ||
      group.groupById !== "symbol" || group.value !== context.symbol)
    throw new Error("The Symbol group changed. Select the company again.");
  if (symbol === context.symbol) return tab;
  return {
    ...tab,
    data: {
      ...data,
      groups: data.groups.map(entry => entry.id === groupId ? { ...group, value: symbol } : entry),
      widgets: data.widgets.map(widget => replaceLinkedIssuer(widget, context, groupId, symbol)),
    },
  };
}
