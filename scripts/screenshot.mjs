import { spawn } from 'node:child_process';
import { writeFile, rm, mkdir } from 'node:fs/promises';
import path from 'node:path';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const OUT = 'D:/RouteFlow/prototype';
const BASE = 'file:///D:/RouteFlow/prototype/index.html?clean=1';
const targets = [
  { name: 'home', hash: '#home' },
  { name: 'trip', hash: '#trip' },
  { name: 'travel', hash: '#travel' },
  { name: 'import', hash: '#import' },
  { name: 'trip2', hash: '#trip', query: '&day=1' },
  { name: 'trip3', hash: '#trip', query: '&day=2' }
];

const profile = 'C:/Users/41374/AppData/Local/Temp/rf-chrome-profile';
await rm(profile, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--no-first-run',
  '--allow-file-access-from-files',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  'about:blank'
], { stdio: 'ignore' });

let ws;
try {
  const version = await (async () => {
    for (let i = 0; i < 80; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
        if (res.ok) return await res.json();
      } catch { /* not ready */ }
      await new Promise(r => setTimeout(r, 200));
    }
    throw new Error('Chrome did not start');
  })();

  ws = new WebSocket(version.webSocketDebuggerUrl);
  const pending = new Map();
  const listeners = new Map();
  let seq = 0;

  ws.addEventListener('message', ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else if (msg.method) {
      (listeners.get(msg.method) || []).forEach(fn => fn(msg.params));
      listeners.delete(msg.method);
    }
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  function once(method) {
    return new Promise(resolve => {
      if (!listeners.has(method)) listeners.set(method, []);
      listeners.get(method).push(resolve);
    });
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
    screenWidth: 390,
    screenHeight: 844
  }, sessionId);

  for (const t of targets) {
    const loaded = Promise.race([once('Page.loadEventFired'), sleep(6000)]);
    await send('Page.navigate', { url: `${BASE}&s=${t.name}${t.query || ''}${t.hash}` }, sessionId);
    await loaded;
    await sleep(900);
    const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true }, sessionId);
    const file = path.join(OUT, `render-${t.name}.png`);
    await writeFile(file, Buffer.from(data, 'base64'));
    console.log('saved', file);
  }

  await send('Browser.close').catch(() => {});
} catch (err) {
  console.error('SCREENSHOT ERROR:', err);
  process.exitCode = 1;
} finally {
  if (ws) ws.close();
  chrome.kill();
  await new Promise(r => setTimeout(r, 600));
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  process.exit(process.exitCode || 0);
}
