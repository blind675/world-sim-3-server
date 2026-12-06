'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildConfig } = require('../src/config/worldConfig');
const { createWorld } = require('../src/world/world');
const { weatherAt, temperatureAt, polarCoolingAt, thermalMultipliers } = require('../src/world/climate');
const { seasonAt, seasonalWave, DAYS_PER_YEAR } = require('../src/world/seasons');
const { effectiveVisionRange, lightAt } = require('../src/world/rhythm');
const { decayNeeds } = require('../src/world/needs');

test('temperature follows the saved clock and local elevation', () => {
  const config = buildConfig();
  const sea = config.terrain.seaLevel;
  assert.equal(temperatureAt(config, sea, 0), 17);
  assert.ok(Math.abs(temperatureAt(config, sea, 180) - 27 - 5 * seasonalWave(180)) < 1e-9);
  assert.ok(temperatureAt(config, sea, 360) > 17);
  assert.ok(Math.abs(temperatureAt(config, sea + 50, 180) - 31 - 5 * seasonalWave(180)) < 1e-9);
});

test('only cold raises hunger and only heat raises thirst, with bounded effects', () => {
  const config = buildConfig();
  assert.deepEqual(thermalMultipliers(22), { hunger: 1, thirst: 1 });
  assert.deepEqual(thermalMultipliers(-50), { hunger: 1.2, thirst: 1 });
  assert.deepEqual(thermalMultipliers(100), { hunger: 1, thirst: 1.2 });
  const normal = { hunger: 0, thirst: 0, tiredness: 0 };
  const cold = { ...normal };
  const hot = { ...normal };
  decayNeeds(normal, config, 22);
  decayNeeds(cold, config, 5);
  decayNeeds(hot, config, 35);
  assert.ok(cold.hunger > normal.hunger);
  assert.equal(cold.thirst, normal.thirst);
  assert.ok(hot.thirst > normal.thirst);
  assert.equal(hot.hunger, normal.hunger);
});

test('seeded daily weather changes temperature and rain shortens sight', () => {
  const config = buildConfig();
  const sea = config.terrain.seaLevel;
  assert.equal(weatherAt(config, 0).type, 'clear');
  assert.equal(weatherAt(config, 1080).type, 'heatwave');
  assert.equal(weatherAt(config, 2160).type, 'rain');
  assert.deepEqual(weatherAt(config, 2160), weatherAt(config, 2519));
  const shorterDay = { ...config, simulation: { ...config.simulation, ticksPerDay: 120 } };
  assert.deepEqual(weatherAt(shorterDay, 119), weatherAt(shorterDay, 0));
  assert.deepEqual(weatherAt(shorterDay, 120), weatherAt(config, 360));
  const seasonalChange = tick => 5 * (seasonalWave(tick) - seasonalWave(180));
  assert.ok(Math.abs(temperatureAt(config, sea, 1080 + 180) - temperatureAt(config, sea, 180)
    - 5 - seasonalChange(1080 + 180)) < 1e-9);
  assert.ok(Math.abs(temperatureAt(config, sea, 2160 + 180) - temperatureAt(config, sea, 180)
    + 2 - seasonalChange(2160 + 180)) < 1e-9);
  const agent = { traits: { visionRange: 20, circadianType: 'diurnal' }, tiredness: 0 };
  assert.equal(effectiveVisionRange(agent, config, 180), 20);
  assert.equal(effectiveVisionRange(agent, config, 2160 + 180), 17);
});

test('a cold-front world applies the local hunger cost in its real tick loop', () => {
  const base = buildConfig();
  const config = { ...base, seed: 20260402, width: 128, height: 128,
    agents: { ...base.agents, count: 1 } };
  const world = createWorld({ config, snapshotDir: null, autoStart: false });
  const agent = world.agents.listAll()[0];
  assert.equal(world.simulation.getStatus().weather, 'cold_front');
  const temperatureC = temperatureAt(config, world.terrain.cellAt(agent.x, agent.y).height,
    1, agent.y);
  assert.ok(temperatureC < 15);
  world.simulation.tick();
  assert.equal(agent.hunger, config.survival.hungerDecayRate * thermalMultipliers(temperatureC).hunger);
  assert.ok(agent.hunger > config.survival.hungerDecayRate);
  world.stop();
});

