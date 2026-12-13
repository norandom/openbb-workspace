export type ObservationRef = Readonly<{
  source: string;
  institution?: string;
  frequency?: string;
  releaseId?: string;
  dataset: string;
  field: string;
  instrument: string;
  period: string;
  basis: string;
  unit: string;
  currency: string | null;
  scale: string;
  revision: string;
  rowId: string;
}>;

export type SourceRow = Readonly<{
  ref: ObservationRef;
  amount: string;
  sourceLink: string;
}>;

type MethodRef = Readonly<{ id: string; digest: string }>;

export type MarkBinding = Readonly<{
  markId: string;
  refs: readonly [ObservationRef, ...ObservationRef[]];
  method: MethodRef | null;
}>;

export type Action =
  | { kind: "inspect"; revision: string; markId: string }
  | { kind: "filter"; revision: string; rowIds: readonly string[] }
  | { kind: "follow"; widgetId: string; revision: string }
  | { kind: "reset" | "back" | "close" };

export type VerifiedDerivation = Readonly<{
  markId: string;
  method: MethodRef;
  methodLink: string;
  inputs: readonly SourceRow[];
  result: string;
  formula: string;
  substitution: string;
  check: "passed" | "failed";
}>;

type Projection = Readonly<{
  rows: readonly SourceRow[];
  rowIds: readonly string[];
  bindings: readonly MarkBinding[];
  derivations?: readonly VerifiedDerivation[];
}>;

type RejectionReason =
  | "duplicate-row"
  | "unresolved-row"
  | "invalid-source"
  | "invalid-binding"
  | "invalid-method"
  | "stale-revision"
  | "missing-mark";

type Rejection = Readonly<{ status: "rejected"; reason: RejectionReason }>;
type ReadyInspection = Readonly<{
  status: "ready";
  revision: string;
  binding: MarkBinding;
  rows: readonly SourceRow[];
  derivation: VerifiedDerivation | null;
}>;
export type Inspection = ReadyInspection | Rejection;

export type SelectionView = Readonly<{
  status: "ready";
  revision: string;
  openingRevision: string;
  rows: readonly SourceRow[];
  included: number;
  excluded: number;
  bindings: readonly MarkBinding[];
  inspector: ReadyInspection | null;
  inspectionExcluded: boolean;
  inspect: (action: Extract<Action, { kind: "inspect" }>) => Inspection;
}>;

const decimal = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
const refFields = {
  source: true,
  institution: true,
  frequency: true,
  releaseId: true,
  dataset: true,
  field: true,
  instrument: true,
  period: true,
  basis: true,
  unit: true,
  currency: true,
  scale: true,
  revision: true,
  rowId: true,
} satisfies Record<keyof ObservationRef, true>;

let editSequence = 0;

function sameRef(left: ObservationRef, right: ObservationRef): boolean {
  return (Object.keys(refFields) as (keyof ObservationRef)[]).every(
    (field) => left[field] === right[field],
  );
}

function rejected(reason: RejectionReason): Rejection {
  return Object.freeze({ status: "rejected", reason });
}

function collectSourceRows(
  rows: readonly SourceRow[],
): Map<string, SourceRow> | Rejection {
  const sources = new Map<string, SourceRow>();
  for (const { ref, amount, sourceLink } of rows) {
    if (sources.has(ref.rowId)) return rejected("duplicate-row");
    if (
      !ref.rowId ||
      !ref.revision ||
      !sourceLink ||
      typeof amount !== "string" ||
      !decimal.test(amount)
    ) {
      return rejected("invalid-source");
    }
    sources.set(
      ref.rowId,
      Object.freeze({ ref: Object.freeze({ ...ref }), amount, sourceLink }),
    );
  }
  return sources;
}

function resolveRows<T>(
  index: ReadonlyMap<string, T>,
  rowIds: readonly string[],
): readonly T[] | Rejection {
  if (new Set(rowIds).size !== rowIds.length) return rejected("duplicate-row");
  const rows: T[] = [];
  for (const rowId of rowIds) {
    const row = index.get(rowId);
    if (!row) return rejected("unresolved-row");
    rows.push(row);
  }
  return Object.freeze(rows);
}

function resolveDerivation(
  binding: MarkBinding,
  rows: readonly SourceRow[],
  evidence: readonly VerifiedDerivation[],
): VerifiedDerivation | null | Rejection {
  if (!binding.method) return evidence.length === 0 ? null : rejected("invalid-method");
  const [proof] = evidence;
  if (
    evidence.length !== 1 ||
    !proof ||
    !proof.method.id ||
    !proof.method.digest ||
    proof.method.id !== binding.method.id ||
    proof.method.digest !== binding.method.digest ||
    proof.check !== "passed" ||
    !proof.methodLink ||
    !proof.formula ||
    !proof.substitution ||
    typeof proof.result !== "string" ||
    !decimal.test(proof.result) ||
    proof.inputs.length !== rows.length ||
    !rows.every((row, i) => sameRow(row, proof.inputs[i]))
  ) {
    return rejected("invalid-method");
  }
  // The financial method owner supplies the verified result and check.
  return Object.freeze({
    ...proof,
    method: Object.freeze({ ...binding.method }),
    inputs: rows,
  });
}

