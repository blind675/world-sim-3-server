'use strict';

const { TICKS_PER_DAY } = require('./clock');

const DAYS_PER_SEASON = 60;
const SEASONS = Object.freeze(['spring', 'summer', 'autumn', 'winter']);
const DAYS_PER_YEAR = DAYS_PER_SEASON * SEASONS.length;

function seasonAt(tickCount, ticksPerDay = TICKS_PER_DAY) {
  const dayIndex = Math.floor(tickCount / ticksPerDay);
  const dayOfYear = dayIndex % DAYS_PER_YEAR;
  const seasonIndex = Math.floor(dayOfYear / DAYS_PER_SEASON);
  return {
    year: Math.floor(dayIndex / DAYS_PER_YEAR) + 1,
    season: SEASONS[seasonIndex],
    dayOfSeason: dayOfYear % DAYS_PER_SEASON + 1,
    dayOfYear: dayOfYear + 1,
    daysPerSeason: DAYS_PER_SEASON,
    daysPerYear: DAYS_PER_YEAR,
  };
}

// Continuous through day and year boundaries. Spring begins at the mean,
// summer at the warm/light peak, autumn at the mean, winter at the trough.
function seasonalWave(tickCount, ticksPerDay = TICKS_PER_DAY) {
  const ticksPerYear = DAYS_PER_YEAR * ticksPerDay;
  return Math.sin(2 * Math.PI * (tickCount % ticksPerYear) / ticksPerYear);
}

module.exports = { DAYS_PER_SEASON, DAYS_PER_YEAR, seasonAt, seasonalWave };
