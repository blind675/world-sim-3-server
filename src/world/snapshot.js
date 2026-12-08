'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadBehaviorCatalog } = require('./behaviorCatalog');
const { loadAgentTemplate } = require('./agentTemplate');
const { loadReproductionPolicy } = require('./reproductionPolicy');
const { CLIMATE_MODEL_VERSION } = require('./climate');
const { MAX_FOOD_RETRIES } = require('./foodMemory');
const LEGACY_COMPATIBLE_BEHAVIOR_HASH = 'b769d2a92b8f9854cf88037741afd5d194b0979de6f8e989bf33a78c450bcfdc';
const LEGACY_COMPATIBLE_AGENT_HASH = 'f850f2fd2f25b9b00322bfa8971c1d1d7dc5e06e99462540f8698d745b9de9ef';
const LEGACY_COMPATIBLE_REPRODUCTION_HASH = '75f62d8df4a6243f9e274356f5ccbc5c675f6fe470094913f2e141858f419d6b';
const M10_REPRODUCTION_HASH = 'deec1f8b0183e40d07f5b4780dc6835b8df8b84f78b3819563a127b6dc219868';

const VERSION = 1;
const FILE = 'world.json';

function signature(config, { historic = false } = {}) {
  const { terrainCacheMaxChunks, ...durableConfig } = config;
  // Tick duration only determines wall-clock pace. It does not change the
  // world produced by a given sequence of simulation ticks.
  const signedConfig = historic ? durableConfig : {
    ...durableConfig,
    simulation: Object.fromEntries(Object.entries(config.simulation).filter(([key]) => key !== 'tickMs')),
  };
  return crypto.createHash('sha256').update(JSON.stringify(signedConfig)).digest('hex');
}

function assertState(state) {
  const integer = (n) => Number.isSafeInteger(n) && n >= 0;
  if (!state || !state.simulation || !state.objects || !Array.isArray(state.agents)
    || !Array.isArray(state.deaths) || !integer(state.simulation.tickCount)
    || !integer(state.simulation.deathCount) || !integer(state.simulation.rngState)
    || !integer(state.objects.dynamicCounter) || !integer(state.objects.spreadRngState)
    || !Array.isArray(state.objects.dynamicFood)) throw new Error('Invalid snapshot state');
  if (state.simulation.worldId !== undefined &&
    (typeof state.simulation.worldId !== 'string' || !/^[0-9a-f-]{36}$/.test(state.simulation.worldId))) {
    throw new Error('Invalid snapshot world ID');
  }
  for (const name of ['foodStock', 'regrowsAt', 'resourceQueues', 'agentWaitingFor', 'resourceUsers']) {
    if (!Array.isArray(state.objects[name]) || !state.objects[name].every(e => Array.isArray(e) && e.length === 2)) {
      throw new Error(`Invalid snapshot ${name}`);
    }
  }
  const ids = new Set();
  for (const a of state.agents) {
    if (!a || typeof a.id !== 'string' || ids.has(a.id) || !integer(a.x) || !integer(a.y)
      || !Array.isArray(a.path) || !Array.isArray(a.memory) || !a.traits) throw new Error('Invalid snapshot agent');
    ids.add(a.id);
    if (a.foodRetries !== undefined && (!Array.isArray(a.foodRetries) || a.foodRetries.length > MAX_FOOD_RETRIES
      || a.foodRetries.some(entry => !Array.isArray(entry) || entry.length !== 2
        || typeof entry[0] !== 'string' || entry[0].length === 0 || entry[0].length > 160 || !integer(entry[1]))
      || new Set(a.foodRetries.map(entry => entry[0])).size !== a.foodRetries.length)) {
      throw new Error(`Invalid snapshot food retries: ${a.id}`);
    }
    // Undefined is accepted for snapshots predating inventory. New worlds
    // always save an array, and carrying is deliberately limited to one fruit.
    if (a.inventory !== undefined && (!Array.isArray(a.inventory) || a.inventory.length > 1
      || a.inventory.some(item => !item || Object.keys(item).length !== 4
        || item.kind !== 'fruit' || typeof item.sourceId !== 'string'
        || !item.sourceId || item.sourceId.length > 160
        || !(item.definitionId === null || typeof item.definitionId === 'string')
        || !integer(item.pickedTick) || item.pickedTick > state.simulation.tickCount))) {
      throw new Error(`Invalid snapshot inventory: ${a.id}`);
    }
    if ((a.state === 'eating_carried' && (a.inventory?.length !== 1
      || a.actionTargetId !== null || !integer(a.actionTicksRemaining)
      || a.actionTicksRemaining < 1 || a.actionTicksRemaining > 3600))
      || (a.state === 'collecting_food' && ((a.inventory?.length || 0) !== 0
        || typeof a.actionTargetId !== 'string' || a.actionTicksRemaining !== 1))) {
      throw new Error(`Invalid snapshot inventory action: ${a.id}`);
    }
  }
  const foodIds = new Set();
  for (const node of state.objects.dynamicFood) {
    if (!node || !/^fd-\d+$/.test(node.id || '') || foodIds.has(node.id)
      || !integer(node.x) || !integer(node.y) || !integer(node.cx) || !integer(node.cy)
      || (node.expiresAt !== undefined && (!integer(node.expiresAt)
        || node.expiresAt <= state.simulation.tickCount))) {
      throw new Error('Invalid snapshot dynamic food');
    }
    foodIds.add(node.id);
  }
}

