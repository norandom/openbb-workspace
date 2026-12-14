import { lazy, Suspense, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useWidgetContext } from "~/components/Widget.context";
import { useTabContext } from "~/lib/contexts/TabContext";
import { loadPersonal } from "~/lib/exploration/personal";
import { readPersonalRecipe } from "~/lib/exploration/personalRecipe";
import type { SavedTree } from "~/lib/exploration/journey/types";
import { useAuthStore } from "~/lib/state/auth";

const JourneyReplay = lazy(() => import("./JourneyReplay"));

export function ExploreCopy() {
  const { widget } = useWidgetContext();
  const { tabId } = useTabContext();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const [opened, open] = useState<{
    recipe: SavedTree;
    owner: typeof user;
    id: string;
  }>();
  const [message, report] = useState("");
  const [pending, wait] = useState(false);
  const [scope, setScope] = useState<AbortController>();
  useEffect(() => {
    const next = new AbortController();
    setScope(next);
    return () => next.abort();
  }, [user, tabId]);
  let original: ReturnType<typeof readPersonalRecipe>;
  try {
    original = readPersonalRecipe(widget.storage?.investigation);
  } catch (error) {
    return <p role="alert">{(error as Error).message}</p>;
  }
  async function reopen() {
    if (!scope || pending || scope.signal.aborted) return;
    wait(true);
    report("");
    try {
      const recipe = await loadPersonal(tabId, scope.signal);
      if (recipe.version === 2) {
        open({ recipe, owner: user, id: tabId });
        return;
      }
      const { dashboard, widget, tab } = recipe.origin;
      navigate(
        {
          pathname: `/app/${dashboard}`,
          search: new URLSearchParams({ tab }).toString(),
        },
        { state: { personal: tabId, widget } },
      );
    } catch (error) {
      if (!scope.signal.aborted) report((error as Error).message);
    } finally {
      if (!scope.signal.aborted) wait(false);
    }
  }
  return (
    <section aria-label="Personal investigation">
      <h2>Personal investigation</h2>
      {original.version === 1 && (
        <p>
          {original.source.widget === "qopenbb_market_monitor"
            ? original.source.instrument
            : original.source.symbol}{" "}
          · {original.coverage.start} – {original.coverage.end}
        </p>
      )}
      <button type="button" disabled={pending || !user?.token} onClick={reopen}>
        Reopen investigation
      </button>
      {opened &&
        opened.id === tabId &&
        opened.owner === user &&
        scope &&
        !scope.signal.aborted && (
          <Suspense fallback={<p role="status">Opening investigation…</p>}>
            <JourneyReplay recipe={opened.recipe} close={() => open(undefined)} />
          </Suspense>
        )}
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
