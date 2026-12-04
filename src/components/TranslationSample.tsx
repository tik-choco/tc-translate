// A fixed, offline sample translation that shows what a result looks like
// without any provider. Used by the setup prompt and the onboarding welcome step.

import { useState } from 'preact/hooks'
import { t } from '../i18n'
import { languageDisplayName, toneDisplayName } from '../lib/language'

const sampleVariants = [
  { tone: 'Casual', text: 'Can you send me the file by tomorrow?' },
  { tone: 'Business', text: 'I would appreciate it if you could send me the file by tomorrow.' },
]

export function TranslationSample({ open }: { open?: boolean }) {
  const [selectedIndex, setSelectedIndex] = useState(0)
  const { tone, text } = sampleVariants[selectedIndex]

  return (
    <details class="translation-sample" open={open}>
      <summary>{t('translator-sample-label')}</summary>
      <div class="selected-history">
        <span>{t('translator-sample-source')} · {languageDisplayName('Japanese')}</span>
        <strong lang="ja">明日までにファイルを送ってもらえますか？</strong>
      </div>
      <p class="ob-text-subtle">{t('translator-sample-compare')}</p>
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
      </div>
      <div class="bubble-list" aria-live="polite" aria-atomic="true">
        <article class="tone-window">
          <header><span>{languageDisplayName('English')} · {toneDisplayName(tone)}</span></header>
          <div class="tone-body"><pre lang="en">{text}</pre></div>
        </article>
      </div>
    </details>
  )
}
