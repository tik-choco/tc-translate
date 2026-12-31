import { LoaderCircle, Mic, MicOff, X } from 'lucide-preact'
import type { JSX } from 'preact'
import { Switch } from '@tik-choco/mistai/preact'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { languageOptions, transcribeLangStorageKey } from '../../constants'
import { t } from '../../i18n'
import { insertBySpeechOrder, nextSpeechOrder } from '../../lib/speechOrder'
import { appendTranscript } from '../../lib/format'
import { conversationLanguages, languageForSpeechCode, sttLanguageCodes } from '../../lib/conversationLanguage'
import { languageDisplayName, languageOptionLabel } from '../../lib/language'
import { HelpTip } from '../../components/HelpTip'
import { ProviderSetupGuide } from '../../components/ProviderSetupGuide'
import type { SharedLlmConfigV1 } from '@tik-choco/mistai/llm-config'
import type { ProviderSettings, SttSettings } from '../../types'
import languages from './languages.json' with { type: 'json' }
import { SimulStream } from './SimulStream'
import './transcribe.css'
import { useSimultaneousTranslation } from './useSimultaneousTranslation'
import { useSpeechRecognition } from './useSpeechRecognition'
import { useStickToBottom } from './useStickToBottom'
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

  const [log, setLog] = useState<{ order: number; text: string }[]>([])
  const logText = useMemo(() => log.reduce((base, item) => appendTranscript(base, item.text), ''), [log])
  const [keepLog, setKeepLog] = useState(true)
  const lastFinalRef = useRef('')

  const handleFinalResult = useCallback(
    (text: string) => {
      const order = nextSpeechOrder()
      void simul.submitSegment(text, { order, conversation: null, detectedLanguages: [] })
      const last = lastFinalRef.current
      lastFinalRef.current = text
      setLog((current) => {
        if (!keepLog) return [{ order, text }]
        // Some mobile engines repeatedly finalize a growing utterance.
        const replace = last && text.startsWith(last) && current.at(-1)?.text === last
        return [...(replace ? current.slice(0, -1) : current), { order, text }]
      })
    },
    [simul.submitSegment, keepLog],
  )
  const speech = useSpeechRecognition(loadTranscribeLang(), handleFinalResult)

  // Configured STT (API/Network) takes priority via the batch-segment path;
  // the browser's live recognition is the fallback when none is configured.
  const handleSttSegment = useCallback(
    (text: string, info: { order: number; languages: string[]; context: string[] | null }) => {
      void simul.submitSegment(text, { order: info.order, conversation: info.context, detectedLanguages: info.languages })
      lastFinalRef.current = ''
      setLog((current) => {
        const ordered = insertBySpeechOrder(current, { order: info.order, text })
        return keepLog ? ordered : ordered.slice(-1)
      })
    },
    [simul.submitSegment, keepLog],
  )
  // The browser recognizer listens for exactly one language, so it would turn
  // the other speakers into nonsense; every other engine can auto-detect.
  const bidirectionalSupported = sttSettings.engine !== 'browser'
  const conversation = conversationLanguages(speech.lang, simul.targetLanguages)
  const bidirectionalOn = simul.enabled && simul.bidirectional && bidirectionalSupported
  const activeConversation = bidirectionalOn && conversation.length > 1 ? conversation : null
  const stt = useSttSegments<string[] | null>({
    sttSettings,
    llmConfig,
    speechLang: speech.lang,
    bidirectionalLanguages: activeConversation && sttLanguageCodes(activeConversation),
    getContext: () => activeConversation,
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
  const needsProvider = simul.providerNeedsSetup || !simul.hasProviderConfigured
  // The stream shows each utterance next to its translations, so it takes the
  // plain transcript's place whenever translation can actually run.
  const showStream = simul.enabled && !needsProvider && simul.targetLanguages.length > 0
  const currentText = usingApiStt ? stt.liveText : speech.interim
  const transcriptScroll = useStickToBottom([currentText, logText, active, showStream])

  const ownLanguage = bidirectionalOn ? languageForSpeechCode(speech.lang) : undefined
  const availableLanguages = useMemo(
    () => languageOptions.filter((language) => language !== ownLanguage && !simul.targetLanguages.includes(language)),
    [simul.targetLanguages, ownLanguage],
  )

  useEffect(() => {
    if (!keepLog) setLog([])
  }, [keepLog])

  if (!speech.isSupported && !usingApiStt) {
    return (
      <div class="transcribe-panel">
        <p class="transcribe-unsupported">{t('transcribe-unsupported')}</p>
      </div>
    )
  }

  const transcript = (
    <>
      <span class="transcribe-log">{logText}</span>
      <span class="transcribe-current">{currentText}</span>
    </>
  )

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
          <span class="transcribe-pending" aria-label={t('transcribe-simul-pending-aria-label')}>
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

      {simul.enabled ? (
        <div class="transcribe-simul-languages">
          <div class="transcribe-keep-log">
            <Switch
              label={t('transcribe-simul-bidirectional')}
              checked={bidirectionalOn}
              disabled={!bidirectionalSupported}
              onChange={simul.setBidirectional}
            />
            {t('transcribe-simul-bidirectional')}
            <HelpTip topic={t('transcribe-simul-bidirectional')}><p>{t('transcribe-simul-bidirectional-help')}</p></HelpTip>
          </div>
          {bidirectionalSupported ? null : (
            <span class="transcribe-simul-hint">{t('transcribe-simul-bidirectional-browser')}</span>
          )}
          <span class="transcribe-simul-languages-label">
            {t(bidirectionalOn ? 'transcribe-simul-conversation-label' : 'transcribe-simul-languages-label')}
          </span>
          {ownLanguage ? <span class="transcribe-simul-chip fixed">{languageDisplayName(ownLanguage)}</span> : null}
          {simul.targetLanguages.filter((language) => language !== ownLanguage).map((language) => (
            <span class="transcribe-simul-chip" key={language}>
              {languageDisplayName(language)}
              <button
                type="button"
                class="transcribe-simul-chip-remove"
                onClick={() => simul.removeTargetLanguage(language)}
                aria-label={t('transcribe-simul-remove-aria-label', { language: languageDisplayName(language) })}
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
          {simul.targetLanguages.length === 0 ? (
            <span class="transcribe-simul-hint">{t('transcribe-simul-no-languages')}</span>
          ) : bidirectionalOn && !activeConversation ? (
            <span class="transcribe-simul-hint">{t('transcribe-simul-bidirectional-one-language')}</span>
          ) : null}
        </div>
      ) : null}

      {simul.enabled && needsProvider ? <ProviderSetupGuide onOpenSettings={onOpenSettings} /> : null}

      {showStream ? (
        <>
          <SimulStream
            active={active}
            entries={simul.entries}
            targetLanguages={simul.targetLanguages}
            isListening={isListening}
            pendingText={simul.pendingText}
            interimText={currentText}
          />
          {logText || currentText ? (
            <details class="transcribe-simul-transcript">
              <summary>{t('transcribe-simul-transcript')}</summary>
              <div class="transcribe-simul-transcript-text">{transcript}</div>
            </details>
          ) : null}
        </>
      ) : (
        <div class="transcribe-transcript" ref={transcriptScroll.ref} onScroll={transcriptScroll.onScroll}>
          {transcript}
        </div>
      )}
    </div>
  )
}
