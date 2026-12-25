// How long does a photographer with a slow phone wait for the sun times?
//
//   node bench/first-answer.mjs [--runs 5] [--cpu 6] [--json out.json] old=path/to/dist new=dist
//
// Scenarios (each run uses a new browser profile, and the builds alternate):
//   saved  A place is stored, no cached files.
//   first  First visit. The user taps "Use my current location" when it appears.
//   warm   The installed app opens again, with no network.
//   tap    Taps on new places after the app is idle, online and with no network.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { SLOW_4G, startSlowProxy } from './network.mjs';
import { cityObstructions, startServer } from './server.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const RUNS = Number(option('runs', 5));
const CPU = Number(option('cpu', 6));
const OUT = option('json', null);
const ONLY = option('only', 'saved,first,warm,tap').split(',');
// Default to SwiftShader software WebGL because headless Chromium's gl-egl
// path can stall requestAnimationFrame on MapLibre's WebGL2 context. Pass
// `--gl hardware` to test with host EGL.
const GL =
  option('gl', 'software') === 'hardware'
    ? ['--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist']
    : ['--use-gl=angle', '--enable-unsafe-swiftshader'];
const BUILDS = args.map((arg) => arg.split('='));
if (BUILDS.length === 0) throw new Error('Give one or more builds as name=path');

const PIN = { lat: 44.4064076, lng: 26.1096245 };
const DATE = '2026-06-20';
const PREFS = { pin: PIN, date: DATE, displayMode: 'card' };
const URL_ = 'https://solux.test/solux/';
const TMP = path.resolve('tmp/bench');
fs.mkdirSync(TMP, { recursive: true });

// Runs in the page before any app code. It records the first frame that shows a
// clock time for "Sunrise", and every long task.
function instrument() {
  const bench = (window.__bench = {
    longTasks: [],
    answer: null,
    adjusted: null,
    rows: null,
    inDom: null,
  });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) bench.longTasks.push([e.startTime, e.duration]);
  }).observe({ type: 'longtask', buffered: true });
  bench.read = () => {
    const label = [...document.querySelectorAll('[class*=label]')].find(
      (el) => el.textContent === 'Sunrise',
    );
    const info = label?.closest('[class*=root]');
    return info && /\d\d:\d\d/.test(label.parentElement.textContent) ? info : null;
  };
  // Code after a frame's rAF callback plus one task runs after that paint.
  const painted = (fn) =>
    requestAnimationFrame(() => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => fn(performance.now());
      channel.port2.postMessage(0);
    });
  bench.painted = painted;
  const check = () => {
    const info = bench.read();
    if (info && bench.rows === null) {
      bench.rows = info.innerText;
      bench.inDom = performance.now();
      painted((t) => (bench.answer = t));
    }
    if (info && bench.adjusted === null && info.textContent.includes('Adjusted for')) {
      bench.adjusted = 0;
      painted((t) => (bench.adjusted = t));
    }
  };
  new MutationObserver(check).observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
  });
}

