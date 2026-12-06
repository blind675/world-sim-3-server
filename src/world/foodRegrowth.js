'use strict';

const { humidityAt } = require('./humidity');

const RESPONSE = Object.freeze({
  food: { dryDelay: 0.08, wetBonus: 0.05 },
  blueberry_bush: { dryDelay: 0.08, wetBonus: 0.05 },
  forest_mushroom: { dryDelay: 0.12, wetBonus: 0.12 },
});

function foodRegrowDelay(config, terrain, object, tick) {
  const base = config.survival.foodRegrowTicks;
  if (base <= 1 || !Object.hasOwn(RESPONSE, object.definitionId)) return base;
  const { soilMoisturePct: moisture } = humidityAt(config, terrain, object.x, object.y, tick);
  if (moisture === null) return base;
  const { dryDelay, wetBonus } = RESPONSE[object.definitionId];
  // Typical soil readings cluster around 45. Grade the response from that
  // midpoint and cap the adjustment below 15 and above 75.
  const difference = Math.max(-1, Math.min(1, (45 - moisture) / 30));
  const adjustment = difference * (difference > 0 ? dryDelay : wetBonus);
  return Math.max(1, Math.round(base * (1 + adjustment)));
}

module.exports = { foodRegrowDelay };
