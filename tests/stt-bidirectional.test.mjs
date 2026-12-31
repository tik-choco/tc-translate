import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'
import { SilenceSegmenter } from '../src/lib/silenceSegmenter.ts'

mock.module(new URL('../src/i18n/index.ts', import.meta.url).href, { namedExports: { t: String } })
const requestNetworkStt = mock.fn(async () => 'network text')
mock.module(new URL('../src/lib/network.ts', import.meta.url).href, {
  namedExports: { localizeNetworkError: String, requestNetworkStt },
})
const { useSttSegments } = await import('../src/features/transcribe/useSttSegments.ts')

const sampleRate = 16000
const frame = (level) => new Float32Array(sampleRate / 50).fill(level)

function feed(segmenter, level, count) {
  const samples = frame(level)
  return Array.from({ length: count }, () => segmenter.push(samples, sampleRate)).filter(Boolean)
}

test('quiet speech starts after 100 ms and ends after 600 ms of silence', () => {
  const detector = new SilenceSegmenter()
  assert.deepEqual(feed(detector, 0.0005, 50), [])
  assert.deepEqual(feed(detector, 0.004, 4), [])
  assert.equal(detector.hasActivity, true)
  assert.deepEqual(feed(detector, 0.004, 1), ['start'])
  assert.deepEqual(feed(detector, 0.0005, 29), [])
  assert.deepEqual(feed(detector, 0.0005, 1), ['end'])
  assert.equal(detector.hasActivity, false)
})

test('steady room noise and isolated clicks do not open turns', () => {
  const detector = new SilenceSegmenter()
  assert.deepEqual(feed(detector, 0.012, 1000), [])
  assert.deepEqual(feed(detector, 0.5, 1), [])
  assert.deepEqual(feed(detector, 0.012, 50), [])
  assert.equal(detector.hasActivity, false)
  assert.deepEqual(feed(detector, 0.08, 10), ['start'])
  assert.deepEqual(feed(detector, 0.012, 30), ['end'])
})

test('maximum duration closes sustained sound without endlessly reopening on noise', () => {
  const detector = new SilenceSegmenter(1000)
  feed(detector, 0, 10)
  assert.deepEqual(feed(detector, 0.1, 49), ['start'])
  assert.deepEqual(feed(detector, 0.1, 1), ['end'])
  assert.deepEqual(feed(detector, 0.1, 100), [])
})

function mockGlobal(t, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { configurable: true, value })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, key, original)
    else delete globalThis[key]
  })
}

const flush = () => act(() => setImmediate())

