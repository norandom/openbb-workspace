import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ListingSearch } from "~/components/Widgets/EquityAnalysis/ListingSearch";

it("marks the reviewed edition as selected and exposes clearing a listing as a command", async () => {
  const choose = vi.fn();
  const props = { base: "/", choose };
  const { rerender } = render(<ListingSearch {...props} searchOnly={false} />);
  expect(
    screen.getByRole("button", { name: "Reviewed examples", pressed: true }),
  ).toBeVisible();

  rerender(<ListingSearch {...props} searchOnly={false} current="BAS.DE" />);
  expect(
    screen.getByRole("button", { name: "Reviewed examples", pressed: false }),
  ).toBeVisible();

  rerender(<ListingSearch {...props} searchOnly current="BAS.DE" />);
  const clear = screen.getByRole("button", { name: "Clear listing" });
  expect(clear).not.toHaveAttribute("aria-pressed");
  await userEvent.click(clear);
  expect(choose).toHaveBeenCalledWith(undefined);
});
