import { LoaderCircle, NotebookText } from 'lucide-preact'
import { memo } from 'preact/compat'
import { t } from '../i18n'
import { ProviderSetupGuide } from './ProviderSetupGuide'
import { SnippetSpeechControls } from './SnippetSpeechControls'
import type { ExampleResult, Status } from '../types'

type ExampleOutputProps = {
  status: Status
  result: ExampleResult | null
  sourceText: string
  speechSupported: boolean
  playbackLanguageSupported: boolean
  speakingId: string | null
  speechLoadingId: string | null
  onSpeak: (text: string, lang: string | undefined, id: string) => void
  speechDownloadSupported: boolean
  speechDownloadingId: string | null
  onDownloadSpeech: (text: string, id: string) => void
  providerNeedsSetup: boolean
  onOpenSettings: (connection: 'http' | 'room') => void
  canRetry: boolean
  onRetry: () => void
}

export const ExampleOutput = memo(function ExampleOutput({
  status,
  result,
  sourceText,
  speechSupported,
  playbackLanguageSupported,
  speakingId,
  speechLoadingId,
  onSpeak,
  speechDownloadSupported,
  speechDownloadingId,
  onDownloadSpeech,
  providerNeedsSetup,
  onOpenSettings,
  canRetry,
  onRetry,
}: ExampleOutputProps) {
  if (status === 'loading') {
    return (
      <span class="loading-line">
        <LoaderCircle size={18} />
        {t('translator-generating-examples')}
      </span>
    )
  }

  if (!result) {
    if (providerNeedsSetup) {
      return <ProviderSetupGuide onOpenSettings={onOpenSettings} />
    }

    if (status === 'error') {
      return (
        <div class="empty-state">
          <span class="error-text">{t('translator-examples-failed')}</span>
          {canRetry ? (
            <button type="button" class="secondary-button" onClick={onRetry}>
              {t('translator-retry')}
            </button>
          ) : null}
        </div>
      )
    }

    return (
      <div class="empty-state">
        <NotebookText size={22} />
        <span>{t('translator-examples-empty')}</span>
      </div>
    )
  }

  return (
    <section class="explain-section">
      {result.sentences.map((sentence, index) => (
        <article class="explain-point-card" key={`${sentence.text}-${index}`}>
          <div class="explain-speakable-row">
            <p class="explain-pattern">{sentence.text}</p>
            <SnippetSpeechControls
              text={sentence.text}
              sourceText={sourceText}
              playbackLanguageSupported={playbackLanguageSupported}
              result={result}
              id={`example-${index}`}
              label={t('translator-listen-sentence')}
              supported={speechSupported}
              speakingId={speakingId}
              loadingId={speechLoadingId}
              onSpeak={onSpeak}
              downloadSupported={speechDownloadSupported}
              downloadingId={speechDownloadingId}
              onDownload={onDownloadSpeech}
            />
          </div>
          {sentence.reading ? <p class="explain-example">{sentence.reading}</p> : null}
          {sentence.translation ? <p>{sentence.translation}</p> : null}
        </article>
      ))}
    </section>
  )
})
