import { useRef, useState } from "react";
import type { EventsDocumentsAccess } from "~/lib/eventsDocuments/reader";
import {
  type NewsListing,
  type ReportingTopic,
  reportingTopic,
} from "~/lib/monitor/explorationInputs";
import type { Session } from "~/lib/monitor/session";
import { useReportingNews } from "../CompanyDocuments/useCompanyDocuments";
import { Dialog } from "./Controls";
import { ReportingProxy } from "./ReportingProxy";

type Props = Pick<ReportingTopic, "role" | "instrument" | "window"> & {
  access: EventsDocumentsAccess;
  direct?: NewsListing;
  blocked?: "denied" | "unavailable";
  resolve?: Session["resolve"];
};
type News = ReturnType<typeof useReportingNews>;
const messages = {
  ready: "",
  empty: "No verified stories in this interval.",
  denied: "News access denied.",
  unavailable: "No related news coverage.",
  loading: "Loading related news…",
  failure: "News temporarily unavailable.",
};
function Articles({
  rows,
  relevance,
  uncertain,
  compact,
}: {
  rows: News["rows"];
  relevance: string;
  uncertain?: boolean;
  compact?: boolean;
}) {
  if (!rows.length) return null;
  return (
    <section
      aria-label={uncertain ? "Publication zone unverified" : "Verified publications"}
    >
      {uncertain && !compact && <strong>Publication zone unverified</strong>}
      <ul>
        {rows.map((row) => (
          <li key={row.ordinal}>
            {row.url ? (
              <a href={row.url} target="_blank" rel="noopener noreferrer">
                {row.title}
              </a>
            ) : (
              row.title
            )}
            <small>
              {row.publisher || row.source || "Publisher unavailable"} · {row.date}{" "}
              {(uncertain || !compact) && " · "}
              {compact && uncertain
                ? "Publication zone unverified"
                : !compact && relevance}
            </small>
          </li>
        ))}
      </ul>
    </section>
  );
}
function Results({
  news,
  relevance,
  compact,
}: {
  news: News;
  relevance: string;
  compact?: boolean;
}) {
  const interval = news.interval;
  return (
    <>
      {!compact && interval && (
        <p>
          News window {interval.start} – {interval.end} · {interval.zone} · cutoff{" "}
          {interval.cutoff}
        </p>
      )}
      {messages[news.status] &&
        !(news.status === "empty" && news.unverifiedRows.length) && (
          <p role="status">{messages[news.status]}</p>
        )}
      {news.status === "failure" && (
        <button type="button" onClick={news.retry}>
          Retry news
        </button>
      )}
      <Articles
        compact={compact}
        rows={compact ? news.rows.slice(0, 1) : news.rows}
        relevance={relevance}
      />
      <Articles
        compact={compact}
        rows={
          compact
            ? news.unverifiedRows.slice(0, news.rows.length ? 0 : 1)
            : news.unverifiedRows
        }
        relevance={relevance}
        uncertain
      />
    </>
  );
}
export function Reporting(props: Props) {
  const [proxy, setProxy] = useState<NewsListing | null>(null);
  const intervalKey = JSON.stringify(props.window);
  const [cursor, setCursor] = useState({ intervalKey, page: 0 });
  if (cursor.intervalKey !== intervalKey) setCursor({ intervalKey, page: 0 });
  const page = cursor.intervalKey === intervalKey ? cursor.page : 0;
  const setPage = (page: number) => setCursor({ intervalKey, page });
  const [collapsed, collapse] = useState(false);
  const [expanded, expand] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const listing = props.direct ?? proxy;
  const receipt = useReportingNews(
    reportingTopic(props, props.blocked ? null : listing, page),
    props.access,
  );
  const news = props.blocked ? { ...receipt, status: props.blocked } : receipt;
  const relevance =
    listing?.kind === "proxy"
      ? `Related listing · ${listing.symbol} · ${listing.relationship}`
      : `Selected listing · ${listing?.symbol ?? ""}`;
  function changeProxy(next: NewsListing | null) {
    setPage(0);
    setProxy(next);
  }
  return (
    <section className="monitor-reporting" aria-label="Related news">
      <div className="monitor-news-heading">
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={() => collapse(!collapsed)}
        >
          Related news
        </button>
        {listing && <span>{relevance}</span>}
        {news.interval && (
          <span>
            News window {news.interval.start} – {news.interval.end} ·{" "}
            {news.interval.zone}
          </span>
        )}
        <button
          ref={opener}
          type="button"
          aria-label="Expand related news"
          aria-haspopup="dialog"
          onClick={() => expand(true)}
        >
          Expand
        </button>
      </div>
      {!collapsed && <Results news={news} relevance={relevance} compact />}
      {expanded && (
        <Dialog
          title="Related news"
          close={() => {
            expand(false);
            opener.current?.focus();
          }}
        >
          {listing && <p>{relevance}</p>}
          <Results news={news} relevance={relevance} />
          {page > 0 && (
            <button type="button" onClick={() => setPage(page - 1)}>
              Previous news page
            </button>
          )}
          {news.hasNextPage && (
            <button type="button" onClick={() => setPage(page + 1)}>
              Next news page
            </button>
          )}
          {!props.direct && props.instrument && props.resolve && (
            <ReportingProxy resolve={props.resolve} apply={changeProxy} />
          )}
          {proxy && (
            <button type="button" onClick={() => changeProxy(null)}>
              Remove proxy
            </button>
          )}
        </Dialog>
      )}
    </section>
  );
}
