import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUT = "D:/RouteFlow/prototype/rf-shots";
const PROFILE = "C:/Users/41374/AppData/Local/Temp/rf-records-layout-profile";
const BASE = "http://127.0.0.1:5190";
const API = "http://127.0.0.1:5190/api/v1";
const username = `record${Date.now().toString().slice(-8)}`;
const password = "routeflow-test-123";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const authResponse = await fetch(`${API}/auth/register`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username, password, displayName: "记录测试" }),
});
const authPayload = await authResponse.json();
if (!authPayload.success) throw new Error(JSON.stringify(authPayload));
const session = authPayload.data;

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
  await send(
    "Page.addScriptToEvaluateOnNewDocument",
    {
      source: `try {
        localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "light", language: "zh", mapStyle: "normal", reduceMotion: false, defaultTransport: "walking", showStats: true }, version: 0 }));
        localStorage.setItem("routeflow:account-token", ${JSON.stringify(session.token)});
        localStorage.setItem("routeflow:account", ${JSON.stringify(JSON.stringify(session.account))});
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
  const shot = async (name) => {
    const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
    const file = path.join(OUT, `${name}.png`);
    await writeFile(file, Buffer.from(data, "base64"));
    console.log("saved", file);
  };

  await send("Page.navigate", { url: `${BASE}/records` }, sessionId);
  await sleep(4200);
  console.log("app", await evaluate(`Boolean(document.querySelector('.rf-explore-app, .rf-records-app'))`));

  const seeded = await evaluate(`(async () => {
    const account = JSON.parse(localStorage.getItem("routeflow:account") || "null");
    if (!account) return "no-account";
    const dbName = "routeflow-account-" + account.id;
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const sources = ["/images/records-hero-1.jpg", "/images/records-hero-2.jpg", "/images/records-hero-3.jpg", "/images/records-hero-4.jpg"];
    const blobs = await Promise.all(sources.map(async (source) => (await fetch(source)).blob()));
    const thumbnail = await (await fetch("/icons/icon-192.png")).blob();
    const tx = db.transaction(["moments", "momentMedia", "momentMediaBlobs"], "readwrite");
    const now = new Date();
    for (let index = 0; index < 6; index += 1) {
      const momentId = "seed-moment-" + index;
      const count = index % 3 === 0 ? 2 : index % 4 === 1 ? 0 : 1;
      const mediaIds = [];
      for (let mediaIndex = 0; mediaIndex < count; mediaIndex += 1) {
        const id = "seed-media-" + index + "-" + mediaIndex;
        const blob = blobs[(index + mediaIndex) % blobs.length];
        await tx.objectStore("momentMedia").put({
          id, momentId, type: "image", mimeType: "image/jpeg",
          fileName: "seed-" + index + "-" + mediaIndex + ".jpg",
          sizeBytes: blob.size, width: 1200, height: 800,
          createdAt: now.toISOString(), capturedAt: null, thumbnailAvailable: true,
        });
        await tx.objectStore("momentMediaBlobs").put({ id, originalBlob: blob, thumbnailBlob: thumbnail });
        mediaIds.push(id);
      }
      await tx.objectStore("moments").put({
        id: momentId, schemaVersion: 1, text: "这是第" + (index + 1) + "条导入记录，横排要铺满。",
        mediaIds, occurredAt: new Date(Date.now() - index * 3600000).toISOString(),
        timeSource: "device_created", createdAt: now.toISOString(), updatedAt: now.toISOString(),
        tripId: null, dayId: null, stopId: null, location: null, folderId: "seed-folder",
        status: "saved",
      });
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return "seeded";
  })()`);
  console.log("seed", seeded);

  await send(
    "Emulation.setDeviceMetricsOverride",
    { width: 1024, height: 900, deviceScaleFactor: 1, mobile: false, screenWidth: 1024, screenHeight: 900 },
    sessionId,
  );
  await send("Page.reload", {}, sessionId);
  await sleep(4200);
  await evaluate(`document.querySelector('.rf-record-layout button[aria-label="双列"]')?.click()`);
  await sleep(1200);
  const doubleProbe = await evaluate(`(() => {
    const feed = document.querySelector('.rf-record-feed');
    const first = document.querySelector('.rf-record-card');
    return {
      layout: feed?.className,
      cards: document.querySelectorAll('.rf-record-card').length,
      imgs: document.querySelectorAll('.rf-record-card__media img').length,
      fallbacks: document.querySelectorAll('.rf-record-card__media .rf-moment-media-fallback').length,
      loading: document.querySelectorAll('.rf-record-card__media .rf-moment-media-loading').length,
      firstImg: first?.querySelector('img')?.naturalWidth ?? null,
    };
  })()`);
  console.log("double", doubleProbe);
  await shot("records-double");

  await evaluate(`document.querySelector('.rf-record-layout button[aria-label="单列"]')?.click()`);
  await sleep(160);
  await shot("records-layout-mid");
  await sleep(900);
  const singleProbe = await evaluate(`(() => {
    const feed = document.querySelector('.rf-record-feed');
    const first = document.querySelector('.rf-record-card');
    const media = first?.querySelector('.rf-record-card__media')?.getBoundingClientRect();
    const card = first?.getBoundingClientRect();
    return {
      layout: feed?.className,
      cards: document.querySelectorAll('.rf-record-card').length,
      imgs: document.querySelectorAll('.rf-record-card__media img').length,
      fallbacks: document.querySelectorAll('.rf-record-card__media .rf-moment-media-fallback').length,
      loading: document.querySelectorAll('.rf-record-card__media .rf-moment-media-loading').length,
      firstCard: card ? { width: card.width, height: card.height } : null,
      firstMedia: media ? { width: media.width, height: media.height } : null,
      widths: Array.from(document.querySelectorAll('.rf-record-card')).map((element) => ({
        classes: element.className,
        width: element.getBoundingClientRect().width,
        display: getComputedStyle(element).display,
      })),
      transitionAttr: document.documentElement.dataset.recordLayout ?? null,
    };
  })()`);
  console.log("single", singleProbe);
  await shot("records-single");

  await evaluate(`document.querySelector('.rf-record-card__visibility')?.click()`);
  await sleep(1400);
  console.log(
    "visibility chip",
    await evaluate(`document.querySelector('.rf-record-card__visibility')?.textContent?.trim()`),
  );
  const profileAfterPublish = await fetch(`${API}/users/${session.account.id}/profile`).then((response) => response.json());
  console.log("public profile records", {
    success: profileAfterPublish.success,
    recordCount: profileAfterPublish.data?.recordCount,
    firstText: profileAfterPublish.data?.records?.[0]?.text,
    firstCover: profileAfterPublish.data?.records?.[0]?.coverUrl,
  });
  if (profileAfterPublish.data?.records?.[0]?.coverUrl) {
    const coverResponse = await fetch(`${API.replace(/\/api\/v1$/, "")}${profileAfterPublish.data.records[0].coverUrl}`);
    console.log("cover", { status: coverResponse.status, type: coverResponse.headers.get("content-type") });
  }

  await evaluate(`document.querySelectorAll('.rf-record-card')[1]?.click()`);
  await sleep(700);
  await evaluate(`document.querySelector('.rf-moment-detail .rf-record-sheet__save')?.click()`);
  await sleep(900);
  console.log(
    "composer visibility",
    await evaluate(`({
      present: Boolean(document.querySelector('.rf-moment-composer .rf-moment-visibility')),
      checked: document.querySelector('.rf-moment-composer .rf-moment-visibility .rf-switch')?.getAttribute('aria-checked'),
    })`),
  );
  await evaluate(`(() => {
    const body = document.querySelector('.rf-moment-composer .rf-record-sheet__body');
    if (body) body.scrollTop = body.scrollHeight;
  })()`);
  await sleep(400);
  await shot("composer-visibility-glass");
  await evaluate(`document.querySelector('.rf-moment-composer .rf-moment-visibility .rf-switch')?.click()`);
  await sleep(200);
  await evaluate(`document.querySelector('.rf-moment-composer .rf-record-sheet__save')?.click()`);
  await sleep(1800);
  const profileAfterComposer = await fetch(`${API}/users/${session.account.id}/profile`).then((response) => response.json());
  console.log("composer published", {
    recordCount: profileAfterComposer.data?.recordCount,
    composerClosed: await evaluate(`!document.querySelector('.rf-moment-composer')`),
  });

  const traceResponse = await fetch(`${API}/trace`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
    body: JSON.stringify({
      authorId: "ignored",
      authorName: "ignored",
      content: "公开主页的留痕列。",
      latitude: 34.25943,
      longitude: 108.94703,
      poiName: "公开主页测试地点",
      nodeType: "moment",
      visitSource: "foreground_geolocation",
      visitedAt: new Date().toISOString(),
    }),
  }).then((response) => response.json());
  console.log("trace seed", traceResponse.success);

  await send(
    "Emulation.setDeviceMetricsOverride",
    { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, screenWidth: 390, screenHeight: 844 },
    sessionId,
  );
  await send("Page.navigate", { url: `${BASE}/u/${session.account.id}` }, sessionId);
  await sleep(3000);
  console.log(
    "public page",
    await evaluate(`({
      tabs: Array.from(document.querySelectorAll('.rf-account-tabs button')).map((button) => button.textContent.trim()),
      hasOldCaption: document.body.textContent.includes('只展示这个人公开的内容'),
      records: document.querySelectorAll('.rf-account-record').length,
      coverImages: document.querySelectorAll('.rf-account-record__cover img').length,
      traces: document.querySelectorAll('.rf-account__trace').length,
    })`),
  );
  await shot("public-profile-records");
  await evaluate(`Array.from(document.querySelectorAll('.rf-account-tabs button')).find((button) => button.textContent.includes('留痕'))?.click()`);
  await sleep(150);
  await shot("public-profile-tab-drop");
  await sleep(800);
  console.log(
    "public traces tab",
    await evaluate(`({ traces: document.querySelectorAll('.rf-account__trace').length, records: document.querySelectorAll('.rf-account-record').length })`),
  );
  await shot("public-profile-traces");
  console.log("test username", username);
} finally {
  chrome.kill();
  await sleep(500);
  await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
  process.exit(0);
}
