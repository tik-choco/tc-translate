import { Gauge, Leaf, Zap } from 'lucide-preact'
import { memo } from 'preact/compat'
import { useId } from 'preact/hooks'
import { performanceModes } from '../constants'
import { t } from '../i18n'
import type { PerformanceMode } from '../types'

const icons: Record<PerformanceMode, typeof Gauge> = {
  normal: Gauge,
  saver: Leaf,
  fast: Zap,
}

type PerformanceModeSwitchProps = {
  mode: PerformanceMode
  onChange: (mode: PerformanceMode) => void
}

// Normal / Saver / Fast segmented control in the Translate tab's submit row.
// The mode is app-wide (it also applies to Reply and Transcribe); it lives
// here because this is where it's switched most, right before translating.
export const PerformanceModeSwitch = memo(function PerformanceModeSwitch({ mode, onChange }: PerformanceModeSwitchProps) {
  const descriptionId = useId()
  return (
    <div class="performance-switch" role="radiogroup" aria-label={t('translator-performance')}>
      {performanceModes.map((option) => {
        const Icon = icons[option]
        const selected = option === mode
        const hintId = `${descriptionId}-${option}`
        const label = t(`translator-performance-${option}`)
        return (
          <button
            type="button"
            role="radio"
            key={option}
            aria-checked={selected}
            aria-label={label}
            aria-describedby={hintId}
            class={`performance-option ${option} ${selected ? 'selected' : ''}`}
            onClick={() => onChange(option)}
          >
            <span class="performance-option-label">
              <Icon size={13} aria-hidden="true" />
              {label}
            </span>
            <small id={hintId}>{t(`translator-performance-${option}-hint`)}</small>
          </button>
        )
      })}
    </div>
  )
})
