import { test } from "node:test";
import assert from "node:assert/strict";
import { createImageLoader } from "../src/image-loader.ts";

function fixture() {
  const started: string[] = [];
  const pending: { url: string; resolve: (value: string) => void }[] = [];
  const load = createImageLoader((url) => {
    started.push(url);
    return new Promise<string>((resolve) => pending.push({ url, resolve }));
  });
  const finish = (url: string) => {
    const index = pending.findIndex((value) => value.url === url);
    assert.notEqual(index, -1, `download started: ${url}`);
    pending.splice(index, 1)[0].resolve(`cached:${url}`);
  };
  return { load, started, finish };
}
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

test("image queue limits downloads to four and drains in arrival order", async () => {
  const { load, started, finish } = fixture();
  const requests = Array.from({ length: 6 }, (_, i) => load(String(i)));
  assert.deepEqual(started, ["0", "1", "2", "3"]);
  finish("1"); await settle();
  assert.deepEqual(started, ["0", "1", "2", "3", "4"]);
  finish("0"); await settle();
  assert.deepEqual(started, ["0", "1", "2", "3", "4", "5"]);
  for (const url of ["2", "3", "4", "5"]) finish(url);
  assert.deepEqual(await Promise.all(requests), ["cached:0", "cached:1", "cached:2", "cached:3", "cached:4", "cached:5"]);
});

test("queued cancellation skips obsolete downloads and permits a later request", async () => {
  const { load, started, finish } = fixture();
  const first = ["a", "b", "c", "d"].map((url) => load(url));
  const controller = new AbortController();
  const obsolete = load("old", controller.signal);
  const rejected = assert.rejects(obsolete, { name: "AbortError" });
  const next = load("next");
  controller.abort(); await rejected;
  finish("a"); await settle();
  assert.deepEqual(started, ["a", "b", "c", "d", "next"]);
  const revisit = load("old");
  finish("b"); await settle();
  assert.deepEqual(started, ["a", "b", "c", "d", "next", "old"]);
  for (const url of ["c", "d", "next", "old"]) finish(url);
  assert.deepEqual(await Promise.all([...first, next, revisit]), ["cached:a", "cached:b", "cached:c", "cached:d", "cached:next", "cached:old"]);
});

test("shared download survives cancellation of one reader", async () => {
  const { load, started, finish } = fixture();
  const controller = new AbortController();
  const canceled = load("shared", controller.signal);
  const retained = load("shared");
  const rejected = assert.rejects(canceled, { name: "AbortError" });
  controller.abort(); await rejected;
  assert.deepEqual(started, ["shared"]);
  finish("shared");
  assert.equal(await retained, "cached:shared");
  const revisit = load("shared");
  assert.deepEqual(started, ["shared", "shared"], "completed requests are not retained as an unbounded cache");
  finish("shared"); assert.equal(await revisit, "cached:shared");
});

test("queued shared download remains until its final reader cancels", async () => {
  const { load, started, finish } = fixture();
  const first = ["a", "b", "c", "d"].map((url) => load(url));
  const one = new AbortController(); const two = new AbortController();
  const a = load("shared", one.signal); const b = load("shared", two.signal);
  const rejectedA = assert.rejects(a, { name: "AbortError" });
  one.abort(); await rejectedA;
  finish("a"); await settle();
  assert.equal(started.at(-1), "shared");
  finish("shared"); assert.equal(await b, "cached:shared");
  for (const url of ["b", "c", "d"]) finish(url);
  await Promise.all(first);
});

test("canceling all queued readers removes their shared download", async () => {
  const { load, started, finish } = fixture();
  const first = ["a", "b", "c", "d"].map((url) => load(url));
  const one = new AbortController(); const two = new AbortController();
  const rejectedA = assert.rejects(load("old", one.signal), { name: "AbortError" });
  const rejectedB = assert.rejects(load("old", two.signal), { name: "AbortError" });
  one.abort(); two.abort(); await Promise.all([rejectedA, rejectedB]);
  for (const url of ["a", "b", "c", "d"]) finish(url);
  await Promise.all(first); await settle();
  assert.deepEqual(started, ["a", "b", "c", "d"]);
});

test("running cancellation releases its reader without exceeding native concurrency", async () => {
  const { load, started, finish } = fixture();
  const controller = new AbortController();
  const rejected = assert.rejects(load("old", controller.signal), { name: "AbortError" });
  const first = ["a", "b", "c"].map((url) => load(url));
  const next = load("next");
  controller.abort(); await rejected; await settle();
  assert.deepEqual(started, ["old", "a", "b", "c"]);
  finish("old"); await settle();
  assert.deepEqual(started, ["old", "a", "b", "c", "next"]);
  for (const url of ["a", "b", "c", "next"]) finish(url);
  await Promise.all([...first, next]);
});

test("pre-aborted images never start and failed downloads retain the original fallback", async () => {
  const { load, started } = fixture();
  const controller = new AbortController(); controller.abort();
  await assert.rejects(load("old", controller.signal), { name: "AbortError" });
  assert.deepEqual(started, []);
  let calls = 0;
  const fallback = createImageLoader(async () => { calls += 1; throw new Error("fixture offline"); });
  assert.equal(await fallback("https://example.test/image.png"), "https://example.test/image.png");
  assert.equal(await fallback("https://example.test/image.png"), "https://example.test/image.png");
  assert.equal(calls, 2, "failed requests must also be released");
});

test("running download is reused after its only reader cancels", async () => {
  const { load, started, finish } = fixture();
  const controller = new AbortController();
  const rejected = assert.rejects(load("same", controller.signal), { name: "AbortError" });
  controller.abort(); await rejected;
  const revisit = load("same");
  assert.deepEqual(started, ["same"], "scrolling back reuses the download already running in Rust");
  finish("same");
  assert.equal(await revisit, "cached:same");
});

test("failed downloads free slots for queued images", async () => {
  const started: string[] = [];
  const fail: (() => void)[] = [];
  const load = createImageLoader((url) => {
    started.push(url);
    return new Promise<string>((_resolve, reject) => fail.push(() => reject(new Error("fixture offline"))));
  });
  const requests = ["a", "b", "c", "d", "e"].map((url) => load(url));
  assert.deepEqual(started, ["a", "b", "c", "d"]);
  fail.shift()!(); await settle();
  assert.deepEqual(started, ["a", "b", "c", "d", "e"]);
  for (const reject of fail) reject();
  assert.deepEqual(await Promise.all(requests), ["a", "b", "c", "d", "e"]);
});
