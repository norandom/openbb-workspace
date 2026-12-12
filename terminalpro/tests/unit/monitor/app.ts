export const app = {
  allowCustomization: true,
  description:
    "Review macro series, equity funds and commodity exposures over one shared window.",
  name: "Market Monitor",
  tabs: {
    "01-macro": {
      id: "01-macro",
      layout: [
        {
          h: 25,
          i: "qopenbb_market_monitor",
          state: {
            storage: {
              monitor: {
                active_role: "macro",
                role: "macro",
                schema_version: "monitor-v1",
                version: 0,
                view: {
                  active: [
                    "fred:DFII10",
                    "fred:T10YIE",
                    "fred:T10Y2Y",
                    "fred:DTWEXBGS",
                    "fred:STLFSI4",
                    "fred:NFCI",
                  ],
                  comparison: null,
                  context: "monitor",
                  currency_mode: "same_currency",
                  desktop: { left_percent: 62, upper_percent: 64 },
                  filters: [],
                  horizon: "previous",
                  last_focus: null,
                  members: [
                    "fred:DFII10",
                    "fred:T10YIE",
                    "fred:T10Y2Y",
                    "fred:DTWEXBGS",
                    "fred:STLFSI4",
                    "fred:NFCI",
                  ],
                  scale: "native",
                  scroll_anchor: null,
                  selected: "fred:DFII10",
                },
              },
            },
          },
          w: 40,
          x: 0,
          y: 2,
        },
      ],
      name: "Macro",
    },
    "02-equities": {
      id: "02-equities",
      layout: [
        {
          h: 25,
          i: "qopenbb_market_monitor",
          state: {
            storage: {
              monitor: {
                role: "equities",
                view: {
                  active: [
                    "fmp:NYSE_ARCA:SPY:USD:fund",
                    "fmp:NYSE_ARCA:XLK:USD:fund",
                    "fmp:NYSE_ARCA:XLE:USD:fund",
                    "fmp:NYSE_ARCA:XLB:USD:fund",
                  ],
                  comparison: null,
                  context: "monitor",
                  currency_mode: "same_currency",
                  desktop: { left_percent: 62, upper_percent: 64 },
                  filters: [],
                  horizon: "previous",
                  last_focus: null,
                  members: [
                    "fmp:NYSE_ARCA:SPY:USD:fund",
                    "fmp:NYSE_ARCA:XLK:USD:fund",
                    "fmp:NYSE_ARCA:XLE:USD:fund",
                    "fmp:NYSE_ARCA:XLB:USD:fund",
                  ],
                  scale: "native",
                  scroll_anchor: null,
                  selected: "fmp:NYSE_ARCA:SPY:USD:fund",
                },
              },
            },
          },
          w: 40,
          x: 0,
          y: 2,
        },
      ],
      name: "Equities",
    },
    "03-commodities": {
      id: "03-commodities",
      layout: [
        {
          h: 25,
          i: "qopenbb_market_monitor",
          state: {
            storage: {
              monitor: {
                role: "commodities",
                view: {
                  active: [
                    "fred:DCOILWTICO",
                    "fred:DHHNGSP",
                    "fmp:NYSE_ARCA:GLD:USD:fund",
                    "fmp:NYSE_ARCA:DBC:USD:fund",
                  ],
                  comparison: null,
                  context: "monitor",
                  currency_mode: "same_currency",
                  desktop: { left_percent: 62, upper_percent: 64 },
                  filters: [],
                  horizon: "previous",
                  last_focus: null,
                  members: [
                    "fred:DCOILWTICO",
                    "fred:DHHNGSP",
                    "fmp:NYSE_ARCA:GLD:USD:fund",
                    "fmp:NYSE_ARCA:DBC:USD:fund",
                  ],
                  scale: "native",
                  scroll_anchor: null,
                  selected: "fred:DCOILWTICO",
                },
              },
            },
          },
          w: 40,
          x: 0,
          y: 2,
        },
      ],
      name: "Commodities",
    },
  },
  template: "market-monitor",
};
