import type { WidgetT } from "~/components/types";
import {
  type DocumentProjection,
  projectDocuments,
} from "~/lib/eventsDocuments/evidence";
import {
  eventsDocumentsBindings,
  type KnownEvidence,
  type Receipt,
  type Scope,
} from "~/lib/eventsDocuments/reader";
import { type ReportingTopic, reportingTopic } from "~/lib/monitor/explorationInputs";
import { documentChoices, documentDefinition } from "~/lib/utils/documentTemplateState";

import {
  financialWidgetPolicy,
  validateFinancialQuery,
} from "~/lib/utils/financialQuery";

export function documentQuery(widget: WidgetT) {
  const definition = documentDefinition(widget);
  const policy = financialWidgetPolicy(widget).queryPolicy;
  if (!definition || !policy?.parameters || !Array.isArray(policy.required))
    throw new Error("Document query policy is unavailable.");
  const params = documentChoices(widget);
  validateFinancialQuery(params, policy);
  return { params, kind: definition.kind };
}

export function reportingPlan(topic: ReportingTopic) {
  const { listing, window, page } = topic;
  if (!listing) return null;
  reportingTopic(topic, listing, page);
  const binding = eventsDocumentsBindings.news;
  const policy = binding.queryPolicy;
  const calendar = new Intl.DateTimeFormat("en-CA", {
    timeZone: window.zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const cutoffDate = calendar.format(new Date(window.cutoff));
  const end = window.end < cutoffDate ? window.end : cutoffDate;
  if (end < window.start) return null;
  const earliest = new Date(
    Date.parse(end) - (policy.dateWindow.maxInclusiveDays - 1) * 86400000,
  )
    .toISOString()
    .slice(0, 10);
  const start = window.start > earliest ? window.start : earliest;
  const parameters = {
    provider: "fmp" as const,
    symbol: listing.symbol,
    start_date: start,
    end_date: end,
    page,
    limit: 10,
  };
  validateFinancialQuery(parameters, { ...policy, required: [...policy.required] });
  const scope: Scope<"news"> = {
    provider: "fmp",
    dataset: binding.dataset,
    route: binding.route,
    generation: 1,
    query: { slot: "news", parameters },
  };
  return {
    scope,
    calendar,
    interval: { start, end, cutoff: window.cutoff, zone: window.zone },
  };
}

type NewsReceipt = Exclude<Receipt<KnownEvidence, "news">, { status: "failure" }>;
type Article = DocumentProjection<"news">["items"][number];
type Candidate = { article: Article; instant: string; id: unknown };

// Keep submillisecond source precision when comparing equivalent instants across offsets.
function instantKey(timestamp: string) {
  const utc = new Date(timestamp).toISOString().slice(0, 19);
  const fraction = timestamp.match(/\.(\d+)/)?.[1]?.replace(/0+$/, "") ?? "";
  return `${utc}.${fraction}`;
}

function uniqueArticles(
  candidates: Candidate[],
  links: Set<string>,
  ids: Set<unknown>,
) {
  const articles: Article[] = [];
  candidates.sort((a, b) =>
    a.instant < b.instant ? 1 : a.instant > b.instant ? -1 : 0,
  );
  for (const { article, id } of candidates) {
    const link = article.url ? new URL(article.url) : null;
    if (link) link.hash = "";
    const knownId = (typeof id === "string" && !!id.trim()) || typeof id === "number";
    const duplicate = (knownId && ids.has(id)) || (link && links.has(link.href));
    if (knownId) ids.add(id);
    if (link) links.add(link.href);
    if (!duplicate) articles.push(article);
  }
  return articles;
}

export function reportingArticles(
  receipt: NewsReceipt,
  plan: NonNullable<ReturnType<typeof reportingPlan>>,
) {
  const { start, end, cutoff } = plan.interval;
  const cutoffInstant = instantKey(cutoff);
  const known: Candidate[] = [];
  const unverified: Candidate[] = [];
  let ambiguousCount = 0;
  const { items } = projectDocuments<"news">(receipt);
  for (const article of items) {
    const id =
      receipt.httpStatus === 200
        ? receipt.evidence.originalRows[article.ordinal].id
        : undefined;
    if (!/(Z|[+-]\d\d:\d\d)$/.test(article.date) || article.date.endsWith("-00:00")) {
      ambiguousCount++;
      // UTC−12 is the latest possible instant for this civil time in a geographic zone.
      const civil = article.date.replace(/-00:00$/, "");
      const naive = `${civil}Z`;
      const latest =
        new Date(Date.parse(naive) + 12 * 3600000).toISOString().slice(0, 19) +
        instantKey(naive).slice(19);
      if (
        civil.slice(0, 10) >= start &&
        civil.slice(0, 10) <= end &&
        latest <= cutoffInstant
      )
        unverified.push({ article, id, instant: civil });
      continue;
    }
    const instant = instantKey(article.date);
    const date = plan.calendar.format(new Date(article.date));
    if (instant <= cutoffInstant && date >= start && date <= end)
      known.push({ article, instant, id });
  }
  const links = new Set<string>();
  const ids = new Set<unknown>();
  const rows = uniqueArticles(known, links, ids);
  return {
    rows,
    unverifiedRows: uniqueArticles(unverified, links, ids),
    ambiguousCount,
    hasNextPage:
      items.length === 10 &&
      receipt.scope.query.parameters.page <
        eventsDocumentsBindings.news.queryPolicy.parameters.page.maximum,
  };
}
