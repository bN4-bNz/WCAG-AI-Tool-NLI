import { access, chmod, cp, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtimeDir = path.join(root, "src-tauri", "runtime");
const serverDir = path.join(runtimeDir, "server");
const integrationsDir = path.join(serverDir, "integrations");
const buildDir = path.join(root, ".runtime-build");
const browserCache = path.join(buildDir, "playwright");
const nodeName = process.platform === "win32" ? "node.exe" : "node";
const pdfName = process.platform === "win32" ? "ada-pdf-to-html.exe" : "ada-pdf-to-html";

async function copyRequired(source, destination, label) {
  try {
    await access(source);
  } catch {
    throw new Error(`${label} is missing at ${source}. Install the required runtime dependencies first.`);
  }
  await cp(source, destination, { recursive: true, dereference: true });
}

async function findBinary(directory, fileName) {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const candidate = path.join(directory, entry.name);
    if (entry.isFile() && entry.name.toLowerCase() === fileName.toLowerCase()) return candidate;
    if (entry.isDirectory()) {
      const nested = await findBinary(candidate, fileName);
      if (nested) return nested;
    }
  }
  return undefined;
}

await rm(runtimeDir, { recursive: true, force: true });
await mkdir(integrationsDir, { recursive: true });
await mkdir(buildDir, { recursive: true });
await mkdir(browserCache, { recursive: true });

const stagedNode = path.join(serverDir, nodeName);
await cp(process.execPath, stagedNode);
for (const name of ["playwright", "playwright-core", "axe-core"]) {
  await copyRequired(path.join(root, "node_modules", name), path.join(serverDir, "node_modules", name), name);
}

for (const name of ["server.mjs", "accessibility.mjs", "pdf_to_html.py"]) {
  await cp(path.join(root, "integrations", name), path.join(integrationsDir, name));
}

const playwrightCli = path.join(root, "node_modules", "playwright", "cli.js");
execFileSync(process.execPath, [playwrightCli, "install", "chromium"], {
  cwd: root,
  env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: browserCache },
  stdio: "inherit",
});
await copyRequired(browserCache, path.join(serverDir, "browsers"), "Playwright Chromium");

const python = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
const specDir = path.join(buildDir, "spec");
const pdfBuildDir = path.join(buildDir, "build");
const pdfDistDir = path.join(buildDir, "dist");
execFileSync(
  python,
  [
    "-m",
    "PyInstaller",
    "--clean",
    "--onefile",
    "--name",
    "ada-pdf-to-html",
    "--specpath",
    specDir,
    "--workpath",
    pdfBuildDir,
    "--distpath",
    pdfDistDir,
    path.join(root, "integrations", "pdf_to_html.py"),
  ],
  { cwd: root, stdio: "inherit" },
);
const stagedPdfConverter = path.join(serverDir, pdfName);
await copyRequired(path.join(pdfDistDir, pdfName), stagedPdfConverter, "pypdf converter");

const llamaName = process.platform === "win32" ? "llama-server.exe" : "llama-server";
const llamaBuildDir = path.join(buildDir, "llama.cpp", "build");
const llamaBinary = await findBinary(llamaBuildDir, llamaName);
if (!llamaBinary) {
  throw new Error(`Build llama.cpp ${llamaName} into .runtime-build/llama.cpp/build before packaging.`);
}
const stagedLlamaServer = path.join(serverDir, "llama", llamaName);
await copyRequired(path.dirname(llamaBinary), path.dirname(stagedLlamaServer), "llama-server runtime");
if (process.platform !== "win32") {
  await Promise.all([stagedNode, stagedPdfConverter, stagedLlamaServer].map((file) => chmod(file, 0o755)));
}
console.log(`Packaged local integration runtime for ${process.platform}-${process.arch}.`);
