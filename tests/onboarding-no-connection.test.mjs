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
  oninput = null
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

  close() {
    this.open = false
  }

  querySelector() {
    return null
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

function buttonWithText(root, text) {
  return findAll(root, (node) => node.tagName === 'button' && node.textContent === text)[0]
}

function installDom(t) {
  const containers = []
  globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout })
  globalThis.document = Object.assign(new EventTarget(), {
    documentElement: { clientWidth: 360, clientHeight: 640 },
    createElementNS: (_namespace, tagName) => new Element(tagName),
    createElement: (tagName) => new Element(tagName),
    createTextNode: (data) => ({ data, get textContent() { return this.data } }),
  })
  t.after(() => {
    act(() => containers.forEach((container) => render(null, container)))
    delete globalThis.document
    delete globalThis.window
  })
  return () => {
    const container = new Element('div')
    containers.push(container)
    return container
  }
}

const noEngine = { providers: [], baseUrl: '', apiKey: '', model: '' }

test('the finish screen says whether translation is ready, and saved connections can be picked', async (t) => {
  // Everything here is offline: no connection test or model lookup runs.
  t.mock.module(new URL('../src/lib/storage.ts', import.meta.url).href, {
    namedExports: { loadNativeLanguage: () => 'Japanese' },
  })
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
  const { findReusableConnections, providerNeedsSetup } = await import('../src/lib/connectionStatus.ts')
  const { networkProviderBaseUrl } = await import('@tik-choco/mistai/llm-config')
  applyUiLanguageForNative('Japanese')
  const createContainer = installDom(t)

  function mount(initialSettings, initialStep = 0) {
    const calls = { closed: [], settings: 0, saved: [] }
    const container = createContainer()
    let settings = initialSettings
    const draw = () => render(h(Onboarding, {
      initialStep,
      nativeLanguage: 'Japanese',
      onNativeLanguageChange: () => {},
      settings,
      reusableConnections: providerNeedsSetup(settings) ? findReusableConnections(settings.providers) : [],
      onApplyConnection: (draft) => {
        settings = { ...settings, ...draft }
        draw()
      },
      onUseSavedConnection: (connection) => {
        calls.saved.push(connection)
        const provider = settings.providers.find((provider) => provider.id === connection.providerId)
        settings = { ...settings, baseUrl: provider.baseUrl, apiKey: provider.apiKey, model: connection.model }
        draw()
      },
      onOpenSettings: () => { calls.settings += 1 },
      onClose: (step) => calls.closed.push(step),
      returnFocus: { current: null },
    }), container)
    act(draw)
    const footer = findAll(container, (node) => node.tagName === 'footer')[0]
    const advance = () => findAll(footer, (node) => node.attributes?.class === 'ob-btn ob-btn-accent')[0]
    return { container, calls, advance }
  }
  const title = (container) => findAll(container, (node) => node.tagName === 'h2')[0].textContent

  // Skipping the AI step: the last screen must not claim translation is ready.
  const skipped = mount(noEngine)
  act(() => skipped.advance().click())
  assert.equal(skipped.advance().textContent, 'スキップして次へ')
  act(() => skipped.advance().click())
  assert.equal(title(skipped.container), 'セットアップを終えました')
  assert.doesNotMatch(skipped.container.textContent, /準備完了/)
  assert.match(skipped.container.textContent, /翻訳には AI の接続が必要です/)
  const openSettings = buttonWithText(skipped.container, '設定を開く')
  assert.ok(openSettings, 'the unconnected finish screen offers Settings')
  act(() => openSettings.click())
  assert.deepEqual(skipped.calls.closed, [null])
  assert.equal(skipped.calls.settings, 1)

  // A room can be configured even though the direct API fields are empty.
  const connected = mount({
    ...noEngine, baseUrl: networkProviderBaseUrl('saved-room'), model: 'room-model',
  })
  act(() => connected.advance().click())
  assert.equal(connected.advance().textContent, '次へ')
  act(() => connected.advance().click())
  assert.equal(title(connected.container), '準備完了です！')
  assert.doesNotMatch(connected.container.textContent, /翻訳には AI の接続が必要です/)
  assert.equal(buttonWithText(connected.container, '設定を開く'), undefined)

  const saved = mount({
    ...noEngine,
    providers: [{ id: 'local', label: 'LM Studio', baseUrl: 'http://localhost:1234/v1', apiKey: '', models: ['local-model'] }],
  })
  act(() => saved.advance().click())
  const useSaved = buttonWithText(saved.container, 'LM Studio を使う')
  assert.ok(useSaved, 'the saved connection is detected')
  act(() => useSaved.click())
  assert.deepEqual(saved.calls.saved.map(({ providerId, model }) => ({ providerId, model })), [{ providerId: 'local', model: 'local-model' }])
  assert.equal(title(saved.container), '準備完了です！')

  const direct = mount(noEngine, 1)
  const [url, , model] = findAll(direct.container, (node) => node.tagName === 'input')
  for (const [input, value] of [[url, 'http://localhost:1234/v1'], [model, 'local-model']]) {
    input.value = value
    act(() => input.listeners.input.call(input, { type: 'input', target: input }))
  }
  act(() => direct.advance().click())
  assert.equal(title(direct.container), '準備完了です！')

  const resumed = mount(noEngine, 2)
  assert.equal(title(resumed.container), 'セットアップを終えました')
  act(() => resumed.advance().click())
  assert.deepEqual(resumed.calls.closed, [null])
})