function assertBehaviorStates(state, catalog) {
  const tick = state.simulation.tickCount;
  for (const agent of state.agents) {
    const active = agent.behaviorState;
    if (active != null) {
      const def = catalog.get(active.id);
      if (!def || !Number.isSafeInteger(active.startedTick) || active.startedTick < 0
        || active.startedTick > tick || tick - active.startedTick > def.maxTicks
        || !Number.isSafeInteger(active.stepIndex) || active.stepIndex < 0
        || !Number.isSafeInteger(active.stepTicksLeft) || active.stepTicksLeft < 0
        || (def.algorithm === 'sequence'
          ? (active.stepIndex >= def.steps.length
            || active.stepTicksLeft < 1
            || active.stepTicksLeft > def.steps[active.stepIndex].ticks)
          : active.stepIndex !== 0 || active.stepTicksLeft !== 0)) {
        throw new Error('Invalid snapshot agent behavior');
      }
    }
    if (agent.behaviorCooldowns != null) {
      if (!agent.behaviorCooldowns || typeof agent.behaviorCooldowns !== 'object'
        || Object.entries(agent.behaviorCooldowns).some(([id, until]) =>
          catalog.get(id)?.kind !== 'leisure' || !Number.isSafeInteger(until)
          || until < 0 || until > tick + 1440)) {
        throw new Error('Invalid snapshot behavior cooldowns');
      }
    }
  }
}

function assertAgentTemplateState(state, template) {
  for (const agent of state.agents) {
    if (agent.templateId !== template.id || !Number.isSafeInteger(agent.birthTick)
      || agent.birthTick < 0 || agent.birthTick > state.simulation.tickCount
      || !Number.isSafeInteger(agent.lifespanDays)
      || agent.lifespanDays < template.lifespanDays.min
      || agent.lifespanDays > template.lifespanDays.max
      || Object.entries(template.inheritedTraits).some(([key, bounds]) =>
        !Number.isFinite(agent.traits[key]) || agent.traits[key] < bounds.min
        || agent.traits[key] > bounds.max)) {
      throw new Error(`Invalid snapshot agent template state: ${agent.id}`);
    }
  }
}

function assertReproductionState(state, config) {
  const integer = n => Number.isSafeInteger(n) && n >= 0;
  const simulation = state.simulation;
  if (!integer(simulation.birthCount) || !integer(simulation.nextBirthId)
    || simulation.nextBirthId <= config.agents.count
    || !integer(simulation.birthRngState) || simulation.birthRngState > 0xffffffff) {
    throw new Error('Invalid snapshot reproduction counters');
  }
  for (const agent of state.agents) {
    if (!Array.isArray(agent.parentIds) || ![0, 2].includes(agent.parentIds.length)
      || agent.parentIds.some(id => typeof id !== 'string' || !/^a-\d+$/.test(id) || id === agent.id)
      || (agent.parentIds.length === 2 && agent.parentIds[0] === agent.parentIds[1])
      || (agent.birthTick > 0 && agent.parentIds.length !== 2)
      || (agent.lastBirthTick !== null && (!integer(agent.lastBirthTick)
        || agent.lastBirthTick < agent.birthTick || agent.lastBirthTick > simulation.tickCount))) {
      throw new Error(`Invalid snapshot reproduction state: ${agent.id}`);
    }
    const match = /^a-(\d+)$/.exec(agent.id);
    if (match && Number(match[1]) >= simulation.nextBirthId) {
      throw new Error('Invalid snapshot birth ID counter');
    }
  }
}

