import type { MistTransport } from '@tik-choco/mistlib-mcp'
import { fromMistseed } from '@tik-choco/mistseed/mistlib-mcp/mistseed'
import * as node from '../mistNodeShared'

// MCP rooms share the page's node with the AI rooms, but hold their own leases:
// leaving one never leaves the other.
export function createAgentTransport(): MistTransport {
  return fromMistseed(node)
}
