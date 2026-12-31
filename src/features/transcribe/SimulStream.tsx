import { ArrowDown, Languages, TriangleAlert } from 'lucide-preact'
import { Fragment, type JSX } from 'preact'
import { t } from '../../i18n'
import { languageDisplayName, speechCodeForLanguage } from '../../lib/language'
import { useStickToBottom } from './useStickToBottom'
import type { SimulTranslationEntry, SimulTranslationResult } from './useSimultaneousTranslation'

type SimulStreamProps = {
  active: boolean
  entries: SimulTranslationEntry[]
  targetLanguages: string[]
  isListening: boolean
  /** Finalized speech still waiting to be grouped into an entry. */
  pendingText: string
  /** Speech the recognizer may still revise. */
  interimText: string
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function ResultBody({ result }: { result: SimulTranslationResult }): JSX.Element {
  if (result.status === 'error') {
    return (
      <p class="transcribe-simul-result-error">
        <TriangleAlert size={14} />
        {result.error || t('transcribe-simul-error')}
      </p>
    )
  }
  if (!result.text && result.status === 'pending') {
    return <span class="transcribe-simul-skeleton" role="img" aria-label={t('transcribe-simul-pending-aria-label')} />
  }
  return (
    <p class="transcribe-simul-result-text" lang={speechCodeForLanguage(result.language)} dir="auto">
      {result.text}
    </p>
  )
}

export function SimulStream({ active, entries, targetLanguages, isListening, pendingText, interimText }: SimulStreamProps): JSX.Element {
  const scroll = useStickToBottom([entries, pendingText, interimText, isListening, active])
  const showLive = isListening || Boolean(pendingText || interimText)
  const isEmpty = entries.length === 0 && !showLive

  return (
    <div class="transcribe-simul-stream">
      <div class="transcribe-simul-scroll" ref={scroll.ref} onScroll={scroll.onScroll} role="log" tabIndex={0} aria-label={t('transcribe-simul-toggle')}>
        {isEmpty ? (
          <p class="transcribe-simul-empty">
            <Languages size={28} />
            {t('transcribe-simul-start-hint')}
          </p>
        ) : null}
        {entries.map((entry) => {
          const results = entry.results.filter((result) => result.status !== 'skipped')
          // With a single target the chip above already names the language.
          const labelled = Boolean(entry.direction) || results.length > 1 || targetLanguages.length > 1 || results[0]?.language !== targetLanguages[0]
          return (
            <div class="transcribe-simul-entry" key={entry.id} aria-busy={results.some((result) => result.status === 'pending')}>
              <div class="transcribe-simul-source">
                {entry.direction ? (
                  <span
                    class={`transcribe-simul-source-lang ${entry.direction}`}
                    title={entry.direction === 'unknown' ? t('transcribe-simul-source-unknown-title') : undefined}
                  >
                    {entry.sourceLanguage
                      ? languageDisplayName(entry.sourceLanguage)
                      : t(entry.direction === 'detecting' ? 'transcribe-simul-source-detecting' : 'transcribe-simul-source-unknown')}
                  </span>
                ) : null}
                <p
                  class="transcribe-simul-original"
                  lang={entry.direction && entry.sourceLanguage ? speechCodeForLanguage(entry.sourceLanguage) : undefined}
                  dir="auto"
                >
                  {entry.original}
                </p>
                <time class="transcribe-simul-time" dateTime={new Date(entry.ts).toISOString()}>{formatTime(entry.ts)}</time>
              </div>
              <div class={`transcribe-simul-results ${labelled ? 'labelled' : ''}`}>
                {results.map((result) => (
                  <Fragment key={result.language}>
                    {labelled ? <span class="transcribe-simul-result-lang">{languageDisplayName(result.language)}</span> : null}
                    <ResultBody result={result} />
                  </Fragment>
                ))}
              </div>
            </div>
          )
        })}
        {showLive ? (
          // Rewritten several times a second; announcing it would drown out
          // the finished translations.
          <p class="transcribe-simul-live" aria-live="off">
            <span dir="auto">
              {pendingText ? <span class="transcribe-simul-live-final">{pendingText} </span> : null}
              {interimText || (pendingText ? '' : t('transcribe-simul-listening'))}
            </span>
          </p>
        ) : null}
      </div>
      {scroll.pinned ? null : (
        <button type="button" class="transcribe-simul-jump" onClick={scroll.scrollToBottom}>
          <ArrowDown size={14} />
          {t('transcribe-simul-jump-latest')}
        </button>
      )}
    </div>
  )
}
