import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startRealtimeStt } from '../src/lib/realtimeStt.ts'
import { needsManualCommit, transcribeAudio } from '../src/lib/voice.ts'

const connection = { baseUrl: 'https://stt.example/v1', apiKey: 'dummy' }

const models = [
  ['gpt-transcribe', true, false],
  ['gpt-4o-transcribe', false, false],
  ['gpt-live-transcribe', true, true],
  ['gpt-realtime-whisper', false, true],
]

test('batch uses only the supported fields and reads detected languages defensively', async (t) => {
  let form
  let detected = [null, { code: 'fr' }, 'ja', {}, { code: 42 }, { code: '' }, { code: 'ja' }]
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    form = init.body
    return Response.json({ text: 'ok', languages: detected })
  })
  const transcribe = (model, languages) => transcribeAudio({ connection, model, audio: new Blob(['x']), languages })
  for (const [model, list] of [...models, ['openai/gpt-transcribe', true], ['gpt-4o-mini-transcribe'], ['whisper-1']]) {
    for (const codes of [['ja'], ['ja', 'fr'], []]) {
      assert.deepEqual(await transcribe(model, codes), { text: 'ok', languages: ['fr', 'ja'] })
      assert.deepEqual(form.getAll('languages[]'), list ? codes : [])
      assert.deepEqual(form.getAll('language'), !list && codes.length === 1 ? codes : [])
    }
  }
  for (detected of [undefined, null, 'fr', { code: 'fr' }]) {
    assert.deepEqual(await transcribe('whisper-1'), { text: 'ok', languages: [] })
  }
})

function startSession(t, model, languages = ['ja']) {
  const session = { sent: [], segments: [], info: [], live: [], errors: [], closed: 0, context: 'initial' }
  globalThis.WebSocket = class {
    static CONNECTING = 0
    static OPEN = 1
    readyState = 1
    constructor(url, protocols) { Object.assign(session, { socket: this, url, protocols }) }
    send(data) { session.sent.push(JSON.parse(data)) }
    close() { this.readyState = 3 }
  }
  session.getUserMedia = t.mock.fn(async () => ({ getTracks: () => [] }))
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia: session.getUserMedia } },
  })
  globalThis.AudioContext = class {
    createMediaStreamSource() { return { connect() {}, disconnect() {} } }
    createScriptProcessor() { return (session.processor = { connect() {}, disconnect() {} }) }
    async close() {}
  }
  session.receive = (event) => session.socket.onmessage({ data: JSON.stringify(event) })
  session.controller = new AbortController()
  t.after(() => session.controller.abort())
  session.done = startRealtimeStt({
    signal: session.controller.signal,
    connection,
    model,
    micDeviceId: '',
    languages,
    getContext: () => session.context,
    onLiveText: (text) => session.live.push(text),
    onSegment: (text, info) => {
      session.segments.push(text)
      session.info.push(info)
    },
    onError: (message) => session.errors.push(message),
    onClose: () => { session.closed += 1 },
  })
  session.commit = (item_id) => session.receive({ type: 'input_audio_buffer.committed', item_id })
  session.item = (kind, item_id, fields) => session.receive({
    type: `conversation.item.input_audio_transcription.${kind}`, item_id, ...fields,
  })
  session.finish = (id) => session.item('completed', id, { transcript: id })
  session.socket.onopen()
  return session
}

test('realtime transcription speaks the GA protocol and streams after session.updated', async (t) => {
  const session = startSession(t, 'gpt-transcribe')
  assert.equal(session.url, 'wss://stt.example/v1/realtime?intent=transcription')
  assert.deepEqual(session.protocols, ['realtime', 'openai-insecure-api-key.dummy'])
  assert.deepEqual(session.sent, [{
    type: 'session.update',
    session: {
      type: 'transcription',
      audio: {
        input: {
          format: { type: 'audio/pcm', rate: 24000 },
          transcription: { model: 'gpt-transcribe', languages: ['ja'] },
          turn_detection: { type: 'server_vad' },
        },
      },
    },
  }])
  session.receive({ type: 'session.created' })
  assert.equal(session.getUserMedia.mock.callCount(), 0)
  session.receive({ type: 'session.updated' })
  await session.done

  session.processor.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array([0, 1]) } })
  assert.deepEqual(session.sent[1], { type: 'input_audio_buffer.append', audio: 'AAD/fw==' })
  session.receive({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'こんにちは' })
  session.receive({ type: 'conversation.item.input_audio_transcription.failed', error: { message: 'unintelligible' } })
  assert.deepEqual(session.segments, ['こんにちは'])
  assert.deepEqual(session.errors, ['unintelligible'])
  session.socket.onclose()
  assert.equal(session.closed, 1)
})

