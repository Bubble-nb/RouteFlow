import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUT = "D:/RouteFlow/prototype/rf-shots";
const PROFILE = "C:/Users/41374/AppData/Local/Temp/rf-accounts-isolation-profile";
const BASE = "http://127.0.0.1:5190";
const API = `${BASE}/api/v1`;
const stamp = Date.now().toString().slice(-7);
const accountA = { username: `isola${stamp}`, password: "routeflow-test-123", displayName: "账号甲" };
const accountB = { username: `isolb${stamp}`, password: "routeflow-test-123", displayName: "账号乙" };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function post(pathname, body) {
  const response = await fetch(`${API}${pathname}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return response.json();
}

const sessionA = (await post("/auth/register", accountA)).data;
const sessionBPayload = await post("/auth/register", accountB);
if (!sessionA || !sessionBPayload.success) throw new Error("Could not create test accounts");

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
  const { identifier: injectedAuthScript } = await send(
    "Page.addScriptToEvaluateOnNewDocument",
    {
      source: `try {
        localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "light", language: "zh", mapStyle: "normal", reduceMotion: true, defaultTransport: "walking", showStats: true }, version: 0 }));
        localStorage.setItem("routeflow:account-token", ${JSON.stringify(sessionA.token)});
        localStorage.setItem("routeflow:account", ${JSON.stringify(JSON.stringify(sessionA.account))});
      } catch (error) {}`,
    },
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
  const waitFor = async (expression, timeout = 12000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await evaluate(expression, false).catch(() => false)) return true;
      await sleep(150);
    }
    throw new Error(`Timed out waiting for ${expression}`);
  };
  const shot = async (name) => {
    const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
    const file = path.join(OUT, `${name}.png`);
    await writeFile(file, Buffer.from(data, "base64"));
    console.log("saved", file);
  };
  const loginAs = async (username, password) => {
    await evaluate(`(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      const username = document.querySelector('input[name="username"]');
      const password = document.querySelector('input[name="password"]');
      set.call(username, ${JSON.stringify(username)});
      username.dispatchEvent(new Event("input", { bubbles: true }));
      set.call(password, ${JSON.stringify(password)});
      password.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector(".rf-login__form")?.requestSubmit();
    })()`);
  };

  await send("Page.navigate", { url: `${BASE}/records` }, sessionId);
  await waitFor(`Boolean(document.querySelector('.rf-records-app'))`, 15000);
  await send(
    "Page.removeScriptToEvaluateOnNewDocument",
    { identifier: injectedAuthScript },
    sessionId,
  );
  const seeded = await evaluate(`(async () => {
    const account = JSON.parse(localStorage.getItem("routeflow:account") || "null");
    const dbName = "routeflow-account-" + account.id;
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction("moments", "readwrite");
    const now = new Date().toISOString();
    for (let index = 0; index < 2; index += 1) {
      await tx.objectStore("moments").put({
        id: "isolation-moment-" + index, schemaVersion: 1,
        text: "账号甲独有的记录 " + (index + 1), mediaIds: [], occurredAt: now,
        timeSource: "device_created", createdAt: now, updatedAt: now,
        tripId: null, dayId: null, stopId: null, location: null,
        folderId: "seed-folder", status: "saved",
      });
    }
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
    db.close();
    return "ok";
  })()`);
  console.log("seeded A", seeded);
  await send("Page.reload", {}, sessionId);
  await waitFor(`document.querySelectorAll('.rf-record-card').length === 2`, 15000);
  console.log("A records", await evaluate(`document.querySelectorAll('.rf-record-card').length`));

  await evaluate(`Array.from(document.querySelectorAll('.rf-tabbar__item')).find((item) => item.textContent.includes('我的'))?.click()`);
  await waitFor(`Boolean(document.querySelector('.rf-profile-app'))`);
  await sleep(500);
  await evaluate(`Array.from(document.querySelectorAll('.rf-profile-links button')).find((item) => item.textContent.includes('设置'))?.click()`);
  await waitFor(`Boolean(document.querySelector('.rf-settings-page'))`);
  await sleep(600);
  await shot("settings-account-section");
  console.log(
    "settings account rows",
    await evaluate(`Array.from(document.querySelectorAll('.rf-settings__row--button')).slice(0, 3).map((row) => row.textContent.trim())`),
  );

  await evaluate(`Array.from(document.querySelectorAll('.rf-settings__row--button')).find((row) => row.textContent.includes('退出登录'))?.click()`);
  await waitFor(`Boolean(document.querySelector('.rf-login'))`, 15000);
  console.log("logout", await evaluate(`({ token: localStorage.getItem('routeflow:account-token'), login: Boolean(document.querySelector('.rf-login')) })`));

  await loginAs(accountB.username, accountB.password);
  await waitFor(`Boolean(document.querySelector('.rf-settings-page, .rf-records-app, .rf-explore-app'))`, 15000);
  await send("Page.navigate", { url: `${BASE}/records` }, sessionId);
  await waitFor(`Boolean(document.querySelector('.rf-records-app'))`, 15000);
  await sleep(700);
  console.log("B records", await evaluate(`({ cards: document.querySelectorAll('.rf-record-card').length, empty: Boolean(document.querySelector('.rf-records-empty')) })`));
  await shot("isolation-account-b-records");

  await evaluate(`Array.from(document.querySelectorAll('.rf-tabbar__item')).find((item) => item.textContent.includes('我的'))?.click()`);
  await waitFor(`Boolean(document.querySelector('.rf-profile-app'))`);
  await sleep(400);
  await evaluate(`document.querySelector('.rf-profile__identity')?.click()`);
  await waitFor(`Boolean(document.querySelector('.rf-auth'))`);
  await sleep(400);
  await evaluate(`document.querySelector('.rf-auth__scrim')?.click()`);
  await sleep(450);
  await evaluate(`Array.from(document.querySelectorAll('.rf-profile-links button')).find((item) => item.textContent.includes('设置'))?.click()`);
  await waitFor(`Boolean(document.querySelector('.rf-settings-page'))`);
  await sleep(400);
  await evaluate(`Array.from(document.querySelectorAll('.rf-settings__row--button')).find((row) => row.textContent.includes('退出登录'))?.click()`);
  await waitFor(`Boolean(document.querySelector('.rf-login'))`, 15000);

  await loginAs(accountA.username, accountA.password);
  await waitFor(`Boolean(document.querySelector('.rf-settings-page, .rf-records-app, .rf-explore-app'))`, 15000);
  await send("Page.navigate", { url: `${BASE}/records` }, sessionId);
  await waitFor(`Boolean(document.querySelector('.rf-records-app'))`, 15000);
  await sleep(700);
  console.log("A records again", await evaluate(`({ cards: document.querySelectorAll('.rf-record-card').length, text: document.querySelector('.rf-record-card')?.textContent ?? '' })`));
  await shot("isolation-account-a-return");

  await send("Page.navigate", { url: `${BASE}/settings` }, sessionId);
  await waitFor(`Boolean(document.querySelector('.rf-settings-page'))`);
  await sleep(500);
  await evaluate(`Array.from(document.querySelectorAll('.rf-settings__row--button')).find((row) => row.textContent.includes('注销账号'))?.click()`);
  await waitFor(`Boolean(document.querySelector('.rf-auth__delete'))`);
  await sleep(500);
  console.log("delete view", await evaluate(`({ title: document.querySelector('.rf-auth__head h2')?.textContent, warning: Boolean(document.querySelector('.rf-auth__delete-warning')) })`));
  await shot("settings-delete-account");

  await evaluate(`(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const password = document.querySelector('.rf-auth__delete-field input');
    set.call(password, 'wrong-password');
    password.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('.rf-auth__delete-actions .is-danger')?.click();
  })()`);
  await sleep(1200);
  console.log("wrong delete password", await evaluate(`document.querySelector('.rf-auth__error')?.textContent ?? ''`));
  await evaluate(`(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const password = document.querySelector('.rf-auth__delete-field input');
    set.call(password, ${JSON.stringify(accountA.password)});
    password.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('.rf-auth__delete-actions .is-danger')?.click();
  })()`);
  await waitFor(`Boolean(document.querySelector('.rf-login'))`, 15000);
  console.log("deleted A", await evaluate(`({ token: localStorage.getItem('routeflow:account-token'), login: Boolean(document.querySelector('.rf-login')) })`));
  await shot("delete-account-return-login");

  const deletedLogin = await post("/auth/login", { username: accountA.username, password: accountA.password });
  const bLogin = await post("/auth/login", { username: accountB.username, password: accountB.password });
  console.log("server checks", { aGone: !deletedLogin.success, bStillThere: bLogin.success });
  console.log("test accounts", accountA.username, accountB.username);
} finally {
  chrome.kill();
  await sleep(500);
  await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
  process.exit(0);
}