async function mount(t, { codes = ['ja', 'en'], model = 'gpt-transcribe', audio, realtime, network } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const recorders = []
  const contexts = []
  const sockets = []
  const tracks = []
  const forms = []
  const segments = []
  const container = { childNodes: [] }
  const unmount = () => act(() => { render(null, container) })
  t.after(unmount)
  mockGlobal(t, 'window', globalThis)
  mockGlobal(t, 'document', { documentElement: {} })
  mockGlobal(t, 'localStorage', { getItem: () => null })
  const getUserMedia = t.mock.fn(async () => {
    const track = { stop: t.mock.fn() }
    tracks.push(track)
    return { getTracks: () => [track] }
  })
  mockGlobal(t, 'navigator', { mediaDevices: { getUserMedia } })
  mockGlobal(t, 'MediaRecorder', class {
    state = 'inactive'
    mimeType = 'audio/webm'
    constructor(stream) {
      this.stream = stream
      recorders.push(this)
    }
    start() { this.state = 'recording' }
    stop() {
      assert.equal(this.state, 'recording')
      this.state = 'inactive'
      queueMicrotask(() => {
        this.ondataavailable({ data: new Blob([new Uint8Array(2048)]) })
        this.onstop()
      })
    }
  })
  mockGlobal(t, 'WebSocket', class {
    static CONNECTING = 0
    static OPEN = 1
    readyState = 1
    sent = []
    constructor() {
      if (!realtime) throw new Error('no realtime')
      sockets.push(this)
      queueMicrotask(() => {
        this.onopen()
        this.receive({ type: 'session.updated' })
      })
    }
    receive(event) { this.onmessage({ data: JSON.stringify(event) }) }
    send(data) { this.sent.push(JSON.parse(data)) }
    close() { this.readyState = 3 }
  })
  mockGlobal(t, 'AudioContext', audio === 'unavailable' ? undefined : class {
    sampleRate = sampleRate
    state = audio === 'suspended' ? 'suspended' : 'running'
    source = { connect() {}, disconnect: t.mock.fn() }
    processor = { connect() {}, disconnect: t.mock.fn() }
    close = t.mock.fn(async () => {})
    constructor() { contexts.push(this) }
    createMediaStreamSource(stream) {
      this.stream = stream
      return this.source
    }
    createScriptProcessor() {
      if (audio === 'throws') throw new Error('no processor')
      return this.processor
    }
    resume() { return new Promise(() => {}) }
  })
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    forms.push(body)
    return Response.json({ text: `segment ${forms.length}`, languages: [{ code: 'fr' }] })
  })
  const baseUrl = network ? 'mist-network://room' : 'https://stt.example/v1'
  const props = {
    sttSettings: { engine: network ? 'network' : 'api', model, micDeviceId: '' },
    llmConfig: {
      providers: [{ id: 'p', label: 'P', baseUrl, apiKey: '', enabled: true, models: [model] }],
      stt: { providerId: 'p', model },
    },
    speechLang: 'ja-JP',
    bidirectionalLanguages: codes,
    getContext: () => 'initial',
    onSegment: (text, { languages, context }) => segments.push({ text, languages, context }),
  }
  let stt
  function Probe(params) {
    stt = useSttSegments(params)
    return null
  }
  function update(changes) {
    Object.assign(props, changes)
    act(() => { render(h(Probe, props), container) })
  }
  update()
  act(() => stt.toggle())
  await flush()
  assert.equal(stt.mode, realtime ? 'realtime' : 'batch')
  return {
    recorders, contexts, sockets, tracks, forms, segments, update, fetch, getUserMedia, unmount,
    get stt() { return stt },
    tick: (ms) => act(() => t.mock.timers.tick(ms)),
    stop: () => act(() => stt.stop()),
    feed(level, count) {
      const samples = frame(level)
      const processor = contexts.at(-1).processor
      for (let i = 0; i < count; i++) processor.onaudioprocess({ inputBuffer: { getChannelData: () => samples } })
    },
  }
}

test('two-way batch drops idle chunks, snapshots hints and context together at speech start', async (t) => {
  const view = await mount(t)
  const { contexts, recorders, forms, segments, tracks } = view
  const [tap] = contexts
  assert.equal(tap.stream, recorders[0].stream)
  view.feed(0, 30)
  view.tick(8000)
  await flush()
  assert.equal(recorders.length, 2)
  assert.equal(forms.length, 0)

  view.update({ bidirectionalLanguages: ['en', 'fr'], getContext: () => 'speaking' })
  view.feed(0.1, 3)
  view.tick(8000)
  assert.equal(recorders[1].state, 'recording', 'onset is protected')
  view.feed(0.1, 7)
  view.update({ bidirectionalLanguages: ['ja', 'zh'], getContext: () => 'next' })
  view.tick(8000)
  assert.equal(recorders[1].state, 'recording')
  view.feed(0, 30)
  await flush()
  assert.equal(recorders.length, 3)
  assert.deepEqual(forms[0].getAll('languages[]'), ['en', 'fr'])
  assert.deepEqual(segments, [{ text: 'segment 1', context: 'speaking', languages: ['fr'] }])

  view.feed(0.1, 10)
  view.stop()
  await flush()
  assert.deepEqual(forms[1].getAll('languages[]'), ['ja', 'zh'])
  assert.deepEqual(segments[1], { text: 'segment 2', context: 'next', languages: ['fr'] })
  assert.equal(tap.processor.onaudioprocess, null)
  for (const fn of [tap.processor.disconnect, tap.source.disconnect, tap.close, tracks[0].stop]) {
    assert.equal(fn.mock.callCount(), 1)
  }
  assert.equal(recorders.length, 3)
})

test('off keeps fixed eight-second chunks and captures the single language once', async (t) => {
  const view = await mount(t, { codes: null, model: 'whisper-1' })
  view.update({ speechLang: 'fr-FR', getContext: () => 'next' })
  view.tick(7999)
  assert.equal(view.recorders[0].state, 'recording')
  view.tick(1)
  await flush()
  view.tick(8000)
  await flush()
  assert.equal(view.contexts.length, 0)
  assert.deepEqual(view.forms.map((form) => form.get('language')), ['ja', 'ja'])
  assert.deepEqual(view.segments.map((s) => s.context), ['initial', 'next'])
})

