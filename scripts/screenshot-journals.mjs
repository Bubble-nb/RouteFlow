/** Collections + Travel Journal screenshots using real local data. */
import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = (process.env.RF_BASE ?? "http://127.0.0.1:5190").replace(/\/$/, "");
const OUT = process.env.RF_OUT ?? "D:/RouteFlow/prototype/routeflow-ui-journals";
const PROFILE = path.join(os.tmpdir(), `rf-journals-${process.pid}-${Date.now()}`);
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
  await sleep(800);
  await evaluate(`(async () => {
    const moments = await import("/src/features/moments/services/momentService.ts");
    const folders = await import("/src/features/collections/repositories/folderRepository.ts");
    const dbModule = await import("/src/database/database.ts");
    const users = await import("/src/repositories/userRepository.ts");
    const placeFolder = await folders.folderRepository.create("PLACE_COLLECTION", "杭州散步");
    const journeyFolder = await folders.folderRepository.create("JOURNEY_COLLECTION", "江南旅行");

    const makePhoto = async (from, to) => {
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 900;
      const ctx = canvas.getContext("2d");
      const gradient = ctx.createLinearGradient(0, 0, 1200, 900);
      gradient.addColorStop(0, from);
      gradient.addColorStop(1, to);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 1200, 900);
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = "#fff8ec";
      ctx.beginPath();
      ctx.arc(920, 210, 110, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = "#27424a";
      ctx.beginPath();
      ctx.moveTo(0, 760);
      ctx.quadraticCurveTo(300, 580, 640, 730);
      ctx.quadraticCurveTo(900, 820, 1200, 660);
      ctx.lineTo(1200, 900);
      ctx.lineTo(0, 900);
      ctx.fill();
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
      return new File([blob], "routeflow-journal.jpg", { type: "image/jpeg" });
    };

    const first = await moments.momentService.createAndSave({
      text: "从湖边慢慢走到旧巷，桂花落在石阶上。",
      occurredAt: new Date(Date.now() - 26 * 3600000).toISOString(),
      files: [await makePhoto("#c7a77a", "#46636b")],
      location: {
        longitude: 120.1567,
        latitude: 30.2512,
        coordinateSystem: "GCJ-02",
        source: "user_map_selection",
        accuracyMeters: null,
        capturedAt: null,
        placeName: "北山街",
        address: null,
      },
    });
    const second = await moments.momentService.createAndSave({
      text: "傍晚的巷子很安静，灯一盏一盏亮起来。",
      occurredAt: new Date(Date.now() - 23 * 3600000).toISOString(),
      files: [await makePhoto("#8c6f5e", "#273b46")],
      location: {
        longitude: 120.1642,
        latitude: 30.2468,
        coordinateSystem: "GCJ-02",
        source: "user_map_selection",
        accuracyMeters: null,
        capturedAt: null,
        placeName: "南山路",
        address: null,
      },
    });
    await folders.folderRepository.moveMoments([first.id], placeFolder.id);
    await folders.folderRepository.recordRecent("PLACE_COLLECTION", placeFolder.id);

    const db = await dbModule.getDatabase();
    const owner = await users.userRepository.getOrCreate();
    const now = new Date();
    const startedAt = new Date(now.getTime() - 27 * 3600000).toISOString();
    const endedAt = new Date(now.getTime() - 2 * 3600000).toISOString();
    const journeyId = "journey-journal-demo";
    await db.put("journeys", {
      id: journeyId,
      ownerId: owner.id,
      schemaVersion: 1,
      revision: 1,
      title: "杭州的两天",
      tripId: null,
      folderId: journeyFolder.id,
      status: "ended",
      startedAt,
      endedAt,
      endReason: "manual",
      timezoneId: "Asia/Shanghai",
      updatedAt: endedAt,
      deletedAt: null,
    });
    const segmentId = "segment-journal-demo";
    await db.put("track_segments", {
      id: segmentId,
      journeyId,
      order: 0,
      startedAt,
      endedAt,
      startReason: "start",
    });
    const coords = [
      [120.1502, 30.2531], [120.1518, 30.2522], [120.1539, 30.2516],
      [120.1567, 30.2512], [120.1588, 30.2499], [120.1612, 30.2481],
      [120.1642, 30.2468], [120.1669, 30.2451],
    ];
    for (const [index, [lng, lat]] of coords.entries()) {
      const observedAt = new Date(now.getTime() - (26 - index * 0.15) * 3600000).toISOString();
      await db.put("track_points", {
        id: "point-journal-demo-" + index,
        journeyId,
        segmentId,
        seq: index + 1,
        observedAt,
        receivedAt: observedAt,
        monotonicMs: null,
        sessionId: "session-journal-demo",
        raw: { longitude: lng - 0.0025, latitude: lat - 0.0015, crs: "WGS84" },
        display: { longitude: lng, latitude: lat, crs: "GCJ-02" },
        accuracyMeters: 6,
        speedMps: null,
        headingDegrees: null,
        altitudeMeters: null,
        provider: "browser",
        quality: "accepted",
      });
    }
    for (const [index, moment] of [first, second].entries()) {
      await db.put("journey_moments", {
        id: "journal-link-" + index,
        journeyId,
        momentId: moment.id,
        linkedAt: moment.occurredAt,
        relation: "during-journey",
      });
    }
    await folders.folderRepository.moveJourneys([journeyId], journeyFolder.id);

    const journals = await import("/src/features/journals/repositories/journalRepository.ts");
    const journal = await journals.journalRepository.createDraft({ journeyIds: [journeyId] });
    await journals.journalRepository.update(journal.id, {
      title: "杭州的两天",
      introduction: "没有赶路，只是沿着湖边走，把风、树影和傍晚的灯都记下来。",
      conclusion: "回程时又经过北山街。那些慢慢走完的路，比目的地更值得留下。",
    });
    const bundle = await journals.journalRepository.getBundle(journal.id);
    const lastDayKey = bundle?.blocks.find((block) => block.content.type === "moment")?.dayKey ?? null;
    await journals.journalRepository.addTextBlock(
      journal.id,
      lastDayKey,
      "这一天的路没有安排，只顺着湖岸往南走。走到哪里，就在哪里停一会儿。",
    );
  })()`);

  await send("Page.navigate", { url: `${BASE}/collections` }, sessionId);
  await waitFor(".rf-collection-folder", 15000);
  await sleep(650);
  await shot("01-collections-390");

  await evaluate(`Array.from(document.querySelectorAll(".rf-collection-folder")).find((el) => el.textContent?.includes("杭州散步"))?.click()`);
  await waitFor(".rf-collections__list", 8000);
  await sleep(500);
  await shot("02-collections-folder-390");

  await send("Page.navigate", { url: `${BASE}/journals` }, sessionId);
  await waitFor(".rf-journal-card", 15000);
  await sleep(900);
  await shot("03-journals-390");

  await evaluate(`document.querySelector(".rf-journal-card__open")?.click()`);
  await waitFor(".rf-journal-editor__timeline", 15000);
  await sleep(1400);
  await shot("04-journal-editor-390");

  await evaluate(`Array.from(document.querySelectorAll(".rf-journal-editor__tabs button")).find((el) => el.textContent === "地图")?.click()`);
  await sleep(3600);
  await shot("05-journal-map-390");

  await evaluate(`Array.from(document.querySelectorAll(".rf-journal-editor__tabs button")).find((el) => el.textContent === "预览")?.click()`);
  await waitFor(".rf-journal-preview", 8000);
  await sleep(900);
  await shot("06-journal-preview-390");

  await evaluate(`try { localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "dark", language: "zh", mapStyle: "darkblue", reduceMotion: false, defaultTransport: "walking", showStats: true }, version: 0 })); document.documentElement.setAttribute("data-theme", "dark"); } catch (error) {}`);
  await sleep(800);
  await shot("07-journal-preview-dark-390");

  await metrics(1440, 900, false);
  await send("Page.navigate", { url: `${BASE}/journals` }, sessionId);
  await waitFor(".rf-journal-card", 15000);
  await sleep(800);
  await shot("08-journals-1440");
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
