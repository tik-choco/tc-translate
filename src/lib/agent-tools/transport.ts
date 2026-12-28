import { EVENT_RAW, EVENT_PEER_CONNECTED, EVENT_PEER_DISCONNECTED, getPersistentNodeId } from '@tik-choco/mistai'
import type { MistTransport } from '@tik-choco/mistlib-mcp'
import { createSharedMistNode } from '../mistNodeShared'
import { NODE_ID_STORAGE_KEY } from '../network'

// Each handle owns exactly one room: mistai's shared handle sends to every
// room it has joined, and already multiplexes the single real MistNode.
export function createAgentTransport(): MistTransport {
  const selfNodeId = getPersistentNodeId(NODE_ID_STORAGE_KEY)
  const rooms = new Map<string, { node: ReturnType<typeof createSharedMistNode>; ready: Promise<void> }>()
  const messages = new Set<Parameters<MistTransport['onMessage']>[0]>()
  const peers = new Set<Parameters<MistTransport['onPeer']>[0]>()
  return {
    selfNodeId,
    join(room) {
      const existing = rooms.get(room)
      if (existing) return existing.ready
      const node = createSharedMistNode(selfNodeId)
      const entry = { node, ready: Promise.resolve() }
      rooms.set(room, entry)
      entry.ready = (async () => {
        await node.init()
        if (rooms.get(room) !== entry) { node.leaveRoom(); throw new Error('Room released') }
        node.onEvent((event, from, payload) => {
          if (rooms.get(room) !== entry || !from) return
          if (event === EVENT_RAW) {
            const bytes = payload instanceof Uint8Array ? payload : payload instanceof ArrayBuffer
              ? new Uint8Array(payload) : ArrayBuffer.isView(payload)
                ? new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength) : undefined
            if (bytes) for (const cb of messages) cb(room, from, bytes)
          } else if (event === EVENT_PEER_CONNECTED || event === EVENT_PEER_DISCONNECTED) {
            for (const cb of peers) cb(room, from, event === EVENT_PEER_CONNECTED)
          }
        })
        await node.joinRoom(room)
        if (rooms.get(room) !== entry) throw new Error('Room released')
      })().catch(error => {
        if (rooms.get(room) === entry) rooms.delete(room)
        node.leaveRoom()
        throw error
      })
      return entry.ready
    },
    leave(room) {
      const entry = rooms.get(room)
      rooms.delete(room)
      entry?.node.leaveRoom()
    },
    async send(room, to, bytes) {
      const entry = rooms.get(room)
      if (!entry || !to) throw new Error('Room or destination unavailable')
      await entry.ready
      if (rooms.get(room) !== entry) throw new Error('Room released')
      entry.node.sendMessage(to, bytes, 0)
    },
    onMessage(cb) { messages.add(cb); return () => { messages.delete(cb) } },
    onPeer(cb) { peers.add(cb); return () => { peers.delete(cb) } },
  }
}
