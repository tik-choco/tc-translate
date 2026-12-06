import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  LOCAL_RELAY_URL,
  createSignalingFallbackNode,
  nostrFallbackConfig,
} from '../src/lib/mistSignalingFallback.ts'

// What the web wrapper throws when the engine returns false for a config.
const rejection = () => new Error('mistlib-wasm rejected MistNode options.')

function fakeEngine(initError) {
  const nodes = []
  const createNode = config => {
    const node = {
      config,
      rooms: [],
      async init() {
        const error = initError(config.signaling.mode)
        if (error) throw error
      },
      onEvent(handler) { this.handler = handler },
      joinRoom(roomId) { this.rooms.push(roomId) },
      leaveRoom() {},
      sendMessage() {},
    }
    nodes.push(node)
    return node
  }
  return { nodes, createNode }
}

const fallbackConfig = () => nostrFallbackConfig({
  probeLocalRelay: async () => true,
  loadRelayList: async () => assert.fail('public list is not needed'),
})

test('the pinned engine knows nostr_auto', () => {
  const wasm = new URL('mistlib_wasm_bg.wasm', import.meta.resolve('@tik-choco/mistlib'))
  assert.ok(readFileSync(wasm).includes('nostr_auto'))
})

test('an accepted nostr_auto config is kept', async () => {
  const { nodes, createNode } = fakeEngine(() => null)
  const node = createSignalingFallbackNode(createNode, () => assert.fail('must not switch'))
  await node.init()
  assert.equal(nodes.length, 1)
  assert.equal(nodes[0].config.signaling.mode, 'nostr_auto')
})

test('a rejected nostr_auto config switches to nostr and keeps the event handler', async t => {
  t.mock.method(console, 'warn', () => {})
  const { nodes, createNode } = fakeEngine(mode => mode === 'nostr_auto' ? rejection() : null)
  const node = createSignalingFallbackNode(createNode, fallbackConfig)
  const handler = () => {}
  node.onEvent(handler)
  await node.init()
  node.joinRoom('room')
  assert.deepEqual(nodes.map(n => n.config.signaling.mode), ['nostr_auto', 'nostr'])
  assert.equal(nodes[1].config.signaling.nostr.relays[0], LOCAL_RELAY_URL)
  assert.equal(nodes[1].handler, handler)
  assert.deepEqual(nodes[1].rooms, ['room'])
})

test('a second rejection reports a clear error without switching again', async t => {
  t.mock.method(console, 'warn', () => {})
  const { nodes, createNode } = fakeEngine(rejection)
  const node = createSignalingFallbackNode(createNode, fallbackConfig)
  await assert.rejects(node.init(), /both nostr_auto and nostr mode/)
  await assert.rejects(node.init(), /both nostr_auto and nostr mode/)
  assert.equal(nodes.length, 2)
})

test('other initialization failures do not switch the signaling mode', async () => {
  const { nodes, createNode } = fakeEngine(() => new Error('wasm download failed'))
  const node = createSignalingFallbackNode(createNode, () => assert.fail('must not switch'))
  await assert.rejects(node.init(), /wasm download failed/)
  assert.equal(nodes.length, 1)
})

test('the nostr fallback lists the local relay first and uses it alone when reachable', async () => {
  assert.deepEqual((await fallbackConfig()).signaling.nostr.relays, [LOCAL_RELAY_URL])

  const unreachable = loadRelayList => nostrFallbackConfig({ probeLocalRelay: async () => false, loadRelayList })
  const listed = await unreachable(async () => ({ relays: ['wss://a.example', { url: 'wss://b.example' }, 'https://no'] }))
  assert.deepEqual(listed.signaling.nostr.relays, [LOCAL_RELAY_URL, 'wss://a.example', 'wss://b.example'])

  // Without a public list, the engine must stay free to load its own.
  const unlisted = await unreachable(async () => { throw new Error('offline') })
  assert.deepEqual(unlisted.signaling.nostr.relays, [])
})
