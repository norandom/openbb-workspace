import { app } from "./app";
export function provision() {
  const tabs = Object.values(app.tabs);
  const widgets = tabs.map(({ id, layout: [item] }) => ({
    id: `instance-${id}`,
    widgetId: item.i,
    type: item.i,
    sourceId: "src",
    innerTab: id,
    storage: structuredClone(item.state.storage),
  }));
  Object.assign(widgets[0].storage.monitor, {
    window: {
      start: "2026-01-01",
      end: "2026-03-31",
      cutoff: "2026-03-31T02:11:00Z",
      zone: "UTC",
    },
  });
  const nav = {
    id: "nav",
    widgetId: "navigation_bar",
    storage: { tabs: tabs.map(({ id, name }) => ({ id, name })) },
  };
  return {
    templateId: "custom-src-market-monitor",
    template: app.template,
    widgets: [...widgets, nav] as [...typeof widgets, typeof nav],
    gridLayout: Object.fromEntries(
      widgets.map((w) => [w.innerTab, [{ i: nav.id }, { i: w.id }]]),
    ),
  };
}
