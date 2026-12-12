import { z } from "zod";

const equity = "/api/v1/equity";
const cash = equity + "/fundamental/cash";
const income = equity + "/fundamental/income";
const balance = equity + "/fundamental/balance";
const fieldRoutes = {
  operating_cash_flow: cash,
  capital_expenditure: cash,
  free_cash_flow: cash,
  consolidated_net_income: income,
  deferred_income_tax: cash,
  stock_based_compensation: cash,
  depreciation_and_amortization: cash,
  purchase_of_property_plant_and_equipment: cash,
  acquisitions: cash,
  total_current_assets: balance,
  total_current_liabilities: balance,
} as const;
type Field = keyof typeof fieldRoutes;

const field = z.custom<Field>((value) => typeof value === "string" && Object.hasOwn(fieldRoutes, value));
const text = z.string().refine((value) => value.trim().length > 0);
const fiscalEnd = z.iso.date();
const currency = z.string().regex(/^[A-Z]{3}(?![\s\S])/u);
const listing = z.string().regex(/^[A-Z0-9][A-Z0-9.^_/-]{0,49}(?![\s\S])/u);
const digest = z.string().regex(/^[0-9a-f]{64}(?![\s\S])/u);
const decimal = z.string().max(256).regex(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?![\s\S])/u);
const modelValue = z.string().max(78)
  .regex(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?\d{1,3})?(?![\s\S])/u)
  .refine(modelAmountFits);

function modelAmountFits(value: string) {
  const [mantissa, exponent = "0"] = value.replace(/^-/, "").split(/[eE]/u);
  const [whole, fraction = ""] = mantissa.split(".");
  const digits = whole + fraction;
  const first = digits.search(/[1-9]/u);
  if (first === -1) return true;
  const adjusted = whole.length - first - 1 + Number(exponent);
  const significant = digits.slice(first).replace(/0+$/u, "").length;
  return adjusted >= -38 && adjusted <= 37 && significant <= 38 && significant - adjusted - 1 <= 38;
}

const pointSchema = z.strictObject({
  periodEnd: fiscalEnd,
  provider: z.number().nullable(),
  exact: decimal.nullable(),
  currency: currency.nullable(),
  field,
  source: text,
});
const lineSchema = z.strictObject({
  id: field,
  label: text,
  note: text,
  points: z.array(pointSchema).min(1).max(3),
});
const runSchema = z.strictObject({
  periodEnd: fiscalEnd,
  output: z.literal("fcf"),
  status: z.enum(["verified", "unverified", "withheld"]),
  reason: text.nullable(),
  value: modelValue.nullable(),
  inputs: digest,
  fingerprint: digest,
});
const providerCheckSchema = z.strictObject({
  periodEnd: fiscalEnd,
  currency,
  operatingCashFlow: decimal,
  capitalExpenditure: decimal,
  reported: decimal,
  calculated: decimal,
  delta: decimal,
  status: z.enum(["pass", "difference"]),
});
const schema = z.strictObject({
  version: z.literal(1),
  mode: z.literal("live"),
  symbol: listing,
  name: text,
  exchange: text.nullable(),
  standard: z.enum(["IFRS", "US GAAP"]).nullable(),
  observedAt: z.iso.datetime({ offset: true }),
  periodEnds: z.array(fiscalEnd).min(1).max(3),
  lines: z.array(lineSchema).min(1).max(Object.keys(fieldRoutes).length),
  runs: z.array(runSchema).max(3),
  withholding: text.nullable(),
  limitations: z.array(z.strictObject({ route: z.enum([equity + "/profile", cash, income, balance]), reason: text })).max(4),
  providerChecks: z.array(providerCheckSchema).max(3),
});

export type Live = z.infer<typeof schema>;
export type LivePoint = z.infer<typeof pointSchema>;
export type LiveLine = z.infer<typeof lineSchema>;

function assertEvidence(valid: boolean, reason: string): asserts valid {
  if (!valid) throw new Error(reason);
}

function unique(values: readonly string[]) {
  return new Set(values).size === values.length;
}

function exactScale(values: readonly string[]) {
  return Math.max(...values.map((value) => value.split(".")[1]?.length ?? 0));
}

function scaledInteger(value: string, scale: number) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole + fraction.padEnd(scale, "0"));
}

function formatExact(value: bigint, scale: number) {
  const sign = value < 0n ? "-" : "";
  const digits = (value < 0n ? -value : value).toString().padStart(scale + 1, "0");
  if (!scale) return sign + digits;
  const whole = digits.slice(0, -scale);
  const fraction = digits.slice(-scale).replace(/0+$/u, "");
  return sign + whole + (fraction ? "." + fraction : "");
}

function compareCashAmounts(operating: string, capex: string, fcf: string) {
  const scale = exactScale([operating, capex, fcf]);
  const reconstructed = scaledInteger(operating, scale) + scaledInteger(capex, scale);
  const residual = scaledInteger(fcf, scale) - reconstructed;
  return {
    reconstructed: formatExact(reconstructed, scale),
    residual: formatExact(residual, scale),
    agrees: residual === 0n,
  };
}

function sameAmount(value: string, expected: string) {
  const scale = exactScale([value, expected]);
  return scaledInteger(value, scale) === scaledInteger(expected, scale);
}

