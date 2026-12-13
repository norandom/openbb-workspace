import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { commoditiesView } from "~/components/Widgets/Monitor/Commodities";
import { project } from "~/components/Widgets/Monitor/display";
import { useInspector } from "~/components/Widgets/Monitor/Inspector";
import { resolveDisplay } from "~/components/Widgets/Monitor/selectionExport";
import {
  requestDigest,
  type Snapshot,
  validatedSnapshot,
} from "~/lib/monitor/contract";
import { end, example, req, start } from "./example";

const frame = vi.hoisted(() => ({ lengths: [] as number[] }));
vi.mock("~/components/General/Table/Chart/echarts/EChartsHost", async () => {
  const { forwardRef } = await import("react");
  return {
    EChartsHost: forwardRef(
      ({ options }: { options: { series: { data: unknown[] }[] } }, _ref) => {
        frame.lengths = options.series.map((s) => s.data.length);
        return null;
      },
    ),
  };
});
function checkedEdges() {
  return frame.lengths.reduce((sum, n) => sum + Math.max(0, n - 1), 0);
}
async function setup(
  edit?: (s: Snapshot) => void,
  amounts = ["74", "73.60"],
  value = "-0.40",
) {
  const s = example("spread", amounts, value, `${amounts[1]} − ${amounts[0]}`);
  const members = ["A", "B", "C"];
  const request = {
    ...req,
    role: "commodities" as const,
    members,
    active: members,
    selected: "C",
  };
  s.request_digest = await requestDigest(request);
  s.capabilities = members.flatMap((instrument) =>
    s.capabilities.map((c) => ({ ...c, instrument })),
  );
  s.observations = [
    s.observations[0],
    s.observations[1],
    { ...s.observations[1], key: "k2" },
  ]
    .map((o, i) => ({
      ...o,
      observed: end,
      session: end,
      field: "settlement",
      unit: "USD/bbl",
      basis: "official",
      candidate: {
        kind: "contract",
        key: members[i],
        identifier: ["CLJ", "CLK", "CLM"][i],
        provider: "p",
        month: `2026-0${4 + i}`,
        expiry: [end, "2026-04-03", "2026-05-04"][i],
        exchange: "NYMEX",
        product: "CL",
        multiplier: "1000",
        specification: "standard",
        settlement: "official",
      },
    }))
    .reverse() as Snapshot["observations"];
  const f = s.findings[0];
  f.mark.scope = "chain";
  f.mark.measure = "spread.B";
  edit?.(s);
  const snapshot = await validatedSnapshot(request, s);
  const projection = project(snapshot, "native", request);
  const input = {
    request,
    snapshot,
    projection,
    inspect: vi.fn(),
    select: vi.fn(),
    change: vi.fn(),
  };
  const view = commoditiesView(input);
  render(view.context);
  return { ...input, view };
}
function clickPair() {
  const region = within(screen.getByRole("region", { name: "Contract chain" }));
  for (const name of [/CLK/, /CLJ/])
    fireEvent.click(region.getByRole("button", { name }));
}
it("orders by expiry, retains the final leg and inspects a checked pair without changing history", async () => {
  const input = await setup();
  const panel = screen.getByRole("region", { name: "Contract chain" });
  expect(panel.textContent).toMatch(/CLJ.*Final.*CLK.*CLM/);
  for (const text of [
    "NYMEX",
    "CL",
    "2026-04",
    "2026-04-03",
    end,
    "official",
    "USD/bbl",
  ])
    expect(panel.textContent).toContain(text);
  clickPair();
  expect(panel.textContent).toMatch(/CLK.*73.60.*CLJ.*74.00.*-0.40 USD\/bbl/);
  const [d] = input.projection.results;
  expect(input.inspect).toHaveBeenCalledWith(d);
  expect(resolveDisplay(d, project(input.snapshot, "native", input.request))).toEqual(
    d,
  );
  expect(input.select).not.toHaveBeenCalled();
  expect(input.change).not.toHaveBeenCalled();
  expect(input.view.heading).toContain("CLM");
});
it("preserves zero and negative prices and signs a positive spread", async () => {
  await setup(undefined, ["-5", "0"], "5");
  clickPair();
  expect(document.body.textContent).toContain("+5.00 USD/bbl");
});
it.each([
  "currency",
  "observed",
  "basis",
  "unit",
  "scale",
  "cadence",
  "product",
  "month",
  "exchange",
  "specification",
  "settlement",
  "multiplier",
])("reports a gap for %s", async (field) => {
  const input = await setup((s) => {
    const o = s.observations[0];
    if (field === "observed") {
      o.session = start;
      o.observed = start;
    } else
      Object.assign(field in o ? o : o.candidate, {
        [field]:
          (
            {
              currency: "EUR",
              month: "2026-05",
              multiplier: "10",
              scale: "2",
            } as Record<string, string>
          )[field] ?? "different",
      });
  });
  const region = within(screen.getByRole("region", { name: "Contract chain" }));
  expect(checkedEdges()).toBe(1);
  clickPair();
  for (const name of [/^CLK/, /^CLM/])
    fireEvent.click(region.getByRole("button", { name }));
  expect(document.body.textContent).toContain(field);
  expect(input.inspect).toHaveBeenLastCalledWith(input.projection.levels[0]);
  expect(document.body.textContent).not.toContain("-0.40");
});
it.each([
  "unsupported",
  "independent",
  "factor",
  "expression",
  "identity",
  "currency",
  "unrelated",
])("rejects a chain with %s evidence", async (issue) => {
  const input = await setup((s) => {
    const f = s.findings[0];
    if (f.status !== "checked") throw Error();
    if (issue === "unsupported")
      s.failures.push({
        scope: "chain",
        instruments: ["A", "B"],
        retryable: false,
        code: "unsupported_feed",
      });
    if (issue === "independent") f.independent = "0";
    if (issue === "factor") f.operands[1].factor = "2";
    if (issue === "expression") f.expression = "bogus";
    if (issue === "identity") s.observations[1].candidate.identifier = "CLJ";
    if (issue === "currency") s.observations[1].currency = "EUR";
    if (issue === "unrelated") f.mark.instrument = "C";
  });
  expect(input.projection.results).toHaveLength(0);
  expect(screen.queryByRole("region", { name: "Contract chain" })).toBeNull();
  if (issue === "currency") expect(document.body.textContent).toContain("currency");
});
it("distinguishes checked pairs sharing a near instrument and settlement date", async () => {
  const input = await setup((s) => {
    const f = structuredClone(s.findings[0]);
    f.operands[1].observation_key = "k2";
    f.mark.measure = "spread.C";
    s.findings.push(f);
  });
  const panel = screen.getByRole("region", { name: "Contract chain" });
  expect(checkedEdges()).toBe(1);
  clickPair();
  for (const name of [/^CLJ/, /^CLM/])
    fireEvent.click(within(panel).getByRole("button", { name }));
  expect(
    input.inspect.mock.calls
      .filter(([d]) => d.finding)
      .map(([d]) => [d.mark.measure, d.sources[1].key]),
  ).toEqual([
    ["spread.B", "k1"],
    ["spread.C", "k2"],
  ]);
});
it("identifies both legs in Verify and withholds an unrelated history download", async () => {
  const { projection, snapshot, request } = await setup();
  function Evidence() {
    const { verifyLabel, verify } = useInspector(
      projection.results[0],
      snapshot,
      request,
      vi.fn(),
    );
    return (
      <>
        <h2>{verifyLabel}</h2>
        {verify}
      </>
    );
  }
  render(<Evidence />);
  expect(screen.getByRole("heading", { name: "CLK − CLJ" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Export selection" })).toBeNull();
  expect(screen.getByText("Contract export unavailable")).toBeVisible();
});
it("keeps an expiry-day close distinct from a final settlement", async () => {
  const input = await setup((s) => {
    const other = s.observations[0];
    if (other.candidate.kind !== "contract") throw Error();
    other.candidate.expiry = end;
    other.field = "close";
  });
  const panel = within(screen.getByRole("region", { name: "Contract chain" }));
  const close = panel.getByRole("button", { name: /^CLM/ });
  expect(close.textContent).toContain(`close ${end}`);
  expect(close.textContent).not.toContain("Final settlement");
  expect(panel.getAllByText("Gap · field").length).toBeGreaterThan(0);
  clickPair();
  expect(input.inspect).toHaveBeenLastCalledWith(input.projection.results[0]);
  fireEvent.click(close);
  fireEvent.click(panel.getByRole("button", { name: /^CLK/ }));
  expect(panel.getByText("Spread withheld · field")).toBeVisible();
  expect(input.inspect).toHaveBeenLastCalledWith(input.projection.levels[1]);
});

it("returns from a checked spread to its near source contract", async () => {
  await setup();
  clickPair();
  const panel = within(screen.getByRole("region", { name: "Contract chain" }));
  expect(panel.getByRole("button", { name: /Deferred − near/ })).toBeVisible();
  fireEvent.click(panel.getByRole("button", { name: "Source table" }));
  expect(panel.getByRole("button", { name: /^CLJ/ })).toHaveFocus();
});
