import assert from "node:assert/strict";

export async function checkThemeUI(page) {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.getByRole("button", { name: "设置", exact: true }).last().click();
  await page.locator(".settings-sections").getByRole("button", { name: "外观" }).click();
  await page.getByRole("button", { name: "浅色", exact: true }).click();
  await page.locator(".app.light").waitFor();
  await page.waitForFunction(() => !document.documentElement.classList.contains("appearance-changing"));
  await page.evaluate(() => {
    window.__themeAnimations = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      if (options?.pseudoElement === "::view-transition-new(root)") window.__themeAnimations.push({ frames, options });
      return animate.call(this, frames, options);
    };
  });
  await page.getByRole("button", { name: "深色", exact: true }).click();
  await page.locator(".app.dark").waitFor();
  await page.waitForFunction(() => !document.documentElement.classList.contains("appearance-changing"));
  assert.equal(await page.evaluate(() => window.__themeAnimations.at(-1).options.duration), 450, "themeManualCircle: native browser uses circular reveal");
  const light = page.getByRole("button", { name: "浅色", exact: true });
  const box = await light.boundingBox();
  await light.focus();
  await page.keyboard.press("Enter");
  await page.locator(".app.light").waitFor();
  await page.waitForFunction(() => !document.documentElement.classList.contains("appearance-changing"));
  assert.equal(await page.evaluate(() => window.__themeAnimations.at(-1).frames.clipPath[0]), `circle(0px at ${box.x + box.width / 2}px ${box.y + box.height / 2}px)`, "themeKeyboardOrigin: reveal starts at button center");
  const count = await page.evaluate(() => window.__themeAnimations.length);
  await light.click();
  assert.equal(await page.evaluate(() => window.__themeAnimations.length), count, "themeSameAppearance: no redundant animation");
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByRole("button", { name: "跟随系统", exact: true }).click();
  await page.waitForFunction(() => window.__fixture.settings.theme === "system");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.locator(".app.dark").waitFor();
  await page.waitForFunction(() => !document.documentElement.classList.contains("appearance-changing"));
  assert.equal(await page.evaluate(() => window.__fixture.settings.theme), "system", "themeSystemChange: follows OS without replacing saved preference");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const beforeReduced = await page.evaluate(() => window.__themeAnimations.length);
  await light.click();
  await page.locator(".app.light").waitFor();
  await page.waitForFunction(() => window.__fixture.settings.theme === "light");
  assert.equal(await page.evaluate(() => window.__themeAnimations.length), beforeReduced, "themeReducedMotion: applies and persists without animation");
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  assert.equal(await page.locator(".app.light").count(), 1, "themeExplicitPreference: ignores OS appearance change");
  await page.evaluate(() => {
    const choices = document.querySelectorAll(".theme-options button");
    choices[2].click();
    choices[1].click();
  });
  await page.waitForFunction(() => window.__fixture.settings.theme === "light" && !document.documentElement.classList.contains("appearance-changing"));
  assert.equal(await page.locator(".app.light").count(), 1, "themeRapidSelection: final choice remains effective");
  return { themeManualCircle: "pass", themeKeyboardOrigin: "pass", themeSystemChange: "pass", themeReducedMotion: "pass", themeRapidSelection: "pass" };
}
