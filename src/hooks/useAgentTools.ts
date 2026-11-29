import { useEffect, useRef, useState } from 'preact/hooks'
import { createProvider, type Provider, type ProviderStatus } from '@tik-choco/mistlib-mcp'
import { createAgentTools, namespace, toolDefinitions, type TranslationApproval } from '../lib/agent-tools/tools'
import { createAgentTransport } from '../lib/agent-tools/transport'
import { translateText } from '../lib/api'
import { loadHistory } from '../lib/storage'
import type { ProviderSettings } from '../types'

export type PendingApproval = TranslationApproval & { finish: (allowed: boolean) => void }

export function useAgentTools(settings: ProviderSettings, needsSetup: boolean) {
  const current = useRef<ProviderSettings | null>(null)
  current.current = needsSetup ? null : settings
  const [provider, setProvider] = useState<Provider | null>(null)
  const [status, setStatus] = useState<ProviderStatus>({ state: 'unpaired' })
  const [approval, setApproval] = useState<PendingApproval | null>(null)
  const pending = useRef<PendingApproval | null>(null)

  useEffect(() => {
    const tools = createAgentTools({
      getSettings: () => current.current,
      loadHistory: () => loadHistory(false),
      translate: translateText,
      confirm: (preview, signal) => new Promise<boolean>(resolve => {
        if (signal.aborted || pending.current) { resolve(false); return }
        const abort = () => finish(false)
        const finish = (allowed: boolean) => {
          if (pending.current?.finish !== finish) return
          pending.current = null
          signal.removeEventListener('abort', abort)
          setApproval(null)
          resolve(allowed && !signal.aborted)
        }
        pending.current = { ...preview, finish }
        signal.addEventListener('abort', abort, { once: true })
        setApproval(pending.current)
      }),
    })
    let instance: Provider | undefined
    try {
      instance = createProvider({ namespace, title: 'TC Translate', transport: createAgentTransport(), confirm: tools.confirm })
      instance.registerTool('history_list', toolDefinitions.history_list, tools.handlers.history_list)
      instance.registerTool('text', toolDefinitions.text, tools.handlers.text)
      const unsubscribe = instance.onStatus(setStatus)
      setProvider(instance)
      setStatus(instance.status)
      return () => {
        unsubscribe()
        pending.current?.finish(false)
        void instance?.dispose()
      }
    } catch {
      void instance?.dispose()
      setStatus({ state: 'error' })
    }
  }, [])

  return { provider, status, approval }
}
