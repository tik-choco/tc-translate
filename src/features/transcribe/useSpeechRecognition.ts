import { useCallback, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { t } from '../../i18n'

export type UseSpeechRecognitionResult = {
  isListening: boolean
  isSupported: boolean
  /** The part of the current utterance the recognizer may still revise. */
  interim: string
  lang: string
  setLang: (lang: string) => void
  start: () => void
  stop: () => void
  toggle: () => void
  error: string
  reset: () => void
}

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | undefined {
  if (typeof window === 'undefined') return undefined
  return window.SpeechRecognition ?? window.webkitSpeechRecognition
}

const FATAL_ERROR_CODES = new Set(['not-allowed', 'audio-capture', 'service-not-allowed'])

// Fires once per finalized result (per the Web
// Speech API's own `isFinal` flag, not a length heuristic), letting callers
// - e.g. the transcript log and simultaneous translation - react to completed
// segments.
export function useSpeechRecognition(initialLang: string, onFinalResult?: (text: string) => void): UseSpeechRecognitionResult {
  const SpeechRecognitionCtor = getSpeechRecognitionConstructor()
  const isSupported = Boolean(SpeechRecognitionCtor)

  const [isListening, setIsListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [lang, setLang] = useState(initialLang)
  const [error, setError] = useState('')
  const isListeningRef = useRef(false)
  const fatalErrorRef = useRef(false)
  const onFinalResultRef = useRef(onFinalResult)
  onFinalResultRef.current = onFinalResult

  useLayoutEffect(() => {
    if (!isListening || !SpeechRecognitionCtor) return

    const recognition = new SpeechRecognitionCtor()
    recognition.continuous = true
    recognition.interimResults = true
    recognition.lang = lang
    isListeningRef.current = true
    fatalErrorRef.current = false
    setError('')

    // Speech the engine ended without finalizing is still speech: keep it.
    let unfinalized = ''
    const settleInterim = () => {
      if (!unfinalized) return
      const text = unfinalized
      unfinalized = ''
      setInterim('')
      onFinalResultRef.current?.(text)
    }

    recognition.onresult = (event) => {
      let nextInterim = ''
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        if (!result.isFinal) {
          nextInterim += result[0].transcript
          continue
        }
        const finalText = result[0].transcript.trim()
        if (finalText) onFinalResultRef.current?.(finalText)
      }
      unfinalized = nextInterim.trim()
      setInterim(unfinalized)
    }

    recognition.onerror = (event) => {
      fatalErrorRef.current = FATAL_ERROR_CODES.has(event.error)
      // 'no-speech' just means a silent stretch; the onend restart handles it.
      if (event.error === 'no-speech') return
      // Raw Web Speech API codes ('network', 'not-allowed', …) mean nothing to
      // users — 'network' in particular is the browser's own cloud recognizer
      // being unreachable (or absent entirely, e.g. Brave), not this app's STT.
      setError(
        event.error === 'network'
          ? t('stt-browser-network-error')
          : event.error === 'not-allowed' || event.error === 'service-not-allowed'
            ? t('stt-mic-denied')
            : event.error
              ? `${t('transcribe-error-generic')} (${event.error})`
              : t('transcribe-error-generic'),
      )
    }

    recognition.onend = () => {
      settleInterim()
      if (fatalErrorRef.current) {
        isListeningRef.current = false
        setIsListening(false)
        return
      }
      if (isListeningRef.current) recognition.start()
    }

    recognition.start()

    return () => {
      // The last words often arrive only after stop().
      recognition.onend = settleInterim
      recognition.stop()
    }
  }, [isListening, lang, SpeechRecognitionCtor])

  const start = useCallback(() => {
    if (!isSupported) return
    setError('')
    setIsListening(true)
  }, [isSupported])

  const stop = useCallback(() => {
    isListeningRef.current = false
    setIsListening(false)
  }, [])

  const toggle = useCallback(() => {
    if (isListening) {
      stop()
      return
    }
    start()
  }, [isListening, start, stop])

  const reset = useCallback(() => {
    setInterim('')
  }, [])

  return { isListening, isSupported, interim, lang, setLang, start, stop, toggle, error, reset }
}
