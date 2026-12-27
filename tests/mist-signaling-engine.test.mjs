import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { MistNode } from '@tik-choco/mistlib-web'
import { mistSignalingConfig } from '@tik-choco/mistseed/signaling'

test('the locked engine knows nostr_auto', () => {
  const wasm = new URL('mistlib_wasm_bg.wasm', import.meta.resolve('@tik-choco/mistlib'))
  assert.ok(readFileSync(wasm).includes('nostr_auto'))
})

test('the web wrapper keeps every signaling value of mistseed', () => {
  const { signaling } = new MistNode('node', mistSignalingConfig()).config
  assert.equal(signaling.mode, 'nostr_auto')
  assert.partialDeepStrictEqual(signaling, mistSignalingConfig().signaling)
})
