import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { themeOrigin, transitionTheme } from "../src/theme-transition.ts";

function environment(t: TestContext) {
  const classes = new Set<string>();
  const frames: { keyframes: Keyframe[] | PropertyIndexedKeyframes; options: KeyframeAnimationOptions }[] = [];
  let skipped = 0;
  class ElementStub {
    getBoundingClientRect() { return { left: 100, top: 60, width: 40, height: 20 }; }
  }
  const root = {
    classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) },
    animate(keyframes: Keyframe[] | PropertyIndexedKeyframes, options: KeyframeAnimationOptions) {
      frames.push({ keyframes, options });
      return { finished: Promise.resolve() };
    },
  };
  const documentStub = {
    hidden: false,
    documentElement: root,
    startViewTransition(update: () => void) {
      const done = Promise.resolve().then(update);
      return { ready: done, finished: done, updateCallbackDone: done, skipTransition: () => { skipped += 1; } };
    },
  };
  const values = { document: documentStub, Element: ElementStub, innerWidth: 800, innerHeight: 600, matchMedia: () => ({ matches: false }) };
  for (const [key, value] of Object.entries(values)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => { if (previous) Object.defineProperty(globalThis, key, previous); else Reflect.deleteProperty(globalThis, key); });
  }
  return { document: documentStub, root, classes, frames, ElementStub, skipped: () => skipped };
}

test("themeOriginPointerAndKeyboard", (t) => {
  const env = environment(t);
  const target = new env.ElementStub() as unknown as EventTarget;
  assert.deepEqual(themeOrigin({ detail: 1, clientX: 12, clientY: 34, currentTarget: target }), { x: 12, y: 34 });
  assert.deepEqual(themeOrigin({ detail: 0, clientX: 0, clientY: 0, currentTarget: target }), { x: 120, y: 70 });
  assert.deepEqual(themeOrigin(), { x: 400, y: 300 });
});

test("themeCircularRevealCoversViewport", async (t) => {
  const env = environment(t);
  let applied = 0;
  await transitionTheme(() => { applied += 1; }, { x: 20, y: 30 });
  assert.equal(applied, 1);
  const radius = Math.hypot(780, 570);
  assert.deepEqual(env.frames[0].keyframes, { clipPath: ["circle(0px at 20px 30px)", `circle(${radius}px at 20px 30px)`] });
  assert.deepEqual(env.frames[0].options, { duration: 450, easing: "ease-out", pseudoElement: "::view-transition-new(root)" });
  assert.equal(env.classes.size, 0);
});

for (const scenario of ["unsupported", "reducedMotion", "hidden", "unchanged", "snapshotFailure", "animationFailure"] as const) {
  test(`themeFallbackAppliesOnce_${scenario}`, async (t) => {
    const env = environment(t);
    if (scenario === "unsupported") Reflect.deleteProperty(env.document, "startViewTransition");
    if (scenario === "reducedMotion") Object.assign(globalThis, { matchMedia: () => ({ matches: true }) });
    if (scenario === "hidden") env.document.hidden = true;
    if (scenario === "snapshotFailure") env.document.startViewTransition = () => { throw new Error("snapshot unavailable"); };
    if (scenario === "animationFailure") env.root.animate = () => { throw new Error("pseudo-element unsupported"); };
    let applied = 0;
    await transitionTheme(() => { applied += 1; }, { x: 0, y: 0 }, scenario !== "unchanged");
    assert.equal(applied, 1);
    assert.equal(env.frames.length, 0);
    assert.equal(env.classes.size, 0);
  });
}

test("themeRapidSelectionKeepsLatest", async (t) => {
  const env = environment(t);
  const applied: string[] = [];
  const first = transitionTheme(() => applied.push("dark"), { x: 10, y: 10 });
  const last = transitionTheme(() => applied.push("light"), { x: 20, y: 20 }, false);
  await Promise.all([first, last]);
  assert.deepEqual(applied, ["light"]);
  assert.equal(env.skipped(), 1);
  assert.equal(env.classes.size, 0);
});
