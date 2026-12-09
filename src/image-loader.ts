interface ImageRequest {
  url: string;
  started: boolean;
  listeners: Set<(value: string) => void>;
}

// Share downloads while allowing each image to leave the queue independently.
export function createImageLoader(resolve: (url: string) => Promise<string>) {
  const active = new Map<string, ImageRequest>();
  const waiting: ImageRequest[] = [];
  let running = 0;
  function drain() {
    while (running < 4 && waiting.length) {
      const request = waiting.shift()!;
      request.started = true;
      running += 1;
      void resolve(request.url).catch(() => request.url).then((value) => {
        active.delete(request.url);
        for (const finish of request.listeners) finish(value);
        request.listeners.clear();
      }).finally(() => { running -= 1; drain(); });
    }
  }
  return (url: string, signal?: AbortSignal): Promise<string> => {
    if (signal?.aborted) return Promise.reject(signal.reason);
    let request = active.get(url);
    if (!request) {
      request = { url, started: false, listeners: new Set() };
      active.set(url, request);
      waiting.push(request);
    }
    const current = request;
    return new Promise<string>((resolve, reject) => {
      const finish = (value: string) => {
        signal?.removeEventListener("abort", abort);
        resolve(value);
      };
      const abort = () => {
        signal?.removeEventListener("abort", abort);
        current.listeners.delete(finish);
        if (!current.started && !current.listeners.size) {
          waiting.splice(waiting.indexOf(current), 1);
          active.delete(url);
        }
        reject(signal?.reason);
      };
      current.listeners.add(finish);
      signal?.addEventListener("abort", abort, { once: true });
      drain();
    });
  };
}
