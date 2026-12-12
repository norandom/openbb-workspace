import { expect, it, vi } from "vitest";
import { MONITOR_WIDGET } from "~/lib/monitor/state";
import { backendTemplateSchema } from "~/lib/types/app/templates";
import { isEndpointlessNativeWidget } from "~/lib/utils/backendValidation/nativeWidget";
import { specificationSchema, widgetSchema } from "~/utils/zodForms";
import { app } from "./app";

const declaration = {
  category: "Markets",
  description:
    "Review macro series, equity funds and commodity exposures over one shared window.",
  disableRetrievalForCopilot: true,
  gridData: { h: 25, w: 40 },
  name: "Market Monitor",
  params: [],
  showTitle: false,
  type: "qopenbb_market_monitor",
  widgetId: "qopenbb_market_monitor",
};
it("admits only the endpointless Monitor declaration at its exact key", () => {
  expect(isEndpointlessNativeWidget(declaration)).toBe(true);
  expect(specificationSchema.safeParse({ [MONITOR_WIDGET]: declaration }).success).toBe(
    true,
  );
  expect(specificationSchema.safeParse({ alias: declaration }).success).toBe(false);
  for (const overrides of [
    { endpoint: "/price" },
    { wsEndpoint: "/ws" },
    { type: "table", endpoint: "/data" },
    { params: [{}] },
    { widgetId: "alias" },
    { showTitle: true },
  ])
    expect(widgetSchema.safeParse({ ...declaration, ...overrides }).success).toBe(
      false,
    );
});
it("anchors only new direct imports to an inclusive 90-day UTC window and requires the marker", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-03-31T02:11:00Z"));
    const parsed = backendTemplateSchema.parse(app);
    const monitor = parsed.tabs["01-macro"].layout[0].state?.storage?.monitor;
    expect(monitor).toMatchObject({
      window: {
        start: "2026-01-01",
        end: "2026-03-31",
        zone: "UTC",
        cutoff: "2026-03-31T02:11:00.000Z",
      },
    });
    vi.advanceTimersByTime(86400000);
    expect(backendTemplateSchema.parse(parsed)).toEqual(parsed);
    for (const template of ["other", undefined])
      expect(backendTemplateSchema.safeParse({ ...app, template }).success).toBe(false);
    const broken = structuredClone(app);
    broken.tabs["01-macro"].layout[0].state.storage.monitor.version = 3;
    expect(backendTemplateSchema.safeParse(broken).success).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
