#!/usr/bin/env node
'use strict';

// Exercise the real read API, accelerated ticks, and periodic snapshot writes
// on an isolated loopback listener. The viewer runs in a separate process.
const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setImmediate: yieldToRequests, setTimeout: delay } = require('node:timers/promises');
const { wrap } = require('../src/utils/wrap');

const round = value => Math.round(value * 100) / 100;
function p95(samples) {
  const values = [...samples].sort((a, b) => a - b);
  return values.length ? round(values[Math.ceil(values.length * 0.95) - 1]) : null;
}

async function serve(season, input) {
  const paced = season === 'paced';
  const days = Number(input);
  assert.ok((paced && input) || (['summer', 'winter'].includes(season)
    && Number.isSafeInteger(days) && days > 0 && days <= 60),
    'Usage: viewer-capacity-baseline.js summer|winter <days> or paced <snapshot.json>');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viewer-capacity-'));
  Object.assign(process.env, {
    NODE_ENV: 'production', SNAPSHOT_DIR: dir, SNAPSHOT_INTERVAL_TICKS: '6',
    SIM_TICK_MS: '20000', SIM_TICKS_PER_DAY: '360',
    WORLD_SEED: '20260420', WORLD_WIDTH: '5120', WORLD_HEIGHT: '5120', AGENT_COUNT: '60',
  });
  const { getWorld } = require('../src/world/world');
  const { createApp } = require('../src/app');
  const log = console.log;
  console.log = message => {
    if (!String(message).startsWith('[simulation]') && !String(message).includes(' GET /api/')
      && !String(message).includes(' POST /api/')) log(message);
  };

  let child;
  let server;
  try {
    if (paced) fs.copyFileSync(input, path.join(dir, 'world.json'));
    const world = getWorld();
    world.stop();
    const { ticksPerDay, tickMs } = world.config.simulation;
    if (!paced) {
      const startDay = season === 'summer' ? 60 : 180;
      world.simulation.restore({ ...world.simulation.snapshot(), tickCount: startDay * ticksPerDay });
    }
    const startDay = world.simulation.getStatus().tickCount / ticksPerDay;
    world.saveSnapshot();
    server = createApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    child = fork(__filename, ['viewer', String(server.address().port)], { env: { PATH: process.env.PATH } });
    const childExit = once(child, 'exit');
    const [ready] = await Promise.race([
      once(child, 'message'),
      childExit.then(([code]) => { throw new Error(`Viewer exited before startup (${code})`); }),
    ]);
    assert.equal(ready, 'ready');

    const ticks = [];
    const daily = [];
    const ticksToRun = paced ? 5 : days * ticksPerDay;
    for (let elapsed = 1; elapsed <= ticksToRun; elapsed++) {
      if (paced) await delay(tickMs);
      const t0 = performance.now();
      world.simulation.tick();
      ticks.push(performance.now() - t0);
      if (elapsed % ticksPerDay === 0 || elapsed === ticksToRun) {
        const { tickCount, agentCount, birthCount, deathCount } = world.simulation.getStatus();
        const primaryBytes = fs.statSync(path.join(dir, 'world.json')).size;
        const backupBytes = fs.statSync(path.join(dir, 'world.json.bak')).size;
        daily.push({ day: tickCount / ticksPerDay, agentCount, birthCount, deathCount,
          primaryBytes, backupBytes, highWaterRssBytes: process.resourceUsage().maxRSS * 1024 });
      }
      await yieldToRequests();
    }
    const viewerResult = once(child, 'message');
    child.send('finish');
    const [viewer] = await Promise.race([
      viewerResult,
      childExit.then(([code]) => { throw new Error(`Viewer exited before reporting (${code})`); }),
    ]);
    assert.equal(viewer.failures.length, 0, JSON.stringify(viewer.failures));
    const causes = {};
    for (const { cause } of world.deaths.getAll()) causes[cause] = (causes[cause] || 0) + 1;
    return { season, startDay, ticksRun: ticks.length, tickP95Ms: p95(ticks), deathsByCause: causes,
      highWaterRssBytes: process.resourceUsage().maxRSS * 1024, viewer, daily };
  } finally {
    if (child?.connected) child.disconnect();
    server?.closeAllConnections();
    if (server) await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
    console.log = log;
  }
}

