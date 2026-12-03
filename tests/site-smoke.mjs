import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
const root = path.resolve("site/dist");
const server = http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(
      new URL(req.url, "http://localhost").pathname,
    );
    const target = path.resolve(
      root,
      "." + pathname + (pathname.endsWith("/") ? "index.html" : ""),
    );
    if (!target.startsWith(root + path.sep)) {
      res.writeHead(403);
      res.end();
      return;
    }
    const content = await fs.readFile(target);
    res.setHeader(
      "Content-Type",
      target.endsWith(".css")
        ? "text/css"
        : target.endsWith(".js")
          ? "text/javascript; charset=utf-8"
        : target.endsWith(".svg")
          ? "image/svg+xml"
          : target.endsWith(".png")
            ? "image/png"
            : "text/html; charset=utf-8",
    );
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  headless: true,
  ...(process.platform === "win32" ? { channel: "msedge" } : {}),
});
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const route of ["/", "/en/", "/privacy.html"]) {
    await page.goto(url + route);
    assert.ok(await page.locator("h1").innerText());
    if (route !== "/privacy.html") {
      assert.equal(await page.getByRole("tab").count(), 3, "platformTabs: Windows, macOS and Linux");
      assert.equal(await page.locator(".download-option").count(), 7, "platformDownloads: four Windows, one Mac and two Linux packages");
      assert.equal(await page.locator('.hero-actions a[href="#download"]').count(), 1, "siteDownloadAndFeedback: primary action scrolls to downloads");
      assert.equal(await page.locator('.hero-actions a[href="https://github.com/Smileher/ITFamily/issues"]').count(), 1, "siteDownloadAndFeedback: feedback opens issues");
      assert.equal(await page.locator('.release-highlight strong').innerText(), await page.locator('.download-version strong').innerText(), "siteLatestReleaseProminent: hero and downloads agree");
      assert.equal(await page.locator("#download-windows").isVisible(), true);
      assert.equal(await page.locator("#download-mac").isVisible(), false);
      await page.getByRole("tab", { name: "Linux", exact: true }).click();
      assert.equal(await page.locator("#download-linux").isVisible(), true);
      assert.equal(await page.locator("#download-windows").isVisible(), false);
      assert.equal(await page.locator("#download-linux .download-option").count(), 2);
      await page.getByRole("tab", { name: "macOS", exact: true }).click();
      assert.equal(await page.locator("#download-mac").isVisible(), true);
      assert.equal(await page.locator("#download-mac .download-option").count(), 1);
      await page.getByRole("tab", { name: "macOS", exact: true }).press("ArrowRight");
      assert.equal(await page.getByRole("tab", { name: "Linux", exact: true }).getAttribute("aria-selected"), "true", "platformKeyboard: ArrowRight selects Linux");
      await page.getByRole("tab", { name: "Linux", exact: true }).press("Home");
      assert.equal(await page.getByRole("tab", { name: "Windows", exact: true }).getAttribute("aria-selected"), "true", "platformKeyboard: Home selects Windows");
      assert.equal(await page.locator('.store-download').getAttribute('href'), "https://apps.microsoft.com/detail/9PL7J9WNJTJC", "platformDownloads: own Store product identity");
      assert.equal(await page.locator('#download-windows .download-option').count(), 4, "platformDownloads: installers and portable archives have separate choices");
      assert.match(await page.title(), /ITFamily/);
      for (const architecture of ["x64", "ARM64"]) {
        const portable = page.locator(".download-option").filter({ hasText: `Windows ${architecture}` }).filter({ hasText: /便携|Portable/ });
        const portableHref = await portable.getAttribute("href");
        if (portableHref) assert.ok(portableHref.endsWith(`_${architecture.toLowerCase()}_portable.zip`) && /\/ITFamily_\d+\.\d+\.\d+_/.test(portableHref), "portableDownloadBrand: matching architecture and ITFamily package");
        else assert.match(await portable.innerText(), /暂未发布|Not released yet/, "portableDownloadUnavailable: honest availability");
        const installer = page.locator(".download-option").filter({ hasText: `Windows ${architecture}` }).filter({ hasText: /安装版|Installer/ });
        const installerHref = await installer.getAttribute("href");
        if (installerHref) assert.ok(installerHref.endsWith(`_${architecture.toLowerCase()}_setup.exe`), "installerDownloads: matching architecture");
        else assert.match(await installer.innerText(), /暂未发布|Not released yet/, "installerDownloads: does not link to an older installer");
      }
      const mac = page.locator(".download-option").filter({ hasText: "Apple Silicon" });
      const href = await mac.getAttribute("href");
      if (href) assert.match(href, /\/ITFamily_\d+\.\d+\.\d+_mac_arm64\.dmg$/, "macDownloadBrand: only renamed packages");
      else assert.match(await mac.innerText(), /暂未发布|Not released yet/, "macDownloadUnavailable: honest availability");
      for (const extension of [".deb", ".AppImage"]) {
        const linux = page.locator("#download-linux .download-option").filter({ hasText: extension.slice(1) });
        const linuxHref = await linux.getAttribute("href");
        if (linuxHref) assert.match(linuxHref, /\/ITFamily_\d+\.\d+\.\d+_linux_x64\.(?:deb|AppImage)$/, "linuxDownloadBrand: Linux x64 package");
        else assert.match(await linux.innerText(), /暂未发布|Not released yet/, "linuxDownloadUnavailable: honest availability");
      }
      assert.match(await page.locator(".brand").getAttribute("href"), /^(\.\/|\.\.\/en\/)$/);
    }
    for (const width of [1280, 768, 375, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth + 1,
        ),
        false,
        `${route} overflows at ${width}`,
      );
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(url + "/");
  assert.equal(await page.locator(".store-image-light").isVisible(), true, "storeBadgeThemes: official light badge");
  await page.screenshot({
    path: "test-results/site-light.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "切换明暗主题" }).click();
  assert.equal(
    await page.evaluate(() => document.documentElement.style.colorScheme),
    "dark",
  );
  assert.equal(await page.locator(".store-image-dark").isVisible(), true, "storeBadgeThemes: official dark badge");
  assert.equal(await page.locator(".store-image-light").isVisible(), false);
  await page.screenshot({ path: "test-results/site-dark.png", fullPage: true });
  assert.deepEqual(errors, []);
  console.log(
    "Site: 3 pages, 4 viewport widths, theme toggle and screenshots passed",
  );
} finally {
  await browser.close();
  server.close();
}
