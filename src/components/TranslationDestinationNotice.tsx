import { t } from '../i18n'
import { HelpTip } from './HelpTip'

export function TranslationDestinationNotice({ room, api }: { room: boolean; api: boolean }) {
  if (!room && !api) return null

  return (
    <div class="translation-destination-notice">
      {room && (
        <div class="help-tip-row">
          <p>{t('destination-room-summary')}</p>
          <HelpTip topic={t('connection-room')}>
            <p>{t('destination-room')}</p>
            <p>{t('destination-room-guidance')}</p>
            <p>{t('destination-room-stop')}</p>
          </HelpTip>
        </div>
      )}
      {api && <p>{t('destination-api')}</p>}
    </div>
  )
}
