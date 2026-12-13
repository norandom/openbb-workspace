import { lazy, type ReactNode, Suspense, useContext } from "react";
import { useInRouterContext } from "react-router-dom";
import { TabContext } from "~/lib/contexts/TabContext";
import type { SpecialistSource } from "~/lib/exploration/recipe";
import { usePersonalReplay } from "~/lib/exploration/usePersonalReplay";

type Props = {
  widget: SpecialistSource["widget"];
  children: (source?: SpecialistSource) => ReactNode;
};

const Replay = lazy(async () => {
  const { useReopenSource } = await import(
    "~/components/General/Table/Chart/ExploreEntry"
  );
  return {
    default: function FromCopy({ widget, children }: Props) {
      const saved = useReopenSource();
      return children(
        saved && "edition" in saved && saved.widget === widget ? saved : undefined,
      );
    },
  };
});
function Routed(props: Props) {
  const replay = usePersonalReplay();
  return replay.active ? (
    <Suspense fallback={<p role="status">Checking personal investigation…</p>}>
      <Replay {...props} />
    </Suspense>
  ) : (
    props.children()
  );
}

export function SpecialistReplay(props: Props) {
  const tab = useContext(TabContext);
  const routed = useInRouterContext();
  return tab && routed ? <Routed {...props} /> : props.children();
}
