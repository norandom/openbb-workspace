import { lazy, Suspense, useContext, useState, type ReactNode } from "react";
import type { TransferContext } from "~/lib/exploration/journey/transfer";
import type { ConfirmedPlan, Tree } from "~/lib/exploration/journey/types";
import { JourneyEntryContext, type JourneyEntry } from "./JourneyEntryContext";

const JourneySession = lazy(() => import("./JourneySession"));
export type JourneyDestinationProps = {
  entry: JourneyEntry;
  plan: ConfirmedPlan;
  tree: Tree;
  readContext: () => TransferContext;
};
type Props = {
  children: ReactNode;
  renderDestination?: (props: JourneyDestinationProps) => ReactNode;
};

export function JourneyHost({ children, renderDestination }: Props) {
  const parent = useContext(JourneyEntryContext);
  const [entry, setEntry] = useState<JourneyEntry>();
  if (parent) return <>{children}</>;
  return (
    <JourneyEntryContext.Provider value={setEntry}>
      {children}
      {entry && (
        <Suspense fallback={<span role="status">Opening investigation…</span>}>
          <JourneySession
            key={entry.frame.selection.revision + entry.trigger.textContent}
            entry={entry}
            renderDestination={renderDestination}
            close={() => setEntry(undefined)}
          />
        </Suspense>
      )}
    </JourneyEntryContext.Provider>
  );
}
