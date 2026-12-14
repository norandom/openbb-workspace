import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { AllCommunityModule, getGridApi, ModuleRegistry } from "ag-grid-community";
import { forwardRef, useEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Explore } from "~/components/General/Table/Chart/Explore";
import { ExportButton } from "~/components/General/Table/Chart/ExploreExport";
import { project, type Scale } from "~/components/Widgets/Monitor/display";
import { historyPoints } from "~/components/Widgets/Monitor/historyOptions";
import { useInspector } from "~/components/Widgets/Monitor/Inspector";
import { monitorPlotExport } from "~/components/Widgets/Monitor/plotExport";
import { monitorOpening } from "~/components/Widgets/Monitor/Tables";
import { reviseSelection } from "~/lib/exploration/selection";
import { pin, requestDigest } from "~/lib/monitor/contract";
import { useAuthStore } from "~/lib/state/auth";
import { example, req, revision } from "./monitor/example";

vi.unmock("ag-grid-community");
vi.unmock("~/components/General/Table/hooks");
ModuleRegistry.registerModules([AllCommunityModule]);
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
};
vi.mock("~/components/General/Table/Chart/echarts/EChartsHost", () => ({
  EChartsHost: forwardRef(
    (
      { onResize }: { onResize?: (size: { width: number; height: number }) => void },
      _ref,
    ) => {
      useEffect(() => onResize?.({ width: 800, height: 500 }), []);
      return null;
    },
  ),
}));
vi.mock("~/components/Widgets/Monitor/guide", () => ({
  verifiedGuide: async () => "checked",
}));

function fixture(scale: Scale) {
  const snapshot = example();
  snapshot.capabilities.push({
    instrument: "A",
    dimension: "redistribution",
    status: "available",
    operations: ["export"],
    evidence_revision: revision,
  });
  const { levels } = project(snapshot, scale, req);
  const reply = {
    ...pin,
    scope: req.scope,
    revision,
    scale,
    status: "exported" as const,
    rows: levels.map((d) => d.exportRow!),
    exclusions: [],
  };
  return { snapshot, levels, reply };
}

function capture() {
  let blob: Blob;
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = (file: Blob) => {
        blob = file;
        return "blob:test";
      };
      static revokeObjectURL = vi.fn();
    },
  );
  async function file() {
    const reader = new FileReader();
    const text = new Promise<string>((resolve) => {
      reader.onload = () => resolve(String(reader.result));
    });
    reader.readAsText(blob);
    return JSON.parse(await text);
  }
  return { click, file };
}

afterEach(() => {
  cleanup();
  useAuthStore.setState({ user: null });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  "native",
  "million",
  "billion",
] as const)("exports only the inspected source at %s scale", async (scale) => {
  const { snapshot, levels, reply } = fixture(scale);
  const send = vi.fn(async () => reply);
  const downloads = capture();
  function Probe() {
    return useInspector(levels[1], snapshot, req, send).verify;
  }
  render(<Probe />);
  fireEvent.click(screen.getByRole("button", { name: "Export selection" }));
  expect(await screen.findByText("Downloaded")).toBeVisible();
  expect(await downloads.file()).toMatchObject({
    rows: [reply.rows[1]],
    rowIds: ["k1"],
    scale,
    revision,
    window: req.window,
    sourceRevisions: [snapshot.observations[1].content_sha256],
    excludedCount: 1,
  });
  expect(send).toHaveBeenCalledWith(
    { request: req, scope: req.scope, expected_revision: revision, scale },
    expect.any(AbortSignal),
  );
});

