import isEqual from "lodash.isequal";
import { researchChartEligibility, researchWidgets } from "../research";
import {
  accepts,
  fred,
  isNative,
  validDefinition,
  type Grant,
  type InstalledDefinition,
  type LocalId,
} from "./mappings";
import { nativePlan, reusePlan, validSubject } from "./transferInputs";
import type {
  Choice,
  ConfirmedPlan,
  Definition,
  Failure,
  Inputs,
  Plan,
  Result,
  Selection,
  Transfer,
} from "./types";

export type TransferContext = Readonly<{
  catalog: readonly InstalledDefinition[];
  accessRevision: string;
  localAccess: Partial<Record<LocalId, Grant>>;
}>;

const localTitles = { "chart-editor": "Chart editor", ...researchWidgets };
type Option = {
  choice: Choice;
  failure: Failure | null;
  definition?: InstalledDefinition;
};
const messages: Record<string, string> = {
  denied: "Access to this destination is unavailable.",
  changed:
    "The installed widget parameters no longer match the supported mapping.",
  incompatible: "This destination requires a verified compatible subject.",
  missing: "Select observations to open this view.",
};

function option(
  destination: Choice["destination"],
  title: string,
  revision: string | null,
  failure: Failure | null,
): Option {
  return {
    choice: {
      destination,
      title,
      definitionRevision: revision,
      unavailableReason: failure ? messages[failure] : null,
    },
    failure,
  };
}

function compatible(source: Selection, definition: InstalledDefinition) {
  const subject = source.subject;
  if (!validSubject(subject) || !isNative(definition.id)) return false;
  if (
    definition.id === fred &&
    (subject.kind !== "series" || subject.dataset.toLowerCase() !== "fred")
  )
    return false;
  if (definition.id !== fred && subject.kind === "series") return true; // An explicit equity proxy is still required.
  const symbol =
    subject.kind === "listing" ? subject.symbol : subject.seriesKey;
  return accepts(
    definition.parameters.find((p) => p.name === "symbol")!,
    symbol,
    definition.id,
  );
}

function nativeOptions(source: Selection, catalog: readonly Definition[]) {
  const options: Option[] = [];
  for (const def of catalog) {
    if (
      !isNative(def.id) ||
      !def.discoverable ||
      catalog.filter((d) => d.id === def.id).length !== 1
    )
      continue;
    const failure = !def.available
      ? "denied"
      : !validDefinition(def.id, def)
        ? "changed"
        : !compatible(source, def)
          ? "incompatible"
          : null;
    options.push({
      ...option(def.id, def.title, def.revision, failure),
      definition: def,
    });
  }
  return options;
}

function localOptions(
  source: Selection,
  access: TransferContext["localAccess"],
) {
  const options: Option[] = [];
  for (const id of Object.keys(localTitles) as LocalId[]) {
    const grant = access[id];
    if (!grant?.discoverable) continue;
    const failure = !grant.available
      ? "denied"
      : !validSubject(source.subject)
        ? "incompatible"
        : !source.rows.length
          ? "missing"
          : null;
    const local = option(id, localTitles[id], null, failure);
    if (!failure && id === "research-chart") {
      const eligibility = researchChartEligibility(source.rows);
      if (eligibility.status === "unavailable") {
        local.failure = "incompatible";
        local.choice = {
          ...local.choice,
          unavailableReason: eligibility.reason,
        };
      }
    }
    options.push(local);
  }
  return options;
}

function resolve(
  source: Selection,
  choice: Choice,
  edits: Inputs,
  context: TransferContext,
): Result<Plan> {
  const options = isNative(choice.destination)
    ? nativeOptions(source, context.catalog)
    : localOptions(source, context.localAccess);
  const match = options.find(
    (o) => o.choice.destination === choice.destination,
  );
  if (!match) return { ok: false, reason: "missing" };
  if (!context.accessRevision) return { ok: false, reason: "denied" };
  if (match.failure) return { ok: false, reason: match.failure };
  if (match.choice.definitionRevision !== choice.definitionRevision)
    return { ok: false, reason: "changed" };
  if (match.definition && isNative(choice.destination))
    return nativePlan(
      source,
      choice.destination,
      match.definition,
      edits,
      context.accessRevision,
    );
  if (Object.keys(edits).length) return { ok: false, reason: "invalid" };
  return {
    ok: true,
    value: reusePlan(source, choice.destination, context.accessRevision),
  };
}

type PreviewRecord = { choice: Choice; edits: Inputs; snapshot: Plan };

export function createTransfer(readContext: () => TransferContext) {
  const previews = new WeakMap<Plan, PreviewRecord>();
  return {
    discover(source: Selection, catalog?: readonly Definition[]) {
      const current = readContext();
      if (!current.accessRevision) return [];
      // An optional library subset narrows the active, authorized catalog.
      const active = catalog
        ? current.catalog.filter((d) => catalog.some((c) => isEqual(c, d)))
        : current.catalog;
      return [
        ...nativeOptions(source, active),
        ...localOptions(source, current.localAccess),
      ].map((o) => o.choice);
    },
    preview(source: Selection, choice: Choice, edits: Inputs): Result<Plan> {
      const result = resolve(source, choice, edits, readContext());
      if (result.ok)
        previews.set(
          result.value,
          structuredClone({ choice, edits, snapshot: result.value }),
        );
      return result;
    },
    confirm(plan: Plan): Result<ConfirmedPlan> {
      const record = previews.get(plan);
      if (!record || !isEqual(plan, record.snapshot))
        return { ok: false, reason: "changed" };
      const current = resolve(
        plan.source,
        record.choice,
        record.edits,
        readContext(),
      );
      if (!current.ok) return current;
      if (!isEqual(current.value, record.snapshot))
        return { ok: false, reason: "changed" };
      if (current.value.missing.length) return { ok: false, reason: "missing" };
      return {
        ok: true,
        value: {
          ...structuredClone(current.value),
          accepted: true,
          missing: [],
        },
      };
    },
  } satisfies Transfer & { confirm(plan: Plan): Result<ConfirmedPlan> };
}
