import { Sparkles } from 'lucide-preact'
import { t } from '../i18n'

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
      <span class="setup-guide-icon" aria-hidden="true">
        <Sparkles size={22} />
      </span>
      <strong>{t('setup-guide-title')}</strong>
      <p>{t('setup-guide-body')}</p>
      {onResumeSetup && (
        <button type="button" class="primary-button" onClick={onResumeSetup}>
          {t('ob-resume')}
        </button>
      )}
      <ul class="setup-guide-options">
        <li>
          {t('setup-guide-option-api')}
          <button type="button" class="primary-button" onClick={() => onOpenSettings('http')}>
            {t('setup-guide-api-button')}
          </button>
        </li>
        <li>
          {t('setup-guide-option-room')}
          <button type="button" class="primary-button" onClick={() => onOpenSettings('room')}>
            {t('setup-guide-room-button')}
          </button>
        </li>
      </ul>
    </div>
  )
}
