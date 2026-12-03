import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export async function createUpdaterManifest(directory, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Invalid release version");
  const platforms = {};
  for (const [arch, target] of [["x64", "windows-x86_64"], ["arm64", "windows-aarch64"]]) {
    const name = `ITFamily_${version}_${arch}_setup.exe`;
    const file = path.join(directory, `windows-${arch}`, name);
    if (!(await fs.stat(file)).size) throw new Error(`Empty installer: ${name}`);
    const signature = (await fs.readFile(file + ".sig", "utf8")).trim();
    if (!signature || !/^[A-Za-z0-9+/=\r\n]+$/.test(signature)) throw new Error(`Invalid updater signature: ${name}`);
    platforms[target] = { signature, url: `https://github.com/Smileher/ITFamily/releases/download/v${version}/${name}` };
  }
  return { version, notes: `ITFamily v${version}`, pub_date: new Date().toISOString(), platforms };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [, , directory, version, output] = process.argv;
  if (!directory || !output) throw new Error("Usage: node scripts/create-updater-manifest.mjs <artifacts> <version> <output>");
  await fs.writeFile(output, JSON.stringify(await createUpdaterManifest(directory, version), null, 2) + "\n", "utf8");
}
