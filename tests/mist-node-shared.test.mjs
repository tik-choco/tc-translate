import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { after, test } from 'node:test'
import { Network, EVENT_RAW } from '@tik-choco/mistai'
import {
  EVENT_AOI_ENTERED,
  EVENT_AOI_LEFT,
  EVENT_PEER_CONNECTED,
  EVENT_PEER_DISCONNECTED,
} from '@tik-choco/mistlib-web'

class TestMistNode {
  static instance
  static count = 0
  constructor(nodeId, config) {
    TestMistNode.instance = this
    TestMistNode.count++
    this.nodeId = nodeId
    this.config = config
    this.sent = []
    this.left = []
  }
  async init() { this.initialized = true }
  setConfig() {}
  onEvent(handler) { this.handler = handler }
  joinRoom(roomId) { this.roomId = roomId }
  leaveRoom(roomId) { this.leftRoom = roomId; this.left.push(roomId) }
  sendMessage(to, payload, delivery, room) { this.sent.push({ to, payload, delivery, room }) }
}
globalThis.__sharedNodeTestMistNode = TestMistNode
const diagnosticsUrl = new URL('../src/lib/mistBuildInfo.ts', import.meta.url).href
const wrapperUrl = import.meta.resolve('@tik-choco/mistlib-web')
const hooks = registerHooks({
  resolve(specifier, context, next) {
    // The app and mistseed both have to get the test node.
    if (specifier === '@tik-choco/mistlib-web' && /\/src\/|\/mistseed\//.test(context.parentURL)) {
      return { url: 'test-mist-node:wrapper', shortCircuit: true }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url === 'test-mist-node:wrapper') return { format: 'module', shortCircuit: true,
      source: `export * from ${JSON.stringify(wrapperUrl)}; export const MistNode = globalThis.__sharedNodeTestMistNode;` }
    if (url === diagnosticsUrl) return { format: 'module', shortCircuit: true,
      source: 'export function captureMistBuildInfo() {} export function markMistLoadError() {}' }
    return next(url, context)
  },
})
const { createSharedMistaiNode, currentNodeId, ensureNode } = await import('../src/lib/mistNodeShared.ts')
const { createAgentTransport } = await import('../src/lib/agent-tools/transport.ts')
// mistseed loads the wrapper on first use, so the hooks stay until the end.
after(() => hooks.deregister())

test('shared node uses nostr_auto and routes peer events only for its room', async () => {
  const received = []
  const network = new Network({
    nodeId: currentNodeId(),
    createNode: createSharedMistaiNode,
    callbacks: {
      onPeerConnected: id => received.push(['connected', id]),
      onPeerDisconnected: id => received.push(['disconnected', id]),
    },
  })
  await network.join('room')
  const node = TestMistNode.instance
  // Versions before mistseed used these values. Changing any of them splits the rooms.
  assert.deepEqual(node.config.signaling, {
    mode: 'nostr_auto',
    nostr: {
      relays: [], discoveryKind: 25049, messageKind: 25050, ttlSeconds: 600,
      inviteSalt: 'tik-choco-v1', inviteCode: 'tik-choco-public-v1',
    },
  })
  assert.equal(node.roomId, 'room')
  const bytes = text => new TextEncoder().encode(text)
  node.handler(EVENT_PEER_CONNECTED, 'peer', bytes('joined'), 'room')
  node.handler(EVENT_AOI_ENTERED, 'other', bytes('entered'), 'room')
  node.handler(EVENT_AOI_LEFT, 'other', bytes('left'), 'room')
  node.handler(EVENT_PEER_CONNECTED, 'other-room-peer', bytes('joined'), 'other-room')
  node.handler(EVENT_PEER_DISCONNECTED, 'peer', bytes('left'), 'room')
  assert.deepEqual(received, [['connected', 'peer'], ['disconnected', 'peer']])
  network.destroy()
  assert.equal(node.leftRoom, 'room')
})

test('agent transport reuses the real node and sends and receives only in its own room', async () => {
  const other = createSharedMistaiNode(currentNodeId())
  await other.init()
  await other.joinRoom('ai-room')
  const existing = TestMistNode.instance
  const transport = createAgentTransport()
  const received = []
  const peers = []
  const off = transport.onMessage((room, from, bytes) => received.push([room, from, [...bytes]]))
  const offPeer = transport.onPeer((room, from, connected) => peers.push([room, from, connected]))
  await transport.join('mcp-room')
  assert.equal(TestMistNode.instance, existing)
  assert.equal(transport.selfNodeId, existing.nodeId)
  const bytes = new Uint8Array([1, 2, 3])
  await transport.send('mcp-room', 'gateway', bytes)
  assert.deepEqual(existing.sent.at(-1), { to: 'gateway', payload: bytes, delivery: 0, room: 'mcp-room' })
  existing.handler(EVENT_RAW, 'gateway', bytes, 'ai-room')
  existing.handler(EVENT_RAW, 'gateway', bytes, 'mcp-room')
  existing.handler(EVENT_PEER_CONNECTED, 'gateway', bytes, 'mcp-room')
  existing.handler(EVENT_PEER_DISCONNECTED, 'gateway', bytes, 'mcp-room')
  assert.deepEqual(received, [['mcp-room', 'gateway', [1, 2, 3]]])
  assert.deepEqual(peers, [['mcp-room', 'gateway', true], ['mcp-room', 'gateway', false]])
  transport.leave('mcp-room')
  assert.equal(existing.leftRoom, 'mcp-room')
  await assert.rejects(async () => transport.send('mcp-room', 'gateway', bytes))
  other.sendMessage('provider', bytes, 0)
  assert.equal(existing.sent.at(-1).room, 'ai-room')
  // The other way round: leaving the AI room keeps the MCP room.
  await transport.join('mcp-room')
  const left = existing.left.length
  other.leaveRoom()
  assert.deepEqual(existing.left.slice(left), ['ai-room'])
  await transport.send('mcp-room', 'gateway', bytes)
  assert.equal(existing.sent.at(-1).room, 'mcp-room')
  transport.leave('mcp-room')
  assert.equal(TestMistNode.count, 1)
  off()
  offPeer()
})

test('storage starts the same node instead of a second one', async () => {
  assert.equal(await ensureNode(), TestMistNode.instance)
  assert.equal(TestMistNode.count, 1)
})
