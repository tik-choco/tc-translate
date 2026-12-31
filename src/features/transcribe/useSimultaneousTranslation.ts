import { insertBySpeechOrder } from '../../lib/speechOrder'
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  defaultResolvedProvider,
  maxSimulEntries,
  maxSimulTargetLanguages,
  simulContextSize,
  simulSegmentDebounceMs,
  simulSegmentDuplicateWindowMs,
  simulSegmentMaxChars,
  simulSegmentMaxWaitMs,
  simulSegmentMinChars,
} from '../../constants'
import { normalizeBaseUrl } from '@tik-choco/mistai/llm-config'
import { localizeNetworkError } from '../../lib/network'
import { resolveSpokenLanguage } from '../../lib/conversationLanguage'
import {
  identifySpokenLanguage,
  planTranslationFanOut,
  planTranslationFanOutLocally,
  translateSegmentForLanguage,
} from '../../lib/simultaneousTranslate'
import {
  loadSimulBidirectional,
  loadSimulTargetLanguages,
  loadSimulTranslateEnabled,
  saveSimulBidirectional,
  saveSimulTargetLanguages,
  saveSimulTranslateEnabled,
} from '../../lib/storage'
import type { ProviderSettings } from '../../types'

export type SimulResultStatus = 'pending' | 'done' | 'error' | 'skipped'

export type SimulTranslationResult = {
  language: string
  text: string
  status: SimulResultStatus
  error?: string
}

export type SimulTranslationEntry = {
  order: number
  id: string
  original: string
  ts: number
  sourceLanguage?: string
  /** Set for two-way entries, whose direction the caption has to spell out. */
  direction?: 'detecting' | 'known' | 'unknown'
  results: SimulTranslationResult[]
}

/** What was in effect when an utterance started, plus what its recognizer reported. */
export type SimulUtterance = {
  order: number
  /** Every conversation language in two-way mode, otherwise null. */
  conversation: string[] | null
  detectedLanguages: string[]
}

// Two-way only: the direction an utterance was given when it was submitted.
type Direction = { languages: string[]; source: string | undefined }

const sentenceEndPattern = /[.!?。！？…][\]）)」』】〉》”’]*$/u
const latinWordEndPattern = /[A-Za-z0-9]$/
const latinWordStartPattern = /^[A-Za-z0-9]/

function appendFinalizedSegment(current: string, next: string): string {
  if (!current) return next
  // Browser speech recognition often removes the leading space from an
  // English final result. CJK fragments, on the other hand, should normally
  // be joined without injecting spaces between characters.
  const separator = latinWordEndPattern.test(current) && latinWordStartPattern.test(next) ? ' ' : ''
  return `${current}${separator}${next}`
}

