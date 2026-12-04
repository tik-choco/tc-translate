// First-run wizard shown by app.tsx as a modal: welcome + native language ->
// AI connection (optional) -> feature tour. The welcome step also offers the
// offline sample translation so a result can be seen before any setup. Every
// step is skippable. Closing saves the current step so setup can be resumed.
// Ported from tc-books' src/components/Onboarding.tsx.

import { TranslationDestinationNotice } from './TranslationDestinationNotice'
import { TranslationSample } from './TranslationSample'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import {
  ArrowLeft,
  ArrowRight,
  BookType,
  Check,
  Cpu,
  History,
  Languages,
  Mic,
  Plug,
  Send,
  Sparkles,
  SpellCheck,
  X,
} from 'lucide-preact'
import { formatMistaiError, MESSAGES_EN, MESSAGES_JA, MistaiError } from '@tik-choco/mistai'
import { languageOptions } from '../constants'
import { getUiLanguage, t } from '../i18n'
import { fetchModelIds } from '../lib/api'
import { languageOptionLabel } from '../lib/language'
import { requestChatCompletion } from '../lib/llm'
import { isNetworkProviderBaseUrl } from '@tik-choco/mistai/llm-config'
import type { OnboardingStep } from '../lib/storage'
import type { ProviderSettings } from '../types'
import '../styles/onboarding.css'

const STEP_COUNT = 3

type LlmDraft = { baseUrl: string; apiKey: string; model: string }
type TestHint =
  | 'ob-test-check-key'
  | 'ob-test-check-model'
  | 'ob-test-check-url'
  | 'ob-test-rate-limit'
  | 'ob-test-provider-unavailable'
type TestState = { phase: 'idle' } | { phase: 'busy' } | { phase: 'ok' } | { phase: 'error'; message: string; hint: TestHint }

type OnboardingProps = {
  nativeLanguage: string
  onNativeLanguageChange: (language: string) => void
  settings: ProviderSettings
  onApplyConnection: (draft: LlmDraft) => void
  initialStep?: OnboardingStep
  onClose: (step: OnboardingStep | null) => void
}

function connectionTestHint(error: unknown): TestHint {
  if (error instanceof MistaiError) {
    if (error.code === 'MODEL_NOT_SHARED') return 'ob-test-check-model'
    if (error.code === 'UPSTREAM_HTTP_ERROR') {
      // The library preserves the status and includes the provider's error body in the message.
      if (error.details?.status === 429) return 'ob-test-rate-limit'
      if (error.details?.status === 503) return 'ob-test-provider-unavailable'
      if (/model_not_found|\bmodel\b[^\n]*\b(?:not found|does not exist)\b/i.test(error.message)) {
        return 'ob-test-check-model'
      }
      if (error.details?.status === 401 || error.details?.status === 403) return 'ob-test-check-key'
    }
  }
  return 'ob-test-check-url'
}

function inputValue(event: Event): string {
  return (event.target as HTMLInputElement).value
}

/** Automatically fills a datalist for the draft connection, with manual entry as a fallback. */
function ModelField({ value, baseUrl, apiKey, onChange }: { value: string; baseUrl: string; apiKey: string; onChange: (model: string) => void }) {
  const [options, setOptions] = useState<string[]>([])
  const [loading, setLoading] = useState(false)

  useLayoutEffect(() => {
    setOptions([])
    setLoading(false)
    if (!baseUrl.trim()) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setLoading(true)
      try {
        const models = await fetchModelIds({ baseUrl, apiKey }, controller.signal)
        if (!controller.signal.aborted) setOptions(models)
      } catch { /* Allow manual entry when discovery fails. */ }
      finally { if (!controller.signal.aborted) setLoading(false) }
    }, 300)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [baseUrl, apiKey])

  return (
    <div class="ob-model-row">
      <input
        class="ob-input"
        list="ob-model-options"
        type="text"
        placeholder={t('ob-model-placeholder')}
        aria-label={t('ob-model')}
        value={value}
        onInput={(event) => onChange(inputValue(event))}
      />
      <datalist id="ob-model-options">
        {options.map((model) => (
          <option key={model} value={model} />
        ))}
      </datalist>
      {loading && <span class="ob-spinner" role="status" aria-label={t('models-fetching')} />}
    </div>
  )
}

