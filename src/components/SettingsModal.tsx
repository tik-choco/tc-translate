import { LlmSettings, type LlmSettingsLocalAdapter } from '@tik-choco/mistai/preact'
import { useEffect, useRef } from 'preact/hooks'
import { languageOptions } from '../constants'
import { getUiLanguage, t } from '../i18n'
import { languageOptionLabel } from '../lib/language'
import type { SttSettings } from '../types'
import { useMicrophones } from '../hooks/useMicrophones'
import { TranslationDestinationNotice } from './TranslationDestinationNotice'
import { MistBuildBanner } from './MistBuildBanner'
import { AgentToolsSettings } from './AgentToolsSettings'
import { HelpTip } from './HelpTip'
import type { Provider, ProviderStatus } from '@tik-choco/mistlib-mcp'

type SettingsModalProps = {
  connection?: 'http' | 'room'
  nativeLanguage: string; onUpdateNativeLanguage: (next: string) => void;
  localSettings: LlmSettingsLocalAdapter; onClose: () => void;
  sttSettings: SttSettings; onUpdateSttSettings: (next: SttSettings) => void;
  onOpenOnboarding: () => void;
  agentProvider: Provider | null; agentStatus: ProviderStatus;
}

export function SettingsModal(props: SettingsModalProps) {
  const mic = useMicrophones()
  const languageRow = useRef<HTMLDivElement>(null)
  const { connection } = props

  useEffect(() => {
    if (!connection) return
    const dialog = languageRow.current?.closest('[role="dialog"]')
    dialog?.querySelector<HTMLButtonElement>('.connection-add-button')?.click()

    // The shared connection form mounts in a portal after the trigger opens it.
    let frame = requestAnimationFrame(() => {
      const popup = document.querySelector('.connection-popup:not([inert])')
      popup?.querySelector<HTMLButtonElement>(`[role="tab"][aria-controls$="-panel-${connection}"]`)?.click()
      frame = requestAnimationFrame(() => {
        popup?.querySelector<HTMLInputElement>(connection === 'http' ? '.connection-url' : '.connection-room-id')
          ?.focus()
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [connection])

  return <LlmSettings
    title={t('settings')} locale={getUiLanguage()} onClose={props.onClose}
    tasks={[
      { id: 'default', label: t('models-task-default'), tip: t('models-task-default'), reasoning: true },
      { id: 'vision', label: t('models-task-vision'), tip: t('models-task-vision'), reasoning: true },
    ]}
    localSettings={props.localSettings} voice={{ tts: {}, stt: {} }}
    mic={mic.enumerationSupported ? {
      deviceId: props.sttSettings.micDeviceId,
      onChange: micDeviceId => props.onUpdateSttSettings({ ...props.sttSettings, micDeviceId }),
      devices: mic.microphones, labelsHidden: mic.labelsHidden, onUnlockLabels: mic.unlockLabels,
    } : undefined}
    headerSection={(
      <>
        <div class="ui-language-row" ref={languageRow}>
          <span>{t('ob-native-language')}</span>
          <select aria-label={t('ob-native-language')} value={props.nativeLanguage} onChange={event => props.onUpdateNativeLanguage(event.currentTarget.value)}>
            {languageOptions.map(language => <option value={language}>{languageOptionLabel(language)}</option>)}
          </select>
          <HelpTip topic={t('ob-native-language')}><p>{t('ob-native-language-hint')}</p></HelpTip>
        </div>
        <TranslationDestinationNotice room api />
      </>
    )}
    extraSections={tab => tab === 'connection' ? <>
      <button type="button" class="link-button" onClick={props.onOpenOnboarding}>{t('ob-reopen')}</button>
      <MistBuildBanner />
      <AgentToolsSettings provider={props.agentProvider} status={props.agentStatus} />
    </> : null}
  />
}
