/**
 * Headless RouteFlow smoke test.
 *
 * Requires a running frontend. By default it targets the Vite dev server at
 * 5180. Use RF_BASE to point at a production preview and RF_OFFLINE=1 to also
 * verify that the service worker serves the app shell and execution page
 * without a network connection.
 */
import { spawn } from "node:child_process";
import { mkdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = (process.env.RF_BASE ?? "http://127.0.0.1:5180").replace(/\/$/, "");
const API = (process.env.RF_API ?? `${BASE}/api/v1`).replace(/\/$/, "");
const OFFLINE = process.env.RF_OFFLINE === "1";
const PROFILE = path.join(os.tmpdir(), `rf-smoke-${process.pid}-${Date.now()}`);
const WIDTHS = [360, 375, 390, 412, 430, 768, 1024, 1440];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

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
let send;
let failures = 0;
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
  assert(debugPort, "Chrome did not expose a debugging port");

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
  assert(version, "Chrome did not start");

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

  send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });

  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Page.enable", {}, sessionId);
  await send("Runtime.enable", {}, sessionId);
  await send("Network.enable", {}, sessionId);

  const authRequest = async (pathname, body) => {
    const response = await fetch(`${API}${pathname}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return response.json();
  };
  let authPayload = await authRequest("/auth/login", {
    username: "smoke_routeflow",
    password: "smoke-routeflow-123",
  });
  if (!authPayload.success && authPayload.error?.code === "AUTH_INVALID_CREDENTIALS") {
    authPayload = await authRequest("/auth/register", {
      username: "smoke_routeflow",
      password: "smoke-routeflow-123",
      displayName: "Smoke",
    });
  }
  assert(authPayload.success, `Smoke auth failed: ${JSON.stringify(authPayload.error ?? authPayload)}`);
  const smokeSession = authPayload.data;

  await send(
    "Page.addScriptToEvaluateOnNewDocument",
    {
      source: `try {
        localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "light", language: "zh", mapStyle: "whitesmoke", reduceMotion: true, defaultTransport: "walking", showStats: true }, version: 0 }));
        localStorage.setItem("routeflow:account-token", ${JSON.stringify(smokeSession.token)});
        localStorage.setItem("routeflow:account", ${JSON.stringify(JSON.stringify(smokeSession.account))});
      } catch (error) {}`,
    },
    sessionId,
  );

  const evaluate = async (expression, awaitPromise = false) => {
    const result = await send(
      "Runtime.evaluate",
      { expression, returnByValue: true, awaitPromise },
      sessionId,
    );
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text ?? "Runtime evaluation failed");
    }
    return result.result?.value;
  };

  const waitForExpression = async (expression, timeout = 12000) => {
    const deadline = Date.now() + timeout;
    let lastError = null;
    while (Date.now() < deadline) {
      try {
        if (await evaluate(expression)) return true;
      } catch (error) {
        lastError = error;
      }
      await sleep(150);
    }
    throw new Error(`Timed out waiting for ${expression}${lastError ? ` (${lastError.message})` : ""}`);
  };

  const waitFor = (selector, timeout = 12000) =>
    waitForExpression(`document.querySelector(${JSON.stringify(selector)}) !== null`, timeout);

  const setViewport = async (width, height = 844) => {
    await send(
      "Emulation.setDeviceMetricsOverride",
      {
        width,
        height,
        deviceScaleFactor: 2,
        mobile: true,
        screenWidth: width,
        screenHeight: height,
      },
      sessionId,
    );
  };

  const navigate = async (pathname, selector, timeout = 12000) => {
    await send("Page.navigate", { url: `${BASE}${pathname}` }, sessionId);
    await waitFor(selector, timeout);
  };

  const reloadPage = async (selector, timeout = 12000) => {
    const token = `rf-reload-${Date.now()}-${Math.random()}`;
    await evaluate(`window.__rfReloadToken = ${JSON.stringify(token)}`);
    await send("Page.reload", {}, sessionId);
    await waitForExpression(
      `window.__rfReloadToken !== ${JSON.stringify(token)}`,
      timeout,
    );
    await waitFor(selector, timeout);
  };

  const clickTab = async (label, selector, timeout = 12000) => {
    await evaluate(
      `Array.from(document.querySelectorAll(".rf-tabbar__item")).find((item) => item.textContent?.includes(${JSON.stringify(label)}))?.click()`,
    );
    await waitFor(selector, timeout);
  };

  const pageOverflow = () =>
    evaluate(`(() => {
      const doc = document.documentElement;
      const body = document.body;
      return {
        viewport: window.innerWidth,
        documentWidth: doc.scrollWidth,
        bodyWidth: body ? body.scrollWidth : 0,
      };
    })()`);

  console.log(`RouteFlow smoke: ${BASE}`);

  // Explicit demo URL is the only way the seeded Xi'an fixture is loaded.
  await setViewport(390);
  await navigate("/?demo=1", ".rf-explore__search", 18000);
  await sleep(900);
  await navigate("/journeys?demo=1", ".rf-trip-card", 18000);
  console.log("PASS demo fixture seed");

  for (const width of WIDTHS) {
    await setViewport(width);
    await navigate("/journeys", ".rf-trip-card", 15000);
    if (OFFLINE) {
      // The first production load may reload once when the new service worker
      // claims the page. Let that settle before inspecting layout.
      await sleep(1200);
      await waitFor(".rf-trip-card", 15000);
    }
    const overflow = await pageOverflow();
    assert(
      overflow.documentWidth <= width + 1 && overflow.bodyWidth <= width + 1,
      `${width}px home has horizontal overflow: ${JSON.stringify(overflow)}`,
    );
    console.log(`PASS home ${width}px`);
  }

  await setViewport(1024);
  await navigate("/journeys", ".rf-trip-card", 15000);
  const desktopShell = await evaluate(`(() => {
    const rail = document.querySelector(".rf-desktop-rail");
    const app = document.querySelector(".rf-tabs-content .rf-app");
    return {
      rail: rail ? getComputedStyle(rail).display : "missing",
      tabbar: getComputedStyle(document.querySelector(".rf-tabbar")).display,
      appWidth: app ? app.getBoundingClientRect().width : 0,
    };
  })()`);
  assert(desktopShell.rail !== "missing" && desktopShell.rail !== "none", "Desktop rail is missing");
  assert(desktopShell.tabbar === "none", "Mobile tab bar should hide on desktop");
  assert(desktopShell.appWidth > 500, `Desktop content is still phone-sized: ${JSON.stringify(desktopShell)}`);
  await evaluate(`document.querySelector('.rf-desktop-rail button[aria-label="记录"]')?.click()`);
  await waitFor(".rf-records", 12000);
  console.log("PASS desktop rail + wider primary content");

  await setViewport(390);
  await navigate("/", ".rf-explore__search", 18000);
  await waitFor(".rf-tabbar", 8000);
  const primary = await evaluate(`(() => ({
    labels: Array.from(document.querySelectorAll(".rf-tabbar__label"), (el) => el.textContent),
    explore: !!document.querySelector(".rf-explore-app"),
    wordmark: getComputedStyle(document.querySelector(".rf-explore__wordmark")).fontFamily,
    tabFont: getComputedStyle(document.querySelector(".rf-tabbar__item")).fontFamily,
    map: !!document.querySelector(".amap-container"),
  }))()`);
  assert(
    JSON.stringify(primary.labels) === JSON.stringify(["探索", "旅程", "记录", "留痕", "我的"]),
    `Unexpected RouteFlow tabs: ${JSON.stringify(primary.labels)}`,
  );
  assert(primary.explore, "Explore page did not render");
  const displayFont = primary.wordmark || primary.tabFont;
  assert(
    displayFont.includes("WenKai") ||
      displayFont.includes("KaiTi") ||
      displayFont.includes("Kaiti"),
    `RouteFlow display font is not WenKai/Kaiti: ${JSON.stringify(primary)}`,
  );
  console.log("PASS RouteFlow five tabs + Explore");

  // The first tap must navigate; this was the broken "New" tab interaction.
  await clickTab("记录", ".rf-records", 15000);
  await evaluate(`document.querySelector(".rf-records__head-actions .rf-travel-round:last-child")?.click()`);
  await waitFor(".rf-record-sheet", 5000);
  await sleep(180);
  const modalFocus = await evaluate(`(() => {
    const sheet = document.querySelector(".rf-record-sheet");
    return {
      focused: sheet ? sheet.contains(document.activeElement) : false,
      role: sheet?.getAttribute("role") ?? "",
    };
  })()`);
  assert(modalFocus.focused, "Focus was not moved into the record dialog");
  await evaluate(`document.querySelector(".rf-moment-folder-field")?.click()`);
  await waitFor(".rf-folder-picker__sheet", 5000);
  const pickerLayers = await evaluate(`(() => {
    const picker = document.querySelector(".rf-folder-picker");
    const composer = document.querySelector(".rf-record-modal");
    return {
      picker: Number(getComputedStyle(picker).zIndex),
      composer: Number(getComputedStyle(composer).zIndex),
      visible: !!picker && picker.getBoundingClientRect().height > 0,
    };
  })()`);
  assert(
    pickerLayers.visible && pickerLayers.picker > pickerLayers.composer,
    `Folder picker is behind the Moment composer: ${JSON.stringify(pickerLayers)}`,
  );
  await evaluate(`document.querySelector(".rf-folder-picker__sheet header button")?.click()`);
  await waitForExpression(`!document.querySelector(".rf-folder-picker")`, 5000);
  await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
  await waitForExpression(`!document.querySelector(".rf-record-sheet")`, 5000);
  console.log("PASS modal focus trap + folder picker layering + Escape");

  // Moment quick capture: text-only save, timeline card, detail sheet.
  await evaluate(`document.querySelector(".rf-records__head-actions .rf-travel-round:last-child")?.click()`);
  await waitFor(".rf-moment-composer__text", 5000);
  await evaluate(`(() => {
    const el = document.querySelector(".rf-moment-composer__text");
    if (!el) return;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set;
    setter.call(el, "E2E Moment 一句话记录");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await evaluate(`document.querySelector(".rf-moment-composer .rf-record-sheet__save")?.click()`);
  await waitFor(".rf-moment-card", 8000);
  const momentText = await evaluate(`document.querySelector(".rf-moment-card")?.textContent ?? ""`);
  assert(momentText.includes("E2E Moment"), `Moment was not saved: ${momentText}`);
  await evaluate(`document.querySelector(".rf-moment-card")?.click()`);
  await waitFor(".rf-moment-detail", 5000);
  assert(
    (await evaluate(`document.querySelector(".rf-moment-detail")?.textContent ?? ""`)).includes(
      "E2E Moment",
    ),
    "Moment detail did not render the saved text",
  );
  await evaluate(`document.querySelector(".rf-moment-detail .rf-record-sheet__close")?.click()`);
  await waitForExpression(`!document.querySelector(".rf-moment-detail")`, 5000);
  console.log("PASS Moment capture + timeline + detail");

  await navigate("/memories", ".rf-memories", 15000);
  await waitForExpression(
    `!!document.querySelector(".rf-memory-row") || !!document.querySelector(".rf-memories__empty")`,
    10000,
  );
  assert(await evaluate(`!!document.querySelector(".rf-memory-row") || !!document.querySelector(".rf-memories__empty")`), "Memories page did not render");
  console.log("PASS travel memories timeline");

  await navigate("/collections", ".rf-collections", 15000);
  await waitFor(".rf-collection-folder", 10000);
  assert(
    (await evaluate(`document.querySelectorAll(".rf-collection-folder").length`)) >= 1,
    "Collections page has no default folders",
  );
  await evaluate(`document.querySelector(".rf-collection-folder")?.click()`);
  await waitFor(".rf-collections__item", 8000);
  assert(
    (await evaluate(`document.querySelector(".rf-collections__item")?.textContent ?? ""`)).includes("E2E Moment"),
    "Default place folder did not include the saved Moment",
  );
  await evaluate(`document.querySelector(".rf-collections__head button")?.click()`);
  await waitFor(".rf-collections__tools", 5000);
  await evaluate(`document.querySelector(".rf-collections__primary")?.click()`);
  await waitFor(".rf-collections__create input", 5000);
  await evaluate(`(() => {
    const el = document.querySelector(".rf-collections__create input");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(el, "E2E 收藏");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await evaluate(`document.querySelector(".rf-collections__create button")?.click()`);
  await waitForExpression(`document.querySelector(".rf-collections__head h1")?.textContent === "E2E 收藏"`, 8000);
  console.log("PASS collections folder browse + create");

  // Seed an ended Journey and link it to the Moment saved through the UI.
  const journalSeed = await evaluate(`new Promise((resolve) => {
    const account = JSON.parse(localStorage.getItem("routeflow:account") || "null");
    const dbName = account ? "routeflow-account-" + account.id : "routeflow";
    const request = indexedDB.open(dbName);
    request.onerror = () => resolve(false);
    request.onsuccess = () => {
      const db = request.result;
      const read = db.transaction(["moments", "folders"], "readonly");
      const momentsReq = read.objectStore("moments").getAll();
      const foldersReq = read.objectStore("folders").getAll();
      let moments = [];
      let folders = [];
      momentsReq.onsuccess = () => { moments = momentsReq.result; };
      foldersReq.onsuccess = () => { folders = foldersReq.result; };
      read.oncomplete = () => {
        const moment = moments.find((item) => (item.text ?? "").includes("E2E Moment"));
        const folder = folders.find((item) => item.type === "JOURNEY_COLLECTION");
        if (!moment) { resolve(false); return; }
        const journeyId = "journey-smoke-" + Date.now();
        const now = new Date().toISOString();
        const write = db.transaction(["journeys", "journey_moments"], "readwrite");
        write.objectStore("journeys").put({
          id: journeyId,
          ownerId: "smoke-owner",
          schemaVersion: 1,
          revision: 1,
          title: "E2E 真实旅程",
          tripId: null,
          folderId: folder?.id ?? "",
          status: "ended",
          startedAt: moment.occurredAt,
          endedAt: now,
          endReason: "manual",
          timezoneId: "Asia/Shanghai",
          updatedAt: now,
          deletedAt: null
        });
        write.objectStore("journey_moments").put({
          id: "link-" + journeyId,
          journeyId,
          momentId: moment.id,
          linkedAt: now,
          relation: "during-journey"
        });
        write.oncomplete = () => resolve(true);
        write.onerror = () => resolve(false);
      };
    };
  })`, true);
  assert(journalSeed === true, "Could not seed an ended Journey for journals");

  await navigate("/journals", ".rf-journals", 15000);
  await evaluate(`document.querySelector('.rf-journals__head button[aria-label="新建旅行日志"]')?.click()`);
  await waitFor(".rf-journey-option", 8000);
  await evaluate(`document.querySelector(".rf-journey-option")?.click()`);
  await evaluate(`document.querySelector(".rf-journals__compose-bar button")?.click()`);
  await waitFor(".rf-journal-editor", 12000);
  await waitForExpression(`document.querySelector(".rf-journal-editor__title")?.value === "E2E 真实旅程"`, 8000);
  assert(
    (await evaluate(`document.querySelector(".rf-journal-editor")?.textContent ?? ""`)).includes("E2E Moment"),
    "Journal draft did not include the linked Moment",
  );
  await evaluate(`Array.from(document.querySelectorAll(".rf-journal-editor__tabs button")).find((el) => el.textContent === "预览")?.click()`);
  await waitFor(".rf-journal-preview", 8000);
  assert(
    (await evaluate(`document.querySelector(".rf-journal-preview")?.textContent ?? ""`)).includes("E2E Moment"),
    "Journal preview did not include the Moment",
  );
  await evaluate(`document.querySelector(".rf-journal-editor__head button:last-child")?.click()`);
  await waitFor(".rf-journal-sheet--menu", 5000);
  await evaluate(`Array.from(document.querySelectorAll(".rf-journal-sheet--menu > button")).find((el) => el.textContent?.includes("创作"))?.click()`);
  await waitFor(".rf-creative", 8000);
  assert(
    await evaluate(`!!document.querySelector(".rf-creative__tabs")`),
    "Creative guide/cover sheet did not render",
  );
  await evaluate(`document.querySelector(".rf-creative__head > button")?.click()`);
  await waitForExpression(`!document.querySelector(".rf-creative")`, 5000);
  await navigate("/journals", ".rf-journal-card", 12000);
  console.log("PASS travel journal selection + preview + creative entry");

  await navigate("/journey", ".rf-journey", 15000);
  await waitFor(".rf-journey__start", 12000);
  await evaluate(`document.querySelector(".rf-journey__info")?.click()`);
  await waitFor(".rf-journey__info-note", 5000);
  assert(
    await evaluate(`document.querySelector(".rf-journey__info")?.getAttribute("aria-expanded") === "true"`),
    "Journey info note did not open",
  );
  await evaluate(`document.querySelector(".rf-journey__info")?.click()`);
  await waitForExpression(`document.querySelector(".rf-journey__info-note")?.classList.contains("is-closing") === true`, 3000);
  await waitForExpression(`!document.querySelector(".rf-journey__info-note")`, 5000);
  console.log("PASS journey start screen + info note rotate close");
  await navigate("/records", ".rf-records", 15000);
  await clickTab("留痕", ".rf-trace-app", 15000);
  await clickTab("我的", ".rf-profile", 15000);
  await clickTab("旅程", ".rf-home", 15000);
  await clickTab("探索", ".rf-explore-app", 15000);
  console.log("PASS first-tap primary tab navigation");

  await navigate("/map", ".rf-map-tab__panel", 18000);
  await waitFor(".amap-container", 20000);
  assert(await evaluate(`!!document.querySelector(".amap-container")`), "Map page did not mount AMap");
  console.log("PASS secondary map page");

  await navigate("/new", ".rf-create", 12000);
  assert(
    (await evaluate(`document.querySelectorAll(".rf-create-card").length`)) === 3,
    "Create page does not show three entry points",
  );
  const createOverflow = await pageOverflow();
  assert(
    createOverflow.documentWidth <= 391,
    `Create page overflows: ${JSON.stringify(createOverflow)}`,
  );
  const headingType = await evaluate(`(() => {
    const heading = getComputedStyle(document.querySelector(".rf-create h1"));
    return {
      family: heading.fontFamily,
      weight: heading.fontWeight,
      spacing: heading.letterSpacing,
    };
  })()`);
  assert(
    headingType.family.includes("WenKai") ||
      headingType.family.includes("Kaiti") ||
      headingType.family.includes("sans-serif"),
    `Create heading is not WenKai/system sans: ${JSON.stringify(headingType)}`,
  );
  assert(
    Number(headingType.weight) >= 400 && Number(headingType.weight) <= 600,
    `Create heading weight is ${headingType.weight}`,
  );
  const headingTracking =
    headingType.spacing === "normal" ? 0 : parseFloat(headingType.spacing);
  assert(
    headingTracking >= -0.5,
    `Create heading tracking is too tight: ${headingType.spacing}`,
  );
  console.log("PASS create page + WenKai display headline");

  await navigate("/history", ".rf-history", 15000);
  await waitFor(".rf-history-card", 8000);
  const historyCards = await evaluate(`document.querySelectorAll(".rf-history-card").length`);
  assert(historyCards > 0, "History page has no trips");
  const historyOverflow = await pageOverflow();
  assert(
    historyOverflow.documentWidth <= 391,
    `History page overflows: ${JSON.stringify(historyOverflow)}`,
  );
  console.log("PASS history page");

  await navigate("/settings", ".rf-settings", 12000);
  assert(await evaluate(`!!document.querySelector(".rf-settings")`), "Settings page missing");
  console.log("PASS settings page");

  await navigate("/import?mode=text", ".rf-import-page", 12000);
  assert(await evaluate(`!!document.querySelector(".rf-import__textarea")`), "Import page missing text input");
  const importOverflow = await pageOverflow();
  assert(importOverflow.documentWidth <= 391, `Import page overflows: ${JSON.stringify(importOverflow)}`);
  console.log("PASS import page");

  await navigate("/trip/trip-xian-3d/optimize?day=1", ".rf-optimize", 15000);
  assert(await evaluate(`!!document.querySelector(".rf-optimize__run")`), "Optimize page missing CTA");
  console.log("PASS optimize page");

  await sleep(800);
  await navigate("/trip/trip-xian-3d?day=1", ".rf-stop", 20000);
  const tripState = await evaluate(`(() => ({
    stops: document.querySelectorAll(".rf-stop").length,
    days: document.querySelectorAll(".rf-day-switch button").length,
    map: !!document.querySelector(".rf-map"),
  }))()`);
  assert(tripState.stops > 0, "Trip page has no stops");
  assert(tripState.days >= 3, "Day switch is missing days");
  assert(tripState.map, "Map container is missing");
  console.log(`PASS trip (${tripState.stops} stops, ${tripState.days} day buttons)`);

  await setViewport(1024);
  await reloadPage(".rf-stop");
  const desktopTrip = await evaluate(`(() => {
    const sheet = document.querySelector(".rf-sheet")?.getBoundingClientRect();
    const map = document.querySelector(".rf-map")?.getBoundingClientRect();
    return {
      sheetLeft: sheet?.left ?? 0,
      sheetWidth: sheet?.width ?? 0,
      sheetHeight: sheet?.height ?? 0,
      mapRight: map?.right ?? 0,
      viewport: window.innerWidth,
      viewportHeight: window.innerHeight,
    };
  })()`);
  assert(
    desktopTrip.sheetLeft >= 600 &&
      desktopTrip.sheetWidth >= 360 &&
      Math.abs(desktopTrip.sheetHeight - desktopTrip.viewportHeight) < 4 &&
      desktopTrip.mapRight <= desktopTrip.sheetLeft + 1,
    `Desktop roadbook is not a map/list two-column layout: ${JSON.stringify(desktopTrip)}`,
  );
  console.log("PASS desktop map + list columns");
  await setViewport(390);

  await navigate("/trip/trip-xian-3d/edit?day=1", ".rf-edit-stop", 12000);
  assert((await evaluate(`document.querySelectorAll(".rf-edit-stop").length`)) > 1, "Edit page has no stops");
  assert(
    await evaluate(`!!document.querySelector('.rf-edit__day-date input[type="date"]')`),
    "Edit page has no date field",
  );
  const editNames = await evaluate(
    `Array.from(document.querySelectorAll(".rf-edit-stop__name"), (el) => el.textContent)`,
  );
  await evaluate(
    `document.querySelectorAll(".rf-edit-stop")[1]?.querySelector(".rf-edit-stop__actions button")?.click()`,
  );
  await waitForExpression(
    `document.querySelector(".rf-edit-stop__name")?.textContent === ${JSON.stringify(editNames[1])}`,
    5000,
  );
  await waitForExpression(
    `document.querySelector(".rf-edit__save-state")?.textContent === "已保存"`,
    5000,
  );
  const editOverflow = await pageOverflow();
  assert(editOverflow.documentWidth <= 391, `Edit page overflows: ${JSON.stringify(editOverflow)}`);

  await reloadPage(".rf-edit-stop");
  assert(
    await evaluate(`document.querySelector(".rf-edit-stop__name")?.textContent === ${JSON.stringify(editNames[1])}`),
    "Edit order was not saved",
  );
  await waitForExpression(`!document.querySelector(".rf-edit__undo")?.disabled`, 5000);
  await evaluate(`document.querySelector(".rf-edit__undo")?.click()`);
  await waitForExpression(
    `document.querySelector(".rf-edit-stop__name")?.textContent === ${JSON.stringify(editNames[0])}`,
    5000,
  );
  console.log("PASS edit date + move up + persisted undo");

  await navigate("/trip/trip-xian-3d?day=1", ".rf-stop", 18000);
  let persistedLegs = 0;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    persistedLegs = await evaluate(
      `new Promise((resolve) => {
        const account = JSON.parse(localStorage.getItem("routeflow:account") || "null");
        const dbName = account ? "routeflow-account-" + account.id : "routeflow";
        const request = indexedDB.open(dbName);
        request.onerror = () => resolve(-1);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("trips", "readonly");
          const get = tx.objectStore("trips").get("trip-xian-3d");
          get.onsuccess = () => {
            const value = get.result;
            const trip = value?.data ?? value;
            resolve(trip?.days?.[0]?.segments?.length ?? 0);
          };
          get.onerror = () => resolve(-1);
        };
      })`,
      true,
    );
    if (persistedLegs >= 4) break;
    await sleep(400);
  }
  assert(persistedLegs >= 4, `Route legs were not persisted: ${persistedLegs}`);
  console.log(`PASS route leg persistence (${persistedLegs} legs)`);

  // LAN HTTP is not a secure context, so crypto.randomUUID may be absent.
  // Create a trip through the real UI to exercise the fallback IDs.
  const uuidSupport = await evaluate(`typeof globalThis.crypto?.randomUUID`);
  await navigate("/new/manual", ".rf-new__submit", 12000);
  await evaluate(`document.querySelector(".rf-new__submit")?.click()`);
  await waitForExpression(`location.pathname.startsWith("/trip/trip-")`, 8000);
  await waitFor(".rf-trip", 12000);
  const createdPath = await evaluate(`location.pathname`);
  assert(
    /^\/trip\/trip-[0-9a-f-]{36}$/.test(createdPath),
    `New trip id is not UUID-shaped: ${createdPath}`,
  );
  console.log(`PASS new trip id (randomUUID=${uuidSupport})`);

  await navigate("/trip/trip-xian-3d/execute?day=1", ".rf-exec__progress-copy strong", 12000);
  const before = Number(await evaluate(`document.querySelector(".rf-exec__progress-copy strong")?.textContent`));
  assert(Number.isFinite(before), "Execution progress is not a number");
  const hasAction = await evaluate(`!!document.querySelector(".rf-exec__actions .rf-btn--secondary")`);
  if (hasAction) {
    await evaluate(`document.querySelector(".rf-exec__actions .rf-btn--secondary")?.click()`);
    await waitForExpression(
      `Number(document.querySelector(".rf-exec__progress-copy strong")?.textContent) > ${before}`,
      5000,
    );
    // setStatus awaits IndexedDB before showing this toast.
    await waitFor(".rf-toast", 5000);
  }
  const after = Number(await evaluate(`document.querySelector(".rf-exec__progress-copy strong")?.textContent`));
  assert(after > before, `Execution did not advance: ${before} -> ${after}`);

  await reloadPage(".rf-exec__progress-copy strong");
  const restored = Number(await evaluate(`document.querySelector(".rf-exec__progress-copy strong")?.textContent`));
  assert(restored === after, `Execution state was not restored: ${after} -> ${restored}`);

  const scroll = await evaluate(`(() => {
    const el = document.querySelector(".rf-exec");
    if (!el) return null;
    const max = el.scrollHeight - el.clientHeight;
    const target = Math.min(220, max);
    el.scrollTop = target;
    return { target, max };
  })()`);
  assert(scroll && scroll.max > 80, `Execution page is too short for scroll test: ${JSON.stringify(scroll)}`);
  await sleep(350);
  await reloadPage(".rf-exec__progress-copy strong");
  await sleep(500);
  const restoredScroll = await evaluate(`document.querySelector(".rf-exec")?.scrollTop ?? 0`);
  assert(
    Math.abs(restoredScroll - scroll.target) < 16,
    `Execution scroll was not restored: ${scroll.target} -> ${restoredScroll}`,
  );
  console.log(`PASS execution + reload + scroll (${before} -> ${after}, ${Math.round(restoredScroll)}px)`);

  if (OFFLINE) {
    const swState = await evaluate(
      `(async () => {
        if (!("serviceWorker" in navigator)) return "unsupported";
        const registration = await navigator.serviceWorker.ready;
        return registration.active ? "active" : "inactive";
      })()`,
      true,
    );
    assert(swState === "active", `Service worker is ${swState}`);

    // A controlled reload lets every JS/CSS request warm the runtime cache.
    await navigate("/journeys", ".rf-trip-card", 15000);
    await sleep(1800);
    const controlled = await evaluate(`!!navigator.serviceWorker.controller`);
    assert(controlled, "Page is not controlled by the service worker");

    await send(
      "Network.emulateNetworkConditions",
      { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 },
      sessionId,
    );
    await navigate("/trip/trip-xian-3d/execute?day=1", ".rf-exec", 18000);
    const offlineTitle = await evaluate(`document.querySelector(".rf-exec-stop__name")?.textContent ?? ""`);
    assert(offlineTitle.length > 0, "Offline execution page did not render stops");
    await navigate("/journeys", ".rf-trip-card", 18000);
    console.log("PASS offline app shell + saved trip + execution page");
    await send(
      "Network.emulateNetworkConditions",
      { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 },
      sessionId,
    );
  }

  console.log("SMOKE_OK");
} catch (error) {
  failures += 1;
  console.error("SMOKE_FAILED:", error.message);
} finally {
  try {
    await send?.("Browser.close");
  } catch {
    /* browser may already be gone */
  }
  try {
    ws?.close();
  } catch {
    /* ignore */
  }
  chrome.kill();
  await sleep(300);
  await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
  process.exit(failures ? 1 : 0);
}
