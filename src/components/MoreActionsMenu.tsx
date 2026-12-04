import { ChevronDown, Ellipsis, LoaderCircle } from 'lucide-preact'
import type { ComponentChildren } from 'preact'
import { useEffect, useId, useRef, useState } from 'preact/hooks'
import { t } from '../i18n'
import { HelpTip } from './HelpTip'

export type MoreAction = {
  id: string
  label: string
  hint: string
  icon: ComponentChildren
  onSelect: () => void
  disabled: boolean
  loading: boolean
  // The output pane is currently showing this action's result.
  current: boolean
}

type MoreActionsMenuProps = {
  actions: MoreAction[]
  // Describes unavailable items while no engine is set up.
  setupHint?: string
}

// "More actions" button next to Translate: Proofread / Explain / Examples in
// one menu, so the main action stands out. Follows the ARIA menu button
// pattern: arrow keys / Home / End move between items, Escape closes and
// returns focus to the button, Tab closes and moves on. Unavailable items
// stay focusable (aria-disabled) so keyboard and screen reader users can
// still find them and read why.
export function MoreActionsMenu({ actions, setupHint }: MoreActionsMenuProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  // Item to focus once the menu renders, set by how it was opened.
  const focusOnOpenRef = useRef<'first' | 'last'>('first')
  const menuId = useId()
  const loading = actions.some((action) => action.loading)
  const current = actions.find((action) => action.current)

  function items(): HTMLButtonElement[] {
    return [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])]
  }

  function close(returnFocus: boolean): void {
    setOpen(false)
    if (returnFocus) buttonRef.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    const list = items()
    const enabled = list.filter((item) => item.getAttribute('aria-disabled') !== 'true')
    const pool = enabled.length ? enabled : list
    ;(focusOnOpenRef.current === 'last' ? pool[pool.length - 1] : pool[0])?.focus()

    function handlePointerDown(event: PointerEvent): void {
      if (!rootRef.current?.contains(event.target as Node | null)) setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [open])

  function handleMenuKeyDown(event: KeyboardEvent): void {
    const list = items()
    const index = list.indexOf(document.activeElement as HTMLButtonElement)
    let next: HTMLButtonElement | undefined
    if (event.key === 'ArrowDown') next = list[(index + 1) % list.length]
    else if (event.key === 'ArrowUp') next = list[(index - 1 + list.length) % list.length]
    else if (event.key === 'Home') next = list[0]
    else if (event.key === 'End') next = list[list.length - 1]
    else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
      return
    } else if (event.key === 'Tab') {
      setOpen(false)
      return
    }
    if (next) {
      event.preventDefault()
      next.focus()
    }
  }

  return (
    <div class="more-actions help-tip-row" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        class={`secondary-button more-actions-button ${open ? 'open' : ''} ${current ? 'has-current' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={t('translator-more-actions')}
        onClick={() => {
          focusOnOpenRef.current = 'first'
          setOpen((value) => !value)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            focusOnOpenRef.current = event.key === 'ArrowUp' ? 'last' : 'first'
            setOpen(true)
          } else if (event.key === 'Escape' && open) {
            event.preventDefault()
            setOpen(false)
          }
        }}
      >
        {loading ? <LoaderCircle size={16} class="spin" aria-hidden="true" /> : <Ellipsis size={16} aria-hidden="true" />}
        {/* While a tool's result is on screen, name it so the output pane's
            mode is visible without opening the menu. */}
        <span class="more-actions-label">{current ? current.label : t('translator-more-actions')}</span>
        <ChevronDown size={14} aria-hidden="true" class="more-actions-chevron" />
      </button>
      <HelpTip topic={t('translator-more-actions')}>
        <ul>
          {actions.map((action) => (
            <li key={action.id}><strong>{action.label}</strong> — {action.hint}</li>
          ))}
        </ul>
      </HelpTip>
      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          class="more-actions-menu"
          role="menu"
          aria-label={t('translator-more-actions')}
          onKeyDown={handleMenuKeyDown}
        >
          {actions.map((action) => (
            <button
              type="button"
              role="menuitem"
              key={action.id}
              tabIndex={-1}
              class={`more-actions-item ${action.current ? 'current' : ''}`}
              aria-disabled={action.disabled ? 'true' : undefined}
              aria-current={action.current ? 'true' : undefined}
              aria-describedby={`${menuId}-${action.id}-hint`}
              title={action.disabled && setupHint ? setupHint : action.hint}
              onClick={() => {
                if (action.disabled) return
                close(true)
                action.onSelect()
              }}
            >
              <span class="more-actions-icon" aria-hidden="true">
                {action.loading ? <LoaderCircle size={16} class="spin" /> : action.icon}
              </span>
              <strong>{action.label}</strong>
              <span hidden id={`${menuId}-${action.id}-hint`}>{action.disabled && setupHint ? setupHint : action.hint}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
