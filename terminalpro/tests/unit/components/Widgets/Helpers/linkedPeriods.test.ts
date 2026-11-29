import { expect, it } from "vitest";
import type { ParamDef, WidgetT } from "~/components/types";
import { limitPeriodMenu, linkedPeriods } from "~/components/Widgets/Helpers/linkedPeriods";

const menu = (values: string[]): ParamDef => ({
  type: "text", paramName: "period", options: values.map((value) => ({ label: value, value })),
});
const member = (period: ParamDef, group: string) => ({ params: [period], paramGroups: { period: group } }) as WidgetT;

it("offers only shared statement frequencies and preserves standalone periods", () => {
  const income = menu(["q1", "annual", "quarter"]);
  const members = [member(income, "issuer"), member(menu(["annual", "quarter"]), "issuer"), member(menu(["q1"]), "separate")];
  const options = limitPeriodMenu([income], linkedPeriods(members, "issuer"))[0].options;
  expect(options?.map((option) => option.value)).toEqual(["annual", "quarter"]);
  expect(limitPeriodMenu([income], linkedPeriods(members, "separate"))).toEqual([income]);
});
