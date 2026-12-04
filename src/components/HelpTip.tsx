import type { ComponentChildren } from 'preact'
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { t } from '../i18n'
import '../styles/help-tip.css'

const viewportMargin = 12
const anchorGap = 6

export function HelpTip({ topic, children }: { topic: string; children: ComponentChildren }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const root = rootRef.current
    const button = buttonRef.current
    const panel = panelRef.current
    if (!open || !root || !button || !panel) return

    const position = () => {
      const anchor = button.getBoundingClientRect()
      const viewport = window.visualViewport
      const left = viewport?.offsetLeft ?? 0
      const top = viewport?.offsetTop ?? 0
      const width = viewport?.width ?? document.documentElement.clientWidth
      const height = viewport?.height ?? document.documentElement.clientHeight
      const below = Math.max(0, top + height - viewportMargin - anchor.bottom - anchorGap)
      const above = Math.max(0, anchor.top - top - viewportMargin - anchorGap)
      panel.style.maxWidth = `${width - 2 * viewportMargin}px`
      const showAbove = panel.scrollHeight > below && above > below
      panel.style.maxHeight = `${showAbove ? above : below}px`
      const rightmost = left + width - viewportMargin - panel.offsetWidth
      panel.style.left = `${Math.max(left + viewportMargin, Math.min(anchor.left, rightmost))}px`
      panel.style.top = `${showAbove ? anchor.top - anchorGap - panel.offsetHeight : anchor.bottom + anchorGap}px`
    }

    const closeOnOutsidePress = (event: PointerEvent) => {
      if (!root.contains(event.target as Node)) setOpen(false)
    }

    // Keep the content in its dialog's DOM and above any scrolling containers.
    panel.showPopover?.()
    position()
    panel.focus({ preventScroll: true })
    document.addEventListener('pointerdown', closeOnOutsidePress)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', position)
    viewport?.addEventListener('scroll', position)
    return () => {
      panel.hidePopover?.()
      document.removeEventListener('pointerdown', closeOnOutsidePress)
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
      viewport?.removeEventListener('resize', position)
      viewport?.removeEventListener('scroll', position)
    }
  }, [open])

  return (
    <div
      class="help-tip"
      ref={rootRef}
      onFocusOut={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false)
      }}
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        buttonRef.current?.focus()
      }}
    >
      <button
        ref={buttonRef}
        id={`${id}-button`}
        class="help-tip-button"
        type="button"
        aria-label={t('help-tip-label', { topic })}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          if (open) buttonRef.current?.focus()
          setOpen(!open)
        }}
      >
        <span aria-hidden="true">?</span>
      </button>
      <div
        ref={panelRef}
        id={id}
        class="help-tip-panel"
        popover="manual"
        hidden={!open}
        role="region"
        aria-labelledby={`${id}-button`}
        tabIndex={-1}
      >
        {open ? children : null}
      </div>
    </div>
  )
}
