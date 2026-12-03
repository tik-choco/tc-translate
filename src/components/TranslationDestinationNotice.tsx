import { t } from '../i18n'

export function TranslationDestinationNotice({ room, api }: { room: boolean; api: boolean }) {
  if (!room && !api) return null

  return (
    <div class="translation-destination-notice">
      {room && <>
        <p>{t('destination-room')}</p>
        <p>{t('destination-room-guidance')}</p>
        <p>{t('destination-room-stop')}</p>
      </>}
      {api && <p>{t('destination-api')}</p>}
    </div>
  )
}