function sameRow(left: SourceRow, right: SourceRow | undefined): boolean {
  return (
    right !== undefined &&
    sameRef(left.ref, right.ref) &&
    left.amount === right.amount &&
    left.sourceLink === right.sourceLink
  );
}

function isRejected(proof: VerifiedDerivation | null | Rejection): proof is Rejection {
  return proof !== null && "status" in proof;
}

function resolveMark(
  revision: string,
  binding: MarkBinding,
  selected: ReadonlyMap<string, SourceRow>,
  evidence: readonly VerifiedDerivation[],
): Inspection {
  const rows = resolveRows(
    selected,
    binding.refs.map(({ rowId }) => rowId),
  );
  if (
    "status" in rows ||
    rows.length === 0 ||
    !rows.every(({ ref }, i) => sameRef(ref, binding.refs[i]))
  ) {
    return rejected("invalid-binding");
  }
  const derivation = resolveDerivation(binding, rows, evidence);
  if (isRejected(derivation)) return derivation;
  const [first, ...rest] = rows;
  const refs = Object.freeze([first.ref, ...rest.map(({ ref }) => ref)] as const);
  const accepted = Object.freeze({
    markId: binding.markId,
    refs,
    method: derivation?.method ?? null,
  });
  return Object.freeze({
    status: "ready",
    revision,
    binding: accepted,
    rows,
    derivation,
  });
}

function indexMarks(
  projection: Projection,
  revision: string,
  selected: ReadonlyMap<string, SourceRow>,
): Map<string, Inspection> {
  const evidence = new Map<string, VerifiedDerivation[]>();
  for (const proof of projection.derivations ?? []) {
    const existing = evidence.get(proof.markId);
    if (existing) existing.push(proof);
    else evidence.set(proof.markId, [proof]);
  }

  const marks = new Map<string, Inspection>();
  for (const binding of projection.bindings) {
    const { markId } = binding;
    const inspection =
      !markId || marks.has(markId)
        ? rejected("invalid-binding")
        : resolveMark(revision, binding, selected, evidence.get(markId) ?? []);
    marks.set(markId, inspection);
  }
  return marks;
}

function projectSelection(
  projection: Projection,
  revision: string,
  openingRevision: string,
  previous?: ReadyInspection,
): SelectionView | Rejection {
  const sources = collectSourceRows(projection.rows);
  if ("status" in sources) return sources;
  const rows = resolveRows(sources, projection.rowIds);
  if ("status" in rows) return rows;
  const selected = new Map(rows.map((row) => [row.ref.rowId, row]));
  const marks = indexMarks(projection, revision, selected);
  const bindings = [...marks.values()].flatMap((mark) =>
    mark.status === "ready" ? [mark.binding] : [],
  );
  const current = previous && marks.get(previous.binding.markId);
  const inspector =
    current?.status === "ready" &&
    current.rows.length === previous?.rows.length &&
    current.rows.every((row, i) => sameRow(row, previous.rows[i]))
      ? current
      : null;
  return Object.freeze({
    status: "ready",
    revision,
    openingRevision,
    rows,
    included: rows.length,
    excluded: sources.size - rows.length,
    bindings: Object.freeze(bindings),
    inspector,
    inspectionExcluded: Boolean(previous && !inspector),
    inspect: (action: Extract<Action, { kind: "inspect" }>) =>
      action.revision === revision
        ? (marks.get(action.markId) ?? rejected("missing-mark"))
        : rejected("stale-revision"),
  });
}

export function createSelection(
  input: Projection & Readonly<{ revision: string }>,
): SelectionView | Rejection {
  return projectSelection(input, input.revision, input.revision);
}

export function reviseSelection(
  view: SelectionView,
  projection: Projection,
  inspection: Inspection | null = view.inspector,
): SelectionView | Rejection {
  const revision = JSON.stringify([view.openingRevision, ++editSequence]);
  const previous =
    inspection?.status === "ready" && inspection.revision === view.revision
      ? inspection
      : undefined;
  return projectSelection(projection, revision, view.openingRevision, previous);
}

export function inspectSelection(
  view: SelectionView,
  action: Extract<Action, { kind: "inspect" }>,
): Inspection {
  return view.inspect(action);
}
