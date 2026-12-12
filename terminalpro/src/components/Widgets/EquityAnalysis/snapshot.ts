import { z } from "zod";

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const text = z.string().min(1);
const integer = z.number().int();
const page = integer.positive();
const point = z.object({
  year: integer,
  provider: integer,
  report: integer,
  delta: integer,
  page,
  field: text,
});
const line = z.object({
  id: text,
  label: text,
  note: text,
  points: z.array(point).length(3),
});
const ledger = z.object({
  year: integer,
  operating: integer,
  paid: integer,
  received: integer,
  restated: integer,
  equity: integer,
  cash: integer,
  total: integer,
  capex: integer,
  lease: integer,
  operating_page: page,
  awards_page: page,
  sum_difference: integer,
  components: z.strictObject({
    profit_after_tax: integer,
    loss_after_tax_from_discontinued_operations: integer,
    depreciation_and_amortization: integer,
    award_expense: integer,
    income_tax_expense: integer,
    net_financial_income_adjustment: integer,
    change_in_receivable_allowances: integer,
    other_noncash_adjustments: integer,
    change_in_trade_and_other_receivables: integer,
    change_in_other_assets: integer,
    change_in_trade_payables_provisions_and_other_liabilities: integer,
    change_in_contract_liabilities: integer,
    share_based_payments: integer,
    paid: integer,
    received: integer,
    net_income_taxes_paid: integer,
  }),
});
const rule = z.object({
  rule_id: z.literal("year_ties_to_annual_report_anchors"),
  rule_version: z.literal("1"),
  status: z.literal("fail"),
  severity: z.literal("warning"),
  expected: text,
  observed: text,
  input_ids: z.tuple([z.literal("anchors"), z.literal("house_lines")]),
  output_ids: z.tuple([z.literal("validation_status")]),
});
const run = z.object({
  year: integer,
  output: z.enum(["fcf", "equity_fcf_yield"]),
  reason: text,
  status: z.literal("withheld"),
  inputs: digest,
  fingerprint: digest,
  rules: z.array(rule),
});
const schema = z.object({
  version: z.literal(1),
  issuer: z.literal("listing:sap-de"),
  unit: z.literal("EUR m"),
  digest,
  close: z.iso.date().nullable(),
  frozen: z.iso.datetime({ offset: true }),
  lines: z.array(line).length(9),
  checks: z.array(ledger).length(3),
  runs: z.array(run).length(4),
});
export type Snapshot = z.infer<typeof schema>;
export type Line = z.infer<typeof line>;
const ids = [
  "noncash_deferred_tax",
  "owc_trade_receivables",
  "noncash_stock_compensation",
  "acquisitions",
  "discontinued_operations",
  "net_income",
  "owc_contract_liabilities",
  "owc_contract_liabilities_open",
  "owc_trade_receivables_open",
];

function check(valid: boolean) {
  if (!valid) throw new Error("Inconsistent annual evidence");
}

export function validate(data: unknown) {
  const snapshot = schema.parse(data);
  const rows = new Map(snapshot.lines.map((row) => [row.id, row]));
  check(ids.every((id) => rows.has(id)));
  for (const row of snapshot.lines) {
    row.points.forEach((p, index) => {
      check(p.year === 2023 + index && p.provider - p.report === p.delta);
    });
  }
  for (const id of ["owc_contract_liabilities", "owc_trade_receivables"]) {
    for (const i of [1, 2]) {
      const open = rows.get(id + "_open")?.points[i];
      const close = rows.get(id)?.points[i - 1];
      check(
        !!open &&
          !!close &&
          open.provider === close.provider &&
          open.report === close.report,
      );
    }
  }
  snapshot.checks.forEach((c, i) => {
    const sum = Object.values(c.components).reduce((a, b) => a + b, 0);
    check(sum - c.operating === c.sum_difference);
    check(
      c.components.award_expense === c.total &&
        c.components.received === c.received &&
        c.components.paid === c.paid,
    );
    check(
      c.components.income_tax_expense ===
        rows.get("noncash_deferred_tax")?.points[i].provider,
    );
    const awards = rows.get("noncash_stock_compensation")?.points[i];
    check(c.year === 2023 + i && c.operating - c.received - c.paid === c.restated);
    check(
      c.equity + c.cash === c.total &&
        c.equity === awards?.report &&
        c.total === awards.provider &&
        c.awards_page === awards.page,
    );
  });
  snapshot.runs.forEach((r, i) => {
    check(r.year === Math.min(2023 + i, 2025));
    check(
      i < 3
        ? r.output === "fcf" && r.rules.length === 1
        : r.output === "equity_fcf_yield" && r.rules.length === 0,
    );
  });
  return snapshot;
}

export async function decode(data: unknown, url: string) {
  return validate(await unpack(data, url, "annual-"));
}

