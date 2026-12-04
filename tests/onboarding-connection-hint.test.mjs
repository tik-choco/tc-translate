import assert from 'node:assert/strict'
import { test } from 'node:test'

// Stands in for the library's MistaiError with the fields the hint reads: code, message and details.status.
class MistaiError extends Error {
  constructor(code, message, details) {
    super(message)
    this.code = code
    this.details = details
  }
}

test('connection test hints separate provider outages from URL, key and model problems', async (t) => {
  // Keep the module graph offline, as the onboarding sample test does.
  t.mock.module(new URL('../src/lib/storage.ts', import.meta.url).href, {
    namedExports: { loadNativeLanguage: () => 'Japanese' },
  })
  t.mock.module(new URL('../src/lib/llm.ts', import.meta.url).href, {
    namedExports: { requestChatCompletion: () => { throw new Error('offline') } },
  })
  t.mock.module(new URL('../src/lib/api.ts', import.meta.url).href, {
    namedExports: { fetchModelIds: () => { throw new Error('offline') } },
  })
  t.mock.module('@tik-choco/mistai', {
    namedExports: { formatMistaiError: () => '', MESSAGES_EN: {}, MESSAGES_JA: {}, MistaiError },
  })
  const { connectionTestHint } = await import('../src/components/Onboarding.tsx')
  const upstream = (status, message = `LLM API returned an error (${status}).`) =>
    new MistaiError('UPSTREAM_HTTP_ERROR', message, { status })

  assert.equal(connectionTestHint(upstream(503)), 'ob-test-provider-unavailable')
  for (const status of [500, 502, 504]) {
    assert.equal(connectionTestHint(upstream(status)), 'ob-test-provider-unavailable', `HTTP ${status} should match HTTP 503`)
  }

  assert.equal(connectionTestHint(upstream(429)), 'ob-test-rate-limit')
  assert.equal(connectionTestHint(upstream(401)), 'ob-test-check-key')
  assert.equal(connectionTestHint(upstream(403)), 'ob-test-check-key')
  assert.equal(
    connectionTestHint(upstream(404, 'LLM API returned an error (404): {"error":{"code":"model_not_found"}}')),
    'ob-test-check-model',
  )
  assert.equal(
    connectionTestHint(upstream(400, 'LLM API returned an error (400): The model `gpt-x` does not exist')),
    'ob-test-check-model',
  )
  // A model message on a 5xx keeps the model hint rather than the wait-and-retry one.
  assert.equal(
    connectionTestHint(upstream(502, 'LLM API returned an error (502): {"error":{"code":"model_not_found"}}')),
    'ob-test-check-model',
  )
  assert.equal(connectionTestHint(new MistaiError('MODEL_NOT_SHARED', 'The model is not shared.')), 'ob-test-check-model')

  // A 404 without a model message still points at the Base URL.
  assert.equal(connectionTestHint(upstream(404)), 'ob-test-check-url')
  // Network failures never reach the HTTP status branch.
  assert.equal(connectionTestHint(new MistaiError('UPSTREAM_REQUEST_FAILED', 'LLM API request failed: fetch failed')), 'ob-test-check-url')
  assert.equal(connectionTestHint(new TypeError('fetch failed')), 'ob-test-check-url')
})
