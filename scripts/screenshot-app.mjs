import { spawn } from "node:child_process";
import { writeFile, rm, readFile, mkdir } from "node:fs/promises";
import path from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUT = "D:/RouteFlow/prototype/rf-shots";
const PROFILE = "C:/Users/41374/AppData/Local/Temp/rf-app-profile";
const IMPORT_SAMPLE = `# 西安三日游

目的地：西安
日期：2026-11-28

## Day 1 · 城墙以内
- 09:00 钟楼（游览 1 小时，必去）
- 步行 15 分钟到回民街
- 09:40 回民街（停留 60 分钟）
- 11:00 西安城墙永宁门（游览 90 分钟）

## Day 2 · 雁塔以南
1. 09:30 陕西历史博物馆
2. 11:30 大雁塔
3. 14:00 大唐芙蓉园
`;


const targets = [
  { name: "rf-explore", url: "http://127.0.0.1:5180/", wait: 9000 },
  { name: "rf-records", url: "http://127.0.0.1:5180/records", wait: 3500 },
  {
    name: "rf-record-sheet",
    url: "http://127.0.0.1:5180/records",
    wait: 3000,
    setup: "document.querySelector('.rf-travel-round')?.click()",
    afterWait: 900,
  },
  { name: "rf-profile", url: "http://127.0.0.1:5180/profile", wait: 3500 },
  { name: "rf-community", url: "http://127.0.0.1:5180/community", wait: 3500 },
  { name: "rf-home", url: "http://127.0.0.1:5180/journeys", wait: 5500 },
  {
    name: "rf-fab-press",
    url: "http://127.0.0.1:5180/journeys",
    wait: 5500,
    press: ".rf-fab",
    probeExpression: `(() => { const f=document.querySelector('.rf-fab'); return f ? { rect: f.getBoundingClientRect().toJSON(), position: getComputedStyle(f).position, classes: f.className } : null; })()`,
  },
  {
    name: "rf-home-tilt",
    url: "http://127.0.0.1:5180/journeys",
    wait: 5500,
    cardTilt: true,
  },
  {
    name: "rf-preview-past",
    url: "http://127.0.0.1:5180/journeys",
    wait: 5500,
    setup: `(() => {
      const request = indexedDB.open('routeflow');
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('trips', 'readwrite');
        const store = tx.objectStore('trips');
        const all = store.getAll();
        all.onsuccess = () => {
          const source = all.result[0];
          if (!source) return;
          const copy = JSON.parse(JSON.stringify(source));
          copy.id = 'trip-past';
          copy.title = '成都 · 周末';
          copy.updatedAt = '2026-01-01T00:00:00.000Z';
          copy.days = copy.days.map((day, i) => ({ ...day, id: 'past-day-' + i, stops: day.stops.map((stop, j) => ({ ...stop, id: 'past-stop-' + i + '-' + j, name: '成都地点 ' + (i * 5 + j + 1) })) }));
          store.put(copy);
          tx.oncomplete = () => location.reload();
        };
      };
    })()`,
    afterWait: 2600,
    actions: [".rf-row"],
    afterActionsWait: 700,
  },
  {
    name: "rf-fab-open",
    url: "http://127.0.0.1:5180/journeys",
    wait: 5500,
    setup: "document.querySelector('.rf-fab')?.click()",
    afterWait: 250,
    probeExpression: `(() => { const f=document.querySelector('.rf-fab'); const m=document.querySelector('.rf-morph-surface'); const s=document.querySelector('.rf-import'); return { fab: f?.getBoundingClientRect().toJSON() ?? null, fabStyle: f ? { left: getComputedStyle(f).left, right: getComputedStyle(f).right, transform: getComputedStyle(f).transform, position: getComputedStyle(f).position } : null, morph: !!m, sheet: s?.getBoundingClientRect().toJSON() ?? null }; })()`,
  },
  {
    name: "rf-fab-open-done",
    url: "http://127.0.0.1:5180/journeys",
    wait: 5500,
    setup: "document.querySelector('.rf-fab')?.click()",
    afterWait: 900,
    probeExpression: `(() => { const f=document.querySelector('.rf-fab'); return { fab: f?.getBoundingClientRect().toJSON() ?? null }; })()`,
  },
  {
    name: "rf-search-close",
    url: "http://127.0.0.1:5180/journeys",
    wait: 5500,
    setup: `(() => {
      document.querySelector('.rf-search__icon')?.click();
      setTimeout(() => {
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 200, clientY: 700 }));
      }, 520);
    })()`,
    afterWait: 680,
    probeExpression: `(() => { const g=document.querySelector('.rf-search__goo-float'); const r=document.querySelector('.rf-search'); return { goo: !!g, gooRect: g ? g.getBoundingClientRect().toJSON() : null, root: r ? r.className : null, shell: r?.querySelector('.rf-search__shell')?.getBoundingClientRect().toJSON() ?? null }; })()`,
  },
  {
    name: "rf-home-search",
    url: "http://127.0.0.1:5180/journeys",
    wait: 5500,
    setup: `(() => {
      document.querySelector('.rf-search__icon')?.click();
      setTimeout(() => {
        const input = document.querySelector('.rf-search__input');
        if (!input) return;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, '钟楼');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }, 300);
    })()`,
    afterWait: 800,
  },
  {
    name: "rf-morph-fab",
    url: "http://127.0.0.1:5180/journeys",
    wait: 5500,
    setup: "document.querySelector('.rf-fab')?.click()",
    afterWait: 230,
  },
  {
    name: "rf-morph-probe",
    url: "http://127.0.0.1:5180/journeys",
    wait: 5500,
    setup: "document.querySelector('.rf-fab')?.click()",
    afterWait: 20,
    probeExpression: `(() => { const s=document.querySelector('.rf-morph-surface'); const p=document.querySelector('.rf-import'); return s ? { surface: true, rect: s.getBoundingClientRect().toJSON(), opacity: getComputedStyle(s).opacity, panel: p ? getComputedStyle(p).opacity : null } : { surface: false, panel: p ? getComputedStyle(p).opacity : null }; })()`,
  },
  {
    name: "rf-morph-fab-done",
    url: "http://127.0.0.1:5180/journeys",
    wait: 5500,
    setup: "document.querySelector('.rf-fab')?.click()",
    afterWait: 900,
  },
  {
    name: "rf-nav-settings",
    url: "http://127.0.0.1:5180/journeys",
    wait: 5500,
    actions: [".rf-home__head .rf-icon-btn"],
    afterActionsWait: 1200,
  },
  { name: "rf-settings", url: "http://127.0.0.1:5180/settings", wait: 3000 },
  { name: "rf-settings-bottom", url: "http://127.0.0.1:5180/settings", wait: 3000, scroll: true },
  { name: "rf-import", url: "http://127.0.0.1:5180/import?mode=text", wait: 2500 },
  { name: "rf-import-file", url: "http://127.0.0.1:5180/import?mode=file", wait: 2500 },
  {
    name: "rf-import-file-filled",
    url: "http://127.0.0.1:5180/import?mode=file",
    wait: 2500,
    setup: `(() => {
      const input = document.querySelector('input[type="file"][accept*=".md"]');
      if (!input) return;
      const dt = new DataTransfer();
      dt.items.add(new File(["# 西安三日游
Day 1
09:00 钟楼"], "xian.md", { type: "text/markdown" }));
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    })()`,
    afterWait: 900,
  },
  { name: "rf-import-image", url: "http://127.0.0.1:5180/import?mode=image", wait: 2500 },
  {
    name: "rf-import-confirm",
    url: "http://127.0.0.1:5180/import?mode=text",
    wait: 2500,
    setup: `(() => {
      const textarea = document.querySelector('.rf-import__textarea');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      if (textarea) {
        setter.call(textarea, ${JSON.stringify(IMPORT_SAMPLE)});
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const city = document.querySelector('.rf-import__city input');
      const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      if (city) {
        inputSetter.call(city, '西安');
        city.dispatchEvent(new Event('input', { bubbles: true }));
      }
      setTimeout(() => document.querySelector('.rf-import__submit')?.click(), 500);
    })()`,
    afterWait: 12000,
  },
  {
    name: "rf-import-match",
    url: "http://127.0.0.1:5180/import/confirm",
    wait: 3000,
    afterWait: 12000,
    actions: [".rf-confirm-stop--ambiguous"],
  },
  {
    name: "rf-import-trip",
    url: "http://127.0.0.1:5180/import/confirm",
    wait: 3000,
    setup: "window.confirm = () => true;",
    afterWait: 12000,
    actions: [".rf-confirm__generate"],
    afterActionsWait: 10000,
  },
  { name: "rf-new", url: "http://127.0.0.1:5180/new", wait: 2500 },
  { name: "rf-trip", url: "http://127.0.0.1:5180/trip/trip-xian-3d", wait: 18000 },
  { name: "rf-execute", url: "http://127.0.0.1:5180/trip/trip-xian-3d/execute?day=1", wait: 4000 },
  {
    name: "rf-execute-done",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d/execute?day=3",
    wait: 4000,
    actions: [
      ".rf-exec__actions .rf-btn--secondary",
      ".rf-exec__actions .rf-btn--secondary",
    ],
    afterActionsWait: 1100,
  },
  {
    name: "rf-execute-mark",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d/execute?day=1",
    wait: 4000,
    actions: [".rf-exec__actions .rf-btn--secondary"],
    afterActionsWait: 900,
  },
  { name: "rf-icon-press", url: "http://127.0.0.1:5180/trip/trip-xian-3d", wait: 18000, press: ".rf-top .rf-icon-btn" },
  { name: "rf-press-start", url: "http://127.0.0.1:5180/trip/trip-xian-3d", wait: 18000, press: ".rf-sheet__actions .rf-btn--primary" },
  { name: "rf-press-delete", url: "http://127.0.0.1:5180/trip/trip-xian-3d/edit?day=1", wait: 3000, press: ".rf-edit__delete-day" },
  { name: "rf-press-settings", url: "http://127.0.0.1:5180/settings", wait: 3000, press: ".rf-settings__row--button" },
  { name: "rf-press-seg", url: "http://127.0.0.1:5180/settings", wait: 3000, press: ".rf-seg button" },
  { name: "rf-day-rail", url: "http://127.0.0.1:5180/trip/trip-xian-3d?day=3", wait: 18000 },
  { name: "rf-sheet-drag", url: "http://127.0.0.1:5180/trip/trip-xian-3d", wait: 18000, sheetDrag: true },
  { name: "rf-day-rail-many", url: "http://127.0.0.1:5180/trip/trip-xian-3d?day=1", wait: 18000, setup: "(() => { let count = 0; const add = () => { const button = document.querySelector('.rf-day-add'); if (!button || count >= 5) return; button.click(); count += 1; window.setTimeout(add, 650); }; window.setTimeout(add, 300); })()", afterWait: 5600 },
  {
    name: "rf-trip-menu",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d",
    wait: 18000,
    actions: [".rf-top > .rf-icon-btn:last-child"],
  },
  {
    name: "rf-morph-menu",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d",
    wait: 18000,
    setup: "document.querySelector('.rf-top > .rf-icon-btn:last-child')?.click()",
    afterWait: 230,
  },
  { name: "rf-trip-day3", url: "http://127.0.0.1:5180/trip/trip-xian-3d?day=3", wait: 18000 },
  {
    name: "rf-edit-day3",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d?day=3",
    wait: 18000,
    actions: [".rf-sheet__actions .rf-btn--secondary"],
    afterActionsWait: 2500,
  },
  {
    name: "rf-context-day",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d/edit?day=1",
    wait: 3000,
    holdSelector: ".rf-edit__days button.is-active",
  },
  {
    name: "rf-context-stop",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d/edit?day=1",
    wait: 3000,
    holdSelector: ".rf-edit-stop__main",
  },
  {
    name: "rf-trip-day3-back",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d?day=3",
    wait: 18000,
    actions: [
      ".rf-sheet__actions .rf-btn--secondary",
      ".rf-edit__head .rf-icon-btn",
    ],
    afterActionsWait: 5000,
  },
  {
    name: "rf-optimize",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d/optimize?day=1",
    wait: 3000,
  },
  {
    name: "rf-optimize-result",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d/optimize?day=1",
    wait: 3000,
    actions: [".rf-optimize__run"],
    afterActionsWait: 20000,
  },
  { name: "rf-edit", url: "http://127.0.0.1:5180/trip/trip-xian-3d/edit", wait: 3000 },
  {
    name: "rf-edit-dragged",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d/edit",
    wait: 3000,
    drag: true,
  },
  {
    name: "rf-edit-dragging",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d/edit",
    wait: 3000,
    dragHold: true,
  },
  {
    name: "rf-edit-editor",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d/edit",
    wait: 3000,
    actions: [".rf-edit-stop__main"],
  },
  {
    name: "rf-replace-place",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d/edit",
    wait: 3000,
    actions: [".rf-edit-stop__main", ".rf-editor__replace"],
  },
];

