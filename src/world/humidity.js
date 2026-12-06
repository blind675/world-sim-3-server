'use strict';

const { TICKS_PER_DAY } = require('./clock');
const { temperatureAt, weatherAt } = require('./climate');
const { wrap } = require('../utils/wrap');

const AIR_HUMIDITY_AT_22C = Object.freeze({ clear: 55, rain: 85, heatwave: 37, cold_front: 60 });
const SOIL_HISTORY_DAYS = 14;
const SOIL_DAILY_RESPONSE = 0.3;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function nearbyWater(config, terrain, x, y, height) {
  // Fade each sample through the shoreline instead of treating land and water
  // as binary. Explicitly wrap sample positions so the same coast spans a seam.
  const { seaLevel } = config.terrain;
  const wetness = elevation => clamp((seaLevel + 2 - elevation) / 4, 0, 1);
  let total = 4 * wetness(height);
  for (const distance of [8, 24]) {
    const east = wrap(x + distance, config.width);
    const west = wrap(x - distance, config.width);
    const south = wrap(y + distance, config.height);
    const north = wrap(y - distance, config.height);
    total += wetness(terrain.heightAt(east, y)) + wetness(terrain.heightAt(west, y))
      + wetness(terrain.heightAt(x, south)) + wetness(terrain.heightAt(x, north));
  }
  return total / 12;
}

function soilMoistureAt(config, height, y, tickCount, shore) {
  const ticksPerDay = config.simulation.ticksPerDay || TICKS_PER_DAY;
  const day = Math.floor(tickCount / ticksPerDay);
  const baseline = 42 + 24 * shore;
  let start = baseline;
  let end = baseline;
  // Reconstruct the start and end of today's moisture from bounded weather
  // history. Interpolation gives the same endpoint on either side of midnight.
  for (let d = Math.max(0, day - SOIL_HISTORY_DAYS); d <= day; d++) {
    const noon = d * ticksPerDay + Math.floor(ticksPerDay / 2);
    const weather = weatherAt(config, noon).type;
    const target = weather === 'rain' ? 92 + 6 * shore
      : clamp(baseline - 2 * (temperatureAt(config, height, noon, y) - 22)
        - (weather === 'heatwave' ? 12 : 0), 6, 82);
    if (d < day) start += SOIL_DAILY_RESPONSE * (target - start);
    if (d > day - SOIL_HISTORY_DAYS) end += SOIL_DAILY_RESPONSE * (target - end);
  }
  return start + (end - start) * (tickCount % ticksPerDay) / ticksPerDay;
}

function humidityAt(config, terrain, x, y, tickCount, cell) {
  x = wrap(x, config.width);
  y = wrap(y, config.height);
  const { height, waterDepth } = cell ?? terrain.cellAt(x, y);
  const shore = nearbyWater(config, terrain, x, y, height);
  const temperature = temperatureAt(config, height, tickCount, y);
  const weather = weatherAt(config, tickCount).type;
  return {
    airHumidityPct: Math.round(clamp(AIR_HUMIDITY_AT_22C[weather] + 12 * shore - 1.5 * (temperature - 22), 15, 100)),
    soilMoisturePct: waterDepth > 0 ? null : Math.round(soilMoistureAt(config, height, y, tickCount, shore)),
  };
}

module.exports = { humidityAt };
