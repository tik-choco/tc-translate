import { createRoomConsumers, formatMistaiError, MESSAGES_JA } from '@tik-choco/mistai'
import { createSharedMistaiNode, currentNodeId, NODE_ID_STORAGE_KEY } from './mistNodeShared'

export const rooms = createRoomConsumers(id => createSharedMistaiNode(id), {
  nodeId: currentNodeId(),
  nodeIdStorageKey: NODE_ID_STORAGE_KEY, requestTimeoutMs: 120_000, providerWaitTimeoutMs: 30_000,
  retry: true,
})
export const { roomConsumer, disconnectRoom, requestRoomChat: requestNetworkChat,
  requestRoomTts: requestNetworkTts, requestRoomStt: requestNetworkStt,
  requestRoomOpenAi: requestNetworkOpenAi } = rooms
export type { ConsumerStatus, ConsumerStatusListener } from '@tik-choco/mistai'

export function localizeNetworkError(err: unknown, fallback: string): string { return formatMistaiError(err, MESSAGES_JA, fallback) }
