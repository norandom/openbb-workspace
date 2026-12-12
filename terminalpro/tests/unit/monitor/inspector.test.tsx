import { readFileSync } from "node:fs";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { type Display, project } from "~/components/Widgets/Monitor/display";
import { verifiedGuide } from "~/components/Widgets/Monitor/guide";
import { useInspector } from "~/components/Widgets/Monitor/Inspector";
import { checkedExport } from "~/components/Widgets/Monitor/selectionExport";
import { pin } from "~/lib/monitor/contract";
import { example, req, revision } from "./example";

const data = example();
data.capabilities.push({
  instrument: "A",
  dimension: "redistribution",
  status: "available",
  operations: ["export"],
  evidence_revision: pin.guide_sha256,
});
const { levels, results } = project(data, "million", req);
const reply = {
  ...pin,
  status: "exported" as const,
  scale: "million" as const,
  scope: req.scope,
  revision,
  rows: levels.map((l) => l.exportRow!),
  exclusions: [],
};
const send = vi.fn(async (_input: unknown, _signal: AbortSignal) => reply);
function Probe({ display = results[0] }: { display?: Display }) {
  const { verify, onEvidence } = useInspector(display, data, req, send);
  return (
    <>
      {verify}
      {(["source", "checks", "method"] as const).map((k) => (
        <button
          type="button"
          key={k}
          disabled={!onEvidence}
          onClick={() => onEvidence?.(k)}
        >
          {k}
        </button>
      ))}
    </>
  );
}
const click = (text: string) =>
  fireEvent.click(screen.getByRole("button", { name: text }));
it("shows only checked projections and links each source and calculation", () => {
  const view = render(<Probe />);
  expect(screen.getByText(results[0].substitution)).toBeVisible();
  click("source");
  expect(screen.getByRole("dialog")).toHaveTextContent("Bank");
  expect(screen.getByRole("dialog")).toHaveTextContent("4.005");
  click("Close");
  click("checks");
  expect(screen.getByRole("dialog")).toHaveTextContent("Independent 1.005");
  expect(screen.getByRole("dialog")).toHaveTextContent("Residual 0");
  expect(screen.getByRole("dialog")).toHaveTextContent("Tolerance 0");
  view.rerender(<Probe display={{ ...results[0], label: "wrong" }} />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText(results[0].substitution)).toBeNull();
});
it("withholds damaged guide bytes and permits a retry using the bundled copy", async () => {
  const guide = readFileSync("public/docs/market-monitor-methods.md", "utf8");
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(new Response(`${guide} `))
      .mockResolvedValueOnce(new Response(guide)),
  );
  render(<Probe />);
  click("method");
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(fetch).toHaveBeenCalledWith("/docs/market-monitor-methods.md", {
    redirect: "error",
    credentials: "same-origin",
  });
  expect(screen.queryByText(/Market Monitor calculations and evidence/)).toBeNull();
  click("Close");
  click("method");
  expect(
    (await screen.findByText(/Market Monitor calculations and evidence/)).textContent,
  ).toBe(guide);
});
it("cancels a delayed download when the inspected date changes", async () => {
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(readFileSync("public/docs/market-monitor-methods.md", "utf8")),
  );
  send.mockClear();
  const pending = Promise.withResolvers<typeof reply>();
  send.mockImplementationOnce(() => pending.promise);
  const view = render(<Probe />);
  click("Export selection");
  await waitFor(() => expect(send).toHaveBeenCalled());
  view.rerender(<Probe display={levels[0]} />);
  expect(send.mock.calls[0][1].aborted).toBe(true);
  await act(async () => pending.resolve(reply));
  expect(screen.getByText(levels[0].substitution)).toBeVisible();
});
beforeAll(() => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
  });
});
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  vi.unstubAllGlobals();
});
it("compares every exported row and exclusion and rejects revoked rights", () => {
  const check = (raw: unknown, snapshot = data) =>
    checkedExport(results[0], snapshot, req, raw);
  expect(check(reply)).toEqual(reply);
  for (const mutation of [
    { rows: reply.rows.slice(1) },
    { rows: [...reply.rows, ...reply.rows] },
    { rows: [{ ...reply.rows[0], amount: "0.001" }, reply.rows[1]] },
    { rows: [{ ...reply.rows[0], basis: "raw" }, reply.rows[1]] },
    { rows: [{ ...reply.rows[0], unit: "EUR" }, reply.rows[1]] },
    { scale: "native" },
    { scope: "context" },
    { revision: "b".repeat(64) },
    { guide_sha256: "c".repeat(64) },
    { token: "secret" },
    { exclusions: [{ instrument: "A", reason: "history.missing_data" }] },
  ])
    expect(() => check({ ...reply, ...mutation })).toThrow();
  expect(() => check(reply, example())).toThrow();
  const failed = structuredClone(data);
  failed.failures.push({
    scope: "history",
    instruments: ["A"],
    code: "missing_data",
    retryable: false,
  });
  expect(() => check(reply, failed)).toThrow();
  const subset = {
    ...reply,
    exclusions: [{ instrument: "A", reason: "history.missing_data" }],
  };
  expect(check(subset, failed)).toEqual(subset);
});
it("downloads typed JSON only after a fresh matching response", async () => {
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(readFileSync("public/docs/market-monitor-methods.md", "utf8")),
  );
  await expect(verifiedGuide("b".repeat(64))).rejects.toThrow();
  const clickLink = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  const create = vi.fn(() => "blob:test");
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = vi.fn();
    },
  );
  send.mockResolvedValueOnce({ ...reply, rows: [] });
  render(<Probe />);
  click("Export selection");
  expect(await screen.findByText(/Blocked/)).toBeVisible();
  expect(clickLink).not.toHaveBeenCalled();
  expect(screen.getByText(results[0].substitution)).toBeVisible();
  click("Export selection");
  expect(await screen.findByText("Downloaded")).toBeVisible();
  expect(clickLink).toHaveBeenCalledOnce();
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ type: "application/json" }),
  );
  clickLink.mockRestore();
});