async function plot(scale: Scale = "native") {
  const { snapshot, reply } = fixture(scale);
  snapshot.request_digest = await requestDigest(req);
  snapshot.receipts[0].provider = "fmp";
  for (const row of snapshot.observations)
    row.candidate.provider = row.provider = "fmp";
  const projection = project(snapshot, scale, req);
  const mark = historyPoints(projection, req, revision)[0];
  const opening = monitorOpening(projection, mark, req, revision)!;
  const grant = new AbortController();
  const exportPlotted = monitorPlotExport(opening, req, grant.signal);
  useAuthStore.setState({
    user: {
      uuid: "u",
      token: "test-session",
      username: "",
      email: "",
      entity_name: null,
      role: null,
    },
  });
  const evaluate = vi.fn(async () => Response.json(snapshot));
  const send = vi.fn(async () => Response.json(reply));
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(init.headers).toMatchObject({ Authorization: "Bearer test-session" });
    const body = JSON.parse(String(init.body));
    if (url.endsWith("/evaluate")) {
      expect(body).toEqual(req);
      return evaluate();
    }
    expect(url).toMatch(/\/export$/);
    expect(body).toEqual({
      request: req,
      scale,
      scope: req.scope,
      expected_revision: revision,
    });
    return send();
  });
  const rows = [...opening.selection.rows].reverse();
  function edited(ids: string[]) {
    const marks = reviseSelection(opening.selection, {
      rows,
      rowIds: ids,
      bindings: ids.map((id) => ({
        markId: id,
        refs: [opening.index.get(id)!.ref],
        method: null,
      })),
    });
    if (marks.status !== "ready") throw Error(marks.reason);
    return marks;
  }
  return { opening, grant, exportPlotted, evaluate, send, snapshot, reply, edited };
}

it.each([
  "native",
  "million",
  "billion",
] as const)("preserves plotted row order and filters at %s scale", async (scale) => {
  const { exportPlotted, edited, reply, evaluate, send } = await plot(scale);
  const filters = { field: { type: "equals", filter: "close" } };
  const marks = edited(["k1", "k0"]);
  const downloads = capture();
  render(
    <ExportButton
      label="Export plotted observations"
      prepare={(signal) => exportPlotted(marks, filters, signal)}
    />,
  );
  fireEvent.click(screen.getByText("Export plotted observations"));
  await screen.findByText("Downloaded");
  expect(await downloads.file()).toMatchObject({
    rows: [reply.rows[1], reply.rows[0]],
    rowIds: ["k1", "k0"],
    filters,
    viewRevision: marks.revision,
    window: req.window,
    scale,
    excludedCount: 0,
    filterExcludedCount: 0,
  });
  expect(evaluate).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledOnce();
});

it.each([
  "damaged unselected row",
  "changed revision",
  "changed source",
  "revoked redistribution",
  "revoked session",
  "missing bindings",
  "wrong exclusions",
  "duplicate marks",
])("downloads nothing for %s", async (problem) => {
  const { exportPlotted, edited, evaluate, send, snapshot, reply } = await plot();
  const marks = edited(problem === "missing bindings" ? [] : ["k1"]);
  if (problem === "damaged unselected row")
    reply.rows[0] = { ...reply.rows[0], amount: "0.001" };
  if (problem === "changed revision") snapshot.revision = "b".repeat(64);
  if (problem === "changed source")
    snapshot.observations[0].content_sha256 = "c".repeat(64);
  if (problem === "revoked redistribution")
    snapshot.capabilities = snapshot.capabilities.filter(
      (c) => c.dimension !== "redistribution",
    );
  if (problem === "revoked session")
    send.mockResolvedValue(new Response(null, { status: 403 }));
  if (problem === "wrong exclusions")
    send.mockResolvedValue(
      Response.json({
        ...reply,
        exclusions: [{ instrument: "A", reason: "history.missing_data" }],
      }),
    );
  if (problem === "duplicate marks")
    snapshot.observations[0].observed = snapshot.observations[1].observed;
  const downloads = capture();
  render(
    <ExportButton
      label="Export plotted observations"
      prepare={(signal) => exportPlotted(marks, {}, signal)}
    />,
  );
  fireEvent.click(screen.getByText("Export plotted observations"));
  await screen.findByText(/Blocked/);
  expect(downloads.click).not.toHaveBeenCalled();
  if (problem === "missing bindings") expect(evaluate).not.toHaveBeenCalled();
});

