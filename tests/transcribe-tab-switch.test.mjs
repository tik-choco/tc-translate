import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'

class Element {
  childNodes = []
  attributes = {}
  listeners = {}
  style = {}
  onclick = null

  constructor(tagName) {
    this.tagName = tagName
  }

  setAttribute(name, value) {
    this.attributes[name] = value
  }

  removeAttribute(name) {
    delete this.attributes[name]
  }

  insertBefore(child, reference) {
    child.parentNode?.removeChild(child)
    const index = reference ? this.childNodes.indexOf(reference) : this.childNodes.length
    this.childNodes.splice(index, 0, child)
    child.parentNode = this
  }

  removeChild(child) {
    this.childNodes.splice(this.childNodes.indexOf(child), 1)
    child.parentNode = null
  }

  get nextSibling() {
    return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null
  }

  addEventListener(type, listener) {
    this.listeners[type] = listener
  }

  removeEventListener(type) {
    delete this.listeners[type]
  }

  scrollIntoView() {}

  click() {
    this.listeners.click.call(this, { type: 'click', currentTarget: this, target: this })
  }

  get textContent() {
    return this.childNodes.map((child) => child.data ?? child.textContent).join('')
  }

  *findAll(tagName) {
    for (const child of this.childNodes) {
      if (child.tagName === tagName) yield child
      if (child instanceof Element) yield* child.findAll(tagName)
    }
  }
}

const flush = () => act(() => setImmediate())

function mockGlobal(t, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { configurable: true, value })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, key, original)
    else delete globalThis[key]
  })
}

function mic(t) {
  const track = { stop: t.mock.fn() }
  return { track, getTracks: () => [track] }
}

class MockRecorder {
  static instances = []
  state = 'inactive'
  mimeType = 'audio/webm'

  constructor() { MockRecorder.instances.push(this) }
  start() { this.state = 'recording' }
  stop() {
    this.state = 'inactive'
    queueMicrotask(() => {
      this.ondataavailable({ data: new Blob([new Uint8Array(2048)]) })
      this.onstop()
    })
  }
}

const sttConfig = {
  providers: [{ id: 'p', label: 'P', baseUrl: 'https://stt.example/v1', apiKey: 'k', enabled: true, models: ['whisper'] }],
  stt: { providerId: 'p', model: 'whisper' },
}

function mount(t, TranscribePanel, engine, settings = { baseUrl: '', apiKey: '', model: '' }) {
  const container = new Element('div')
  const props = {
    settings,
    onOpenSettings() {},
    sttSettings: { engine, model: engine === 'browser' ? '' : 'whisper', micDeviceId: '' },
    llmConfig: sttConfig,
  }
  const show = (active) => act(() => { render(h(TranscribePanel, { ...props, active }), container) })
  const toggle = () => [...container.findAll('button')].find((button) => 'aria-pressed' in button.attributes)
  show(true)
  t.after(() => render(null, container))
  return {
    start() {
      assert.equal(toggle().attributes['aria-pressed'], false)
      act(() => toggle().click())
    },
    hide: () => show(false),
    returnToTab() {
      show(true)
      assert.equal(toggle().attributes['aria-pressed'], false)
    },
    container,
  }
}

