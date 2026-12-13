import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { RangeControls } from "~/components/Widgets/Monitor/RangeControls";
import type { RangeInputs } from "~/lib/monitor/explorationInputs";

const shared = Object.freeze({
  start: "2024-01-01",
  end: "2024-03-31",
  cutoff: "2024-04-01T04:30:00+02:00",
  zone: "Europe/Berlin",
});
const coverage = {
  first: "2024-02-02",
  last: "2024-03-28",
  gaps: 3,
  excluded: 4,
};

function setup(overrides: Partial<RangeInputs> = {}) {
  const onChange = vi.fn();
  const onApplyAll = vi.fn();
  function Example() {
    const [window, setWindow] = useState(overrides.window ?? shared);
    return (
      <RangeControls
        axis="date"
        shared={shared}
        coverage={coverage}
        {...overrides}
        window={window}
        onChange={(next) => {
          onChange(next);
          setWindow(next);
        }}
        onApplyAll={onApplyAll}
      />
    );
  }
  render(<Example />);
  return { onChange, onApplyAll };
}

function button(name: string) {
  return screen.getByRole("button", { name });
}

function dates(start: string, end: string) {
  fireEvent.change(screen.getByLabelText("Start date"), { target: { value: start } });
  fireEvent.change(screen.getByLabelText("End date"), { target: { value: end } });
}

it.each([
  ["1M", "2024-03-31", "2024-02-29"],
  ["1M", "2023-03-31", "2023-02-28"],
  ["1M", "2024-01-31", "2023-12-31"],
  ["1M", "2024-05-30", "2024-04-30"],
  ["3M", "2024-05-31", "2024-02-29"],
  ["6M", "2024-08-31", "2024-02-29"],
  ["YTD", "2024-06-30", "2024-01-01"],
  ["1Y", "2024-02-29", "2023-02-28"],
  ["3Y", "2024-02-29", "2021-02-28"],
  ["5Y", "2024-02-28", "2019-02-28"],
])("resolves %s from %s to %s without changing cutoff or zone", (preset, end, start) => {
  const { onChange, onApplyAll } = setup({
    window: { ...shared, cutoff: "2024-04-01T01:00:00Z", zone: "UTC" },
  });
  fireEvent.change(screen.getByLabelText("End date"), { target: { value: end } });
  fireEvent.click(button(preset));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...shared, start, end });
  expect(Object.isFrozen(onChange.mock.calls[0][0])).toBe(true);
  expect(onApplyAll).not.toHaveBeenCalled();
});

it("validates custom dates and publishes only the applied range to all tabs", () => {
  const { onChange, onApplyAll } = setup();
  dates("2024-03-03", "2024-03-02");
  fireEvent.click(button("Apply custom dates"));
  expect(screen.getByRole("alert")).toHaveTextContent("valid start and end date");
  expect(onChange).not.toHaveBeenCalled();

  dates("2024-02-01", "2024-03-02");
  fireEvent.click(button("Apply custom dates"));
  const local = { ...shared, start: "2024-02-01", end: "2024-03-02" };
  expect(onChange).toHaveBeenCalledExactlyOnceWith(local);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(onApplyAll).not.toHaveBeenCalled();

  dates("2024-03-01", "2024-03-20");
  fireEvent.click(button("Apply to all tabs"));
  expect(onApplyAll).toHaveBeenCalledExactlyOnceWith(local);
  expect(Object.isFrozen(onApplyAll.mock.calls[0][0])).toBe(true);

  fireEvent.click(button("Reset to shared window"));
  expect(onChange).toHaveBeenLastCalledWith(shared);
  expect(screen.getByLabelText("Start date")).toHaveValue(shared.start);
  expect(screen.getByLabelText("End date")).toHaveValue(shared.end);
  expect(onApplyAll).toHaveBeenCalledTimes(1);
});

it("shows requested dates, actual bounds, gaps, exclusions and the limiting coverage", () => {
  setup({ limit: "Provider history starts on 2024-02-02." });
  const status = screen.getByRole("status");
  expect(status).toHaveTextContent("Chart range 2024-01-01 to 2024-03-31");
  expect(status).toHaveTextContent(shared.cutoff);
  expect(status).toHaveTextContent(shared.zone);
  expect(status).toHaveTextContent("Eligible observations 2024-02-02 to 2024-03-28");
  expect(status).toHaveTextContent("3 gaps");
  expect(status).toHaveTextContent("4 excluded");
  expect(status).toHaveTextContent("Provider history starts on 2024-02-02.");
});

it("shows missing coverage without inventing dates", () => {
  setup({ coverage: null, limit: "Coverage unavailable for this series." });
  expect(screen.getByRole("status")).toHaveTextContent("Eligible coverage unavailable");
  expect(screen.getByRole("status")).toHaveTextContent(
    "Coverage unavailable for this series.",
  );
  expect(screen.queryByText(/Eligible observations/)).not.toBeInTheDocument();
});

it("discards a draft after the applied window changes externally", () => {
  const props: RangeInputs = {
    axis: "date",
    shared,
    window: shared,
    coverage,
    onChange: vi.fn(),
    onApplyAll: vi.fn(),
  };
  const view = render(<RangeControls {...props} />);
  const end = screen.getByLabelText("End date");
  end.focus();
  fireEvent.change(end, { target: { value: "2024-03-15" } });
  view.rerender(<RangeControls {...props} window={{ ...shared, end: "2024-03-30" }} />);
  expect(end).toHaveValue("2024-03-30");
  view.rerender(<RangeControls {...props} />);
  expect(end).toHaveValue(shared.end);
  expect(end).toHaveFocus();
});

it.each([
  "fiscal",
  "expiry",
] as const)("omits calendar controls for a %s axis", (axis) => {
  setup({ axis });
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("End date")).not.toBeInTheDocument();
});

it("keeps keyboard activation, editing and focus on native controls", async () => {
  const user = userEvent.setup();
  const { onChange } = setup();
  await user.tab();
  expect(button("1M")).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(button("1M")).toHaveFocus();
  expect(onChange).toHaveBeenLastCalledWith({ ...shared, start: "2024-02-29" });

  const end = screen.getByLabelText("End date");
  end.focus();
  fireEvent.change(end, { target: { value: "2024-03-15" } });
  await user.keyboard("{Enter}");
  expect(onChange).toHaveBeenLastCalledWith({
    ...shared,
    start: "2024-02-29",
    end: "2024-03-15",
  });
  expect(end).toHaveFocus();
});
