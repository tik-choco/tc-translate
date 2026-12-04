import { useEffect, useRef, useState } from 'preact/hooks'
import type { Provider, ProviderStatus } from '@tik-choco/mistlib-mcp'
import { t } from '../i18n'
import type { PendingApproval } from '../hooks/useAgentTools'
import { namespace, summarizeApprovalText } from '../lib/agent-tools/tools'
import { HelpTip } from './HelpTip'
import '../styles/agent-tools.css'

export function AgentToolsSettings({ provider, status }: { provider: Provider | null; status: ProviderStatus }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const pairing = useRef(false)
  async function pair() {
    const entered = code.trim()
    if (!provider || busy || pairing.current || !entered) return
    pairing.current = true
    setBusy(true)
    setError(false)
    try {
      await provider.pair(entered)
      setCode('')
    }
    catch { setError(true) }
    finally {
      pairing.current = false
      setBusy(false)
    }
  }
  async function unpair() {
    if (!provider || busy) return
    setBusy(true)
    setError(false)
    try { await provider.unpair() }
    catch { setError(true) }
    finally { setBusy(false) }
  }
  return <section class="agent-tools-section">
    <div class="help-tip-row">
      <h3>{t('agent-heading')}</h3>
      <HelpTip topic={t('agent-heading')}>
        <p>{t('agent-description')}</p>
        <p>{t('agent-shared')}</p>
        <p><strong>{t(status.state === 'connected' ? 'agent-tools-published' : 'agent-tools-available')}</strong></p>
        <ul>
          <li><code>{namespace}__history_list</code> — {t('agent-history')}</li>
          <li><code>{namespace}__text</code> — {t('agent-text')}</li>
        </ul>
      </HelpTip>
    </div>
    <p role="status"><strong>{t('agent-status')}:</strong> {t('agent-state-' + status.state)}</p>
    {status.fingerprint && <p><strong>{t('agent-fingerprint')}:</strong> <code>{status.fingerprint}</code></p>}
    {(status.state === 'unpaired' || status.state === 'error') && <form class="agent-tools-row" onSubmit={event => { event.preventDefault(); void pair() }}>
      <label>{t('agent-code')}<input type="password" value={code} autoComplete="off" spellcheck={false} onInput={event => setCode(event.currentTarget.value)} disabled={!provider || busy} /></label>
      <button type="submit" disabled={!provider || busy || !code.trim()}>{t('agent-pair')}</button>
    </form>}
    {status.state !== 'unpaired' && <button type="button" disabled={!provider || busy} onClick={() => void unpair()}>{t('agent-unpair')}</button>}
    {error && <p class="agent-tools-error" role="alert">{t('agent-error')}</p>}
  </section>
}

export function AgentApprovalDialog({ approval }: { approval: PendingApproval }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const summary = summarizeApprovalText(approval.sourceText)
  useEffect(() => {
    try { dialog.current?.showModal() }
    catch { approval.finish(false) }
    return () => { dialog.current?.close() }
  }, [approval])
  return <dialog ref={dialog} class="agent-approval-dialog" aria-labelledby="agent-approval-title"
    onCancel={event => { event.preventDefault(); approval.finish(false) }}>
    <h2 id="agent-approval-title">{t('agent-confirm-title')}</h2>
    <p>{t('agent-confirm-message', { provider: approval.provider, model: approval.model, count: approval.characters })}</p>
    <p><strong>{t('agent-confirm-target-language')}:</strong> {approval.targetLanguage}</p>
    {approval.sourceLanguage !== undefined && <p><strong>{t('agent-confirm-source-language')}:</strong> {approval.sourceLanguage}</p>}
    <p id="agent-approval-source-label"><strong>{t('agent-confirm-source-text')}</strong></p>
    <div class="agent-approval-text" tabIndex={0} aria-labelledby="agent-approval-source-label">{summary}</div>
    {summary !== approval.sourceText && <details>
      <summary>{t('agent-confirm-show-full')}</summary>
      <div class="agent-approval-text" tabIndex={0} aria-labelledby="agent-approval-source-label">{approval.sourceText}</div>
    </details>}
    <div class="agent-tools-row agent-approval-actions">
      <button type="button" autoFocus onClick={() => approval.finish(false)}>{t('agent-deny')}</button>
      <button type="button" onClick={() => approval.finish(true)}>{t('agent-allow')}</button>
    </div>
  </dialog>
}
