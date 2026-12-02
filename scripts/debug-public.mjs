import { spawn } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PROFILE = "C:/Users/41374/AppData/Local/Temp/rf-public-debug-profile";
const URL = process.argv[2] ?? "https://optics-males-drums-computed.trycloudflare.com/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

await rm(PROFILE, { recursive: true, force: true });
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--ignore-certificate-errors",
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
    if (message.method === "Runtime.exceptionThrown") {
      console.log("EXCEPTION", JSON.stringify(message.params.exceptionDetails?.text), JSON.stringify(message.params.exceptionDetails?.exception?.description));
    }
    if (message.method === "Runtime.consoleAPICalled") {
      console.log("CONSOLE", message.params.type, message.params.args?.map((arg) => arg.value ?? arg.description).join(" "));
    }
    if (message.method === "Log.entryAdded") {
      console.log("LOG", message.params.entry.level, message.params.entry.text);
    }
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
  if (process.env.RF_TOKEN && process.env.RF_ACCOUNT) {
    await send(
      "Page.addScriptToEvaluateOnNewDocument",
      {
        source: `try { localStorage.setItem("routeflow:account-token", ${JSON.stringify(process.env.RF_TOKEN)}); localStorage.setItem("routeflow:account", ${JSON.stringify(process.env.RF_ACCOUNT)}); } catch (error) {}`,
      },
      sessionId,
    );
  }
  await send("Runtime.enable", {}, sessionId);
  await send("Log.enable", {}, sessionId);
  await send("Network.enable", {}, sessionId);
  await send("Page.navigate", { url: URL }, sessionId);
  await sleep(5000);
  await send("Runtime.evaluate", { expression: `document.querySelector(".rf-login__demo")?.click()` }, sessionId);
  await sleep(6000);
  const result = await send(
    "Runtime.evaluate",
    {
      expression: `({
        href: location.href,
        ready: document.readyState,
        hidden: document.hidden,
        secure: window.isSecureContext,
        rootLength: document.getElementById("root")?.innerHTML.length,
        demoButton: Boolean(document.querySelector(".rf-login__demo")),
        mapCanvas: Boolean(document.querySelector(".amap-container, .amap-logo, canvas")),
        bodyText: document.body.innerText.slice(0, 400),
        scripts: Array.from(document.scripts).map((s) => s.src),
        styles: Array.from(document.styleSheets).map((s) => s.href),
      })`,
      returnByValue: true,
    },
    sessionId,
  );
  console.log("STATE", JSON.stringify(result.result?.value, null, 2));
  const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
  const file = "D:/RouteFlow/prototype/rf-shots/public-debug.png";
  await import("node:fs/promises").then(({ writeFile }) =>
    writeFile(file, Buffer.from(data, "base64")),
  );
  console.log("screenshot", file);
} finally {
  chrome.kill();
  await sleep(400);
  await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
  process.exit(0);
}
