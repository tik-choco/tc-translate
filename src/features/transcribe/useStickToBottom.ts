import { useCallback, useLayoutEffect, useRef, useState } from 'preact/hooks'

const bottomThresholdPx = 48

// Keeps a scroll container pinned to its newest content, but only while the
// reader is already at the bottom: scrolling up to reread something must not
// be undone by the next live update.
export function useStickToBottom(deps: unknown[]) {
  const ref = useRef<HTMLDivElement | null>(null)
  const pinnedRef = useRef(true)
  const [pinned, setPinned] = useState(true)

  const scrollToBottom = useCallback(() => {
    pinnedRef.current = true
    setPinned(true)
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [])

  const onScroll = useCallback(() => {
    const el = ref.current
    // A hidden tab has no layout, so its scroll position means nothing.
    if (!el || el.clientHeight === 0) return
    pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= bottomThresholdPx
    setPinned(pinnedRef.current)
  }, [])

  useLayoutEffect(() => {
    if (pinnedRef.current && ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, deps)

  return { ref, onScroll, pinned, scrollToBottom }
}
