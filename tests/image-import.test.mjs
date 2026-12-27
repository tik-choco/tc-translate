import assert from 'node:assert/strict'
import { test } from 'node:test'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'

test('a dismissed image import cannot overwrite a newer draft', async (t) => {
  const config = {
    providers: [{ id: 'local', baseUrl: 'http://localhost/v1', apiKey: 'test' }],
    defaultModel: { providerId: 'local', model: 'test' },
  }
  const unexpectedNetwork = () => assert.fail('Unexpected network access')
  const requests = []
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
  mockSource('lib/api', {
    translateText: unexpectedNetwork,
    checkBackTranslation: unexpectedNetwork,
    readImageText: ({ onDelta }) => {
      const request = { ...Promise.withResolvers(), onDelta }
      requests.push(request)
      return request.promise
    },
  })

  globalThis.localStorage = { getItem: () => null, setItem: () => {} }
  globalThis.document = {}
  globalThis.FileReader = class {
    readAsDataURL() {
      this.result = 'data:image/png;base64,AA=='
      queueMicrotask(() => this.onload())
    }
  }
  const container = { childNodes: [] }
  t.after(() => {
    act(() => render(null, container))
    delete globalThis.localStorage
    delete globalThis.document
    delete globalThis.FileReader
  })

  const { useTranslator } = await import('../src/hooks/useTranslator.ts')
  let translator
  function Harness() {
    translator = useTranslator()
    return null
  }
  act(() => render(h(Harness), container))

  const file = { name: 'sample.png', type: 'image/png', size: 1 }
  async function startImport() {
    act(() => translator.clearSourceInput())
    act(() => translator.setSourceText('Draft'))
    let done
    await act(async () => {
      done = translator.handleImageFile(file)
      await new Promise((resolve) => setImmediate(resolve))
    })
    assert.equal(translator.isReadingImage, true)
    return { ...requests.at(-1), done }
  }

  const dismissals = [
    ['editing the source', () => translator.setSourceText('New draft'), 'New draft'],
    ['removing the image', () => translator.clearImageInput(), 'Draft'],
  ]
  for (const [name, dismiss, draft] of dismissals) {
    for (const resolve of [true, false]) {
      await t.test(`${name}, then the request ${resolve ? 'resolves' : 'rejects'}`, async () => {
        const request = await startImport()
        act(() => dismiss())
        assert.equal(translator.isReadingImage, false)
        assert.equal(translator.imageInput, null)

        await act(async () => {
          request.onDelta('Late chunk')
          if (resolve) request.resolve('Late result')
          else request.reject(new Error('Late OCR error'))
          await request.done
        })

        assert.equal(translator.sourceText, draft)
        assert.equal(translator.imageImportError, '')
      })
    }
  }

  await t.test('a dismissed import leaves a newer one running', async () => {
    const stale = await startImport()
    act(() => translator.clearImageInput())
    let done
    await act(async () => {
      done = translator.handleImageFile(file)
      await new Promise((resolve) => setImmediate(resolve))
    })
    const current = requests.at(-1)

    await act(async () => {
      stale.resolve('Late result')
      await stale.done
    })
    assert.equal(translator.sourceText, 'Draft')
    assert.equal(translator.isReadingImage, true)

    await act(async () => {
      current.resolve('Current result')
      await done
    })
    assert.equal(translator.sourceText, 'Draft\nCurrent result')
    assert.equal(translator.isReadingImage, false)
  })

  await t.test('an uninterrupted import appends the recognized text', async () => {
    const request = await startImport()
    act(() => request.onDelta('Recog'))
    assert.equal(translator.sourceText, 'Draft\nRecog')
    await act(async () => {
      request.resolve('Recognized')
      await request.done
    })
    assert.equal(translator.sourceText, 'Draft\nRecognized')
    assert.equal(translator.imageInput, null)
    assert.equal(translator.isReadingImage, false)
  })
})