for (const audio of ['unavailable', 'throws', 'suspended']) {
  test(`two-way batch sends fixed chunks with AudioContext fallback (${audio})`, async (t) => {
    const view = await mount(t, { audio })
    view.tick(8000)
    await flush()
    assert.equal(view.forms.length, 1)
    assert.deepEqual(view.forms[0].getAll('languages[]'), ['ja', 'en'])
    view.stop()
    await flush()
    assert.equal(view.forms.length, 2)
    if (audio !== 'unavailable') assert.equal(view.contexts[0].close.mock.callCount(), 1)
  })
}

test('mode changes restart capture, code changes do not, unmount releases the new stream', async (t) => {
  const view = await mount(t, { codes: null })
  view.update({ bidirectionalLanguages: ['fr', 'en'] })
  await flush()
  assert.equal(view.tracks[0].stop.mock.callCount(), 1)
  assert.equal(view.recorders.length, 2)
  assert.deepEqual(view.forms[0].getAll('languages[]'), ['ja'])
  view.update({ bidirectionalLanguages: ['ja', 'fr'] })
  await flush()
  assert.equal(view.tracks.length, 2)
  view.update({ bidirectionalLanguages: null })
  await flush()
  assert.equal(view.contexts[0].close.mock.callCount(), 1)
  assert.equal(view.tracks[1].stop.mock.callCount(), 1)
  assert.equal(view.forms.length, 1, 'no speech in the two-way chunk')
  assert.equal(view.stt.isListening, true)
  view.unmount()
  assert.equal(view.tracks[2].stop.mock.callCount(), 1)
})

test('a late permission grant after another mode change releases its stream without creating a tap', async (t) => {
  const view = await mount(t, { codes: null })
  const grant = Promise.withResolvers()
  view.getUserMedia.mock.mockImplementationOnce(() => grant.promise)
  view.update({ bidirectionalLanguages: ['ja', 'en'] })
  await flush()
  view.update({ bidirectionalLanguages: null })
  await flush()
  const stop = t.mock.fn()
  grant.resolve({ getTracks: () => [{ stop }] })
  await flush()
  assert.equal(stop.mock.callCount(), 1)
  assert.equal(view.contexts.length, 0)
  assert.equal(view.recorders.length, 2)
  assert.equal(view.stt.isListening, true)
})

test('batch requests are serialized even when another utterance ends before a response', async (t) => {
  const view = await mount(t)
  const first = Promise.withResolvers()
  view.fetch.mock.mockImplementationOnce(() => first.promise)
  for (let i = 0; i < 2; i++) {
    view.feed(0.1, 10)
    view.feed(0, 30)
    await flush()
  }
  assert.equal(view.fetch.mock.callCount(), 1)
  first.resolve(Response.json({ text: 'first' }))
  await flush()
  assert.deepEqual(view.segments.map((s) => s.text), ['first', 'segment 1'])
})

test('network STT receives no hint and returns no detected languages', async (t) => {
  const view = await mount(t, { network: true })
  view.feed(0.1, 10)
  view.feed(0, 30)
  await flush()
  assert.deepEqual(view.segments, [{ text: 'network text', languages: [], context: 'initial' }])
  const [room, request] = requestNetworkStt.mock.calls[0].arguments
  assert.equal(room, 'room')
  assert.deepEqual(Object.keys(request).sort(), ['audio', 'fileName', 'model'])
  assert.equal(view.fetch.mock.callCount(), 0)
})

for (const model of ['gpt-transcribe', 'whisper-1']) {
  test(`realtime updates only effective hints for ${model} and restarts on mode change`, async (t) => {
    const view = await mount(t, { realtime: true, model })
    const [socket] = view.sockets
    view.update({ bidirectionalLanguages: ['ja', 'fr'] })
    view.update({ bidirectionalLanguages: ['ja', 'fr'] })
    view.update({ bidirectionalLanguages: ['fr'] })
    view.update({ bidirectionalLanguages: ['en', 'fr'] })
    const hints = socket.sent.map(({ session }) => session.audio.input.transcription)
    assert.deepEqual(hints, model === 'gpt-transcribe'
      ? [['ja', 'en'], ['ja', 'fr'], ['fr'], ['en', 'fr']].map((languages) => ({ model, languages }))
      : [{ model }, { model, language: 'fr' }, { model }])
    view.update({ bidirectionalLanguages: null })
    await flush()
    assert.equal(socket.readyState, 3)
    assert.equal(view.sockets.length, 2)
    view.update({ speechLang: 'fr' })
    assert.equal(view.sockets[1].sent.length, 1)
  })
}