test('realtime language updates preserve the model, format and turn detection', async (t) => {
  assert.equal(needsManualCommit('openai/gpt-live-transcribe-2026-06-01'), true)
  assert.equal(needsManualCommit('gpt-realtime-whisper-2026'), true)
  assert.equal(needsManualCommit('openai/gpt-transcribe-2026'), false)
  for (const [model, list, manual] of models) {
    const session = startSession(t, model)
    session.receive({ type: 'session.updated' })
    const handle = await session.done
    handle.setLanguages(['fr', 'en'])
    session.receive({ type: 'session.updated' })
    assert.equal(session.getUserMedia.mock.callCount(), 1)
    assert.deepEqual(session.sent, [['ja'], ['fr', 'en']].map((languages) => ({
      type: 'session.update',
      session: {
        type: 'transcription',
        audio: {
          input: {
            format: { type: 'audio/pcm', rate: 24000 },
            transcription: { model, ...(list ? { languages } : languages.length === 1 ? { language: 'ja' } : {}) },
            turn_detection: manual ? null : { type: 'server_vad' },
          },
        },
      },
    })))
    session.receive({ type: 'error', error: { message: 'bad update' } })
    assert.deepEqual(session.errors, ['bad update'])
    session.controller.abort()
  }
})

test('a session rejected before it starts fails the connect so callers can fall back', async (t) => {
  const refused = startSession(t, 'gpt-transcribe')
  refused.receive({ type: 'error', error: { message: 'beta shape disabled' } })
  await assert.rejects(refused.done, /beta shape disabled/)
  const dropped = startSession(t, 'gpt-transcribe')
  dropped.socket.onclose()
  await assert.rejects(dropped.done, /closed/)
  for (const session of [refused, dropped]) {
    assert.equal(session.getUserMedia.mock.callCount(), 0)
    assert.deepEqual([session.errors, session.closed], [[], 0])
  }
})

async function connected(t, model = 'gpt-transcribe') {
  const session = startSession(t, model, ['ja', 'en'])
  session.receive({ type: 'session.updated' })
  await session.done
  return session
}

test('manual VAD sends buffered onset, trailing silence and one commit per utterance, carrying context FIFO', async (t) => {
  const session = await connected(t, 'openai/gpt-live-transcribe')
  function frames(value, count) {
    const frame = new Float32Array(480).fill(value)
    for (let i = 0; i < count; i++) {
      session.processor.onaudioprocess({ inputBuffer: { getChannelData: () => frame } })
    }
  }
  frames(0, 80)
  assert.equal(session.sent.length, 1)
  frames(0.1, 12)
  const audio = session.sent.slice(1)
  assert.ok(audio.every(({ type }) => type === 'input_audio_buffer.append'))
  const silent = audio.filter(({ audio }) => Buffer.from(audio, 'base64').every((byte) => byte === 0))
  assert.equal(silent.length, 15)
  assert.equal(audio.length - silent.length, 12)
  session.context = 'second'
  frames(0, 30)
  assert.deepEqual(session.sent.at(-1), { type: 'input_audio_buffer.commit' })
  const messages = session.sent.length
  frames(0, 100)
  assert.equal(session.sent.length, messages)
  frames(0.2, 10)
  session.context = 'later'
  frames(0, 35)
  assert.equal(session.sent.filter(({ type }) => type === 'input_audio_buffer.commit').length, 2)
  session.finish('unannounced')
  session.commit('a')
  session.commit('b')
  session.finish('b')
  session.finish('a')
  assert.deepEqual(session.info.map((info) => info.context), ['later', 'initial', 'second'])
})

test('server VAD defers language changes until commit and uses the latest selection', async (t) => {
  const s = await connected(t)
  const handle = await s.done
  s.receive({ type: 'input_audio_buffer.speech_started', item_id: 'a' })
  handle.setLanguages(['ja', 'fr'])
  handle.setLanguages(['ja', 'zh'])
  assert.equal(s.sent.length, 1)
  s.commit('a')
  assert.equal(s.sent.length, 2)
  assert.deepEqual(s.sent.at(-1).session.audio.input.transcription.languages, ['ja', 'zh'])
})

