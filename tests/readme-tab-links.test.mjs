import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { tabIdFromHash, tabIds } from '../src/tab-route.ts'

const appUrl = 'https://tik-choco.github.io/tc-translate/'
const readmes = ['README.md', 'README.ja.md', 'README.zh.md']
const linkedTools = ['reply', 'kanji', 'transcribe']

function usageSection(markdown) {
  const start = markdown.indexOf('## Usage')
  assert.notEqual(start, -1, 'README has a Usage section')
  const end = markdown.indexOf('\n## ', start + 1)
  return markdown.slice(start, end === -1 ? undefined : end)
}

for (const file of readmes) {
  test(`${file} links to the offline sample and each tool tab`, () => {
    const usage = usageSection(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'))
    const links = [...usage.matchAll(/\]\((https:\/\/[^)\s]+)\)/g)]
      .map(([, url]) => url)
      .filter((url) => url.startsWith(appUrl))

    assert.deepEqual(links, [`${appUrl}?sample=1`, ...linkedTools.map((id) => `${appUrl}#${id}`)])
  })
}

test('tab hashes open their tab and anything else opens Translate', () => {
  for (const id of tabIds) assert.equal(tabIdFromHash(`#${id}`), id)
  assert.equal(tabIdFromHash(''), 'translate')
  assert.equal(tabIdFromHash('#'), 'translate')
  assert.equal(tabIdFromHash('#unknown'), 'translate')
  assert.equal(tabIdFromHash('#Reply'), 'translate')
})
