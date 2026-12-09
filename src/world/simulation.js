'use strict';

const { randomUUID } = require('node:crypto');
const { findPath } = require('./pathfinding');
const { updateAgentMemory } = require('./memory');
const { splitmix32 } = require('../utils/prng');
const { wrappedDistance } = require('../utils/wrap');
const { clockAt } = require('./clock');
const { seasonAt } = require('./seasons');
const { lightAt } = require('./rhythm');
const { temperatureAt, weatherAt } = require('./climate');
const { canDrinkAt, createWaterGuide } = require('./water');
const { isCellPathable } = require('./agents');
const { wrap } = require('../utils/wrap');
const { createBehaviorScheduler } = require('./behaviorScheduler');
const { createReproduction } = require('./reproduction');
const { rememberEmptyFood, rememberVisibleFood, canRetryFood } = require('./foodMemory');
const { foodSearchHint } = require('./foodGuide');
const {
  decayNeeds,
  tickAction,
  beginActionIfArrived,
  pickUrgentNeed,
  pickMemoryTargetForType,
  NEED_TO_MEMORY_TYPE,
  GOAL_TO_ACTION,
} = require('./needs');

function createSimulation(world, onTick = () => {}, onFoodEvent = null) {

  const { config, agents, objects, perception, deaths } = world;
  const { simulation: simConfig } = config;
  const tickMs = simConfig.tickMs || 200;
  const rng = splitmix32(config.seed ^ 0x6d2b79f5);
  const behaviors = createBehaviorScheduler(world.behaviorCatalog, rng);
  const reproduction = createReproduction(world);
  const waterGuide = createWaterGuide(world.terrain, config);

  let tickCount = 0;
  let intervalId = null;
  let deathCount = 0;
  let worldId = randomUUID();
  // Wall-clock anchor for rendering between authoritative ticks. It is
  // intentionally reset when a restored world starts a new timer.
  let lastTickAt = null;

  // Helper function to calculate agent density in a given area
  function calculateAgentDensity(centerX, centerY, radius) {
    const { chunkIndex } = world;
    const bboxX = centerX - radius;
    const bboxY = centerY - radius;
    const bboxW = radius * 2 + 1;
    const bboxH = radius * 2 + 1;

    const chunks = chunkIndex.chunksInRect(bboxX, bboxY, bboxW, bboxH);
    let nearbyAgents = 0;

    for (const { cx, cy } of chunks) {
      const chunk = chunkIndex.getChunk(cx, cy);
      nearbyAgents += chunk.agentIds.length;
    }

    return nearbyAgents;
  }

  // Helper function to find alternative memory target of same type
  function pickAlternativeMemoryTarget(agent, memType, excludeId, canTarget) {
    const memories = agent.memory || [];
    const candidates = memories
      .filter(mem => mem.type === memType && mem.id !== excludeId)
      .filter(mem => mem.confidence > 0.3 && (!canTarget || canTarget(mem)))
      .sort((a, b) => b.confidence - a.confidence); // Sort by confidence

    // Return the highest confidence alternative, if any
    return candidates.length > 0 ? candidates[0] : null;
  }

  function tick() {
    lastTickAt = Date.now();
    tickCount++;

    // World-level timers (food expiry, regrowth, spread) run once per
    // tick regardless of agent state.
    objects.tickFoodLifecycle(tickCount);
    objects.tickRegrowth(tickCount);
    objects.tickFoodSpread(tickCount);

    // Snapshot the agent list so removals mid-tick don't reshape the
    // iteration. Dead agents are removed at the end of their update.
    const allAgents = agents.listAll();
    const toRemove = [];
    const ticksPerDay = simConfig.ticksPerDay || 360;

    for (const agent of allAgents) {
      // A lifespan is fixed at birth and saved with the agent. Check before
      // needs decay so the boundary tick always has one unambiguous cause.
      if (tickCount - agent.birthTick >= agent.lifespanDays * ticksPerDay) {
        agent.dead = true;
        toRemove.push({ id: agent.id, cause: 'old_age' });
        continue;
      }
      updateAgent(agent, world, tickCount);
      if (agent.dead) toRemove.push({ id: agent.id });
    }

    for (const { id, cause: ageCause } of toRemove) {
      const agent = agents.getById(id);
      if (agent) {
        // Determine cause of death
        let cause = ageCause || 'unknown';
        if (!ageCause && agent.hunger >= 1) cause = 'hunger';
        else if (!ageCause && agent.thirst >= 1) cause = 'thirst';
        else if (!ageCause && agent.tiredness >= 1) cause = 'tiredness';

        // Record death
        deaths.addDeath(id, tickCount, cause);
        onFoodEvent?.('agent_death', agent, tickCount, cause);
      }
      objects.removeAgentFromResources(id);
      agents.removeById(id);
      deathCount++;
    }

    // Newborns join after the adult update loop, so their first needs and
    // perception update happens on the next authoritative tick.
    reproduction.tick(tickCount);

    if (tickCount % 100 === 0) {
      const alive = agents.listAll().length;
      console.log(
        `[simulation] tick ${tickCount} - ${alive} alive, ${deathCount} deaths total`,
      );
    }
    onTick(tickCount);
  }

  // The named survival algorithms reuse established memory, water-guide and
  // pathfinding rules. Leisure choice is handled by the bounded scheduler.
  function pickSurvivalGoal(agent, urgent, currentTick, observedEmpty) {
    if (urgent.need === 'tiredness') {
      return { type: 'seek_rest', targetX: agent.x, targetY: agent.y };
    }
    const memType = NEED_TO_MEMORY_TYPE[urgent.need];
    const mayVisit = id => canRetryFood(agent, id, currentTick, observedEmpty);
    const canTarget = urgent.need === 'hunger' ? memory =>
      (memory.kind === 'cluster' ? memory.memberIds.some(mayVisit) : mayVisit(memory.id)) : null;
    const mem = pickMemoryTargetForType(agent, memType, canTarget);
    if (mem) {
      // Check agent density around target location
      const densityRadius = 10; // 10-cell radius for density check
      const nearbyAgents = calculateAgentDensity(mem.x, mem.y, densityRadius);

      // If area is too crowded (>5 agents), look for alternative or wander
      if (urgent.need === 'hunger' && nearbyAgents > 5) {
        // Try to find alternative memory of same type
        const altMem = pickAlternativeMemoryTarget(agent, memType, mem.id, canTarget);
        if (altMem) {
          return {
            type: urgent.goal,
            targetX: altMem.x,
            targetY: altMem.y,
            memoryId: altMem.id,
            memoryConfidence: altMem.confidence,
            guided: wrappedDistance(agent.x, agent.y, altMem.x, altMem.y,
              config.width, config.height) > 40,
          };
        }
        // No alternative found - wander away from crowded area
        return { type: urgent.goal, explore: true, avoidCrowd: true };
      }

      return {
        type: urgent.goal,
        targetX: mem.x,
        targetY: mem.y,
        memoryId: mem.id,
        memoryConfidence: mem.confidence,
        guided: wrappedDistance(agent.x, agent.y, mem.x, mem.y,
          config.width, config.height) > 40,
      };
    }
    if (urgent.need === 'thirst') {
      const hint = waterGuide.hintAt(agent.x, agent.y);
      if (hint) return { type: urgent.goal, targetX: hint.x, targetY: hint.y, guided: true };
    }
    if (urgent.need === 'hunger') {
      const hint = foodSearchHint(agent, currentTick, world);
      if (hint) {
        onFoodEvent?.('food_search_hint', agent, currentTick);
        return { type: urgent.goal, targetX: hint.x, targetY: hint.y, explore: true, guided: true };
      }
    }
    // No memory of a suitable resource — wander far to explore and
    // hopefully stumble into one. Pick a wider random hop.
    return { type: urgent.goal, explore: true };
  }

  function planExplorePath(agent, seekingWater, target = null, throughDistance = 0) {
    const path = [];
    const recent = new Set([`${agent.x}:${agent.y}`]);
    let x = agent.x;
    let y = agent.y;
    let direction = [Math.round(Math.cos(agent.facing)), Math.round(Math.sin(agent.facing))];
    for (let step = 0; step < 160; step++) {
      const current = world.terrain.cellAt(x, y);
      const choices = [];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = wrap(x + dx, config.width);
        const ny = wrap(y + dy, config.height);
        const next = world.terrain.cellAt(nx, ny);
        if (!isCellPathable(next, config.agents.deepWaterThreshold)) continue;
        const key = `${nx}:${ny}`;
        const towardTarget = target && wrappedDistance(nx, ny, target.x, target.y,
          config.width, config.height) < wrappedDistance(x, y, target.x, target.y,
          config.width, config.height);
        const weight = (recent.has(key) ? 0.2 : 4)
          + (direction[0] === dx && direction[1] === dy ? 60 : 0)
          + (seekingWater ? Math.max(0, current.height - next.height) * 10 : 0)
          + (towardTarget ? 70 : 0);
        choices.push({ x: nx, y: ny, dx, dy, weight, key });
      }
      if (!choices.length) break;
      let roll = rng() * choices.reduce((total, choice) => total + choice.weight, 0);
      const chosen = choices.find(choice => (roll -= choice.weight) <= 0) || choices.at(-1);
      x = chosen.x;
      y = chosen.y;
      direction = [chosen.dx, chosen.dy];
      path.push({ x, y });
      recent.add(chosen.key);
      if (recent.size > 64) recent.delete(recent.values().next().value);
      if (seekingWater && canDrinkAt(world.terrain, config, x, y)) break;
      // Pass through a forage region, then keep looking along the route.
      if (throughDistance && target
        && wrappedDistance(x, y, target.x, target.y, config.width, config.height) <= throughDistance) {
        target = null;
      }
    }
    return path;
  }

  function tryStartAction(agent, currentTick, completedRoute = false) {
    const goal = agent.currentGoal;
    const started = beginActionIfArrived(agent, objects, config, currentTick, world.terrain);
    if (!onFoodEvent || goal?.type !== 'seek_food') return started;
    if (started) {
      onFoodEvent(agent.state === 'waiting' ? 'queued_occupied' : 'food_action_started', agent, currentTick);
    } else if (goal.memoryId) {
      const distance = wrappedDistance(agent.x, agent.y, goal.targetX, goal.targetY, config.width, config.height);
      if (distance <= 1.5) {
        const target = objects.getById(goal.memoryId);
        const event = target?.type !== 'food' ? 'target_missing_at_arrival'
          : objects.isAvailable(target.id, currentTick) ? 'target_unusable_at_arrival' : 'target_depleted_at_arrival';
        onFoodEvent(event, agent, currentTick);
      } else if (completedRoute) {
        onFoodEvent('route_ended_short', agent, currentTick);
      }
    }
    return started;
  }

  function divertToVisibleFood(agent, visible, currentTick) {
    const source = visible?.find(item => item.type === 'food' && objects.isAvailable(item.id, currentTick));
    if (!source) return false;
    if (source.distance <= 1.5) {
      agents.setPath(agent, []);
      if (!tryStartAction(agent, currentTick)) return false;
    } else {
      const path = findPath(world, agent, source, { excludeAgentId: agent.id, maxNodes: 500 });
      if (!path?.length) return false;
      agent.currentGoal = { type: 'seek_food', targetX: source.x, targetY: source.y, memoryId: source.id };
      agents.setPath(agent, path);
    }
    onFoodEvent?.('food_spotted_on_search', agent, currentTick);
    return true;
  }

  function updateAgent(agent, world, currentTick) {
    // 1. Perception + memory always run first so behaviour uses fresh info.
    let visible;
    let observedEmpty;
    if (agent.state !== 'resting') {
      visible = perception.perceiveAgent(agent, currentTick);
      observedEmpty = rememberVisibleFood(agent, visible, objects, config, currentTick);
      updateAgentMemory(agent, visible, currentTick, world.config);
    }

    // 2. Needs decay. This may flip agent.dead = true; caller removes it
    //    from the store after this function returns.
    const temperatureC = temperatureAt(config, world.terrain.cellAt(agent.x, agent.y).height,
      currentTick, agent.y);
    decayNeeds(agent, config, temperatureC);
    if (agent.dead) return;

    const urgent = pickUrgentNeed(agent, config, currentTick, temperatureC);
    // Sample across both phases of the two-tick movement cadence.
    if (onFoodEvent && currentTick % 13 === 0 && agent.hunger >= config.survival.hungerThreshold) {
      onFoodEvent('hungry_sample', agent, currentTick, { visible, need: urgent?.need });
    }
    const active = agent.behaviorState && world.behaviorCatalog.get(agent.behaviorState.id);
    // Once a carried meal starts, finish its short action so a partial meal
    // cannot restore hunger while leaving the same fruit available to eat again.
    const preempt = agent.state !== 'eating_carried' && active && ((active.kind === 'leisure' && urgent)
      || (active.kind === 'survival' && urgent && urgent.goal !== active.id
        && (active.interrupt === 'more_urgent'
          || (active.interrupt === 'fatal_need' && urgent.need !== 'tiredness')))
      || behaviors.timedOut(agent, currentTick));
    const foodGoal = agent.currentGoal;
    const abandonEmptyRoute = foodGoal?.type === 'seek_food' && foodGoal.memoryId
      && agent.pathIndex < agent.path.length && observedEmpty?.has(foodGoal.memoryId);
    if (preempt || abandonEmptyRoute || (!active && urgent && foodGoal?.type === 'wander')) {
      if (abandonEmptyRoute) onFoodEvent?.('depleted_route_abandoned', agent, currentTick);
      if (active?.id === 'seek_food') onFoodEvent?.('food_goal_interrupted', agent, currentTick);
      behaviors.finish(agent, currentTick);
      objects.removeAgentFromResources(agent.id);
      agent.actionTargetId = null;
      agent.actionTicksRemaining = 0;
      agent.currentGoal = null;
      agents.setPath(agent, []);
    }
    if (agent.behaviorState && world.behaviorCatalog.get(agent.behaviorState.id).algorithm === 'sequence') {
      behaviors.tickSequence(agent, currentTick);
      return;
    }

    // 3. If the agent is mid-action (eat/drink/rest), tick it. Skip goal
    //    selection entirely this tick regardless of completion.
    if (
      agent.state === 'eating'
      || agent.state === 'eating_carried'
      || agent.state === 'collecting_food'
      || agent.state === 'drinking'
      || agent.state === 'resting'
    ) {
      if (agent.state === 'resting' && (agent.thirst >= 0.8 || agent.hunger >= 0.8)) {
        agent.state = 'idle';
        agent.currentAction = null;
        agent.currentGoal = null;
        agent.actionTicksRemaining = 0;
      } else {
        tickAction(agent, objects, config, currentTick, world.terrain, onFoodEvent);
        return;
      }
    }

    // 3b. If the agent is waiting, check if they can now use the resource
    if (agent.state === 'waiting') {
      if (agent.currentGoal && (agent.currentGoal.type === 'seek_water'
        || agent.currentGoal.type === 'seek_rest')) {
        objects.removeAgentFromResources(agent.id);
        agent.state = 'idle';
        agent.currentAction = null;
        agent.actionTargetId = null;
        agent.currentGoal = null;
        return;
      }
      const target = agent.actionTargetId && objects.getById(agent.actionTargetId);
      const actionState = agent.currentGoal && GOAL_TO_ACTION[agent.currentGoal.type];
      const valid = target && actionState
        && wrappedDistance(agent.x, agent.y, target.x, target.y, config.width, config.height) <= 1.5
        && (target.type !== 'food' || objects.isAvailable(target.id, currentTick));
      if (!valid) {
        const depleted = target?.type === 'food' && !objects.isAvailable(target.id, currentTick);
        if (depleted) rememberEmptyFood(agent, target.id, config, currentTick);
        if (onFoodEvent && agent.currentGoal?.type === 'seek_food') {
          const event = depleted ? 'depleted_while_queued' : 'queue_target_lost';
          onFoodEvent(event, agent, currentTick);
        }
        objects.removeAgentFromResources(agent.id);
        agent.state = 'idle';
        agent.currentAction = null;
        agent.currentGoal = null;
        agent.actionTargetId = null;
      } else if (objects.tryAcquireResource(agent.id, target.id)) {
        const actualAction = actionState === 'collecting_food' && !objects.isFruitSource(target.id)
          ? 'eating' : actionState;
        agent.state = actualAction;
        agent.currentAction = actualAction;
        agent.actionTicksRemaining = actualAction === 'collecting_food' ? 1 : config.survival.actionTicks;
        if (actionState === 'collecting_food') onFoodEvent?.('food_action_started', agent, currentTick);
      }
      return;
    }

    // 4. If a path is in progress, advance one step. On arrival, see if
    //    the goal was a seek_* and try to begin the matching action.
    if (agent.path && agent.path.length > 0 && agent.pathIndex < agent.path.length) {
      if (urgent?.need === 'hunger' && foodGoal?.type === 'seek_food' && foodGoal.explore && !foodGoal.avoidCrowd
        && !agent.movementStartPos && !agent.inventory?.length && divertToVisibleFood(agent, visible, currentTick)) return;
      agents.stepAgent(agent, currentTick);
      const arrived = agent.pathIndex >= agent.path.length;
      if (arrived) {
        if (tryStartAction(agent, currentTick, true)) {
          return; // Action started; ready to tick next turn.
        }
        // Arrived but no matching object (e.g. memory was stale or food
        // got depleted before we got here). Clear the goal so idle logic
        // can pick a fresh one next tick.
        if (agent.currentGoal?.memoryId && !agent.currentGoal.guided) {
          agent.memory = agent.memory.filter(m => m.id !== agent.currentGoal.memoryId);
        }
        agent.currentGoal = null;
        behaviors.finish(agent, currentTick);
      }
      return;
    }

    // 5. Select a survival policy or a weighted leisure behavior. Every
    // sequence step consumes this tick; path planning is a bounded operation
    // and movement begins on a later tick.
    if (agent.behaviorState) behaviors.finish(agent, currentTick);
    let goal;
    if (urgent) {
      behaviors.start(agent, urgent.goal, currentTick);
      if (urgent.need === 'hunger' && agent.inventory?.length) {
        agent.currentGoal = null;
        agent.state = 'eating_carried';
        agent.currentAction = 'eating_carried';
        agent.actionTargetId = null;
        agent.actionTicksRemaining = config.survival.actionTicks;
        return;
      }
      goal = pickSurvivalGoal(agent, urgent, currentTick, observedEmpty);
      if (onFoodEvent && urgent.need === 'hunger') {
        onFoodEvent('food_goal_selected', agent, currentTick, { goal });
      }
    } else {
      const def = behaviors.selectLeisure(agent, currentTick);
      behaviors.start(agent, def.id, currentTick);
      if (def.algorithm === 'sequence') {
        behaviors.tickSequence(agent, currentTick);
        return;
      }
      goal = { type: 'wander', explore: true };
    }

    if (goal.type === 'seek_rest' || goal.type === 'seek_food'
      || (goal.type === 'seek_water'
        && canDrinkAt(world.terrain, config, agent.x, agent.y))) {
      agent.currentGoal = goal;
      if (tryStartAction(agent, currentTick)) return;
    }

    const path = goal.explore || goal.guided ? planExplorePath(agent, goal.type === 'seek_water',
      goal.guided ? { x: goal.targetX, y: goal.targetY } : null, goal.explore && goal.guided ? 8 : 0)
      : findPath(
        world,
        { x: agent.x, y: agent.y },
        { x: goal.targetX, y: goal.targetY },
        { excludeAgentId: agent.id, maxNodes: 5000 }
      );
    if (path && path.length > 0) {
      if (goal.explore) {
        goal.targetX = path.at(-1).x;
        goal.targetY = path.at(-1).y;
      }
      agent.currentGoal = goal;
      agents.setPath(agent, path);
    } else {
      // Pathfinding failed — stay idle, don't latch a goal we can't reach.
      if (onFoodEvent && goal.type === 'seek_food') {
        if (goal.explore || goal.guided) onFoodEvent('exploration_blocked', agent, currentTick);
        else if (path === null) onFoodEvent('target_path_failed', agent, currentTick);
      }
      if (goal.memoryId) agent.memory = agent.memory.filter(m => m.id !== goal.memoryId);
      agent.currentGoal = null;
      agent.currentAction = null;
      behaviors.finish(agent, currentTick);
      behaviors.start(agent, 'idle', currentTick);
      behaviors.tickSequence(agent, currentTick);
    }
  }

  function start() {
    if (!intervalId) {
      lastTickAt = Date.now();
      intervalId = setInterval(tick, tickMs);
    }
  }
  function stop() {
    if (intervalId) clearInterval(intervalId);
    intervalId = null;
  }
  function snapshot() { return { tickCount, deathCount, rngState: rng.getState(), worldId,
    ...reproduction.snapshot() }; }
  function restore(state) {
    tickCount = state.tickCount;
    deathCount = state.deathCount;
    rng.setState(state.rngState);
    worldId = state.worldId || randomUUID();
    reproduction.restore(state);
  }

  function getStatus() {
    return {
      tickCount,
      tickMs,
      clock: clockAt(tickCount, simConfig.ticksPerDay || 360),
      season: seasonAt(tickCount, simConfig.ticksPerDay || 360),
      light: lightAt(tickCount, simConfig.ticksPerDay || 360),
      temperatureC: Math.round(temperatureAt(config, config.terrain.seaLevel, tickCount) * 10) / 10,
      weather: weatherAt(config, tickCount).type,
      lastTickAt,
      agentCount: agents.listAll().length,
      deathCount,
      birthCount: reproduction.getBirthCount(),
      populationCap: reproduction.getPopulationCap(),
      worldId,
    };
  }

  return {
    getStatus,
    tick, start, stop, snapshot, restore,
  };
}

module.exports = { createSimulation };
