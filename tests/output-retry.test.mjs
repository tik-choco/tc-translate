import assert from 'node:assert/strict'
import { after, mock, test } from 'node:test'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'

const unexpectedNetwork = () => assert.fail('Unexpected network access')
const mistNodeMock = mock.module(new URL('../src/lib/mistNodeShared.ts', import.meta.url).href, {
  namedExports: { createSharedMistaiNode: unexpectedNetwork, ensureNode: unexpectedNetwork, currentNodeId: () => 'test-node', NODE_ID_STORAGE_KEY: 'test-node-id' },
})
after(() => mistNodeMock.restore())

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

  addEventListener(type, listener) {
    this.listeners[type] = listener
  }

  removeEventListener(type) {
    delete this.listeners[type]
  }

  dispatch(type) {
    this.listeners[type].call(this, { type, currentTarget: this, target: this })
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

  get textContent() {
    return this.childNodes.map((child) => child.textContent).join('')
  }
}

function installDom(t, containers = []) {
  globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  globalThis.document = {
    documentElement: {},
    createElement: (tagName) => new Element(tagName),
    createElementNS: (_namespace, tagName) => new Element(tagName),
    createTextNode: (data) => ({ data, get textContent() { return this.data } }),
  }
  t.after(() => {
    for (const container of containers) act(() => render(null, container))
    delete globalThis.document
    delete globalThis.localStorage
  })
}

function findAll(node, predicate, found = []) {
  if (predicate(node)) found.push(node)
  for (const child of node.childNodes ?? []) findAll(child, predicate, found)
  return found
}

const retryButtons = (container) => findAll(container, (node) => node.tagName === 'button')
const errorText = (container) => findAll(container, (node) => node.attributes?.class === 'error-text')[0]?.textContent

const settings = { baseUrl: 'http://localhost/v1', apiKey: 'test', model: 'test-model', performanceMode: 'fast' }

const outputProps = {
  speechSupported: false,
  playbackLanguageSupported: false,
  speakingId: null,
  speechLoadingId: null,
  onSpeak: () => {},
  speechDownloadSupported: false,
  speechDownloadingId: null,
  onDownloadSpeech: () => {},
  providerNeedsSetup: false,
  onOpenSettings: () => {},
  rubyStatus: 'idle',
  rubyTokens: [],
}

test('Example and Explain errors show Retry only when a retry can run', async (t) => {
  installDom(t)
  const { applyUiLanguageForNative } = await import('../src/i18n/index.ts')
  applyUiLanguageForNative('English')
  const { ExampleOutput } = await import('../src/components/ExampleOutput.tsx')
  const { ExplainOutput } = await import('../src/components/ExplainOutput.tsx')

  for (const [Output, failure] of [
    [ExampleOutput, 'Could not generate examples.'],
    [ExplainOutput, 'Could not explain the text.'],
  ]) {
    for (const canRetry of [true, false]) {
      const container = new Element('div')
      let retries = 0
      act(() => render(h(Output, {
        ...outputProps,
        sourceText: 'Hello',
        status: 'error',
        result: null,
        canRetry,
        onRetry: () => { retries += 1 },
      }), container))

      assert.equal(errorText(container), failure)
      const buttons = retryButtons(container)
      if (canRetry) {
        assert.equal(buttons.length, 1)
        assert.equal(buttons[0].textContent, 'Retry')
        buttons[0].dispatch('click')
        assert.equal(retries, 1)
      } else {
        assert.equal(buttons.length, 0)
      }
      act(() => render(null, container))
    }
  }
})

test('a failed Example or Explain request offers Retry only while the input allows it', async (t) => {
  const containers = []
  installDom(t, containers)
  let requests = 0
  const failRequest = async () => {
    requests += 1
    throw new Error('offline')
  }
  t.mock.module(new URL('../src/lib/example.ts', import.meta.url).href, {
    namedExports: { generateExamples: failRequest },
  })
  t.mock.module(new URL('../src/lib/explain.ts', import.meta.url).href, {
    namedExports: { explainText: failRequest, explainRuby: async () => [] },
  })
  const { applyUiLanguageForNative } = await import('../src/i18n/index.ts')
  applyUiLanguageForNative('English')
  const { useExample } = await import('../src/hooks/useExample.ts')
  const { useExplain } = await import('../src/hooks/useExplain.ts')
  const { ExampleOutput } = await import('../src/components/ExampleOutput.tsx')
  const { ExplainOutput } = await import('../src/components/ExplainOutput.tsx')

  function ExampleHarness({ sourceText, onHook }) {
    const example = useExample({ settings, sourceText, nativeLanguage: 'English' })
    onHook(example)
    return h(ExampleOutput, {
      ...outputProps,
      sourceText,
      status: example.exampleStatus,
      result: example.exampleResult,
      canRetry: example.canExample,
      onRetry: () => example.handleExample(),
    })
  }

  function ExplainHarness({ sourceText, onHook }) {
    const explain = useExplain({ settings, sourceText, nativeLanguage: 'English' })
    onHook(explain)
    return h(ExplainOutput, {
      ...outputProps,
      sourceText,
      status: explain.explainStatus,
      result: explain.explainResult,
      rubyStatus: explain.explainRubyStatus,
      rubyTokens: explain.explainRubyTokens,
      canRetry: explain.canExplain,
      onRetry: () => explain.handleExplain(),
    })
  }

  async function checkRetryFollowsInput({ Harness, start, failure }) {
    const container = new Element('div')
    containers.push(container)
    let hook
    const mount = (sourceText) => act(() => render(h(Harness, {
      sourceText,
      onHook: (next) => { hook = next },
    }), container))

    mount('Hello')
    const beforeFailure = requests
    await act(() => start(hook))
    assert.equal(requests, beforeFailure + 1)
    assert.equal(errorText(container), failure)
    assert.equal(retryButtons(container).length, 1)

    // Input cleared: a retry cannot run, so the error stays without a dead Retry button.
    mount('')
    assert.equal(errorText(container), failure)
    assert.equal(retryButtons(container).length, 0)

    // Input restored: Retry is offered again and reruns the request.
    mount('Hello')
    const beforeRetry = requests
    await act(async () => retryButtons(container)[0].dispatch('click'))
    assert.equal(requests, beforeRetry + 1)
    assert.equal(errorText(container), failure)
    assert.equal(retryButtons(container).length, 1)
  }

  await checkRetryFollowsInput({
    Harness: ExampleHarness,
    start: (hook) => hook.handleExample(),
    failure: 'Could not generate examples.',
  })
  await checkRetryFollowsInput({
    Harness: ExplainHarness,
    start: (hook) => hook.handleExplain(),
    failure: 'Could not explain the text.',
  })
})
