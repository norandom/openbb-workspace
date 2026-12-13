import {
  type CompanyRequestContext,
  isSingleSymbol,
} from "~/components/General/Table/NavBar/companySelection.contract";
import type { Group } from "~/components/types";

export function peerOrigin(
  groups: readonly Group[] | undefined,
  source: CompanyRequestContext | null,
) {
  const symbols = groups?.filter(
    (group) => group.type === "param" && group.groupById === "symbol",
  );
  const symbol = symbols?.length === 1 ? symbols[0].value : undefined;
  if (!source?.sourceKey || typeof symbol !== "string" || !isSingleSymbol(symbol))
    return;
  return { symbol, sourceKey: source.sourceKey };
}
