import isEqual from "lodash.isequal";
import { news, price } from "~/lib/exploration/journey/mappings";
import {
  createTransfer,
  type TransferContext,
} from "~/lib/exploration/journey/transfer";
import type { ConfirmedPlan, Inputs } from "~/lib/exploration/journey/types";
import { useBackendConnectorStore } from "~/lib/state/backendConnector";
import { companyMemberFailure } from "../NavBar/companyGroupSafety";
import {
  createSourceKey,
  matchBinding,
} from "../NavBar/companySelection.contract";
import {
  checkedBinding,
  readDestination,
  type DestinationBinding,
  type ReadResult,
} from "./journeyAcquisition";
import type { DestinationReceipt } from "./journeyResponse";
import type { FollowOpening } from "./MonitorFollowContext";

export type MemberId = typeof news | typeof price;
export type FollowRead = {
  readContext: () => TransferContext;
  sourceId?: string;
  groupId: string;
};
export type ConfirmedMember = {
  opening: FollowOpening;
  binding: DestinationBinding;
  receipt: DestinationReceipt;
};

export function memberPlan(
  opening: FollowOpening,
  id: MemberId,
  read: FollowRead,
  edits: Inputs,
) {
  const planner = createTransfer(read.readContext);
  const choice = planner
    .discover(opening.selection)
    .find((c) => c.destination === id);
  if (!choice || choice.unavailableReason) return;
  const preview = planner.preview(opening.selection, choice, edits);
  if (!preview.ok) return;
  const plan = planner.confirm(preview.value);
  if (!plan.ok) return;
  return plan.value;
}
export function memberBinding(
  plan: ConfirmedPlan,
  { sourceId, readContext, groupId }: FollowRead,
) {
  if (!sourceId) return;
  const source = useBackendConnectorStore.getState().getApiSourceById(sourceId);
  const binding = checkedBinding({
    plan,
    context: readContext(),
    opening: plan.source,
    source,
    stepId: groupId + "-" + plan.destination,
  });
  if (!binding || !source) return;
  const raw = source.widgets?.[plan.destination];
  const sourceKey = createSourceKey(
    sourceId,
    new URL(source.url, window.location.origin).href,
  );
  if (!raw || !sourceKey || raw.runButton || plan.subject.kind !== "listing")
    return;
  const params = binding.widget.params ?? [];
  const candidate = {
    ...raw,
    sourceKey,
    provider: binding.params.provider,
    params,
  };
  const symbols = params.filter((p) => p.paramName === "symbol");
  const eligible =
    plan.destination === price
      ? !!matchBinding(candidate)
      : plan.destination === news &&
        raw.type === "company_documents" &&
        raw.endpoint === "/api/v1/news/company" &&
        symbols.length === 1 &&
        symbols[0].show === true &&
        symbols[0].type === "text" &&
        !symbols[0].multiple;
  const failure = companyMemberFailure(
    {
      widgetId: binding.widget.id,
      sourceKey,
      provider: binding.params.provider,
      eligible,
      symbolBindingIds: symbols.map(() => groupId),
      hasCompetingTickerBinding: params.some((p) => p.paramName === "ticker"),
    },
    { sourceKey },
    groupId,
  );
  if (!failure) return binding;
}
export async function acquireMember(
  opening: FollowOpening,
  plan: ConfirmedPlan,
  read: FollowRead,
  isCurrent: () => boolean,
  request: AbortSignal,
): Promise<ConfirmedMember | ReadResult["status"]> {
  const { research, selection } = opening.frame;
  const signal = AbortSignal.any([research.signal, request]);
  const binding = () =>
    isCurrent() && !signal.aborted ? memberBinding(plan, read) : undefined;
  const authorize = () =>
    research.authorize("dated-evidence", selection.rows, signal);
  try {
    if (!binding() || !(await authorize())) return "denied";
    const receipt = await readDestination(
      plan,
      binding,
      signal,
      undefined,
      true,
    );
    if (receipt.status !== "numeric" && receipt.status !== "documents")
      return receipt.status;
    if (!(await authorize())) return "denied";
    const checked = binding();
    return checked ? { binding: checked, receipt, opening } : "changed";
  } catch {
    return "temporary";
  }
}

function edition(receipt: DestinationReceipt) {
  const evidence =
    receipt.status === "numeric"
      ? receipt.evidence
      : receipt.documents.receipt.httpStatus === 200
        ? receipt.documents.receipt.evidence
        : undefined;
  if (evidence?.metadata.status !== "known") return;
  // Retrieval time records this read. The query, rows and financial metadata establish equivalence.
  const { retrieved_at, ...metadata } = evidence.metadata.value;
  return { kind: receipt.status, metadata, rows: evidence.originalRows };
}

export async function verifyDetached(
  member: ConfirmedMember,
  read: FollowRead,
  scope: AbortController,
) {
  const { frame } = member.opening;
  const branch = new AbortController();
  const research = frame.research.independent?.(branch) ?? frame.research;
  const opening = { ...member.opening, frame: { ...frame, research } };
  try {
    const current = await acquireMember(
      opening,
      member.binding.plan,
      read,
      () => !scope.signal.aborted,
      scope.signal,
    );
    if (typeof current === "string") return current;
    // The destination must still deliver this edition before a detached view can restore it.
    const previous = edition(member.receipt);
    return previous && isEqual(previous, edition(current.receipt))
      ? member
      : "changed";
  } finally {
    branch.abort();
  }
}
