import assert from 'node:assert/strict'
import { test } from 'node:test'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'

test('late back-check results and errors are discarded when the translation changes', async (t) => {
  const makeTranslation = (sourceText) => ({
    id: sourceText,
    kind: 'translate',
    targetLanguage: 'Japanese',
    sourceText,
    translations: [{ tone: 'Natural', text: `Translation of ${sourceText}` }],
    notes: [],
  })
  const history = [makeTranslation('A'), makeTranslation('B')]
  const assessmentA = { summary: 'Assessment of A', issues: [], checks: [] }
  const assessmentB = { summary: 'Assessment of B', issues: [], checks: [] }
  let checkRequest
  let translationRequest
  const config = {
    providers: [{ id: 'local', baseUrl: 'http://localhost/v1', apiKey: 'test' }],
    defaultModel: { providerId: 'local', model: 'test' },
  }
  t.mock.module('@tik-choco/mistai/preact', {
    namedExports: { useLlmConfig: () => ({ config }), useRoomProviders: () => {} },
  })
  const mockSource = (path, namedExports) => {
    t.mock.module(new URL(`../src/${path}.ts`, import.meta.url).href, { namedExports })
  }
  const unexpectedNetwork = () => assert.fail('Unexpected network access')
  t.mock.method(globalThis, 'fetch', unexpectedNetwork)
  mockSource('lib/mistNodeShared', {
    createSharedMistaiNode: unexpectedNetwork,
    ensureNode: unexpectedNetwork,
    currentNodeId: () => 'test-node',
    NODE_ID_STORAGE_KEY: 'test-node-id',
  })
  mockSource('hooks/useHistoryPanel', { useHistoryPanel: () => ({ history, updateHistory: () => {} }) })
  mockSource('lib/api', {
    readImageText: unexpectedNetwork,
    translateText: ({ sourceText }) => {
      translationRequest = { ...Promise.withResolvers(), sourceText }
      return translationRequest.promise
    },
    checkBackTranslation: ({ sourceText, translations }) => {
      checkRequest = { ...Promise.withResolvers(), sourceText, translations }
      return checkRequest.promise
    },
  })
  globalThis.localStorage = { getItem: () => null, setItem: () => {} }
  globalThis.document = {}
  const container = { childNodes: [] }
  t.after(() => {
    act(() => render(null, container))
    delete globalThis.localStorage
    delete globalThis.document
  })

  const { useTranslator } = await import('../src/hooks/useTranslator.ts')
  let translator
  function Harness() {
    translator = useTranslator()
    return null
  }
  act(() => render(h(Harness), container))

  function startTranslationB() {
    assert.equal(translator.autoBackCheck, false)
    act(() => translator.setSourceText('B'))
    act(() => translator.runTranslate())
    assert.equal(translator.status, 'loading')
    assert.equal(translationRequest.sourceText, 'B')
  }

  for (const change of ['restore history', 'translate again', 'restore history while translating']) {
    for (const outcome of ['resolve', 'reject']) {
      await t.test(`${change}, then the old check ${outcome}s`, async () => {
        if (change === 'restore history while translating') startTranslationB()
        act(() => translator.restoreHistoryItem(history[0]))
        let pendingA
        act(() => { pendingA = translator.handleCheckBackTranslation() })
        const requestA = checkRequest
        assert.equal(requestA.sourceText, 'A')
        assert.equal(translator.backTranslationStatus, 'loading')

        if (change === 'restore history') {
          act(() => translator.restoreHistoryItem(history[1]))
        } else {
          if (change === 'translate again') startTranslationB()
          const { translations, notes } = history[1]
          await act(async () => { translationRequest.resolve({ translations, notes }) })
        }
        assert.equal(translator.result.sourceText, 'B')
        assert.equal(checkRequest, requestA)

        await act(async () => {
          if (outcome === 'resolve') requestA.resolve(assessmentA)
          else requestA.reject(new Error('Check for A failed'))
          await pendingA
        })
        assert.equal(translator.backTranslation, null)
        assert.equal(translator.backTranslationStatus, 'idle')
        assert.equal(translator.error, '')
        assert.equal(translator.canCheckBackTranslation, true)

        await act(async () => {
          const pendingB = translator.handleCheckBackTranslation()
          assert.equal(checkRequest.sourceText, 'B')
          assert.deepEqual(checkRequest.translations, history[1].translations)
          checkRequest.resolve(assessmentB)
          await pendingB
        })
        assert.equal(translator.backTranslation, assessmentB)
        assert.equal(translator.backTranslationStatus, 'done')
      })
    }
  }
})
