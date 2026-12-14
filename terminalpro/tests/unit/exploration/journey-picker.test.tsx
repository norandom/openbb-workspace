import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { watchlist } from "../../../../../../verification/market-monitor/tests/journey-contracts/examples";
import { JourneyMenu } from "~/components/General/Table/Chart/JourneyMenu";
import { income, news, normalizeDefinition } from "~/lib/exploration/journey/mappings";
import { createTransfer } from "~/lib/exploration/journey/transfer";

const widgets = JSON.parse(readFileSync("../../../contracts/widgets.json", "utf8"));
const access = { discoverable: true, available: true };
const catalog = [income, news].map(
  (id) => normalizeDefinition(id, widgets[id], "1", access)!,
);
const transfer = createTransfer(() => ({
  catalog,
  localAccess: {},
  accessRevision: "1",
}));

function picker() {
  const confirm = vi.fn();
  const onSeries = vi.fn();
  render(
    <JourneyMenu
      source={watchlist}
      catalog={[catalog[0]]}
      transfer={transfer}
      confirm={confirm}
      cancel={vi.fn()}
      onSeries={onSeries}
      series={[
        { key: "prior", label: "Prior close" },
        {
          key: "volume",
          label: "Volume",
          reason: "Share count differs from USD per share.",
        },
      ]}
    />,
  );
  return {
    confirm,
    onSeries,
    user: userEvent.setup(),
    search: screen.getByRole("searchbox"),
  };
}

it("filters the installed catalog and routes compatible series independently of widget transfers", async () => {
  const { confirm, onSeries, user, search } = picker();
  expect(search).toHaveFocus();
  expect(screen.queryByRole("button", { name: catalog[1].title })).toBeNull();
  expect(
    screen.getByRole("button", { name: "Prior close" }),
  ).toHaveAccessibleDescription("Add series to chart");
  const volume = screen.getByRole("button", { name: "Volume", exact: true });
  expect(volume).toBeDisabled();
  expect(volume).toHaveAccessibleDescription("Share count differs from USD per share.");
  await user.type(search, "volume{Enter}");
  expect(onSeries).not.toHaveBeenCalled();
  await user.clear(search);
  await user.type(search, "prior{Enter}");
  expect(onSeries).toHaveBeenCalledWith("prior");
  expect(confirm).not.toHaveBeenCalled();
});

it("opens fiscal controls before confirming the selected period and count", async () => {
  const { confirm, onSeries, user, search } = picker();
  expect(
    screen.getByRole("button", { name: catalog[0].title }),
  ).toHaveAccessibleDescription("Open temporary widget");
  await user.type(search, "income{Enter}");
  const period = screen.getByRole("combobox", { name: "Period" });
  expect(period).toHaveValue("annual");
  await user.selectOptions(period, "quarter");
  const open = screen.getByRole("button", { name: "Confirm and open" });
  expect(open).toBeDisabled();
  await user.type(screen.getByRole("spinbutton", { name: "Limit" }), "5");
  await user.click(open);
  expect(confirm).toHaveBeenCalledWith(
    expect.objectContaining({
      destination: income,
      inputs: expect.objectContaining({ period: "quarter", limit: 5 }),
    }),
  );
  expect(onSeries).not.toHaveBeenCalled();
});

it("ranks multiword searches using the library index and wraps keyboard focus across enabled results", async () => {
  const { search, user, onSeries } = picker();
  await user.keyboard("{ArrowDown}");
  expect(screen.getByRole("button", { name: "Prior close" })).toHaveFocus();
  await user.keyboard("{ArrowDown}");
  expect(screen.getByRole("button", { name: catalog[0].title })).toHaveFocus();
  await user.keyboard("{ArrowDown}{Enter}");
  expect(onSeries).toHaveBeenCalledWith("prior");
  await user.click(search);
  await user.type(search, "close prior");
  expect(screen.queryByRole("button", { name: catalog[0].title })).toBeNull();
  await user.keyboard("{ArrowUp}{Enter}");
  expect(onSeries).toHaveBeenCalledTimes(2);
});
