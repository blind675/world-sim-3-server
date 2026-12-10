#!/usr/bin/env node
'use strict';

// Offline comparisons use scratch snapshots and never start the HTTP server.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { buildConfig } = require('../src/config/worldConfig');
const { createWorld } = require('../src/world/world');
const { createTerrain } = require('../src/world/terrain');
const { isCellPathable } = require('../src/world/agents');
const { temperatureAt, weatherAt } = require('../src/world/climate');
const { humidityAt } = require('../src/world/humidity');
const { effectiveVisionRange } = require('../src/world/rhythm');
const { createSnapshotStore } = require('../src/world/snapshot');
const { wrap, wrappedDistance } = require('../src/utils/wrap');
const { createFoodDiagnostics } = require('./food-diagnostics');

const SEEDS = [20260420, 20260421, 20260422];
const FOOD = new Set(['food']);
const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const round = value => +value.toFixed(2);
const average = (sum, samples) => samples ? round(sum / samples) : null;

function percentiles(data, quantiles) {
  const values = [...data].sort((a, b) => a - b);
  return quantiles.map(q => values.length ? round(values[Math.ceil(q * values.length) - 1]) : null);
}

function survey() {
  const base = buildConfig();
  const results = [];
  for (const seed of SEEDS) {
    const config = { ...base, seed };
    const terrain = createTerrain(config);
    const day = config.simulation.ticksPerDay;
    const { seaLevel } = config.terrain;
    const groups = { nearWater: [], inland: [] };
    for (let y = 16; y < config.height; y += 64) {
      for (let x = 16; x < config.width; x += 64) {
        const height = terrain.heightAt(x, y);
        if (height < seaLevel) continue;
        const near = [8, 24].some(d =>
          [[x + d, y], [x - d, y], [x, y + d], [x, y - d]].some(([sx, sy]) =>
            terrain.heightAt(wrap(sx, config.width), wrap(sy, config.height)) < seaLevel));
        if (near) groups.nearWater.push({ x, y, height, waterDepth: 0 });
        else if (height >= seaLevel + 2) groups.inland.push({ x, y, height, waterDepth: 0 });
      }
    }
    for (const [seasonIndex, season] of SEASONS.entries()) {
      const tick = (seasonIndex * 60 + 30) * day + Math.floor(day / 2);
      const entry = { seed, season, weather: weatherAt(config, tick).type };
      for (const [group, sites] of Object.entries(groups)) {
        const readings = sites.map(site => humidityAt(config, terrain, site.x, site.y, tick, site));
        entry[group] = { samples: sites.length,
          airP10P50P90: percentiles(readings.map(r => r.airHumidityPct), [.1, .5, .9]),
          soilP10P50P90: percentiles(readings.map(r => r.soilMoisturePct), [.1, .5, .9]) };
      }
      results.push(entry);
    }
  }
  return { size: [base.width, base.height], results };
}

function weatherWindow(config, scenario, days) {
  const ticks = config.simulation.ticksPerDay;
  const forecast = startDay => {
    const counts = { clear: 0, rain: 0, heatwave: 0, cold_front: 0 };
    for (let d = startDay; d < startDay + days; d++) counts[weatherAt(config, d * ticks).type]++;
    return counts;
  };
  if (!['wet', 'drought'].includes(scenario)) {
    const startDay = scenario === 'winter' ? 180 : 0;
    return { startDay, weatherDays: forecast(startDay) };
  }
  // Choose rain extremes in the first year using weather alone. Heat breaks
  // drought ties so the dry case also exercises evaporation.
  const windows = [];
  for (let startDay = 14; startDay <= 240 - days; startDay++) {
    windows.push({ startDay, weatherDays: forecast(startDay) });
  }
  windows.sort((a, b) => scenario === 'wet'
    ? b.weatherDays.rain - a.weatherDays.rain
    : a.weatherDays.rain - b.weatherDays.rain || b.weatherDays.heatwave - a.weatherDays.heatwave);
  return windows[0];
}

function placeFounders(world, band) {
  if (band === 'natural') return;
  const { config, terrain, agents } = world;
  const centerY = band === 'polar' ? 0 : config.height / 2;
  const founders = agents.listAll().map(agent => ({ ...agent }));
  const used = new Set();
  for (const agent of founders) {
    let found = false;
    for (let dx = 0; dx < config.width && !found; dx++) {
      const x = wrap(agent.x + dx, config.width);
      for (let dy = -Math.floor(config.height / 16); dy <= config.height / 16; dy++) {
        const y = wrap(centerY + dy, config.height);
        const cell = terrain.cellAt(x, y);
        if (cell.waterDepth || !isCellPathable(cell, config.agents.deepWaterThreshold) || used.has(y * config.width + x)) continue;
        used.add(y * config.width + x);
        agent.x = x;
        agent.y = y;
        found = true;
        break;
      }
    }
    assert.ok(found, 'place each founder on distinct dry, walkable ground');
  }
  for (const agent of founders) agents.removeById(agent.id);
  agents.restore(founders);
}

