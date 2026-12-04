import { useState } from 'preact/hooks'
import { t } from '../i18n'
import { detectScript, languageDisplayName, speechCodeForLanguage, speechCodeForScript } from '../lib/language'
import type { ExampleResult, ExplanationResult } from '../types'
import { SpeechControls, type SpeechControlsProps } from './SpeechControls'

type SnippetResult = ExampleResult | ExplanationResult

type SnippetSpeechControlsProps = Omit<SpeechControlsProps, 'lang'> & {
  sourceText: string
  playbackLanguageSupported: boolean
  result: SnippetResult
}

const playbackLanguages = ['Japanese', 'Chinese (Simplified)', 'Chinese (Traditional)']
const han = /\p{Script=Han}/u
const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
const nonHanLetter = /(?!\p{Script=Han})\p{L}/u

export function SnippetSpeechControls({ sourceText, playbackLanguageSupported, result, ...controls }: SnippetSpeechControlsProps) {
  const [choice, setChoice] = useState<{ result: SnippetResult; lang: string }>()
  const { text, supported } = controls
  const automaticLang = speechCodeForScript(detectScript(text))

  if (!supported || !playbackLanguageSupported || !han.test(text) || nonHanLetter.test(text)) {
    return <SpeechControls {...controls} lang={automaticLang} />
  }

  const defaultLang = kana.test(sourceText) ? 'ja-JP' : 'zh-CN'
  const lang = choice?.result === result ? choice.lang : defaultLang

  return (
    <div class="snippet-speech-controls">
      <select
        aria-label={t('translator-playback-language')}
        value={lang}
        onChange={(event) => setChoice({ result, lang: event.currentTarget.value })}
      >
        {playbackLanguages.map((language) => (
          <option key={language} value={speechCodeForLanguage(language)}>
            {languageDisplayName(language)}
          </option>
        ))}
      </select>
      <SpeechControls {...controls} lang={lang} />
    </div>
  )
}
