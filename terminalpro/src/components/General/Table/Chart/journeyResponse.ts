import isEqual from "lodash.isequal";
import {
  parseFinancialEvidence,
  getObservation,
  type FinancialEvidence,
} from "~/lib/companyResearch/financialEnvelope";
import {
  projectDocuments,
  type DocumentProjection,
} from "~/lib/eventsDocuments/evidence";
import { readNewsBody } from "~/lib/eventsDocuments/reader";
import type { Query } from "~/lib/eventsDocuments/selection";
import { classifyEvidence } from "~/lib/exploration/journey/evidence";
import {
  fred,
  news,
  ratios,
  price,
  validDay,
} from "~/lib/exploration/journey/mappings";
import type { ConfirmedPlan, Stamp } from "~/lib/exploration/journey/types";
import {
  createSelection,
  type SelectionView,
  type SourceRow,
} from "~/lib/exploration/selection";
import { evidenceLink } from "~/lib/exploration/specialist";
import { fredSelection } from "../fredExploration";
import { nativeEdition } from "../nativeEdition";
import { fieldNames, sourceRow } from "../nativeTableRows";
import type { DestinationBinding, ReadResult } from "./journeyAcquisition";

type Numeric = {
  status: "numeric";
  evidence: FinancialEvidence;
  view: SelectionView;
  stamp: Stamp;
};
export type DestinationReceipt =
  | Numeric
  | {
      status: "documents";
      documents: DocumentProjection<"news">;
      revision: string;
    };
