import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { projectExploreTable } from "~/components/General/Table/Chart/exploreProjection";
import type { SpecialistEntry } from "~/components/General/Table/Chart/SpecialistEntry";
import { Earnings } from "~/components/Widgets/EventsDocuments/Earnings";
import { releaseIdentity } from "~/components/Widgets/EventsDocuments/releaseIdentity";
import { evidenceLink, specialistSelection } from "~/lib/exploration/specialist";
import { projection } from "./fixtures/specialistCallers";

const entry = vi.hoisted(() =>
  vi.fn<(p: ComponentProps<typeof SpecialistEntry>) => void>(),
);
vi.mock("~/components/General/Table/Chart/SpecialistEntry", () => ({
  SpecialistEntry: (p: ComponentProps<typeof SpecialistEntry>) => {
    entry(p);
    return <button type="button">Explore</button>;
  },
}));
vi.mock("~/components/General/Table/Chart/echarts/EChartsHost", () => ({
  EChartsHost: ({
    options,
    onDatumSelect,
  }: {
    options: { series: { data: { id: string }[] }[] };
    onDatumSelect?: (id: string) => void;
  }) =>
    options.series[0]?.data.map(({ id }) => (
      <button key={id} type="button" onClick={() => onDatumSelect?.(id)}>
        Chart mark
      </button>
    )),
}));
afterEach(() => {
  cleanup();
  entry.mockClear();
});
function mount(
  vintage?: string,
  unknownPublication = false,
  replay?: ComponentProps<typeof Earnings>["replay"],
  missing?: "currency" | "scale" | "unit",
) {
  const p = projection(vintage);
  if (missing && p.receipt.httpStatus === 200) {
    if (missing === "unit")
      p.receipt.evidence.metadata.value.fields.eps_actual.unit = null;
    else p.rows[0].fields.eps_actual[missing] = null;
  }
  if (unknownPublication && p.receipt.httpStatus === 200) {
    delete p.receipt.evidence.originalRows[0].published_at;
    delete p.receipt.evidence.originalRows[0].release_url;
    p.rows[0].fields.eps_actual.currency = null;
    p.rows[0].fields.eps_actual.scale = null;
  }
  return render(
    <Earnings
      state={p.receipt}
      projection={p}
      symbol="MSFT"
      display={{ eps: "bar", revenue: "point" }}
      onDisplayChange={vi.fn()}
      onRetry={vi.fn()}
      replay={replay}
      identifyRelease={(n) => releaseIdentity(p, "MSFT", n)}
    />,
  );
}
it("binds both eligible marks to exact release rows, timing and document", async () => {
  mount("2024-07-01T10:00:00Z");
  const button = await screen.findByRole("button", { name: "Explore" });
  const [props] = entry.mock.lastCall!;
  expect(specialistSelection(props.rows, props.source)?.status).toBe("ready");
  expect(props.rows.map((r) => r.amount)).toEqual(["-2", "-1.50"]);
  expect(projectExploreTable(props.rows).initialColumns).toHaveLength(3);
  expect(projectExploreTable(props.rows).initialFamily).toBe("groupedColumn");
  expect(props.rows.every((row) => row.ref.frequency === undefined)).toBe(true);
  expect(props.rows[1].ref.basis).toContain("2024-07-01T10:00:00Z");
  expect(screen.getByRole("link", { name: /release document/i })).toHaveAttribute(
    "href",
    "https://example.test/release",
  );
  fireEvent.click(screen.getAllByRole("button", { name: "Chart mark" })[1]);
  expect(screen.getByRole("region", { name: /Estimated EPS source/ })).toHaveFocus();
  expect(button).toBeInTheDocument();
  cleanup();
  mount("2024-07-01T10:00:00Z", false, props.source);
  await screen.findByRole("button", { name: "Explore" });
  expect(entry.mock.lastCall![0].savedTarget).toBe(true);
});
it.each([
  [undefined, true],
  ["2024-07-21T10:00:00Z", false],
] as const)("retains only the actual for ineligible vintage %s", async (vintage, unknown) => {
  mount(vintage, unknown);
  await screen.findByRole("button", { name: "Explore" });
  expect(entry.mock.lastCall![0].rows.map((r) => r.amount)).toEqual(["-2"]);
  if (unknown) {
    const [actual] = entry.mock.lastCall![0].rows;
    expect(actual.ref).toMatchObject({
      currency: null,
      scale: "1",
      basis: expect.stringContaining("provider scale unknown"),
    });
    expect(actual.sourceLink).toBe(evidenceLink(actual.ref));
  }
  expect(screen.getAllByRole("button", { name: "Chart mark" })).toHaveLength(1);
  expect(screen.getByText(/estimate withheld/i)).toBeVisible();
});
it("keeps a different saved release from opening this row", async () => {
  mount();
  await screen.findByRole("button", { name: "Explore" });
  const { source } = entry.mock.lastCall![0];
  cleanup();
  mount(undefined, false, { ...source, field: "eps.2024-06-30.1" });
  await screen.findByRole("button", { name: "Explore" });
  expect(entry.mock.lastCall![0].savedTarget).toBe(false);
});

it.each([
  "currency",
  "scale",
  "unit",
] as const)("keeps both source rows and withholds a release comparison with missing %s", async (missing) => {
  mount("2024-07-01T10:00:00Z", false, undefined, missing);
  await screen.findByRole("button", { name: "Explore" });
  const { rows } = entry.mock.lastCall![0];
  const result = projectExploreTable(rows);
  expect(result.rowData).toHaveLength(2);
  expect(result.initialColumns).toHaveLength(2);
  expect(result.openingNotice).toBeTruthy();
});
