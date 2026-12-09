'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { buildConfig } = require('../src/config/worldConfig');
const { updateAgentMemory } = require('../src/world/memory');

test('new cluster IDs are stable when cloned agent memories resume independently', () => {
  const base = buildConfig();
  const config = { ...base, perception: { ...base.perception, clusterRadius: 4, clusterMinCount: 2 } };
  const before = { id: 'a-1', memory: [], traits: { memoryCapacity: 50, memoryDecayRate: 0.02 } };
  const visible = [
    { type: 'tree', id: 't-0-0-1', x: 10, y: 10 },
    { type: 'tree', id: 't-0-0-2', x: 11, y: 10 },
    { type: 'tree', id: 't-0-0-3', x: 30, y: 30 },
    { type: 'tree', id: 't-0-0-4', x: 31, y: 30 },
  ];
  const original = structuredClone(before);
  const restored = structuredClone(before);
  updateAgentMemory(original, visible, 100, config);
  updateAgentMemory(restored, visible, 100, config);
  assert.equal(original.memory.length, 2);
  assert.ok(original.memory.every(entry => entry.kind === 'cluster'));
  assert.notEqual(original.memory[0].id, original.memory[1].id);
  assert.deepEqual(restored.memory, original.memory);
});
