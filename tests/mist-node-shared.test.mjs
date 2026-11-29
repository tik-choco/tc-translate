import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { Network, getPersistentNodeId, EVENT_RAW } from '@tik-choco/mistai'
import {
  EVENT_AOI_ENTERED,
  EVENT_AOI_LEFT,
  EVENT_PEER_CONNECTED,
  EVENT_PEER_DISCONNECTED,
} from '@tik-choco/mistlib-web'

class TestMistNode {
  static instance
  constructor(nodeId) { TestMistNode.instance = this; this.nodeId = nodeId; this.sent = [] }
  async init() {}
  onEvent(handler) { this.handler = handler }
  joinRoom(roomId) { this.roomId = roomId }
  leaveRoom(roomId) { this.leftRoom = roomId }
  sendMessage(to, payload, delivery, room) { this.sent.push({ to, payload, delivery, room }) }
}
globalThis.__sharedNodeTestMistNode = TestMistNode
const diagnosticsUrl = new URL('../src/lib/mistBuildInfo.ts', import.meta.url).href
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@tik-choco/mistlib-web' && context.parentURL?.includes('/src/')) {
      return { url: 'test-mist-node:wrapper', shortCircuit: true }
    }
    if (specifier.startsWith('.') && context.parentURL?.includes('/src/') && !/\.[a-z]+$/i.test(specifier)) {
      specifier += '.ts'
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url === 'test-mist-node:wrapper') return { format: 'module', shortCircuit: true,
      source: 'export const MistNode = globalThis.__sharedNodeTestMistNode;' }
    if (url === diagnosticsUrl) return { format: 'module', shortCircuit: true,
      source: 'export function captureMistBuildInfo() {} export function markMistLoadError() {}' }
    return next(url, context)
  },
})
const { createSharedMistNode } = await import('../src/lib/mistNodeShared.ts')
const { createAgentTransport } = await import('../src/lib/agent-tools/transport.ts')
const { NODE_ID_STORAGE_KEY } = await import('../src/lib/network.ts')
hooks.deregister()

test('shared node routes peer events for its room and ignores AOI events', async () => {
  const received = []
  const network = new Network({
    nodeId: getPersistentNodeId(NODE_ID_STORAGE_KEY),
    createNode: createSharedMistNode,
    callbacks: {
      onPeerConnected: id => received.push(['connected', id]),
      onPeerDisconnected: id => received.push(['disconnected', id]),
    },
  })
  await network.join('room')
  const node = TestMistNode.instance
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
  const other = createSharedMistNode(getPersistentNodeId(NODE_ID_STORAGE_KEY))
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
  await assert.rejects(transport.send('mcp-room', 'gateway', bytes))
  other.sendMessage('provider', bytes, 0)
  assert.equal(existing.sent.at(-1).room, 'ai-room')
  other.leaveRoom()
  off()
  offPeer()
})
