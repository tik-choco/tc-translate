import {
  isChatModel, isNetworkProviderBaseUrl, NETWORK_VOICE_AUTO_MODEL, normalizeBaseUrl,
  providerModelInfo, roomIdFromBaseUrl, type LlmProviderV1, type ModelRefV1,
} from '@tik-choco/mistai/llm-config'
import { defaultResolvedProvider } from '../constants'

type EngineFields = { baseUrl: string; apiKey: string; model: string }

/**
 * True until a model and a usable endpoint are chosen. The untouched default
 * OpenAI endpoint without a key also counts as "not set up yet".
 */
export function providerNeedsSetup(engine: EngineFields): boolean {
  if (!engine.model.trim()) return true
  if (isNetworkProviderBaseUrl(engine.baseUrl)) return !roomIdFromBaseUrl(engine.baseUrl)
  const baseUrl = normalizeBaseUrl(engine.baseUrl)
  return !baseUrl || (!engine.apiKey.trim() && baseUrl === defaultResolvedProvider.baseUrl)
}

export type ReusableConnection = ModelRefV1 & {
  label: string
  kind: 'api' | 'room'
}

/** Suggest a known chat model per enabled connection from the saved configuration. */
export function findReusableConnections(
  providers: readonly LlmProviderV1[],
  preferredModel?: ModelRefV1,
): ReusableConnection[] {
  const found: ReusableConnection[] = []
  for (const provider of providers) {
    if (provider.enabled === false) continue
    const preferred = preferredModel?.providerId === provider.id ? preferredModel.model : ''
    const model = [preferred, ...(provider.models ?? [])].find(
      (name) => name.trim() && name !== NETWORK_VOICE_AUTO_MODEL && isChatModel(providerModelInfo(provider, name)),
    )
    if (!model || providerNeedsSetup({ ...provider, model })) continue
    found.push({
      providerId: provider.id,
      model,
      label: provider.label.trim() || provider.baseUrl,
      kind: isNetworkProviderBaseUrl(provider.baseUrl) ? 'room' : 'api',
    })
  }
  return found
}
