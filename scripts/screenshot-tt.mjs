/** RouteFlow visual regression screenshots (mobile + desktop). */
import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = (process.env.RF_BASE ?? "http://127.0.0.1:5190").replace(/\/$/, "");
const OUT = process.env.RF_OUT ?? "D:/RouteFlow/prototype/routeflow-ui";
const THEME = process.env.RF_THEME === "dark" ? "dark" : "light";
const ONLY = (process.env.RF_ONLY ?? "").split(",").map((item) => item.trim()).filter(Boolean);
const PROFILE = path.join(os.tmpdir(), `rf-tt-${process.pid}-${Date.now()}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const targets = [
  { name: "01-explore-390", path: "/?demo=1", selector: ".rf-explore__panel", width: 390, height: 844, wait: 5000 },
  { name: "02-journeys-390", path: "/journeys", selector: ".rf-trip-card", width: 390, height: 844, wait: 700 },
  { name: "03-records-390", path: "/records", selector: ".rf-records", width: 390, height: 844, wait: 5000 },
  { name: "04-community-390", path: "/community", selector: ".rf-community-card", width: 390, height: 844, wait: 500 },
  { name: "05-profile-390", path: "/profile", selector: ".rf-profile", width: 390, height: 844, wait: 500 },
  { name: "06-trip-390", path: "/trip/trip-xian-3d?day=1", selector: ".rf-stop", width: 390, height: 844, wait: 2600 },
  { name: "07-execute-390", path: "/trip/trip-xian-3d/execute?day=1", selector: ".rf-exec__next", width: 390, height: 844, wait: 900 },
  { name: "08-import-390", path: "/import?mode=text", selector: ".rf-import-page", width: 390, height: 844, wait: 500 },
  { name: "09-settings-390", path: "/settings", selector: ".rf-settings", width: 390, height: 844, wait: 500 },
  { name: "10-explore-1440", path: "/", selector: ".rf-explore__panel", width: 1440, height: 900, wait: 2600, mobile: false },
  { name: "11-journeys-1440", path: "/journeys", selector: ".rf-trip-card", width: 1440, height: 900, wait: 700, mobile: false },
  { name: "12-profile-1440", path: "/profile", selector: ".rf-profile", width: 1440, height: 900, wait: 500, mobile: false },
  { name: "13-trip-1440", path: "/trip/trip-xian-3d?day=1", selector: ".rf-stop", width: 1440, height: 900, wait: 2600, mobile: false },
  { name: "14-community-1440", path: "/community", selector: ".rf-community-card", width: 1440, height: 900, wait: 500, mobile: false },
  { name: "19-map-390", path: "/map", selector: ".rf-map-tab__panel", width: 390, height: 844, wait: 3000 },
  { name: "20-map-1440", path: "/map", selector: ".rf-map-tab__panel", width: 1440, height: 900, wait: 3000, mobile: false },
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
  let version;
  for (let i = 0; i < 40; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
      if (response.ok) {
        version = await response.json();
        break;
      }
    } catch {
      /* not ready */
    }
    await sleep(200);
  }
  if (!version) throw new Error("Chrome did not start");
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
      source: `try { localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "${THEME}", language: "zh", mapStyle: "whitesmoke", reduceMotion: false, defaultTransport: "walking", showStats: true }, version: 0 })); } catch (error) {}`,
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

  for (const target of targets.filter((item) => ONLY.length === 0 || ONLY.some((part) => item.name.includes(part)))) {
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
    await waitFor(target.selector, target.path.includes("/trip/") ? 25000 : 15000);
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
