import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useWidgetContext } from "~/components/Widget.context";
import { useTabContext } from "~/lib/contexts/TabContext";
import { loadPersonal } from "~/lib/exploration/personal";
import { readRecipe } from "~/lib/exploration/recipe";
import { useAuthStore } from "~/lib/state/auth";

export function ExploreCopy() {
  const { widget } = useWidgetContext();
  const { tabId } = useTabContext();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const [message, report] = useState("");
  const [pending, wait] = useState(false);
  const [scope, setScope] = useState<AbortController>();
  useEffect(() => {
    const next = new AbortController();
    setScope(next);
    return () => next.abort();
  }, [user]);
  let original: ReturnType<typeof readRecipe>;
  try {
    original = readRecipe(widget.storage?.investigation);
  } catch (error) {
    return <p role="alert">{(error as Error).message}</p>;
  }
  async function reopen() {
    if (!scope || pending || scope.signal.aborted) return;
    wait(true);
    report("");
    try {
      const recipe = await loadPersonal(tabId, scope.signal);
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
      <p>
        {original.source.widget === "qopenbb_market_monitor"
          ? original.source.instrument
          : original.source.symbol}{" "}
        · {original.coverage.start} – {original.coverage.end}
      </p>
      <button type="button" disabled={pending || !user?.token} onClick={reopen}>
        Reopen investigation
      </button>
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
