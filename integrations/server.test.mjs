import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

async function unusedPort() {
  const listener = createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

test("integration service starts and exposes health and model setup state", async (context) => {
  const port = await unusedPort();
  const appData = await mkdtemp(path.join(os.tmpdir(), "ada-integration-test-"));
  const missingLlamaBinary = path.join(appData, "missing-llama-server");
  const serverPath = fileURLToPath(new URL("./server.mjs", import.meta.url));
  const childEnv = {
    PATH: globalThis.process.env.PATH,
    ADA_APP_DATA_DIR: appData,
    ADA_LLAMA_SERVER: missingLlamaBinary,
    INTEGRATION_PORT: String(port),
  };
  for (const name of ["SystemRoot", "WINDIR", "TEMP", "TMP"]) {
    if (globalThis.process.env[name]) childEnv[name] = globalThis.process.env[name];
  }
  const childProcess = spawn(globalThis.process.execPath, [serverPath], {
    env: childEnv,
    stdio: "ignore",
  });

  context.after(async () => {
    if (childProcess.exitCode === null) {
      childProcess.kill();
      await Promise.race([once(childProcess, "exit"), new Promise((resolve) => setTimeout(resolve, 3000))]);
    }
    await rm(appData, { recursive: true, force: true });
  });

  let healthResponse;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      healthResponse = await fetch(`http://127.0.0.1:${port}/api/health`);
      break;
    } catch {
      if (childProcess.exitCode !== null) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  assert.ok(healthResponse?.ok, "integration service should start and answer health checks");
  const health = await healthResponse.json();
  assert.equal(health.ok, true);
  assert.equal(health.integrations.localFiles, true);
  assert.ok(health.model.recommendedBytes > 0);

  const setupResponse = await fetch(`http://127.0.0.1:${port}/api/model/install`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(setupResponse.status, 503);
});