test('Translate shows why it is disabled and offers Settings or a saved room', async (t) => {
  t.mock.module(new URL('../src/lib/storage.ts', import.meta.url).href, {
    namedExports: { loadNativeLanguage: () => 'Japanese' },
  })
  const { TranslatorPanel } = await import('../src/components/TranslatorPanel.tsx')
  const { defaultNuance } = await import('../src/constants.ts')
  const { applyUiLanguageForNative } = await import('../src/i18n/index.ts')
  applyUiLanguageForNative('Japanese')
  const createContainer = installDom(t)
  let opened = 0
  const used = []
  const container = createContainer()
  const draw = (providerNeedsSetup) => act(() => render(h(TranslatorPanel, {
    inputRef: { current: null },
    sourceText: 'Sample input',
    status: 'idle',
    mode: 'translate',
    targetLanguage: 'English',
    nativeLanguage: 'Japanese',
    nuance: defaultNuance,
    performanceMode: 'normal',
    providerNeedsSetup,
    canTranslate: !providerNeedsSetup,
    reusableConnections: [{ providerId: 'room', model: 'm', label: 'my-room', kind: 'room' }],
    onUseSavedConnection: (connection) => used.push(connection.providerId),
    onOpenSettings: () => { opened += 1 },
  }), container))

  draw(true)
  const translate = buttonWithText(container, '翻訳')
  assert.equal(translate.attributes.disabled, true)
  const hint = findAll(container, (node) => node.attributes?.class === 'translate-setup-hint')[0]
  assert.equal(hint.parentNode, translate.parentNode.parentNode.parentNode)
  const [reason] = hint.childNodes
  assert.equal(translate.attributes['aria-describedby'], reason.attributes.id)
  assert.equal(reason.textContent, '翻訳には AI の接続が必要です。')
  act(() => buttonWithText(hint, 'AI Network「my-room」を使う').click())
  act(() => buttonWithText(hint, '設定を開く').click())
  assert.deepEqual(used, ['room'])
  assert.equal(opened, 1)

  draw(false)
  assert.equal(buttonWithText(container, '翻訳').attributes.disabled, undefined)
  assert.doesNotMatch(container.textContent, /翻訳には AI の接続が必要です。/)
})

test('engine setup and saved-connection detection', async () => {
  const { providerNeedsSetup, findReusableConnections } = await import('../src/lib/connectionStatus.ts')
  const { networkProviderBaseUrl } = await import('@tik-choco/mistai/llm-config')
  assert.equal(providerNeedsSetup(noEngine), true)
  assert.equal(providerNeedsSetup({ baseUrl: '', apiKey: 'sk-x', model: 'gpt-4o-mini' }), true)
  assert.equal(providerNeedsSetup({ baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' }), true)
  assert.equal(providerNeedsSetup({ baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-x', model: 'gpt-4o-mini' }), false)
  assert.equal(providerNeedsSetup({ baseUrl: 'http://localhost:1234/v1', apiKey: '', model: 'local' }), false)

  const providers = [
    { id: 'shared-default', label: 'Shared default', baseUrl: 'http://localhost:1234/v1', apiKey: '' },
    { id: 'local', label: 'Local', baseUrl: 'http://localhost:11434/v1', apiKey: '', models: ['b'] },
    { id: 'off', label: 'Off', baseUrl: 'http://localhost:9/v1', apiKey: '', enabled: false, models: ['c'] },
    { id: 'nomodel', label: 'No model', baseUrl: 'http://localhost:8/v1', apiKey: '' },
    { id: 'nokey', label: 'Hosted', baseUrl: 'https://api.openai.com/v1', apiKey: '', models: ['d'] },
    {
      id: 'room', label: 'Room', baseUrl: networkProviderBaseUrl('saved-room'), apiKey: '',
      models: ['speech', 'chat'], modelInfo: { speech: { kind: 'tts' } },
    },
  ]
  assert.deepEqual(
    findReusableConnections(providers, { providerId: 'shared-default', model: 'a' }),
    [
      { providerId: 'shared-default', model: 'a', label: 'Shared default', kind: 'api' },
      { providerId: 'local', model: 'b', label: 'Local', kind: 'api' },
      { providerId: 'room', model: 'chat', label: 'Room', kind: 'room' },
    ],
  )
})
