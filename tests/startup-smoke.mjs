import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium } from "playwright";

const base = process.env.ITHOME_TEST_URL || "http://127.0.0.1:5173";

test("official_startup_artwork_loading_and_failure_exit", { timeout: 90000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  try {
    for (const [colorScheme, failure] of [["light", false], ["dark", false], ["light", true]]) {
      const page = await browser.newPage({ viewport: { width: 375, height: 860 }, colorScheme });
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(() => localStorage.setItem("ithome-desktop-preview", JSON.stringify({ settings: { autoOpenArticle: false } })));
      let releaseModule, releaseNews;
      const moduleGate = new Promise((resolve) => { releaseModule = resolve; });
      const newsGate = new Promise((resolve) => { releaseNews = resolve; });
      await page.route("**/src/main.tsx", async (route) => { await moduleGate; await route.continue(); });
      await page.route("**/__news/**", async (route) => {
        if (route.request().url().includes("/slide/")) { await route.fulfill({ json: [] }); return; }
        await newsGate;
        if (failure) await route.fulfill({ status: 503, body: "fixture unavailable" });
        else await route.fulfill({ json: { newslist: [{ newsid: 1000, title: "启动首屏模拟资讯", postdate: "2026-12-03T12:00:00", image: "", commentcount: 0 }] } });
      });
      await page.goto(base, { waitUntil: "commit" });
      await page.locator("#startup-splash").waitFor();
      const active = colorScheme === "dark" ? ".startup-dark" : ".startup-light";
      await page.waitForFunction((selector) => [...document.querySelectorAll(selector)].every((image) => image.complete && image.naturalWidth > 0), active);
      assert.equal(await page.locator("#root").getAttribute("inert"), "");
      assert.equal(await page.locator(`.startup-logo${active}`).isVisible(), true);
      assert.equal(await page.locator(`.startup-slogan${active}`).isVisible(), true);
      assert.match(await page.locator(".startup-disclaimer").innerText(), /第三方.*非官方/);
      assert.equal(await page.locator(".startup-name").innerText(), "ITFamily");
      assert.ok(await page.locator(".startup-name").evaluate((element) => parseFloat(getComputedStyle(element).fontSize)) >= 36, "product name is a prominent heading");
      assert.equal(await page.locator(".official-loading-icon").evaluate((element) => getComputedStyle(element).animationDuration), "0.5s");
      await page.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(await page.locator(".official-loading-icon").evaluate((element) => getComputedStyle(element).animationName), "none");
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await fs.mkdir("test-results", { recursive: true });
      await page.screenshot({ path: `test-results/startup-${colorScheme}${failure ? "-failure" : ""}.png` });
      await page.setViewportSize({ width: 375, height: 460 });
      assert.ok(await page.locator(".startup-name").evaluate((element) => element.getBoundingClientRect().top) >= 0);
      assert.ok(await page.locator(".startup-disclaimer").evaluate((element) => element.getBoundingClientRect().bottom) <= 460, "short window retains both product name and disclaimer");
      await page.setViewportSize({ width: 375, height: 860 });
      releaseModule();
      await page.waitForFunction(() => !!document.querySelector(".app"));
      assert.equal(await page.locator("#startup-splash").isVisible(), true, "startup remains until the initial feed settles");
      releaseNews();
      await page.locator("#startup-splash").waitFor({ state: "detached" });
      assert.equal(await page.locator("#root").getAttribute("inert"), null);
      if (failure) assert.match(await page.locator(".error-bar").innerText(), /网络请求失败（HTTP 503）/);
      else await page.locator(".news-row").first().waitFor();
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