function run({ scenario, seed, band, mode, size, agents, days, foodDiagnostics }) {
  const base = buildConfig();
  const config = { ...base, seed, width: size, height: size, agents: { ...base.agents, count: agents } };
  const tpd = config.simulation.ticksPerDay;
  const { startDay, weatherDays } = weatherWindow(config, scenario, days);
  const startTick = startDay * tpd;
  const options = { config, autoStart: false, moistureRegrowth: mode === 'moisture' };
  let diagnostics;
  const world = createWorld({ ...options, snapshotDir: null,
    onFoodEvent: foodDiagnostics ? (...args) => diagnostics.observe(...args) : null });
  if (foodDiagnostics) diagnostics = createFoodDiagnostics(world);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecology-baseline-'));
  try {
    const store = createSnapshotStore(dir, config, world.objectCatalog, world);
    assert.equal(world.agents.listAll().length, agents);
    placeFounders(world, band);
    const founders = new Map(world.agents.listAll().map(agent =>
      [agent.id, { id: agent.id, lifespanDays: agent.lifespanDays }]));
    const causes = {};
    const addDeath = world.deaths.addDeath;
    world.deaths.addDeath = (id, tick, cause) => {
      causes[cause] = (causes[cause] || 0) + 1;
      const founder = founders.get(id);
      if (founder) founder.death = { tick, cause };
      return addDeath(id, tick, cause);
    };
    // Stress windows start with identical fresh founders at a later clock
    // date. Soil reconstructs actual prior weather without simulating agents.
    world.simulation.restore({ ...world.simulation.snapshot(), tickCount: startTick });
    const timings = [];
    const extents = {};
    let rss = process.memoryUsage().rss;
    let snapshotBytes = 0;
    let maxSnapshotBytes = 0;
    let extinctionTick = null;
    let replayTicks = 0;
    let lateReplayTicks = 0;
    let lateReplay = false;
    let replayWorld = null;
    let servingsConsumed = 0;
    let travel = 0;
    let populationSamples = 0;
    let localServings = 0;
    let emptyFoodSamples = 0;
    let temperature = 0;
    let nightVision = 0;
    let nightSamples = 0;
    const daily = [];
    const snapshot = () => {
      store.save(world.snapshotState());
      snapshotBytes = fs.statSync(store.primary).size;
      maxSnapshotBytes = Math.max(maxSnapshotBytes, snapshotBytes);
    };
    const consume = world.objects.consumeFood;
    world.objects.consumeFood = (id, tick) => {
      if (!consume(id, tick)) return false;
      servingsConsumed++;
      const state = world.objects.getFoodState(id, tick);
      if (state?.depleted) {
        const key = world.objects.getById(id).definitionId;
        const delay = state.ticksUntilRegrow;
        const entry = extents[key] ??= { count: 0, min: delay, max: delay, sum: 0 };
        entry.count++;
        entry.min = Math.min(entry.min, delay);
        entry.max = Math.max(entry.max, delay);
        entry.sum += delay;
      }
      return true;
    };
    const sampleLocalFood = (residents, tick) => {
      const radius = 24;
      let total = 0;
      let empty = 0;
      for (const a of residents) {
        const within = world.objects.queryRect(a.x - radius, a.y - radius, radius * 2 + 1, radius * 2 + 1, FOOD);
        const servings = within.reduce((sum, obj) => sum + world.objects.getFoodState(obj.id, tick).stock, 0);
        total += servings;
        if (!servings) empty++;
      }
      return { total, empty };
    };
    const sample = (residents, tick, elapsed) => {
      const food = sampleLocalFood(residents, tick);
      const status = world.simulation.getStatus();
      const bounds = { min: Infinity, max: -Infinity };
      for (const a of residents) {
        const cell = world.terrain.cellAt(a.x, a.y);
        temperature += temperatureAt(config, cell.height, tick, a.y);
        if (status.light.phase === 'night') {
          nightVision += effectiveVisionRange(a, config, tick);
          nightSamples++;
        }
        const moisture = humidityAt(config, world.terrain, a.x, a.y, tick, cell).soilMoisturePct;
        if (moisture !== null) {
          bounds.min = Math.min(bounds.min, moisture);
          bounds.max = Math.max(bounds.max, moisture);
        }
      }
      populationSamples += residents.length;
      localServings += food.total;
      emptyFoodSamples += food.empty;
      daily.push({ day: round(elapsed / tpd), alive: residents.length, births: status.birthCount, deaths: status.deathCount,
        foundersAlive: residents.filter(agent => founders.has(agent.id)).length,
        oldAgeDeaths: causes.old_age || 0,
        servingsPerAgent: average(food.total, residents.length), agentsWithoutFood: food.empty,
        localSoilMoisture: Number.isFinite(bounds.min) ? [bounds.min, bounds.max] : null });
    };

    let ticksRun = 0;
    const horizon = days * tpd;
    for (let elapsed = 1; elapsed <= horizon; elapsed++) {
      const prior = new Map(world.agents.listAll().map(a => [a.id, [a.x, a.y]]));
      const started = performance.now();
      world.simulation.tick();
      timings.push(performance.now() - started);
      const tick = startTick + elapsed;
      ticksRun = elapsed;
      const residents = world.agents.listAll();
      if (replayWorld) {
        replayWorld.simulation.tick();
        assert.deepEqual(replayWorld.snapshotState(), world.snapshotState());
        const checked = lateReplay ? ++lateReplayTicks : ++replayTicks;
        if (checked === 16) replayWorld = null;
      }
      assert.ok(residents.length <= world.reproductionPolicy.maxPopulation, 'population cap');
      for (const a of residents) {
        const from = prior.get(a.id);
        if (from) travel += wrappedDistance(...from, a.x, a.y, size, size);
      }
      if (elapsed % 60 === 0 || !residents.length) rss = Math.max(rss, process.memoryUsage().rss);
      if (elapsed % tpd === Math.floor(tpd / 2) || elapsed % tpd === 0 || !residents.length || elapsed === horizon) sample(residents, tick, elapsed);
      if (elapsed % (tpd * 14) === 0 || !residents.length || elapsed === horizon) snapshot();
      if (!replayWorld && mode === 'moisture' && residents.length) {
        const lateReplayDue = elapsed === 700 * tpd && horizon >= elapsed + 16;
        const firstReplayDue = replayTicks === 0 && elapsed >= tpd
          && world.objects.snapshot().regrowsAt.length > 0;
        if (firstReplayDue || lateReplayDue) {
          lateReplay = lateReplayDue;
          snapshot();
          replayWorld = createWorld({ ...options, snapshotDir: dir, onFoodEvent: null });
          assert.deepEqual(replayWorld.snapshotState(), world.snapshotState());
        }
      }
      if (!residents.length) {
        extinctionTick = tick;
        break;
      }
    }
    const status = world.simulation.getStatus();
    assert.equal(Object.values(causes).reduce((a, b) => a + b, 0), status.deathCount);
    for (const value of Object.values(extents)) {
      value.mean = average(value.sum, value.count);
      delete value.sum;
    }
    return { scenario, seed, band, mode, size, agents, days, startDay, weatherDays, ticksRun,
      alive: status.agentCount, births: status.birthCount, deathsByCause: causes, extinctionTick,
      servingsConsumed, regrowth: extents, localFoodSamples: populationSamples,
      localServingsPerAgent: average(localServings, populationSamples),
      localFoodEmptyPct: average(emptyFoodSamples * 100, populationSamples),
      travelCells: round(travel), meanTemperatureC: average(temperature, populationSamples),
      meanNightVisionCells: average(nightVision, nightSamples),
      tickP95Ms: percentiles(timings, [.95])[0], peakRssBytes: rss,
      snapshotBytes, maxSnapshotBytes, replayTicks, lateReplayTicks, founders: [...founders.values()], daily,
      ...(diagnostics && { foodDiagnostics: diagnostics.results() }) };
  } finally {
    world.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function main() {
  const [scenario, seed, band, mode, size, agents, days, flag, ...rest] = process.argv.slice(2);
  if (scenario === 'survey') {
    process.stdout.write(JSON.stringify(survey(), null, 2) + '\n');
    return;
  }
  assert.ok(['wet', 'drought', 'winter', 'long', 'spring', 'production'].includes(scenario));
  assert.ok(['natural', 'equator', 'polar'].includes(band));
  assert.ok(['control', 'moisture'].includes(mode));
  assert.ok((flag === undefined || flag === '--food-diagnostics') && rest.length === 0);
  for (const value of [seed, size, agents, days]) assert.ok(/^\d+$/.test(value));
  assert.ok(+seed <= 0xffffffff && +size >= 64 && +size <= 5120 && +size % 64 === 0
    && +agents >= 1 && +agents <= 60 && +days >= 1 && +days <= 780);
  assert.ok(!['wet', 'drought'].includes(scenario) || +days <= 226);
  const log = console.log;
  console.log = (...args) => { if (!String(args[0]).startsWith('[simulation]')) log(...args); };
  const result = run({ scenario, seed: +seed, band, mode, size: +size, agents: +agents,
    days: +days, foodDiagnostics: flag === '--food-diagnostics' });
  process.stdout.write(JSON.stringify(result) + '\n');
}

main();
