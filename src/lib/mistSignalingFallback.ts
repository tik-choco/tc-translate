// Engines older than the `nostr_auto` signaling mode reject the whole config.
// The app can be built against such an engine (the deploy installs published
// versions over the lock), so switch to `nostr` mode once when that happens.
// Kept apart from mistSignaling.ts, which is a vendored copy.
import type { MistNodeLike } from '@tik-choco/mistai'
import { mistSignalingConfig, type MistSignalingConfig } from './mistSignaling'

export const LOCAL_RELAY_URL = 'ws://127.0.0.1:7777'
// The list mistlib itself loads when `relays` is empty.
const RELAY_LIST_URL = 'https://data.tik-choco.com/server/relays.json'
const LOCAL_PROBE_TIMEOUT_MS = 1_000
const RELAY_LIST_TIMEOUT_MS = 5_000

export type NostrFallbackConfig = {
  signaling: { mode: 'nostr'; nostr: MistSignalingConfig['signaling']['nostr'] }
}

type FallbackSources = {
  probeLocalRelay: () => Promise<boolean>
  loadRelayList: () => Promise<unknown>
}

function probeLocalRelay(): Promise<boolean> {
  return new Promise(resolve => {
    let socket: WebSocket
    try { socket = new WebSocket(LOCAL_RELAY_URL) }
    catch { resolve(false); return }
    const finish = (reachable: boolean) => {
      clearTimeout(timer)
      socket.onopen = socket.onerror = null
      socket.close()
      resolve(reachable)
    }
    const timer = setTimeout(() => finish(false), LOCAL_PROBE_TIMEOUT_MS)
    socket.onopen = () => finish(true)
    socket.onerror = () => finish(false)
  })
}

async function loadRelayList(): Promise<unknown> {
  const response = await fetch(RELAY_LIST_URL, { signal: AbortSignal.timeout(RELAY_LIST_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`relay list request failed: ${response.status}`)
  return response.json()
}

// Accepts an array, or an object holding one, of URLs or `{ url }` entries.
function relayUrls(list: unknown): string[] {
  const record = (list ?? {}) as Record<string, unknown>
  const entries = Array.isArray(list)
    ? list
    : ['relays', 'servers', 'nostrRelays', 'nostr'].map(key => record[key]).find(Array.isArray) ?? []
  return (entries as unknown[]).flatMap(entry => {
    const url = typeof entry === 'string' ? entry : (entry as { url?: unknown } | null)?.url
    return typeof url === 'string' && /^wss?:\/\//.test(url) ? [url] : []
  })
}

/**
 * `nostr` mode connects to every listed relay at once, so keep the local-first
 * behaviour here: list only the local relay when it answers. Otherwise list it
 * ahead of the public relays. If the public list cannot be read, leave `relays`
 * empty so the engine can load it; listing only the unreachable local relay
 * would cut off every peer.
 */
export async function nostrFallbackConfig(
  sources: FallbackSources = { probeLocalRelay, loadRelayList },
): Promise<NostrFallbackConfig> {
  const { nostr } = mistSignalingConfig().signaling
  let relays = [LOCAL_RELAY_URL]
  if (!await sources.probeLocalRelay()) {
    const publicRelays = relayUrls(await sources.loadRelayList().catch(() => []))
    relays = publicRelays.length ? [...new Set([...relays, ...publicRelays])] : []
  }
  return { signaling: { mode: 'nostr', nostr: { ...nostr, relays } } }
}

// The web wrapper reports an engine-side config rejection only with this
// generic message; the "unknown variant" detail goes to the console.
function isConfigRejection(error: unknown): boolean {
  return /rejected MistNode options|unknown variant/i.test(String(error))
}

/** A mist node that starts with `nostr_auto` and switches to `nostr` at most once. */
export function createSignalingFallbackNode(
  createNode: (config: MistSignalingConfig | NostrFallbackConfig) => MistNodeLike,
  fallbackConfig: () => Promise<NostrFallbackConfig> = nostrFallbackConfig,
): MistNodeLike {
  let node = createNode(mistSignalingConfig())
  let handler: Parameters<MistNodeLike['onEvent']>[0] | undefined
  let switched = false

  async function init(): Promise<void> {
    try {
      await node.init()
    } catch (error) {
      if (!isConfigRejection(error)) throw error
      if (switched) {
        throw new Error(`mistlib rejected the signaling settings in both nostr_auto and nostr mode: ${String(error)}`, { cause: error })
      }
      console.warn('mistlib rejected nostr_auto signaling; retrying once in nostr mode.', error)
      node = createNode(await fallbackConfig())
      switched = true
      if (handler) node.onEvent(handler)
      await init()
    }
  }

  const proxy: MistNodeLike = {
    init,
    onEvent(next) { handler = next; node.onEvent(next) },
    joinRoom: roomId => node.joinRoom(roomId),
    leaveRoom: roomId => node.leaveRoom(roomId),
    sendMessage: (toId, payload, delivery, roomId) => node.sendMessage(toId, payload, delivery, roomId),
  }
  // Optional on the interface: expose it only when the real node has it.
  if (node.joinRoomAsync) proxy.joinRoomAsync = roomId => node.joinRoomAsync!(roomId)
  return proxy
}
