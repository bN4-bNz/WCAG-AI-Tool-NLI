import { createServer } from "node:http";
import { execFile, spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { promisify } from "node:util";
import { createRequire } from "node:module";
import { createHash, randomUUID } from "node:crypto";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import {
  contrastRatio,
  extractSitemapLocations,
  isAllowedWebUrl,
  recommendedTextColor,
} from "./accessibility.mjs";

const require = createRequire(import.meta.url);
const execFileAsync = promisify(execFile);
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.resolve(currentDir, "..");
const axeScript = require.resolve("axe-core/axe.min.js");
const host = "127.0.0.1";
const port = Number(process.env.INTEGRATION_PORT || 1421);
const maxPages = 30;
const maxFiles = 500;
const maxBodyBytes = 80 * 1024 * 1024;
const browserProfilesDir = path.join(os.tmpdir(), "ada-remediation-browser-profiles");
const modelDir = path.join(
  process.env.ADA_APP_DATA_DIR || path.join(os.homedir(), ".ada-remediation-ai-tool"),
  "models",
);
const modelSelectionPath = path.join(modelDir, "selection.json");
const activeContexts = new Map();
const temporaryDirs = new Set();
const modelState = {
  status: "not-installed",
  modelName: "",
  downloadedBytes: 0,
  totalBytes: 0,
  reason: "",
};
let llamaProcess;
let modelInstallPromise;
const imageExtensions = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif"]);
const modelVariants = {
  "2B": {
    name: "Qwen3-VL 2B Instruct (Q4_K_M)",
    repo: "Qwen/Qwen3-VL-2B-Instruct-GGUF",
    modelFile: "Qwen3VL-2B-Instruct-Q4_K_M.gguf",
    modelSha256: "089d75c52f4b7ffc56ba998ffc50aae89fcafc755f9e7208aacca281dca6c2ae",
    modelSize: 1107409952,
    mmprojFile: "mmproj-Qwen3VL-2B-Instruct-F16.gguf",
    mmprojSha256: "c3d5afbef5287953acd57b4043d2269456e5761a4eaccb3b71b062996970aea5",
    mmprojSize: 819394848,
  },
  "4B": {
    name: "Qwen3-VL 4B Instruct (Q4_K_M)",
    repo: "Qwen/Qwen3-VL-4B-Instruct-GGUF",
    modelFile: "Qwen3VL-4B-Instruct-Q4_K_M.gguf",
    modelSha256: "66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a",
    modelSize: 2497281664,
    mmprojFile: "mmproj-Qwen3VL-4B-Instruct-F16.gguf",
    mmprojSha256: "256f3a43bd4205ffef48d6b92715e1e70b5b0e9aef06522584967513a9985331",
    mmprojSize: 836180256,
  },
  "8B": {
    name: "Qwen3-VL 8B Instruct (Q4_K_M)",
    repo: "Qwen/Qwen3-VL-8B-Instruct-GGUF",
    modelFile: "Qwen3VL-8B-Instruct-Q4_K_M.gguf",
    modelSha256: "67d1659bfe71b89d50b45a4ad1a9e5b997e5bb16ce5da66a6a6167abd569e9e2",
    modelSize: 5027784800,
    mmprojFile: "mmproj-Qwen3VL-8B-Instruct-F16.gguf",
    mmprojSha256: "ca524100ebf825c9a870db1c580d03879e0da0ab2541697e2458e64891cf9d38",
    mmprojSize: 1159029824,
  },
  "32B": {
    name: "Qwen3-VL 32B Instruct (Q4_K_M)",
    repo: "Qwen/Qwen3-VL-32B-Instruct-GGUF",
    modelFile: "Qwen3VL-32B-Instruct-Q4_K_M.gguf",
    modelSha256: "5cf0136e721d6294718ec71fd8c93b17ab5dd4e2714d6079e83fa46571ad94c8",
    modelSize: 19762150432,
    mmprojFile: "mmproj-Qwen3VL-32B-Instruct-F16.gguf",
    mmprojSha256: "8617824839df91f84b4840ad5084dcf50a1403a435a1f4cfc4d8c84ce6cac2fc",
    mmprojSize: 1196795040,
  },
};
const allowedOrigins = new Set([
  "http://127.0.0.1:1420",
  "http://localhost:1420",
  "tauri://localhost",
  "http://tauri.localhost",
]);

async function checkPdfExtractor() {
  const converter = process.env.ADA_PDF_CONVERTER;
  if (converter) {
    try {
      await access(converter);
      return true;
    } catch {
      return false;
    }
  }
  const python = process.env.PYTHON || "python";
  try {
    await execFileAsync(python, ["-c", "import pypdf; print(pypdf.__version__)"], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

async function checkLlamaServer() {
  const baseUrl = process.env.LLAMA_SERVER_URL || "http://127.0.0.1:1422";
  try {
    const response = await fetch(new URL("/health", baseUrl), {
      signal: AbortSignal.timeout(1200),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function recommendedModel() {
  const memoryGiB = os.totalmem() / (1024 ** 3);
  return memoryGiB >= 64 ? "32B" : memoryGiB >= 16 ? "8B" : memoryGiB >= 8 ? "4B" : "2B";
}

function modelStatus() {
  const recommended = modelVariants[recommendedModel()];
  return {
    ...modelState,
    recommendedModel: recommended.name,
    recommendedBytes: recommended.modelSize + recommended.mmprojSize,
  };
}

function llamaServerPath() {
  if (process.env.ADA_LLAMA_SERVER) return process.env.ADA_LLAMA_SERVER;
  const binary = process.platform === "win32" ? "llama-server.exe" : "llama-server";
  return path.join(projectDir, "llama", binary);
}

async function downloadModelFile(variant, fileName, expectedSize, expectedHash, progressBase) {
  const destination = path.join(modelDir, fileName);
  if (await stat(destination).then((result) => result.size === expectedSize).catch(() => false)) {
    modelState.downloadedBytes = progressBase + expectedSize;
    return destination;
  }

  const url = `https://huggingface.co/${variant.repo}/resolve/main/${fileName}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(30 * 60 * 1000) });
  if (!response.ok || !response.body) {
    throw new Error(`Could not download ${fileName} from the Qwen model repository (HTTP ${response.status}).`);
  }

  const partial = `${destination}.partial`;
  const hash = createHash("sha256");
  let received = 0;
  const meter = new Transform({
    transform(chunk, encoding, callback) {
      received += chunk.length;
      hash.update(chunk);
      modelState.downloadedBytes = progressBase + received;
      callback(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(response.body), meter, createWriteStream(partial));
    if (received !== expectedSize || hash.digest("hex") !== expectedHash) {
      throw new Error(`${fileName} did not match the published size and SHA-256 checksum.`);
    }
    await rename(partial, destination);
    return destination;
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}

async function waitForLlamaServer() {
  for (let attempt = 0; attempt < 180; attempt += 1) {
    if (!llamaProcess || llamaProcess.exitCode !== null) {
      throw new Error("llama-server stopped before it became ready.");
    }
    if (await checkLlamaServer()) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("llama-server did not become ready within three minutes.");
}

async function startLlamaServer(variant, modelPath, mmprojPath) {
  const executable = llamaServerPath();
  await access(executable).catch(() => {
    throw new Error("This build does not contain llama-server. Rebuild the desktop runtime first.");
  });
  const port = process.env.LLAMA_SERVER_URL ? new URL(process.env.LLAMA_SERVER_URL).port || "80" : "1422";
  const child = spawn(
    executable,
    [
      "--model",
      modelPath,
      "--mmproj",
      mmprojPath,
      "--alias",
      "local-model",
      "--host",
      "127.0.0.1",
      "--port",
      port,
      "--cors-origins",
      "http://tauri.localhost,tauri://localhost",
      "--ctx-size",
      "4096",
    ],
    { cwd: path.dirname(executable), stdio: "ignore" },
  );
  llamaProcess = child;
  child.once("error", () => {
    if (llamaProcess === child) llamaProcess = undefined;
  });
  child.once("exit", () => {
    if (llamaProcess === child) llamaProcess = undefined;
    if (modelState.status === "starting" || modelState.status === "ready") {
      modelState.status = "error";
      modelState.reason = "llama-server stopped. Restart the app and check available memory.";
    }
  });
  await waitForLlamaServer();
  modelState.status = "ready";
  modelState.reason = "";
  modelState.modelName = variant.name;
}

async function installRecommendedModel() {
  const key = recommendedModel();
  const variant = modelVariants[key];
  const totalBytes = variant.modelSize + variant.mmprojSize;
  modelState.status = "downloading";
  modelState.modelName = variant.name;
  modelState.downloadedBytes = 0;
  modelState.totalBytes = totalBytes;
  modelState.reason = "";

  try {
    await mkdir(modelDir, { recursive: true });
    const disk = await statfs(modelDir);
    const availableBytes = disk.bavail * disk.bsize;
    if (availableBytes < totalBytes * 1.1) {
      throw new Error(`The recommended model needs about ${(totalBytes / 1e9).toFixed(1)} GB plus temporary disk space.`);
    }

    const modelPath = await downloadModelFile(
      variant,
      variant.modelFile,
      variant.modelSize,
      variant.modelSha256,
      0,
    );
    const mmprojPath = await downloadModelFile(
      variant,
      variant.mmprojFile,
      variant.mmprojSize,
      variant.mmprojSha256,
      variant.modelSize,
    );
    await writeFile(modelSelectionPath, JSON.stringify({ key }), { mode: 0o600 });
    modelState.status = "starting";
    await startLlamaServer(variant, modelPath, mmprojPath);
  } catch (error) {
    modelState.status = "error";
    modelState.reason = error instanceof Error ? error.message : "The AI model setup failed.";
    throw error;
  }
}

async function resumeInstalledModel() {
  let selection;
  try {
    selection = JSON.parse(await readFile(modelSelectionPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return;
    modelState.status = "error";
    modelState.reason = "Saved AI model settings could not be read.";
    return;
  }

  const variant = modelVariants[selection.key];
  if (!variant) {
    modelState.status = "error";
    modelState.reason = "Saved AI model selection is not supported.";
    return;
  }
  try {
    const modelPath = path.join(modelDir, variant.modelFile);
    const mmprojPath = path.join(modelDir, variant.mmprojFile);
    await Promise.all([access(modelPath), access(mmprojPath)]);
    modelState.modelName = variant.name;
    modelState.totalBytes = variant.modelSize + variant.mmprojSize;
    modelState.downloadedBytes = modelState.totalBytes;
    modelState.status = "starting";
    await startLlamaServer(variant, modelPath, mmprojPath);
  } catch {
    modelState.status = "error";
    modelState.reason = "The saved AI model could not be started.";
  }
}

async function readJson(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > maxBodyBytes) throw new Error("Request exceeds the 80 MB development limit.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function sendJson(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
}

function safeFilename(filename) {
  return path.basename(filename).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
}

function decodeBase64(value) {
  if (typeof value !== "string" || value.length > maxBodyBytes * 1.4) {
    throw new Error("Invalid or oversized uploaded file.");
  }
  return Buffer.from(value, "base64");
}

async function callAltTextModel({ prompt, image, mimeType, filename }) {
  const baseUrl = process.env.LLAMA_SERVER_URL || "http://127.0.0.1:1422";
  if (!(await checkLlamaServer())) {
    return { suggestion: "", reason: "Set up the local vision model in Settings to generate alt-text suggestions." };
  }

  const messages = [{
    role: "user",
    content: image
      ? [
          { type: "text", text: prompt },
          {
            type: "image_url",
            image_url: { url: `data:${mimeType};base64,${image.toString("base64")}` },
          },
        ]
      : `${prompt}\n\nImage filename: ${filename}`,
  }];
  const endpoint = baseUrl.endsWith("/chat/completions")
    ? baseUrl
    : new URL("/v1/chat/completions", baseUrl).href;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.LLAMA_MODEL || "local-model",
      messages,
      temperature: 0.3,
      max_tokens: 120,
    }),
    signal: AbortSignal.timeout(90000),
  });
  if (!response.ok) {
    throw new Error(`llama-server returned HTTP ${response.status}.`);
  }
  const result = await response.json();
  const suggestion = result.choices?.[0]?.message?.content?.trim();
  if (!suggestion) throw new Error("The model returned an empty alt-text suggestion.");
  return { suggestion, reason: "Generated with the configured llama-server model." };
}

async function suggestAltText({ prompt, image, mimeType, filename, warnings }) {
  try {
    return await callAltTextModel({ prompt, image, mimeType, filename });
  } catch (error) {
    warnings.push(`${filename}: alt-text generation failed: ${error.message}`);
    return { suggestion: "", reason: "No AI suggestion is available; enter alt text during review." };
  }
}

function createItem(source, type, fields) {
  return {
    id: randomUUID(),
    sourceId: source.id,
    sourceLabel: source.label || source.location,
    sourceKind: source.kind,
    type,
    status: "needs-review",
    ...fields,
  };
}

async function processLocalFiles(source, warnings) {
  const files = [];
  if (Array.isArray(source.files)) {
    for (const upload of source.files) {
      const name = safeFilename(upload.name || "uploaded-file");
      files.push({ name, relativePath: upload.relativePath || name, data: decodeBase64(upload.dataBase64) });
    }
  } else {
    const root = path.resolve(String(source.location || ""));
    const rootStat = await stat(root);
    if (!rootStat.isDirectory()) throw new Error(`Local input is not a folder: ${root}`);
    await walkFolder(root, root, files);
  }
  if (files.length === 0) warnings.push(`${source.label}: no supported image or PDF files were found.`);

  const items = [];
  for (const file of files) {
    const ext = path.extname(file.name).toLowerCase();
    if (imageExtensions.has(ext)) {
      const mimeType = ext === ".svg" ? "image/svg+xml" : `image/${ext.slice(1).replace("jpg", "jpeg")}`;
      const suggestion = await suggestAltText({
        prompt: source.prompt || "Write concise, meaningful alternative text for this image.",
        image: file.data,
        mimeType,
        filename: file.relativePath,
        warnings,
      });
      items.push(createItem(source, "alt", {
        location: file.relativePath,
        current: "No alternative text (local image)",
        suggestion: suggestion.suggestion,
        reason: suggestion.reason,
        ratio: null,
      }));
    } else if (ext === ".pdf") {
      try {
        const html = await convertPdf(file);
        items.push(createItem(source, "pdf", {
          location: file.relativePath,
          current: "PDF document",
          suggestion: html,
          reason: "Text extracted with pypdf. Review headings, reading order, tables, links, and images before use.",
          ratio: null,
        }));
      } catch (error) {
        warnings.push(`${file.relativePath}: PDF conversion failed: ${error.message}`);
      }
    }
  }
  return items;
}

async function walkFolder(root, current, files) {
  if (files.length >= maxFiles) return;
  const entries = await readdir(current, { withFileTypes: true });
  for (const entry of entries) {
    if (files.length >= maxFiles) break;
    if (entry.name.startsWith(".")) continue;
    const absolute = path.join(current, entry.name);
    if (entry.isDirectory()) {
      await walkFolder(root, absolute, files);
    } else if (entry.isFile() && (imageExtensions.has(path.extname(entry.name).toLowerCase()) || path.extname(entry.name).toLowerCase() === ".pdf")) {
      files.push({
        name: entry.name,
        relativePath: path.relative(root, absolute),
        data: await readFile(absolute),
      });
    }
  }
}

async function convertPdf(file) {
  const workingDir = await mkdtemp(path.join(os.tmpdir(), "ada-pdf-"));
  temporaryDirs.add(workingDir);
  const inputPath = path.join(workingDir, safeFilename(file.name));
  await writeFile(inputPath, file.data);
  const converter = process.env.ADA_PDF_CONVERTER;
  const python = process.env.PYTHON || "python";
  const script = path.join(projectDir, "integrations", "pdf_to_html.py");
  const { stdout } = await execFileAsync(converter || python, converter ? [inputPath] : [script, inputPath], {
    timeout: 30000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const result = JSON.parse(stdout);
  if (typeof result.html !== "string" || !result.html.trim()) {
    throw new Error("The PDF contained no extractable text.");
  }
  return result.html;
}

async function browserContextFor(url, warnings) {
  const origin = new URL(url).origin;
  const existing = activeContexts.get(origin);
  if (existing) return { context: existing, owned: false };
  try {
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    context.__ownedBrowser = browser;
    return { context, owned: true };
  } catch (error) {
    warnings.push(`Browser launch failed: ${error.message}. Run "npx playwright install chromium".`);
    throw error;
  }
}

async function launchLoginBrowser(url) {
  const normalized = new URL(url);
  if (!isAllowedWebUrl(normalized.href)) throw new Error("Only HTTP and HTTPS URLs are allowed.");
  const origin = normalized.origin;
  const existing = activeContexts.get(origin);
  if (existing) {
    const page = await existing.newPage();
    await page.goto(normalized.href, { waitUntil: "domcontentloaded", timeout: 30000 });
    return;
  }
  await mkdir(browserProfilesDir, { recursive: true });
  const profile = path.join(browserProfilesDir, Buffer.from(origin).toString("hex"));
  const context = await chromium.launchPersistentContext(profile, {
    headless: false,
    viewport: { width: 1365, height: 900 },
  });
  activeContexts.set(origin, context);
  const page = context.pages()[0] || await context.newPage();
  await page.goto(normalized.href, { waitUntil: "domcontentloaded", timeout: 30000 });
}

async function collectWebPages(source, context, warnings) {
  const startUrl = new URL(source.location);
  const page = await context.newPage();
  const urls = [];
  if (source.kind === "moodle") {
    await page.goto(startUrl.href, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(500);
    const courseLinks = await page.locator("#courseindex a[href]").evaluateAll((anchors) =>
      anchors.map((anchor) => anchor.href),
    );
    if (!courseLinks.length) {
      throw new Error("No links found in #courseindex. Sign in through the browser window and confirm the course URL.");
    }
    urls.push(startUrl.href, ...courseLinks);
  } else {
    const sitemapUrl = new URL("sitemap.xml", source.location.endsWith("/") ? source.location : `${source.location}/`);
    const response = await page.request.get(sitemapUrl.href, { timeout: 30000 });
    if (!response.ok()) throw new Error(`WordPress sitemap request failed with HTTP ${response.status()}: ${sitemapUrl.href}`);
    const xml = await response.text();
    const locations = extractSitemapLocations(xml, sitemapUrl.href);
    const pageUrls = locations.filter((candidate) => {
      try {
        return new URL(candidate).origin === startUrl.origin && !candidate.endsWith(".xml");
      } catch {
        return false;
      }
    });
    if (pageUrls.length === 0) throw new Error(`No page locations found in ${sitemapUrl.href}.`);
    urls.push(...pageUrls);
  }
  await page.close();

  const unique = [...new Set(urls)].filter((url) => {
    try {
      return new URL(url).origin === startUrl.origin;
    } catch {
      return false;
    }
  });
  if (unique.length > maxPages) warnings.push(`${source.label}: capped at ${maxPages} pages for this development scan.`);
  return unique.slice(0, maxPages);
}

async function inspectPage(source, url, context, warnings) {
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.addScriptTag({ path: axeScript });
    const result = await page.evaluate(async () => {
      const scan = await window.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
      });
      return scan.violations;
    });
    const items = [];
    for (const violation of result) {
      if (violation.id !== "image-alt" && violation.id !== "color-contrast") continue;
      for (const node of violation.nodes) {
        const selector = node.target?.[0];
        if (!selector) continue;
        const data = await page.locator(selector).first().evaluate((element) => {
          const image = element instanceof HTMLImageElement ? element : element.querySelector("img");
          const style = window.getComputedStyle(element);
          const imageSrc = image?.currentSrc || image?.src || "";
          let background = style.backgroundColor;
          let parent = element.parentElement;
          while (background === "rgba(0, 0, 0, 0)" && parent) {
            background = window.getComputedStyle(parent).backgroundColor;
            parent = parent.parentElement;
          }
          return {
            text: (element.textContent || "").trim().slice(0, 400),
            alt: image?.getAttribute("alt"),
            imageSrc,
            foreground: style.color,
            background,
            html: element.outerHTML.slice(0, 1000),
          };
        }).catch(() => null);
        if (!data) continue;

        if (violation.id === "image-alt") {
          let imageBuffer = null;
          if (data.imageSrc) {
            try {
              const imageUrl = new URL(data.imageSrc, url);
              if (imageUrl.origin === new URL(url).origin) {
                const imageResponse = await page.request.get(imageUrl.href, { timeout: 8000 });
                if (imageResponse.ok()) {
                  const buffer = await imageResponse.body();
                  if (buffer.length <= 8 * 1024 * 1024) imageBuffer = buffer;
                }
              }
            } catch {
              warnings.push(`${url}: could not read image bytes for ${selector}.`);
            }
          }
          const filename = data.imageSrc ? path.basename(new URL(data.imageSrc, url).pathname) : "image";
          const suggestion = await suggestAltText({
            prompt: source.prompt || "Write concise, meaningful alternative text for this image.",
            image: imageBuffer,
            mimeType: imageBuffer
              ? `image/${path.extname(new URL(data.imageSrc, url).pathname).slice(1).replace("jpg", "jpeg")}`
              : undefined,
            filename,
            warnings,
          });
          items.push(createItem(source, "alt", {
            location: url,
            selector,
            current: data.alt === null ? "Missing alt attribute" : data.alt || "Empty alt text",
            suggestion: suggestion.suggestion,
            reason: suggestion.reason,
            ratio: null,
          }));
        } else {
          const recommendation = recommendedTextColor(data.background);
          const currentRatio = contrastRatio(data.foreground, data.background);
          if (!recommendation) {
            warnings.push(`${url}: could not parse foreground/background colors for ${selector}.`);
            continue;
          }
          items.push(createItem(source, "contrast", {
            location: url,
            selector,
            current: `color ${data.foreground} on ${data.background}`,
            suggestion: `color ${recommendation.color} on ${data.background}`,
            reason: `Automated color suggestion has ${recommendation.ratio.toFixed(2)}:1 contrast. Review context before applying.`,
            ratio: currentRatio,
          }));
        }
      }
    }
    return items;
  } finally {
    await page.close();
  }
}

async function scanWebsite(source, warnings) {
  if (!isAllowedWebUrl(source.location)) throw new Error("Only HTTP and HTTPS websites can be scanned.");
  let context;
  let owned = false;
  try {
    ({ context, owned } = await browserContextFor(source.location, warnings));
    const urls = await collectWebPages(source, context, warnings);
    const items = [];
    for (const url of urls) {
      try {
        items.push(...await inspectPage(source, url, context, warnings));
      } catch (error) {
        warnings.push(`${url}: scan failed: ${error.message}`);
      }
    }
    return items;
  } finally {
    if (owned && context) {
      const browser = context.__ownedBrowser;
      await context.close();
      await browser?.close();
    }
  }
}

async function handleScan(body) {
  if (!Array.isArray(body.sources) || body.sources.length === 0) {
    throw new Error("Add at least one source before starting a scan.");
  }
  const warnings = [];
  const items = [];
  for (const source of body.sources) {
    try {
      if (source.kind === "local") {
        items.push(...await processLocalFiles(source, warnings));
      } else if (source.kind === "moodle" || source.kind === "wordpress") {
        items.push(...await scanWebsite(source, warnings));
      } else {
        warnings.push(`${source.label || "Source"}: unsupported source type.`);
      }
    } catch (error) {
      warnings.push(`${source.label || source.location || "Source"}: ${error.message}`);
    }
  }
  return { items, warnings, scannedAt: new Date().toISOString() };
}

async function route(request, response) {
  const origin = request.headers.origin;
  if (origin && allowedOrigins.has(origin)) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return;
  }
  const url = new URL(request.url, `http://${host}:${port}`);
  if (request.method === "POST" && url.pathname === "/api/shutdown" && request.headers["x-ada-shutdown"] === "1") {
    sendJson(response, 200, { ok: true });
    setTimeout(() => {
      void shutdown().then(() => process.exit(0));
    }, 50).unref();
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/health") {
    const [pdfExtractor, llamaServer] = await Promise.all([checkPdfExtractor(), checkLlamaServer()]);
    const chromiumInstalled = await access(chromium.executablePath()).then(() => true).catch(() => false);
    sendJson(response, 200, {
      ok: true,
      integrations: {
        localFiles: true,
        playwright: true,
        chromiumInstalled,
        axeCore: true,
        pdfExtractor,
        llamaServer,
      },
      aiConfigured: llamaServer,
      model: modelStatus(),
      maxPages,
    });
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/model/status") {
    sendJson(response, 200, modelStatus());
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/model/install") {
    if (modelInstallPromise) {
      sendJson(response, 409, { error: "AI model setup is already in progress." });
      return;
    }
    if (!(await access(llamaServerPath()).then(() => true).catch(() => false))) {
      sendJson(response, 503, { error: "This build does not contain llama-server. Rebuild the desktop runtime first." });
      return;
    }
    if (modelState.status === "ready") {
      sendJson(response, 200, modelStatus());
      return;
    }
    modelInstallPromise = installRecommendedModel()
      .catch(() => {})
      .finally(() => {
        modelInstallPromise = undefined;
      });
    sendJson(response, 202, modelStatus());
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/browser/login") {
    const body = await readJson(request);
    try {
      await launchLoginBrowser(body.url);
      sendJson(response, 200, { ok: true, message: "Browser opened. Sign in there, then return to the app and start the scan." });
    } catch (error) {
      sendJson(response, 500, { error: error.message });
    }
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/scan") {
    try {
      const body = await readJson(request);
      sendJson(response, 200, await handleScan(body));
    } catch (error) {
      sendJson(response, 400, { error: error.message });
    }
    return;
  }
  sendJson(response, 404, { error: "Not found." });
}

const server = createServer((request, response) => {
  route(request, response).catch((error) => {
    if (!response.headersSent) sendJson(response, 500, { error: error.message });
    else response.end();
  });
});

server.listen(port, host, () => {
  console.log(`Local integration service listening at http://${host}:${port}`);
  console.log("Playwright Chromium runtime initialized.");
});

async function shutdown() {
  server.close();
  llamaProcess?.kill();
  await Promise.all([...activeContexts.values()].map((context) => context.close().catch(() => {})));
  activeContexts.clear();
  await Promise.all([...temporaryDirs].map((directory) => rm(directory, { recursive: true, force: true })));
}

void resumeInstalledModel();

process.on("SIGINT", () => void shutdown().then(() => process.exit(0)));
process.on("SIGTERM", () => void shutdown().then(() => process.exit(0)));
