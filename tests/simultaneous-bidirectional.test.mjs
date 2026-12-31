import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { h, render } from 'preact'
import { act } from 'preact/test-utils'

mock.module(new URL('../src/lib/mistNodeShared.ts', import.meta.url).href, {
  namedExports: { createSharedMistNode: assert.fail, ensureSharedMistNodeReady: assert.fail },
})
const { conversationLanguages, resolveSpokenLanguage, sttLanguageCodes } = await import('../src/lib/conversationLanguage.ts')

const simplified = 'Chinese (Simplified)'
const traditional = 'Chinese (Traditional)'

test('conversation languages combine the recognition language with the targets', () => {
  assert.deepEqual(conversationLanguages('ja', [simplified, 'English']), ['Japanese', simplified, 'English'])
  assert.deepEqual(conversationLanguages('ja', ['Japanese']), ['Japanese'])
  assert.deepEqual(conversationLanguages('zh-HK', ['Filipino']), [traditional, 'Filipino'])
  assert.deepEqual(sttLanguageCodes([simplified, traditional, 'Filipino', 'Hebrew']), ['zh', 'tl', 'he'])
})

test('the spoken language is decided only on clear evidence', () => {
  const jaZh = ['Japanese', simplified]
  const cases = [
    // Text alone.
    ['こんにちは', [], jaZh, 'Japanese'],
    ['你好，今天天气怎么样？', [], jaZh, simplified],
    ['谢谢', [], jaZh, simplified],
    ['iPhoneを買いました', [], ['Japanese', 'English'], 'Japanese'],
    ['Nice to meet you', [], ['Japanese', 'English'], 'English'],
    ['안녕하세요', [], ['Japanese', 'Korean'], 'Korean'],
    ['Olá, São João é ótimo', [], ['Japanese', 'Portuguese'], 'Portuguese'],
    // Kanji shared by both languages.
    ['了解', [], jaZh, undefined],
    ['大丈夫', [], jaZh, undefined],
    ['給与', [], jaZh, undefined],
    ['机上', [], jaZh, undefined],
    ['東京駅', [], jaZh, 'Japanese'],
    ['好', [], ['English', simplified], simplified],
    // The recognizer settles what the text cannot, but may not contradict it.
    ['了解', ['ja'], jaZh, 'Japanese'],
    ['好', ['zh'], jaZh, simplified],
    ['好', ['yue'], jaZh, simplified],
    ['了解', ['ja', 'zh'], jaZh, undefined],
    ['こんにちは', ['zh'], jaZh, undefined],
    ['Bonjour', ['fr'], ['Japanese', 'English'], undefined],
    ['Gracias', ['es'], ['English', 'Spanish'], 'Spanish'],
    ['Gracias', [], ['English', 'Spanish'], undefined],
    // Mixed or empty.
    ['「ありがとう」是什么意思', [], jaZh, undefined],
    ['What does ありがとう mean?', [], ['Japanese', 'English'], undefined],
    ['123!', ['ja'], jaZh, undefined],
    // One spoken Chinese, two written forms.
    ['谢谢你们', ['zh'], [simplified, traditional, 'English'], simplified],
    ['謝謝你們', ['zh'], [simplified, traditional, 'English'], traditional],
    ['好', ['zh'], [simplified, traditional, 'English'], undefined],
  ]
  for (const [text, detectedCodes, languages, expected] of cases) {
    assert.equal(resolveSpokenLanguage({ text, detectedCodes, languages }), expected, `${text} ${detectedCodes}`)
  }
})

class Element {
  childNodes = []
  attributes = {}
  listeners = {}
  style = {}
  onclick = null
  constructor(tagName) { this.tagName = tagName }
  setAttribute(name, value) { this.attributes[name] = value }
  removeAttribute(name) { delete this.attributes[name] }
  insertBefore(child, reference) {
    child.parentNode?.removeChild(child)
    this.childNodes.splice(reference ? this.childNodes.indexOf(reference) : this.childNodes.length, 0, child)
    child.parentNode = this
  }
  removeChild(child) {
    this.childNodes.splice(this.childNodes.indexOf(child), 1)
    child.parentNode = null
  }
  get nextSibling() { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null }
  addEventListener(type, listener) { this.listeners[type] = listener }
  removeEventListener(type) { delete this.listeners[type] }
  scrollIntoView() {}
  fire(type) { this.listeners[type]?.call(this, { type, currentTarget: this, target: this }) }
  get textContent() { return this.childNodes.map((child) => child.data ?? child.textContent).join('') }
  *all() {
    for (const child of this.childNodes) {
      if (!(child instanceof Element)) continue
      yield child
      yield* child.all()
    }
  }
}