function ratioRow(
  evidence: FinancialEvidence,
  field: string,
  index: number,
): SourceRow | undefined {
  if (evidence.metadata.status !== "known") return;
  const meta = evidence.metadata.value;
  const obs = getObservation(evidence, index, field);
  if (
    !obs ||
    obs.field?.value_origin !== "provider_calculation" ||
    !obs.field.unit ||
    !obs.field.scale ||
    !obs.observationDate ||
    typeof obs.row.symbol !== "string" ||
    typeof obs.value !== "number"
  )
    return;
  const ref = {
    instrument: obs.row.symbol,
    dataset: meta.dataset,
    field,
    source: "FMP",
    revision: meta.retrieved_at,
    period: obs.observationDate,
    unit: obs.field.unit,
    scale: String(obs.field.scale),
    currency: obs.currency,
    basis: obs.field.period_basis ?? "Fiscal basis unknown",
    rowId: JSON.stringify([
      meta.dataset,
      obs.row.symbol,
      field,
      obs.observationDate,
      index,
    ]),
  };
  return { ref, amount: String(obs.value), sourceLink: evidenceLink(ref) };
}
function tableSelection(plan: ConfirmedPlan, evidence: FinancialEvidence) {
  if (evidence.metadata.status !== "known") return;
  const meta = evidence.metadata.value;
  const all = evidence.originalRows.map((_, i) => i);
  if (plan.destination === fred && plan.subject.kind === "series")
    return fredSelection(evidence, plan.subject.seriesKey, all);
  const edition = nativeEdition(plan.destination, evidence);
  const fields =
    plan.destination === ratios
      ? Object.keys(meta.fields)
      : edition
        ? fieldNames(edition)
        : [];
  const ordered =
    plan.field && fields.includes(plan.field)
      ? [plan.field, ...fields.filter((field) => field !== plan.field)]
      : fields;
  const rows = ordered.flatMap((field) =>
    all.flatMap((i) => {
      const row = edition
        ? sourceRow(edition, evidence.originalRows[i], i, field)
        : ratioRow(evidence, field, i);
      return row ? [row] : [];
    }),
  );
  const view = createSelection({
    revision: meta.retrieved_at,
    rows,
    rowIds: rows.map((r) => r.ref.rowId),
    bindings: rows.map(({ ref }) => ({ markId: ref.rowId, refs: [ref], method: null })),
  });
  return view.status === "ready" && view.rows.length ? view : undefined;
}
function numericReceipt(plan: ConfirmedPlan, evidence: FinancialEvidence): ReadResult {
  const view = tableSelection(plan, evidence);
  if (!view || evidence.metadata.status !== "known") return { status: "invalid" };
  const meta = evidence.metadata.value;
  const subject = plan.subject;
  if (
    subject.kind === "series" &&
    view.rows.some((row) => row.ref.institution !== subject.institution)
  )
    return { status: "invalid" };
  const selected = view.rows.filter((row) => row.ref.field === plan.field);
  if (plan.field && !selected.length) return { status: "invalid" };
  if (
    selected.some(({ ref }) =>
      (["unit", "currency", "scale", "basis"] as const).some(
        (key) => Object.hasOwn(plan.inputs, key) && plan.inputs[key] !== ref[key],
      ),
    )
  )
    return { status: "invalid" };
  const periods = view.rows.map((r) => r.ref.period).sort();
  const stamp: Stamp = {
    source: plan.destination === fred ? "fred" : "FMP",
    dataset: meta.dataset,
    revision: meta.retrieved_at,
    coverage: { start: periods[0], end: periods[periods.length - 1] },
    cutoff: null,
    availableAsOf: null,
    rows: view.rows.map((r) => r.ref),
  };
  const instrument =
    plan.subject.kind === "listing" ? plan.subject.symbol : plan.subject.seriesKey;
  const decision = classifyEvidence(
    { instrument, source: stamp.source, dataset: meta.dataset, cutoff: null },
    { status: "ready", view, stamp, selectionRevision: view.revision },
    { allowed: true, currentAllowed: true, revision: plan.accessRevision },
  );
  if (decision.status !== "ready") return { status: "invalid" };
  return { status: "numeric", view, stamp, evidence };
}
function matches(
  plan: ConfirmedPlan,
  binding: DestinationBinding,
  evidence: FinancialEvidence,
) {
  if (evidence.metadata.status !== "known") return false;
  const meta = evidence.metadata.value;
  const expectedDataset = binding.dataset;
  const { provider, ...query } = binding.params;
  const { provider: returnedProvider, ...actual } = meta.effective_query;
  const comparable = Object.fromEntries(
    Object.entries(actual).filter(([, v]) => v != null),
  );
  if (
    meta.dataset !==
      (plan.destination === fred ? "economy.fred_series" : expectedDataset) ||
    meta.provider !== provider ||
    (returnedProvider != null && returnedProvider !== provider) ||
    !isEqual(query, comparable)
  )
    return false;
  if (typeof query.limit === "number" && evidence.originalRows.length > query.limit)
    return false;
  const dateField =
    plan.destination === fred || plan.destination === price ? "date" : "period_ending";
  return evidence.originalRows.every((row) => {
    const day = row[dateField];
    return (
      validDay(day) &&
      (!query.start_date || day >= query.start_date) &&
      (!query.end_date || day <= query.end_date) &&
      (row.symbol === query.symbol ||
        ((plan.destination === price || plan.destination === fred) &&
          row.symbol === undefined))
    );
  });
}
export function destinationEvidence(
  plan: ConfirmedPlan,
  binding: DestinationBinding,
  body: string,
): ReadResult {
  try {
    if (plan.destination === news) {
      const receipt = readNewsBody(binding.params as Query<"news">["parameters"], body);
      if (!receipt) return { status: "invalid" };
      if (receipt.status === "empty") return { status: "empty" };
      return {
        status: "documents",
        documents: projectDocuments(receipt),
        revision: receipt.providerRetrievedAt,
      };
    }
    const evidence = parseFinancialEvidence(binding.widget.id, JSON.parse(body));
    if (!matches(plan, binding, evidence)) return { status: "invalid" };
    if (!evidence.originalRows.length) return { status: "empty" };
    return numericReceipt(plan, evidence);
  } catch {
    return { status: "invalid" };
  }
}
