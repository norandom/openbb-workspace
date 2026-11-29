import type { ParamDef, WidgetT } from "~/components/types";

export function linkedPeriods(widgets: WidgetT[], groupId: string | undefined) {
  if (!groupId) return;
  const members = widgets.filter((widget) => widget.paramGroups?.period === groupId);
  if (members.length < 2) return;
  const sets = members.flatMap((widget) => {
    const period = widget.params?.find((param) => param.paramName === "period");
    if (period?.type !== "text" || !period.options?.length) return [];
    return [new Set(period.options.flatMap(({ value }) => typeof value === "string" ? [value] : []))];
  });
  if (sets.length < 2) return;
  return new Set([...sets[0]].filter((value) => sets.every((set) => set.has(value))));
}

export function limitPeriodMenu(params: ParamDef[], allowed?: ReadonlySet<string>) {
  if (!allowed) return params;
  return params.map((param) =>
    param.paramName === "period" && param.type === "text" && param.options
      ? { ...param, options: param.options.filter((option) => typeof option.value === "string" && allowed.has(option.value)) }
      : param,
  );
}
