import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9334;
const TARGET_URL = "http://127.0.0.1:5173/phase0";
const PROFILE = "C:/Users/41374/AppData/Local/Temp/rf-diag-profile";

const sanitize = (value) =>
  String(value)
    .replace(/[a-f0-9]{32}/gi, "***")
    .replace(/(key|jscode)=[^&"'\s]+/gi, "$1=***");

function safeUrl(raw) {
  try {
    const url = new URL(raw);
    for (const key of ["key", "jscode"]) {
      if (url.searchParams.has(key)) url.searchParams.set(key, "***");
    }
    return url.toString();
  } catch {
    return sanitize(raw).slice(0, 220);
  }
}

await rm(PROFILE, { recursive: true, force: true });
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--no-first-run",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  let version;
  for (let i = 0; i < 80; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/version`);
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

  const ws = new WebSocket(version.webSocketDebuggerUrl);
  const pending = new Map();
  const listeners = new Map();
  let seq = 0;

  const events = {
    console: [],
    log: [],
    exceptions: [],
    responses: [],
    failed: [],
  };

  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
      return;
    }
    if (!message.method) return;

    (listeners.get(message.method) || []).forEach((fn) => fn(message.params));
    listeners.delete(message.method);

    if (message.method === "Runtime.consoleAPICalled") {
      events.console.push({
        type: message.params.type,
        text: sanitize(
          (message.params.args || [])
            .map((arg) => arg.value ?? arg.description ?? "")
            .join(" "),
        ).slice(0, 500),
      });
    }
    if (message.method === "Log.entryAdded") {
      events.log.push({
        level: message.params.entry.level,
        text: sanitize(message.params.entry.text).slice(0, 500),
        url: message.params.entry.url ? safeUrl(message.params.entry.url) : undefined,
      });
    }
    if (message.method === "Runtime.exceptionThrown") {
      const details = message.params.exceptionDetails;
      events.exceptions.push({
        text: sanitize(details.text || "").slice(0, 500),
        description: sanitize(details.exception?.description || "").slice(0, 500),
      });
    }
    if (message.method === "Network.responseReceived") {
      const { response } = message.params;
      if (/amap|autonavi|_AmapService|restapi/i.test(response.url)) {
        events.responses.push({
          status: response.status,
          mime: response.mimeType,
          url: safeUrl(response.url),
        });
        if (events.responses.length > 60) events.responses.shift();
      }
    }
    if (message.method === "Network.loadingFailed") {
      events.failed.push({
        error: message.params.errorText,
        url: message.params.requestId ? "see request" : "",
      });
      if (events.failed.length > 40) events.failed.shift();
    }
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
  await send("Log.enable", {}, sessionId);
  await send("Network.enable", {}, sessionId);
  await send("Emulation.setDeviceMetricsOverride", {
    width: 500,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  }, sessionId);

  await send("Page.navigate", { url: TARGET_URL }, sessionId);
  await sleep(12000);

  const evaluation = await send(
    "Runtime.evaluate",
    {
      expression: `(() => ({
        amap: typeof window.AMap,
        securityConfig: window._AMapSecurityConfig,
        amapContainers: document.querySelectorAll(".amap-container").length,
        canvases: document.querySelectorAll("canvas").length,
        mapHtmlLength: document.querySelector(".amap-container")?.innerHTML?.length ?? 0,
        bodyTextHead: document.body.innerText.slice(0, 200)
      }))()`,
      returnByValue: true,
    },
    sessionId,
  );

  console.log("=== eval ===");
  console.log(JSON.stringify(evaluation.result.value, null, 2));
  console.log("=== console ===");
  console.log(JSON.stringify(events.console.slice(-30), null, 2));
  console.log("=== log ===");
  console.log(JSON.stringify(events.log.slice(-30), null, 2));
  console.log("=== exceptions ===");
  console.log(JSON.stringify(events.exceptions.slice(-20), null, 2));
  console.log("=== amap responses ===");
  console.log(JSON.stringify(events.responses.slice(-60), null, 2));
  console.log("=== failed ===");
  console.log(JSON.stringify(events.failed.slice(-20), null, 2));

  await send("Browser.close").catch(() => {});
} finally {
  chrome.kill();
  await sleep(600);
  await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
  process.exit(0);
}
