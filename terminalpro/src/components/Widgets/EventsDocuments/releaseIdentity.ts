import { z } from "zod";
import type { CalendarProjection } from "~/lib/eventsDocuments/calendar";
import { normalizeListingSymbol } from "~/lib/eventsDocuments/selection";

const timestamp = z.iso.datetime({ offset: true });
function moment(value: unknown) {
  const result = timestamp.safeParse(value);
  return result.success ? result.data : null;
}

function publicLink(value: unknown) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function releaseIdentity(
  projection: CalendarProjection | undefined,
  symbol: string,
  ordinal: number,
) {
  if (!projection || projection.symbol !== symbol) return;
  const { receipt } = projection;
  if (receipt.httpStatus !== 200 || receipt.scope.query.parameters.symbol !== symbol)
    return;
  const row = projection.rows.find((r) => r.ordinal === ordinal);
  const original = receipt.evidence.originalRows[ordinal];
  if (
    !row ||
    row.generation !== receipt.scope.generation ||
    row.symbol !== symbol ||
    !original ||
    normalizeListingSymbol(original.symbol) !== symbol ||
    row.reportDate !== original.report_date
  )
    return;
  const publishedAt = moment(original.published_at);
  const vintage = moment(original.estimate_vintage);
  const cutoff = receipt.providerRetrievedAt;
  // A retrieval time identifies the receipt. Only explicit publication and vintage can qualify an estimate.
  const eligible =
    publishedAt &&
    vintage &&
    Date.parse(vintage) < Date.parse(publishedAt) &&
    Date.parse(publishedAt) <= Date.parse(cutoff);
  const revision = JSON.stringify([
    receipt.scope.dataset,
    cutoff,
    receipt.scope.query.parameters.start_date,
    receipt.scope.query.parameters.end_date,
  ]);
  const id = JSON.stringify([symbol, row.reportDate, revision, ordinal]);
  return {
    id,
    revision,
    symbol,
    cutoff,
    publishedAt,
    estimateVintage: vintage,
    estimateEligible: Boolean(eligible),
    sourceLink: publicLink(original.release_url),
    targetId: `earnings-release-${encodeURIComponent(id)}`,
  };
}

export type ReleaseIdentity = NonNullable<ReturnType<typeof releaseIdentity>>;
