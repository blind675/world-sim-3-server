'use strict';

const { clockAt, TICKS_PER_DAY } = require('./clock');
const { seasonalWave } = require('./seasons');

// Weather is global for one simulated day. Its seed/day hash consumes no
// simulation PRNG draws and requires no mutable state in the snapshot.
const CLIMATE_MODEL_VERSION = 3;
const TEMPERATURE_MODEL = Object.freeze({
  polarCoolingC: 6,
  elevationWarmingCPerMetre: 0.08,
  // Keep old viewers in sync until they read elevationWarmingCPerMetre.
  elevationCoolingCPerMetre: -0.08,
});
function weatherAt(config, tickCount) {
  const ticksPerDay = config.simulation.ticksPerDay || TICKS_PER_DAY;
  const day = Math.floor(tickCount / ticksPerDay);
  let hash = (config.seed ^ Math.imul(day + 1, 0x9e3779b9)) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  const roll = ((hash ^ (hash >>> 16)) >>> 0) % 100;
  if (roll < 50) return { type: 'clear', temperatureOffsetC: 0, visionMultiplier: 1 };
  if (roll < 75) return { type: 'rain', temperatureOffsetC: -2, visionMultiplier: 0.85 };
  if (roll < 88) return { type: 'heatwave', temperatureOffsetC: 5, visionMultiplier: 1 };
  return { type: 'cold_front', temperatureOffsetC: -5, visionMultiplier: 1 };
}

// Top and bottom meet on the toroidal map, forming one connected cold band.
// The equatorial centre keeps the previous sea-level baseline. The cosine
// makes the temperature continuous and smooth across the wrapped seam.
function polarCoolingAt(y, worldHeight) {
  const wrappedY = ((y % worldHeight) + worldHeight) % worldHeight;
  return TEMPERATURE_MODEL.polarCoolingC * (1 + Math.cos(2 * Math.PI * wrappedY / worldHeight)) / 2;
}

// Temperature is local; weather and season are shared by the current day.
// Omitting y means the equatorial centre, useful for the status reading.
function temperatureAt(config, height, tickCount, y = config.height / 2) {
  const ticksPerDay = config.simulation.ticksPerDay || TICKS_PER_DAY;
  const { tickOfDay } = clockAt(tickCount, ticksPerDay);
  const dayFraction = tickOfDay / ticksPerDay;
  const dailySwing = 5 * Math.sin(2 * Math.PI * (dayFraction - 0.25));
  const altitude = Math.max(0, height - config.terrain.seaLevel);
  const seasonalOffset = 5 * seasonalWave(tickCount, ticksPerDay);
  return 22 + dailySwing + seasonalOffset - polarCoolingAt(y, config.height)
    + altitude * TEMPERATURE_MODEL.elevationWarmingCPerMetre + weatherAt(config, tickCount).temperatureOffsetC;
}

function thermalMultipliers(temperatureC) {
  return {
    hunger: 1 + Math.min(0.2, Math.max(0, 15 - temperatureC) * 0.015),
    thirst: 1 + Math.min(0.2, Math.max(0, temperatureC - 28) * 0.025),
  };
}

module.exports = { CLIMATE_MODEL_VERSION, TEMPERATURE_MODEL, weatherAt, temperatureAt, polarCoolingAt,
  thermalMultipliers };
