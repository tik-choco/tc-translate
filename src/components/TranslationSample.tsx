// A fixed, offline sample translation that shows what a result looks like
// without any provider. Used by the setup prompt and the onboarding welcome step.

import { t } from '../i18n'
import { languageDisplayName, toneDisplayName } from '../lib/language'

const sampleVariants = [
  { tone: 'Casual', text: 'Can you send me the file by tomorrow?' },
  { tone: 'Business', text: 'I would appreciate it if you could send me the file by tomorrow.' },
]

export function TranslationSample({ open }: { open?: boolean }) {
  return (
    <details class="translation-sample" open={open}>
      <summary>{t('translator-sample-label')}</summary>
      <div class="selected-history">
        <span>{t('translator-sample-source')} · {languageDisplayName('Japanese')}</span>
        <strong lang="ja">明日までにファイルを送ってもらえますか？</strong>
      </div>
      <div class="bubble-list">
        {sampleVariants.map(({ tone, text }) => (
          <article class="tone-window" key={tone}>
            <header><span>{languageDisplayName('English')} · {toneDisplayName(tone)}</span></header>
            <div class="tone-body"><pre lang="en">{text}</pre></div>
          </article>
        ))}
      </div>
    </details>
  )
}
