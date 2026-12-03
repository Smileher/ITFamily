import assert from "node:assert/strict";

export async function checkAboutUpdates(page) {
  await page.setViewportSize({ width: 1280, height: 860 });
  for (const channel of ["store", "installed", "macos", "standalone", "linux"]) {
    await page.evaluate((value) => sessionStorage.setItem("fixture-channel", value), channel);
    await page.reload();
    await page.getByRole("button", { name: "设置", exact: true }).last().click();
    await page.locator(".settings-sections").getByRole("button", { name: "关于" }).click();
    assert.equal(await page.locator(".about-card strong").innerText(), "ITFamily");
    assert.equal(await page.locator(".about-links button").count(), 3, "aboutChannelActions: official site, product site and update");
    assert.match(await page.locator(".about-card p").innerText(), channel === "store" ? /Microsoft Store/ : channel === "installed" ? /Windows 安装版/ : channel === "macos" ? /macOS Apple Silicon/ : channel === "linux" ? /Linux x64 预览版/ : /Windows 便携版/);
    await page.getByRole("button", { name: "IT之家官网", exact: true }).click();
    assert.ok(await page.evaluate(() => window.__fixture.calls.some((call) => call.command === "open_external" && call.url === "https://www.ithome.com/")));
    await page.getByRole("button", { name: "产品网站", exact: true }).click();
    assert.ok(await page.evaluate(() => window.__fixture.calls.some((call) => call.command === "open_external" && call.url === "https://smileher.github.io/ITFamily/")));
    await page.getByRole("button", { name: "检查更新", exact: true }).click();
    assert.ok(await page.evaluate(() => window.__fixture.calls.some((call) => call.command === "check_for_updates")));
    assert.equal(await page.locator(".store-update-button").count(), 0);
    assert.match(await page.locator(".about-update").innerText(), channel === "store" ? /Microsoft Store/ : channel === "installed" ? /签名校验.*静默安装/ : /便携版需手动下载/);
  }
  return { aboutChannelActions: "pass", aboutChannelUpdatePolicy: "pass" };
}
