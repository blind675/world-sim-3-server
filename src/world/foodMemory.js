'use strict';

const { TICKS_PER_DAY } = require('./clock');

const MAX_FOOD_RETRIES = 32;

function rememberEmptyFood(agent, id, config, tick) {
  const ticksPerDay = config.simulation.ticksPerDay || TICKS_PER_DAY;
  const delay = Math.max(1, Math.min(Math.floor(ticksPerDay / 2), config.survival.foodRegrowTicks));
  const retries = agent.foodRetries ??= [];
  const existing = retries.findIndex(entry => entry[0] === id);
  if (existing >= 0) retries.splice(existing, 1);
  else if (retries.length === MAX_FOOD_RETRIES) retries.shift();
  retries.push([id, tick + delay]);
}

function rememberVisibleFood(agent, visible, objects, config, tick) {
  let empty;
  for (const source of visible) {
    if (source.type !== 'food') continue;
    if (!objects.isAvailable(source.id, tick)) {
      (empty ??= new Set()).add(source.id);
      rememberEmptyFood(agent, source.id, config, tick);
    } else if (agent.foodRetries?.length) {
      const index = agent.foodRetries.findIndex(entry => entry[0] === source.id);
      if (index >= 0) agent.foodRetries.splice(index, 1);
    }
  }
  if (agent.foodRetries) {
    const active = agent.foodRetries.filter(entry => entry[1] > tick);
    if (active.length) agent.foodRetries = active;
    else delete agent.foodRetries;
  }
  // Even when more than the retained limit are visible, rule out every
  // currently observed empty source for this decision.
  return empty;
}

function canRetryFood(agent, id, tick, observedEmpty) {
  return !observedEmpty?.has(id) && !agent.foodRetries?.some(entry => entry[0] === id && entry[1] > tick);
}

module.exports = { MAX_FOOD_RETRIES, rememberEmptyFood, rememberVisibleFood, canRetryFood };
