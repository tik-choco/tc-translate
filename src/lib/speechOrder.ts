// Keep a single sequence across recognition restarts and engine changes.
let sequence = 0
export function nextSpeechOrder(): number {
  return ++sequence
}

export function insertBySpeechOrder<T extends { order: number }>(items: T[], item: T): T[] {
  const index = items.findLastIndex((other) => other.order < item.order) + 1
  return [...items.slice(0, index), item, ...items.slice(index)]
}
