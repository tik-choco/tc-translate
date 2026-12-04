import assert from 'node:assert/strict'
import { test } from 'node:test'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'

test('a PDF import keeps readable pages and reports the failed page numbers', async (t) => {
  t.mock.module(new URL('../src/lib/storage.ts', import.meta.url).href, {
    namedExports: { loadNativeLanguage: () => 'English' },
  })
  t.mock.module(new URL('../src/lib/pdf.ts', import.meta.url).href, {
    namedExports: {
      renderPdfPages: async function* () {
        for (const pageNumber of [1, 2, 3]) yield { pageNumber, pageCount: 3, dataUrl: `page-${pageNumber}` }
      },
    },
  })
  let failing = []
  t.mock.module(new URL('../src/lib/api.ts', import.meta.url).href, {
    namedExports: {
      readImageText: async ({ image }) => {
        if (failing.includes(image.dataUrl)) throw new Error(`Failed ${image.dataUrl}`)
        return image.dataUrl
      },
    },
  })
  const { usePdfImport } = await import('../src/hooks/usePdfImport.ts')
  const { applyUiLanguageForNative } = await import('../src/i18n/index.ts')

  let pdfImport
  let text = ''
  function Harness() {
    pdfImport = usePdfImport({ settings: {}, sourceText: '', setSourceText: (value) => { text = value } })
    return null
  }
  globalThis.document = { documentElement: {} }
  const container = { childNodes: [] }
  t.after(() => {
    render(null, container)
    delete globalThis.document
  })
  await act(() => render(h(Harness), container))
  const importPdf = () => act(() => pdfImport.importPdfFile({ name: 'sample.pdf' }))

  failing = ['page-2']
  for (const [language, message] of [
    ['English', 'No text was extracted from these PDF pages: 2'],
    ['Japanese', 'テキストを抽出できなかった PDF のページ: 2'],
    ['Chinese (Simplified)', '未能提取文本的 PDF 页码：2'],
    ['Chinese (Traditional)', '未能擷取文字的 PDF 頁碼：2'],
  ]) {
    applyUiLanguageForNative(language)
    text = ''
    await importPdf()
    assert.equal(text, 'page-1\n\npage-3')
    assert.equal(pdfImport.pdfImportError, message)
  }

  failing = []
  await importPdf()
  assert.equal(text, 'page-1\n\npage-2\n\npage-3')
  assert.equal(pdfImport.pdfImportError, '')

  failing = ['page-1', 'page-2', 'page-3']
  await importPdf()
  assert.equal(pdfImport.pdfImportError, 'Failed page-3')
})
