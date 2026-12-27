import assert from 'node:assert/strict'
import { test } from 'node:test'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'

test('clearing the input or restoring History discards pending proofreading', async (t) => {
  const saved = {
    id: 'saved',
    kind: 'proofread',
    sourceText: 'Saved input',
    proofread: { correctedText: 'Saved correction', corrections: [], summary: '' },
  }
  const history = [saved]
  const config = {
    providers: [{ id: 'local', baseUrl: 'http://localhost/v1', apiKey: 'test' }],
    defaultModel: { providerId: 'local', model: 'test' },
  }
  const unexpectedNetwork = () => assert.fail('Unexpected network access')
  let request
  t.mock.method(globalThis, 'fetch', unexpectedNetwork)
  t.mock.module('@tik-choco/mistai/preact', {
    namedExports: { useLlmConfig: () => ({ config }), useRoomProviders: () => {} },
  })
  const mockSource = (path, namedExports) => {
    t.mock.module(new URL(`../src/${path}.ts`, import.meta.url).href, { namedExports })
  }
  mockSource('lib/mistNodeShared', {
    createSharedMistaiNode: unexpectedNetwork,
    ensureNode: unexpectedNetwork,
    currentNodeId: () => 'test-node',
    NODE_ID_STORAGE_KEY: 'test-node-id',
  })
  mockSource('hooks/useHistoryPanel', {
    useHistoryPanel: () => ({ history, addHistoryItem: (item) => history.push(item) }),
  })
  mockSource('lib/proofread', {
    proofreadText: ({ sourceText }) => {
      request = { ...Promise.withResolvers(), sourceText }
      return request.promise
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

  for (const restore of [false, true]) {
    for (const resolve of [true, false]) {
      await t.test(`${restore ? 'restore History' : 'clear input'}, then the request ${resolve ? 'resolves' : 'rejects'}`, async () => {
        act(() => translator.setSourceText('Current input'))
        act(() => translator.runProofread())
        assert.equal(request.sourceText, 'Current input')
        assert.equal(translator.proofreadStatus, 'loading')

        act(() => {
          if (restore) translator.restoreHistoryItem(saved)
          else translator.clearSourceInput()
        })
        await act(async () => {
          if (resolve) request.resolve({ correctedText: 'Late correction', corrections: [], summary: '' })
          else request.reject(new Error('Late proofreading error'))
        })

        assert.equal(translator.sourceText, restore ? saved.sourceText : '')
        assert.equal(translator.selectedHistory, restore ? saved : null)
        assert.equal(translator.proofreadResult, restore ? saved.proofread : null)
        assert.equal(translator.proofreadStatus, restore ? 'done' : 'idle')
        assert.equal(translator.error, '')
        assert.deepEqual(history, [saved])
      })
    }
  }
})
