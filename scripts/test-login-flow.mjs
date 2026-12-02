import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUT = "D:/RouteFlow/prototype/rf-shots";
const PROFILE = "C:/Users/41374/AppData/Local/Temp/rf-login-test-profile";
const URL = process.env.RF_URL || "http://127.0.0.1:5190/";
const username = `rfcheck${Date.now().toString().slice(-8)}`;
const password = "routeflow-test-123";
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
  const evaluate = async (expression) => {
    const result = await send(
      "Runtime.evaluate",
      { returnByValue: true, awaitPromise: true, expression },
      sessionId,
    );
    return result.result?.value;
  };
  const shot = async (name) => {
    const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
    const file = path.join(OUT, `${name}.png`);
    await writeFile(file, Buffer.from(data, "base64"));
    console.log("saved", file);
  };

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
      source: `try { localStorage.setItem("routeflow:settings", JSON.stringify({ state: { theme: "light", language: "zh", mapStyle: "normal", reduceMotion: false, defaultTransport: "walking", showStats: true }, version: 0 })); } catch (error) {}`,
    },
    sessionId,
  );
  await send("Page.navigate", { url: URL }, sessionId);
  await sleep(5200);

  console.log("login visible", await evaluate(`Boolean(document.querySelector('.rf-login'))`));
  console.log(
    "providers",
    await evaluate(`Array.from(document.querySelectorAll('.rf-login__provider')).map((b) => b.getAttribute('aria-label'))`),
  );

  await evaluate(`document.querySelectorAll('.rf-login__assist button')[1]?.click()`);
  await sleep(450);
  console.log(
    "notice in",
    await evaluate(`(() => { const el = document.querySelector('.rf-login__notice'); const s = getComputedStyle(el); return { text: el.textContent, opacity: s.opacity, classes: el.className }; })()`),
  );
  await shot("login-notice-in");
  await sleep(3600);
  console.log(
    "notice out",
    await evaluate(`(() => { const el = document.querySelector('.rf-login__notice'); const s = getComputedStyle(el); return { text: el.textContent, opacity: s.opacity, classes: el.className }; })()`),
  );
  await shot("login-notice-out");

  await evaluate(`document.querySelector('.rf-login__provider')?.click()`);
  await sleep(400);
  console.log(
    "provider notice",
    await evaluate(`(() => { const el = document.querySelector('.rf-login__notice'); return { text: el.textContent, opacity: getComputedStyle(el).opacity }; })()`),
  );

  await evaluate(`document.querySelectorAll('.rf-login__assist button')[0]?.click()`);
  await sleep(1100);
  await evaluate(`(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const username = document.querySelector('input[name="username"]');
    const display = document.querySelector('input[name="displayName"]');
    const password = document.querySelector('input[name="password"]');
    set.call(username, ${JSON.stringify(username)});
    username.dispatchEvent(new Event('input', { bubbles: true }));
    set.call(display, '检查旅行者');
    display.dispatchEvent(new Event('input', { bubbles: true }));
    set.call(password, ${JSON.stringify(password)});
    password.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('.rf-login__form')?.requestSubmit();
  })()`);
  await sleep(4200);
  console.log(
    "after register",
    await evaluate(`(() => ({
      path: location.pathname,
      app: Boolean(document.querySelector('.rf-explore-app')),
      login: Boolean(document.querySelector('.rf-login')),
      token: (localStorage.getItem('routeflow:account-token') || '').length,
      account: localStorage.getItem('routeflow:account'),
    }))()`),
  );
  await shot("login-after-register");
  console.log(
    "typography",
    await evaluate(`(() => {
      const pick = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const style = getComputedStyle(element);
        return { font: style.fontFamily, weight: style.fontWeight };
      };
      const root = getComputedStyle(document.documentElement);
      return {
        wordmark: pick('.rf-explore__wordmark'),
        caption: pick('.rf-explore__caption'),
        tab: pick('.rf-tabbar__item'),
        input: pick('.rf-explore__search input'),
        body: pick('body'),
        displayVar: root.getPropertyValue('--font-display').trim(),
        uiVar: root.getPropertyValue('--font-ui').trim(),
        wenkaiReady: document.fonts.check('16px "LXGW WenKai Screen"'),
        fonts: Array.from(document.fonts).filter((face) => face.status === 'loaded').slice(0, 5).map((face) => face.family),
      };
    })()`),
  );

  await evaluate(`(() => {
    window.__rfVt = 0;
    const base = document.startViewTransition?.bind(document);
    if (base) {
      document.startViewTransition = (callback) => {
        window.__rfVt += 1;
        return base(callback);
      };
    }
  })()`);
  await evaluate(`Array.from(document.querySelectorAll('.rf-tabbar__item')).find((item) => item.textContent.includes('旅程'))?.click()`);
  await sleep(140);
  console.log(
    "tab view transition",
    await evaluate(`({
      count: window.__rfVt,
      path: location.pathname,
      animations: document.getAnimations().map((animation) => animation.animationName).filter(Boolean),
    })`),
  );
  await shot("motion-tab-transition");
  console.log(
    "tab geometry",
    await evaluate(`(() => {
      const rect = (element) => element ? element.getBoundingClientRect().toJSON() : null;
      const nav = document.querySelector('.rf-tabbar');
      const active = document.querySelector('.rf-tabbar__item.is-active');
      const pill = document.querySelector('.rf-tabbar__pill');
      const navRect = rect(nav);
      const activeRect = rect(active);
      const probes = navRect && activeRect ? [
        document.elementsFromPoint(activeRect.x + activeRect.width / 2, navRect.bottom - 3).slice(0, 6).map((element) => ({ tag: element.tagName, cls: element.className?.baseVal ?? element.className })),
        document.elementsFromPoint(activeRect.x + activeRect.width / 2, navRect.bottom + 6).slice(0, 6).map((element) => ({ tag: element.tagName, cls: element.className?.baseVal ?? element.className })),
      ] : [];
      return {
        nav: navRect, active: activeRect, pill: rect(pill),
        activeTransform: active ? getComputedStyle(active).transform : null,
        pillStyle: pill ? { transform: getComputedStyle(pill).transform, top: getComputedStyle(pill).top, bottom: getComputedStyle(pill).bottom, background: getComputedStyle(pill).backgroundColor } : null,
        probes,
      };
    })()`),
  );
  console.log(
    "blob probe",
    JSON.stringify(await evaluate(`(() => {
      const nav = document.querySelector('.rf-tabbar').getBoundingClientRect();
      const active = document.querySelector('.rf-tabbar__item.is-active').getBoundingClientRect();
      const x = active.x + active.width / 2;
      const describe = (element) => ({
        tag: element.tagName,
        cls: element.className?.baseVal ?? element.className,
        rect: element.getBoundingClientRect().toJSON(),
      });
      return [nav.bottom - 6, nav.bottom + 2, nav.bottom + 10, active.bottom + 8].map((y) => ({
        y,
        elements: document.elementsFromPoint(x, y).slice(0, 8).map(describe),
      }));
    })()`)),
  );
  console.log(
    "fixed near bottom",
    JSON.stringify(await evaluate(`Array.from(document.querySelectorAll('body *')).map((element) => {
      const style = getComputedStyle(element);
      if (style.position !== 'fixed' && style.position !== 'absolute') return null;
      const rect = element.getBoundingClientRect();
      if (rect.bottom < innerHeight - 140 || rect.width < 50 || rect.height < 20) return null;
      return { tag: element.tagName, cls: element.className?.baseVal ?? element.className, rect: rect.toJSON(), z: style.zIndex };
    }).filter(Boolean)`)),
  );
  await sleep(700);

  await evaluate(`Array.from(document.querySelectorAll('.rf-tabbar__item')).find((item) => item.textContent.includes('我的'))?.click()`);
  await sleep(700);
  await evaluate(`document.querySelector('.rf-profile__identity')?.click()`);
  await sleep(520);
  console.log(
    "auth sheet open",
    await evaluate(`(() => { const el = document.querySelector('.rf-auth'); return { present: Boolean(el), closing: el?.classList.contains('is-closing') ?? null }; })()`),
  );
  await shot("motion-auth-sheet-open");
  await evaluate(`document.querySelector('.rf-auth__scrim')?.click()`);
  await sleep(120);
  console.log(
    "auth sheet closing",
    await evaluate(`(() => { const el = document.querySelector('.rf-auth'); return { present: Boolean(el), closing: el?.classList.contains('is-closing') ?? null }; })()`),
  );
  await sleep(420);
  console.log(
    "auth sheet closed",
    await evaluate(`Boolean(document.querySelector('.rf-auth'))`),
  );

  console.log("test username", username);
} finally {
  chrome.kill();
  await sleep(500);
  await rm(PROFILE, { recursive: true, force: true }).catch(() => {});
  process.exit(0);
}
