import { describe, expect, it } from "vitest";
import type { CalendarProjection, CalendarRow } from "~/lib/eventsDocuments/calendar";
import { calendarFields } from "~/lib/eventsDocuments/evidence";
import { readVarianceRun } from "~/lib/eventsDocuments/variance";
import { varianceRequest } from "~/lib/eventsDocuments/varianceRequest";

const values = ["3.6500", "3.37", "7.6441e10", "73926767276"];
const row = {
  symbol: "MSFT", reportDate: "2025-07-30", ordinal: 0, fiscalPeriod: "unknown", timezone: "unknown", confirmationStatus: "unknown",
  fields: Object.fromEntries(calendarFields.map((field, i) => [field, { unit: i < 2 ? "currency_per_share" : "currency", currency: null,
    scale: null, mark: { exactText: values[i], field } }])),
} as unknown as CalendarRow;
const projection = { rows: [row], receipt: {httpStatus: 200, providerRetrievedAt: "2026-11-27T12:00:00Z",
  evidence: { metadata: { value: { fields: row.fields } } }} } as unknown as CalendarProjection;
const sent = varianceRequest(row, projection);

function response() {
  const metrics = ["eps", "revenue"];
  return {
    schema_version: "1", descriptor: {model_id:sent.model_id, method_version:"1", reference_version:"1"},
    run_id: "0".repeat(32), owner_id: "analyst", inputs: structuredClone(sent.inputs), assumptions: sent.assumptions,
    outputs: metrics.map((m, i) => ({ output_id: m + "_variance", value_type: "decimal", unit: i ? "currency" : "currency_per_share",
      value: i ? "2514232724" : "0.28", status: "verified", trace_ids:[m], check_ids:["eligible_inputs." + m + "_variance"], exception_ids:[] })),
    checks: metrics.map((m) => ({rule_id:"eligible_inputs." + m + "_variance", output_ids:[m + "_variance"], status:"pass"})),
    verification: metrics.map((m) => ({output_id:m + "_variance", reference_version:"1", status:"match", explanation:"Independent match"})),
    trace: metrics.map((m) => {
      const amounts = sent.inputs.tables[0].rows.filter((input) => input.metric_id.startsWith(m));
      return {trace_id:m, output_id:m + "_variance", expression:"actual − estimate",
        source_record_ids:amounts.map((input) => input.metric_id),
        substitutions:amounts.map((input) => ({name:input.record_id, value:input.value, ...input.context}))};
    }),
  };
}

describe("signed earnings variance and source binding", () => {
  it("encodes the calendar tokens without rounding and consumes a matching model reference", () => {
    expect(sent.inputs.tables[0].rows.map((field) => field.value)).toEqual(["3.65","3.37","76441000000","73926767276"]);
    expect(readVarianceRun(response(), sent, row, "analyst").results.eps.value).toBe("0.28");
  });

  it("rejects a different owner or source amount and suppresses a failed independent check per output", () => {
    const raw = response();
    expect(() => readVarianceRun(raw, sent, row, "another-owner")).toThrow();
    raw.inputs.tables[0].rows[0].value = "3.66";
    expect(() => readVarianceRun(raw, sent, row, "analyst")).toThrow();
    raw.inputs.tables[0].rows[0].value = "3.65";
    raw.verification[0].status = "mismatch";
    const result = readVarianceRun(raw, sent, row, "analyst");
    expect(result.results.eps.value).toBeUndefined();
    expect(result.results.revenue.value).toBe("2514232724");
    raw.verification[0].status = "match";
    raw.trace[0].substitutions[0].value = "3.66";
    expect(readVarianceRun(raw, sent, row, "analyst").results.eps.value).toBeUndefined();
  });

  it("preserves missing units and out-of-contract decimals without preventing the other pair from being submitted", () => {
    const receipt = structuredClone(projection);
    const source = receipt.rows[0];
    Object.assign(source.fields.eps_actual.mark!, {exactText:"1e-100"});
    if (receipt.receipt.httpStatus !== 200) throw Error("body receipt expected");
    const field = receipt.receipt.evidence.metadata.value.fields.eps_actual!;
    field.unit = null;
    const snapshot = varianceRequest(source, receipt);
    expect(snapshot.inputs.tables[0].rows[0]).toMatchObject({value:null, context:{unit:"unknown"}});
    expect(snapshot.inputs.tables[0].rows[2].value).toBe("76441000000");
  });
});
