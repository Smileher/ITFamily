import { test } from "node:test";
import assert from "node:assert/strict";
import { observeImage } from "../src/image-visibility.ts";

test("image observers share a pool and dispose each image independently", () => {
  const original = globalThis.IntersectionObserver;
  const instances: FakeObserver[] = [];
  class FakeObserver {
    targets = new Set<Element>();
    disconnected = false;
    callback: IntersectionObserverCallback;
    constructor(callback: IntersectionObserverCallback, _options: IntersectionObserverInit) { this.callback = callback; instances.push(this); }
    observe(target: Element) { this.targets.add(target); }
    unobserve(target: Element) { this.targets.delete(target); }
    disconnect() { this.disconnected = true; this.targets.clear(); }
    emit(target: Element) { this.callback([{ target, isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver); }
  }
  globalThis.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver;
  const stops: (() => void)[] = [];
  try {
    const targets = Array.from({ length: 100 }, () => ({} as Element));
    const called: number[] = [];
    targets.forEach((target, i) => stops.push(observeImage(target, (entry) => { assert.equal(entry.target, target); called.push(i); })));
    assert.equal(instances.length, 1);
    assert.equal(instances[0].targets.size, 100);
    instances[0].emit(targets[0]); instances[0].emit(targets[1]);
    assert.deepEqual(called, [0, 1]);
    stops.shift()!();
    instances[0].emit(targets[0]); instances[0].emit(targets[1]);
    assert.deepEqual(called, [0, 1, 1]);
    assert.equal(instances[0].targets.size, 99);
    assert.equal(instances[0].disconnected, false);
    for (const stop of stops.splice(0)) stop();
    assert.equal(instances[0].disconnected, true);
    stops.push(observeImage(targets[0], () => {}));
    assert.equal(instances.length, 2, "empty pools are released and can be recreated");
  } finally {
    for (const stop of stops) stop();
    globalThis.IntersectionObserver = original;
  }
});

test("different image margins use independent pools", () => {
  const original = globalThis.IntersectionObserver;
  const instances: { margin?: string; disconnected: boolean }[] = [];
  globalThis.IntersectionObserver = class {
    state: { margin?: string; disconnected: boolean };
    constructor(_callback: IntersectionObserverCallback, options: IntersectionObserverInit) {
      this.state = { margin: options.rootMargin, disconnected: false }; instances.push(this.state);
    }
    observe() {} unobserve() {} disconnect() { this.state.disconnected = true; }
  } as unknown as typeof IntersectionObserver;
  const stops: (() => void)[] = [];
  try {
    stops.push(observeImage({} as Element, () => {}, 100));
    stops.push(observeImage({} as Element, () => {}, 500));
    assert.deepEqual(instances.map((value) => value.margin), ["100px", "500px"]);
    stops.shift()!();
    assert.deepEqual(instances.map((value) => value.disconnected), [true, false]);
  } finally {
    for (const stop of stops) stop();
    globalThis.IntersectionObserver = original;
  }
});
