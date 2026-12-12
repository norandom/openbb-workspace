import isEqual from "lodash.isequal";
import { type ComponentProps, useContext } from "react";
import { contextFromSaved } from "~/lib/monitor/contract";
import type { MonitorSlot } from "~/lib/monitor/slot";
import { commoditiesView } from "./Commodities";
import { equitiesView } from "./Equities";
import { IssuerBoundary, useOpenIssuer } from "./IssuerBoundary";
import { useLive } from "./Live";
import { macroView } from "./Macro";
import { useNavigation } from "./navigation";
import { RepairMonitor, SlotContext, Surface } from "./Surface";
import type { ViewInput } from "./view";

export type EvidenceInput = Omit<ViewInput, "change" | "select" | "openIssuer">;
export type Navigation = NonNullable<ReturnType<typeof useNavigation>>;
const views = {
  macro: macroView,
  equities: equitiesView,
  commodities: commoditiesView,
};

export function Market({
  navigation,
  evidence,
}: {
  navigation: Navigation;
  evidence?: EvidenceInput;
}) {
  const { slot, change, select } = navigation;
  const { role } = slot.active;
  const expected = contextFromSaved(slot.state, role);
  const valid =
    evidence &&
    isEqual(
      { ...expected, generation: evidence.request.generation },
      evidence.request,
    ) &&
    evidence.snapshot.generation === evidence.request.generation;
  const openIssuer = useOpenIssuer(
    valid ? evidence.request : undefined,
    valid ? evidence.snapshot : undefined,
  );
  const market = valid
    ? views[role]({ ...evidence, change, select, openIssuer })
    : undefined;
  return <Frame navigation={navigation} market={market} />;
}
function Live({ navigation }: { navigation: Navigation }) {
  const props = useLive(navigation);
  return <Frame {...props} />;
}
function Frame({
  navigation,
  ...props
}: { navigation: Navigation } & Omit<ComponentProps<typeof Surface>, "instanceId">) {
  const { slot, change, select, error } = navigation;
  const { widget_id, view } = slot.active;
  return (
    <Surface
      {...props}
      instanceId={widget_id}
      pendingIds={view.active}
      onSelect={select}
      onWindow={(window) => change({ window })}
      onCompare={(id) =>
        change({ view: { comparison: id === view.comparison ? null : id } })
      }
      onPosition={(position) => change({ view: position })}
      freshness={
        error ? (
          <span role="alert">Check the current saved copy and retry the change.</span>
        ) : (
          props.freshness
        )
      }
    />
  );
}

function Connected({
  base,
  evidence,
}: {
  base: MonitorSlot;
  evidence?: EvidenceInput;
}) {
  const navigation = useNavigation(base);
  if (!navigation) return <RepairMonitor />;
  return (
    <SlotContext.Provider value={navigation.slot}>
      <IssuerBoundary>
        {!evidence ? (
          <Live navigation={navigation} />
        ) : (
          <Market navigation={navigation} evidence={evidence} />
        )}
      </IssuerBoundary>
    </SlotContext.Provider>
  );
}

export function Host({
  instanceId,
  evidence,
}: {
  instanceId: string;
  evidence?: EvidenceInput;
}) {
  const base = useContext(SlotContext);
  if (!base || base.active.widget_id !== instanceId) return <RepairMonitor />;
  return <Connected base={base} evidence={evidence} />;
}
