import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

test('enables room consumer failover by default', async t => {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('.') && context.parentURL?.includes('/src/') && !/\.[a-z]+$/i.test(specifier)) {
        return next(`${specifier}.ts`, context)
      }
      return next(specifier, context)
    },
  })
  t.after(() => hooks.deregister())
  const createSharedMistNode = () => {}
  t.mock.module(new URL('../src/lib/mistNodeShared.ts', import.meta.url).href, {
    namedExports: { createSharedMistNode },
  })
  const createRoomConsumers = t.mock.fn(() => ({}))
  t.mock.module('@tik-choco/mistai', {
    namedExports: { createRoomConsumers, formatMistaiError: () => {}, MESSAGES_JA: {} },
  })
  await import('../src/lib/network.ts')
  assert.equal(createRoomConsumers.mock.callCount(), 1)
  const [scope, options] = createRoomConsumers.mock.calls[0].arguments
  assert.equal(scope, createSharedMistNode)
  assert.equal(options.retry, true)
})
