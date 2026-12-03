import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { chromium } from "playwright";

const executable = path.resolve(process.env.ITHOME_NATIVE_EXE || "src-tauri/target/x86_64-pc-windows-msvc/release/ITFamily.exe");
const version = JSON.parse(await fs.readFile("package.json", "utf8")).version;
const expectedChannel = process.env.ITHOME_EXPECT_CHANNEL || "store";
assert.ok(["store", "standalone", "installed"].includes(expectedChannel));
const systemPreference = execFileSync("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize", "/v", "AppsUseLightTheme"], { encoding: "utf8" });
const systemValue = systemPreference.match(/AppsUseLightTheme\s+REG_DWORD\s+0x([01])\b/);
assert.ok(systemValue, "nativeSystemPreference: read Windows application theme");
const systemTheme = systemValue[1] === "0" ? "dark" : "light";
const port = await new Promise((resolve) => {
  const server = net.createServer();
  server.listen(0, "127.0.0.1", () => {
    const value = server.address().port;
    server.close(() => resolve(value));
  });
});
const child = spawn(executable, [], {
  windowsHide: false,
  stdio: "ignore",
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-allow-origins=*` },
});
let browser, page, original;
const errors = [];
const report = {};
const call = (command, args = {}) => page.evaluate(({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args), { command, args });
try {
  let endpoint;
  for (let attempt = 0; attempt < 100; attempt++) {
    assert.equal(child.exitCode, null, "nativeAppearanceProcess: application remains running");
    try { endpoint = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl; } catch {}
    if (endpoint) break;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  assert.ok(endpoint, "nativeAppearanceProcess: no other application instance may own the window");
  browser = await chromium.connectOverCDP(endpoint);
  for (let attempt = 0; attempt < 50; attempt++) {
    page = browser.contexts()[0].pages().find((value) => /localhost|tauri\.localhost/.test(value.url()));
    if (page) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(page);
  await page.emulateMedia({ colorScheme: null });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.waitForFunction(() => !!window.__TAURI_INTERNALS__);
  const boot = await call("bootstrap");
  original = boot.settings;
  assert.equal(boot.version, version, "nativeProductBrand: current package version");
  assert.equal(await call("plugin:window|title", { label: "main" }), `ITFamily · IT之家第三方客户端 · 非官方 · v${version}`, "nativeProductBrand: native window title");
  for (const theme of ["light", "dark", "light", "dark", "system"]) {
    await call("save_settings", { settings: { ...original, theme } });
    const saved = await call("bootstrap");
    assert.equal(saved.settings.theme, theme, "nativeThemePersistence: saved preference");
    const expected = theme === "system" ? systemTheme : theme;
    assert.equal(await call("plugin:window|theme", { label: "main" }), expected, `nativeThemeTitlebar: native window follows ${theme}`);
    await page.reload();
    await page.locator(`.app.${expected}`).waitFor();
    assert.equal(await call("plugin:window|theme", { label: "main" }), expected, "nativeThemeReload: UI and native window agree");
  }
  await page.getByRole("button", { name: "设置", exact: true }).last().click();
  await page.locator(".settings-sections").getByRole("button", { name: "关于" }).click();
  assert.equal(await page.locator(".about-card strong").innerText(), "ITFamily", "nativeAboutBrand: product name");
  assert.equal(await page.locator(".about-links button").count(), 3, "nativeAboutActions: official website, product website and updates");
  assert.equal(boot.channel, expectedChannel, "nativeBuildChannel: Store and portable builds stay distinct");
  assert.equal(await page.locator(".store-update-button").count(), 0, "nativeAboutUpdateChannel: uniform update action");
  assert.match(await page.locator(".about-card p").innerText(), expectedChannel === "store" ? /Microsoft Store/ : expectedChannel === "installed" ? /Windows 安装版/ : /Windows 便携版/, "nativeAboutUpdateChannel: matching distribution label");
  assert.match(await page.locator(".about-update").innerText(), expectedChannel === "store" ? /Microsoft Store/ : expectedChannel === "installed" ? /静默安装/ : /手动下载/, "nativeAboutUpdateChannel: matching update destination");
  assert.deepEqual(errors, [], "nativeAppearanceErrors: no runtime exceptions");
  Object.assign(report, { nativeProductBrand: "pass", nativeThemePersistence: "pass", nativeThemeTitlebar: "pass", nativeThemeReload: "pass", nativeAboutActions: "pass", nativeBuildChannel: "pass", nativeAboutUpdateChannel: "pass", nativeAppearanceErrors: "pass" });
} finally {
  // Restore preferences even when an assertion fails; never print account or session data.
  try {
    if (page && original) {
      await call("save_settings", { settings: original });
      assert.deepEqual((await call("bootstrap")).settings, original, "nativeAppearanceRestoration: original settings restored");
    }
  } finally {
    await browser?.close();
    child.kill();
  }
}
await fs.mkdir("test-results", { recursive: true });
await fs.writeFile(`test-results/native-appearance-${expectedChannel}.json`, JSON.stringify(report, null, 2), "utf8");
console.log(JSON.stringify(report, null, 2));
