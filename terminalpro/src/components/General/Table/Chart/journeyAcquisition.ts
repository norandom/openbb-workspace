import isEqual from "lodash.isequal";
import type { WidgetT } from "~/components/types";
import { documentQuery } from "~/components/Widgets/CompanyDocuments/documentQuery";
import {
  installedFailures,
  type InstalledFailureCode,
} from "~/lib/eventsDocuments/reader";
import { fetchWithToken } from "~/lib/api";
import { installedCatalog } from "~/lib/exploration/journey/catalog";
import { isNative, news, validDefinition } from "~/lib/exploration/journey/mappings";
import type { TransferContext } from "~/lib/exploration/journey/transfer";
import { nativePlan } from "~/lib/exploration/journey/transferInputs";
import type { ConfirmedPlan, Inputs, Selection } from "~/lib/exploration/journey/types";
import { financialWidgetPolicy } from "~/lib/utils/financialQuery";
import type { Source } from "~/lib/state/backendConnector";
import {
  createWidgetEndpoint,
  createParamDefs,
  cleanSearchParams,
} from "~/lib/utils/widgetParams";
import { getTableQueryOptions } from "../tableQueryOptions";
import { destinationEvidence, type DestinationReceipt } from "./journeyResponse";

export type BindingArgs = {
  plan: ConfirmedPlan;
  opening?: Selection;
  context: TransferContext;
  source?: Source;
  stepId?: string;
};
export function controlEdits(plan: ConfirmedPlan, names: readonly string[]): Inputs {
  return Object.fromEntries(
    Object.entries(plan.inputs).filter(
      ([key]) =>
        names.includes(key) ||
        key === "proxy" ||
        (key === "window" && names.includes("start_date")),
    ),
  );
}
function parameterValues(plan: ConfirmedPlan, names: readonly string[]) {
  const values = {
    ...plan.inputs,
    symbol:
      plan.subject.kind === "listing" ? plan.subject.symbol : plan.subject.seriesKey,
    start_date: plan.inputs.window?.start,
    end_date: plan.inputs.window?.end,
  };
  return Object.fromEntries(
    names.flatMap((name) => {
      const value = values[name as keyof typeof values];
      return value == null ? [] : [[name, value]];
    }),
  );
}
function definitionFor({ plan, opening, context, source }: BindingArgs) {
  const id = plan.destination;
  if (
    !isNative(id) ||
    !source ||
    !isEqual(opening, plan.source) ||
    !context.accessRevision ||
    context.accessRevision !== plan.accessRevision
  )
    return;
  const def = context.catalog.find((d) => d.id === id);
  if (
    !def?.available ||
    !def.discoverable ||
    !validDefinition(id, def) ||
    def.revision !== plan.definitionRevision
  )
    return;
  const installed = installedCatalog(source, (key) => ({
    available: true,
    discoverable: key === id,
  }))[0];
  if (!isEqual(def, installed)) return;
  const names = def.parameters.map((p) => p.name);
  const recomputed = nativePlan(
    plan.source,
    id,
    def,
    controlEdits(plan, names),
    context.accessRevision,
  );
  if (
    !recomputed.ok ||
    recomputed.value.missing.length ||
    !isEqual(plan.inputs, recomputed.value.inputs) ||
    !isEqual(plan.subject, recomputed.value.subject) ||
    plan.field !== recomputed.value.field
  )
    return;
  return names;
}
function createBinding(args: BindingArgs) {
  const { plan, source } = args;
  const names = definitionFor(args);
  const raw = source?.widgets?.[plan.destination];
  if (!names || !source || !raw || typeof raw.endpoint !== "string") return;
  const base = new URL(source.url, window.location.origin);
  if (
    !["http:", "https:"].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  )
    return;
  const endpoint = createWidgetEndpoint(
    base.href.replace(/\/$/, "") + raw.endpoint,
    source.endpointHeaders ?? [],
  );
  if (!endpoint || (raw.type !== "table" && raw.type !== "company_documents")) return;
  const values = parameterValues(plan, names);
  const data = {
    table: raw.data?.table as NonNullable<WidgetT["data"]>["table"],
    dataKey: raw.data?.dataKey,
    financialQueryPolicy: financialWidgetPolicy(raw).queryPolicy,
  };
  const widget: WidgetT = {
    data,
    name: raw.name,
    type: raw.type,
    external: true,
    id: args.stepId ?? "temporary",
    // The Workspace WidgetId union describes built-ins. definitionFor checks the external catalog identity.
    widgetId: raw.widgetId as WidgetT["widgetId"],
    params: createParamDefs(raw),
    sourceId: source.id,
    endpoint,
    storage: { params: values },
    exportable: false,
  };
  const options = getTableQueryOptions(
    widget,
    undefined,
    names.includes("period"),
    () => {},
  );
  const params =
    plan.destination === news
      ? documentQuery(widget).params
      : (options.params ?? values);
  if (!options.url || Object.keys(endpoint.query ?? {}).some((k) => names.includes(k)))
    return;
  const url = cleanSearchParams(options.url, { ...endpoint.query, ...params });
  return {
    plan,
    widget,
    params: values,
    url,
    headers: options.endpointHeaders,
    sourceId: source.id,
    dataset: raw.endpoint.slice("/api/v1/".length),
  };
}
export function checkedBinding(args: BindingArgs) {
  try {
    return createBinding(args);
  } catch {
    return undefined;
  }
}
export type DestinationBinding = NonNullable<ReturnType<typeof checkedBinding>>;
export type ReadBinding = () => DestinationBinding | undefined;
export type ReadResult =
  | DestinationReceipt
  | { status: "changed" | "denied" | "empty" | "invalid" | "temporary" | "cutoff" };
