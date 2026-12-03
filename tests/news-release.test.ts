import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { newsSlides } from "../src/news-domain.ts";
import { createUpdaterManifest } from "../scripts/create-updater-manifest.mjs";

test("newsSlidesPreserveOfficialTargetsAndAdsRejectUnsafeUrls", () => {
  const valid = { title: "测试轮播", image: "https://img.ithome.com/focus.jpg", link: "https://www.ithome.com/0/001/000.htm", isad: true };
  assert.deepEqual(newsSlides([valid, { ...valid, link: "javascript:alert(1)" }, { ...valid, image: "file:///private.png" }, null, {}]), [valid]);
  assert.deepEqual(newsSlides([]), []);
  assert.throws(() => newsSlides({ slides: [] }), /格式已变化/);
});

test("updaterManifestRequiresBothArchitecturesAndSignedMatchingArtifacts", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "itfamily-manifest-"));
  try {
    for (const architecture of ["x64", "arm64"]) {
      const directory = path.join(root, `windows-${architecture}`); await fs.mkdir(directory);
      const installer = path.join(directory, `ITFamily_0.1.12_${architecture}_setup.exe`);
      await fs.writeFile(installer, "synthetic installer fixture", "utf8");
      await fs.writeFile(installer + ".sig", Buffer.from(`synthetic ${architecture} signature fixture`).toString("base64"), "utf8");
    }
    const manifest = await createUpdaterManifest(root, "0.1.12");
    assert.equal(manifest.version, "0.1.12");
    assert.deepEqual(Object.keys(manifest.platforms), ["windows-x86_64", "windows-aarch64"]);
    assert.match(manifest.platforms["windows-x86_64"].url, /\/v0.1.12\/ITFamily_0.1.12_x64_setup.exe$/);
    assert.notEqual(manifest.platforms["windows-x86_64"].signature, manifest.platforms["windows-aarch64"].signature);
    await assert.rejects(createUpdaterManifest(root, "../wrong"), /Invalid release version/);
    const signature = path.join(root, "windows-arm64/ITFamily_0.1.12_arm64_setup.exe.sig");
    await fs.writeFile(signature, "", "utf8");
    await assert.rejects(createUpdaterManifest(root, "0.1.12"), /Invalid updater signature/);
    await fs.rm(signature);
    await assert.rejects(createUpdaterManifest(root, "0.1.12"), /ENOENT/);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
