import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import '../styles/onboarding.css'

type SetupDialogProps = {
  label: string
  onDismiss: () => void
  returnFocus: { current: HTMLButtonElement | null }
  children: ComponentChildren
}

export function SetupDialog({ label, onDismiss, returnFocus, children }: SetupDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    const modal = dialog.current
    if (!modal) return
    modal.showModal()
    return () => {
      modal.close()
      // Direct entry and the Settings handoff may have no opener to restore.
      if (document.activeElement === document.body) returnFocus.current?.focus()
    }
  }, [returnFocus])

  return (
    <dialog
      ref={dialog}
      class="ob-overlay"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault()
        onDismiss()
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return
        // The modal blocks background controls. Wrap at the edges to keep focus in the page.
        const first = event.currentTarget.querySelector<HTMLElement>('button, summary')
        const last = event.currentTarget.querySelector<HTMLElement>('.ob-footer button:last-child')
        if (document.activeElement !== (event.shiftKey ? first : last)) return
        const target = event.shiftKey ? last : first
        event.preventDefault()
        target?.focus()
      }}
    >
      {children}
    </dialog>
  )
}
