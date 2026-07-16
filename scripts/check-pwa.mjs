import { readFile, readdir, stat } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dist = resolve(root, "dist");
const failures = [];

const fail = (message) => failures.push(message);

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    fail(`Cannot read valid JSON: ${path} (${error.message})`);
    return null;
  }
}

async function exists(path) {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function pngSize(path) {
  const bytes = await readFile(path);
  const signature = bytes.subarray(1, 4).toString("ascii");
  if (signature !== "PNG" || bytes.length < 24) return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

async function directorySize(path) {
  let total = 0;
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = resolve(path, entry.name);
    total += entry.isDirectory() ? await directorySize(child) : (await stat(child)).size;
  }
  return total;
}

const manifestPath = resolve(dist, "manifest.webmanifest");
const manifest = await readJson(manifestPath);
if (manifest) {
  if (manifest.start_url !== "./") fail("manifest start_url must be ./ for GitHub Pages");
  if (manifest.scope !== "./") fail("manifest scope must be ./ for GitHub Pages");
  if (manifest.display !== "standalone") fail("manifest display must be standalone");
  if (manifest.orientation !== "landscape") fail("manifest orientation must be landscape");
  if (!Array.isArray(manifest.icons) || manifest.icons.length < 3) fail("manifest needs any and maskable icons");
  for (const icon of manifest.icons ?? []) {
    const relative = String(icon.src ?? "").replace(/^\.\//, "");
    const iconPath = resolve(dist, relative);
    if (!(await exists(iconPath))) {
      fail(`missing manifest icon: ${relative}`);
      continue;
    }
    const expected = Number(String(icon.sizes ?? "").split("x")[0]);
    const dimensions = await pngSize(iconPath);
    if (!dimensions || dimensions.width !== expected || dimensions.height !== expected) {
      fail(`icon dimensions do not match manifest: ${relative}`);
    }
  }
}

for (const required of ["index.html", "sw.js", "assets/third-party/kenney-tiny-dungeon/Tilemap/tilemap_packed.png"]) {
  if (!(await exists(resolve(dist, required)))) fail(`missing production file: ${required}`);
}

const html = await readFile(resolve(dist, "index.html"), "utf8");
if (!html.includes('rel="manifest"')) fail("production HTML does not link the web manifest");
if (/\b(?:src|href)="\/(?!\/)/.test(html)) fail("production HTML contains a root-absolute asset URL");

const totalBytes = await directorySize(dist);
const budgetBytes = 4 * 1024 * 1024;
if (totalBytes > budgetBytes) fail(`dist exceeds 4 MiB budget: ${(totalBytes / 1024 / 1024).toFixed(2)} MiB`);

if (failures.length > 0) {
  failures.forEach((message) => console.error(`ERROR: ${message}`));
  process.exitCode = 1;
} else {
  console.log(`PWA validation passed: ${(totalBytes / 1024 / 1024).toFixed(2)} MiB production build.`);
}
