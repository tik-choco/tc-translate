import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAgentTools, summarizeApprovalText, toolDefinitions } from '../src/lib/agent-tools/tools.ts'

const translation = (id, sourceText, text, createdAt, kind = 'translate') => ({
  id, kind, sourceText, targetLanguage: 'Japanese', createdAt,
  translations: [{ tone: 'Natural', text }], notes: [],
})
const settings = {
  baseUrl: 'https://example.test/v1', apiKey: 'secret', model: 'demo',
  tasks: { default: { ref: { providerId: 'example', model: 'demo' } } },
  providers: [{ id: 'example', label: 'Example LLM', baseUrl: 'https://example.test/v1', apiKey: 'secret' }],
  performanceMode: 'normal', reasoningEffort: 'none',
}
const args = { text: 'Hello 🌏', targetLanguage: 'Japanese' }
const context = () => ({ requestId: 1, signal: new AbortController().signal })
const request = (ctx, arguments_ = args) => ({ ...ctx, name: 'text', arguments: arguments_, definition: toolDefinitions.text })
function setup(overrides = {}) {
  return createAgentTools({
    loadHistory: async () => [],
    getSettings: () => settings,
    translate: async () => ({ translations: [{ tone: 'Natural', text: 'こんにちは' }], notes: ['not returned'] }),
    confirm: async () => true,
    ...overrides,
  })
}

test('history is read-only, sorted, bounded and filtered across text and language', async () => {
  const items = [
    translation('old', 'Hello', 'こんにちは', 1),
    translation('new', 'Bye', 'HELLO', 3),
    translation('other', 'Good morning', 'おはよう', 2),
    translation('proofread', 'Hello', 'hello', 4, 'proofread'),
  ]
  const { handlers } = setup({ loadHistory: async () => items })
  assert.equal(toolDefinitions.history_list.annotations.readOnlyHint, true)
  assert.deepEqual((await handlers.history_list({ query: 'heLLo', limit: 1 }, context())).items.map(x => x.id), ['new'])
  assert.deepEqual((await handlers.history_list({ query: 'Japanese' }, context())).items.map(x => x.id), ['new', 'other', 'old'])
  assert.equal(items[0].id, 'old')
  const many = setup({ loadHistory: async () => Array.from({ length: 25 }, (_, i) => translation(String(i), 'Hi', 'やあ', i)) })
  assert.equal((await many.handlers.history_list({}, context())).items.length, 10)
  assert.equal((await many.handlers.history_list({ limit: 100 }, context())).items.length, 20)
})

test('text requires approval, displays the destination and character count, propagates signal and returns only text', async () => {
  const ctx = context()
  let called = 0
  const tools = setup({
    confirm: async (preview, signal) => {
      assert.deepEqual(preview, { provider: 'Example LLM', model: 'demo', characters: 7, sourceText: args.text, targetLanguage: 'Japanese' })
      assert.equal(signal, ctx.signal)
      return true
    },
    translate: async params => {
      called++
      assert.equal(params.signal, ctx.signal)
      assert.equal(params.settings.baseUrl, settings.baseUrl)
      assert.equal(params.settings.apiKey, settings.apiKey)
      assert.equal(params.sourceText, args.text)
      assert.equal(params.sourceLanguage, 'auto')
      assert.equal(params.targetLanguage, 'Japanese')
      return { translations: [{ tone: 'Natural', text: 'こんにちは' }], notes: ['hidden'] }
    },
  })
  assert.equal(toolDefinitions.text.annotations.readOnlyHint, false)
  await assert.rejects(tools.handlers.text(args, ctx))
  assert.equal(await tools.confirm(request(ctx)), true)
  assert.deepEqual(await tools.handlers.text(args, ctx), { text: 'こんにちは' })
  await assert.rejects(tools.handlers.text(args, ctx))
  assert.equal(called, 1)
})

test('approval preserves full source text and normalized explicit languages; summary is Unicode-safe', async () => {
  const text = '🌏'.repeat(400) + '\n  end  '
  const input = { text, targetLanguage: ' Japanese ', sourceLanguage: ' English ' }
  const tools = setup({ confirm: async preview => {
    assert.equal(preview.sourceText, text)
    assert.equal(preview.sourceLanguage, 'English')
    assert.equal(preview.targetLanguage, 'Japanese')
    assert.equal(preview.characters, Array.from(text).length)
    assert.equal(summarizeApprovalText(preview.sourceText), '🌏'.repeat(400) + '…')
    return false
  } })
  assert.equal(await tools.confirm(request(context(), input)), false)
  assert.equal(summarizeApprovalText('🌏'.repeat(400)), '🌏'.repeat(400))
  assert.equal(summarizeApprovalText('  short\ntext  '), '  short\ntext  ')
})

test('denial, unset LLM, changed destination or changed arguments never send text', async () => {
  let called = 0
  let active = settings
  const translate = async () => { called++; throw Error('unexpected') }
  const denied = setup({ confirm: async () => false, translate })
  const ctx = context()
  assert.equal(await denied.confirm(request(ctx)), false)
  await assert.rejects(denied.handlers.text(args, ctx))
  const tools = setup({ getSettings: () => active, translate })
  assert.equal(await tools.confirm(request(ctx)), true)
  active = { ...settings, baseUrl: 'https://changed.test/v1' }
  await assert.rejects(tools.handlers.text(args, ctx))
  active = null
  assert.equal(await tools.confirm(request(ctx)), true)
  active = settings
  await assert.rejects(tools.handlers.text(args, ctx))
  assert.equal(await tools.confirm(request(ctx)), true)
  await assert.rejects(tools.handlers.text({ ...args, sourceLanguage: 'English' }, ctx))
  assert.equal(called, 0)
})

test('cancellation is checked before and after asynchronous work', async () => {
  const controller = new AbortController()
  const ctx = { requestId: 1, signal: controller.signal }
  const tools = setup({ translate: async () => {
    controller.abort()
    return { translations: [{ tone: 'Natural', text: 'ignored' }], notes: [] }
  } })
  assert.equal(await tools.confirm(request(ctx)), true)
  await assert.rejects(tools.handlers.text(args, ctx), { name: 'AbortError' })
  assert.equal(await tools.confirm(request(ctx)), false)
  await assert.rejects(tools.handlers.history_list({}, ctx), { name: 'AbortError' })
})

test('configuration modified in place during confirmation requires new approval', async () => {
  const active = { ...settings }
  const ctx = context()
  const tools = setup({
    getSettings: () => active,
    confirm: async () => { active.apiKey = 'changed'; return true },
    translate: async () => { assert.fail('must not send to changed configuration') },
  })
  assert.equal(await tools.confirm(request(ctx)), true)
  await assert.rejects(tools.handlers.text(args, ctx))
})