it("cancels a late signed download when an AG Grid filter changes, including equivalent subsets", async () => {
  const { opening, grant, exportPlotted, send, reply } = await plot();
  const downloads = capture();
  render(
    <Explore
      research={{ signal: grant.signal, authorize: async () => true }}
      exportPlotted={exportPlotted}
      title="Explore A"
      cutoff={req.window.cutoff}
      selection={opening.selection}
      onClose={() => {}}
    />,
  );
  const grid = await screen.findByRole("grid");
  const api = getGridApi(grid.closest("[grid-id]")!.getAttribute("grid-id")!)!;
  const button = () =>
    screen.getByRole("button", { name: "Export plotted observations" });
  const filter = (type: string, value: string) =>
    act(() =>
      api.setFilterModel({ rowId: { filterType: "text", type, filter: value } }),
    );
  filter("equals", "k1");
  await screen.findByText("1 included · 1 excluded");
  await waitFor(() => expect(button()).toBeEnabled());
  const pending = Promise.withResolvers<Response>();
  send.mockReturnValueOnce(pending.promise);
  fireEvent.click(button());
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  filter("endsWith", "1");
  await waitFor(() => expect(button()).toBeEnabled());
  await act(async () => pending.resolve(Response.json(reply)));
  expect(downloads.click).not.toHaveBeenCalled();
  fireEvent.click(button());
  await screen.findByText("Downloaded");
  expect(await downloads.file()).toMatchObject({
    rows: [reply.rows[1]],
    rowIds: ["k1"],
    filters: { rowId: { type: "endsWith", filter: "1" } },
    excludedCount: 1,
    filterExcludedCount: 1,
  });
  const late = Promise.withResolvers<Response>();
  send.mockReturnValueOnce(late.promise);
  fireEvent.click(button());
  await waitFor(() => expect(send).toHaveBeenCalledTimes(3));
  act(() => grant.abort());
  await act(async () => late.resolve(Response.json(reply)));
  expect(downloads.click).toHaveBeenCalledTimes(1);
}, 15000);

async function renderBranch(destination = "dated-evidence", signed = true) {
  const fixture = await plot();
  const { JourneyLocal } = await import(
    "~/components/General/Table/Chart/JourneyLocal"
  );
  const { JourneyWorkspaceContext, openingSnapshot } = await import(
    "~/components/General/Table/Chart/JourneyWorkspace"
  );
  const opening = fixture.opening.selection;
  const { captureRows, captureView } = await import("~/lib/exploration/journey/capture");
  const capture = captureRows(
    "range",
    {
      kind: "listing",
      provider: "fmp",
      symbol: "A",
      venue: "US",
      listingId: "A",
    },
    opening.rows.map((row) => row.ref),
    {},
    { kind: "heading" },
  )!;
  const view = captureView(opening, capture)!;
  const plan = {
    destination,
    accessRevision: "grant",
    source: capture.selection,
  };
  const entry = {
    frame: {
      selection: view,
      exportPlotted: signed ? fixture.exportPlotted : undefined,
      research: {
        signal: fixture.grant.signal,
        authorize: async () => true,
      },
    },
    selection: capture.selection,
    source: { widget: "qopenbb_market_monitor" },
  };
  const workspace = {
    step: {
      id: "evidence",
      selection: capture.selection,
      stamp: capture.selection.stamp,
      snapshot: openingSnapshot(capture.selection, { kind: "heading" }),
    },
    page: { plan, view },
    capture: {},
  };
  const readContext = vi.fn(() => ({
    accessRevision: "grant",
    catalog: [],
    localAccess: { [destination]: { available: true, discoverable: true } },
  }));
  render(
    <JourneyWorkspaceContext.Provider value={workspace as never}>
      <JourneyLocal
        entry={entry as never}
        plan={plan as never}
        tree={{} as never}
        readContext={readContext}
      />
    </JourneyWorkspaceContext.Provider>,
  );
  return { ...fixture, readContext };
}

async function evidenceBranch() {
  const branch = await renderBranch();
  const choose = await screen.findByRole("combobox", {
    name: "Evidence observation",
  });
  fireEvent.change(choose, { target: { value: "k1" } });
  const button = () =>
    screen.getByRole("button", { name: "Export selected observations" });
  return { ...branch, choose, button };
}

it("delivers only the selected evidence row through the signed branch export", async () => {
  const { button, reply } = await evidenceBranch();
  const downloads = capture();
  fireEvent.click(button());
  await screen.findByText("Downloaded");
  expect(await downloads.file()).toMatchObject({
    rows: [reply.rows[1]],
    rowIds: ["k1"],
    revision,
  });
});

it.each(["selected row", "access", "redistribution"])(
  "refuses a pending evidence download after a change to %s",
  async (change) => {
    const { button, choose, readContext, send, reply } = await evidenceBranch();
    const downloads = capture();
    const pending = Promise.withResolvers<Response>();
    send.mockReturnValueOnce(pending.promise);
    fireEvent.click(button());
    await waitFor(() => expect(send).toHaveBeenCalledOnce());
    if (change === "selected row")
      fireEvent.change(choose, { target: { value: "k0" } });
    if (change === "access")
      readContext.mockReturnValue({
        ...readContext(),
        accessRevision: "revoked",
      });
    await act(async () =>
      pending.resolve(
        change === "redistribution"
          ? new Response(null, { status: 403 })
          : Response.json(reply),
      ),
    );
    expect(downloads.click).not.toHaveBeenCalled();
  },
);

