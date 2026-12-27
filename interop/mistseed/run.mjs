// Checks tc-translate's move to mistseed 0.4.3 against the version before it, and records the evidence.
//   npm ci && node interop/mistseed/run.mjs [--new <commit>] [--out <directory>]
// Without --new it takes the files of this checkout, committed or not.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, stripVTControlCharacters } from 'node:util'
import { checkBrowsers } from './browser.mjs'

const OLD = 'a8ae2a5' // develop before the move
const SCRIPTS = ['run.mjs', 'browser.mjs', 'gateway/index.html', 'gateway/gateway.js']
const STEPS = {
  old: [['npm-ci', 'npm', 'ci'], ['build', 'npm', 'run', 'build']],
  new: [['npm-ci', 'npm', 'ci'], ['npm-ls', 'npm', 'ls', ...['mistseed', 'mistai', 'mistlib', 'mistlib-web', 'mistlib-mcp'].map(name => `@tik-choco/${name}`)],
    ['check-mist', 'npm', 'run', 'check:mist'], ['build', 'npm', 'run', 'build'], ['test', 'npm', 'run', 'test']],
}
const here = fileURLToPath(new URL('.', import.meta.url)), repository = join(here, '../..')
// Not logs/*.log: .gitignore leaves those out.
const { values } = parseArgs({ options: { out: { type: 'string', default: join(here, 'results') }, new: { type: 'string' } } })
const out = values.out
const outputs = Object.entries(STEPS).flatMap(([version, steps]) => steps.map(([name]) => `output/${version}-${name}.txt`))
await mkdir(join(out, 'output'), { recursive: true })
// A run that stops early must not leave the files of an earlier run behind as if they were its own.
for (const file of ['results.json', 'output/browser.txt', ...outputs]) await rm(join(out, file), { force: true })

const work = await mkdtemp(join(tmpdir(), 'tc-translate-check-'))
const checkouts = { old: join(work, 'old'), new: join(work, 'new') }
const sha256 = data => createHash('sha256').update(data).digest('hex')
const clean = text => stripVTControlCharacters(text).replaceAll(work, '<work>').replaceAll(homedir(), '~').replace(/[ \t]+$/gm, '')
const startedAt = new Date().toISOString(), commands = []

function capture(command, args, cwd, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { output += text })
    child.on('error', reject)
    child.on('close', exitCode => resolve({ exitCode, output }))
  })
}
async function git(args, env) {
  const { exitCode, output } = await capture('git', args, repository, env)
  if (exitCode !== 0) throw new Error(clean(`git ${args.join(' ')}: ${output}`))
  return output.trim()
}
/** The files of this checkout as a git tree. Uses an index of its own, so nothing is staged or committed. */
async function workingTree() {
  const env = { GIT_INDEX_FILE: join(work, 'index') }
  await git(['read-tree', 'HEAD'], env)
  await git(['add', '--all'], env)
  return git(['write-tree'], env)
}
async function prepare(version, revision) {
  const cwd = checkouts[version]
  await mkdir(cwd)
  await git(['archive', '--output', `${cwd}.tar`, revision])
  const { exitCode } = await capture('tar', ['-xf', `${cwd}.tar`, '-C', cwd], work)
  if (exitCode !== 0) throw new Error('tar failed')
  for (const [name, command, ...args] of STEPS[version]) {
    const start = Date.now(), { exitCode, output } = await capture(command, args, cwd)
    const line = [command, ...args].join(' '), log = `output/${version}-${name}.txt`
    const text = `$ ${line}\n${clean(output).trimEnd()}\n[exit code ${exitCode}]\n`
    await writeFile(join(out, log), text)
    commands.push({ version, command: line, exitCode, ms: Date.now() - start, log, sha256: sha256(text) })
    console.log(`${exitCode === 0 ? 'PASS' : 'FAIL'} ${version}: ${line}`)
    if (exitCode !== 0) throw new Error(`${line} failed for ${version}; see ${log}`)
  }
  const dist = {}
  for (const entry of await readdir(join(cwd, 'dist'), { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) { const path = join(entry.parentPath, entry.name); dist[relative(join(cwd, 'dist'), path)] = sha256(await readFile(path)) }
  }
  // Object IDs of everything outside interop/. `git rev-parse <commit>:src` shows whether a commit has the same files.
  const objects = Object.fromEntries((await git(['ls-tree', revision])).split('\n').map(line => /^\S+ \S+ (\S+)\t(.*)$/.exec(line))
    .filter(([, , path]) => path !== 'interop').map(([, id, path]) => [path, id]))
  return { objects, dist: Object.fromEntries(Object.entries(dist).sort()) }
}

const result = { ok: false }
try {
  const old = await git(['rev-parse', `${OLD}^{commit}`])
  const moved = values.new ? await git(['rev-parse', `${values.new}^{commit}`]) : await workingTree()
  const source = values.new ? { commit: moved } : { filesOnTopOf: await git(['rev-parse', 'HEAD']) }
  // allSettled: the directory must not be removed while the other version still runs.
  const prepared = await Promise.allSettled([prepare('old', old), prepare('new', moved)])
  for (const { reason } of prepared) if (reason) throw reason
  result.versions = { old: { commit: old, ...prepared[0].value }, new: { ...source, ...prepared[1].value } }
  const lines = [], log = line => { console.log(line); lines.push(line) }
  result.browser = await checkBrowsers({ checkouts, work, log }).finally(() =>
    writeFile(join(out, 'output/browser.txt'), `${clean(lines.join('\n')).trim()}\n`))
  result.ok = result.browser.ok
} catch (error) {
  result.error = clean(String(error))
  console.error(result.error)
} finally {
  const scripts = {}
  for (const name of SCRIPTS) scripts[name] = sha256(await readFile(join(here, name)))
  const environment = { node: process.version, npm: (await capture('npm', ['--version'], here)).output.trim(), platform: `${process.platform} ${process.arch}`,
    playwrightCore: JSON.parse(await readFile(join(repository, 'node_modules/playwright-core/package.json'), 'utf8')).version, scripts }
  commands.sort((a, b) => a.log.localeCompare(b.log))
  const { ok, ...rest } = result
  await writeFile(join(out, 'results.json'), `${JSON.stringify({ ok, startedAt, finishedAt: new Date().toISOString(), environment, commands, ...rest }, null, 2)}\n`)
  await rm(work, { recursive: true, force: true })
}
console.log(result.ok ? '\nAll checks passed.' : '\nThe check failed.')
process.exitCode = result.ok ? 0 : 1
