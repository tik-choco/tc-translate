// The page's one shared mist node, provided by @tik-choco/mistseed. AI rooms,
// MCP rooms and storage all use it. Always import the node from this file:
// configureNode() has to run before anything reads the node or its id.
import { createSharedMistaiNode } from '@tik-choco/mistseed/mistai'
import { configureNode } from '@tik-choco/mistseed/node'
import { captureMistBuildInfo, markMistLoadError } from './mistBuildInfo'

/** sessionStorage key: every tab is its own peer and keeps its id across reloads. */
export const NODE_ID_STORAGE_KEY = 'tc-translate-mistllm-node-id-v1'

configureNode({
  app: 'tc-translate',
  nodeIdKey: NODE_ID_STORAGE_KEY,
  onReady: () => { captureMistBuildInfo() },
  onError: () => { markMistLoadError() },
})

export * from '@tik-choco/mistseed/node'
export { createSharedMistaiNode }
