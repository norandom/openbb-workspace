import type { SpecialistSource } from "~/lib/exploration/recipe";
import type { SourceRow } from "~/lib/exploration/selection";
import { evidenceLink } from "~/lib/exploration/specialist";
import type { Live, LivePoint } from "./live";
import type { DisplayPoint } from "./snapshot";
import { sapReportLink } from "./Values";

type AnnualSource = SpecialistSource & { widget: "issuer_annual_review" };

export type AnnualEvidence = {
  source: AnnualSource;
  rows: SourceRow[];
  title: string;
  issuer: string;
};

type Archive = {
  issuer: string;
  symbol?: string;
  periodEnds?: readonly string[];
  digest: string;
  frozen: string;
  unit: string;
};
type Series = { id: string; label: string };
type Edition = {
  issuer: string;
  symbol: string;
  cutoff: string;
  revision: string;
  currency: string;
  scale: string;
};
type Value = {
  amount: string;
  link: string;
  dataset: string;
  field: string;
  period: string;
  provider: string;
};

function row(e: Edition, v: Value): SourceRow {
  const ref = {
    source: v.provider,
    institution: e.issuer,
    frequency: "annual",
    dataset: v.dataset,
    field: v.field,
    instrument: e.symbol,
    period: v.period,
    basis: "reported actual",
    unit: "currency",
    currency: e.currency,
    scale: e.scale,
    revision: e.revision,
    rowId: JSON.stringify([
      e.issuer,
      e.symbol,
      v.dataset,
      v.field,
      v.period,
      e.revision,
    ]),
  };
  return { amount: v.amount, ref, sourceLink: v.link || evidenceLink(ref) };
}

function binding(
  e: Edition,
  line: Series,
  edition: AnnualSource["edition"],
  rows: SourceRow[],
): AnnualEvidence | undefined {
  if (!e.issuer || !e.symbol || !line.id || !e.revision || !rows.length) return;
  const dates = rows.map((r) => r.ref.period).sort();
  return {
    issuer: e.issuer,
    title: line.label,
    rows,
    source: {
      widget: "issuer_annual_review",
      symbol: e.symbol,
      field: line.id,
      edition,
      cutoff: e.cutoff,
      start: dates[0],
      end: dates[dates.length - 1],
    },
  };
}

function reportLink(point: DisplayPoint) {
  const link = "url" in point ? point.url : sapReportLink(point.year, point.page);
  if (!link) return;
  const url = new URL(link);
  if (point.page) url.hash = `page=${point.page}`;
  return url.href;
}

export function historicalAnnual(
  archive: Archive,
  line: Series & { points: readonly DisplayPoint[] },
  archiveUrl?: string,
) {
  if (
    !archive.symbol ||
    !archiveUrl ||
    !archive.periodEnds ||
    archive.periodEnds.length !== line.points.length
  )
    return;
  const e = {
    issuer: archive.issuer,
    symbol: archive.symbol,
    cutoff: archive.frozen,
    revision: archive.digest,
    currency: archive.unit.slice(0, 3),
    scale: "1000000",
  };
  const dates = archive.periodEnds;
  const rows = line.points.flatMap((p, index) => {
    const period = dates[index];
    if (!period || !p.field) return [];
    const result: SourceRow[] = [];
    if (p.provider !== null)
      result.push(
        row(e, {
          dataset: "frozen annual statement",
          provider: "FMP",
          period,
          field: p.field,
          amount: String(p.provider),
          link: "",
        }),
      );
    const link = reportLink(p);
    if (p.report !== null && link)
      result.push(
        row(e, {
          dataset: "annual report",
          provider: archive.issuer,
          period,
          field: line.id,
          amount: String(p.report),
          link,
        }),
      );
    return result;
  });
  return binding(e, line, "historical", rows);
}

export function liveAnnual(
  view: Pick<Live, "symbol" | "name" | "observedAt" | "periodEnds">,
  line: Series & { points: readonly LivePoint[] },
  revision: string,
) {
  if (!/^[a-f0-9]{64}$/.test(revision)) return;
  const e = {
    issuer: view.name,
    symbol: view.symbol,
    cutoff: view.observedAt,
    revision: `${view.observedAt}/${revision}`,
    currency: "",
    scale: "1",
  };
  const rows = line.points.flatMap((p) => {
    if (
      !p.currency ||
      !p.source ||
      p.exact === null ||
      !view.periodEnds.includes(p.periodEnd)
    )
      return [];
    return [
      row(
        { ...e, currency: p.currency },
        {
          dataset: "live annual statement",
          provider: "FMP",
          field: p.field,
          period: p.periodEnd,
          amount: p.exact,
          link: "",
        },
      ),
    ];
  });
  return binding(e, line, "live", rows);
}