test('manual VAD updates language hints after sending the local commit', async (t) => {
  const s = await connected(t, 'gpt-live-transcribe')
  const handle = await s.done
  const feed = (value) => s.processor.onaudioprocess({
    inputBuffer: { getChannelData: () => new Float32Array(480).fill(value) },
  })
  for (let i = 0; i < 12; i++) feed(0.1)
  handle.setLanguages(['fr', 'zh'])
  assert.equal(s.sent.filter((message) => message.type === 'session.update').length, 1)
  for (let i = 0; i < 35; i++) feed(0)
  assert.equal(s.sent.at(-2).type, 'input_audio_buffer.commit')
  assert.deepEqual(s.sent.at(-1).session.audio.input.transcription.languages, ['fr', 'zh'])
})

test('live text spans unfinished turns and contexts are captured at speech start or first sight', async (t) => {
  const s = await connected(t)
  s.receive({ type: 'input_audio_buffer.speech_started', item_id: 'a' })
  s.context = 'next'
  s.commit('a')
  s.commit('b')
  s.context = 'changed'
  s.item('delta', 'b', { delta: 'B' })
  s.item('delta', 'a', { delta: 'A' })
  s.item('delta', 'b', { delta: '!' })
  assert.equal(s.live.at(-1), 'AB!')
  s.item('completed', 'a', { transcript: 'A', languages: [{ code: 'fr' }, null] })
  assert.equal(s.live.at(-1), 'B!')
  s.finish('b')
  assert.equal(s.live.at(-1), '')
  assert.deepEqual(s.info.map(({ context, languages }) => ({ context, languages })), [{ context: 'initial', languages: ['fr'] }, { context: 'next', languages: [] }])
})

test('committed items complete in spoken order while unannounced items pass through', async (t) => {
  const s = await connected(t)
  s.commit('a')
  s.commit('b')
  s.finish('b')
  s.item('delta', 'unknown', { delta: 'partial' })
  s.context = 'changed'
  s.finish('unknown')
  s.item('completed', undefined, { transcript: 'anonymous' })
  assert.deepEqual(s.segments, ['unknown', 'anonymous'])
  assert.equal(s.info[0].context, 'initial')
  s.finish('a')
  assert.deepEqual(s.segments, ['unknown', 'anonymous', 'a', 'b'])
})

test('commit order also applies to partials that arrived before acknowledgement', async (t) => {
  const s = await connected(t)
  s.item('delta', 'b', { delta: 'second' })
  s.item('delta', 'a', { delta: 'first' })
  s.commit('a')
  s.commit('b')
  assert.equal(s.live.at(-1), 'firstsecond')
  s.finish('b')
  assert.equal(s.live.at(-1), 'first')
})

test('a failed head releases later results and clears its live text', async (t) => {
  const s = await connected(t)
  s.commit('a')
  s.commit('b')
  s.item('delta', 'a', { delta: 'A' })
  s.finish('b')
  assert.equal(s.live.at(-1), 'A')
  s.item('failed', 'a', { error: { message: 'failed' } })
  assert.equal(s.live.at(-1), '')
  assert.deepEqual(s.errors, ['failed'])
  assert.deepEqual(s.segments, ['b'])
})

test('five seconds unblocks a result without losing a late completion or its context', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const s = await connected(t)
  s.commit('a')
  s.context = 'later'
  s.commit('b')
  s.finish('b')
  t.mock.timers.tick(4999)
  assert.deepEqual(s.segments, [])
  t.mock.timers.tick(1)
  assert.deepEqual(s.segments, ['b'])
  s.finish('a')
  const ordered = s.info.map(({ order, context }, i) => ({ order, context, text: s.segments[i] }))
    .sort((a, b) => a.order - b.order)
  assert.deepEqual(ordered.map(({ text, context }) => [text, context]), [['a', 'initial'], ['b', 'later']])
})

test('abort and server close flush all held results in order', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const abort of [true, false]) {
    const s = await connected(t)
    for (const id of ['a', 'b', 'c', 'd']) s.commit(id)
    s.finish('d')
    s.finish('b')
    assert.deepEqual(s.segments, [])
    if (abort) s.controller.abort()
    else s.socket.onclose()
    assert.deepEqual(s.segments, ['b', 'd'])
    t.mock.timers.tick(10000)
    assert.deepEqual(s.segments, ['b', 'd'])
    assert.equal(s.processor.onaudioprocess, null)
  }
})
