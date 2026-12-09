import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import net from "node:net";
import { chromium } from "playwright";

// Build with this dedicated identifier before running; never modify the user's app data.
const identifier = "com.smileher.ithomedesktop.backgroundtest";
const executable = process.env.ITHOME_NOTIFICATION_EXE;
const data = path.join(process.env.LOCALAPPDATA, identifier);
const output = "test-results/notifications/native.json";
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("native_background_releases_webview_delivers_delayed_test_and_restores_window", { timeout: 240000 }, async () => {
  assert.ok(executable, "Set ITHOME_NOTIFICATION_EXE to the isolated test build");
  assert.ok((await fs.readFile(executable)).includes(Buffer.from(identifier)), "Only run a binary built with the isolated notification-test identifier");
  await assert.rejects(fs.access(path.join(data, "session.bin")), { code: "ENOENT" });
  const port = await new Promise((resolve) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => { const port = server.address().port; server.close(() => resolve(port)); });
  });
  const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-allow-origins=*` };
  const child = spawn(executable, [], { windowsHide: true, stdio: "ignore", env });
  const report = { identifier, checks: [], samples: [] };
  let browser;
  async function connect() {
    for (let i = 0; i < 120; i++) {
      assert.equal(child.exitCode, null, "Rust process must remain alive");
      try {
        const endpoint = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl;
        browser = await chromium.connectOverCDP(endpoint);
        for (let j = 0; j < 30; j++) {
          const page = browser.contexts()[0]?.pages().find((page) => /localhost|127\.0\.0\.1/.test(page.url()));
          if (page) {
            await page.waitForFunction(() => !!window.__TAURI_INTERNALS__);
            await page.locator(".app").waitFor();
            await page.locator("#startup-splash").waitFor({ state: "detached", timeout: 45000 });
            return page;
          }
          await delay(200);
        }
      } catch {}
      await delay(250);
    }
    throw new Error("Native WebView did not become available");
  }
  const call = (page, command, args = {}) => page.evaluate(({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args), { command, args });
  function closeWindow() {
    const result = spawnSync("pwsh", ["-NoProfile", "-Command", `(Get-Process -Id ${child.pid}).CloseMainWindow()`], { encoding: "utf8", windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "True");
  }
  function sample(stage) {
    const command = `$taskRoot=${child.pid};$all=Get-CimInstance Win32_Process;$taskIds=@($taskRoot);for($i=0;$i -lt $taskIds.Count;$i++){$taskIds+=@($all|Where-Object ParentProcessId -eq $taskIds[$i]|Select-Object -ExpandProperty ProcessId)};$perf=Get-CimInstance Win32_PerfFormattedData_PerfProc_Process|Where-Object {$_.IDProcess -in $taskIds};[pscustomobject]@{privateMb=[math]::Round((($perf|Measure-Object WorkingSetPrivate -Sum).Sum/1MB),1);processCount=@($perf).Count;webviewCount=@($all|Where-Object {$_.ProcessId -in $taskIds -and $_.Name -eq 'msedgewebview2.exe'}).Count}|ConvertTo-Json -Compress`;
    const result = spawnSync("pwsh", ["-NoProfile", "-Command", command], { encoding: "utf8", windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    const value = { stage, ...JSON.parse(result.stdout) };
    report.samples.push(value);
    console.log(JSON.stringify(value));
    return value;
  }
  try {
    let page = await connect();
    // The isolated build creates this database during startup, before any test writes.
    await fs.access(path.join(data, "data.sqlite3"));
    const boot = await call(page, "bootstrap");
    assert.equal(boot.profile.id, 0);
    assert.equal(boot.settings.notificationsEnabled, true);
    await call(page, "save_settings", { settings: { ...boot.settings, backgroundNoticeSeen: true, notificationsEnabled: true, backgroundNotifications: true, notifyNews: true, autoOpenArticle: false } });
    for (const kind of ["news", "news-replies", "circle-replies", "messages"]) await call(page, "test_notification", { kind, delayed: false });
    const invalid = await page.evaluate(async () => {
      try { await window.__TAURI_INTERNALS__.invoke("test_notification", { kind: "invalid", delayed: false }); return null; }
      catch (error) { return error; }
    });
    assert.equal(invalid.code, "validation");
    report.checks.push("live official news and three local test categories handed to Windows; invalid category rejected");
    await page.waitForFunction(async () => (await window.__TAURI_INTERNALS__.invoke("notice_status")).checkedAt > 0);
    const initial = await call(page, "notice_status");
    sample("window-open");
    await call(page, "test_notification", { kind: "messages", delayed: true });
    const closed = page.waitForEvent("close");
    closeWindow();
    await closed;
    await delay(15000);
    assert.equal(child.exitCode, null);
    const background = sample("window-closed");
    assert.equal(background.webviewCount, 0, "Closing must release every WebView process");
    report.checks.push("window destroyed; Rust remains alive without WebView");
    // Leave Rust alone for a full polling interval. No frontend IPC can wake the worker.
    await delay(120000);
    const reopeners = Array.from({ length: 3 }, () => spawn(executable, [], { windowsHide: true, stdio: "ignore", env }));
    await Promise.all(reopeners.map((process) => new Promise((resolve, reject) => {
      process.once("error", reject);
      process.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`second instance exited ${code}`)));
    })));
    page = await connect();
    assert.deepEqual(await call(page, "plugin:window|get_all_windows"), ["main"], "Concurrent activations must create exactly one native window");
    assert.equal(browser.contexts().flatMap((context) => context.pages()).length, 1, "The restored window has exactly one responsive WebView");
    const status = await call(page, "notice_status");
    assert.ok(status.checkedAt > initial.checkedAt + 100, "Rust must poll while no WebView exists");
    assert.match(status.testResult, /测试通知已交给系统/);
    report.checks.push("background poll and delayed notification complete; three concurrent launches restore one responsive native window and WebView");
    const saved = (await call(page, "bootstrap")).settings;
    await call(page, "save_settings", { settings: { ...saved, backgroundNotifications: false } });
    const exited = new Promise((resolve) => child.once("exit", resolve));
    closeWindow();
    await exited;
    assert.equal(child.exitCode, 0);
    assert.equal(JSON.parse(await fs.readFile(path.join(data, "settings.json"), "utf8")).backgroundNotifications, false);
    report.checks.push("background opt-out persists and closing exits Rust");
  } finally {
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.writeFile(output, JSON.stringify(report, null, 2), "utf8");
    await browser?.close().catch(() => {});
    if (child.exitCode === null) child.kill();
  }
});
