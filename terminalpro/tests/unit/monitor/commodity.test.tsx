import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { commoditiesView } from "~/components/Widgets/Monitor/Commodities";
import { project } from "~/components/Widgets/Monitor/display";
import type { Observation } from "~/components/Widgets/Monitor/recompute";
import { end, example, req, start, unknown } from "./example";

function setup(
  selected: string,
  active = ["oil", "dbc", "gas", "gld", "index", "future"],
) {
  const snapshot = example();
  const base = snapshot.observations[1];
  const reference = {
    kind: "reference",
    provider: "p",
    location: "Henry Hub",
    classification: "physical",
    grade: unknown,
    convention: "spot",
  } as const;
  const fund = {
    kind: "listing",
    provider: "p",
    instrument_type: "fund",
    share_class: unknown,
    exchange: "NYSE_ARCA",
    issuer: unknown,
    currency: "USD",
  } as const;
  const candidates: Observation["candidate"][] = [
    {
      ...reference,
      key: "oil",
      identifier: "DCOILWTICO",
      location: "Cushing, Oklahoma",
      grade: "West Texas Intermediate",
      classification: unknown,
      convention: unknown,
    },
    { ...reference, key: "gas", identifier: "DHHNGSP" },
    {
      ...reference,
      key: "index",
      identifier: "Front",
      classification: "provider_selected",
      convention: "continuous",
    },
    { ...fund, key: "dbc", identifier: "DBC", ticker: "DBC", exposure: "futures" },
    { ...fund, key: "gld", identifier: "GLD", ticker: "GLD", exposure: "bullion" },
    {
      kind: "contract",
      key: "future",
      provider: "p",
      identifier: "CLJ26",
      month: "2026-04",
      expiry: "2026-03-20",
      exchange: "NYMEX",
      product: "CL",
      multiplier: "1000",
      settlement: "official",
      specification: "standard",
    },
  ];
  snapshot.observations = candidates.flatMap((candidate) =>
    [end, start].map((observed) => ({
      ...base,
      candidate,
      observed,
      session: observed,
      key: candidate.key + observed,
      institution: "Energy agency",
      field: candidate.kind === "listing" ? "close" : candidate.identifier,
      basis: candidate.kind === "listing" ? "splits_only" : "native",
      amount: observed === end ? "23.50" : "22",
      unit:
        candidate.kind === "listing"
          ? "currency/share"
          : candidate.key === "gas"
            ? "Dollars per Million BTU"
            : "Dollars per Barrel",
    })),
  );
  snapshot.capabilities = candidates.flatMap((c) =>
    snapshot.capabilities.map((cap) => ({ ...cap, instrument: c.key })),
  );
  snapshot.findings = [];
  snapshot.failures = [
    { scope: "chain", instruments: active, code: "unsupported_feed", retryable: false },
  ];
  const request = {
    ...req,
    role: "commodities" as const,
    members: candidates.map((c) => c.key),
    active,
    selected,
  };
  return {
    snapshot,
    request,
    projection: project(snapshot, "native", request),
    change: vi.fn(),
    select: vi.fn(),
    inspect: vi.fn(),
  };
}

it("groups interleaved members and retains original conventions and expiry", () => {
  const { rows } = commoditiesView(setup("gas"));
  expect(rows.map((r) => [r.id, r.group])).toEqual([
    ["gas", "Physical benchmarks"],
    ["dbc", "Listed funds"],
    ["gld", "Listed funds"],
    ["index", "Provider-selected references"],
    ["future", "Dated contracts"],
    ["oil", "Unresolved classification"],
  ]);
  expect(rows[0]).toMatchObject({
    name: expect.stringMatching(/DHHNGSP.*spot/),
    unit: "Dollars per Million BTU (USD)",
    last: "23.50",
    date: end,
  });
  expect(rows[3].name).toMatch(/Front.*continuous/);
  expect(rows[4].name).toMatch(/CLJ26.*2026-03-20.*official/);
});
it("keeps WTI unresolved and links its dated evidence", () => {
  const input = setup("oil");
  render(commoditiesView(input).context);
  for (const value of [
    "Energy agency",
    "Cushing, Oklahoma",
    "West Texas Intermediate",
    "Unresolved classification",
    "unknown",
    "Dollars per Barrel",
    "USD",
    end,
  ])
    expect(document.body.textContent).toContain(value);
  expect(document.body.textContent).not.toContain("spot");
  fireEvent.click(screen.getByRole("button", { name: /23.50/ }));
  expect(input.inspect).toHaveBeenCalledWith(input.projection.levels[0]);
});
it.each([
  ["dbc", "futures"],
  ["gld", "bullion"],
])("separates the %s share price from exposure", (key, exposure) => {
  render(commoditiesView(setup(key)).context);
  expect(document.body.textContent).toMatch(/Share price.*23.50 USD\/share/);
  expect(document.body.textContent).toContain(exposure);
});
it("explains missing chains and opens dated Henry Hub history", () => {
  const input = setup("future");
  render(commoditiesView(input).context);
  expect(document.body.textContent).toContain("unsupported feed");
  fireEvent.click(screen.getByRole("button", { name: /DHHNGSP.*2026-03-03/ }));
  expect(input.change).toHaveBeenCalledWith({
    view: { context: "history", selected: "gas", comparison: null },
  });
});
it("offers only compatible active funds when benchmark history is absent", () => {
  const input = setup("dbc", ["dbc", "gld"]);
  render(commoditiesView(input).context);
  fireEvent.click(screen.getByRole("button", { name: /Compare DBC.*GLD/ }));
  expect(input.change).toHaveBeenCalledWith({
    view: { context: "comparison", selected: "dbc", comparison: "gld" },
  });
});
it("never restores withheld observations from the snapshot", () => {
  const input = setup("gas", ["gas"]);
  const view = commoditiesView({
    ...input,
    projection: { levels: [], results: [], blocked: [] },
  });
  render(view.context);
  expect(view.rows[0].last).toBe("—");
  expect(document.body.textContent).not.toContain("Henry Hub");
  expect(screen.queryByRole("button")).toBeNull();
});

