import assert from 'node:assert/strict'
import { test } from 'node:test'
import { h, render } from 'preact'

class Element {
  childNodes = []
  attributes = {}

  constructor(tagName) {
    this.tagName = tagName
  }

  setAttribute(name, value) {
    this.attributes[name] = value
  }

  insertBefore(child, reference) {
    const index = reference ? this.childNodes.indexOf(reference) : this.childNodes.length
    this.childNodes.splice(index, 0, child)
  }

  get textContent() {
    return this.childNodes.map((child) => child.textContent).join('')
  }
}

test('empty history explains local storage and how to translate first', async (t) => {
  t.mock.module(new URL('../src/lib/storage.ts', import.meta.url).href, {
    namedExports: { loadNativeLanguage: () => 'English' },
  })
  const { HistoryPanel } = await import('../src/components/HistoryPanel.tsx')
  t.after(() => { delete globalThis.document })
  globalThis.document = {
    createElementNS: (_namespace, tagName) => new Element(tagName),
    createTextNode: (textContent) => ({ textContent }),
  }
  for (const [providerNeedsSetup, instruction] of [
    [true, 'Select “Open Settings” to set up a translation engine first.'],
    [false, 'Enter text and select “Translate” to get started.'],
  ]) {
    const container = new Element('div')
    render(h(HistoryPanel, { history: [], providerNeedsSetup, sentId: '' }), container)

    const hint = container.childNodes[0].childNodes.find((child) => child.attributes.class === 'history-empty')
    assert.equal(hint.textContent, `Your translations are saved on this device. ${instruction}`)
  }
})
