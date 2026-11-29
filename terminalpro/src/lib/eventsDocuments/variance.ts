import { z } from "zod";
import { exactDecimalSign, compareStoryDecimals, normalizedStoryTimestamp } from "../modeling/storyContract";
import { runId } from "../modeling/contract";
import type { CalendarRow } from "./calendar";
import type { ChartMeasure } from "./selection";
import { earningsModel, earningsSchema, type VarianceRequest } from "./varianceRequest";

const ids = z.array(z.string());
const runSchema = z.object({
  schema_version: z.literal("1"), run_id: runId, owner_id: z.string(),
  descriptor: z.object({ model_id: z.literal(earningsModel), method_version: z.literal("1"), reference_version: z.literal("1") }),
  assumptions: z.object({ effective_date: z.string(), assumptions: z.array(z.unknown()).length(0) }),
  inputs: z.object({
    schema_id: z.literal(earningsSchema),
    provenance: z.object({ origin: z.literal("user_supplied"), source: z.literal("fmp.earnings_calendar"),
      retrieved_at: z.string(), query: z.array(z.tuple([z.string(), z.string()])) }),
    tables: z.tuple([z.object({ table_id: z.literal("earnings_row"), rows: z.array(z.object({
      record_id: z.string(), metric_id: z.string(), entity_id: z.string(), observation_date: z.string(),
      source_record_id: z.string(), category: z.string(), value: z.string().nullable(),
      context: z.object({ unit: z.string(), currency: z.string().nullable(), scale: z.number(), basis: z.string(),
        fiscal_period: z.string().nullish() }),
    })).length(4) })]),
  }),
  outputs: z.array(z.object({ output_id: z.string(), status: z.enum(["verified", "unverified", "withheld"]),
    value_type: z.literal("decimal"), value: z.string().nullable(), unit: z.string(), reason: z.string().nullish(),
    trace_ids: ids, check_ids: ids, exception_ids: ids })).length(2),
  checks: z.array(z.object({ rule_id: z.string(), status: z.string(), output_ids: ids })),
  trace: z.array(z.object({ trace_id: z.string(), output_id: z.string(), expression: z.string(),
    source_record_ids: ids, substitutions: z.array(z.object({ name: z.string(), value: z.string(), unit: z.string(), currency: z.string().nullable(), scale: z.number().int() })) })),
  verification: z.array(z.object({ output_id: z.string(), status: z.string(), reference_version: z.string(), explanation: z.string() })),
});

export function formatVariance(value: string) {
  const [whole, fraction] = value.split(".");
  const grouped = whole.replace(/(\d)(?=(\d{3})+$)/g, "$1,");
  return fraction === undefined ? grouped : grouped + "." + fraction;
}

export type Finding = { value?: string; outcome?: string; reason?: string; formula?: string; reference?: string };
export type VarianceRun = { id: string; results: Record<ChartMeasure, Finding> };
type Run = z.infer<typeof runSchema>;

function matchesInputs(run: Run, sent: VarianceRequest) {
  const source = sent.inputs.provenance;
  const received = run.inputs.provenance;
  if (run.assumptions.effective_date !== sent.assumptions.effective_date ||
      normalizedStoryTimestamp(source.retrieved_at) !== normalizedStoryTimestamp(received.retrieved_at) ||
      !source.query.every(([k, v]) => received.query.some(([key, value]) => k === key && v === value))) return false;
  return sent.inputs.tables[0].rows.every((expected) => {
    const row = run.inputs.tables[0].rows.find((entry) => entry.record_id === expected.record_id);
    return row && row.category === expected.category && row.metric_id === expected.metric_id &&
      row.entity_id === expected.entity_id && row.observation_date === expected.observation_date &&
      row.source_record_id === expected.source_record_id && row.value === expected.value &&
      row.context.unit === expected.context.unit && row.context.currency === expected.context.currency &&
      row.context.scale === expected.context.scale && row.context.basis === expected.context.basis &&
      (row.context.fiscal_period ?? null) === (expected.context.fiscal_period ?? null);
  });
}

function checkedFinding(run: Run, row: CalendarRow, measure: ChartMeasure): Finding {
  const id = measure + "_variance";
  const output = run.outputs.find((item) => item.output_id === id);
  const actual = row.fields[`${measure}_actual`], estimate = row.fields[`${measure}_consensus`];
  if (!actual.mark || !estimate.mark) return { reason: "Both actual and FMP estimate are required." };
  if (actual.unit !== estimate.unit || actual.currency !== estimate.currency || actual.scale !== estimate.scale) {
    return { reason: "Actual and FMP estimate have different unit, currency or scale metadata." };
  }
  if (!output || output.status !== "verified") return { reason: output?.reason ?? "Independent verification is unavailable." };
  const reference = run.verification.find((item) => item.output_id === id && item.status === "match" &&
    item.reference_version === run.descriptor.reference_version);
  const trace = run.trace.find((item) => item.output_id === id && output.trace_ids.includes(item.trace_id));
  const checks = output.check_ids.includes("eligible_inputs." + id) && output.check_ids.every((rule) =>
    run.checks.some((check) => check.rule_id === rule && check.status === "pass" && check.output_ids.includes(id)));
  const operands = run.inputs.tables[0].rows;
  const bound = [actual.mark, estimate.mark].every((mark) => trace?.source_record_ids.includes(mark.field) &&
    trace.substitutions.some((item) => item.name === mark.field && item.unit === actual.unit && item.currency === actual.currency &&
      item.scale === operands.find((operand) => operand.metric_id === mark.field)?.context.scale && compareStoryDecimals(item.value, mark.exactText) === 0));
  const sign = output.value === null ? undefined : exactDecimalSign(output.value);
  if (!reference || !trace || !checks || !bound || output.exception_ids.length || sign === undefined || output.unit !== actual.unit)
    return { reason: "The model result lacks a matching independent check or operand trace." };
  return { value: output.value!, outcome: sign === 0 ? "In line" : sign > 0 ? "Above estimate" : "Below estimate",
    formula: trace.expression, reference: reference.explanation };
}

export function readVarianceRun(raw: unknown, sent: VarianceRequest, row: CalendarRow, owner: string): VarianceRun {
  const run = runSchema.parse(raw);
  if (run.owner_id !== owner || !matchesInputs(run, sent)) throw new Error("The model run belongs to different earnings inputs.");
  return { id: run.run_id, results: { eps: checkedFinding(run, row, "eps"), revenue: checkedFinding(run, row, "revenue") } };
}
