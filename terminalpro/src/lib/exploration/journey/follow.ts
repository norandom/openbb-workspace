/** A member owns one in-flight generation and its last fully checked response. */
export function createFollowMember<T>() {
  let generation = 0;
  let active: AbortController | undefined;
  let confirmed: T | undefined;
  function cancel() {
    active?.abort();
    active = undefined;
  }
  return {
    begin() {
      cancel();
      active = new AbortController();
      return { generation: ++generation, signal: active.signal };
    },
    confirm(request: { generation: number; signal: AbortSignal }, receipt: T) {
      if (
        request.generation !== generation ||
        request.signal !== active?.signal ||
        request.signal.aborted
      )
        return false;
      confirmed = receipt;
      return true;
    },
    cancel,
    detach() {
      cancel();
      return confirmed;
    },
    dispose() {
      cancel();
      confirmed = undefined;
    },
  };
}