test('leaving Transcribe stops capture and keeps the transcript', async (t) => {
  mockGlobal(t, 'window', globalThis)
  mockGlobal(t, 'document', {
    documentElement: {},
    createElementNS: (_ns, tagName) => new Element(tagName),
    createTextNode: (data) => ({ data }),
  })
  mockGlobal(t, 'localStorage', { getItem: () => null })
  mockGlobal(t, 'MediaRecorder', MockRecorder)
  t.mock.module(new URL('../src/lib/mistNodeShared.ts', import.meta.url).href, {
    namedExports: { createSharedMistNode: assert.fail, ensureSharedMistNodeReady: assert.fail },
  })
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, 'https://stt.example/v1/audio/transcriptions')
    return Response.json({ text: 'last batch segment' })
  })
  const { TranscribePanel } = await import('../src/features/transcribe/TranscribePanel.tsx')

  await t.test('browser recognition stops and cannot restart on end', (t) => {
    const starts = t.mock.fn()
    const stops = t.mock.fn()
    let recognition
    mockGlobal(t, 'SpeechRecognition', class {
      constructor() { recognition = this }
      start = starts
      stop = stops
    })
    const view = mount(t, TranscribePanel, 'browser')
    view.start()
    act(() => recognition.onresult({
      resultIndex: 0,
      results: [Object.assign([{ transcript: 'hello there' }], { isFinal: true })],
    }))
    view.hide()
    assert.equal(stops.mock.callCount(), 1)
    recognition.onend?.()
    view.returnToTab()
    assert.match(view.container.textContent, /hello there/)
    assert.equal(starts.mock.callCount(), 1)
    view.start()
    view.hide() // Before recognition produces any results.
    recognition.onend?.()
    view.returnToTab()
    assert.equal(stops.mock.callCount(), 2)
    assert.equal(starts.mock.callCount(), 2)
  })

  await t.test('the log keeps every finalized utterance, whatever its length', (t) => {
    let recognition
    mockGlobal(t, 'SpeechRecognition', class {
      constructor() { recognition = this }
      start() {}
      stop() {}
    })
    const view = mount(t, TranscribePanel, 'browser')
    view.start()
    const say = (index, transcript, isFinal) => act(() => recognition.onresult({
      resultIndex: index,
      results: Object.assign([], { [index]: Object.assign([{ transcript }], { isFinal }), length: index + 1 }),
    }))
    say(0, 'short one', true)
    say(1, 'a noticeably longer second one', true)
    say(2, 'grows', true)
    say(3, 'grows further', true) // Same utterance finalized again, extended.
    say(4, 'cut off', false)
    act(() => recognition.onend())
    assert.match(view.container.textContent, /short one a noticeably longer second one grows further cut off/)
    assert.doesNotMatch(view.container.textContent, /grows grows/)
  })

  await t.test('live translation shows queued speech at once and streams each translation', async (t) => {
    mockGlobal(t, 'localStorage', {
      getItem: (key) => ({
        'tc-translate-simul-translate-enabled-v1': '1',
        'tc-translate-simul-translate-languages-v1': '["English"]',
      })[key] ?? null,
    })
    let recognition
    mockGlobal(t, 'SpeechRecognition', class {
      constructor() { recognition = this }
      start() {}
      stop() {}
    })
    const streams = []
    t.mock.method(globalThis, 'fetch', async () => new Response(
      new ReadableStream({ start: (controller) => { streams.push(controller) } }),
      { headers: { 'content-type': 'text/event-stream' } },
    ))
    const send = async (controller, content) => {
      controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`))
      await flush()
    }
    const view = mount(t, TranscribePanel, 'browser', { baseUrl: 'https://llm.example/v1', apiKey: 'dummy', model: 'm' })
    view.start()
    act(() => recognition.onresult({
      resultIndex: 0,
      results: ['一つ目です。', '二つ目です。'].map((transcript) => Object.assign([{ transcript }], { isFinal: true })),
    }))
    await flush()
    const originals = () => [...view.container.findAll('time')].map((time) => time.parentNode.childNodes[0].textContent)
    assert.deepEqual(originals(), ['一つ目です。', '二つ目です。'])
    assert.equal(streams.length, 1, 'segments are translated in order')

    await send(streams[0], 'The first')
    assert.match(view.container.textContent, /The first/)
    await send(streams[0], ' one.')
    streams[0].close()
    await flush()
    assert.match(view.container.textContent, /The first one\./)
    assert.equal(streams.length, 2)
    streams[1].close()
    view.hide()
    await flush()
  })

  await t.test('batch recording drains its last segment and releases a late permission grant', async (t) => {
    mockGlobal(t, 'WebSocket', class { constructor() { throw new Error('no realtime') } })
    const stream = mic(t)
    const getUserMedia = t.mock.fn(async () => stream)
    mockGlobal(t, 'navigator', { mediaDevices: { getUserMedia } })
    const view = mount(t, TranscribePanel, 'api')
    view.start()
    await flush()
    const [recorder] = MockRecorder.instances
    assert.equal(recorder.state, 'recording')
    view.hide()
    assert.equal(recorder.state, 'inactive')
    assert.equal(stream.track.stop.mock.callCount(), 1)
    await flush()
    view.returnToTab()
    assert.match(view.container.textContent, /last batch segment/)
    assert.equal(getUserMedia.mock.callCount(), 1)

    const permission = Promise.withResolvers()
    getUserMedia.mock.mockImplementationOnce(() => permission.promise)
    view.start()
    await flush()
    assert.equal(getUserMedia.mock.callCount(), 2)
    view.hide()
    view.returnToTab()
    // A fresh Start must not revive the earlier permission request.
    const nextPermission = Promise.withResolvers()
    getUserMedia.mock.mockImplementationOnce(() => nextPermission.promise)
    view.start()
    await flush()
    const lateStream = mic(t)
    permission.resolve(lateStream)
    await flush()
    assert.equal(lateStream.track.stop.mock.callCount(), 1)
    assert.equal(MockRecorder.instances.length, 1)
    view.hide()
    const nextStream = mic(t)
    nextPermission.resolve(nextStream)
    await flush()
    assert.equal(nextStream.track.stop.mock.callCount(), 1)
    view.returnToTab()
    assert.equal(MockRecorder.instances.length, 1)
    assert.match(view.container.textContent, /last batch segment/)
  })

  await t.test('realtime capture closes while connected, connecting, or awaiting permission', async (t) => {
    const sockets = []
    mockGlobal(t, 'WebSocket', class {
      static CONNECTING = 0
      static OPEN = 1
      readyState = 0
      constructor() { sockets.push(this) }
      open() {
        this.readyState = 1
        this.onopen()
        this.onmessage({ data: JSON.stringify({ type: 'session.updated' }) })
      }
      send() {}
      close() { this.readyState = 3 }
    })
    const createSource = t.mock.fn(() => ({ connect() {}, disconnect() {} }))
    const closeAudio = t.mock.fn(async () => {})
    mockGlobal(t, 'AudioContext', class {
      createMediaStreamSource = createSource
      createScriptProcessor() { return { connect() {}, disconnect() {} } }
      close = closeAudio
    })
    const stream = mic(t)
    const getUserMedia = t.mock.fn(async () => stream)
    mockGlobal(t, 'navigator', { mediaDevices: { getUserMedia } })
    const view = mount(t, TranscribePanel, 'api')
    view.start()
    sockets[0].open()
    await flush()
    act(() => sockets[0].onmessage({ data: JSON.stringify({
      type: 'conversation.item.input_audio_transcription.completed', transcript: 'realtime words',
    }) }))
    view.hide()
    assert.equal(sockets[0].readyState, 3)
    assert.equal(stream.track.stop.mock.callCount(), 1)
    assert.equal(closeAudio.mock.callCount(), 1)
    view.returnToTab()
    assert.match(view.container.textContent, /realtime words/)
    assert.equal(sockets.length, 1)

    view.start()
    view.hide() // Socket still connecting.
    assert.equal(sockets[1].readyState, 3)
    await flush()
    assert.equal(getUserMedia.mock.callCount(), 1)
    view.returnToTab()
    const permission = Promise.withResolvers()
    getUserMedia.mock.mockImplementationOnce(() => permission.promise)
    view.start()
    sockets[2].open()
    assert.equal(getUserMedia.mock.callCount(), 2)
    view.hide()
    assert.equal(sockets[2].readyState, 3)
    const lateStream = mic(t)
    permission.resolve(lateStream)
    await flush()
    assert.equal(lateStream.track.stop.mock.callCount(), 1)
    assert.equal(createSource.mock.callCount(), 1)
    assert.equal(getUserMedia.mock.callCount(), 2, 'cancellation does not start batch capture')
    view.returnToTab()
    assert.equal(sockets.length, 3)
    assert.match(view.container.textContent, /realtime words/)
  })
})
