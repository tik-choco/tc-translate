import { t } from '../i18n'
import { HelpTip } from './HelpTip'

type ProviderSetupGuideProps = {
  onResumeSetup?: () => void
  onOpenSettings: (connection: 'http' | 'room') => void
}

// Shown in place of the translate/proofread output whenever no translation
// engine is configured yet (neither an API base URL + model, nor an LLM
// Network room). Points first-time users straight at Settings instead of
// leaving them to guess why the buttons are disabled.
export function ProviderSetupGuide({ onOpenSettings, onResumeSetup }: ProviderSetupGuideProps) {
  return (
    <div class="setup-guide">
      <div class="help-tip-row">
        <strong>{t('setup-guide-title')}</strong>
        <HelpTip topic={t('setup-guide-title')}>
          <p>{t('setup-guide-body')}</p>
          <ul>
            <li>{t('setup-guide-option-api')}</li>
            <li>{t('setup-guide-option-room')}</li>
          </ul>
        </HelpTip>
      </div>
      {onResumeSetup && (
        <button type="button" class="primary-button" onClick={onResumeSetup}>
          {t('ob-resume')}
        </button>
      )}
      <div class="setup-guide-actions">
        <button type="button" class="primary-button" onClick={() => onOpenSettings('http')}>
          {t('setup-guide-api-button')}
        </button>
        <button type="button" class="primary-button" onClick={() => onOpenSettings('room')}>
          {t('setup-guide-room-button')}
        </button>
      </div>
    </div>
  )
}
