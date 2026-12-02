import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium } from "playwright";
import { defaultSettings } from "../src/types.ts";

const base = process.env.ITHOME_TEST_URL || "http://127.0.0.1:5184";
let browser;
before(async () => {
  await fs.mkdir("test-results/notifications", { recursive: true });
  browser = await chromium.launch({ headless: true, channel: "msedge" });
});
after(async () => { await browser?.close(); });

async function fixture(patch = {}, target = null) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  await page.addInitScript(({ defaults, target }) => {
    window.isTauri = true;
    const stored = sessionStorage.getItem("notification-test-settings");
    const state = window.__noticeFixture = {
      settings: stored ? JSON.parse(stored) : defaults,
      calls: [], callbacks: {}, listeners: {}, next: 0, target,
      failedTest: false, blockedSettings: false, releaseSettings: null,
      emit(name, payload) {
        for (const entry of Object.values(state.listeners)) {
          if (entry.event === name) state.callbacks[entry.handler]?.({ event: name, id: entry.id, payload });
        }
      },
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      transformCallback(callback) { const id = ++state.next; state.callbacks[id] = callback; return id; },
      unregisterCallback(id) { delete state.callbacks[id]; },
      convertFileSrc(path) { return path; },
      async invoke(command, args = {}) {
        state.calls.push({ command, ...args });
        if (command === "plugin:event|listen") {
          const id = ++state.next; state.listeners[id] = { id, event: args.event, handler: args.handler }; return id;
        }
        if (command === "plugin:event|unlisten") { delete state.listeners[args.eventId]; return; }
        if (command.startsWith("plugin:")) return;
        if (command === "bootstrap") return { settings: state.settings, profile: { id: 0, nick: "" }, channel: "preview", version: "notification-test", warnings: [] };
        if (command === "save_settings") {
          if (state.blockedSettings) await new Promise((resolve) => { state.releaseSettings = resolve; });
          state.settings = args.settings;
          sessionStorage.setItem("notification-test-settings", JSON.stringify(state.settings));
          return state.settings;
        }
        if (command === "get_news" || command === "get_deals") return { data: [], savedAt: 1, stale: false };
        if (command === "get_stats") return { cacheBytes: 0, historyCount: 0, favoritesCount: 0 };
        if (command === "notice_status") return { account: 0, badges: { comments: 0, posts: 0, messages: 0 }, notificationError: "" };
        if (command === "take_notification_target") { const target = state.target; state.target = null; return target; }
        if (command === "test_notification") { if (state.failedTest) throw new Error("系统已关闭通知权限"); return; }
        if (command === "close_main" || command === "save_draft" || command === "validate_session") return;
        if (command === "local_items" || command === "get_drafts") return [];
        throw new Error(`Unsupported notification fixture command: ${command}`);
      },
    };
  }, { defaults: { ...defaultSettings, autoOpenArticle: false, validateSessionOnStart: false, ...patch }, target });
  await page.goto(base);
  return page;
}

async function openSettings(page) {
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.locator(".settings-sections").getByRole("button", { name: "通知", exact: false }).click();
  await page.locator(".notification-overview").waitFor();
}

test("first_use_explains_background_and_persists_close_to_exit_choice", async () => {
  const page = await fixture();
  await page.getByRole("dialog").filter({ hasText: "关掉窗口，也能收到消息" }).waitFor();
  await page.waitForTimeout(350);
  await page.screenshot({ path: "test-results/notifications/first-use.png" });
  await page.setViewportSize({ width: 375, height: 650 });
  const intro = await page.locator(".background-notice-dialog").boundingBox();
  assert.ok(intro.x >= 0 && intro.x + intro.width <= 375);
  await page.getByRole("button", { name: "关闭窗口时退出", exact: true }).scrollIntoViewIfNeeded();
  assert.equal(await page.getByRole("button", { name: "关闭窗口时退出", exact: true }).isVisible(), true);
  await page.setViewportSize({ width: 1280, height: 860 });
  assert.equal(await page.evaluate(() => window.__noticeFixture.settings.notificationsEnabled), true);
  await page.getByRole("button", { name: "关闭窗口时退出", exact: true }).click();
  await page.waitForFunction(() => window.__noticeFixture.settings.backgroundNoticeSeen);
  assert.equal(await page.evaluate(() => window.__noticeFixture.settings.backgroundNotifications), false);
  assert.equal(await page.evaluate(() => window.__noticeFixture.settings.notificationsEnabled), true);
  await page.reload();
  await openSettings(page);
  assert.equal(await page.locator(".background-notice-dialog").count(), 0);
  assert.equal(await page.getByRole("switch", { name: "关闭窗口后继续接收通知" }).isChecked(), false);
  await page.close();
});

test("keep_background_shows_once_and_preserves_existing_opt_out", async () => {
  const page = await fixture();
  await page.getByRole("button", { name: "知道了，保持开启", exact: true }).click();
  await page.waitForFunction(() => window.__noticeFixture.settings.backgroundNoticeSeen);
  await page.reload();
  await openSettings(page);
  assert.equal(await page.locator(".background-notice-dialog").count(), 0);
  assert.equal(await page.getByRole("switch", { name: "关闭窗口后继续接收通知" }).isChecked(), true);
  await page.close();
  const optedOut = await fixture({ notificationsEnabled: false });
  await openSettings(optedOut);
  assert.equal(await optedOut.locator(".background-notice-dialog").count(), 0);
  assert.equal(await optedOut.getByRole("switch", { name: "通知总开关", exact: true }).isChecked(), false);
  assert.equal(await optedOut.getByRole("switch", { name: "关闭窗口后继续接收通知" }).isDisabled(), true);
  await optedOut.close();
});