function validateLines(view: Live) {
  const query = new URLSearchParams({ limit: "5", period: "annual", provider: "fmp", symbol: view.symbol });
  const currencies = new Map<string, string | null>();
  const failedRoutes = new Set(view.limitations.map((limitation) => limitation.route));
  for (const line of view.lines) {
    const route = fieldRoutes[line.id];
    assertEvidence(!failedRoutes.has(route) && line.points.some((point) => point.exact !== null), "The statement source is unavailable.");
    assertEvidence(line.points.length === view.periodEnds.length, "A statement line has inconsistent fiscal periods.");
    for (const [index, point] of line.points.entries()) {
      assertEvidence(point.field === line.id && point.source === route + "?" + query, "A statement amount has inconsistent source identity.");
      assertEvidence(point.periodEnd === view.periodEnds[index], "A statement amount has an inconsistent fiscal period.");
      assertEvidence(point.provider === (point.exact === null ? null : Number(point.exact)), "A plotted statement amount differs from its source value.");
      const key = route + "/" + point.periodEnd;
      assertEvidence(!currencies.has(key) || currencies.get(key) === point.currency, "Amounts from one statement row have different currencies.");
      currencies.set(key, point.currency);
    }
  }
}

function validateRuns(view: Live) {
  assertEvidence(unique(view.runs.map((run) => run.periodEnd)), "A fiscal period has duplicate model decisions.");
  assertEvidence(view.runs.length === view.periodEnds.length || view.withholding !== null, "A missing model decision requires a reason.");
  assertEvidence(view.runs.length === 0 || (view.standard !== null && view.exchange !== null), "A model decision lacks an established accounting basis or listing.");
  for (const run of view.runs) {
    assertEvidence(view.periodEnds.includes(run.periodEnd), "A model decision refers to an unselected period.");
    assertEvidence((run.status === "withheld") === (run.value === null), "A model decision conflicts with its amount.");
    assertEvidence(run.status === "verified" || run.reason !== null, "A model decision requires a reason.");
    const index = view.periodEnds.indexOf(run.periodEnd);
    const currencies = new Set(view.lines.flatMap(({ points }) => points[index].currency ?? []));
    assertEvidence(currencies.size === 1 || (currencies.size === 0 && run.value === null),
      "A model decision lacks one consistent reporting currency.");
  }
}

type CashOperands =
  | { reason: string }
  | { operating: string; capex: string; reported: string; currency: string };

function cashOperands(view: Live, index: number): CashOperands {
  const pointFor = (id: Field) => view.lines.find((line) => line.id === id)?.points[index];
  const operating = pointFor("operating_cash_flow");
  const capex = pointFor("capital_expenditure");
  const reported = pointFor("free_cash_flow");
  if (!operating || !capex || !reported || operating.exact === null || capex.exact === null || reported.exact === null) {
    return { reason: "Operating cash flow, capital expenditure and FMP free cash flow are required." };
  }
  if (!operating.currency || operating.currency !== capex.currency || operating.currency !== reported.currency) {
    return { reason: "The three amounts require one stated reporting currency." };
  }
  if (scaledInteger(capex.exact, exactScale([capex.exact])) > 0n) {
    return { reason: "The reported capital expenditure is positive. The check requires a signed cash outflow or zero." };
  }
  return { operating: operating.exact, capex: capex.exact, reported: reported.exact, currency: operating.currency };
}

function validateProviderChecks(view: Live) {
  const checks = new Map(view.providerChecks.map((check) => [check.periodEnd, check]));
  assertEvidence(checks.size === view.providerChecks.length && [...checks.keys()].every((end) => view.periodEnds.includes(end)), "A cash flow check has an inconsistent fiscal period.");
  for (const [index, end] of view.periodEnds.entries()) {
    const amounts = cashOperands(view, index);
    const check = checks.get(end);
    if ("reason" in amounts) {
      assertEvidence(check === undefined, "A cash flow check has unavailable operands.");
      continue;
    }
    assertEvidence(!!check, "A cash flow check is missing for the reported operands.");
    assertEvidence(check.currency === amounts.currency && check.operatingCashFlow === amounts.operating &&
      check.capitalExpenditure === amounts.capex && check.reported === amounts.reported, "A cash flow check refers to different source amounts.");
    const comparison = compareCashAmounts(amounts.operating, amounts.capex, amounts.reported);
    assertEvidence(sameAmount(check.calculated, comparison.reconstructed) && sameAmount(check.delta, comparison.residual) &&
      check.status === (comparison.agrees ? "pass" : "difference"), "The cash flow check differs from the exact source calculation.");
  }
}

export function validateLive(data: unknown, symbol: string): Live {
  const view = schema.parse(data);
  const observedDate = new Date(view.observedAt).toISOString().slice(0, 10);
  assertEvidence(view.symbol === symbol.trim().toUpperCase(), "The live response identifies a different listing.");
  assertEvidence(view.periodEnds.every((end, index) => end <= observedDate && (index === 0 || end > view.periodEnds[index - 1])), "Fiscal periods are unordered or incomplete.");
  assertEvidence(unique(view.lines.map((line) => line.id)), "The statement includes duplicate financial lines.");
  assertEvidence(unique(view.limitations.map((limitation) => limitation.route)), "The statement includes duplicate source limitations.");
  validateLines(view);
  validateRuns(view);
  validateProviderChecks(view);
  return view;
}

export function cashCheck(view: Live, index: number): { status: "match" | "difference" | "unavailable"; equation: string } {
  const amounts = cashOperands(view, index);
  if ("reason" in amounts) return { status: "unavailable", equation: amounts.reason };
  const { reconstructed, residual, agrees } = compareCashAmounts(amounts.operating, amounts.capex, amounts.reported);
  const signedResidual = residual === "0" || residual.startsWith("-") ? residual : "+" + residual;
  return {
    status: agrees ? "match" : "difference",
    equation: `Operating cash flow ${amounts.operating} + signed capital expenditure (${amounts.capex}) = ${reconstructed} ${amounts.currency}. FMP free cash flow ${amounts.reported} − ${reconstructed} = ${signedResidual} ${amounts.currency} residual.`,
  };
}