it("excludes cross-currency fund pairs and inactive alternatives", () => {
  const input = setup("gld", ["gld", "dbc"]);
  for (const o of input.snapshot.observations) {
    if (o.candidate.key === "gld" && o.candidate.kind === "listing") {
      o.currency = "EUR";
      o.candidate.currency = "EUR";
    }
  }
  input.projection = project(input.snapshot, "native", input.request);
  render(commoditiesView(input).context);
  expect(screen.queryByRole("button", { name: /Compare|History/ })).toBeNull();
  expect(document.body.textContent).toContain("EUR/share");
});
it("reports insufficient dated contracts even without a chain failure", () => {
  const input = setup("gas", ["gas", "future"]);
  input.snapshot.failures = [];
  render(commoditiesView(input).context);
  expect(document.body.textContent).toContain("Fewer than two dated contracts");
});

it("uses the instrument column for distinguishing evidence when the ID is visible", () => {
  const key = "fred:DHHNGSP";
  const input = setup(key, [key]);
  input.request.members = [key];
  for (const o of input.snapshot.observations)
    if (o.candidate.key === "gas") o.candidate.key = key;
  for (const c of input.snapshot.capabilities)
    if (c.instrument === "gas") c.instrument = key;
  input.projection = project(input.snapshot, "native", input.request);
  expect(commoditiesView(input).rows[0]).toMatchObject({
    id: key,
    name: "Henry Hub · spot",
  });
});
it("keeps the history heading short for missing listings", () => {
  const key = "fmp:NYSE_ARCA:GLD:USD:fund";
  expect(commoditiesView(setup(key, [key])).heading).toBe("History · GLD");
});

it.each([
  "zero",
  "negative",
  "cadence",
  "basis",
  "negative end",
])("withholds incompatible fund comparison for %s", (issue) => {
  const input = setup("dbc", ["dbc", "gld"]);
  for (const o of input.snapshot.observations) {
    if (o.candidate.key !== "gld") continue;
    if (issue === "cadence") o.cadence = "Weekly";
    if (issue === "negative end" && o.observed === end) o.amount = "-1";
    if (o.observed !== start) continue;
    if (issue === "zero") o.amount = "0";
    if (issue === "negative") o.amount = "-1";
    if (issue === "basis") o.basis = "unadjusted";
  }
  input.projection = project(input.snapshot, "native", input.request);
  render(commoditiesView(input).context);
  expect(screen.queryByRole("button", { name: /Compare/ })).toBeNull();
});
it("keeps history available when two expiries lack checked chain evidence", () => {
  const input = setup("gas", ["gas", "future", "other"]);
  input.snapshot.failures = [];
  const o = input.snapshot.observations.find(
    (row) => row.candidate.kind === "contract",
  );
  if (o?.candidate.kind !== "contract") throw Error();
  input.request.members.push("other");
  input.snapshot.observations.push({
    ...o,
    key: "other",
    candidate: {
      ...o.candidate,
      key: "other",
      identifier: "NGK26",
      product: "NG",
      expiry: "2026-04-20",
    },
  });
  input.snapshot.capabilities.push(
    ...input.snapshot.capabilities
      .filter((c) => c.instrument === "future")
      .map((c) => ({ ...c, instrument: "other" })),
  );
  input.projection = project(input.snapshot, "native", input.request);
  render(commoditiesView(input).context);
  expect(document.body.textContent).toContain("No verified chain");
  expect(screen.getByRole("button", { name: /History.*DHHNGSP/ })).toBeTruthy();
});
