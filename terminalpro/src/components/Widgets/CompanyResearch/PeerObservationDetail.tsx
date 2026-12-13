import { useState } from "react";
import { assessEligibility } from "~/lib/companyResearch/eligibility";
import {
  type FinancialEvidence,
  getObservation,
} from "~/lib/companyResearch/financialEnvelope";

const unknown = "Unknown";
function display(value: unknown): string {
  return value == null
    ? unknown
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);
}

export function Observation({ evidence }: { evidence: FinancialEvidence }) {
  const [rowIndex, setRowIndex] = useState(0);
  const [selectedField, setSelectedField] = useState("");
  const currentRowIndex = Math.min(
    rowIndex,
    Math.max(0, evidence.originalRows.length - 1),
  );
  if (rowIndex !== currentRowIndex) setRowIndex(currentRowIndex);
  const fields = [
    ...new Set([
      ...evidence.originalRows.flatMap((row) => Object.keys(row)),
      ...Object.keys(
        evidence.metadata.status === "known" ? evidence.metadata.value.fields : {},
      ),
    ]),
  ];
  const fieldName = fields.includes(selectedField) ? selectedField : fields[0];
  const observation = fieldName
    ? getObservation(evidence, currentRowIndex, fieldName)
    : null;
  if (!observation)
    return (
      <p>No original observations available. Metadata: {evidence.metadata.status}.</p>
    );
  const eligibility = assessEligibility({ applicability: { kind: "unknown" } });
  return (
    <div className="space-y-2">
      <label>
        Original row{" "}
        <select
          aria-label="Original row"
          value={currentRowIndex}
          onChange={(event) => setRowIndex(Number(event.target.value))}
        >
          {evidence.originalRows.map((row, index) => (
            <option key={index} value={index}>
              Row {index + 1} · original row index {index} · source ordinal{" "}
              {display(getObservation(evidence, index, fieldName)?.sourceOrdinal)} ·{" "}
              {display(row.date)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Field{" "}
        <select
          aria-label="Field"
          value={fieldName}
          onChange={(event) => setSelectedField(event.target.value)}
        >
          {fields.map((field) => (
            <option key={field}>{field}</option>
          ))}
        </select>
      </label>
      <dl className="break-words">
        <dt>Original value</dt>
        <dd>{observation.present ? display(observation.value) : "Missing"}</dd>
        <dt>Definition</dt>
        <dd>{display(observation.field?.definition)}</dd>
        <dt>Unit / scale / row currency</dt>
        <dd>
          {display(observation.field?.unit)} / {display(observation.field?.scale)} /{" "}
          {display(observation.currency)}
        </dd>
        <dt>Period basis / value origin</dt>
        <dd>
          {display(observation.field?.period_basis)} /{" "}
          {display(observation.field?.value_origin)}
        </dd>
        <dt>Observation / valuation / publication dates</dt>
        <dd>
          {display(observation.observationDate)} / {display(observation.valuationDate)}{" "}
          / {display(observation.publicationDate)}
        </dd>
        <dt>Financial basis</dt>
        <dd>{display(observation.field?.financial_basis)}</dd>
        <dt>Source ordinal</dt>
        <dd>
          {display(observation.sourceOrdinal)}; original row index{" "}
          {observation.rowIndex}
        </dd>
        <dt>Acquired at</dt>
        <dd>{display(evidence.acquiredAt)}</dd>
        <dt>Eligibility</dt>
        <dd>
          {eligibility.status}: {eligibility.reasons.join(", ")}
        </dd>
      </dl>
      <details>
        <summary>Original row and metadata evidence</summary>
        <pre className="whitespace-pre-wrap break-all">
          {JSON.stringify(
            { row: observation.row, metadata: evidence.metadata },
            null,
            2,
          )}
        </pre>
      </details>
    </div>
  );
}