async function open(build, { prefs, workers = false }) {
  const server = await startServer({
    dist: path.resolve(build),
    tmp: TMP,
    overpass: cityObstructions(PIN),
    overpassDelayMs: 1500,
  });
  const proxy = await startSlowProxy(server.port, SLOW_4G);
  const hosts = ['solux.test', 'tiles.openfreemap.org', 'overpass-api.de'];
  const rules = hosts.map((h) => `MAP ${h}:443 127.0.0.1:${proxy.port}`);
  const profile = fs.mkdtempSync(path.join(TMP, 'profile-'));
  const cert = new crypto.X509Certificate(fs.readFileSync(path.join(TMP, 'bench.crt')));
  const spki = crypto
    .createHash('sha256')
    .update(cert.publicKey.export({ type: 'spki', format: 'der' }))
    .digest('base64');
  const context = await chromium.launchPersistentContext(profile, {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    ignoreHTTPSErrors: true,
    timezoneId: 'Europe/Bucharest',
    permissions: ['geolocation'],
    geolocation: { latitude: PIN.lat, longitude: PIN.lng },
    serviceWorkers: workers ? 'allow' : 'block',
    args: [
      ...GL,
      '--ignore-certificate-errors',
      `--ignore-certificate-errors-spki-list=${spki}`,
      '--disable-features=OptimizationHints,MediaRouter,AutofillServerCommunication',
      '--disable-component-update',
      `--host-resolver-rules=${rules.join(',')},MAP * ~NOTFOUND`,
    ],
  });
  await context.addInitScript(instrument);
  if (prefs) {
    await context.addInitScript(
      (value) => {
        if (!localStorage.getItem('solux:prefs:v1')) {
          localStorage.setItem('solux:prefs:v1', JSON.stringify(value.prefs));
          for (const [k, v] of Object.entries(value.extra)) localStorage.setItem(k, v);
        }
      },
      { prefs, extra: globalThis.extraStorage ?? {} },
    );
  }
  const page = context.pages()[0] ?? (await context.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const throttle = async (rate) => {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  };
  return {
    server,
    proxy,
    context,
    page,
    errors,
    throttle,
    async close() {
      await context.close();
      await proxy.close();
      server.close();
      fs.rmSync(profile, { recursive: true, force: true });
    },
  };
}

const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 60_000, polling: 50 });

/** Bytes on the wire and requests that finished before `time` in the page. */
const loadedBefore = (page, time) =>
  page.evaluate((limit) => {
    const all = [
      ...performance.getEntriesByType('navigation'),
      ...performance.getEntriesByType('resource'),
    ].filter((e) => e.responseEnd > 0 && e.responseEnd <= limit);
    return {
      requests: all.length,
      gzip: all.reduce((sum, e) => sum + e.encodedBodySize, 0),
      code: all.reduce((sum, e) => sum + e.decodedBodySize, 0),
    };
  }, time);

/** Total time that the main thread was blocked for more than 50 ms per task. */
const blocking = (tasks, from, to) =>
  tasks.filter(([s]) => s >= from && s < to).reduce((sum, [, d]) => sum + d - 50, 0);

async function untilMapAnswers(page) {
  // Try one synthetic tap per 100 ms until the map gives a new place.
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const before = document.querySelector('[class*=coords]')?.textContent;
        const attempt = () => {
          const now = document.querySelector('[class*=coords]')?.textContent;
          if (now && now !== before) return window.__bench.painted(resolve);
          const canvas = document.querySelector('.maplibregl-canvas');
          for (const type of canvas ? ['mousedown', 'mouseup', 'click'] : []) {
            canvas.dispatchEvent(
              new MouseEvent(type, { bubbles: true, clientX: 150, clientY: 400, button: 0 }),
            );
          }
          setTimeout(attempt, 100);
        };
        attempt();
      }),
  );
}

