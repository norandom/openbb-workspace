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
  const { payload, sha256 } = z.object({ payload: text, sha256: digest }).parse(data);
  check(url.split(/[?#]/)[0].endsWith("annual-" + sha256 + ".json"));
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(payload),
  );
  check(
    Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, "0")).join(
      "",
    ) === sha256,
  );
  return validate(JSON.parse(payload));
}
