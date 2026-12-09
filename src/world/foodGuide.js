'use strict';

const { wrap, wrappedDistance } = require('../utils/wrap');
const { canRetryFood } = require('./foodMemory');
const { isCellPathable } = require('./agents');

const FOOD = new Set(['food']);
const REGION = 16;
const MAX_RANGE = 96;

// Food patches give a coarse cue in a bounded neighborhood. The heading
// carries neither source identity nor current stock, so it remains exploration.
function foodSearchHint(agent, tick, world) {
  const { config, objects, terrain } = world;
  const { width, height } = config;
  const range = Math.min(MAX_RANGE, Math.floor(Math.min(width, height) / 2));
  const side = 2 * range + 1;
  const food = objects.queryRect(agent.x - range, agent.y - range, side, side, FOOD);
  let best = null;
  let bestDistance = range;
  for (const source of food) {
    if (!canRetryFood(agent, source.id, tick)
      || wrappedDistance(agent.x, agent.y, source.x, source.y, width, height) > range) continue;
    const x = wrap(Math.floor(source.x / REGION) * REGION + REGION / 2, width);
    const y = wrap(Math.floor(source.y / REGION) * REGION + REGION / 2, height);
    const distance = wrappedDistance(agent.x, agent.y, x, y, width, height);
    if (distance <= REGION / 2 || distance >= bestDistance
      || !isCellPathable(terrain.cellAt(x, y), config.agents.deepWaterThreshold)) continue;
    best = { x, y };
    bestDistance = distance;
  }
  return best;
}

module.exports = { foodSearchHint };
