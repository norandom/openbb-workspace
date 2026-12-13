import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ExploreInspector } from "~/components/General/Table/Chart/ExploreInspector";
import { explorationFixtures } from "./fixtures";

function inspect(revision: string, amount: string, linkRevision = revision) {
  const ref = { ...explorationFixtures.paired.left[0].ref, revision };
  const sourceLink = `#monitor-evidence/${encodeURIComponent(linkRevision)}/${encodeURIComponent(ref.rowId)}`;
  return (
    <ExploreInspector
      inspection={{
        status: "ready",
        revision,
        binding: { markId: "point", refs: [ref], method: null },
        rows: [{ ref, amount, sourceLink }],
        derivation: null,
      }}
    />
  );
}
it("keeps the dated value tied to the checked edition and refuses mismatched source actions", () => {
  const view = render(inspect("first/edition", "1.230"));
  for (const [revision, amount] of [
    ["first/edition", "1.230"],
    ["corrected", "1.231"],
  ]) {
    view.rerender(inspect(revision, amount));
    expect(screen.queryByRole("link")).toBeNull();
    const summary = screen.getByText("Checked observation");
    expect(summary.closest("details")?.open).toBe(false);
    fireEvent.click(summary);
    expect(summary.closest("details")?.textContent).toContain(amount);
    expect(summary.closest("details")?.textContent).toContain(revision);
  }
  view.rerender(inspect("corrected", "1.231", "first/edition"));
  expect(screen.queryByText("Checked observation")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});
