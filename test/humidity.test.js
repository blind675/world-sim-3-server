'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildConfig } = require('../src/config/worldConfig');
const { createWorld } = require('../src/world/world');
const { humidityAt } = require('../src/world/humidity');

test('heat dries inland soil, rain wets it gradually, and moisture carries into a clear day', () => {
  const config = buildConfig();
  const day = config.simulation.ticksPerDay;
  const height = config.terrain.seaLevel + 20;
  const terrain = { heightAt: () => height, cellAt: () => ({ height, waterDepth: 0 }) };
  const at = tick => humidityAt(config, terrain, config.width / 2, config.height / 2, tick);
  assert.ok(at(0).airHumidityPct > at(day / 2).airHumidityPct);
  assert.ok(at(5 * day).soilMoisturePct < at(3 * day).soilMoisturePct);
  const beforeRain = at(6 * day);
  const middayRain = at(6.5 * day);
  const afterRain = at(7 * day);
  assert.ok(beforeRain.airHumidityPct > at(6 * day - 1).airHumidityPct);
  assert.ok(middayRain.soilMoisturePct > beforeRain.soilMoisturePct);
  assert.ok(afterRain.soilMoisturePct > middayRain.soilMoisturePct);
  assert.equal(afterRain.soilMoisturePct, at(7 * day - 1).soilMoisturePct);
  assert.ok(afterRain.soilMoisturePct > at(5 * day).soilMoisturePct);
  assert.ok(at(7.5 * day).soilMoisturePct < afterRain.soilMoisturePct);
});

test('nearby water works across both seams, and underwater cells have no soil reading', () => {
  const config = buildConfig();
  const sea = config.terrain.seaLevel;
  const heightAt = (x, y) => x === config.width - 8 || y === config.height - 8 ? sea - 3 : sea + 3;
  const terrain = { heightAt, cellAt(x, y) {
    const height = heightAt(x, y);
    return { height, waterDepth: Math.max(0, sea - height) };
  } };
  const tick = 16 * config.simulation.ticksPerDay;
  const at = (x, y) => humidityAt(config, terrain, x, y, tick);
  const near = at(0, 0);
  assert.deepEqual(near, at(config.width, -config.height));
  assert.ok(near.airHumidityPct > at(100, 0).airHumidityPct);
  assert.ok(near.soilMoisturePct > at(100, 0).soilMoisturePct);
  assert.equal(at(-8, 0).soilMoisturePct, null);
});

test('local humidity survives snapshot restore without adding simulation state', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'world-humidity-'));
  try {
    const base = buildConfig();
    const config = { ...base, width: 128, height: 128, agents: { ...base.agents, count: 1 } };
    const world = createWorld({ config, snapshotDir: dir, autoStart: false });
    const tick = 40 * config.simulation.ticksPerDay + 42;
    world.simulation.restore({ ...world.simulation.snapshot(), tickCount: tick });
    const before = world.snapshotState();
    const agent = world.agents.listAll()[0];
    const humidity = humidityAt(config, world.terrain, agent.x, agent.y, tick);
    assert.deepEqual(world.snapshotState(), before);
    world.saveSnapshot();
    const restored = createWorld({ config, snapshotDir: dir, autoStart: false });
    const detail = restored.agents.detailView(restored.agents.getById(agent.id), restored.simulation.getStatus().tickCount);
    assert.equal(detail.airHumidityPct, humidity.airHumidityPct);
    assert.equal(detail.soilMoisturePct, humidity.soilMoisturePct);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
