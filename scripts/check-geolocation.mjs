import { spawn } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PROFILE = "C:/Users/41374/AppData/Local/Temp/rf-geo-check-profile";
const ORIGIN = "http://10.95.65.219:5190";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

await rm(PROFILE, { recursive: true, force: true });
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    `--unsafely-treat-insecure-origin-as-secure=${ORIGIN}`,
    "--remote-debugging-port=0",
    `--user-data-dir=${PROFILE}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);

try {
  let debugPort = 0;
  for (let i = 0; i < 80; i += 1) {
    try {
      const raw = await readFile(path.join(PROFILE, "DevToolsActivePort"), "utf8");
      debugPort = Number(raw.split("\n")[0]);
      if (debugPort) break;
    } catch {}
    await sleep(200);
  }
  if (!debugPort) throw new Error("Chrome did not expose a debugging port");
  let version;
  for (let i = 0; i < 40; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
      if (response.ok) {
        version = await response.json();
        break;
      }
    } catch {}
    await sleep(200);
  }
  if (!version) throw new Error("Chrome did not start");

  const ws = new WebSocket(version.webSocketDebuggerUrl);
  const pending = new Map();
  let seq = 0;
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });

  await send("Browser.grantPermissions", {
    origin: ORIGIN,
    permissions: ["geolocation"],
  });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Page.enable", {}, sessionId);
  await send("Runtime.enable", {}, sessionId);
  await send(
    "Emulation.setGeolocationOverride",
    { latitude: 34.25943, longitude: 108.94703, accuracy: 20 },
    sessionId,
  );
  await send("Page.navigate", { url: ORIGIN }, sessionId);
  await sleep(2500);
  const result = await send(
    "Runtime.evaluate",
    {
      expression: `(async () => ({
        secure: window.isSecureContext,
        geolocation: Boolean(navigator.geolocation),
        permission: await navigator.permissions.query({ name: "geolocation" }).then((p) => p.state).catch((error) => error.message),
        position: await new Promise((resolve) => navigator.geolocation.getCurrentPosition(
          (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
          (e) => resolve({ error: e.code, message: e.message }),
          { timeout: 5000, enableHighAccuracy: true }
        )),
      }))()`,
      awaitPromise: true,
      returnByValue: true,
    },
    sessionId,
  );
  console.log(JSON.stringify(result.result?.value, null, 2));
} finally {
  chrome.kill();
  await sleep(400);
  await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
  process.exit(0);
}
