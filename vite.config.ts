import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, searchForWorkspaceRoot } from 'vite'
import preact from '@preact/preset-vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // The mist engine normally comes from npm (@tik-choco/mistlib). Point
  // MISTLIB_LOCAL at a local `wasm-pack build` output (mistlib-dev's
  // mistlib-wasm/pkg) in .env to run against an engine you're editing.
  //
  // An alias rather than an npm install so switching leaves package.json and
  // the lockfile untouched — there's nothing to remember to revert. The
  // trade-off: this only redirects Vite (dev, build, and vitest, which reads
  // this same config). `tsc` keeps reading types from node_modules, so if the
  // engine's API itself changed, install the local build instead:
  //   npm i "@tik-choco/mistlib@file:../mistlib-dev/mistlib-wasm/pkg"
  //
  // '' as the prefix: loadEnv only exposes VITE_-prefixed keys by default, and
  // MISTLIB_LOCAL is build-time config that must never reach client code.
  const localEngine = loadEnv(mode, process.cwd(), '').MISTLIB_LOCAL
  // A file: dependency is a linked package outside the app root during
  // development. Allow its own assets (including the SDK's Noise wasm).
  const mcpRoot = path.resolve(path.dirname(fileURLToPath(import.meta.resolve('@tik-choco/mistlib-mcp'))), '..')
  const alias: Record<string, string> = {}
  let localEnginePath: string | undefined
  if (localEngine) {
    localEnginePath = path.resolve(process.cwd(), localEngine)
    alias['@tik-choco/mistlib'] = localEnginePath
    console.log(`vite: using local mist engine at ${localEnginePath}`)
  }

  return {
  base: process.env.VITE_BASE_PATH ?? '/',
  plugins: [preact()],
  optimizeDeps: { exclude: ['@tik-choco/mistlib', '@tik-choco/mistlib-web'] },
  resolve: { alias },
  define: { __MISTLIB_SOURCE__: JSON.stringify(localEngine ? 'local' : 'registry') },
  // Keep dev access confined to the workspace and the explicitly used
  // package roots. The production build is unaffected.
  server: {
    fs: {
      allow: [searchForWorkspaceRoot(process.cwd()), mcpRoot, ...(localEnginePath ? [localEnginePath] : [])],
    },
  },
  }
})