function createSnapshotStore(directory, config, objectCatalog, {
  legacyConfig = null, previousTickMs = null, behaviorCatalog = loadBehaviorCatalog(),
  agentTemplate = loadAgentTemplate(), reproductionPolicy = loadReproductionPolicy(),
} = {}) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const primary = path.join(directory, FILE);
  const backup = `${primary}.bak`;
  const resetMarker = `${primary}.reset`;
  const configHash = signature(config);
  const historicHashes = new Set();
  for (const candidate of [config, legacyConfig].filter(Boolean)) {
    // Existing snapshots signed the entire config, including tickMs. Accept
    // the former 10-second default and an explicitly supplied prior interval
    // only when every other setting is an exact match.
    for (const tickMs of [candidate.simulation.tickMs, 10000, previousTickMs].filter(Number.isSafeInteger)) {
      historicHashes.add(signature({ ...candidate,
        simulation: { ...candidate.simulation, tickMs } }, { historic: true }));
    }
  }
  const legacyHash = legacyConfig ? signature(legacyConfig) : null;
  let primaryValid = true;

  function decode(filename) {
    const document = JSON.parse(fs.readFileSync(filename, 'utf8'));
    if (document.version !== VERSION) throw new Error(`Snapshot version ${document.version} is incompatible with version ${VERSION}`);
    const matchingHash = document.configHashVersion === 2
      ? (document.configHash === configHash || document.configHash === legacyHash)
      : document.configHashVersion === undefined && historicHashes.has(document.configHash);
    if (!matchingHash) {
      throw new Error('Snapshot world seed/configuration mismatch');
    }
    if (document.catalogHash !== undefined && document.catalogHash !== objectCatalog.hash
      && document.catalogHash !== objectCatalog.upgradeFromHash) {
      throw new Error('Snapshot object catalogue mismatch; restore the pinned catalogue or start a new world');
    }
    if (document.catalogHash === undefined && !objectCatalog.legacyCompatible) {
      throw new Error('Snapshot object catalogue mismatch: legacy snapshot requires the built-in catalogue');
    }
    if (document.behaviorHash !== undefined && document.behaviorHash !== behaviorCatalog.hash) {
      throw new Error('Snapshot behavior catalogue mismatch; restore the pinned catalogue or start a new world');
    }
    if (document.behaviorHash === undefined && behaviorCatalog.hash !== LEGACY_COMPATIBLE_BEHAVIOR_HASH) {
      throw new Error('Snapshot behavior catalogue mismatch: legacy snapshot requires the built-in catalogue');
    }
    if (document.agentTemplateHash !== undefined && document.agentTemplateHash !== agentTemplate.hash) {
      throw new Error('Snapshot agent template mismatch; restore the pinned template or start a new world');
    }
    if (document.agentTemplateHash === undefined && agentTemplate.hash !== LEGACY_COMPATIBLE_AGENT_HASH) {
      throw new Error('Snapshot agent template mismatch: legacy snapshot requires the built-in template');
    }
    // The built-in milestone 10 policy only widens partner discovery. It
    // changes no saved counters or agent fields, so the exact milestone 9
    // built-in hash can continue under the new policy without a reset.
    const m9PolicyUpgrade = reproductionPolicy.hash === M10_REPRODUCTION_HASH
      && document.reproductionHash === LEGACY_COMPATIBLE_REPRODUCTION_HASH;
    if (document.reproductionHash !== undefined && document.reproductionHash !== reproductionPolicy.hash
      && !m9PolicyUpgrade) {
      throw new Error('Snapshot reproduction policy mismatch; restore the pinned policy or start a new world');
    }
    if (document.reproductionHash === undefined
      && reproductionPolicy.hash !== LEGACY_COMPATIBLE_REPRODUCTION_HASH
      && reproductionPolicy.hash !== M10_REPRODUCTION_HASH) {
      throw new Error('Snapshot reproduction policy mismatch: legacy snapshot requires the built-in policy');
    }
    // Earlier climate models have no extra mutable state. Their saved worlds
    // continue under the updated derived temperature rule without a reset.
    if (document.climateModelVersion !== undefined && document.climateModelVersion !== 1
      && document.climateModelVersion !== 2
      && document.climateModelVersion !== CLIMATE_MODEL_VERSION) {
      throw new Error(`Snapshot climate model version ${document.climateModelVersion} is incompatible with ${CLIMATE_MODEL_VERSION}`);
    }
    const bytes = JSON.stringify(document.state);
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== document.checksum) throw new Error('Snapshot checksum mismatch');
    assertState(document.state);
    assertBehaviorStates(document.state, behaviorCatalog);
    if (document.agentTemplateHash !== undefined) assertAgentTemplateState(document.state, agentTemplate);
    if (document.reproductionHash !== undefined) assertReproductionState(document.state, config);
    return document.state;
  }

  function load() {
    // A reset marker wins over both older snapshots. If the process stopped
    // between the two replacements, finish the reset before exposing a world.
    if (fs.existsSync(resetMarker)) {
      let state;
      try { state = decode(resetMarker); }
      catch (error) { throw new Error(`Pending world reset is corrupt: ${error.message}`); }
      const document = fs.readFileSync(resetMarker, 'utf8');
      writeAtomic(primary, document);
      writeAtomic(backup, document);
      fs.unlinkSync(resetMarker);
      syncDirectory();
      return state;
    }
    const exists = fs.existsSync(primary);
    const hasBackup = fs.existsSync(backup);
    if (!exists && !hasBackup) return null;
    if (exists) {
      try { return decode(primary); }
      catch (error) {
        if (/incompatible|mismatch/.test(error.message) && !/checksum/.test(error.message)) throw error;
        if (!hasBackup) throw new Error(`Snapshot is corrupt: ${error.message}`);
        primaryValid = false;
        console.error(`[snapshot] primary invalid (${error.message}); restoring last-known-good backup`);
      }
    }
    try { return decode(backup); }
    catch (error) { throw new Error(`Snapshot and backup are unusable: ${error.message}`); }
  }

  function syncDirectory() {
    const dfd = fs.openSync(directory, 'r');
    try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); }
  }

  function writeAtomic(filename, document) {
    const temp = path.join(directory, `.${path.basename(filename)}.${process.pid}.${crypto.randomUUID()}.tmp`);
    try {
      const fd = fs.openSync(temp, 'wx', 0o600);
      try { fs.writeFileSync(fd, document); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      fs.renameSync(temp, filename);
      syncDirectory();
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp);
    }
  }

  function encode(state) {
    assertState(state);
    assertBehaviorStates(state, behaviorCatalog);
    assertAgentTemplateState(state, agentTemplate);
    assertReproductionState(state, config);
    const checksum = crypto.createHash('sha256').update(JSON.stringify(state)).digest('hex');
    return JSON.stringify({ version: VERSION, configHashVersion: 2, configHash,
      catalogHash: objectCatalog.hash, behaviorHash: behaviorCatalog.hash,
      agentTemplateHash: agentTemplate.hash,
      reproductionHash: reproductionPolicy.hash,
      climateModelVersion: CLIMATE_MODEL_VERSION, checksum, state });
  }

  function save(state) {
    if (fs.existsSync(resetMarker)) throw new Error('Cannot save while a world reset is pending');
    const document = encode(state);
    const temp = path.join(directory, `.${FILE}.${process.pid}.${crypto.randomUUID()}.tmp`);
    const backupTemp = `${temp}.bak`;
    try {
      const fd = fs.openSync(temp, 'wx', 0o600);
      try { fs.writeFileSync(fd, document); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      if (primaryValid && fs.existsSync(primary)) {
        fs.copyFileSync(primary, backupTemp);
        const bfd = fs.openSync(backupTemp, 'r');
        try { fs.fsyncSync(bfd); } finally { fs.closeSync(bfd); }
        fs.renameSync(backupTemp, backup);
      }
      fs.renameSync(temp, primary);
      primaryValid = true;
      syncDirectory();
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp);
      if (fs.existsSync(backupTemp)) fs.unlinkSync(backupTemp);
    }
  }

  function reset(state) {
    const document = encode(state);
    // Persist the intended fresh world first. Until the marker is removed,
    // startup always restores it, never an older backup.
    writeAtomic(resetMarker, document);
    writeAtomic(primary, document);
    writeAtomic(backup, document);
    fs.unlinkSync(resetMarker);
    syncDirectory();
    primaryValid = true;
  }
  return { load, save, reset, primary, backup, resetMarker };
}

module.exports = { createSnapshotStore };
