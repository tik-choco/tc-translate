import assert from 'node:assert/strict'
import { test } from 'node:test'

test('enables room consumer failover by default', async t => {
  const createSharedMistaiNode = t.mock.fn(() => 'handle')
  t.mock.module(new URL('../src/lib/mistNodeShared.ts', import.meta.url).href, {
    namedExports: { createSharedMistaiNode, currentNodeId: () => 'tab-node', NODE_ID_STORAGE_KEY: 'node-id-key' },
  })
  const createRoomConsumers = t.mock.fn(() => ({}))
  t.mock.module('@tik-choco/mistai', {
    namedExports: { createRoomConsumers, formatMistaiError: () => {}, MESSAGES_JA: {} },
  })
  await import('../src/lib/network.ts')
  assert.equal(createRoomConsumers.mock.callCount(), 1)
  const [scope, options] = createRoomConsumers.mock.calls[0].arguments
  assert.equal(scope('tab-node'), 'handle')
  assert.deepEqual(createSharedMistaiNode.mock.calls[0].arguments, ['tab-node'])
  assert.equal(options.nodeId, 'tab-node')
  assert.equal(options.retry, true)
})
