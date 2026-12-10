import type { IntegrationHealth, ScanResult, SourceInput } from "../types/integrations";

const apiBase = import.meta.env.VITE_INTEGRATIONS_URL || "http://127.0.0.1:1421";

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch {
    throw new Error(
      `Local integration service at ${apiBase} is unavailable. The installed app starts it automatically; for development, run npm run dev:full. Check that port 1421 is available.`,
    );
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
        ? body.error
        : `Integration request failed with HTTP ${response.status}.`;
    throw new Error(message);
  }
  return body as T;
}

async function fileToBase64(file: File) {
  if (file.size > 25 * 1024 * 1024) {
    throw new Error(`${file.name} is larger than the 25 MB per-file development limit.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export async function getIntegrationHealth() {
  let lastError: Error | undefined;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      return await requestJson<IntegrationHealth>("/api/health");
    } catch (cause) {
      if (!(cause instanceof Error)) throw cause;
      lastError = cause;
      if (!cause.message.startsWith("Local integration service")) throw cause;
      if (attempt < 11) await new Promise((resolve) => window.setTimeout(resolve, 500));
    }
  }
  throw lastError ?? new Error("Local integration service is unavailable.");
}

export async function startModelSetup() {
  return requestJson<IntegrationHealth["model"]>("/api/model/install", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function openLoginBrowser(url: string) {
  return requestJson<{ ok: boolean; message: string }>("/api/browser/login", {
    method: "POST",
    body: JSON.stringify({ url }),
  });
}

export async function scanSources(sources: SourceInput[]) {
  const payload = await Promise.all(
    sources.map(async (source) => ({
      ...source,
      files: source.files
        ? await Promise.all(
            source.files.map(async (file) => ({
              name: file.name,
              relativePath: file.webkitRelativePath || file.name,
              dataBase64: await fileToBase64(file),
            })),
          )
        : undefined,
    })),
  );
  return requestJson<ScanResult>("/api/scan", {
    method: "POST",
    body: JSON.stringify({ sources: payload }),
  });
}