export function Onboarding({ nativeLanguage, onNativeLanguageChange, settings, onApplyConnection, initialStep = 0, onClose }: OnboardingProps) {
  const [step, setStep] = useState<OnboardingStep>(initialStep)
  const [llm, setLlm] = useState<LlmDraft>(() => {
    const provider = settings.providers.find(p => p.id === settings.defaultModel?.providerId)
    return provider && provider.enabled !== false && settings.defaultModel && !isNetworkProviderBaseUrl(provider.baseUrl)
      ? { baseUrl: provider.baseUrl, apiKey: provider.apiKey, model: settings.defaultModel.model }
      : { baseUrl: '', apiKey: '', model: '' }
  })
  const [test, setTest] = useState<TestState>({ phase: 'idle' })
  const testVersion = useRef(0)
  const filled = Boolean(llm.baseUrl.trim() && llm.model.trim())

  function update(patch: Partial<LlmDraft>): void {
    // Editing the draft also invalidates any pending test.
    testVersion.current += 1
    setLlm((prev) => ({ ...prev, ...patch }))
    setTest({ phase: 'idle' })
  }

  async function runTest(): Promise<void> {
    if (test.phase === 'busy') return
    const version = ++testVersion.current
    setTest({ phase: 'busy' })
    try {
      await requestChatCompletion({
        settings: { ...settings, baseUrl: llm.baseUrl, apiKey: llm.apiKey, model: llm.model, reasoningEffort: 'none' },
        messages: [{ role: 'user', content: 'Connection test. Reply with just "OK".' }],
        signal: AbortSignal.timeout(60_000),
      })
      if (version === testVersion.current) setTest({ phase: 'ok' })
    } catch (error) {
      if (version !== testVersion.current) return
      const messages = getUiLanguage() === 'ja' ? MESSAGES_JA : MESSAGES_EN
      setTest({ phase: 'error', message: formatMistaiError(error, messages, ''), hint: connectionTestHint(error) })
    }
  }

  function next(): void {
    // Leaving the fields blank keeps the current settings untouched.
    if (filled) onApplyConnection(llm)
    setStep(2)
  }

  const features = [
    { icon: Languages, name: 'ob-feature-translate' },
    { icon: SpellCheck, name: 'ob-feature-tools' },
    { icon: Send, name: 'ob-feature-reply' },
    { icon: BookType, name: 'ob-feature-kanji' },
    { icon: Mic, name: 'ob-feature-transcribe' },
    { icon: History, name: 'ob-feature-history' },
  ]

  return (
    <div class="ob-overlay">
      <div class="ob-card" role="dialog" aria-modal="true" aria-label={t('ob-label')}>
        <button class="ob-close" type="button" onClick={() => onClose(step)} title={t('close-settings')} aria-label={t('close-settings')}>
          <X size={18} />
        </button>

        {step === 0 ? (
          <div class="ob-body">
            <div class="ob-hero">
              <Sparkles size={34} />
            </div>
            <h2 class="ob-title">{t('ob-welcome')}</h2>
            <p class="ob-text">{t('ob-intro')}</p>
            <label class="ob-field">
              <span class="ob-label">{t('ob-native-language')}</span>
              <select class="ob-input" value={nativeLanguage} onChange={(event) => onNativeLanguageChange(event.currentTarget.value)}>
                {languageOptions.map((language) => (
                  <option key={language} value={language}>
                    {languageOptionLabel(language)}
                  </option>
                ))}
              </select>
              <span class="ob-text-subtle">{t('ob-native-language-hint')}</span>
            </label>
            <TranslationSample />
          </div>
        ) : null}

        {step === 1 ? (
          <div class="ob-body">
            <div class="ob-step-head">
              <Cpu size={20} />
              <h2 class="ob-title">{t('ob-llm-title')}</h2>
            </div>
            <p class="ob-text">{t('ob-llm-lead')}</p>
            <label class="ob-field">
              <span class="ob-label">{t('ob-base-url')}</span>
              <input
                class="ob-input"
                type="text"
                placeholder="https://api.openai.com/v1 / http://localhost:1234/v1"
                value={llm.baseUrl}
                onInput={(event) => update({ baseUrl: inputValue(event) })}
              />
            </label>
            <label class="ob-field">
              <span class="ob-label">{t('ob-api-key')}</span>
              <input
                class="ob-input"
                type="password"
                placeholder="sk-..."
                value={llm.apiKey}
                onInput={(event) => update({ apiKey: inputValue(event) })}
              />
            </label>
            <div class="ob-field">
              <span class="ob-label">{t('ob-model')}</span>
              <ModelField value={llm.model} baseUrl={llm.baseUrl} apiKey={llm.apiKey} onChange={(model) => update({ model })} />
            </div>
            <TranslationDestinationNotice
              room={isNetworkProviderBaseUrl(llm.baseUrl)}
              api={Boolean(llm.baseUrl.trim()) && !isNetworkProviderBaseUrl(llm.baseUrl)}
            />
            <div class="ob-test-row">
              <button class="ob-btn" type="button" onClick={() => void runTest()} disabled={test.phase === 'busy' || !filled}>
                {test.phase === 'busy' ? <span class="ob-spinner" /> : <Plug size={15} />}
                {test.phase === 'busy' ? t('ob-testing') : t('ob-test')}
              </button>
              {test.phase === 'ok' ? (
                <span class="ob-test-ok">
                  <Check size={15} />
                  {t('ob-test-ok')}
                </span>
              ) : null}
            </div>
            {test.phase === 'error' ? (
              <p class="ob-error" role="alert">
                {t('ob-test-failed')}{test.message ? ` · ${test.message}` : ''}
                <br />
                {t(test.hint)} {t('ob-test-retry-hint')}
              </p>
            ) : null}
            <p class="ob-text-subtle">{t('ob-llm-note')}</p>
          </div>
        ) : null}

        {step === 2 ? (
          <div class="ob-body">
            <div class="ob-step-head">
              <Check size={20} />
              <h2 class="ob-title">{t('ob-done-title')}</h2>
            </div>
            <ul class="ob-feature-list">
              {features.map(({ icon: Icon, name }) => (
                <li key={name}>
                  <Icon size={16} />
                  <span>
                    <strong>{t(name)}</strong> — {t(`${name}-text`)}
                  </span>
                </li>
              ))}
            </ul>
            <p class="ob-text-subtle">{t('ob-done-note')}</p>
          </div>
        ) : null}

        <footer class="ob-footer">
          <div class="ob-dots" aria-hidden="true">
            {Array.from({ length: STEP_COUNT }, (_, i) => (
              <span key={i} class={`ob-dot ${i === step ? 'is-active' : ''}`} />
            ))}
          </div>
          <div class="ob-footer-actions">
            {step > 0 ? (
              <button class="ob-btn" type="button" onClick={() => setStep(step === 2 ? 1 : 0)}>
                <ArrowLeft size={15} />
                {t('ob-back')}
              </button>
            ) : null}
            {step === 0 ? (
              <button class="ob-btn ob-btn-accent" type="button" onClick={() => setStep(1)}>
                {t('ob-start')}
                <ArrowRight size={15} />
              </button>
            ) : null}
            {step === 1 ? (
              <button class="ob-btn ob-btn-accent" type="button" onClick={next}>
                {filled ? t('ob-save-next') : t('ob-skip')}
                <ArrowRight size={15} />
              </button>
            ) : null}
            {step === 2 ? (
              <button class="ob-btn ob-btn-accent" type="button" onClick={() => onClose(null)}>
                <Check size={15} />
                {t('ob-finish')}
              </button>
            ) : null}
          </div>
        </footer>
      </div>
    </div>
  )
}
