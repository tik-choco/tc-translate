import assert from 'node:assert/strict'
import { test } from 'node:test'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'

class Element {
  childNodes = []
  attributes = {}
  listeners = {}
  value = ''
  onchange = null
  onclick = null

  constructor(tagName) {
    this.tagName = tagName
  }

  setAttribute(name, value) {
    this.attributes[name] = value
  }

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

  addEventListener(type, listener) {
    this.listeners[type] = listener
  }

  dispatch(type) {
    this.listeners[type].call(this, { type, currentTarget: this, target: this })
  }

  *findAll(tagName) {
    for (const child of this.childNodes) {
      if (child.tagName === tagName) yield child
      if (child instanceof Element) yield* child.findAll(tagName)
    }
  }
}

test('examples and explanations let listeners choose a language for Han-only snippets', async (t) => {
  t.mock.module(new URL('../src/lib/storage.ts', import.meta.url).href, {
    namedExports: { loadNativeLanguage: () => 'English' },
  })
  const { ExampleOutput } = await import('../src/components/ExampleOutput.tsx')
  const { ExplainOutput } = await import('../src/components/ExplainOutput.tsx')
  const { applyUiLanguageForNative } = await import('../src/i18n/index.ts')
  globalThis.document = {
    documentElement: {},
    createElementNS: (_namespace, tagName) => new Element(tagName),
    createTextNode: (textContent) => ({ textContent }),
  }
  t.after(() => { delete globalThis.document })

  const han = '学校'
  const kana = '学校です'
  const panels = [
    [ExampleOutput, { sentences: [{ text: han }, { text: kana }] }],
    [ExplainOutput, {
      overview: '',
      grammarPoints: [{ pattern: '学校', explanation: '', example: han }],
      vocabulary: [{ word: han, meaning: '' }, { word: kana, meaning: '' }],
    }],
  ]
  const locales = [
    ['English', 'Playback language'],
    ['Japanese', '再生言語'],
    ['Chinese (Simplified)', '朗读语言'],
  ]

  for (const [Panel, result] of panels) {
    for (const [locale, label] of locales) {
      applyUiLanguageForNative(locale)
      const container = new Element('div')
      const calls = []
      const props = {
        result,
        status: 'done',
        rubyTokens: [],
        sourceText: kana,
        speechSupported: true,
        playbackLanguageSupported: true,
        onSpeak: (text, lang) => calls.push([text, lang]),
      }
      render(h(Panel, props), container)
      const selects = [...container.findAll('select')]
      const buttons = [...container.findAll('button')]
      assert.equal(selects.length, Panel === ExplainOutput ? 2 : 1)
      for (const [index, select] of selects.entries()) {
        assert.equal(select.attributes['aria-label'], label)
        assert.equal(select.attributes.tabindex, undefined)
        assert.equal(select.value, 'ja-JP')
        for (const lang of ['zh-CN', 'ja-JP', 'zh-CN']) {
          act(() => {
            select.value = lang
            select.dispatch('change')
          })
          buttons[index].dispatch('click')
          buttons[index].dispatch('click')
          assert.deepEqual(calls.slice(-2), [[han, lang], [han, lang]])
        }
      }
      buttons.at(-1).dispatch('click')
      assert.deepEqual(calls.at(-1), [kana, 'ja-JP'])

      render(h(Panel, { ...props, result: { ...result } }), container)
      assert.equal(selects[0].value, 'ja-JP')
      render(h(Panel, { ...props, result: { ...result }, sourceText: han }), container)
      assert.equal(selects[0].value, 'zh-CN')
      render(h(Panel, { ...props, playbackLanguageSupported: false }), container)
      assert.equal([...container.findAll('select')].length, 0)
    }
  }
})
