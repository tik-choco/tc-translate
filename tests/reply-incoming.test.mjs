import assert from 'node:assert/strict'
import { test } from 'node:test'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'

class Element {
  childNodes = []
  attributes = {}
  listeners = {}
  onclick = null
  oninput = null
  value = ''

  setAttribute(name, value) { this.attributes[name] = value }
  removeAttribute(name) { delete this.attributes[name] }
  addEventListener(type, listener) { this.listeners[type] = listener }

  insertBefore(child, reference) {
    child.parentNode?.removeChild(child)
    const index = reference ? this.childNodes.indexOf(reference) : this.childNodes.length
    this.childNodes.splice(index, 0, child)
    child.parentNode = this
  }

  removeChild(child) {
    this.childNodes.splice(this.childNodes.indexOf(child), 1)
    child.parentNode = null
  }

  get nextSibling() {
    return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null
  }

  get textContent() {
    return this.data ?? this.childNodes.map((child) => child.textContent).join('')
  }

  dispatch(type) {
    this.listeners[type].call(this, { type, currentTarget: this, target: this })
  }

  find(predicate) {
    if (predicate(this)) return this
    for (const child of this.childNodes) {
      const match = child.find(predicate)
      if (match) return match
    }
  }
}

test('the received-message action translates the field and only pastes when it is blank', async (t) => {
  const unexpectedNetwork = () => assert.fail('Unexpected network access')
  t.mock.method(globalThis, 'fetch', unexpectedNetwork)
  t.mock.module(new URL('../src/lib/mistNodeShared.ts', import.meta.url).href, {
    namedExports: { createSharedMistaiNode: unexpectedNetwork, ensureNode: unexpectedNetwork, currentNodeId: () => 'test-node', NODE_ID_STORAGE_KEY: 'test-node-id' },
  })
  const requests = []
  t.mock.module(new URL('../src/lib/llm.ts', import.meta.url).href, {
    namedExports: {
      requestChatCompletion: async ({ messages }) => {
        const { message } = JSON.parse(messages.at(-1).content)
        requests.push(message)
        return `Translation of ${message}`
      },
    },
  })

  let readClipboard
  const readText = t.mock.fn(() => readClipboard())
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText } })
  globalThis.localStorage = { getItem: () => null }
  globalThis.document = {
    documentElement: {},
    createElementNS: () => new Element(),
    createTextNode: (data) => Object.assign(new Element(), { data }),
  }
  const container = new Element()
  t.after(() => {
    act(() => render(null, container))
    delete navigator.clipboard
    delete globalThis.localStorage
    delete globalThis.document
  })

  const { defaultNuance } = await import('../src/constants.ts')
  const { ReplyPanel } = await import('../src/features/reply/ReplyPanel.tsx')
  const { applyUiLanguageForNative } = await import('../src/i18n/index.ts')
  const settings = { baseUrl: 'http://localhost/v1', model: 'test' }
  const locales = [
    ['English', 'Translate', 'Paste & translate'],
    ['Japanese', '翻訳', '貼り付けて翻訳'],
    ['Chinese (Simplified)', '翻译', '粘贴并翻译'],
    ['Chinese (Traditional)', '翻譯', '貼上並翻譯'],
  ]
  for (const [nativeLanguage, translate, pasteAndTranslate] of locales) {
    applyUiLanguageForNative(nativeLanguage)
    act(() => render(h(ReplyPanel, { settings, nativeLanguage, nuance: defaultNuance }), container))
    const field = container.find((node) => node.attributes.id === 'reply-partner-message')
    const button = container.find((node) => node.attributes.class?.includes('reply-paste-translate-button'))

    function enterText(text) {
      act(() => {
        field.value = text
        field.dispatch('input')
      })
    }

    function checkLabel(label) {
      assert.equal(button.textContent, label)
      assert.equal(button.attributes.title, label)
    }

    async function translateMessage(message, clipboardReads) {
      requests.length = 0
      readText.mock.resetCalls()
      await act(async () => {
        button.dispatch('click')
        await new Promise(setImmediate)
      })
      assert.deepEqual(requests, [message])
      assert.equal(readText.mock.callCount(), clipboardReads)
      assert.equal(field.value, message)
      const output = container.find((node) => node.attributes.class === 'reply-incoming-translation')
      assert.equal(output.textContent, `Translation of ${message}`)
    }

    enterText('Typed message')
    checkLabel(translate)
    readClipboard = async () => { throw new DOMException('Permission denied', 'NotAllowedError') }
    await translateMessage('Typed message', 0)

    enterText('Manually pasted message')
    readClipboard = async () => 'Different clipboard message'
    await translateMessage('Manually pasted message', 0)

    enterText('')
    checkLabel(pasteAndTranslate)
    await translateMessage('Different clipboard message', 1)
    checkLabel(translate)

    enterText('   ')
    checkLabel(pasteAndTranslate)
    const clipboard = Promise.withResolvers()
    readClipboard = () => clipboard.promise
    requests.length = 0
    readText.mock.resetCalls()
    act(() => button.dispatch('click'))
    assert.equal(readText.mock.callCount(), 1)
    enterText('Typed while the clipboard was pending')
    await act(async () => {
      clipboard.resolve('Different clipboard message')
      await clipboard.promise
    })
    assert.equal(field.value, 'Typed while the clipboard was pending')
    assert.deepEqual(requests, [])
  }
})
