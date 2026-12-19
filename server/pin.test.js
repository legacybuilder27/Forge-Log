import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";

const dir = mkdtempSync(join(tmpdir(), "forge-log-pin-"));
const dbPath = join(dir, "pin.db");
const port = 18081;
let child;

async function waitForHealth() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("PIN server did not start");
}

before(async () => {
  child = spawn(process.execPath, ["server/index.js"], {
    cwd: new URL("..", import.meta.url).pathname,
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_PATH: dbPath,
      APP_PIN: "2468",
    },
    stdio: "pipe",
  });
  await waitForHealth();
});

after(() => {
  child?.kill("SIGTERM");
  rmSync(dir, { recursive: true, force: true });
});

test("requires a PIN cookie before serving protected API routes", async () => {
  const status = await fetch(`http://127.0.0.1:${port}/api/auth/status`);
  assert.deepEqual(await status.json(), { pinRequired: true, unlocked: false });

  const locked = await fetch(`http://127.0.0.1:${port}/api/bootstrap`);
  assert.equal(locked.status, 401);

  const bad = await fetch(`http://127.0.0.1:${port}/api/auth/unlock`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin: "0000" }),
  });
  assert.equal(bad.status, 401);

  const unlock = await fetch(`http://127.0.0.1:${port}/api/auth/unlock`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pin: "2468" }),
  });
  assert.equal(unlock.status, 200);
  const cookie = unlock.headers.get("set-cookie") || "";
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  assert.match(cookie, /Max-Age=2592000/);

  const boot = await fetch(`http://127.0.0.1:${port}/api/bootstrap`, {
    headers: { cookie: cookie.split(";")[0] },
  });
  assert.equal(boot.status, 200);
  const payload = await boot.json();
  assert.equal(payload.templates.length, 4);

  const lock = await fetch(`http://127.0.0.1:${port}/api/auth/lock`, {
    method: "POST",
    headers: { cookie: cookie.split(";")[0] },
  });
  assert.equal(lock.status, 200);
  const lockedCookie = lock.headers.get("set-cookie") || "";
  assert.match(lockedCookie, /Max-Age=0/);
});
