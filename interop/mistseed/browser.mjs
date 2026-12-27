// Isolated Chromium processes run the old and the new tc-translate build against each other.
// The apps, mistlib and WebRTC are real. Replaced: the relays (mistseed's LocalRelays), the AI service
// behind the provider (a small OpenAI-like server in this process) and the MCP gateway (gateway/).
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { isolatedArgs, LocalRelays } from '@tik-choco/mistseed/testing'
import { chromium } from 'playwright-core'
import { build } from 'vite'

const TIMEOUT = 60_000
const CONFIG = 'tc-shared-llm-config-v1', SETTINGS = 'tc-translate-provider-settings-v1', HISTORY = 'tc-translate-history-v1'
const NODE_ID = 'tc-translate-mistllm-node-id-v1', PAIRING = 'mist-mcp:v1:pairing'
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.mjs': 'text/javascript' }

/** `checkouts.old` and `checkouts.new` are built checkouts. */
export async function checkBrowsers({ checkouts, work, log }) {
  const gatewayDist = join(work, 'gateway')
  const modules = join(checkouts.new, 'node_modules/@tik-choco')
  await build({
    configFile: false, root: fileURLToPath(new URL('gateway', import.meta.url)), logLevel: 'warn',
    // The packages of the checked build, not the ones next to this script.
    resolve: { alias: {
      '@tik-choco/mistlib-mcp/mcp': join(modules, 'mistlib-mcp/dist/mcp/index.js'),
      '@tik-choco/mistlib-mcp/wire': join(modules, 'mistlib-mcp/dist/wire/index.js'),
      '@tik-choco/mistseed/identity/core': join(modules, 'mistseed/dist/identity/index.js'),
      '@tik-choco/mistseed/node': join(modules, 'mistseed/dist/node.js'),
    } },
    build: { outDir: gatewayDist, emptyOutDir: true, target: 'es2022', assetsDir: 'gateway-assets' },
  })

  // --- The one origin of all pages. The `build` cookie selects the version, so changing it is an update.
  const chats = []
  const server = createServer(async (request, response) => {
    const cookies = Object.fromEntries((request.headers.cookie ?? '').split('; ').map(part => part.split('=')))
    const { pathname } = new URL(request.url, 'http://localhost')
    const body = []
    for await (const chunk of request) body.push(chunk)
    if (pathname === '/fake/v1/models') {
      response.setHeader('content-type', 'application/json')
      return response.end(JSON.stringify({ data: [{ id: 'dummy-chat' }] }))
    }
    if (pathname === '/fake/v1/chat/completions') {
      const question = /question-[\w-]+/.exec(Buffer.concat(body).toString())?.[0]
      const chat = { from: cookies.player, question, start: Date.now() }
      chats.push(chat)
      await sleep(500)
      const text = JSON.stringify({ translations: [{ tone: 'Natural', text: `answer to ${question}` }], notes: [] })
      response.setHeader('content-type', 'text/event-stream')
      for (const content of text.match(/[\s\S]{1,12}/g)) response.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`)
      chat.end = Date.now()
      return response.end('data: [DONE]\n\n')
    }
    if (pathname === '/blank') { response.setHeader('content-type', 'text/html'); return response.end('<!doctype html><title>blank</title>') }
    const [root, file] = pathname === '/gateway' ? [gatewayDist, 'index.html']
      : pathname.startsWith('/gateway-assets/') ? [gatewayDist, pathname]
      : [join(checkouts[cookies.build] ?? checkouts.old, 'dist'), pathname === '/' ? 'index.html' : pathname]
    try {
      const data = await readFile(join(root, normalize(join('/', file))))
      response.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
      response.setHeader('cache-control', 'no-store')
      response.end(data)
    } catch { response.writeHead(404).end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}/`
  const entry = async version => /<script[^>]+src="([^"]+)"/.exec(await readFile(join(checkouts[version], 'dist/index.html'), 'utf8'))[1]
  const entries = { old: await entry('old'), new: await entry('new') }
  assert.notEqual(entries.old, entries.new)

  const until = async (what, test) => {
    const deadline = Date.now() + TIMEOUT
    for (;;) {
      const value = await test()
      if (value) return value
      if (Date.now() > deadline) throw new Error(`timed out waiting until ${what}`)
      await sleep(100)
    }
  }
  const results = []
  let chromiumVersion = ''

  // --- One player: a browser process of its own, unless `context` is given (another tab).
  async function open({ relays, browsers }, name, context) {
    if (!context) {
      const browser = await chromium.launch({ args: isolatedArgs(url) })
      browsers.push(browser)
      chromiumVersion = browser.version()
      context = await browser.newContext({ serviceWorkers: 'block', locale: 'en-US' })
      await relays.isolate(context, url)
      await context.addCookies([{ name: 'player', value: name, url }])
    }
    const page = await context.newPage()
    const player = { name, page, context, errors: [], outside: [], engines: new Set() }
    page.on('pageerror', error => player.errors.push(String(error)))
    page.on('request', request => {
      const target = new URL(request.url())
      if (/^https?:$/.test(target.protocol) && target.origin !== new URL(url).origin) player.outside.push(target.href)
      if (/mistlib.*\.wasm$/.test(target.pathname)) player.engines.add(target.pathname)
    })
    player.links = () => page.evaluate(() => (globalThis.__roomLinks ?? []).map(link => link.connectionState))
    return player
  }

  const upstream = { id: 'upstream', label: 'Fake AI', baseUrl: `${url}fake/v1`, apiKey: 'dummy-key', models: ['dummy-chat'] }
  const config = (room, defaultModel) => ({
    v: 1, presets: [], defaultPresetId: '', network: { roomId: '' }, updatedAt: '2026-12-28T00:00:00.000Z', defaultModel,
    providers: [upstream, ...room ? [{ id: 'room', label: 'Room', baseUrl: `mist-network://${room}`, apiKey: '', models: ['dummy-chat'] }] : []],
  })
  const direct = { providerId: 'upstream', model: 'dummy-chat' }, viaRoom = { providerId: 'room', model: 'dummy-chat' }
  const settings = provide => ({ tasks: { default: {}, vision: {} }, recentModels: [], performanceMode: 'normal',
    roomProvide: provide ? { room: { enabled: true, shared: [direct] } } : {} })

  async function use(player, version) {
    await player.context.addCookies([{ name: 'build', value: version, url }])
    await player.page.goto('about:blank')
    await player.page.goto(url)
    await player.page.locator('.workspace').waitFor()
    assert.ok(await player.page.locator(`script[src="${entries[version]}"]`).count(), `${player.name} runs the ${version} build`)
  }
  /** Stores what a user has set up earlier, then starts the app. */
  async function start(player, version, room, provide) {
    await player.page.goto(`${url}blank`)
    await player.page.evaluate(entries => { for (const [key, value] of entries) localStorage.setItem(key, value) }, [
      [CONFIG, JSON.stringify(config(room, provide ? direct : viaRoom))], [SETTINGS, JSON.stringify(settings(provide))],
      ['tc-translate-onboarding-seen-v1', '1'],
    ])
    await use(player, version)
  }
  // The room is removed from, or added to, the shared settings in the way another app of the family does it.
  const reconfigure = (player, value) => player.page.evaluate(([key, newValue]) => {
    localStorage.setItem(key, newValue)
    dispatchEvent(new StorageEvent('storage', { key, newValue, storageArea: localStorage }))
  }, [CONFIG, JSON.stringify(value)])
  const leave = player => reconfigure(player, config(undefined, direct))
  const enter = (player, room) => reconfigure(player, config(room, player.name === 'provider' ? direct : viaRoom))

  /** One click must bring one answer that the provider's browser, not the consumer's, asked the AI service for. */
  async function ask(consumer) {
    const question = `question-${crypto.randomUUID()}`
    await consumer.page.locator('#tab-panel-translate textarea').first().fill(`Please translate ${question}`)
    await consumer.page.locator('.translate-button:not(.loading):enabled').click({ timeout: TIMEOUT })
    await consumer.page.locator('.tone-window:not(.streaming) pre', { hasText: `answer to ${question}` }).waitFor({ timeout: TIMEOUT })
    answeredByProvider(question)
    await until('the body is stored', async () => (await stored(consumer)).some(item => item.sourcePreview.includes(question)))
    return question
  }
  function answeredByProvider(question) {
    const asked = chats.filter(chat => chat.question === question)
    assert.deepEqual(asked.map(chat => chat.from), ['provider'], 'the AI service is asked once, by the provider')
    return asked[0]
  }
  const stored = player => player.page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '[]'), HISTORY)
  const shown = player => player.page.locator('.history-card .history-select').evaluateAll(cards =>
    cards.map(card => [card.querySelector('strong').textContent, card.querySelector('.history-variants').textContent.trim()]))
  const connected = (...players) => Promise.all(players.map(player =>
    until(`${player.name} has a WebRTC link`, async () => (await player.links()).includes('connected'))))
  const apart = (...players) => Promise.all(players.map(player =>
    until(`${player.name} has no WebRTC link`, async () => !(await player.links()).includes('connected'))))

  // --- The MCP side: the user types the gateway's code into the settings of the app.
  const inSettings = async (player, work) => {
    await player.page.locator('.topbar-actions > button').last().click()
    await player.page.locator('.agent-tools-section').waitFor()
    await work(player.page.locator('.agent-tools-section'))
    await player.page.keyboard.press('Escape')
    await player.page.locator('.agent-tools-section').waitFor({ state: 'detached' })
  }
  async function pair(player, gateway) {
    const code = [...crypto.getRandomValues(new Uint8Array(26))].map(byte => '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[byte % 32]).join('')
    await gateway.page.evaluate(code => globalThis.gateway.offer(code), code)
    await inSettings(player, async section => {
      await section.locator('input').fill(code)
      await section.locator('button[type=submit]').click()
      await section.locator('code').last().waitFor({ timeout: TIMEOUT })
      await until('the app is paired', () => player.page.evaluate(key => localStorage.getItem(key), PAIRING))
    })
    return session(gateway)
  }
  const unpair = player => inSettings(player, async section => {
    await section.locator('button[type=button]:not([aria-expanded])').last().click()
    await until('the pairing is removed', async () => !(await player.page.evaluate(key => localStorage.getItem(key), PAIRING)))
  })
  /** Waits for an authenticated MCP session, other than `previous`. */
  const session = (gateway, previous) => until('the gateway has an MCP session', async () => {
    const found = await gateway.page.evaluate(() => globalThis.gateway.session())
    return found && found.sid !== previous?.sid && found
  })
  const listHistory = (gateway, query) => gateway.page.evaluate(query => globalThis.gateway.call('history_list', { query, limit: 20 }), query)
  /** The MCP room keeps working on the session it had. */
  async function mcpWorks(gateway, previous, question) {
    const { items } = await listHistory(gateway, question)
    assert.deepEqual(items.map(item => item.translations[0].text), [`answer to ${question}`])
    assert.equal((await session(gateway)).sid, previous.sid)
  }
  const inRoom = (gateway, room, peer) => gateway.page.evaluate(([room, peer]) => globalThis.gateway.inRoom(room, peer), [room, peer])

  async function scenario(name, run) {
    const steps = [], lines = [], browsers = [], relays = new LocalRelays(), players = [], room = `check-${crypto.randomUUID()}`
    const result = { name, ok: false, steps }
    results.push(result)
    const step = async (what, work) => {
      const started = Date.now()
      try {
        const detail = await work()
        for (const { name, errors } of players) assert.deepEqual(errors, [], `uncaught errors of ${name}`)
        steps.push({ step: what, ok: true, ms: Date.now() - started, ...detail && { detail } })
        lines.push(`PASS ${what} (${Date.now() - started} ms)${detail ? `: ${detail}` : ''}`)
      } catch (error) {
        const links = await Promise.all(players.map(async player => `${player.name} [${await player.links().catch(() => '?')}]`))
        const gateway = await players.find(player => player.name === 'gateway')?.page.evaluate(() => globalThis.gateway?.report()).catch(() => '?')
        steps.push({ step: what, ok: false, ms: Date.now() - started, detail: String(error) })
        lines.push(`FAIL ${what} (${Date.now() - started} ms): ${error.stack}\n     links ${links.join(', ')}; ${relays.events} relay events; page errors ${JSON.stringify(players.map(player => player.errors))}; gateway ${JSON.stringify(gateway)}`)
        throw error
      }
    }
    const join = async (name, context) => { const player = await open({ relays, browsers }, name, context); players.push(player); return player }
    const openGateway = async () => {
      const gateway = await join('gateway')
      await gateway.page.goto(`${url}gateway`)
      await gateway.page.waitForFunction(() => globalThis.gateway, undefined, { timeout: TIMEOUT })
      return gateway
    }
    try {
      await run({ step, join, openGateway, relays, room })
      await step('nothing but the app and the local relays was reached, with one engine per page', () => {
        assert.ok(relays.events > 0)
        assert.deepEqual([...relays.blocked], [])
        for (const player of players) for (const target of player.outside) assert.match(target, /\/relays\.json$/)
        // The update scenario loads the engine of each build once.
        for (const player of players) assert.ok(player.engines.size <= (player.updated ? 2 : 1), [...player.engines].join())
      })
      result.ok = true
    } catch (error) {
      if (steps.every(step => step.ok)) lines.push(`FAIL ${error.stack}`)
    } finally {
      log(`\n# ${name}\n${lines.join('\n')}`)
      await Promise.all(browsers.map(browser => browser.close().catch(() => {})))
    }
  }

  // Each scenario has its own browsers, relays and room, so they run at the same time.
  const running = []
  try {
    for (const consumerVersion of ['old', 'new']) for (const providerVersion of ['old', 'new']) {
      running.push(scenario(`consumer ${consumerVersion}, provider ${providerVersion}`, async ({ step, join, room }) => {
        const consumer = await join('consumer'), provider = await join('provider')
        await step('AI answer through the room', async () => {
          await start(provider, providerVersion, room, true)
          await start(consumer, consumerVersion, room, false)
          await connected(consumer, provider)
          await ask(consumer)
        })
        for (const [player, who] of [[consumer, 'consumer'], [provider, 'provider']]) {
          await step(`the ${who} leaves the room`, async () => {
            await leave(player)
            await apart(consumer, provider)
          })
          await step(`the ${who} enters again and the consumer gets an answer`, async () => {
            await enter(player, room)
            await connected(consumer, provider)
            await ask(consumer)
          })
        }
        for (const [reloaded, other] of [[consumer, provider], [provider, consumer]]) {
          await step(`the ${reloaded.name} reloads, returns by itself, and the consumer gets an answer`, async () => {
            const before = (await other.links()).length
            await reloaded.page.reload()
            await connected(reloaded)
            // The old link can look connected for a while on the other side.
            await until(`${other.name} has a new WebRTC link`, async () => (await other.links()).slice(before).includes('connected'))
            await ask(consumer)
          })
        }
      }))
    }

    for (const providerVersion of ['old', 'new']) {
      running.push(scenario(`AI room and MCP room together: consumer new, provider ${providerVersion}`, async ({ step, join, openGateway, room }) => {
        const consumer = await join('consumer'), provider = await join('provider'), gateway = await openGateway()
        let question, mcp
        const checkRooms = async () => {
          const { errors, rooms } = await gateway.page.evaluate(() => globalThis.gateway.report())
          assert.deepEqual(errors, [])
          for (const [name, { mcp, seen }] of Object.entries(rooms)) {
            assert.equal(seen[mcp ? 'other' : 'mcp'] ?? 0, 0, `messages of another room in ${name}`)
            assert.ok(seen[mcp ? 'mcp' : 'other'] > 0, `no message in ${name}`)
          }
          return JSON.stringify(Object.values(rooms).map(({ mcp, seen }) => ({ room: mcp ? 'mcp' : 'ai', ...seen })))
        }
        await step('the app answers in the AI room and is paired with the gateway in the MCP room', async () => {
          await gateway.page.evaluate(room => globalThis.gateway.listen(room), room)
          await start(provider, providerVersion, room, true)
          await start(consumer, 'new', room, false)
          question = await ask(consumer)
          mcp = await pair(consumer, gateway)
          assert.deepEqual([mcp.name, mcp.tools], ['tc-translate', ['history_list', 'text']])
          await until('the gateway sees the app in the AI room', () => inRoom(gateway, room, mcp.peer))
          await mcpWorks(gateway, mcp, question)
        })
        await step('an MCP tool and the user get their own AI answers at the same time', async () => {
          const other = `question-${crypto.randomUUID()}`
          const call = gateway.page.evaluate(text => globalThis.gateway.call('text', { text, targetLanguage: 'Japanese' }), `Please translate ${other}`)
          await consumer.page.locator('.agent-approval-actions button').last().click({ timeout: TIMEOUT })
          const [{ text }] = await Promise.all([call, ask(consumer).then(asked => { question = asked })])
          assert.equal(text, `answer to ${other}`)
          const [a, b] = [answeredByProvider(other), answeredByProvider(question)]
          assert.ok(a.start < b.end && b.start < a.end, 'the two requests overlap')
          assert.equal((await session(gateway)).sid, mcp.sid)
        })
        await step('leaving the AI room keeps the MCP session', async () => {
          await leave(consumer)
          await until('the app is out of the AI room', async () => !await inRoom(gateway, room, mcp.peer))
          await mcpWorks(gateway, mcp, question)
        })
        await step('entering the AI room again brings answers, on the same MCP session', async () => {
          await enter(consumer, room)
          await until('the app is in the AI room', () => inRoom(gateway, room, mcp.peer))
          question = await ask(consumer)
          await mcpWorks(gateway, mcp, question)
        })
        await step('unpairing leaves the MCP room and keeps the AI room', async () => {
          await unpair(consumer)
          const mcpRoom = await gateway.page.evaluate(() => globalThis.gateway.permanentRoom)
          await until('the app is out of the MCP room', async () => !await inRoom(gateway, mcpRoom, mcp.peer))
          assert.ok(await inRoom(gateway, room, mcp.peer))
          await until('the MCP session ended', async () => !await gateway.page.evaluate(() => globalThis.gateway.session()))
          question = await ask(consumer)
        })
        await step('pairing again works', async () => {
          mcp = await pair(consumer, gateway)
          await mcpWorks(gateway, mcp, question)
        })
        await step('after a reload both rooms come back by themselves', async () => {
          await consumer.page.reload()
          const next = await session(gateway, mcp)
          assert.equal(next.peer, mcp.peer, 'the tab keeps its node ID')
          question = await ask(consumer)
          await mcpWorks(gateway, next, question)
        })
        await step('no message arrived in the wrong room', checkRooms)
      }))
    }

    running.push(scenario('update from old to new on the same origin', async ({ step, join, openGateway, room }) => {
      const consumer = await join('consumer'), provider = await join('provider'), gateway = await openGateway()
      const local = () => consumer.page.evaluate(keys => keys.map(key => localStorage.getItem(key)), [CONFIG, SETTINGS, HISTORY, PAIRING])
      const nodeIds = () => consumer.page.evaluate(key => [localStorage.getItem(key), sessionStorage.getItem(key)], NODE_ID)
      let before, cards, mcp, questions, oldId
      await step('the old build saves settings, a pairing and a history whose text is only in CIDs', async () => {
        await start(provider, 'old', room, true)
        await start(consumer, 'old', room, false)
        questions = [await ask(consumer), await ask(consumer)]
        mcp = await pair(consumer, gateway)
        const items = await stored(consumer)
        assert.equal(items.length, 2)
        for (const item of items) {
          assert.match(item.bodyCid, /^baf/)
          assert.equal(item.translations, undefined)
        }
        cards = await shown(consumer)
        assert.deepEqual(cards.map(([source, text]) => [source, text]), questions.toReversed().map(question => [`Please translate ${question}`, `answer to ${question}`]))
        before = await local()
        ;[oldId] = await nodeIds()
        assert.equal(oldId, mcp.peer)
        return items.map(item => item.bodyCid).join(', ')
      })
      await step('the new build shows the same history and changes none of the saved records', async () => {
        consumer.updated = true
        await use(consumer, 'new')
        await until('the history is shown', async () => (await shown(consumer)).length === 2)
        assert.deepEqual(await shown(consumer), cards)
        assert.deepEqual(await local(), before)
      })
      await step('it reconnects to the gateway with the old pairing, under a new node ID', async () => {
        const next = await session(gateway, mcp)
        const [kept, id] = await nodeIds()
        assert.equal(next.peer, id)
        assert.notEqual(id, oldId)
        assert.equal(kept, oldId, 'the old value stays in localStorage, unused')
        for (const question of questions) await mcpWorks(gateway, next, question)
      })
      await step('it gets an answer from the old provider', async () => { questions.push(await ask(consumer)) })
      await step('the updated provider keeps its sharing settings and answers', async () => {
        const links = (await consumer.links()).length
        provider.updated = true
        await use(provider, 'new')
        await connected(provider)
        await until('consumer has a new WebRTC link', async () => (await consumer.links()).slice(links).includes('connected'))
        questions.push(await ask(consumer))
      })
      await step('the new build reads the old history with every other browser closed', async () => {
        await provider.context.browser().close()
        await gateway.context.browser().close()
        await consumer.page.reload()
        await until('the history is shown', async () => (await shown(consumer)).length === 4)
        assert.deepEqual((await shown(consumer)).slice(2), cards)
        assert.ok(!(await consumer.links()).includes('connected'))
        await consumer.page.locator('.history-card .history-select').last().click()
        await consumer.page.locator('.tone-window pre', { hasText: `answer to ${questions[0]}` }).waitFor()
      })
      await step('control: a browser with the same records but without the blocks cannot show the text', async () => {
        const saved = await stored(consumer)
        await consumer.context.browser().close()
        const stranger = await join('stranger')
        await start(stranger, 'new', undefined, true)
        const failed = new Promise(resolve => stranger.page.on('console', message => {
          if (message.text().includes('failed to load history item body')) resolve()
        }))
        await stranger.page.evaluate(([key, value]) => localStorage.setItem(key, value), [HISTORY, JSON.stringify(saved)])
        await stranger.page.reload()
        await failed
        assert.deepEqual(await shown(stranger), [])
      })
    }))

    running.push(scenario('two tabs of one browser, new', async ({ step, join, room }) => {
      const consumer = await join('consumer'), provider = await join('provider')
      await step('each tab is its own peer and gets its own answers', async () => {
        await start(provider, 'new', room, true)
        await start(consumer, 'new', room, false)
        await ask(consumer)
        const second = await join('consumer', consumer.context)
        await use(second, 'new')
        await ask(second)
        await ask(consumer)
        const ids = await Promise.all([consumer, second].map(tab => tab.page.evaluate(key => sessionStorage.getItem(key), NODE_ID)))
        assert.ok(ids[0] && ids[1])
        assert.notEqual(ids[0], ids[1])
      })
    }))
    await Promise.all(running)
  } finally {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections() })
  }
  return { ok: results.every(result => result.ok), chromium: chromiumVersion, scenarios: results }
}