const darkTargets = [
  { name: "rf-home-dark", url: "http://127.0.0.1:5180/journeys", wait: 5500 },
  { name: "rf-settings-dark", url: "http://127.0.0.1:5180/settings", wait: 3000 },
  { name: "rf-trip-dark", url: "http://127.0.0.1:5180/trip/trip-xian-3d", wait: 18000 },
  { name: "rf-execute-dark", url: "http://127.0.0.1:5180/trip/trip-xian-3d/execute?day=1", wait: 4000 },
  { name: "rf-day7-dark", url: "http://127.0.0.1:5180/trip/trip-xian-3d?day=1", wait: 18000, setup: "(() => { let count = 0; const add = () => { const button = document.querySelector('.rf-day-add'); if (!button || count >= 4) return; button.click(); count += 1; window.setTimeout(add, 650); }; window.setTimeout(add, 300); })()", afterWait: 5200 },
  { name: "rf-edit-day7-dark", url: "http://127.0.0.1:5180/trip/trip-xian-3d/edit?day=7", wait: 3500 },
  { name: "rf-day-rail-dark", url: "http://127.0.0.1:5180/trip/trip-xian-3d?day=3", wait: 18000 },
  { name: "rf-day-rail-many-dark", url: "http://127.0.0.1:5180/trip/trip-xian-3d?day=1", wait: 18000, setup: "(() => { let count = 0; const add = () => { const button = document.querySelector('.rf-day-add'); if (!button || count >= 5) return; button.click(); count += 1; window.setTimeout(add, 650); }; window.setTimeout(add, 300); })()", afterWait: 5600 },
  { name: "rf-edit-day1-dark", url: "http://127.0.0.1:5180/trip/trip-xian-3d/edit?day=1", wait: 3500 },
];

