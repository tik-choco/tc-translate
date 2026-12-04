// Kept in sync with the `tabs` array's ids in app.tsx (labels there are
// i18n-translated and language-dependent; ids are not). The README links
// to these ids directly, so renaming one breaks those links.
export const tabIds = ['translate', 'reply', 'kanji', 'transcribe']

// Deep-linkable tabs via URL hash (e.g. `#reply`) rather than a path segment
// - this is a static GitHub Pages deploy with no server-side rewrite, so a
// path-based route would 404 on a hard refresh or direct link.
export function tabIdFromHash(hash: string): string {
  const id = hash.replace(/^#/, '')
  return tabIds.includes(id) ? id : 'translate'
}