async function runViewer(port) {
  process.once('disconnect', () => process.exit());
  const base = `http://127.0.0.1:${port}/api`;
  const requests = {};
  const failures = [];
  const inFlight = new Set();
  async function get(route, query = '', payload, metricKey = route) {
    const started = performance.now();
    const metric = requests[metricKey] ??= { timings: [], decodedBytes: 0, missing: 0 };
    try {
      const response = await fetch(base + route + query, {
        ...(payload && { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload) }),
        signal: AbortSignal.timeout(15000),
      });
      const body = await response.text();
      if (metricKey === '/agents/:id' && response.status === 404) {
        metric.missing++;
        return null;
      }
      assert.ok(response.ok, `HTTP ${response.status}`);
      const json = JSON.parse(body);
      metric.decodedBytes += Buffer.byteLength(body);
      return json;
    } catch (error) {
      if (failures.length < 20) failures.push({ route, message: error.message, cause: error.cause?.code });
      return null;
    } finally {
      metric.timings.push(performance.now() - started);
    }
  }

  const meta = await get('/world/meta');
  assert.equal(meta.width, 5120);
  const clients = [
    { x: 48, y: 48, w: 384, h: 320, moveCost: true },
    { x: 2576, y: 2576, w: 192, h: 256, moveCost: false },
  ];
  const types = 'agent,tree,rock,food,water_source,rest_spot';
  const query = client => `?x=${client.x - client.w / 2}&y=${client.y - client.h / 2}&w=${client.w}&h=${client.h}&types=${types}`;
  function chunks(client) {
    const cx = Math.floor(client.x / meta.chunkSize);
    const cy = Math.floor(client.y / meta.chunkSize);
    const layers = ['height', 'groundType', 'waterDepth'];
    if (client.moveCost) layers.push('moveCost');
    const offsets = client.moveCost ? [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1]] : [[0, 0], [-1, 0], [0, -1], [1, 0]];
    const cells = offsets.map(([x, y]) => ({ cx: cx + x, cy: cy + y }));
    return get('/world/chunks', '', { chunks: cells, layers });
  }

  const agents = await get('/agents');
  let selected = agents?.agents[0]?.id;
  await Promise.all([...clients.map(chunks), ...clients.map(client => get('/entities/in-view', query(client))),
    get('/health'), get('/world/statistics'), get('/object-definitions')]);

  function every(ms, run) {
    let pending;
    const interval = setInterval(() => {
      if (pending) return;
      pending = run();
      inFlight.add(pending);
      const current = pending;
      void current.finally(() => { inFlight.delete(current); pending = undefined; });
    }, ms);
    return interval;
  }

  const timers = [
    every(5000, () => Promise.all(clients.map(client => get('/entities/in-view', query(client))))),
    every(5000, () => get('/simulation/status')),
    every(20000, () => get('/simulation/status')),
    every(3000, async () => {
      if (!selected) selected = (await get('/agents'))?.agents[0]?.id;
      if (selected && !await get(`/agents/${encodeURIComponent(selected)}`, '', undefined, '/agents/:id')) {
        selected = undefined;
      }
    }),
    every(60000, () => {
      for (const client of clients) client.x = wrap(client.x + client.w / 2, meta.width);
      return Promise.all(clients.map(chunks));
    }),
  ];

  process.send('ready');
  await once(process, 'message');
  timers.forEach(clearInterval);
  await Promise.all(inFlight);
  process.send({ byRoute: Object.fromEntries(Object.entries(requests).map(([name, metric]) =>
    [name, { requests: metric.timings.length, p95Ms: p95(metric.timings), decodedBytes: metric.decodedBytes,
      missing: metric.missing }])), failures });
}

const [mode, input] = process.argv.slice(2);
const work = mode === 'viewer' ? runViewer(Number(input)) : serve(mode, input).then(result => console.log(JSON.stringify(result)));
work.catch(error => { console.error(error); process.exitCode = 1; });
