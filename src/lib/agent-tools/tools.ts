import type { ConfirmRequest, JsonObject, ToolDefinition, ToolHandler } from '@tik-choco/mistlib-mcp'
import type { ProviderSettings, TranslationHistoryItem, TranslationResult } from '../../types'

export const namespace = 'tc-translate'
const maxHistoryLimit = 20
export const toolDefinitions = {
  history_list: {
    title: 'Translation history',
    description: 'List saved translations, newest first. Optionally filter by source text, translation or target language (case-insensitive).',
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: maxHistoryLimit, description: 'Maximum entries (default 10).' },
        query: { type: 'string', maxLength: 1000, description: 'Substring to match.' },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  text: {
    title: 'Translate text',
    description: 'Translate text using the configured LLM. Requires approval for each external request; does not save history.',
    inputSchema: {
      type: 'object', additionalProperties: false,
      required: ['text', 'targetLanguage'],
      properties: {
        text: { type: 'string', minLength: 1, maxLength: 20000 },
        targetLanguage: { type: 'string', minLength: 1, maxLength: 100, description: 'Target language name or code.' },
        sourceLanguage: { type: 'string', minLength: 1, maxLength: 100, description: 'Source language name or code (default: auto).' },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, idempotentHint: false },
  },
} satisfies Record<string, ToolDefinition>

export type TranslationApproval = {
  provider: string; model: string; characters: number
  sourceText: string; targetLanguage: string; sourceLanguage?: string
}

export function summarizeApprovalText(text: string): string {
  const characters = Array.from(text)
  return characters.length > 400 ? `${characters.slice(0, 400).join('')}…` : text
}
type Dependencies = {
  loadHistory: () => Promise<TranslationHistoryItem[]>
  getSettings: () => ProviderSettings | null
  translate: (params: {
    settings: ProviderSettings; sourceText: string; sourceLanguage: string
    targetLanguage: string; nativeLanguage: string; tones: string[]; signal: AbortSignal
  }) => Promise<TranslationResult>
  confirm: (preview: TranslationApproval, signal: AbortSignal) => Promise<boolean>
}

function providerName(settings: ProviderSettings): string {
  const refs = [settings.tasks.default.ref, settings.defaultModel]
  const provider = refs.map(ref => settings.providers.find(p => p.id === ref?.providerId &&
    p.enabled !== false && p.baseUrl === settings.baseUrl && p.apiKey === settings.apiKey && ref?.model === settings.model))
    .find(p => p !== undefined)
    ?? settings.providers.find(p => p.enabled !== false && p.baseUrl === settings.baseUrl && p.apiKey === settings.apiKey)
  return provider?.label || 'LLM'
}

function destination(settings: ProviderSettings): string {
  return JSON.stringify([settings.baseUrl, settings.apiKey, settings.model,
    settings.reasoningEffort, settings.performanceMode, providerName(settings)])
}

function textArgs(args: JsonObject) {
  const { text, targetLanguage, sourceLanguage = 'auto' } = args
  if (typeof text !== 'string' || !text.trim() || typeof targetLanguage !== 'string' || !targetLanguage.trim()
    || typeof sourceLanguage !== 'string' || !sourceLanguage.trim()) throw new Error('Invalid translation arguments')
  return { sourceText: text, targetLanguage: targetLanguage.trim(), sourceLanguage: sourceLanguage.trim() }
}

export function createAgentTools(deps: Dependencies) {
  // The SDK passes the same signal to confirmation and the handler. Bind each
  // approval to that call and the destination shown to the user, never to UI state.
  const approvals = new WeakMap<AbortSignal, { destination: string | null; args: string }>()
  const confirm = async (request: ConfirmRequest): Promise<boolean> => {
    if (request.name !== 'text' || request.signal.aborted) return false
    const args = textArgs(request.arguments)
    const current = deps.getSettings()
    const settings = current?.baseUrl.trim() && current.model.trim() ? current : null
    const approvedDestination = settings ? destination(settings) : null
    // Allow only a failing handler when no LLM exists; no external request is possible.
    if (settings && !await deps.confirm({
      provider: providerName(settings), model: settings.model, characters: Array.from(args.sourceText).length,
      sourceText: args.sourceText, targetLanguage: args.targetLanguage,
      ...(request.arguments.sourceLanguage !== undefined ? { sourceLanguage: args.sourceLanguage } : {}),
    }, request.signal)) return false
    if (request.signal.aborted) return false
    approvals.set(request.signal, { destination: approvedDestination, args: JSON.stringify(args) })
    return true
  }

  const handlers: Record<keyof typeof toolDefinitions, ToolHandler> = {
    async history_list(args, { signal }) {
      signal.throwIfAborted()
      const limit = typeof args.limit === 'number' ? Math.max(1, Math.min(maxHistoryLimit, Math.floor(args.limit))) : 10
      const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
      const items = await deps.loadHistory()
      signal.throwIfAborted()
      return { items: items.filter(item => item.kind === 'translate' && (
        !query || [item.sourceText, item.targetLanguage, ...item.translations.map(v => v.text)]
          .some(value => value.toLowerCase().includes(query))
      )).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map(item => ({
        id: item.id, createdAt: item.createdAt, sourceText: item.sourceText,
        targetLanguage: item.targetLanguage, translations: item.translations.map(v => ({ tone: v.tone, text: v.text })),
      })) }
    },
    async text(args, { signal }) {
      signal.throwIfAborted()
      const input = textArgs(args)
      const approved = approvals.get(signal)
      approvals.delete(signal)
      const current = deps.getSettings()
      if (!approved?.destination || !current || approved.destination !== destination(current)
        || approved.args !== JSON.stringify(input)) throw new Error('LLM unavailable or approval no longer valid')
      const result = await deps.translate({
        ...input, settings: { ...current, performanceMode: 'fast' },
        nativeLanguage: input.targetLanguage, tones: ['Natural'], signal,
      })
      signal.throwIfAborted()
      const translation = result.translations.find(v => v.tone === 'Natural') ?? result.translations[0]
      if (!translation?.text.trim()) throw new Error('No translation returned')
      return { text: translation.text }
    },
  }
  return { confirm, handlers }
}
