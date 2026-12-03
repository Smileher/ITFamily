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
      assert.equal(await page.locator(".download-option").count(), 4, "platformDownloads: Windows x64/ARM64 portable, Apple Silicon Mac and Store");
      assert.equal(await page.locator('.store-download').getAttribute('href'), "https://apps.microsoft.com/detail/9PL7J9WNJTJC", "platformDownloads: own Store product identity");
      assert.equal(await page.locator('a[href$="_setup.exe"]').count(), 0, "platformDownloads: no installer download");
      assert.match(await page.title(), /ITFamily/);
      for (const architecture of ["x64", "ARM64"]) {
        const portable = page.locator(".download-option").filter({ hasText: `Windows ${architecture}` });
        const portableHref = await portable.getAttribute("href");
        if (portableHref) assert.ok(portableHref.endsWith(`_${architecture.toLowerCase()}_portable.zip`) && /\/ITFamily_\d+\.\d+\.\d+_/.test(portableHref), "portableDownloadBrand: matching architecture and ITFamily package");
        else assert.match(await portable.innerText(), /暂未发布|Not released yet/, "portableDownloadUnavailable: honest availability");
      }
      const mac = page.locator(".download-option").filter({ hasText: "Apple Silicon" });
      const href = await mac.getAttribute("href");
      if (href) assert.match(href, /\/ITFamily_\d+\.\d+\.\d+_mac_arm64\.dmg$/, "macDownloadBrand: only renamed packages");
      else assert.match(await mac.innerText(), /暂未发布|Not released yet/, "macDownloadUnavailable: honest availability");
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
  await page.screenshot({
    path: "test-results/site-light.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "切换明暗主题" }).click();
  assert.equal(
    await page.evaluate(() => document.documentElement.style.colorScheme),
    "dark",
  );
  await page.screenshot({ path: "test-results/site-dark.png", fullPage: true });
  assert.deepEqual(errors, []);
  console.log(
    "Site: 3 pages, 4 viewport widths, theme toggle and screenshots passed",
  );
} finally {
  await browser.close();
  server.close();
}