test('weather transition replays exactly after restore and old snapshots upgrade safely', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'climate-world-'));
  try {
    const base = buildConfig();
    const config = { ...base, seed: 20260421, width: 128, height: 128,
      agents: { ...base.agents, count: 2 } };
    const world = createWorld({ config, snapshotDir: dir, autoStart: false });
    world.simulation.restore({ ...world.simulation.snapshot(), tickCount: 718 });
    world.simulation.tick();
    world.saveSnapshot();
    const restored = createWorld({ config, snapshotDir: dir, autoStart: false });
    assert.equal(restored.simulation.getStatus().weather, 'clear');
    for (let i = 0; i < 8; i++) {
      world.simulation.tick();
      restored.simulation.tick();
      assert.deepEqual(restored.snapshotState(), world.snapshotState());
    }
    assert.equal(restored.simulation.getStatus().weather, 'rain');
    const primary = path.join(dir, 'world.json');
    const document = JSON.parse(fs.readFileSync(primary, 'utf8'));
    delete document.climateModelVersion;
    fs.writeFileSync(primary, JSON.stringify(document));
    assert.equal(createWorld({ config, snapshotDir: dir, autoStart: false })
      .simulation.getStatus().tickCount, document.state.simulation.tickCount);
    document.climateModelVersion = 1;
    fs.writeFileSync(primary, JSON.stringify(document));
    assert.equal(createWorld({ config, snapshotDir: dir, autoStart: false })
      .simulation.getStatus().tickCount, document.state.simulation.tickCount);
    document.climateModelVersion = 2;
    fs.writeFileSync(primary, JSON.stringify(document));
    assert.equal(createWorld({ config, snapshotDir: dir, autoStart: false })
      .simulation.getStatus().tickCount, document.state.simulation.tickCount);
    document.climateModelVersion = 4;
    fs.writeFileSync(primary, JSON.stringify(document));
    assert.throws(() => createWorld({ config, snapshotDir: dir, autoStart: false }),
      /climate model version 4 is incompatible/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('four seasons repeat, shift daylight, and cool smoothly toward the wrapped polar band', () => {
  const config = buildConfig();
  const day = config.simulation.ticksPerDay;
  assert.deepEqual([0, 60, 120, 180, 240].map(d => seasonAt(d * day).season),
    ['spring', 'summer', 'autumn', 'winter', 'spring']);
  assert.equal(seasonAt(DAYS_PER_YEAR * day).year, 2);
  assert.equal(seasonAt(60 * day).dayOfSeason, 1);
  assert.equal(seasonAt(59 * day).dayOfSeason, 60);
  const noon = 180;
  const spring = temperatureAt(config, 0, noon, config.height / 2);
  const summer = temperatureAt(config, 0, 60 * day + noon, config.height / 2);
  const winter = temperatureAt(config, 0, 180 * day + noon, config.height / 2);
  // Daily seeded weather is subtracted so this checks the seasonal component.
  assert.ok(Math.abs((summer - weatherAt(config, 60 * day + noon).temperatureOffsetC)
    - (spring - weatherAt(config, noon).temperatureOffsetC)
    - 5 * (seasonalWave(60 * day + noon) - seasonalWave(noon))) < 1e-9);
  assert.ok(Math.abs((winter - weatherAt(config, 180 * day + noon).temperatureOffsetC)
    - (spring - weatherAt(config, noon).temperatureOffsetC)
    - 5 * (seasonalWave(180 * day + noon) - seasonalWave(noon))) < 1e-9);
  assert.equal(polarCoolingAt(0, config.height), 6);
  assert.equal(polarCoolingAt(config.height, config.height), 6);
  assert.equal(polarCoolingAt(config.height / 2, config.height), 0);
  assert.ok(Math.abs(temperatureAt(config, 0, noon, 0)
    - temperatureAt(config, 0, noon, config.height - 1)) < 0.001);
  assert.ok(thermalMultipliers(temperatureAt(config, 0, 180 * day, 0)).hunger > 1,
    'a polar winter night invokes the existing cold hunger cost');
  assert.ok(lightAt(60 * day + 18 * day / 24).phase === 'day');
  assert.ok(lightAt(180 * day + 18 * day / 24).phase === 'night');
  assert.deepEqual(lightAt(DAYS_PER_YEAR * day), lightAt(0));
});

test('season boundary and latitude-derived local temperature replay after restore', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'season-world-'));
  try {
    const base = buildConfig();
    const config = { ...base, width: 128, height: 128,
      agents: { ...base.agents, count: 2 } };
    const world = createWorld({ config, snapshotDir: dir, autoStart: false });
    world.simulation.restore({ ...world.simulation.snapshot(), tickCount: 60 * 360 - 2 });
    world.saveSnapshot();
    const restored = createWorld({ config, snapshotDir: dir, autoStart: false });
    for (let i = 0; i < 5; i++) {
      const { lastTickAt: ignoredRestoredClock, ...restoredStatus } = restored.simulation.getStatus();
      const { lastTickAt: ignoredWorldClock, ...worldStatus } = world.simulation.getStatus();
      assert.deepEqual(restoredStatus, worldStatus);
      assert.deepEqual(restored.agents.listAll().map(a => restored.agents.publicView(a,
        restored.simulation.getStatus().tickCount).temperatureC),
      world.agents.listAll().map(a => world.agents.publicView(a,
        world.simulation.getStatus().tickCount).temperatureC));
      world.simulation.tick();
      restored.simulation.tick();
      assert.deepEqual(restored.snapshotState(), world.snapshotState());
    }
    assert.equal(restored.simulation.getStatus().season.season, 'summer');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
