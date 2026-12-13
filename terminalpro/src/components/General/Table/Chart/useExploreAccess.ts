import { useLayoutEffect, useRef, useState } from "react";
import type { ResearchAccess } from "~/lib/exploration/research";
import { useAuthStore } from "~/lib/state/auth";

/** Each mounted investigation belongs to its opening session and grant. */
export function useExploreAccess(
  research: ResearchAccess | undefined,
  close: () => void,
) {
  const opening = useRef(research?.signal);
  const onClose = useRef(close);
  onClose.current = close;
  const revoked = useRef(false);
  const [closed, setClosed] = useState(false);
  const signal = research?.signal;
  useLayoutEffect(() => {
    function revoke() {
      if (revoked.current) return;
      revoked.current = true;
      setClosed(true);
      onClose.current();
    }
    const unsubscribe = useAuthStore.subscribe((next, prev) => {
      if (
        next.user?.uuid !== prev.user?.uuid ||
        next.user?.token !== prev.user?.token ||
        next.user?.role !== prev.user?.role ||
        next.user?.entity_name !== prev.user?.entity_name
      )
        revoke();
    });
    signal?.addEventListener("abort", revoke);
    if (
      signal !== opening.current ||
      signal?.aborted ||
      (signal && !useAuthStore.getState().user?.token)
    )
      revoke();
    return () => {
      unsubscribe();
      signal?.removeEventListener("abort", revoke);
    };
  }, [signal]);
  return (
    !closed &&
    opening.current === signal &&
    !signal?.aborted &&
    (!signal || !!useAuthStore.getState().user?.token)
  );
}
