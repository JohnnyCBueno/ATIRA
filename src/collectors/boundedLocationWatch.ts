interface Subscription { remove(): void }
interface WatchPorts<T> {
  start: (onValue: (value: T) => void, onError: () => void) => Promise<Subscription>;
  accept: (value: T) => boolean;
  onCancel: (callback: () => void) => Subscription;
  timeoutMs: number;
}

/** A precision request with real subscription cleanup, including when the
 * platform resolves subscription setup after timeout/cancellation. No late
 * callback can persist a second observation. */
export function captureBoundedLocationWatch<T>({ start, accept, onCancel, timeoutMs }: WatchPorts<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let finished = false;
    let subscription: Subscription | undefined;
    let cancellation: Subscription | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (value?: T, error?: Error) => {
      if (finished) return;
      finished = true;
      if (timer !== undefined) clearTimeout(timer);
      subscription?.remove(); cancellation?.remove();
      if (error) reject(error); else resolve(value!);
    };
    timer = setTimeout(() => finish(undefined, new Error('Location precision request timed out.')), timeoutMs);
    cancellation = onCancel(() => finish(undefined, new Error('Location precision request cancelled.')));
    if (finished) { cancellation.remove(); return; }
    // Promise.resolve also catches a synchronously throwing provider.
    void Promise.resolve().then(() => start((value) => { if (!finished && accept(value)) finish(value); },
      () => finish(undefined, new Error('Location provider could not deliver a fix.'))))
      .then((handle) => { subscription = handle; if (finished) handle.remove(); },
        () => finish(undefined, new Error('Location provider could not start.')));
  });
}
