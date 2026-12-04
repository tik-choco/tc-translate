import { LoaderCircle, Mic, MicOff, TriangleAlert, X } from 'lucide-preact'
import type { JSX } from 'preact'
import { Switch } from '@tik-choco/mistai/preact'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { languageOptions, transcribeLangStorageKey } from '../../constants'
import { t } from '../../i18n'
import { appendTranscript } from '../../lib/format'
import { languageOptionLabel } from '../../lib/language'
import { HelpTip } from '../../components/HelpTip'
import { ProviderSetupGuide } from '../../components/ProviderSetupGuide'
import type { SharedLlmConfigV1 } from '@tik-choco/mistai/llm-config'
import type { ProviderSettings, SttSettings } from '../../types'
import languages from './languages.json' with { type: 'json' }
import './transcribe.css'
import { useSimultaneousTranslation } from './useSimultaneousTranslation'
import { useSpeechRecognition } from './useSpeechRecognition'
import { useSttSegments } from './useSttSegments'

type TranscribePanelProps = {
  active: boolean
  settings: ProviderSettings
  sttSettings: SttSettings
  llmConfig: SharedLlmConfigV1
  onOpenSettings: (connection: 'http' | 'room') => void
}

function loadTranscribeLang(): string {
  const stored = localStorage.getItem(transcribeLangStorageKey)
  return stored && languages.some((language) => language.code === stored) ? stored : 'ja'
}

function saveTranscribeLang(lang: string): void {
  try {
    localStorage.setItem(transcribeLangStorageKey, lang)
  } catch (err) {
    console.warn('tc-translate: failed to save transcribe language', err)
  }
}

