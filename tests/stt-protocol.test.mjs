import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startRealtimeStt } from '../src/lib/realtimeStt.ts'
import { transcribeAudio } from '../src/lib/voice.ts'

const connection = { baseUrl: 'https://stt.example/v1', apiKey: 'dummy' }

async function sentForm(t, model) {
  let form
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    form = init.body
    return Response.json({ text: 'ok' })
  })
  await transcribeAudio({ connection, model, audio: new Blob(['x']), language: 'ja' })
  return form
}

test('batch transcription sends the language hint in the field the model accepts', async (t) => {
  for (const model of ['gpt-transcribe', 'openai/gpt-transcribe']) {
    const form = await sentForm(t, model)
    assert.deepEqual(form.getAll('languages[]'), ['ja'])
    assert.equal(form.has('language'), false)
  }
  for (const model of ['gpt-4o-transcribe', 'gpt-4o-mini-transcribe', 'whisper-1']) {
    const form = await sentForm(t, model)
    assert.equal(form.get('language'), 'ja')
    assert.equal(form.has('languages[]'), false)
  }
})

function startSession(t, model) {
  const session = { sent: [], segments: [], errors: [], closed: 0 }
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
  session.done = startRealtimeStt({
    signal: new AbortController().signal,
    connection,
    model,
    micDeviceId: '',
    language: 'ja',
    onDelta() {},
    onSegment: (text) => session.segments.push(text),
    onError: (message) => session.errors.push(message),
    onClose: () => { session.closed += 1 },
  })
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

test('older models keep the single language hint in realtime sessions', async (t) => {
  const session = startSession(t, 'gpt-4o-transcribe')
  assert.deepEqual(session.sent[0].session.audio.input.transcription, { model: 'gpt-4o-transcribe', language: 'ja' })
  session.receive({ type: 'session.updated' })
  await session.done
  session.socket.onclose()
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
