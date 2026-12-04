import assert from 'node:assert/strict'
import { test } from 'node:test'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'

class Element {
  childNodes = []
  attributes = {}
  listeners = {}
  onclick = null

  constructor(tagName) {
    this.tagName = tagName
  }

  setAttribute(name, value) {
    this.attributes[name] = value
  }

  removeAttribute(name) {
    delete this.attributes[name]
  }

  addEventListener(name, listener) {
    this.listeners[name] = listener
  }

  removeEventListener(name) {
    delete this.listeners[name]
  }

  click() {
    this.listeners.click.call(this, { type: 'click' })
  }

  insertBefore(child, reference) {
    const index = reference ? this.childNodes.indexOf(reference) : this.childNodes.length
    this.childNodes.splice(index, 0, child)
  }

  get textContent() {
    return this.childNodes.map((child) => child.textContent).join('')
  }
}

function findAll(node, predicate, found = []) {
  if (predicate(node)) found.push(node)
  for (const child of node.childNodes ?? []) findAll(child, predicate, found)
  return found
}

test('the welcome step offers the offline sample translation next to the language choice', async (t) => {
  t.mock.module(new URL('../src/lib/storage.ts', import.meta.url).href, {
    namedExports: { loadNativeLanguage: () => 'Japanese' },
  })
  // The welcome step needs no connection; keep the test offline.
  t.mock.module(new URL('../src/lib/llm.ts', import.meta.url).href, {
    namedExports: { requestChatCompletion: () => { throw new Error('offline') } },
  })
  t.mock.module(new URL('../src/lib/api.ts', import.meta.url).href, {
    namedExports: { fetchModelIds: () => { throw new Error('offline') } },
  })
  t.mock.module('@tik-choco/mistai', {
    namedExports: { formatMistaiError: () => '', MESSAGES_EN: {}, MESSAGES_JA: {}, MistaiError: class extends Error {} },
  })
  const { Onboarding } = await import('../src/components/Onboarding.tsx')
  const { applyUiLanguageForNative } = await import('../src/i18n/index.ts')
  applyUiLanguageForNative('Japanese')
  t.after(() => { delete globalThis.document })
  globalThis.document = {
    createElementNS: (_namespace, tagName) => new Element(tagName),
    createElement: (tagName) => new Element(tagName),
    createTextNode: (data) => ({ data, get textContent() { return this.data } }),
  }
  const container = new Element('div')
  render(h(Onboarding, {
    nativeLanguage: 'Japanese',
    onNativeLanguageChange: () => {},
    settings: { providers: [] },
    onApplyConnection: () => {},
    onClose: () => {},
  }), container)

  const body = findAll(container, (node) => node.attributes?.class === 'ob-body')[0]
  const select = findAll(body, (node) => node.tagName === 'select')[0]
  const sample = findAll(body, (node) => node.tagName === 'details')[0]
  assert.ok(select, 'the language choice is still on the welcome step')
  assert.ok(sample, 'the welcome step includes the sample translation')
  assert.equal(sample.attributes.class, 'translation-sample')
  assert.equal(findAll(sample, (node) => node.tagName === 'summary')[0].textContent, '翻訳サンプルを見る')
  const [casual, business, backTranslate] = findAll(sample, (node) => node.tagName === 'button')
  const toneButtons = [casual, business]
  assert.deepEqual(toneButtons.map((button) => button.textContent), ['カジュアル', 'ビジネス'])
  assert.deepEqual(toneButtons.map((button) => button.attributes['aria-pressed']), [true, false])
  assert.match(sample.textContent, /Can you send me the file by tomorrow\?/)
  assert.equal(backTranslate.textContent, '逆翻訳')
  assert.equal(backTranslate.attributes['aria-expanded'], false)
  assert.doesNotMatch(sample.textContent, /明日までにファイルを送ってくれますか？/)
  act(() => backTranslate.click())
  assert.equal(backTranslate.attributes['aria-expanded'], true)
  assert.match(sample.textContent, /明日までにファイルを送ってくれますか？/)
  act(() => business.click())
  assert.deepEqual(toneButtons.map((button) => button.attributes['aria-pressed']), [false, true])
  assert.match(sample.textContent, /明日までにファイルを送ってもらえますか？/)
  assert.match(sample.textContent, /I would appreciate it if you could send me the file by tomorrow\./)
  assert.doesNotMatch(sample.textContent, /Can you send me the file by tomorrow\?/)
  assert.match(sample.textContent, /明日までにファイルをお送りいただけると幸いです。/)
  assert.doesNotMatch(sample.textContent, /明日までにファイルを送ってくれますか？/)
  assert.equal(body.childNodes.indexOf(sample), body.childNodes.length - 1)
})