export function TranscribePanel({ active, settings, sttSettings, llmConfig, onOpenSettings }: TranscribePanelProps): JSX.Element {
  const simul = useSimultaneousTranslation(settings)

  const handleFinalResult = useCallback((text: string) => void simul.submitSegment(text), [simul.submitSegment])
  const speech = useSpeechRecognition(loadTranscribeLang(), handleFinalResult)
  const [logText, setLogText] = useState('')
  const [keepLog, setKeepLog] = useState(true)

  // Configured STT (API/Network) takes priority via the batch-segment path;
  // the browser's live recognition is the fallback when none is configured.
  const handleSttSegment = useCallback(
    (text: string) => {
      void simul.submitSegment(text)
      setLogText((current) => (keepLog ? appendTranscript(current, text) : text))
    },
    [simul.submitSegment, keepLog],
  )
  const stt = useSttSegments({
    sttSettings,
    llmConfig,
    speechLang: speech.lang,
    onSegment: handleSttSegment,
  })
  const usingApiStt = stt.configured || stt.unresolved
  const isListening = usingApiStt ? stt.isListening : speech.isListening
  const toggleListening = useCallback(() => {
    if (isListening) simul.flushPending()
    if (usingApiStt) stt.toggle()
    else speech.toggle()
  }, [isListening, simul.flushPending, speech.toggle, stt.toggle, usingApiStt])
  const listenError = usingApiStt ? stt.error : speech.error
  useLayoutEffect(() => {
    if (active) return
    speech.stop()
    stt.stop()
    simul.flushPending()
  }, [active, speech.stop, stt.stop, simul.flushPending])
  const prevTranscriptRef = useRef('')
  const bottomRef = useRef<HTMLDivElement | null>(null)
  const simulBottomRef = useRef<HTMLDivElement | null>(null)

  const availableLanguages = useMemo(
    () => languageOptions.filter((language) => !simul.targetLanguages.includes(language)),
    [simul.targetLanguages],
  )

  useEffect(() => {
    if (keepLog && prevTranscriptRef.current && speech.transcript.length < prevTranscriptRef.current.length) {
      setLogText((current) => appendTranscript(current, prevTranscriptRef.current))
    }
    prevTranscriptRef.current = speech.transcript
  }, [speech.transcript, keepLog])

  useEffect(() => {
    if (!keepLog) setLogText('')
  }, [keepLog])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [speech.transcript, logText])

  useEffect(() => {
    if (simul.enabled) simulBottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [simul.entries, simul.enabled])

  if (!speech.isSupported && !usingApiStt) {
    return (
      <div class="transcribe-panel">
        <p class="transcribe-unsupported">{t('transcribe-unsupported')}</p>
      </div>
    )
  }

  return (
    <div class="transcribe-panel">
      <div class="transcribe-toolbar">
        <select
          class="transcribe-select"
          aria-label={t('transcribe-select-aria-label')}
          value={speech.lang}
          onChange={(event) => {
            const lang = event.currentTarget.value
            speech.setLang(lang)
            saveTranscribeLang(lang)
          }}
        >
          {languages.map((language) => (
            <option key={language.code} value={language.code}>
              {language.label}
            </option>
          ))}
        </select>

        <div class="transcribe-keep-log">
          <Switch label={t('transcribe-keep-log')} checked={keepLog} onChange={setKeepLog} />
          {t('transcribe-keep-log')}
        </div>

        <div class="transcribe-keep-log">
          <Switch label={t('transcribe-simul-toggle')} checked={simul.enabled} onChange={simul.setEnabled} />
          {t('transcribe-simul-toggle')}
          <HelpTip topic={t('transcribe-simul-toggle')}><p>{t('transcribe-simul-empty')}</p></HelpTip>
        </div>

        <button
          type="button"
          class={`transcribe-toggle ${isListening ? 'active' : ''}`}
          onClick={toggleListening}
          aria-pressed={isListening}
          aria-label={isListening ? t('transcribe-stop-aria-label') : t('transcribe-start-aria-label')}
        >
          {isListening ? <MicOff size={18} /> : <Mic size={18} />}
          {isListening ? t('transcribe-stop-button') : t('transcribe-start-button')}
        </button>
        {usingApiStt && stt.isTranscribing ? (
          <span class="transcribe-simul-result-pending" aria-label={t('transcribe-simul-pending-aria-label')}>
            <LoaderCircle size={16} />
          </span>
        ) : null}
      </div>

      <p class="transcribe-stt-mode">
        {!usingApiStt
          ? t('transcribe-stt-mode-browser')
          : stt.mode === 'realtime'
            ? t('transcribe-stt-mode-realtime')
            : stt.mode === 'batch'
              ? t('transcribe-stt-mode-batch')
              : t('transcribe-stt-mode-api')}
      </p>

      {listenError ? <p class="transcribe-error">{listenError}</p> : null}

      <div class="transcribe-transcript">
        <span class="transcribe-log">{logText}</span>
        <span class="transcribe-current">{usingApiStt ? stt.liveText : speech.transcript}</span>
        <div ref={bottomRef} />
      </div>

      {simul.enabled ? (
        <div class="transcribe-simul">
          <div class="transcribe-simul-languages">
            <span class="transcribe-simul-languages-label">{t('transcribe-simul-languages-label')}</span>
            {simul.targetLanguages.map((language) => (
              <span class="transcribe-simul-chip" key={language}>
                {languageOptionLabel(language)}
                <button
                  type="button"
                  class="transcribe-simul-chip-remove"
                  onClick={() => simul.removeTargetLanguage(language)}
                  aria-label={t('transcribe-simul-remove-aria-label', { language: languageOptionLabel(language) })}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
            {simul.canAddLanguage ? (
              <select
                class="transcribe-simul-add"
                aria-label={t('transcribe-simul-add-aria-label')}
                value=""
                onChange={(event) => {
                  const value = event.currentTarget.value
                  if (value) simul.addTargetLanguage(value)
                  event.currentTarget.value = ''
                }}
              >
                <option value="" disabled>
                  {t('transcribe-simul-add-placeholder')}
                </option>
                {availableLanguages.map((language) => (
                  <option key={language} value={language}>
                    {languageOptionLabel(language)}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          {simul.providerNeedsSetup ? (
            <ProviderSetupGuide onOpenSettings={onOpenSettings} />
          ) : (
            <div class="transcribe-simul-panel">
              {simul.entries.length === 0 && simul.targetLanguages.length === 0 ? (
                <p class="transcribe-simul-empty">{t('transcribe-simul-no-languages')}</p>
              ) : (
                simul.entries.map((entry) => (
                  <div class="transcribe-simul-entry" key={entry.id}>
                    <p class="transcribe-simul-original">{entry.original}</p>
                    <div class="transcribe-simul-results">
                      {entry.results
                        .filter((result) => result.status !== 'skipped')
                        .map((result) => (
                          <div class="transcribe-simul-result" key={result.language}>
                            <span class="transcribe-simul-result-lang">{languageOptionLabel(result.language)}</span>
                            {result.status === 'pending' ? (
                              <span class="transcribe-simul-result-pending" aria-label={t('transcribe-simul-pending-aria-label')}>
                                <LoaderCircle size={14} />
                              </span>
                            ) : result.status === 'error' ? (
                              <span class="transcribe-simul-result-error">
                                <TriangleAlert size={14} />
                                {result.error || t('transcribe-simul-error')}
                              </span>
                            ) : (
                              <span class="transcribe-simul-result-text">{result.text}</span>
                            )}
                          </div>
                        ))}
                    </div>
                  </div>
                ))
              )}
              <div ref={simulBottomRef} />
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}
