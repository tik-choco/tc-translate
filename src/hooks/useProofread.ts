import { useMemo, useRef, useState } from 'preact/hooks'
import { normalizeBaseUrl } from '@tik-choco/mistai/llm-config'
import { writeClipboard } from '../lib/format'
import { localizeNetworkError } from '../lib/network'
import { proofreadText } from '../lib/proofread'
import type { ProofreadResult, ProviderSettings, Status } from '../types'

type UseProofreadParams = {
  settings: ProviderSettings
  sourceText: string
  nativeLanguage: string
  onDone?: (sourceText: string, result: ProofreadResult) => void
}

export function useProofread({ settings, sourceText, nativeLanguage, onDone }: UseProofreadParams) {
  const [proofreadStatus, setProofreadStatus] = useState<Status>('idle')
  const [proofreadResult, setProofreadResult] = useState<ProofreadResult | null>(null)
  const [proofreadError, setProofreadError] = useState('')
  const [copiedProofread, setCopiedProofread] = useState(false)

  const proofreadGeneration = useRef(0)

  const canProofread = useMemo(
    () =>
      Boolean(
        sourceText.trim() &&
          (settings.model.trim() && normalizeBaseUrl(settings.baseUrl)),
      ),
    [settings, sourceText],
  )

  function resetProofread(): void {
    proofreadGeneration.current += 1
    setProofreadStatus('idle')
    setProofreadResult(null)
    setProofreadError('')
    setCopiedProofread(false)
  }

  async function handleProofread(): Promise<void> {
    if (!canProofread || proofreadStatus === 'loading') return

    const generation = ++proofreadGeneration.current

    setProofreadStatus('loading')
    setProofreadError('')
    setCopiedProofread(false)

    try {
      const nextResult = await proofreadText({
        settings,
        sourceText,
        nativeLanguage,
      })
      if (proofreadGeneration.current !== generation) return
      setProofreadResult(nextResult)
      setProofreadStatus('done')
      onDone?.(sourceText, nextResult)
    } catch (proofreadError) {
      if (proofreadGeneration.current !== generation) return
      setProofreadError(localizeNetworkError(proofreadError, 'Proofread failed.'))
      setProofreadStatus('error')
    }
  }

  function restoreProofread(result: ProofreadResult): void {
    proofreadGeneration.current += 1
    setProofreadResult(result)
    setProofreadStatus('done')
    setProofreadError('')
    setCopiedProofread(false)
  }

  async function copyProofread(): Promise<void> {
    if (!proofreadResult?.correctedText) return

    try {
      await writeClipboard(proofreadResult.correctedText)
      setCopiedProofread(true)
      window.setTimeout(() => setCopiedProofread(false), 1400)
    } catch (copyError) {
      setProofreadError(copyError instanceof Error ? copyError.message : 'Copy failed.')
    }
  }

  return {
    proofreadStatus,
    proofreadResult,
    proofreadError,
    copiedProofread,
    canProofread,
    resetProofread,
    handleProofread,
    copyProofread,
    restoreProofread,
  }
}
