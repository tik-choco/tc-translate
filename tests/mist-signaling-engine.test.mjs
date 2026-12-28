import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { MistNode } from '@tik-choco/mistlib-web'
import { mistSignalingConfig } from '../src/lib/mistSignaling.ts'

test('the locked engine knows nostr_auto', () => {
  const wasm = new URL('mistlib_wasm_bg.wasm', import.meta.resolve('@tik-choco/mistlib'))
  assert.ok(readFileSync(wasm).includes('nostr_auto'))
})

test('the web wrapper hands the app signaling config to the engine unchanged', () => {
  const config = mistSignalingConfig()
  assert.equal(config.signaling.mode, 'nostr_auto')
  assert.deepEqual(new MistNode('node', config).config, mistSignalingConfig())
})