const scenarios = {
  async saved(build) {
    const app = await open(build, { prefs: PREFS });
    try {
      await app.throttle(CPU);
      await app.page.goto(URL_, { waitUntil: 'commit' });
      await until(app.page, () => window.__bench.answer);
      const answer = await app.page.evaluate(() => window.__bench.answer);
      const before = await loadedBefore(app.page, answer);
      await until(app.page, () => window.__bench.adjusted);
      await app.page.waitForTimeout(1500);
      const { adjusted, longTasks, rows, inDom } = await app.page.evaluate(() => window.__bench);
      return {
        answer,
        inDom,
        ...before,
        adjusted,
        blockedBeforeAnswer: blocking(longTasks, 0, answer),
        blockedTotal: blocking(longTasks, 0, Infinity),
        longestTask: Math.max(0, ...longTasks.map(([, d]) => d)),
        text: rows,
        errors: app.errors,
      };
    } finally {
      await app.close();
    }
  },

  async first(build) {
    const app = await open(build, {});
    try {
      await app.throttle(CPU);
      await app.page.goto(URL_, { waitUntil: 'commit' });
      await app.page.evaluate(
        () =>
          new Promise((resolve) => {
            const timer = setInterval(() => {
              const button = document.querySelector('[aria-label="Use my current location"]');
              if (!button) return;
              clearInterval(timer);
              window.__bench.ready = performance.now();
              button.click();
              resolve();
            }, 10);
          }),
      );
      await until(app.page, () => window.__bench.answer);
      const { answer, ready, inDom } = await app.page.evaluate(() => window.__bench);
      const before = await loadedBefore(app.page, answer);
      const mapAnswers = await untilMapAnswers(app.page);
      return { usable: ready, answer, inDom, ...before, mapAnswers, errors: app.errors };
    } finally {
      await app.close();
    }
  },

  async warm(build) {
    const app = await open(build, { prefs: PREFS, workers: true });
    try {
      await app.page.goto(URL_, { waitUntil: 'commit' });
      await until(app.page, () => navigator.serviceWorker.controller !== null);
      await until(app.page, () => window.__bench.adjusted);
      await app.page.waitForTimeout(500);
      app.proxy.setOffline(true);
      await app.throttle(CPU);
      await app.page.goto(URL_, { waitUntil: 'commit' });
      await until(app.page, () => window.__bench.answer);
      const answer = await app.page.evaluate(() => window.__bench.answer);
      return { offlineAnswer: answer, errors: app.errors };
    } finally {
      await app.close();
    }
  },

  async tap(build) {
    const app = await open(build, { prefs: PREFS });
    try {
      await app.page.goto(URL_, { waitUntil: 'commit' });
      await until(app.page, () => window.__bench.adjusted);
      await app.page.waitForTimeout(2500);
      await app.throttle(CPU);
      const taps = async () => {
        const times = [];
        for (let i = 0; i < 8; i++) {
          times.push(
            await app.page.evaluate(
              (n) =>
                new Promise((resolve) => {
                  const coords = () => document.querySelector('[class*=coords]').textContent;
                  const old = coords();
                  const canvas = document.querySelector('.maplibregl-canvas');
                  const at = { bubbles: true, clientX: 120 + n * 15, clientY: 300 + n * 12 };
                  const start = performance.now();
                  const seen = new MutationObserver(() => {
                    if (coords() === old) return;
                    seen.disconnect();
                    window.__bench.painted((t) => resolve(t - start));
                  });
                  seen.observe(document, { subtree: true, childList: true, characterData: true });
                  for (const type of ['mousedown', 'mouseup', 'click']) {
                    canvas.dispatchEvent(new MouseEvent(type, at));
                  }
                }),
              i,
            ),
          );
          await app.page.waitForTimeout(1600);
        }
        return times;
      };
      const online = await taps();
      app.proxy.setOffline(true);
      const offline = await taps();
      return {
        tap: median(online),
        tapWorst: Math.max(...online),
        tapOffline: median(offline),
        tapOfflineWorst: Math.max(...offline),
        errors: app.errors,
      };
    } finally {
      await app.close();
    }
  },
};

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const results = {};
for (const scenario of ONLY) {
  for (let run = 0; run < RUNS; run++) {
    for (const [name, dist] of BUILDS) {
      const r = await scenarios[scenario](dist, name, run);
      if (r.errors.length) console.error(`${scenario} ${name}: page errors`, r.errors);
      ((results[scenario] ??= {})[name] ??= []).push(r);
    }
  }
  const table = {};
  for (const [name] of BUILDS) {
    const runs = results[scenario][name];
    for (const key of Object.keys(runs[0]).filter((k) => typeof runs[0][k] === 'number')) {
      const values = runs.map((r) => r[key]);
      (table[key] ??= {})[name] = Math.round(median(values));
      table[key][`${name} range`] =
        `${Math.round(Math.min(...values))}..${Math.round(Math.max(...values))}`;
    }
  }
  console.log(`\n${scenario} (median of ${RUNS}, ms or bytes)`);
  console.table(table);
}

const texts = new Set(Object.values(results.saved ?? {}).flatMap((r) => r.map((x) => x.text)));
if (texts.size > 1) {
  console.error('The first answer is not the same in all runs:', [...texts]);
  process.exitCode = 1;
}
if (OUT) fs.writeFileSync(OUT, JSON.stringify(results, null, 1));