const periods = z.object({
  years: z.array(integer).length(3),
  periodEnds: z.array(z.iso.date()).length(3),
});
const value = z.number().nullable();
const usPoint = point.extend({
  provider: value,
  report: value,
  delta: value,
  page: page.nullable(),
  url: z.string().url().nullable(),
});
const usLine = line.extend({ points: z.array(usPoint).length(3) });
const us = periods.extend({
  version: z.literal(1),
  symbol: z.enum(["MSFT", "META"]),
  issuer: text,
  name: text,
  standard: z.literal("US GAAP"),
  exchange: z.literal("NASDAQ"),
  unit: z.literal("USD m"),
  digest,
  close: z.iso.date().nullable(),
  frozen: z.iso.datetime({ offset: true }),
  lines: z.array(usLine).length(7),
  runs: z
    .array(run.extend({ output: z.literal("fcf"), rules: z.array(rule).length(1) }))
    .length(3),
});
export type USReview = z.infer<typeof us>;
export type DisplayLine = Line | z.infer<typeof usLine>;
export type DisplayPoint = DisplayLine["points"][number];
const sap = schema.extend({
  ...periods.shape,
  symbol: z.literal("SAP.DE"),
  name: z.literal("SAP SE"),
  standard: z.literal("IFRS"),
  exchange: z.literal("XETRA"),
});
export type Annual = USReview | z.infer<typeof sap>;
const release = z.object({
  version: z.literal(2),
  cutoff: z.iso.date(),
  guide: digest,
  renderedGuide: digest,
  methods: z.tuple([
    z.literal("issuer_annual_fcf@1"),
    z.literal("issuer_equity_fcf_yield@1"),
    z.literal("issuer_fcf_valuation@1"),
  ]),
  reviews: z.tuple([sap, us, us]),
});
export type Release = z.infer<typeof release>;

function validateUS(view: USReview) {
  const ms = view.symbol === "MSFT";
  check(view.issuer === (ms ? "listing:msft" : "listing:meta"));
  const host = ms ? "www.microsoft.com" : "s21.q4cdn.com";
  check(view.name === (ms ? "Microsoft" : "Meta Platforms"));
  const expected = [
    "noncash_deferred_tax",
    "noncash_stock_compensation",
    "net_income",
    "reported_operating_cash_flow",
    "ppe_purchases",
    "acquisitions",
    "da",
  ];
  check(expected.every((id) => view.lines.some((row) => row.id === id)));
  for (const row of view.lines) {
    row.points.forEach((p, i) => {
      check(p.year === view.years[i]);
      if (p.provider === null || p.report === null) check(p.delta === null);
      else {
        const residual = p.provider - p.report;
        const tolerance =
          Number.EPSILON * Math.max(1, Math.abs(p.provider), Math.abs(p.report));
        check(p.delta !== null && Math.abs(residual - p.delta) <= tolerance);
      }
      check((p.report === null) === (p.url === null));
      if (p.report === null) check(p.page === null);
      if (p.url) {
        const url = new URL(p.url);
        check(
          url.protocol === "https:" &&
            url.hostname === host &&
            !url.username &&
            !url.password &&
            !url.port,
        );
        check(
          ms
            ? url.pathname.includes("/ar" + String(p.year).slice(-2) + "/")
            : url.pathname.includes("/" + p.year + "/") &&
                p.page !== null &&
                url.hash === "#page=" + p.page,
        );
      }
    });
  }
}

export function validateRelease(data: unknown) {
  const parsed = release.parse(data);
  check(parsed.reviews[1].symbol === "META" && parsed.reviews[2].symbol === "MSFT");
  const [first, second, third] = parsed.reviews;
  for (const view of [first, second, third]) {
    const end = view.symbol === "MSFT" ? "06-30" : "12-31";
    check(view.years[2] === (view.symbol === "MSFT" ? 2026 : 2025));
    check(view.close === null || view.close === parsed.cutoff);
    check(new Set(view.runs.map((r) => r.inputs)).size === view.runs.length);
    view.years.forEach((year, i) => {
      check(
        view.periodEnds[i] === year + "-" + end && view.periodEnds[i] <= parsed.cutoff,
      );
      check(year === view.years[0] + i && year === view.runs[i].year);
    });
    if (view.symbol === "SAP.DE") validate(view);
    else validateUS(view);
  }
  return parsed;
}

export async function decodeRelease(data: unknown, url: string) {
  return validateRelease(await unpack(data, url, "review-"));
}

export async function sha(raw: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, "0")).join(
    "",
  );
}

async function unpack(data: unknown, url: string, prefix: string) {
  const { payload, sha256 } = z.object({ payload: text, sha256: digest }).parse(data);
  check(url.split(/[?#]/)[0].split("/").pop() === prefix + sha256 + ".json");
  check((await sha(payload)) === sha256);
  return JSON.parse(payload);
}
