import { createContext, useLayoutEffect, useRef, useState } from "react";
import type { ExportFile, PlotExport } from "~/lib/exploration/exportRows";

export const PlotExportContext = createContext<
  | {
      run: PlotExport;
      signal: AbortSignal;
      current?: () => boolean;
      useInspection?: boolean;
    }
  | undefined
>(undefined);

function download(result: ExportFile) {
  const blob = new Blob([JSON.stringify(result)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `monitor-${result.scope}-${result.scale}.json`;
  try {
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
}

export function ExportButton({
  label,
  scope,
  prepare,
  current,
}: {
  label: string;
  scope?: string;
  prepare: (signal: AbortSignal) => Promise<ExportFile>;
  current?: () => boolean;
}) {
  const [status, set] = useState("");
  const work = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => work.current?.abort(), []);
  async function run() {
    if (work.current) return;
    const controller = new AbortController();
    work.current = controller;
    set("Checking…");
    try {
      const result = await prepare(controller.signal);
      controller.signal.throwIfAborted();
      if (current && !current()) throw Error("Selection changed.");
      download(result);
      set("Downloaded");
    } catch {
      if (!controller.signal.aborted) set("Blocked · check access and refresh");
    } finally {
      work.current = null;
    }
  }
  return (
    <div>
      <button type="button" disabled={!!work.current} onClick={run}>
        {label}
      </button>{" "}
      <span role="status">{status || scope}</span>
    </div>
  );
}
