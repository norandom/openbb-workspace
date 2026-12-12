const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 9 });
export function amount(n: number | null, signed = false) {
  if (n === null) return "—";
  return (signed && n > 0 ? "+" : "") + format.format(n).replace("-", "−");
}

export function Citation({ year, page }: { year: number; page: number }) {
  return (
    <a
      target="_blank"
      rel="noopener noreferrer"
      href={`https://www.sap.com/docs/download/investors/${year}/sap-${year}-integrated-report.pdf#page=${page}`}
    >
      FY{year} p.{page} ↗
    </a>
  );
}
