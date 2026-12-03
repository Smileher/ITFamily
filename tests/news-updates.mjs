import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium } from "playwright";
import { defaultSettings } from "../src/types.ts";

const browser = await chromium.launch({ headless: true, channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
  await page.addInitScript((defaults) => {
    const callbacks = {}; let callback = 0;
    const saved = JSON.parse(sessionStorage.getItem("news-settings") || "null");
    const state = window.__newsTest = { settings: saved || { ...defaults, autoOpenArticle: false, theme: "light", backgroundNoticeSeen: true }, calls: [], mode: "portable", available: false, failCheck: false, failInstall: false };
    const item = { id: 1000, title: "合成测试新闻", date: "2026-12-03T09:00:00", orderDate: "2026-12-03T09:00:00", summary: "", image: "", url: "https://www.ithome.com/0/001/000.htm", comments: 0, forbidComment: false };
    const cache = (data) => ({ data, savedAt: 1, stale: false });
    window.isTauri = true;
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback(fn) { callbacks[++callback] = fn; return callback; }, unregisterCallback(id) { delete callbacks[id]; }, convertFileSrc(value) { return value; },
      async invoke(command, args = {}) {
        if (command.startsWith("plugin:") || command === "report_diagnostic") return;
        state.calls.push({ command, ...args });
        if (command === "bootstrap") return { settings: state.settings, profile: { id: 0, nick: "" }, channel: "standalone", version: "0.1.11", warnings: [] };
        if (command === "save_settings") { state.settings = args.settings; sessionStorage.setItem("news-settings", JSON.stringify(args.settings)); return args.settings; }
        if (command === "notice_sync" || command === "notice_status") return { badges: { comments: 0, posts: 0, messages: 0 }, notificationError: "" };
        if (command === "take_notification_target") return null;
        if (command === "get_news") return cache([item]);
        if (command === "get_news_slides") return cache([
          { title: "合成轮播一", image: "https://img.ithome.com/fixture-one.png", link: item.url, isad: false },
          { title: "合成轮播二", image: "https://img.ithome.com/fixture-two.png", link: "https://www.ithome.com/special/fixture/", isad: true },
        ]);
        if (command === "cache_image") return args.url;
        if (command === "get_article") return cache({ item, html: "<p>合成测试正文</p>", sn: "fixture", author: "测试", source: "测试" });
        if (command === "get_comments") return { newsId: 1000, userId: 0, canComment: false, comments: [], ruleHint: "" };
        if (command === "get_draft") return "";
        if (command === "get_stats") return { cacheBytes: 0, historyCount: 0 };
        if (command === "open_external") return;
        if (command === "check_for_updates") { await new Promise((resolve) => setTimeout(resolve, 100)); if (state.failCheck) throw { message: "模拟网络失败" }; return { mode: state.mode, available: state.available, version: state.available ? "0.1.12" : "0.1.11", url: "https://github.com/Smileher/ITFamily/releases/tag/v0.1.12", canInstall: state.mode === "installed" && state.available }; }
        if (command === "install_update") { if (state.failInstall) throw { message: "模拟签名验证失败" }; return; }
        throw new Error(`Unexpected fixture command: ${command}`);
      },
    };
  }, defaultSettings);
  const pixel = await fs.readFile("src-tauri/icons/32x32.png");
  await page.route("https://img.ithome.com/**", (route) => route.fulfill({ contentType: "image/png", body: pixel }));
  await page.goto(process.env.ITHOME_TEST_URL || "http://127.0.0.1:5173");
  await page.getByRole("region", { name: "滚动新闻" }).waitFor();
  await fs.mkdir("test-results", { recursive: true });
  await page.screenshot({ path: "test-results/news-carousel-fixture.png" });
  await page.getByRole("button", { name: "合成轮播一", exact: true }).click();
  await page.locator(".reader h1").filter({ hasText: "合成测试新闻" }).waitFor();
  assert.ok(await page.evaluate(() => window.__newsTest.calls.some((call) => call.command === "get_article" && call.id === 1000)), "newsCarouselTargets: official article opens in reader");
  await page.getByRole("button", { name: "下一条滚动新闻" }).click();
  await page.getByRole("button", { name: "合成轮播二", exact: true }).click();
  assert.ok(await page.evaluate(() => window.__newsTest.calls.some((call) => call.command === "open_external" && call.url === "https://www.ithome.com/special/fixture/")), "newsCarouselTargets: non-article official destination stays a link");
  assert.match(await page.locator(".news-slide").innerText(), /广告/);
  await page.getByRole("button", { name: "滚动新闻 1", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "滚动新闻 1", exact: true }).getAttribute("aria-pressed"), "true", "newsCarouselControls: dots select the displayed slide");
  await page.clock.install();
  await page.getByRole("button", { name: "暂停滚动新闻", exact: true }).click();
  await page.getByRole("button", { name: "编辑栏目", exact: true }).focus();
  await page.mouse.move(2, 2);
  await page.clock.runFor(5500);
  assert.equal(await page.getByRole("button", { name: "滚动新闻 1", exact: true }).getAttribute("aria-pressed"), "true", "newsCarouselManualPause: leaving hover and focus preserves deliberate pause");
  await page.getByRole("button", { name: "播放滚动新闻", exact: true }).click();
  await page.getByRole("button", { name: "编辑栏目", exact: true }).focus();
  await page.mouse.move(2, 2);
  await page.clock.runFor(5500);
  assert.equal(await page.getByRole("button", { name: "滚动新闻 2", exact: true }).getAttribute("aria-pressed"), "true", "newsCarouselManualPause: play resumes automatic advancement");
  await page.getByRole("button", { name: "编辑栏目", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await page.screenshot({ path: "test-results/news-channel-editor-fixture.png", animations: "disabled" });
  await dialog.getByRole("button", { name: "＋ Linux", exact: true }).click();
  await dialog.getByRole("button", { name: "编辑", exact: true }).click();
  assert.equal(await dialog.getByRole("button", { name: "最新", exact: true }).isDisabled(), true, "newsChannelEditor: latest remains fixed");
  await dialog.getByRole("button", { name: "移除安卓", exact: true }).click();
  await dialog.getByRole("button", { name: "前移Linux", exact: true }).click();
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await page.waitForFunction(() => window.__newsTest.settings.newsChannels.includes("linuxsm") && !window.__newsTest.settings.newsChannels.includes("android"));
  await page.reload();
  await page.locator(".news-row").waitFor();
  const ids = await page.evaluate(() => window.__newsTest.settings.newsChannels);
  assert.equal(ids.at(-2), "linuxsm", "newsChannelEditorPersistence: added, removed and reordered channels survive reload");
  assert.equal(await page.getByRole("tab", { name: "安卓", exact: true }).count(), 0);
  await page.getByRole("button", { name: "编辑栏目", exact: true }).click();
  await dialog.getByRole("button", { name: "＋ 安卓", exact: true }).click();
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  assert.equal(await page.getByRole("tab", { name: "安卓", exact: true }).count(), 0, "newsChannelEditorCancel: cancellation preserves saved selection");
  await page.getByRole("tab", { name: "热榜", exact: true }).click();
  await page.waitForFunction(() => window.__newsTest.calls.some((call) => call.command === "get_news" && call.channel === "rankm"));
  assert.equal(await page.getByRole("region", { name: "滚动新闻" }).count(), 0, "newsChannelSwitch: carousel is scoped to latest");
  assert.equal(await page.getByRole("button", { name: "加载更多", exact: true }).count(), 0, "newsRanking: ranking has no chronological pagination");
  await page.getByRole("button", { name: "设置", exact: true }).last().click();
  await page.locator(".settings-sections").getByRole("button", { name: "关于" }).click();
  const check = page.getByRole("button", { name: "检查更新", exact: true });
  await check.click();
  await page.getByRole("status").filter({ hasText: "已是最新版本" }).waitFor();
  await page.evaluate(() => { window.__newsTest.available = true; });
  await check.click();
  await page.getByRole("status").filter({ hasText: "发现新版本 v0.1.12" }).waitFor();
  assert.match(await page.locator(".about-update-result").innerText(), /手动下载.*商店版.*安装版/s, "portableUpdateNotice: identifies manual replacement and recommends silent-update editions");
  assert.equal(await page.getByRole("button", { name: "下载并静默更新", exact: true }).count(), 0);
  assert.equal(await page.evaluate(() => window.__newsTest.calls.filter((call) => call.command === "check_for_updates").length), 2, "updateEveryClick: second check fetches fresh availability");
  await page.evaluate(() => { window.__newsTest.mode = "installed"; window.__newsTest.failInstall = true; });
  await check.click();
  await page.getByRole("button", { name: "下载并静默更新", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.__newsTest.calls.filter((call) => call.command === "install_update").length), 0, "installedUpdateRequiresConsent: checking does not install");
  await page.getByRole("button", { name: "下载并静默更新", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "模拟签名验证失败" }).waitFor();
  assert.ok(await page.evaluate(() => window.__newsTest.calls.some((call) => call.command === "install_update" && call.version === "0.1.12")), "installedUpdateRequiresConsent: install receives exactly the displayed version");
  await page.evaluate(() => { window.__newsTest.failInstall = false; });
  await check.click();
  await page.getByRole("button", { name: "下载并静默更新", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "已交给安装器" }).waitFor();
  await page.evaluate(() => { window.__newsTest.failCheck = true; });
  await check.click();
  await page.getByRole("status").filter({ hasText: "模拟网络失败" }).waitFor();
  assert.equal(await check.isEnabled(), true, "updateFailureRetry: failed checks release the action");
  await page.evaluate(() => { window.__newsTest.failCheck = false; window.__newsTest.mode = "store"; window.__newsTest.available = false; });
  await check.click();
  await page.getByRole("status").filter({ hasText: "Microsoft Store" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "下载并静默更新", exact: true }).count(), 0, "storeUpdateIsolation: no installer action");
  await page.getByRole("button", { name: "资讯", exact: true }).click();
  for (const width of [1280, 690, 375, 320]) {
    await page.setViewportSize({ width, height: 860 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `newsResponsive: no window overflow at ${width}`);
    await page.getByRole("button", { name: "编辑栏目", exact: true }).click();
    assert.equal(await dialog.evaluate((element) => element.scrollWidth > element.clientWidth + 1), false, `newsChannelEditorResponsive: no dialog overflow at ${width}`);
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
  }
  assert.deepEqual(errors, []);
  console.log("PASS newsCarouselTargets, newsCarouselControls, newsCarouselManualPause, newsChannelEditorPersistence, newsChannelEditorCancel, newsChannelSwitch, newsRanking, portableUpdateNotice, updateEveryClick, installedUpdateRequiresConsent, installedUpdateSuccess, updateFailureRetry, storeUpdateIsolation, newsResponsive, newsChannelEditorResponsive");
} finally { await browser.close(); }
