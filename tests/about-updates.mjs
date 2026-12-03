import assert from "node:assert/strict";

export async function checkAboutUpdates(page) {
  await page.setViewportSize({ width: 1280, height: 860 });
  for (const channel of ["store", "macos", "standalone", "linux"]) {
    await page.evaluate((value) => sessionStorage.setItem("fixture-channel", value), channel);
    await page.reload();
    await page.getByRole("button", { name: "设置", exact: true }).last().click();
    await page.locator(".settings-sections").getByRole("button", { name: "关于" }).click();
    assert.equal(await page.locator(".about-card strong").innerText(), "ITFamily");
    assert.equal(await page.locator(".about-links button").count(), 2, "aboutChannelActions: only website and update");
    assert.match(await page.locator(".about-card p").innerText(), channel === "store" ? /Microsoft Store/ : channel === "macos" ? /macOS Apple Silicon/ : channel === "linux" ? /Linux x64 预览版/ : /Windows 便携版/);
    await page.getByRole("button", { name: "官网", exact: true }).click();
    assert.ok(await page.evaluate(() => window.__fixture.calls.some((call) => call.command === "open_external" && call.url === "https://smileher.github.io/ITFamily/")));
    await page.getByRole("button", { name: "检查更新", exact: true }).click();
    assert.ok(await page.evaluate(() => window.__fixture.calls.some((call) => call.command === "check_for_updates")));
    if (channel === "store") {
      await page.locator(".settings-sections").getByRole("button", { name: "外观" }).click();
      await page.getByRole("button", { name: "浅色", exact: true }).click();
      await page.locator(".app.light").waitFor();
      await page.locator(".settings-sections").getByRole("button", { name: "关于" }).click();
      assert.equal(await page.locator(".store-badge-light").isVisible(), true);
      assert.equal(await page.locator(".store-badge-dark").isVisible(), false);
      await page.locator(".settings-sections").getByRole("button", { name: "外观" }).click();
      await page.getByRole("button", { name: "深色", exact: true }).click();
      await page.locator(".app.dark").waitFor();
      await page.locator(".settings-sections").getByRole("button", { name: "关于" }).click();
      assert.equal(await page.locator(".store-badge-dark").isVisible(), true);
      assert.equal(await page.locator(".store-badge-light").isVisible(), false);
    } else {
      assert.equal(await page.locator(".store-update-button").count(), 0);
      assert.match(await page.locator(".about-update").innerText(), /官网/);
    }
  }
  return { aboutChannelActions: "pass", aboutStoreBadgeThemes: "pass" };
}