function mockGlobal(t, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, key, original)
    else delete globalThis[key]
  })
}

const flush = async () => { for (let i = 0; i < 4; i += 1) await act(() => setImmediate()) }

// Realtime STT and the LLM are both mocked; only the request shapes are real.
async function mount(t, {
  mode = 'saver', targets = [simplified], bidirectional = '1', engine = 'api', identify = () => null, speechLang = 'ja', delay,
} = {}) {
  const stored = {
    'tc-translate-simul-translate-enabled-v1': '1',
    'tc-translate-simul-translate-languages-v1': JSON.stringify(targets),
    'tc-translate-transcribe-lang-v1': speechLang,
    ...(bidirectional === null ? {} : { 'tc-translate-simul-bidirectional-v1': bidirectional }),
  }
  // Hooks run in order: unmount while the mocked globals still exist.
  const container = new Element('div')
  t.after(() => act(() => { render(null, container) }))
  mockGlobal(t, 'window', globalThis)
  mockGlobal(t, 'document', {
    documentElement: {},
    createElementNS: (_ns, tagName) => new Element(tagName),
    createTextNode: (data) => ({ data }),
  })
  mockGlobal(t, 'localStorage', {
    getItem: (key) => stored[key] ?? null,
    setItem: (key, value) => { stored[key] = value },
  })
  mockGlobal(t, 'MediaRecorder', class {})
  mockGlobal(t, 'SpeechRecognition', class { start() {} stop() {} })
  mockGlobal(t, 'navigator', { language: 'en', mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } })
  mockGlobal(t, 'AudioContext', class {
    createMediaStreamSource() { return { connect() {}, disconnect() {} } }
    createScriptProcessor() { return { connect() {}, disconnect() {} } }
    async close() {}
  })
  const sockets = []
  mockGlobal(t, 'WebSocket', class {
    static CONNECTING = 0
    static OPEN = 1
    readyState = 1
    sent = []
    constructor() {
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
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    const [system, user] = JSON.parse(body).messages
    const input = JSON.parse(user.content)
    const kind = /You identify/.test(system.content) ? 'identify' : /orchestrator/.test(system.content) ? 'plan' : 'translate'
    requests.push({ kind, ...input, system: system.content })
    await delay?.(input)
    const content = kind === 'identify' ? JSON.stringify({ sourceLanguage: identify(input) })
      : kind === 'plan' ? JSON.stringify({ sourceLanguage: '', targets: input.candidateLanguages })
        : `<${input.targetLanguage}:${input.text}>`
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`, {
      headers: { 'content-type': 'text/event-stream' },
    })
  })

  const { TranscribePanel } = await import('../src/features/transcribe/TranscribePanel.tsx')
  const props = {
    active: true,
    settings: { baseUrl: 'https://llm.example/v1', apiKey: 'dummy', model: 'm', performanceMode: mode },
    onOpenSettings() {},
    sttSettings: { engine, model: engine === 'browser' ? '' : 'gpt-transcribe', micDeviceId: '' },
    llmConfig: {
      providers: [{ id: 'p', label: 'P', baseUrl: 'https://stt.example/v1', apiKey: '', enabled: true, models: ['gpt-transcribe'] }],
      stt: { providerId: 'p', model: 'gpt-transcribe' },
    },
  }
  act(() => { render(h(TranscribePanel, props), container) })
  const byClass = (name) => [...container.all()].filter((node) => ` ${node.class ?? node.attributes.class ?? node.className ?? ''} `.includes(` ${name} `))
  const byLabel = (label) => [...container.all()].find((node) => node.attributes['aria-label'] === label)
  const start = async () => {
    act(() => byLabel('Start recognition').fire('click'))
    await flush()
  }
  if (engine !== 'browser') await start()
  let turn = 0
  const commit = () => {
    const item_id = `item${++turn}`
    act(() => {
      sockets.at(-1).receive({ type: 'input_audio_buffer.speech_started', item_id })
      sockets.at(-1).receive({ type: 'input_audio_buffer.committed', item_id })
    })
    return item_id
  }
  const complete = (item_id, transcript, ...codes) => act(() => sockets.at(-1).receive({
    type: 'conversation.item.input_audio_transcription.completed',
    item_id,
    transcript,
    languages: codes.map((code) => ({ code })),
  }))
  return {
    container, sockets, requests, stored, commit, complete, byClass, byLabel, start,
    say: async (text, ...codes) => {
      complete(commit(), text, ...codes)
      // Short utterances wait for the grouping timer unless something flushes them.
      await new Promise((resolve) => setTimeout(resolve, /[。？?.！]$/.test(text) ? 0 : 2100))
      await flush()
    },
    targetsOf: (text) => requests.filter((request) => request.kind === 'translate' && request.text === text)
      .map((request) => request.targetLanguage),
    kinds: () => requests.map((request) => request.kind),
    sourceLabels: () => byClass('transcribe-simul-source-lang').map((node) => node.textContent),
    originals: () => byClass('transcribe-simul-original').map((node) => node.textContent),
  }
}

for (const mode of ['normal', 'saver', 'fast']) {
  test(`${mode}: alternating Japanese and Chinese is translated each way without a planning request`, async (t) => {
    const view = await mount(t, { mode })
    await view.say('駅はどこですか？', 'ja')
    await view.say('就在前面。', 'zh')
    await view.say('ありがとうございます。')
    await view.say('你们不客气。')
    assert.deepEqual(view.targetsOf('駅はどこですか？'), [simplified])
    assert.deepEqual(view.targetsOf('就在前面。'), ['Japanese'])
    assert.deepEqual(view.targetsOf('ありがとうございます。'), [simplified])
    assert.deepEqual(view.targetsOf('你们不客气。'), ['Japanese'])
    assert.deepEqual(view.kinds(), Array(4).fill('translate'))
    assert.deepEqual(view.sourceLabels(), ['Japanese', simplified, 'Japanese', simplified])
    assert.match(view.container.textContent, /<Japanese:就在前面。>/)
  })

  test(`${mode}: several targets receive everything but the spoken language`, async (t) => {
    const view = await mount(t, { mode, targets: [simplified, 'English'] })
    await view.say('駅はどこですか？')
    await view.say('Over there.')
    await view.say('谢谢你们。')
    assert.deepEqual(view.targetsOf('駅はどこですか？'), [simplified, 'English'])
    assert.deepEqual(view.targetsOf('Over there.'), ['Japanese', simplified])
    assert.deepEqual(view.targetsOf('谢谢你们。'), ['Japanese', 'English'])
  })

  test(`${mode}: short, mixed and undecidable speech reaches every language, or the model decides in normal mode`, async (t) => {
    const view = await mount(t, { mode, identify: ({ text }) => (text === '好。' ? simplified : null) })
    await view.say('好。')
    await view.say('「ありがとう」是什么意思？')
    await view.say('了解')
    const both = ['Japanese', simplified]
    assert.deepEqual(view.targetsOf('好。'), mode === 'normal' ? ['Japanese'] : both)
    assert.deepEqual(view.targetsOf('「ありがとう」是什么意思？'), both)
    assert.deepEqual(view.targetsOf('了解'), both)
    assert.deepEqual(view.sourceLabels(), [mode === 'normal' ? simplified : 'Language unclear', 'Language unclear', 'Language unclear'])
    assert.equal(view.kinds().filter((kind) => kind === 'identify').length, mode === 'normal' ? 3 : 0)
    assert.match(view.requests.at(-1).system, /repeat it unchanged/)
  })
}

test('captions keep the spoken order when completions and translations finish in reverse', async (t) => {
  const gate = Promise.withResolvers()
  const view = await mount(t, {
    targets: [simplified, 'English'],
    delay: ({ targetLanguage }) => (targetLanguage === simplified ? gate.promise : undefined),
  })
  const first = view.commit()
  const second = view.commit()
  view.complete(second, '就在前面。', 'zh')
  await flush()
  assert.deepEqual(view.originals(), [])
  view.complete(first, '駅はどこですか？', 'ja')
  await flush()
  assert.deepEqual(view.originals(), ['駅はどこですか？', '就在前面。'])
  assert.match(view.container.textContent, /<English:駅はどこですか？>/, 'the later target finished first')
  assert.deepEqual(view.targetsOf('就在前面。'), [], 'utterances are translated one after another')
  gate.resolve()
  await flush()
  assert.match(view.container.textContent, /<Chinese \(Simplified\):駅はどこですか？><?/)
  assert.deepEqual(view.targetsOf('就在前面。'), ['Japanese', 'English'])
})

test('late fragments are inserted in spoken order in captions and the transcript after timeout', async (t) => {
  const view = await mount(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const first = view.commit()
  const second = view.commit()
  const third = view.commit()
  view.complete(third, '三句目です。', 'ja')
  act(() => t.mock.timers.tick(5000))
  await flush()
  assert.deepEqual(view.originals(), ['三句目です。'])
  view.complete(second, '你好', 'zh')
  view.complete(first, '最初です', 'ja')
  await flush()
  assert.deepEqual(view.originals(), ['最初です', '你好', '三句目です。'])
  assert.equal(view.byClass('transcribe-log')[0].textContent, '最初です你好三句目です。')
  assert.deepEqual(view.targetsOf('最初です'), [simplified])
  assert.deepEqual(view.targetsOf('你好'), ['Japanese'])
})

test('a reply in the other language is never joined to the previous fragment', async (t) => {
  const view = await mount(t)
  view.complete(view.commit(), 'そうです', 'ja')
  view.complete(view.commit(), 'よね', 'ja')
  view.complete(view.commit(), '对', 'zh')
  view.complete(view.commit(), '了解')
  await new Promise((resolve) => setTimeout(resolve, 2100))
  await flush()
  assert.deepEqual(view.originals(), ['そうですよね', '对', '了解'])
})

test('an utterance keeps the conversation languages that were set when it started', async (t) => {
  const view = await mount(t, { targets: [simplified, 'English'] })
  const item = view.commit()
  act(() => view.byLabel('Remove English').fire('click'))
  assert.deepEqual(view.sockets.at(-1).sent.at(-1).session.audio.input.transcription.languages, ['ja', 'zh'])
  view.complete(item, 'そうですね。', 'ja')
  await flush()
  assert.deepEqual(view.targetsOf('そうですね。'), [simplified, 'English'])
  await view.say('はい。', 'ja')
  assert.deepEqual(view.targetsOf('はい。'), [simplified])
})

test('two-way is off by default and leaves one-way translation unchanged', async (t) => {
  const view = await mount(t, { bidirectional: null, mode: 'normal', targets: [simplified, 'English'] })
  const toggle = view.byLabel('Two-way')
  assert.ok(toggle)
  assert.deepEqual(view.sockets[0].sent[0].session.audio.input.transcription, { model: 'gpt-transcribe', languages: ['ja'] })
  await view.say('谢谢你们。', 'zh')
  assert.deepEqual(view.kinds(), ['plan', 'translate', 'translate'])
  assert.deepEqual(view.targetsOf('谢谢你们。'), [simplified, 'English'])
  assert.deepEqual(view.sourceLabels(), [])
  assert.doesNotMatch(view.requests.at(-1).system, /repeat it unchanged/)
})

test('one-way saver mode with a single target still translates speech already in that language', async (t) => {
  const view = await mount(t, { bidirectional: '0' })
  await view.say('谢谢你们。', 'zh')
  assert.deepEqual(view.targetsOf('谢谢你们。'), [simplified])
})

test('turning two-way on is remembered and restarts recognition with every language', async (t) => {
  const view = await mount(t, { bidirectional: null })
  const toggle = view.byLabel('Two-way')
  assert.equal(toggle.attributes['aria-checked'], false)
  act(() => toggle.fire('click'))
  await flush()
  assert.equal(view.stored['tc-translate-simul-bidirectional-v1'], '1')
  assert.equal(view.sockets.length, 2)
  assert.equal(view.sockets[0].readyState, 3)
  assert.deepEqual(view.sockets[1].sent[0].session.audio.input.transcription.languages, ['ja', 'zh'])
})

test('browser recognition disables two-way with a reason, even when it was saved on', async (t) => {
  const view = await mount(t, { engine: 'browser' })
  const toggle = view.byLabel('Two-way')
  assert.equal(toggle.attributes.disabled, true)
  assert.match(view.container.textContent, /Browser speech recognition listens for only one language/)
  assert.match(view.container.textContent, /Target languages/)
})

test('two-way asks for a second language when there is only one', async (t) => {
  const view = await mount(t, { targets: ['Japanese'] })
  assert.match(view.container.textContent, /Add a language other than the recognition language/)
  assert.deepEqual(view.sockets[0].sent[0].session.audio.input.transcription.languages, ['ja'])
})
