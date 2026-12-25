import kanjiMap from './kanji-map.json'
import { glyphFixes, mergedForms } from './mergedForms'
import { resolveXi } from './xiConversion'

export type KanjiCountryCode = 'ja' | 'zh-TW' | 'zh-CN'

const countryCodes: KanjiCountryCode[] = ['ja', 'zh-TW', 'zh-CN']

const table = kanjiMap as Record<KanjiCountryCode, string[]>

function buildCharMap(type: KanjiCountryCode): Map<string, string> {
  const map = new Map<string, string>()
  for (const code of countryCodes) {
    if (code === type) continue
    table[code].forEach((source, index) => {
      const target = table[type][index]
      if (source && target) map.set(source, target)
    })
  }
  // The table folds 後 into 后 and 機 into 机 for Japanese; keep such forms apart.
  if (type !== 'zh-CN') {
    for (const forms of Object.values(mergedForms)) {
      for (const form of Object.keys(forms)) map.set(form, form)
    }
  }
  for (const pair of glyphFixes[type].trim().split(/\s+/)) {
    const [source, target] = Array.from(pair)
    map.set(source, target)
  }
  return map
}

const charMapsByType = new Map(countryCodes.map((type) => [type, buildCharMap(type)] as const))

const toChar = (type: KanjiCountryCode, char: string) => charMapsByType.get(type)!.get(char) ?? char

type MergedWord = { form: string; chars: string[] }

const mergedWords = new Map(
  Object.entries(mergedForms).map(([char, forms]) => [
    char,
    Object.entries(forms).flatMap(([form, words]): MergedWord[] =>
      words.split(/\s+/).filter(Boolean).map((word) => ({ form, chars: Array.from(word) })),
    ),
  ]),
)

const NUMERAL = /^[0-9０-９〇一二三四五六七八九十百千万亿两几数半]$/

/** Picks the Traditional form of `simplified[index]` from the longest listed word covering it. */
function resolveMerged(simplified: string[], index: number): string {
  const char = simplified[index]
  let form = Object.keys(mergedForms[char])[0]
  let longest = 0
  for (const word of mergedWords.get(char)!) {
    if (word.chars.length <= longest) continue
    const covers = word.chars.some(
      (own, offset) =>
        own === char &&
        word.chars.every((expected, i) => {
          const actual = simplified[index - offset + i]
          return expected === '#' ? actual !== undefined && NUMERAL.test(actual) : actual === expected
        }),
    )
    if (covers) {
      form = word.form
      longest = word.chars.length
    }
  }
  return form
}

const simplifiedOnly = new Set<string>()
const neverSimplified = new Set<string>()
table['zh-CN'].forEach((cn, index) => {
  const tw = table['zh-TW'][index]
  // Rows where both agree hold old glyphs (眞, 敎) and say nothing about the script.
  if (cn === tw) return
  simplifiedOnly.add(cn)
  neverSimplified.add(tw)
  neverSimplified.add(table.ja[index])
})
for (const char of [...simplifiedOnly]) {
  // 后 and 里 are Traditional characters too.
  if (neverSimplified.delete(char) || mergedForms[char]?.[char] !== undefined) simplifiedOnly.delete(char)
}

/** Whether `chars` read as Simplified Chinese; undefined when nothing tells. */
function readsAsSimplified(chars: string[]): boolean | undefined {
  let simplified = 0
  let other = 0
  for (const char of chars) {
    if (simplifiedOnly.has(char)) simplified++
    else if (neverSimplified.has(char) || /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(char)) other++
  }
  return simplified || other ? simplified > other : undefined
}

// Characters are looked up one at a time from the source text, never by repeated
// whole-string replacement: some pairs are reciprocal (冊/册), so replacing on an
// accumulating string could turn a character back into its original value.
//
// Where Simplified Chinese merged several characters (发 for 發 and 髮), the word
// decides: resolveXi has the rules for 系, and mergedForms the words for the rest.
export function translateKanji(type: KanjiCountryCode, sourceText: string): string {
  if (type === 'zh-CN') return Array.from(sourceText, (char) => toChar(type, char)).join('')

  const wholeText = readsAsSimplified(Array.from(sourceText)) ?? true
  let offset = 0
  return sourceText
    .split('\n')
    .map((line) => {
      const chars = Array.from(line)
      const isSimplified = readsAsSimplified(chars) ?? wholeText
      const simplified = chars.map((char) => toChar('zh-CN', char))
      const converted = chars.map((char, index) => {
        const position = offset
        offset += char.length
        if (char === '系') return resolveXi(type, sourceText, position)
        if (!Object.hasOwn(mergedForms, char) || simplified[index] !== char) return toChar(type, char)
        const form = resolveMerged(simplified, index)
        // 皇后, 公里 and Japanese 机 are already right in their own script. Only
        // characters Japanese merged as well (余 for 餘, 台 for 颱) need the word.
        const keep = !isSimplified && !simplifiedOnly.has(char) && toChar('ja', form) !== char
        if (keep && type === 'zh-TW') return char
        return toChar(type, keep ? char : form)
      })
      offset += 1
      return converted.join('')
    })
    .join('\n')
}