const enTargets = [
  { name: "rf-home-en", url: "http://127.0.0.1:5180/journeys", wait: 5500 },
  { name: "rf-settings-en", url: "http://127.0.0.1:5180/settings", wait: 3000 },
  { name: "rf-new-en", url: "http://127.0.0.1:5180/new", wait: 2500 },
  { name: "rf-trip-en", url: "http://127.0.0.1:5180/trip/trip-xian-3d", wait: 18000 },
];

const only = process.env.RF_ONLY?.split(",").filter(Boolean);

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
    "--allow-file-access-from-files",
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

  const ws = new WebSocket(version.webSocketDebuggerUrl);
  const pending = new Map();
  const listeners = new Map();
  let seq = 0;

  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    } else if (message.method) {
      (listeners.get(message.method) || []).forEach((fn) => fn(message.params));
      listeners.delete(message.method);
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
  const once = (method) =>
    new Promise((resolve) => {
      if (!listeners.has(method)) listeners.set(method, []);
      listeners.get(method).push(resolve);
    });

  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Page.enable", {}, sessionId);
  await send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
    screenWidth: 390,
    screenHeight: 844,
  }, sessionId);

  const capture = async (target) => {
    if (only && !only.includes(target.name)) return;
    const loaded = Promise.race([once("Page.loadEventFired"), sleep(6000)]);
    await send("Page.navigate", { url: target.url }, sessionId);
    await loaded;
    await sleep(target.wait);
    if (target.scroll) {
      await send("Runtime.enable", {}, sessionId);
      await send(
        "Runtime.evaluate",
        {
          expression:
            "(() => { const el = document.querySelector('.rf-settings'); if (el) el.scrollTop = el.scrollHeight; })()",
        },
        sessionId,
      );
      await sleep(800);
    }
    if (target.setup) {
      await send("Runtime.enable", {}, sessionId);
      await send("Runtime.evaluate", { expression: target.setup }, sessionId);
    }
    if (target.afterWait) {
      await sleep(target.afterWait);
    }
    if (target.actions) {
      await send("Runtime.enable", {}, sessionId);
      for (const selector of target.actions) {
        await send(
          "Runtime.evaluate",
          {
            expression: `document.querySelector(${JSON.stringify(selector)})?.click()`,
          },
          sessionId,
        );
        await sleep(900);
      }
    }
    if (target.afterActionsWait) {
      await sleep(target.afterActionsWait);
    }
    if (target.sheetDrag) {
      await send("Runtime.enable", {}, sessionId);
      const before = await send(
        "Runtime.evaluate",
        {
          returnByValue: true,
          expression: `(() => {
            const header = document.querySelector('.rf-sheet__header')?.getBoundingClientRect();
            const sheet = document.querySelector('.rf-sheet')?.getBoundingClientRect();
            return header && sheet ? { x: header.x + header.width / 2, y: header.y + header.height / 2, h: sheet.height } : null;
          })()`,
        },
        sessionId,
      );
      const point = before.result?.value;
      if (point) {
        await send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 }, sessionId);
        for (let step = 1; step <= 6; step += 1) {
          await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y - (160 * step) / 6, button: "left", buttons: 1 }, sessionId);
          await sleep(80);
        }
        await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y - 160, button: "left", clickCount: 1 }, sessionId);
        await sleep(800);
        const after = await send(
          "Runtime.evaluate",
          { returnByValue: true, expression: `document.querySelector('.rf-sheet')?.getBoundingClientRect().height` },
          sessionId,
        );
        console.log("sheet height", point.h, "->", after.result?.value);
      }
    }
    if (target.drag || target.dragHold) {
      await send("Runtime.enable", {}, sessionId);
      const evaluation = await send(
        "Runtime.evaluate",
        {
          returnByValue: true,
          expression: `(() => {
            const handles = document.querySelectorAll('.rf-edit-stop__handle');
            const rows = document.querySelectorAll('.rf-edit-stop');
            if (!handles.length || rows.length < 3) return null;
            const from = handles[0].getBoundingClientRect();
            const to = rows[2].getBoundingClientRect();
            return {
              x: from.x + from.width / 2,
              y: from.y + from.height / 2,
              tx: to.x + to.width / 2,
              ty: to.y + to.height / 2,
            };
          })()`,
        },
        sessionId,
      );
      const point = evaluation.result?.value;
      if (point) {
        await send(
          "Input.dispatchMouseEvent",
          { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 },
          sessionId,
        );
        for (let step = 1; step <= 6; step += 1) {
          await send(
            "Input.dispatchMouseEvent",
            {
              type: "mouseMoved",
              x: point.x + ((point.tx - point.x) * step) / 6,
              y: point.y + ((point.ty - point.y) * step) / 6,
              button: "left",
              buttons: 1,
            },
            sessionId,
          );
          await sleep(110);
        }
        if (!target.dragHold) {
          await send(
            "Input.dispatchMouseEvent",
            { type: "mouseReleased", x: point.tx, y: point.ty, button: "left", clickCount: 1 },
            sessionId,
          );
          await sleep(1400);
          const order = await send(
            "Runtime.evaluate",
            {
              returnByValue: true,
              expression:
                "Array.from(document.querySelectorAll('.rf-edit-stop__name')).map((element) => element.textContent)",
            },
            sessionId,
          );
          console.log("drag order", order.result?.value);
        }
      }
    }
    if (target.press) {
      await send("Runtime.enable", {}, sessionId);
      const evaluation = await send(
        "Runtime.evaluate",
        {
          returnByValue: true,
          expression: `(() => {
            const element = document.querySelector(${JSON.stringify(target.press)});
            if (!element) return null;
            const rect = element.getBoundingClientRect();
            return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
          })()`,
        },
        sessionId,
      );
      const point = evaluation.result?.value;
      if (point) {
        await send(
          "Input.dispatchMouseEvent",
          { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 },
          sessionId,
        );
        await sleep(150);
      }
    }
    if (target.probeExpression) {
      await send("Runtime.enable", {}, sessionId);
      const result = await send(
        "Runtime.evaluate",
        { returnByValue: true, expression: target.probeExpression },
        sessionId,
      );
      console.log("probe", JSON.stringify(result.result?.value));
    }
    if (target.holdSelector) {
      await send("Runtime.enable", {}, sessionId);
      const evaluation = await send(
        "Runtime.evaluate",
        {
          returnByValue: true,
          expression: `(() => {
            const el = document.querySelector(${JSON.stringify(target.holdSelector)});
            if (!el) return null;
            const rect = el.getBoundingClientRect();
            return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
          })()`,
        },
        sessionId,
      );
      const point = evaluation.result?.value;
      if (point) {
        await send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 }, sessionId);
        await sleep(560);
      }
    }
    if (target.cardTilt) {
      await send("Runtime.enable", {}, sessionId);
      const evaluation = await send(
        "Runtime.evaluate",
        {
          returnByValue: true,
          expression: `(() => {
            const el = document.querySelector('.rf-trip-card');
            if (!el) return null;
            const rect = el.getBoundingClientRect();
            return { x: rect.x + rect.width * 0.76, y: rect.y + rect.height * 0.28 };
          })()`,
        },
        sessionId,
      );
      const point = evaluation.result?.value;
      if (point) {
        await send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 }, sessionId);
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x + 64, y: point.y + 26, button: "left", buttons: 1 }, sessionId);
        await sleep(180);
        const probe = await send(
          "Runtime.evaluate",
          {
            returnByValue: true,
            expression: "(() => { const el = document.querySelector('.rf-trip-card'); return el ? { transform: getComputedStyle(el).transform, glow: getComputedStyle(el).getPropertyValue('--card-glow-opacity') } : null; })()",
          },
          sessionId,
        );
        console.log("card tilt", JSON.stringify(probe.result?.value));
      }
    }
    const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
    const file = path.join(OUT, `${target.name}.png`);
    await writeFile(file, Buffer.from(data, "base64"));
    console.log("saved", file);
  };

  await send(
    "Page.addScriptToEvaluateOnNewDocument",
    {
      source: `try { localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "light", language: "zh", mapStyle: "whitesmoke", reduceMotion: false, defaultTransport: "walking", showStats: true }, version: 0 })); } catch (error) {}`,
    },
    sessionId,
  );

  for (const target of targets) {
    await capture(target);
  }

  await send(
    "Page.addScriptToEvaluateOnNewDocument",
    {
      source: `try { localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "dark", language: "zh", mapStyle: "whitesmoke", reduceMotion: false, defaultTransport: "walking", showStats: true }, version: 0 })); } catch (error) {}`,
    },
    sessionId,
  );

  for (const target of darkTargets) {
    await capture(target);
  }

  await send(
    "Page.addScriptToEvaluateOnNewDocument",
    {
      source: `try { localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "light", language: "en", mapStyle: "whitesmoke", reduceMotion: false, defaultTransport: "walking", showStats: true }, version: 0 })); } catch (error) {}`,
    },
    sessionId,
  );

  for (const target of enTargets) {
    await capture(target);
  }

  await send(
    "Page.addScriptToEvaluateOnNewDocument",
    {
      source: `try { localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "light", language: "zh", mapStyle: "light", reduceMotion: false, defaultTransport: "walking", showStats: true }, version: 0 })); } catch (error) {}`,
    },
    sessionId,
  );

  await capture({
    name: "rf-trip-silver",
    url: "http://127.0.0.1:5180/trip/trip-xian-3d",
    wait: 18000,
  });

  await send("Browser.close").catch(() => {});
} finally {
  chrome.kill();
  await sleep(600);
  await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
  process.exit(0);
}