function failedResponse(status: number, body: string, provider: unknown): ReadResult {
  try {
    const failure = JSON.parse(body);
    if (failure?.code && Object.hasOwn(installedFailures, failure.code)) {
      const code = failure.code as InstalledFailureCode;
      if (code === "authentication" || code === "entitlement")
        return { status: "denied" };
      const [expected, retryable] = installedFailures[code];
      if (
        status !== expected ||
        (failure.provider !== provider && failure.provider !== null) ||
        failure.retryable !== retryable
      )
        return { status: "invalid" };
      return { status: retryable ? "temporary" : "invalid" };
    }
  } catch {
    // A gateway may have no financial error envelope.
  }
  return { status: [408, 429, 503, 504].includes(status) ? "temporary" : "invalid" };
}
export async function readDestination(
  plan: ConfirmedPlan,
  read: ReadBinding,
  signal: AbortSignal,
  transport = fetchWithToken,
  separateCurrent = false,
): Promise<ReadResult> {
  const opening = read();
  if (!opening || !isEqual(plan, opening.plan) || signal.aborted)
    return { status: "changed" };
  if (plan.inputs.cutoff && !separateCurrent) return { status: "cutoff" };
  const current = () => {
    const now = read();
    return (
      !signal.aborted &&
      now?.sourceId === opening.sourceId &&
      now?.url === opening.url &&
      isEqual(now?.headers, opening.headers)
    );
  };
  try {
    const response = await transport(
      opening.url,
      { headers: opening.headers, cache: "no-store", redirect: "error" },
      signal,
    );
    if (!current()) return { status: "changed" };
    if ([401, 403].includes(response.status)) return { status: "denied" };
    if (response.status === 204) return { status: "empty" };
    const body = await response.text();
    if (!current()) return { status: "changed" };
    if (!response.ok)
      return failedResponse(response.status, body, opening.params.provider);
    return destinationEvidence(plan, opening, body);
  } catch {
    return { status: !current() ? "changed" : "temporary" };
  }
}
