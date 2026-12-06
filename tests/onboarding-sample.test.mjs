import assert from 'node:assert/strict'
import { test } from 'node:test'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'

class Element {
  childNodes = []
  attributes = {}
  listeners = {}
  style = {}
  oncancel = null
  onclick = null
  onkeydown = null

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

  press(key) {
    let canceled = false
    const event = {
      type: 'keydown',
      key,
      preventDefault: () => { canceled = true },
      stopPropagation: () => {},
    }
    for (let target = this; target && !canceled; target = target.parentNode) {
      target.listeners.keydown?.call(target, event)
    }
    // Match the browser's default activation for native buttons.
    if (!canceled && this.tagName === 'button' && this.attributes.type === 'button' && (key === 'Enter' || key === ' ')) {
      this.click()
    }
  }

  focus() {
    document.activeElement = this
  }

  contains(node) {
    return this === node || this.childNodes.some((child) => child.contains?.(node))
  }

  getBoundingClientRect() {
    return { top: 24, bottom: 52, left: 24 }
  }

  get offsetWidth() { return 200 }
  get offsetHeight() { return 80 }
  get scrollHeight() { return 80 }

  showPopover() { this.popoverOpen = true }
  hidePopover() { this.popoverOpen = false }

  showModal() {
    this.open = true
  }

  insertBefore(child, reference) {
    if (child === reference) return
    child.parentNode?.removeChild(child)
    const index = reference ? this.childNodes.indexOf(reference) : this.childNodes.length
    this.childNodes.splice(index, 0, child)
    child.parentNode = this
  }

  removeChild(child) {
    this.childNodes.splice(this.childNodes.indexOf(child), 1)
    child.parentNode = null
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

test('the welcome step keeps the sample and opens language help within the setup dialog', async (t) => {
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
  t.after(() => {
    delete globalThis.document
    delete globalThis.window
  })
  globalThis.window = new EventTarget()
  globalThis.document = Object.assign(new EventTarget(), {
    documentElement: { clientWidth: 360, clientHeight: 640 },
    createElementNS: (_namespace, tagName) => new Element(tagName),
    createElement: (tagName) => new Element(tagName),
    createTextNode: (data) => ({ data, get textContent() { return this.data } }),
  })
  const container = new Element('div')
  const closedSteps = []
  render(h(Onboarding, {
    nativeLanguage: 'Japanese',
    onNativeLanguageChange: () => {},
    settings: { providers: [], baseUrl: '', apiKey: '', model: '' },
    reusableConnections: [],
    onApplyConnection: () => {},
    onClose: (step) => closedSteps.push(step),
    returnFocus: { current: null },
  }), container)

  const body = findAll(container, (node) => node.attributes?.class === 'ob-body')[0]
  const dialog = findAll(container, (node) => node.tagName === 'dialog')[0]
  assert.equal(dialog?.open, true, 'setup opens as a modal')
  const select = findAll(body, (node) => node.tagName === 'select')[0]
  const sample = findAll(body, (node) => node.tagName === 'details')[0]
  assert.ok(select, 'the language choice is still on the welcome step')
  assert.ok(sample, 'the welcome step includes the sample translation')
  assert.equal(sample.attributes.class, 'translation-sample')
  assert.equal(findAll(sample, (node) => node.tagName === 'summary')[0].textContent, '翻訳サンプルを見る')
  const [casual, business] = findAll(sample, (node) => Object.hasOwn(node.attributes ?? {}, 'aria-pressed'))
  const backTranslate = findAll(sample, (node) => node.tagName === 'button' && node.textContent === '逆翻訳')[0]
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

  const help = findAll(body, (node) => node.attributes?.['aria-label'] === 'ヘルプ: あなたの言語')[0]
  assert.ok(help, 'the language help has a localized name')
  assert.equal(help.tagName, 'button')
  assert.equal(help.attributes.type, 'button')
  const panelId = help.attributes['aria-controls']
  assert.ok(panelId, 'the help trigger points to its content')
  const panel = findAll(body, (node) => (node.attributes?.id ?? node.id) === panelId)[0]
  assert.ok(panel)
  assert.equal(panel.attributes.role, 'region')
  assert.equal(panel.attributes['aria-labelledby'], help.attributes.id ?? help.id)
  assert.equal(help.attributes['aria-expanded'], false)
  assert.equal(panel.attributes.hidden, true)
  assert.equal(panel.textContent, '')

  act(() => help.click())
  assert.equal(help.attributes['aria-expanded'], true)
  assert.equal(panel.attributes.hidden, undefined)
  assert.equal(panel.popoverOpen, true)
  assert.equal(document.activeElement, panel)
  assert.match(panel.textContent, /アプリの表示言語/)

  let stopped = false
  const helpRoot = findAll(body, (node) => node.attributes?.class === 'help-tip' && node.contains(help))[0]
  act(() => helpRoot.listeners.keydown.call(helpRoot, {
    type: 'keydown',
    key: 'Escape',
    preventDefault: () => {},
    stopPropagation: () => { stopped = true },
  }))
  assert.equal(stopped, true, 'Escape is handled before the setup dialog receives it')
  assert.equal(dialog.open, true)
  assert.equal(document.activeElement, help)
  assert.equal(help.attributes['aria-expanded'], false)
  assert.equal(panel.popoverOpen, false)

  for (const key of ['Enter', ' ']) {
    act(() => help.press(key))
    assert.equal(help.attributes['aria-expanded'], true)
    assert.equal(document.activeElement, panel)
    act(() => panel.press('Escape'))
    assert.equal(help.attributes['aria-expanded'], false)
    assert.equal(document.activeElement, help)
    assert.equal(dialog.open, true)
  }

  act(() => help.click())
  assert.equal(help.attributes['aria-expanded'], true)
  act(() => help.click())
  assert.equal(help.attributes['aria-expanded'], false)
  act(() => help.click())
  act(() => document.dispatchEvent(new Event('pointerdown')))
  assert.equal(help.attributes['aria-expanded'], false)

  const footer = findAll(dialog, (node) => node.tagName === 'footer')[0]
  const findAdvance = () => findAll(footer, (node) => node.attributes?.class === 'ob-btn ob-btn-accent')[0]
  const advance = findAdvance()
  act(() => advance.click())
  assert.equal(findAdvance(), advance, 'advancing keeps the same focusable button')
  let canceled = false
  act(() => dialog.listeners.cancel.call(dialog, {
    type: 'cancel',
    preventDefault: () => { canceled = true },
  }))
  assert.equal(canceled, true, 'cancel uses the setup dismissal path')
  assert.deepEqual(closedSteps, [1], 'dismissal passes the current step for resuming')
})
