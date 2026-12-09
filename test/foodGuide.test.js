'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { buildConfig } = require('../src/config/worldConfig');
const { createWorld } = require('../src/world/world');
const { createSimulation } = require('../src/world/simulation');
const { isCellPathable } = require('../src/world/agents');
const { foodSearchHint } = require('../src/world/foodGuide');
const { wrap, wrappedDistance } = require('../src/utils/wrap');

test('a food cue wraps, excludes known depleted sources, and reveals only a coarse region', () => {
  const config = { ...buildConfig(), width: 512, height: 512 };
  const objects = [
    { id: 'outside', x: 160, y: 96 },
    { id: 'nearest', x: 3, y: 96 },
    { id: 'alternate', x: 41, y: 103 },
  ];
  const world = { config, objects: { queryRect: (...args) => {
    assert.deepEqual(args.slice(0, 4), [402, 0, 193, 193]);
    return objects;
  } }, terrain: { cellAt: () => ({ groundType: 'ground', waterDepth: 0, baseMoveCost: 1 }) } };
  const agent = { x: 498, y: 96 };
  assert.deepEqual(foodSearchHint(agent, 10, world), { x: 8, y: 104 });
  agent.foodRetries = [['nearest', 20]];
  assert.deepEqual(foodSearchHint(agent, 10, world), { x: 40, y: 104 });
  assert.deepEqual(foodSearchHint(agent, 20, world), { x: 8, y: 104 });
});

test('a forager switches from a search route to a newly visible stocked source', () => {
  const base = buildConfig();
  const config = { ...base, width: 512, height: 512, agents: { ...base.agents, count: 1 } };
  const events = [];
  const world = createWorld({ config, snapshotDir: null, autoStart: false,
    onFoodEvent: event => events.push(event) });
  const sources = world.objects.queryRect(0, 0, config.width, config.height, new Set(['food']));
  let fixture;
  for (const source of sources) {
    const position = { x: wrap(source.x - 2, config.width), y: source.y };
    const otherWaypoint = { x: wrap(position.x - 1, config.width), y: source.y };
    const cells = [position, { x: wrap(source.x - 1, config.width), y: source.y }, otherWaypoint, source];
    if (cells.every(p => isCellPathable(world.terrain.cellAt(p.x, p.y), config.agents.deepWaterThreshold))) {
      fixture = { source, position, otherWaypoint };
      break;
    }
  }
  assert.ok(fixture);
  const { source, position, otherWaypoint } = fixture;
  const [founder] = world.agents.listAll();
  world.agents.removeById(founder.id);
  world.agents.restore([{ ...founder, ...position, hunger: 0.6 }]);
  const agent = world.agents.getById(founder.id);
  agent.currentGoal = { type: 'seek_food', explore: true, targetX: otherWaypoint.x, targetY: otherWaypoint.y };
  world.agents.setPath(agent, [otherWaypoint]);
  world.perception.perceiveAgent = () => [{ ...source, distance: 2 }];

  world.simulation.tick();
  assert.equal(agent.currentGoal.memoryId, source.id);
  assert.deepEqual(agent.path.at(-1), { x: source.x, y: source.y });
  assert.ok(events.includes('food_spotted_on_search'));
  world.simulation.tick();
  world.simulation.tick();
  assert.deepEqual({ x: agent.x, y: agent.y }, { x: source.x, y: source.y });
  assert.ok(events.includes('food_action_started'));
});

test('a coarse cue sends a hungry bird through the region so it can keep searching beyond it', () => {
  const base = buildConfig();
  const config = { ...base, width: 512, height: 512, agents: { ...base.agents, count: 1 } };
  const world = createWorld({ config, snapshotDir: null, autoStart: false });
  const [founder] = world.agents.listAll();
  world.agents.removeById(founder.id);
  world.agents.restore([{ ...founder, x: 100, y: 104, facing: 0, hunger: 0.6 }]);
  const simulation = createSimulation({
    ...world,
    terrain: { ...world.terrain, cellAt: () => ({ groundType: 'ground', waterDepth: 0, baseMoveCost: 1, height: 10 }) },
    objects: { ...world.objects, queryRect: (_x, _y, width) => width > 3 ? [{ id: 'outside-sight', x: 152, y: 104 }] : [] },
    perception: { perceiveAgent: () => [] },
  });
  simulation.tick();
  const agent = world.agents.getById(founder.id);
  const distance = p => wrappedDistance(p.x, p.y, 152, 104, config.width, config.height);
  const reached = agent.path.findIndex(p => distance(p) <= 8);
  assert.ok(reached >= 0);
  assert.ok(agent.path.slice(reached + 1).some(p => distance(p) > 16));
  assert.equal(agent.currentGoal.explore, true);
  assert.equal(agent.currentGoal.memoryId, undefined);
});
