import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUT = "D:/RouteFlow/prototype/rf-shots";
const PROFILE = "C:/Users/41374/AppData/Local/Temp/rf-login-profile";
const URL = process.env.RF_URL || "http://127.0.0.1:5190/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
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
  await send(
    "Emulation.setDeviceMetricsOverride",
    { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, screenWidth: 390, screenHeight: 844 },
    sessionId,
  );
  await send(
    "Emulation.setEmulatedMedia",
    { features: [{ name: "prefers-color-scheme", value: "light" }] },
    sessionId,
  );
  await send(
    "Page.addScriptToEvaluateOnNewDocument",
    {
      source: `try { localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "light", language: "zh", mapStyle: "normal", reduceMotion: false, defaultTransport: "walking", showStats: true }, version: 1 })); } catch (error) {}`,
    },
    sessionId,
  );

  const shot = async (name) => {
    const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
    const file = path.join(OUT, `${name}.png`);
    await writeFile(file, Buffer.from(data, "base64"));
    console.log("saved", file);
  };

  await send("Page.navigate", { url: URL }, sessionId);
  await sleep(5200);
  const probe = await send(
    "Runtime.evaluate",
    {
      returnByValue: true,
      expression: `(() => {
        const pick = (selector) => {
          const element = document.querySelector(selector);
          if (!element) return null;
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, font: style.fontFamily, weight: style.fontWeight };
        };
        return {
          innerWidth: window.innerWidth,
          bodyWidth: document.body.getBoundingClientRect().width,
          login: pick('.rf-login'),
          controls: pick('.rf-login__controls'),
          field: pick('.rf-login__field'),
          submit: pick('.rf-login__submit'),
          tagline: pick('.rf-login__tagline'),
          theme: document.documentElement.dataset.theme,
        };
      })()`,
    },
    sessionId,
  );
  console.log("probe", JSON.stringify(probe.result?.value));
  await shot("login-light-390");

  await send(
    "Runtime.evaluate",
    { expression: `document.querySelector('.rf-login__assist button')?.click()` },
    sessionId,
  );
  await sleep(1200);
  await shot("login-register-390");

  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] }, sessionId);
  await send(
    "Runtime.evaluate",
    { expression: `localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "dark", language: "zh", mapStyle: "normal", reduceMotion: false, defaultTransport: "walking", showStats: true }, version: 2 }))` },
    sessionId,
  );
  await send("Page.reload", {}, sessionId);
  await sleep(5200);
  await shot("login-dark-390");
} finally {
  chrome.kill();
  await sleep(500);
  await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
  process.exit(0);
}