// Orchestrator (plans the fan-out) -> N parallel workers (one translation
// call per planned target language) for each finalized speech segment from
// the Transcribe tab. See lib/simultaneousTranslate.ts for the two LLM
// calls; this hook owns the per-segment state machine and history/context.
export function useSimultaneousTranslation(settings: ProviderSettings) {
  const [enabled, setEnabledState] = useState<boolean>(loadSimulTranslateEnabled)
  const [bidirectional, setBidirectionalState] = useState<boolean>(loadSimulBidirectional)
  const [targetLanguages, setTargetLanguages] = useState<string[]>(loadSimulTargetLanguages)
  const [entries, setEntries] = useState<SimulTranslationEntry[]>([])

  // Mirrors pendingTextRef so the UI can keep showing finalized speech while
  // it waits to be grouped into an entry.
  const [pendingText, setPendingText] = useState('')

  const contextRef = useRef<{ order: number; text: string }[]>([])
  const lastOrderRef = useRef(0)
  const pendingOrderRef = useRef(0)
  const idCounterRef = useRef(0)
  const pendingTextRef = useRef('')
  const pendingDirectionRef = useRef<Direction | null>(null)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const maxWaitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const translationQueueRef = useRef<Promise<void>>(Promise.resolve())
  const translateBufferedSegmentRef = useRef<
    (id: string, order: number, text: string, candidates: string[], direction: Direction | null) => Promise<void>
  >(async () => {})
  const lastQueuedRef = useRef<{ order: number; text: string; ts: number } | null>(null)
  const generationRef = useRef(0)

  const hasProviderConfigured = useMemo(
    () =>
      Boolean(settings.model.trim() && normalizeBaseUrl(settings.baseUrl)),
    [settings],
  )

  // Distinct from hasProviderConfigured: that's true even on a fresh install
  // (defaults pre-fill baseUrl/model), so it doesn't tell "never touched
  // Settings" apart from "actually configured". Mirrors useTranslator's
  // providerNeedsSetup so the setup guide shows under the same condition
  // here as in the Translate tab.
  const providerNeedsSetup = useMemo(
    () =>
      !settings.model.trim() || !settings.apiKey.trim() &&
          (!normalizeBaseUrl(settings.baseUrl) || normalizeBaseUrl(settings.baseUrl) === normalizeBaseUrl(defaultResolvedProvider.baseUrl)),
    [settings],
  )

  const canAddLanguage = targetLanguages.length < maxSimulTargetLanguages

  const clearBufferTimers = useCallback(() => {
    if (debounceTimerRef.current !== null) clearTimeout(debounceTimerRef.current)
    if (maxWaitTimerRef.current !== null) clearTimeout(maxWaitTimerRef.current)
    debounceTimerRef.current = null
    maxWaitTimerRef.current = null
  }, [])

  const discardPending = useCallback(() => {
    clearBufferTimers()
    pendingTextRef.current = ''
    pendingDirectionRef.current = null
    setPendingText('')
  }, [clearBufferTimers])

  const flushPending = useCallback(() => {
    clearBufferTimers()
    const text = pendingTextRef.current.trim()
    const order = pendingOrderRef.current
    const direction = pendingDirectionRef.current
    pendingTextRef.current = ''
    pendingDirectionRef.current = null
    setPendingText('')
    const candidates = direction
      ? direction.languages.filter((language) => language !== direction.source)
      : targetLanguages
    if (!text || candidates.length === 0 || !hasProviderConfigured) return

    const entryDirection: SimulTranslationEntry['direction'] = !direction
      ? undefined
      : direction.source ? 'known' : settings.performanceMode === 'normal' ? 'detecting' : 'unknown'
    const now = Date.now()
    const lastQueued = lastQueuedRef.current
    if (lastQueued?.text === text && order > lastQueued.order && now - lastQueued.ts < simulSegmentDuplicateWindowMs) return
    lastQueuedRef.current = { order, text, ts: now }

    // Show the entry right away: translations run one segment at a time, so
    // the text would otherwise vanish until the earlier ones finish.
    const id = `s${++idCounterRef.current}`
    const entry: SimulTranslationEntry = {
      id,
      order,
      original: text,
      ts: now,
      sourceLanguage: direction?.source,
      direction: entryDirection,
      results: candidates.map((language) => ({ language, text: '', status: 'pending' })),
    }
    setEntries((current) => insertBySpeechOrder(current, entry).slice(-maxSimulEntries))

    const generation = generationRef.current
    const translate = translateBufferedSegmentRef.current
    translationQueueRef.current = translationQueueRef.current
      .then(() => (generation === generationRef.current ? translate(id, order, text, candidates, direction) : undefined))
      // translateBufferedSegment handles per-request failures. This catch
      // keeps an unexpected failure from permanently rejecting the queue.
      .catch(() => {})
  }, [clearBufferTimers, targetLanguages, hasProviderConfigured, settings.performanceMode])

  const setEnabled = useCallback(
    (next: boolean) => {
      if (!next) discardPending()
      setEnabledState(next)
      saveSimulTranslateEnabled(next)
    },
    [discardPending],
  )

  const setBidirectional = useCallback((next: boolean) => {
    setBidirectionalState(next)
    saveSimulBidirectional(next)
  }, [])

  const addTargetLanguage = useCallback((language: string) => {
    setTargetLanguages((current) => {
      if (current.includes(language) || current.length >= maxSimulTargetLanguages) return current
      const next = [...current, language]
      saveSimulTargetLanguages(next)
      return next
    })
  }, [])

  const removeTargetLanguage = useCallback((language: string) => {
    setTargetLanguages((current) => {
      const next = current.filter((item) => item !== language)
      saveSimulTargetLanguages(next)
      return next
    })
  }, [])

  const reset = useCallback(() => {
    generationRef.current += 1
    discardPending()
    lastQueuedRef.current = null
    contextRef.current = []
    setEntries([])
  }, [discardPending])

  const updateEntry = useCallback((id: string, updater: (entry: SimulTranslationEntry) => SimulTranslationEntry) => {
    setEntries((current) => current.map((entry) => (entry.id === id ? updater(entry) : entry)))
  }, [])

  const translateBufferedSegment = useCallback(
    async (id: string, order: number, text: string, candidates: string[], direction: Direction | null) => {
      const generation = generationRef.current
      const contextText = contextRef.current.filter((item) => item.order < order).map((item) => item.text).join('\n')

      let targets = candidates
      let source = direction?.source
      if (direction && !source && settings.performanceMode === 'normal') {
        source = await identifySpokenLanguage({ settings, text, languages: direction.languages, contextText })
          // Best-effort, like the planning below: unknown goes to everyone.
          .catch(() => undefined)
        targets = candidates.filter((language) => language !== source)
        updateEntry(id, (entry) => ({
          ...entry,
          sourceLanguage: source,
          direction: source ? 'known' : 'unknown',
          results: entry.results.map((result) => (result.language === source ? { ...result, status: 'skipped' } : result)),
        }))
      }
      if (!direction) {
        try {
          // Saver/fast modes skip the per-segment orchestrator request.
          const plan = settings.performanceMode !== 'normal'
            ? planTranslationFanOutLocally(text, candidates)
            : await planTranslationFanOut({
                settings,
                text,
                candidateLanguages: candidates,
                contextText,
              })
          targets = plan.targets
          updateEntry(id, (entry) => ({
            ...entry,
            sourceLanguage: plan.sourceLanguage || entry.sourceLanguage,
            results: entry.results.map((result) =>
              targets.includes(result.language) ? result : { ...result, status: 'skipped' },
            ),
          }))
        } catch {
          // Planning is best-effort: fall back to translating every candidate.
        }
      }

      await Promise.all(
        targets.map(async (language) => {
          try {
            const translated = await translateSegmentForLanguage({
              settings,
              targetLanguage: language,
              text,
              contextText,
              mayBeInTargetLanguage: Boolean(direction && !source),
              onProgress: (partial) =>
                updateEntry(id, (entry) => ({
                  ...entry,
                  results: entry.results.map((result) =>
                    result.language === language && result.status === 'pending' ? { ...result, text: partial } : result,
                  ),
                })),
            })
            updateEntry(id, (entry) => ({
              ...entry,
              results: entry.results.map((result) =>
                result.language === language ? { language, text: translated, status: 'done' } : result,
              ),
            }))
          } catch (err) {
            updateEntry(id, (entry) => ({
              ...entry,
              results: entry.results.map((result) =>
                result.language === language
                  ? { ...result, status: 'error', error: localizeNetworkError(err, 'Translation failed.') }
                  : result,
              ),
            }))
          }
        }),
      )

      if (generation !== generationRef.current) return
      contextRef.current = insertBySpeechOrder(contextRef.current, { order, text }).slice(-simulContextSize)
    },
    [settings, updateEntry],
  )

  translateBufferedSegmentRef.current = translateBufferedSegment

  const submitSegment = useCallback(
    (text: string, utterance: SimulUtterance) => {
      const trimmed = text.trim()
      const { conversation: languages, order } = utterance
      if (!enabled || !trimmed || (!languages && targetLanguages.length === 0) || !hasProviderConfigured) return

      const direction = languages
        ? { languages, source: resolveSpokenLanguage({ text: trimmed, detectedCodes: utterance.detectedLanguages, languages }) }
        : null
      // Fragments are only joined when they surely share a speaker's language
      // and settings; otherwise a quick reply would blend into the question.
      const pending = pendingDirectionRef.current
      const joinable = pending && direction
        ? pending.source !== undefined && pending.source === direction.source && pending.languages.join() === direction.languages.join()
        : !pending && !direction
      // A timeout can leave a gap. Never merge across it, and insert late
      // fragments immediately instead of showing them as live text at the end.
      const late = order < lastOrderRef.current
      if (pendingTextRef.current && (!joinable || order !== lastOrderRef.current + 1)) flushPending()
      lastOrderRef.current = Math.max(lastOrderRef.current, order)
      pendingOrderRef.current = order
      pendingDirectionRef.current = direction

      const wasEmpty = !pendingTextRef.current
      pendingTextRef.current = appendFinalizedSegment(pendingTextRef.current, trimmed)
      setPendingText(pendingTextRef.current)

      if (debounceTimerRef.current !== null) clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
      // A lone character is much more likely to be an over-eager recognizer
      // boundary than a complete utterance. Keep it until more text arrives
      // or the hard deadline fires; normal sentence-sized finals retain the
      // shorter idle delay.
      if (pendingTextRef.current.length >= simulSegmentMinChars) {
        debounceTimerRef.current = setTimeout(flushPending, simulSegmentDebounceMs)
      }
      if (wasEmpty) maxWaitTimerRef.current = setTimeout(flushPending, simulSegmentMaxWaitMs)

      if (late || sentenceEndPattern.test(pendingTextRef.current) || pendingTextRef.current.length >= simulSegmentMaxChars) {
        flushPending()
      }
    },
    [enabled, targetLanguages.length, hasProviderConfigured, flushPending],
  )

  useEffect(() => discardPending, [discardPending])

  return {
    enabled,
    setEnabled,
    bidirectional,
    setBidirectional,
    targetLanguages,
    canAddLanguage,
    addTargetLanguage,
    removeTargetLanguage,
    entries,
    pendingText,
    submitSegment,
    flushPending,
    reset,
    hasProviderConfigured,
    providerNeedsSetup,
  }
}

export type UseSimultaneousTranslationResult = ReturnType<typeof useSimultaneousTranslation>
