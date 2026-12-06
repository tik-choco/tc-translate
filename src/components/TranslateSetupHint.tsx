import { t } from '../i18n'
import type { ReusableConnection } from '../lib/connectionStatus'

type TranslateSetupHintProps = {
  id: string
  reusable: readonly ReusableConnection[]
  onUseConnection: (connection: ReusableConnection) => void
  onOpenSettings: () => void
}

export function TranslateSetupHint({ id, reusable, onUseConnection, onOpenSettings }: TranslateSetupHintProps) {
  const suggested = [reusable.find(connection => connection.kind === 'api'), reusable.find(connection => connection.kind === 'room')]
  return (
    <div class="translate-setup-hint">
      <span id={id}>{t('translator-setup-inline')}</span>
      {suggested.map((connection) => connection && (
        <button key={connection.providerId} type="button" class="translate-setup-hint-action" onClick={() => onUseConnection(connection)}>
          {t(connection.kind === 'room' ? 'setup-use-room' : 'setup-use-saved', { name: connection.label })}
        </button>
      ))}
      <button type="button" class="translate-setup-hint-action" onClick={() => onOpenSettings()}>
        {t('setup-open-settings')}
      </button>
    </div>
  )
}
