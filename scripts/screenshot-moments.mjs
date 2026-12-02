/** Moment timeline/composer screenshots using a real dev page. */
import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = (process.env.RF_BASE ?? "http://127.0.0.1:5190").replace(/\/$/, "");
const OUT = process.env.RF_OUT ?? "D:/RouteFlow/prototype/routeflow-ui-moments";
const PROFILE = path.join(os.tmpdir(), `rf-moments-${process.pid}-${Date.now()}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
      /* wait */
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
      /* wait */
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
      source: `try { localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "light", language: "zh", mapStyle: "whitesmoke", reduceMotion: false, defaultTransport: "walking", showStats: true }, version: 0 })); } catch (error) {}`,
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
  const shot = async (name) => {
    const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
    const file = path.join(OUT, `${name}.png`);
    await writeFile(file, Buffer.from(data, "base64"));
    console.log("saved", file);
  };
  const metrics = async (width, height, mobile = width < 1024) => {
    await send(
      "Emulation.setDeviceMetricsOverride",
      {
        width,
        height,
        deviceScaleFactor: mobile ? 2 : 1,
        mobile,
        screenWidth: width,
        screenHeight: height,
      },
      sessionId,
    );
  };

  await metrics(390, 844);
  await send("Page.navigate", { url: `${BASE}/records` }, sessionId);
  await waitFor(".rf-records", 15000);
  await sleep(900);
  await evaluate(`(async () => {
    const mod = await import("/src/features/moments/services/momentService.ts");
    await mod.momentService.createAndSave({
      text: "在城墙边停下来，风从砖缝里吹过来。",
      occurredAt: new Date().toISOString(),
    });
    await mod.momentService.createAndSave({
      text: "傍晚的巷子很安静，灯一盏一盏亮起来。",
      occurredAt: new Date(Date.now() - 86400000).toISOString(),
    });
    window.location.reload();
  })()`);
  await waitFor(".rf-moment-card", 15000);
  await sleep(600);
  await shot("01-timeline-390");

  await evaluate(`document.querySelector(".rf-records__head-actions .rf-travel-round:last-child")?.click()`);
  await waitFor(".rf-moment-composer", 5000);
  await sleep(350);
  await shot("02-composer-390");
  await evaluate(`document.querySelector(".rf-record-sheet__close")?.click()`);
  await sleep(400);

  await metrics(1440, 900, false);
  await send("Page.navigate", { url: `${BASE}/records` }, sessionId);
  await waitFor(".rf-moment-card", 15000);
  await sleep(600);
  await shot("03-timeline-1440");

  await evaluate(`(async () => {
    const mod = await import("/src/features/moments/services/momentService.ts");
    const collections = await import("/src/features/memories/repositories/memoryCollectionRepository.ts");
    const list = await mod.momentService.listRecent();
    const collection = await collections.memoryCollectionRepository.create({
      title: "城墙边的下午",
      description: "两句手写下来的旅行片段",
    });
    for (const moment of list) {
      await collections.memoryCollectionRepository.addMoment(collection.id, moment.id);
    }
  })()`);
  await metrics(390, 844);
  await send("Page.navigate", { url: `${BASE}/memories` }, sessionId);
  await waitFor(".rf-memories", 15000);
  await sleep(800);
  await shot("04-memories-timeline-390");
  await evaluate(`Array.from(document.querySelectorAll(".rf-memories__views button")).find((button) => button.textContent?.includes("合集"))?.click()`);
  await sleep(500);
  await shot("05-memories-collections-390");
  await send("Page.navigate", { url: `${BASE}/journey` }, sessionId);
  await waitFor(".rf-journey__start", 15000);
  await sleep(3000);
  await shot("06-journey-start-390");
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
