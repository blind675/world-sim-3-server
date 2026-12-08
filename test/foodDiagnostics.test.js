'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { buildConfig } = require('../src/config/worldConfig');
const { createWorld } = require('../src/world/world');
const { isCellPathable } = require('../src/world/agents');
const { canRetryFood, rememberVisibleFood } = require('../src/world/foodMemory');
const { createFoodDiagnostics } = require('../scripts/food-diagnostics');
const { wrap } = require('../src/utils/wrap');

const FOOD = new Set(['food']);

function configFor(count) {
  const base = buildConfig();
  return { ...base, width: 512, height: 512, agents: { ...base.agents, count },
    survival: { ...base.survival, foodStock: 1 } };
}

test('food probes distinguish unseen, visible, and depleted food without generating live chunks', () => {
  const config = configFor(0);
  const options = { config, snapshotDir: null, autoStart: false };
  const reference = createWorld(options);
  const world = createWorld(options);
  const [food] = reference.objects.queryRect(0, 0, config.width, config.height, FOOD);
  assert.ok(food);
  const diagnostics = createFoodDiagnostics(world);
  const agent = { id: 'a-1', x: food.x, y: food.y, inventory: [] };
  diagnostics.observe('hungry_sample', agent, 13, { visible: [], need: 'hunger' });
  diagnostics.observe('hungry_sample', agent, 26, { visible: [food], need: 'hunger' });
  assert.equal(world.objects.getGeneratedCounts().generatedChunks, 0);

  for (const source of world.objects.queryRect(food.x - 24, food.y - 24, 49, 49, FOOD)) {
    assert.ok(world.objects.consumeFood(source.id, 26));
  }
  diagnostics.observe('hungry_sample', agent, 39, { visible: [food], need: 'hunger' });
  diagnostics.observe('agent_death', agent, 40, 'hunger');
  const { access, beforeHungerDeath, events } = diagnostics.results().spring;
  assert.deepEqual(access, {
    stocked_out_of_sight: 1, stocked_in_sight: 1, all_local_sources_empty: 1,
  });
  assert.deepEqual(beforeHungerDeath, access);
  assert.equal(events.hunger_death, 1);
});

test('the live tick reports a queued agent losing the last serving to another agent', () => {
  const config = configFor(2);
  const events = [];
  const world = createWorld({ config, snapshotDir: null, autoStart: false,
    onFoodEvent: (event, agent) => events.push([event, agent.id]) });
  const positions = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const allFood = world.objects.queryRect(0, 0, config.width, config.height, FOOD);
  let pair;
  for (const food of allFood) {
    if (!world.objects.isFruitSource(food.id)) continue;
    const nearby = positions.map(([dx, dy]) => ({
      x: wrap(food.x + dx, config.width), y: wrap(food.y + dy, config.height),
    })).filter(({ x, y }) => isCellPathable(world.terrain.cellAt(x, y), config.agents.deepWaterThreshold)
      && world.objects.queryRect(x - 1, y - 1, 3, 3, FOOD).length === 1);
    if (nearby.length >= 2) { pair = nearby.slice(0, 2); break; }
  }
  assert.ok(pair);
  const founders = world.agents.listAll().map((agent, index) => ({ ...agent, ...pair[index], hunger: 0.4 }));
  for (const agent of founders) world.agents.removeById(agent.id);
  world.agents.restore(founders);
  for (let tick = 0; tick < 13; tick++) world.simulation.tick();
  assert.ok(events.some(([event, id]) => event === 'fruit_picked' && id === founders[0].id));
  assert.ok(events.some(([event, id]) => event === 'queued_occupied' && id === founders[1].id));
  assert.ok(events.some(([event, id]) => event === 'depleted_while_queued' && id === founders[1].id));
  assert.ok(events.some(([event, id]) => event === 'carried_meal' && id === founders[0].id));
});

test('a starving bird leaves an empty bush and keeps its retry delay across a restart', (t) => {
  const config = configFor(1);
  const goals = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'world-food-retry-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const options = { config, snapshotDir: dir, autoStart: false };
  const world = createWorld({ ...options,
    onFoodEvent: (event, _agent, _tick, details) => {
      if (event === 'food_goal_selected') goals.push(details.goal.memoryId);
    } });
  const berries = world.objects.queryRect(0, 0, config.width, config.height, FOOD)
    .filter(food => world.objects.isFruitSource(food.id));
  const bush = berries.find(food => world.objects.queryRect(food.x - 24, food.y - 24, 49, 49, FOOD).length === 1);
  assert.ok(bush);
  assert.ok(world.objects.consumeFood(bush.id, 0));
  const [founder] = world.agents.listAll();
  world.agents.removeById(founder.id);
  world.agents.restore([{ ...founder, x: bush.x, y: bush.y, hunger: 0.9 }]);
  // Snapshots from before the first observation load without retry data.
  world.saveSnapshot();
  assert.equal(createWorld(options).agents.getById(founder.id).foodRetries, undefined);
  world.simulation.tick();
  const agent = world.agents.getById(founder.id);
  assert.equal(agent.currentGoal.explore, true);
  assert.deepEqual(agent.foodRetries, [[bush.id, 1 + config.simulation.ticksPerDay / 2]]);
  world.saveSnapshot();
  const restored = createWorld(options);
  assert.deepEqual(restored.snapshotState(), world.snapshotState());
  for (let tick = 0; tick < 8; tick++) {
    world.simulation.tick();
    restored.simulation.tick();
  }
  assert.notDeepEqual([agent.x, agent.y], [bush.x, bush.y]);
  assert.ok(goals.length > 0 && goals.every(id => id !== bush.id));
  assert.deepEqual(restored.snapshotState(), world.snapshotState());
});

test('food sightings are local to the observer and fresh stock clears a retry early', () => {
  const config = configFor(0);
  const agent = {};
  const food = { type: 'food', id: 'f-1-2-3' };
  rememberVisibleFood(agent, [food], { isAvailable: () => false }, config, 1);
  const [[, due]] = agent.foodRetries;
  assert.equal(canRetryFood(agent, food.id, due - 1), false);
  assert.equal(canRetryFood(agent, food.id, due), true);
  assert.equal(canRetryFood({}, food.id, due - 1), true);
  rememberVisibleFood(agent, [food], { isAvailable: () => true }, config, 2);
  assert.equal(canRetryFood(agent, food.id, 2), true);
  assert.equal(agent.foodRetries, undefined);
});
