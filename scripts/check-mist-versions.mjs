// Fails unless every mist package is installed exactly once, at the exact
// version package.json pins. A second mistlib copy would be a second engine.
import { readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const readJson = path => JSON.parse(readFileSync(path, 'utf8'))
const { dependencies } = readJson(join(root, 'package.json'))
const directories = readdirSync(join(root, 'node_modules'), { recursive: true, withFileTypes: true })
  .filter(entry => entry.isDirectory()).map(entry => join(entry.parentPath, entry.name))

for (const name of ['mistseed', 'mistai', 'mistlib', 'mistlib-web', 'mistlib-mcp'].map(name => `@tik-choco/${name}`)) {
  const pinned = dependencies[name]
  const installed = directories.filter(path => path.endsWith(sep + join('node_modules', name)))
    .map(path => readJson(join(path, 'package.json')).version)
  const ok = /^\d+\.\d+\.\d+(-[\w.]+)?$/.test(pinned) && installed.length === 1 && installed[0] === pinned
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: pinned ${pinned}, installed ${installed.join(', ') || 'none'}`)
  if (!ok) process.exitCode = 1
}
