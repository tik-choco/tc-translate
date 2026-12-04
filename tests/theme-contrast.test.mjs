import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// WCAG 2 AA (what axe's color-contrast rule enforces) for normal-size text.
const AA = 4.5

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
const inputCss = readFileSync(new URL('../src/styles/input.css', import.meta.url), 'utf8')
const helpCss = readFileSync(new URL('../src/styles/help-tip.css', import.meta.url), 'utf8')

function tokens(selector) {
  const start = css.indexOf(`${selector} {`)
  assert.notEqual(start, -1, `${selector} block not found`)
  const block = css.slice(start, css.indexOf('\n}', start))
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]))
}

const light = tokens(':root')
const dark = { ...light, ...tokens(":root[data-theme='dark']") }

function parse(color) {
  const hex = color.match(/^#([0-9a-f]{6})$/i)
  if (hex) return { rgb: [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)), alpha: 1 }
  const rgba = color.match(/^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/)
  if (rgba) return { rgb: rgba.slice(1, 4).map(Number), alpha: Number(rgba[4]) }
  throw new Error(`Unsupported color ${color}`)
}

/** Resolves a token to an opaque RGB triple, compositing translucent tokens over `under`. */
function solid(theme, name, under = 'surface', opacity = 1) {
  const { rgb, alpha } = parse(theme[name])
  const effectiveAlpha = alpha * opacity
  if (effectiveAlpha === 1) return rgb
  const base = solid(theme, under)
  return rgb.map((c, i) => c * effectiveAlpha + base[i] * (1 - effectiveAlpha))
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// Text/background pairs that appear on the first-use screen: the welcome
// dialog (card on --surface, inputs on --surface-2, accent buttons), the
// translation setup prompt (muted copy on --primary-soft) and the page behind.
const pairs = [
  ['text', 'surface'],
  ['text', 'surface-2'],
  ['text-muted', 'surface'],
  ['text-muted', 'surface-2'],
  ['text-muted', 'page'],
  ['text-muted', 'primary-soft'],
  ['text-subtle', 'surface'],
  ['text-subtle', 'surface-2'],
  ['text-subtle', 'page'],
  ['on-primary', 'primary'],
  ['on-primary', 'primary-hover'],
  ['primary', 'surface'],
  ['primary', 'primary-soft'],
  ['danger', 'surface'],
  ['success', 'surface'],
]

for (const [themeName, theme] of [['light', light], ['dark', dark]]) {
  test(`${themeName} theme text tokens meet WCAG AA contrast`, () => {
    const failures = pairs
      .map(([fg, bg]) => ({ fg, bg, value: ratio(solid(theme, fg), solid(theme, bg)) }))
      .filter(({ value }) => value < AA)
      .map(({ fg, bg, value }) => `--${fg} on --${bg}: ${value.toFixed(2)}:1`)
    assert.deepEqual(failures, [])
  })

  test(`${themeName} input counter and help meet WCAG AA contrast`, () => {
    for (const [source, selector, background] of [
      [inputCss, '.character-count', 'surface'],
      [helpCss, '.help-tip > .help-tip-button', 'surface'],
      [helpCss, '.help-tip-panel', 'surface'],
    ]) {
      const start = source.indexOf(`\n${selector} {`)
      assert.notEqual(start, -1, `${selector} rule missing`)
      const rule = source.slice(start, source.indexOf('\n}', start))
      const foreground = rule.match(/\bcolor:\s*var\(--([\w-]+)\);/)?.[1]
      assert.ok(foreground, `${selector} text color token missing`)
      const opacity = Number(rule.match(/\bopacity:\s*([^;]+);/)?.[1] ?? 1)
      const value = ratio(solid(theme, foreground, background, opacity), solid(theme, background))
      assert.ok(value >= AA, `${selector} contrast is ${value.toFixed(2)}:1`)
    }
  })
}
