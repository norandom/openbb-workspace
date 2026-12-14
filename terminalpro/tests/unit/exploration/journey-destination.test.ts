import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { mark } from "../../../../../../verification/market-monitor/tests/journey-contracts/examples";
import { installedCatalog } from "~/lib/exploration/journey/catalog";
import { income, price, news, ratios, fred } from "~/lib/exploration/journey/mappings";
import { createTransfer } from "~/lib/exploration/journey/transfer";
import {
  checkedBinding,
  readDestination,
} from "~/components/General/Table/Chart/journeyAcquisition";

const widgets = JSON.parse(readFileSync("../../../contracts/widgets.json", "utf8"));
const source = {
  url: "https://desk.test/data",
  id: "installed",
  name: "Installed",
  widgets,
  endpointHeaders: null,
};
const context = {
  catalog: installedCatalog(source, () => ({ available: true, discoverable: true })),
  accessRevision: "grant",
  localAccess: {},
};
function prepare(id: string) {
  const opening =
    id === fred
      ? {
          ...mark,
          field: "DFII10",
          subject: {
            kind: "series" as const,
            seriesKey: "DFII10",
            institution: "Federal Reserve",
            dataset: "FRED",
          },
        }
      : mark;
  const transfer = createTransfer(() => context);
  const choice = transfer.discover(opening).find((c) => c.destination === id)!;
  const preview = transfer.preview(opening, choice, {});
  if (!preview.ok) throw Error(preview.reason);
  const result = transfer.confirm(preview.value);
  if (!result.ok) throw Error(result.reason);
  return { plan: result.value, opening, context, source };
}
it.each([
  price,
  income,
  ratios,
  fred,
  news,
])("scopes %s to the installed source and accepted inputs", (id) => {
  const args = prepare(id);
  const bound = checkedBinding(args);
  expect(bound?.widget.endpoint?.url).toBe(source.url + widgets[id].endpoint);
  expect(bound?.params.symbol).toBe(id === fred ? "DFII10" : "MSFT");
  expect(bound?.widget.exportable).toBe(false);
  expect(
    checkedBinding({
      ...args,
      opening: {
        ...args.opening,
        stamp: { ...args.opening.stamp, revision: "changed" },
      },
    }),
  ).toBeUndefined();
  expect(
    checkedBinding({ ...args, context: { ...context, accessRevision: "revoked" } }),
  ).toBeUndefined();
});
it("withholds late responses and blocks changed defaults before transport", async () => {
  const args = prepare(income);
  const changed = structuredClone(source);
  changed.widgets[income].params.find(
    (p: { paramName: string }) => p.paramName === "period",
  ).value = "quarter";
  expect(checkedBinding({ ...args, source: changed })).toBeUndefined();
  let active = true;
  const read = () => (active ? checkedBinding(args) : undefined);
  const transport = vi.fn(async () => {
    active = false;
    return new Response(null, { status: 204 });
  });
  expect(
    (await readDestination(args.plan, read, new AbortController().signal, transport))
      .status,
  ).toBe("changed");
  expect(transport).toHaveBeenCalledTimes(1);
  await readDestination(args.plan, read, new AbortController().signal, transport);
  expect(transport).toHaveBeenCalledTimes(1);
});
it("requires a separate current-data choice for a historical acquisition", async () => {
  const args = prepare(price);
  const transport = vi.fn(async () => new Response(null, { status: 204 }));
  const historical = {
    ...args.plan,
    inputs: { ...args.plan.inputs, cutoff: "2025-01-01" },
  };
  const binding = { ...checkedBinding(args)!, plan: historical };
  expect(
    await readDestination(
      historical,
      () => binding,
      new AbortController().signal,
      transport,
    ),
  ).toEqual({ status: "cutoff" });
  expect(transport).not.toHaveBeenCalled();
});
it("invalidates disabled widgets, renderer schema drift, and a conflicting connector query", () => {
  const args = prepare(income);
  for (const mutate of [
    (s: typeof source) => {
      s.widgets[income].disabled = true;
    },
    (s: typeof source) => {
      s.widgets[income].data.table.columnsDefs[0].cellDataType = "number";
    },
    (s: typeof source) => {
      Object.assign(s, {
        endpointHeaders: [{ location: "query", key: "symbol", value: "AAPL" }],
      });
    },
  ]) {
    const changed = structuredClone(source);
    mutate(changed);
    expect(checkedBinding({ ...args, source: changed })).toBeUndefined();
  }
});
it.each([
  ["throttling", 400, true, "temporary"],
  ["timeout", 400, true, "temporary"],
  ["invalid_response", 502, false, "invalid"],
  ["invalid_parameters", 422, false, "invalid"],
  ["upstream", 400, false, "invalid"],
  ["internal_error", 500, false, "invalid"],
  ["entitlement", 502, false, "denied"],
  ["authentication", 502, false, "denied"],
] as const)("honors the installed financial failure %s", async (code, status, retryable, outcome) => {
  const args = prepare(income);
  const transport = async () =>
    Response.json({ code, provider: "fmp", retryable }, { status });
  expect(
    await readDestination(
      args.plan,
      () => checkedBinding(args),
      new AbortController().signal,
      transport,
    ),
  ).toEqual({ status: outcome });
});
it("binds whole table rendering and rejects active renderers during discovery", () => {
  const args = prepare(income);
  for (const patch of [
    { showAll: false },
    { formatterFn: "normalizedPercent" },
    { transpose: true },
  ]) {
    const changed = structuredClone(source);
    Object.assign(changed.widgets[income].data.table, patch);
    expect(checkedBinding({ ...args, source: changed })).toBeUndefined();
  }
  const changed = structuredClone(source);
  changed.widgets[income].data.table.columnsDefs[0].renderFn = "cellOnClick";
  const catalog = installedCatalog(changed, () => ({
    available: true,
    discoverable: true,
  }));
  expect(
    createTransfer(() => ({ ...context, catalog }))
      .discover(args.opening)
      .find((c) => c.destination === income)?.unavailableReason,
  ).toBeTruthy();
});
