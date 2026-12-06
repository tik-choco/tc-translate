import { createSharedNodeScope } from '@tik-choco/mistai'
import { MistNode } from '@tik-choco/mistlib-web'
import { captureMistBuildInfo, markMistLoadError } from './mistBuildInfo'
import { createSignalingFallbackNode } from './mistSignalingFallback'

export const createSharedMistNode = createSharedNodeScope(nodeId => {
  const node = createSignalingFallbackNode(config => new MistNode(nodeId, config))
  const init = node.init.bind(node)
  node.init = async () => {
    try { await init(); captureMistBuildInfo() }
    catch (error) { markMistLoadError(); throw error }
  }
  return node
})

// Storage uses the same node identity and initialization as AI rooms.
export async function ensureSharedMistNodeReady(nodeId: string): Promise<void> {
  const handle = createSharedMistNode(nodeId)
  await handle.init()
  handle.leaveRoom()
}
