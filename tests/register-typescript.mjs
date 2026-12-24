import { existsSync, readFileSync } from 'node:fs'
import { register } from 'node:module'
import { isMainThread } from 'node:worker_threads'
import ts from 'typescript'

const sourceRoot = new URL('../src/', import.meta.url).href

if (isMainThread) register(import.meta.url)

export function resolve(specifier, context, nextResolve) {
  if (context.parentURL?.startsWith(sourceRoot) && /^\.\.?\//.test(specifier) && !/\.[a-z]+$/i.test(specifier)) {
    for (const suffix of ['.ts', '.tsx', '/index.ts']) {
      const candidate = new URL(specifier + suffix, context.parentURL)
      if (existsSync(candidate)) return nextResolve(candidate.href, context)
    }
  }
  return nextResolve(specifier, context)
}

export function load(url, context, nextLoad) {
  if (!url.startsWith(sourceRoot)) return nextLoad(url, context)
  const { pathname } = new URL(url)
  if (pathname.endsWith('.css')) {
    return { format: 'module', source: 'export {}', shortCircuit: true }
  }
  // Vite imports JSON without the import attribute Node requires.
  if (pathname.endsWith('.json')) {
    return { format: 'module', source: `export default ${readFileSync(new URL(url), 'utf8')}`, shortCircuit: true }
  }
  if (/\.tsx?$/.test(pathname)) {
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2023,
        verbatimModuleSyntax: true,
        jsx: ts.JsxEmit.ReactJSX,
        jsxImportSource: 'preact',
      },
    })
    return { format: 'module', source: outputText, shortCircuit: true }
  }
  return nextLoad(url, context)
}
