/**
 * Waiting for `work` ends as soon as `signal` fires, with a "Cancelled" error. The work itself may still finish
 * in the background; its result is dropped.
 */
export function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new Error('Cancelled'));
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop);
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** Gives all of `work` at most `ms`: then its signal fires, and the wait ends even if the work ignores that. */
export function withDeadline<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctrl = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('timed out'));
      ctrl.abort();
    }, ms);
    work(ctrl.signal)
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });
}
