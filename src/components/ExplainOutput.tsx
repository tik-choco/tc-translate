import { BookOpen, LoaderCircle } from 'lucide-preact'
import { memo } from 'preact/compat'
import { t } from '../i18n'
import { ProviderSetupGuide } from './ProviderSetupGuide'
import { SnippetSpeechControls } from './SnippetSpeechControls'
import type { ExplanationResult, ExplanationRubyToken, Status } from '../types'

type ExplainOutputProps = {
  status: Status
  result: ExplanationResult | null
  rubyStatus: Status
  rubyTokens: ExplanationRubyToken[]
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

export const ExplainOutput = memo(function ExplainOutput({
  status,
  result,
  rubyStatus,
  rubyTokens,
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
}: ExplainOutputProps) {
  if (status === 'loading') {
    return (
      <span class="loading-line">
        <LoaderCircle size={18} />
        {t('translator-explaining')}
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
          <span class="error-text">{t('translator-explanation-failed')}</span>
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
        <BookOpen size={22} />
        <span>{t('translator-explanation-empty')}</span>
      </div>
    )
  }

  const hasReadings = rubyTokens.some((token) => token.reading)

  return (
    <>
      {rubyStatus === 'loading' ? (
        <article class="explain-card explain-ruby-card">
          <header>
            <span>{t('translator-reading-label')}</span>
          </header>
          <span class="loading-line">
            <LoaderCircle size={18} />
            {t('translator-reading-loading')}
          </span>
        </article>
      ) : rubyStatus === 'done' && hasReadings ? (
        <article class="explain-card explain-ruby-card">
          <header>
            <span>{t('translator-reading-label')}</span>
          </header>
          <div class="explain-ruby">
            {rubyTokens.map((token, index) =>
              token.reading ? (
                <ruby key={index}>
                  {token.text}
                  <rt>{token.reading}</rt>
                </ruby>
              ) : (
                <span key={index}>{token.text}</span>
              ),
            )}
          </div>
        </article>
      ) : null}
      {result.overview ? (
        <article class="explain-card">
          <header>
            <span>{t('translator-overview-label')}</span>
          </header>
          <p class="explain-overview">{result.overview}</p>
        </article>
      ) : null}
      {result.grammarPoints.length ? (
        <section class="explain-section">
          <h3 class="explain-section-title">{t('translator-grammar-label')}</h3>
          {result.grammarPoints.map((point, index) => (
            <article class="explain-point-card" key={`${point.pattern}-${index}`}>
              <span class="explain-pattern">{point.pattern}</span>
              <p>{point.explanation}</p>
              {point.example ? (
                <div class="explain-speakable-row">
                  <p class="explain-example">{point.example}</p>
                  <SnippetSpeechControls
                    text={point.example}
                    sourceText={sourceText}
                    playbackLanguageSupported={playbackLanguageSupported}
                    result={result}
                    id={`explain-grammar-${index}`}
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
              ) : null}
            </article>
          ))}
        </section>
      ) : null}
      {result.vocabulary.length ? (
        <section class="explain-section">
          <h3 class="explain-section-title">{t('translator-vocabulary-label')}</h3>
          {result.vocabulary.map((entry, index) => (
            <article class="explain-vocab-card" key={`${entry.word}-${index}`}>
              <div class="explain-speakable-row">
                <div class="explain-vocab-row">
                  <span class="explain-word">{entry.word}</span>
                  {entry.reading ? <span class="explain-reading">{entry.reading}</span> : null}
                </div>
                <SnippetSpeechControls
                  text={entry.word}
                  sourceText={sourceText}
                  playbackLanguageSupported={playbackLanguageSupported}
                  result={result}
                  id={`explain-vocab-${index}`}
                  label={t('translator-listen-word')}
                  supported={speechSupported}
                  speakingId={speakingId}
                  loadingId={speechLoadingId}
                  onSpeak={onSpeak}
                  downloadSupported={speechDownloadSupported}
                  downloadingId={speechDownloadingId}
                  onDownload={onDownloadSpeech}
                />
              </div>
              <p class="explain-meaning">{entry.meaning}</p>
              {entry.note ? <p class="explain-note">{entry.note}</p> : null}
            </article>
          ))}
        </section>
      ) : null}
    </>
  )
})
