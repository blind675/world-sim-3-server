'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { buildConfig } = require('../src/config/worldConfig');
const { foodRegrowDelay } = require('../src/world/foodRegrowth');
const { createWorld } = require('../src/world/world');

test('dry soil slows both kinds of food and rain speeds them up within the configured caps', () => {
  const config = buildConfig();
  const day = config.simulation.ticksPerDay;
  const base = config.survival.foodRegrowTicks;
  const height = config.terrain.seaLevel + 20;
  const terrain = { heightAt: () => height, cellAt: () => ({ height, waterDepth: 0 }) };
  const delay = (definitionId, tick) => foodRegrowDelay(config, terrain,
    { definitionId, x: config.width / 2, y: config.height / 2 }, tick);
  for (const id of ['food', 'blueberry_bush']) {
    assert.ok(delay(id, 5 * day) > base && delay(id, 5 * day) <= Math.round(base * 1.08));
    assert.ok(delay(id, 16 * day) < base && delay(id, 16 * day) >= Math.round(base * .95));
    assert.ok(delay('forest_mushroom', 5 * day) > delay(id, 5 * day));
    assert.ok(delay('forest_mushroom', 16 * day) < delay(id, 16 * day));
  }
  assert.ok(delay('forest_mushroom', 5 * day) <= Math.round(base * 1.12));
  assert.ok(delay('forest_mushroom', 16 * day) >= Math.round(base * .88));
  assert.equal(delay('other_food', 5 * day), base);
});

test('existing refill dates survive an upgrade and new refills use moisture when the last serving is taken', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'world-food-regrowth-'));
  try {
    const base = buildConfig();
    const config = { ...base, width: 512, height: 512, agents: { ...base.agents, count: 0 } };
    const options = { config, snapshotDir: dir, autoStart: false };
    const legacy = createWorld({ ...options, moistureRegrowth: false });
    const tick = 5 * config.simulation.ticksPerDay;
    legacy.simulation.restore({ ...legacy.simulation.snapshot(), tickCount: tick });
    const berries = legacy.objects.queryRect(0, 0, config.width, config.height, new Set(['food']))
      .filter(obj => obj.definitionId === 'food');
    const [existing, next] = berries.filter(obj =>
      foodRegrowDelay(config, legacy.terrain, obj, tick) !== config.survival.foodRegrowTicks);
    assert.ok(existing && next);
    for (let i = 0; i < config.survival.foodStock; i++) assert.ok(legacy.objects.consumeFood(existing.id, tick));
    legacy.saveSnapshot();
    const updated = createWorld(options);
    const oldRefill = tick + config.survival.foodRegrowTicks;
    assert.equal(updated.objects.getFoodState(existing.id, tick).regrowsAt, oldRefill);
    assert.ok(updated.objects.ensureById(next.id));
    for (let i = 1; i < config.survival.foodStock; i++) assert.ok(updated.objects.consumeFood(next.id, tick));
    assert.equal(updated.objects.getFoodState(next.id, tick).regrowsAt, null);
    assert.ok(updated.objects.consumeFood(next.id, tick));
    const newRefill = tick + foodRegrowDelay(config, updated.terrain, next, tick);
    assert.ok(newRefill > oldRefill);
    assert.equal(updated.objects.getFoodState(next.id, tick).regrowsAt, newRefill);
    updated.saveSnapshot();
    const restored = createWorld(options);
    assert.equal(restored.objects.getFoodState(next.id, tick).regrowsAt, newRefill);
    restored.objects.tickRegrowth(newRefill - 1);
    assert.equal(restored.objects.getFoodState(next.id, newRefill - 1).stock, 0);
    restored.objects.tickRegrowth(newRefill);
    assert.equal(restored.objects.getFoodState(next.id, newRefill).stock, config.survival.foodStock);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
