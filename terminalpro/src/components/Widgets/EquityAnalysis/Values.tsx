const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 9 });
export function amount(n: number | null, signed = false) {
  if (n === null) return "—";
  return (signed && n > 0 ? "+" : "") + format.format(n).replace("-", "−");
}

export function sapReportLink(year: number, page: number) {
  return `https://www.sap.com/docs/download/investors/${year}/sap-${year}-integrated-report.pdf#page=${page}`;
}

export function Citation({ year, page }: { year: number; page: number }) {
  return (
    <a target="_blank" rel="noopener noreferrer" href={sapReportLink(year, page)}>
      FY{year} p.{page} ↗
    </a>
  );
}

export function ScalePicker({
  billions,
  change,
}: {
  billions: boolean;
  change: (billions: boolean) => void;
}) {
  return (
    <label>
      Display{" "}
      <select
        aria-label="Display scale"
        value={billions ? "bn" : "m"}
        onChange={(event) => change(event.target.value === "bn")}
      >
        <option value="m">Millions</option>
        <option value="bn">Billions</option>
      </select>
    </label>
  );
}
