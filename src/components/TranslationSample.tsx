// A fixed, offline sample translation that shows what a result looks like
// without any provider. Used by the setup prompt and the onboarding welcome step.

import { useState } from 'preact/hooks'
import { t } from '../i18n'
import { languageDisplayName, toneDisplayName } from '../lib/language'
import { HelpTip } from './HelpTip'

const sampleVariants = [
  { tone: 'Casual', text: 'Can you send me the file by tomorrow?', backTranslation: '明日までにファイルを送ってくれますか？' },
  { tone: 'Business', text: 'I would appreciate it if you could send me the file by tomorrow.', backTranslation: '明日までにファイルをお送りいただけると幸いです。' },
]

export function TranslationSample({ open }: { open?: boolean }) {
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [showBackTranslation, setShowBackTranslation] = useState(false)
  const { tone, text, backTranslation } = sampleVariants[selectedIndex]

  return (
    <details class="translation-sample" open={open}>
      <summary>{t('translator-sample-label')}</summary>
      <div class="selected-history">
        <span>{t('translator-sample-source')} · {languageDisplayName('Japanese')}</span>
        <strong lang="ja">明日までにファイルを送ってもらえますか？</strong>
      </div>
      <div class="sample-tone-options">
        {sampleVariants.map((variant, index) => (
          <button
            key={variant.tone}
            class={index === selectedIndex ? 'ob-btn ob-btn-accent' : 'ob-btn'}
            type="button"
            aria-pressed={index === selectedIndex}
            onClick={() => setSelectedIndex(index)}
          >
            {toneDisplayName(variant.tone)}
          </button>
        ))}
        <HelpTip topic={t('translator-sample-label')}>
          <p>{t('translator-sample-compare')}</p>
        </HelpTip>
      </div>
      <div class="bubble-list" aria-live="polite" aria-atomic="true">
        <article class="tone-window">
          <header><span>{languageDisplayName('English')} · {toneDisplayName(tone)}</span></header>
          <div class="tone-body"><pre lang="en">{text}</pre></div>
        </article>
      </div>
      <div class="help-tip-row">
        <button
          class="ob-btn"
          type="button"
          aria-expanded={showBackTranslation}
          onClick={() => setShowBackTranslation(!showBackTranslation)}
        >
          {t('translator-back-translate')}
        </button>
        <HelpTip topic={t('translator-back-translate')}>
          <p>{t('translator-sample-back-translation-help')}</p>
        </HelpTip>
      </div>
      <div aria-live="polite">
        {showBackTranslation && (
          <div class="selected-history">
            <span>{languageDisplayName('Japanese')}</span>
            <strong lang="ja">{backTranslation}</strong>
          </div>
        )}
      </div>
    </details>
  )
}