it("exports the filtered Monitor branch from the Explore chart editor", async () => {
  const { reply } = await renderBranch("chart-editor");
  const downloads = capture();
  const grid = await screen.findByRole("grid");
  const api = getGridApi(grid.closest("[grid-id]")!.getAttribute("grid-id")!)!;
  await waitFor(() => expect(api.getColumn("rowId")).toBeTruthy());
  act(() =>
    api.setFilterModel({ rowId: { filterType: "text", type: "equals", filter: "k0" } }),
  );
  await screen.findByText("1 included · 1 excluded");
  fireEvent.click(
    await screen.findByRole("button", { name: "Export plotted observations" }),
  );
  await screen.findByText("Downloaded");
  expect(await downloads.file()).toMatchObject({
    rows: [reply.rows[0]], rowIds: ["k0"], revision,
  });
}, 15000);

it("keeps a readable branch without an export grant view-only", async () => {
  const { send } = await renderBranch("dated-evidence", false);
  await screen.findByRole("combobox", { name: "Evidence observation" });
  expect(screen.queryByRole("button", { name: /export/i })).toBeNull();
  expect(send).not.toHaveBeenCalled();
});

it("exports only the inspected contributor and cancels a download when the inspected row changes", async () => {
  const { reply, send } = await renderBranch("chart-editor");
  const downloads = capture();
  const grid = await screen.findByRole("grid");
  const plotted = () => screen.getByRole("button", { name: /Export .*observations/ });
  await screen.findByText("2 included · 0 excluded");
  fireEvent.click(await screen.findByRole("button", { name: "Export plotted observations" }));
  await screen.findByText("Downloaded");
  expect((await downloads.file()).rowIds).toEqual(["k0", "k1"]);
  const inspect = async (id: string) => {
    fireEvent.click(grid.querySelector(`[row-id="${id}"] [role="gridcell"]`)!);
    await waitFor(() => expect(screen.getByRole("region", {name: "Observation inspector"}))
      .toHaveTextContent(id));
  };
  await inspect("k1");
  const pending = Promise.withResolvers<Response>();
  send.mockReturnValueOnce(pending.promise);
  fireEvent.click(plotted());
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  await inspect("k0");
  await act(async () => pending.resolve(Response.json(reply)));
  expect(downloads.click).toHaveBeenCalledTimes(1);
  fireEvent.click(plotted());
  await screen.findByText("Downloaded");
  expect(await downloads.file()).toMatchObject({
    rowIds: ["k0"], rows: [reply.rows[0]], revision, excludedCount: 1, filterExcludedCount: 0,
  });
}, 15000);

it("requires the same verified method and every plotted contributor for an inspected result", async () => {
  const { inspectedExport, plottedSelection } = await import("~/lib/exploration/exportRows");
  const { edited, opening } = await plot();
  const marks = edited(["k0", "k1"]);
  const rows = marks.rows;
  const method = { id: "change", digest: "guide-v1" };
  const derivation = {
    markId: "difference", method, methodLink: "/guide", inputs: rows,
    result: "1.005", formula: "last - first", substitution: "4.005 - 3", check: "passed" as const,
  };
  const source = reviseSelection(marks, {
    rows, rowIds: rows.map(r => r.ref.rowId),
    bindings: [{ markId: "difference", refs: [rows[0].ref, rows[1].ref], method }],
    derivations: [derivation],
  });
  if (source.status !== "ready") throw Error(source.reason);
  const proof = source.inspect({ kind: "inspect", revision: source.revision, markId: "difference" });
  if (proof.status !== "ready") throw Error(proof.reason);
  const view = inspectedExport(marks, source, proof);
  expect(plottedSelection(view, opening.index, {}).rowIds).toEqual(["k0", "k1"]);
  expect(() => inspectedExport(edited(["k0"]), source, proof)).toThrow(/outside the plot/);
  expect(() => inspectedExport(marks, source, {
    ...proof, derivation: { ...derivation, result: "100" },
  })).toThrow(/changed/);
});
