'use strict';

const { createChunkIndex } = require('../src/world/chunkIndex');
const { createObjectStore } = require('../src/world/objects');
const { createTerrain } = require('../src/world/terrain');
const { seasonAt } = require('../src/world/seasons');
const { wrap } = require('../src/utils/wrap');

const FOOD = new Set(['food']);
const RADIUS = 24;
const SIDE = 2 * RADIUS + 1;

function increment(counts, key) {
  counts[key] = (counts[key] ?? 0) + 1;
}

function createFoodDiagnostics(world) {
  const { config, objects, objectCatalog } = world;
  const tpd = config.simulation.ticksPerDay;
  // Use a separate deterministic store for static food positions. An offline
  // probe must not generate chunks or register objects in the live world.
  const staticObjects = createObjectStore(config, createTerrain(config), createChunkIndex(config), objectCatalog);
  const bySeason = {};
  const recent = new Map();
  let dynamicTick = -1;
  let dynamicFood = [];

  function localFood(agent, tick) {
    if (dynamicTick !== tick) {
      dynamicTick = tick;
      dynamicFood = objects.snapshot().dynamicFood;
    }
    const x = agent.x - RADIUS;
    const y = agent.y - RADIUS;
    const sources = staticObjects.queryRect(x, y, SIDE, SIDE, FOOD);
    for (const food of dynamicFood) {
      if (wrap(food.x - x, config.width) < SIDE && wrap(food.y - y, config.height) < SIDE
        && objects.getById(food.id)) sources.push(food);
    }
    return sources;
  }

  function recordSample(agent, tick, details, bucket) {
    const { visible, need } = details;
    increment(bucket.needs, need ?? 'none');
    let access;
    if (agent.inventory?.length) {
      access = 'carrying_fruit';
    } else {
      const sources = localFood(agent, tick);
      const stocked = sources.filter(source => objects.isAvailable(source.id, tick));
      if (!sources.length) access = 'no_local_source';
      else if (!stocked.length) access = 'all_local_sources_empty';
      else if (!visible) access = 'stocked_without_scan';
      else {
        const stockedIds = new Set(stocked.map(source => source.id));
        const seen = visible.filter(target => stockedIds.has(target.id));
        access = seen.length ? 'stocked_in_sight' : 'stocked_out_of_sight';
        if (agent.currentGoal?.type === 'seek_food' && agent.state === 'moving'
          && seen.some(target => target.id !== agent.currentGoal.memoryId)) {
          increment(bucket.context, 'other_stocked_source_visible_while_traveling');
        }
      }
    }
    increment(bucket.access, access);
    const window = recent.get(agent.id) ?? [];
    window.push({ tick, access });
    while (window[0].tick <= tick - tpd) window.shift();
    recent.set(agent.id, window);
  }

  function observe(event, agent, tick, details) {
    const season = seasonAt(tick, tpd).season;
    const bucket = bySeason[season] ??= { events: {}, access: {}, needs: {}, context: {}, beforeHungerDeath: {} };
    if (event === 'hungry_sample') {
      recordSample(agent, tick, details, bucket);
      return;
    }
    if (event === 'agent_death') {
      if (details === 'hunger') {
        increment(bucket.events, 'hunger_death');
        for (const sample of recent.get(agent.id) ?? []) {
          if (sample.tick > tick - tpd) increment(bucket.beforeHungerDeath, sample.access);
        }
      }
      recent.delete(agent.id);
      return;
    }
    increment(bucket.events, event);
    if (event === 'food_goal_selected') {
      const { goal } = details;
      const target = goal.memoryId && objects.getById(goal.memoryId);
      if (goal.explore) {
        const hasIndividual = agent.memory.some(entry => entry.type === 'food' && entry.kind !== 'cluster');
        const hasCluster = agent.memory.some(entry => entry.type === 'food' && entry.kind === 'cluster');
        const reason = hasIndividual ? 'explore_despite_food_memory'
          : hasCluster ? 'explore_with_cluster_only' : 'explore_without_food_memory';
        increment(bucket.context, reason);
      } else if (target?.type === 'food' && !objects.isAvailable(target.id, tick)) {
        increment(bucket.context, 'selected_depleted_source');
      }
    }
  }

  return { observe, results: () => bySeason };
}

module.exports = { createFoodDiagnostics };