test("test_buttons_send_each_category_and_delayed_flag_without_reading_messages", async () => {
  const page = await fixture({ backgroundNoticeSeen: true });
  await openSettings(page);
  for (const kind of ["news", "news-replies", "circle-replies", "messages"]) {
    await page.getByRole("combobox", { name: "通知测试类型" }).selectOption(kind);
    await page.getByRole("button", { name: "发送测试通知", exact: true }).click();
    await page.waitForFunction((kind) => window.__noticeFixture.calls.some((call) => call.command === "test_notification" && call.kind === kind && call.delayed === false), kind);
  }
  await page.getByLabel("8 秒后发送，方便关闭窗口测试").check();
  await page.getByRole("button", { name: "发送测试通知", exact: true }).click();
  await page.waitForFunction(() => window.__noticeFixture.calls.some((call) => call.command === "test_notification" && call.delayed === true));
  assert.deepEqual(await page.evaluate(() => window.__noticeFixture.calls.filter((call) => call.command === "test_notification").map(({ kind, delayed }) => ({ kind, delayed }))), [
    ...["news", "news-replies", "circle-replies", "messages"].map((kind) => ({ kind, delayed: false })),
    { kind: "messages", delayed: true },
  ]);
  assert.match(await page.locator(".notification-test-status").innerText(), /8 秒后发送/);
  assert.equal(await page.evaluate(() => window.__noticeFixture.calls.filter((call) => call.command === "message_read").length), 0);
  await page.getByRole("switch", { name: "关闭窗口后继续接收通知" }).uncheck();
  assert.equal(await page.locator(".notification-test-warning").isVisible(), true);
  await page.close();
});

test("queued_click_reopens_notification_settings_and_live_click_routes_reply_category", async () => {
  const page = await fixture({ backgroundNoticeSeen: true }, "settings:notifications");
  await page.locator(".notification-overview").waitFor();
  assert.equal(await page.evaluate(() => window.__noticeFixture.target), null);
  await page.evaluate(() => { window.__noticeFixture.target = "messages:circle-replies"; window.__noticeFixture.emit("notification-open"); });
  await page.getByRole("tab", { name: "圈子回复", exact: true }).waitFor();
  assert.equal(await page.getByRole("tab", { name: "圈子回复", exact: true }).getAttribute("aria-selected"), "true");
  await page.close();
});

test("notification_settings_fit_small_and_large_windows_in_both_themes", async () => {
  const page = await fixture({ backgroundNoticeSeen: true });
  await openSettings(page);
  await page.screenshot({ path: "test-results/notifications/settings-light.png" });
  for (const width of [375, 620, 1920]) {
    await page.setViewportSize({ width, height: 860 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `window width ${width}`);
    assert.equal(await page.locator(".notification-overview").evaluate((node) => node.scrollWidth <= node.clientWidth), true, `overview width ${width}`);
    const button = page.getByRole("button", { name: "发送测试通知", exact: true });
    await button.scrollIntoViewIfNeeded();
    const bounds = await button.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width, `test button width ${width}`);
    if (width === 375) await page.screenshot({ path: "test-results/notifications/settings-small.png" });
  }
  await page.close();
  const dark = await fixture({ backgroundNoticeSeen: true, theme: "dark" });
  await openSettings(dark);
  await dark.screenshot({ path: "test-results/notifications/settings-dark.png" });
  assert.equal(await dark.locator(".app.dark").count(), 1);
  await dark.close();
});

test("notification_permission_error_is_visible_and_keeps_user_settings", async () => {
  const page = await fixture({ backgroundNoticeSeen: true });
  await openSettings(page);
  await page.evaluate(() => { window.__noticeFixture.failedTest = true; });
  await page.getByRole("button", { name: "发送测试通知", exact: true }).click();
  await page.locator(".notification-test-status").filter({ hasText: "系统已关闭通知权限" }).waitFor();
  assert.equal(await page.getByRole("switch", { name: "通知总开关", exact: true }).isChecked(), true);
  assert.equal(await page.evaluate(() => window.__noticeFixture.calls.filter((call) => call.command === "save_settings").length), 0);
  await page.close();
});

test("closing_waits_for_pending_settings_before_native_background_transition", async () => {
  const page = await fixture({ backgroundNoticeSeen: true });
  await openSettings(page);
  await page.evaluate(() => { window.__noticeFixture.blockedSettings = true; });
  await page.getByRole("switch", { name: "官方热点推送", exact: true }).uncheck();
  await page.waitForFunction(() => !!window.__noticeFixture.releaseSettings);
  await page.evaluate(() => window.__noticeFixture.emit("tauri://close-requested"));
  assert.equal(await page.evaluate(() => window.__noticeFixture.calls.filter((call) => call.command === "close_main").length), 0);
  await page.evaluate(() => { window.__noticeFixture.releaseSettings(); });
  await page.waitForFunction(() => window.__noticeFixture.calls.some((call) => call.command === "close_main"));
  assert.equal(await page.evaluate(() => window.__noticeFixture.settings.notifyNews), false);
  await page.close();
});
