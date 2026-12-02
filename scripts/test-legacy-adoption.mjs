import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUT = "D:/RouteFlow/prototype/rf-shots";
const PROFILE = "C:/Users/41374/AppData/Local/Temp/rf-legacy-adoption-profile";
const BASE = "http://127.0.0.1:5190";
const API = `${BASE}/api/v1`;
const username = `legacy${Date.now().toString().slice(-7)}`;
const password = "routeflow-test-123";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const response = await fetch(`${API}/auth/register`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username, password, displayName: "旧数据旅行者" }),
});
const payload = await response.json();
if (!payload.success) throw new Error(JSON.stringify(payload));
const session = payload.data;

await rm(PROFILE, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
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
      const result = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
      if (result.ok) {
        version = await result.json();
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
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Page.enable", {}, sessionId);
  await send("Runtime.enable", {}, sessionId);
  await send(
    "Emulation.setDeviceMetricsOverride",
    { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, screenWidth: 390, screenHeight: 844 },
    sessionId,
  );
  const evaluate = async (expression, awaitPromise = true) => {
    const result = await send(
      "Runtime.evaluate",
      { expression, returnByValue: true, awaitPromise },
      sessionId,
    );
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result?.value;
  };
  const waitFor = async (expression, timeout = 15000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await evaluate(expression, false).catch(() => false)) return true;
      await sleep(150);
    }
    throw new Error(`Timed out waiting for ${expression}`);
  };

  await send("Page.navigate", { url: `${BASE}/` }, sessionId);
  await waitFor(`Boolean(document.querySelector('.rf-login'))`);
  const seededLegacy = await evaluate(`new Promise((resolve, reject) => {
    const request = indexedDB.open("routeflow", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("moments", { keyPath: "id" });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const now = new Date().toISOString();
      const tx = db.transaction("moments", "readwrite");
      tx.objectStore("moments").put({
        id: "legacy-adoption-moment", schemaVersion: 1,
        text: "登录之前就存在的旅行记录", mediaIds: [], occurredAt: now,
        timeSource: "device_created", createdAt: now, updatedAt: now,
        tripId: null, dayId: null, stopId: null, location: null,
        folderId: "legacy-folder", status: "saved",
      });
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onerror = () => reject(tx.error);
    };
  })`);
  console.log("legacy seeded", seededLegacy);

  await send(
    "Page.addScriptToEvaluateOnNewDocument",
    {
      source: `try {
        localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "light", language: "zh", mapStyle: "normal", reduceMotion: true, defaultTransport: "walking", showStats: true }, version: 0 }));
        localStorage.setItem("routeflow:account-token", ${JSON.stringify(session.token)});
        localStorage.setItem("routeflow:account", ${JSON.stringify(JSON.stringify(session.account))});
      } catch (error) {}`,
    },
    sessionId,
  );
  await send("Page.reload", {}, sessionId);
  await waitFor(`Boolean(document.querySelector('.rf-explore-app'))`);
  await send("Page.navigate", { url: `${BASE}/records` }, sessionId);
  await waitFor(`Boolean(document.querySelector('.rf-records-app'))`);
  await sleep(1200);
  console.log(
    "adoption",
    await evaluate(`(async () => {
      const account = JSON.parse(localStorage.getItem("routeflow:account"));
      const accountName = "routeflow-account-" + account.id;
      const databases = (await indexedDB.databases()).map((item) => item.name);
      return {
        accountDatabase: databases.includes(accountName),
        adoptedMarker: localStorage.getItem("routeflow:legacy-workspace-adopted"),
        cards: document.querySelectorAll(".rf-record-card").length,
        text: document.querySelector(".rf-record-card")?.textContent ?? "",
      };
    })()`),
  );
  const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
  const file = path.join(OUT, "legacy-workspace-adopted.png");
  await writeFile(file, Buffer.from(data, "base64"));
  console.log("saved", file);
  console.log("test username", username);
} finally {
  chrome.kill();
  await sleep(500);
  await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
  process.exit(0);
}
