import { languageOptions, languageSpeechCodes } from '../constants'
import { scriptMatchesLanguage, type ScriptGuess } from './language'

// Direction finding for two-way interpretation. detectScript is shared with
// other tabs and deliberately coarse (one kana means Japanese, kanji alone
// means Chinese), so the stricter rules a live conversation needs live here.

// Recognizers report one code for a whole group of languages the app keeps apart.
const codeAliases: Record<string, string> = { yue: 'zh', cmn: 'zh', tl: 'fil', iw: 'he', in: 'id' }

function baseCode(code: string): string {
  const base = code.trim().toLowerCase().split('-')[0]
  return codeAliases[base] ?? base
}

/** Canonical language for a recognition-language tag such as 'ja' or 'zh-Hant-TW'. */
export function languageForSpeechCode(code: string): string | undefined {
  const base = baseCode(code)
  if (base === 'zh') return /-(hant|tw|hk|mo)\b/i.test(code) ? 'Chinese (Traditional)' : 'Chinese (Simplified)'
  return languageOptions.find((language) => baseCode(languageSpeechCodes[language]) === base)
}

/** Everyone's languages: the recognition language plus the chosen targets. */
export function conversationLanguages(speechLang: string, targetLanguages: string[]): string[] {
  const own = languageForSpeechCode(speechLang)
  return [...new Set(own ? [own, ...targetLanguages] : targetLanguages)]
}

/** ISO-639-1 hints for the recognizer, one per spoken language. */
export function sttLanguageCodes(languages: string[]): string[] {
  return [...new Set(languages.map((language) => {
    const code = baseCode(languageSpeechCodes[language])
    return code === 'fil' ? 'tl' : code
  }))]
}

// Kanji alone can be Japanese ("了解") or Chinese ("好"). Only characters and
// words that the other language does not use settle it.
const chineseMarkers =
  /[你您們们這这吗嗎吧呢么麼哪很她谁说给还怎啊呀嘛啦咱时间问见话语请认让讲钱车东买卖开关门对发为从后听应该进远边过带样气觉爱妈爷儿帮师饭馆场岁书]|吃(?![音驚])|[今明昨]天|(?<![自無无彼忘没])我(?![慢流田欲執执孫孙先])|不是|什么|可以|喜[欢歡]|知道了?$|[謝谢]{2}|(?<!友)好的|不好|[没沒]有/u
const japaneseKanjiMarkers = /[円図駅働峠込広払売読沢渋畑辻栃枠匂気対戻単両楽桜]/u
const simplifiedMarkers = /[们这吗么谁说给还时间问见话语请认让讲钱车东买卖开关门对发为从听应该进远边过带样气觉爱妈爷儿帮师饭馆场岁书]/u
const traditionalMarkers = /[們這嗎麼誰說給還時間問見話語請認讓講錢車東買賣開關門對發為從聽應該進遠邊過帶樣氣覺愛媽爺兒幫師飯館機場歲書]/u

const scriptPatterns: [ScriptGuess, RegExp][] = [
  ['korean', /[가-힯ᄀ-ᇿ]/gu],
  ['cyrillic', /[Ѐ-ӿ]+/gu],
  ['arabic', /[؀-ۿ]+/gu],
  ['hebrew', /[֐-׿]+/gu],
  ['thai', /[฀-๿]/gu],
  ['devanagari', /[ऀ-ॿ]+/gu],
  ['bengali', /[ঀ-৿]+/gu],
  ['latin', /[A-Za-zÀ-ɏḀ-ỿ]+/gu],
]
// Below this share a second language is part of the utterance, not a loanword.
const dominantShare = 0.7

function count(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0
}

/** The scripts the text could be written in; more than one means it doesn't settle the language. */
function possibleScripts(text: string): ScriptGuess[] {
  // Letters of a word-spaced script count per word, so "API" weighs like one kanji.
  const weights = scriptPatterns.map(([script, pattern]) => [script, count(text, pattern)] as const)
  const kana = count(text, /[ぁ-ゖァ-ヺ]/gu)
  const han = count(text, /[㐀-䶿一-鿿]/gu)
  const total = weights.reduce((sum, [, weight]) => sum + weight, kana + han)
  if (!total) return []

  if (kana + han >= total * dominantShare) {
    const chinese = chineseMarkers.test(text)
    if (kana) {
      // "「ありがとう」是什么意思": quoting one language in the other.
      return chinese && /[你您们這这吗嗎么麼很她谁]|是什/u.test(text) ? ['japanese', 'chinese'] : ['japanese']
    }
    const japanese = japaneseKanjiMarkers.test(text)
    if (chinese !== japanese) return [chinese ? 'chinese' : 'japanese']
    return ['japanese', 'chinese']
  }
  const dominant = weights.find(([, weight]) => weight >= total * dominantShare)
  if (dominant) return [dominant[0]]
  return [
    ...weights.filter(([, weight]) => weight).map(([script]) => script),
    ...(kana || han ? (['japanese', 'chinese'] as const) : []),
  ]
}

function narrowChinese(text: string, languages: string[]): string[] {
  if (!languages.includes('Chinese (Simplified)') || !languages.includes('Chinese (Traditional)')) return languages
  const simplified = simplifiedMarkers.test(text)
  if (simplified === traditionalMarkers.test(text)) return languages
  return languages.filter((language) => language !== (simplified ? 'Chinese (Traditional)' : 'Chinese (Simplified)'))
}

/**
 * Which conversation language an utterance was spoken in, or undefined when
 * the evidence is missing, mixed, or contradictory. Callers then translate
 * into every language: a redundant caption beats a missing one.
 */
export function resolveSpokenLanguage(params: {
  text: string
  /** Languages the recognizer reported; empty when it can't tell. */
  detectedCodes: string[]
  languages: string[]
}): string | undefined {
  const { text, languages } = params
  const scripts = possibleScripts(text)
  if (!scripts.length) return undefined
  const mixed = scripts.length > 1 && !(scripts.length === 2 && scripts[0] === 'japanese')
  let candidates = languages.filter((language) => scripts.some((script) => scriptMatchesLanguage(script, language)))
  const detected = new Set(params.detectedCodes.map(baseCode))
  if (detected.size) {
    // A reported language outside the conversation leaves no candidate on
    // purpose: everyone needs that utterance translated.
    candidates = candidates.filter((language) => detected.has(baseCode(languageSpeechCodes[language])))
  } else if (mixed) {
    return undefined
  }
  candidates = narrowChinese(text, candidates)
  return candidates.length === 1 ? candidates[0] : undefined
}
