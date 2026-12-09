const observers = new Map<number, {
  observer: IntersectionObserver;
  callbacks: Map<Element, (entry: IntersectionObserverEntry) => void>;
}>();

// Image-heavy lists share observers; removing the last image releases the pool.
export function observeImage(element: Element, callback: (entry: IntersectionObserverEntry) => void, margin = 300): () => void {
  let pool = observers.get(margin);
  if (!pool) {
    const callbacks = new Map<Element, (entry: IntersectionObserverEntry) => void>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) callbacks.get(entry.target)?.(entry);
    }, { rootMargin: `${margin}px` });
    pool = { observer, callbacks };
    observers.set(margin, pool);
  }
  const current = pool;
  current.callbacks.set(element, callback);
  current.observer.observe(element);
  return () => {
    current.callbacks.delete(element);
    current.observer.unobserve(element);
    if (!current.callbacks.size) {
      current.observer.disconnect();
      observers.delete(margin);
    }
  };
}
