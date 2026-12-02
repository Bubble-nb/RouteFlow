/** RouteFlow V1.1 screenshot regression (mobile + desktop). */
import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = (process.env.RF_BASE ?? "http://127.0.0.1:5190").replace(/\/$/, "");
const OUT = process.env.RF_OUT ?? "D:/RouteFlow/prototype/v11-shots";
const PROFILE = path.join(os.tmpdir(), `rf-v11-${process.pid}-${Date.now()}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const targets = [
  { name: "home-390", path: "/?demo=1", selector: ".rf-trip-card", width: 390, height: 844, wait: 900 },
  { name: "home-360", path: "/", selector: ".rf-trip-card", width: 360, height: 800, wait: 700 },
  { name: "map-390", path: "/map", selector: ".amap-container", width: 390, height: 844, wait: 1800 },
  { name: "create-390", path: "/new", selector: ".rf-create", width: 390, height: 844, wait: 500 },
  { name: "history-390", path: "/history", selector: ".rf-history-card", width: 390, height: 844, wait: 500 },
  { name: "settings-390", path: "/settings", selector: ".rf-settings", width: 390, height: 844, wait: 500 },
  { name: "home-1440", path: "/", selector: ".rf-trip-card", width: 1440, height: 900, wait: 800, mobile: false },
  { name: "map-1440", path: "/map", selector: ".amap-container", width: 1440, height: 900, wait: 1800, mobile: false },
  { name: "create-1440", path: "/new", selector: ".rf-create", width: 1440, height: 900, wait: 500, mobile: false },
];

await mkdir(OUT, { recursive: true });
await rm(PROFILE, { recursive: true, force: true });
await mkdir(PROFILE, { recursive: true });
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--no-first-run",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--remote-debugging-port=0",
    `--user-data-dir=${PROFILE}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);

let ws;
try {
  let debugPort = 0;
  for (let i = 0; i < 80; i += 1) {
    try {
      const raw = await readFile(path.join(PROFILE, "DevToolsActivePort"), "utf8");
      debugPort = Number(raw.split("\n")[0]);
      if (debugPort) break;
    } catch {
      /* not ready */
    }
    await sleep(200);
  }
  if (!debugPort) throw new Error("Chrome did not expose a debugging port");
  const version = await (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).json();
  ws = new WebSocket(version.webSocketDebuggerUrl);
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
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Page.enable", {}, sessionId);
  await send("Runtime.enable", {}, sessionId);
  await send(
    "Page.addScriptToEvaluateOnNewDocument",
    {
      source: `try { localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "light", language: "zh", mapStyle: "whitesmoke", reduceMotion: true, defaultTransport: "walking", showStats: true }, version: 0 })); } catch (error) {}`,
    },
    sessionId,
  );
  const evaluate = async (expression) => {
    const result = await send(
      "Runtime.evaluate",
      { expression, returnByValue: true, awaitPromise: true },
      sessionId,
    );
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result?.value;
  };
  const waitFor = async (selector, timeout = 15000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      try {
        if (await evaluate(`!!document.querySelector(${JSON.stringify(selector)})`)) return;
      } catch {
        /* navigation */
      }
      await sleep(150);
    }
    throw new Error(`Timed out waiting for ${selector}`);
  };

  for (const target of targets) {
    await send(
      "Emulation.setDeviceMetricsOverride",
      {
        width: target.width,
        height: target.height,
        deviceScaleFactor: target.width >= 1024 ? 1 : 2,
        mobile: target.mobile ?? target.width < 1024,
        screenWidth: target.width,
        screenHeight: target.height,
      },
      sessionId,
    );
    await send("Page.navigate", { url: `${BASE}${target.path}` }, sessionId);
    await waitFor(target.selector, target.name === "map-390" || target.name === "map-1440" ? 25000 : 15000);
    await sleep(target.wait);
    const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
    const file = path.join(OUT, `${target.name}.png`);
    await writeFile(file, Buffer.from(data, "base64"));
    console.log("saved", file);
  }
} finally {
  try {
    ws?.close();
  } catch {
    /* ignore */
  }
  chrome.kill();
  await sleep(300);
  await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
}
