import { requestChatCompletion } from './llm'
import { detectScript, scriptMatchesLanguage } from './language'
import { extractJsonContent } from './parse'
import type { ProviderSettings } from '../types'

export type TranslationPlan = {
  sourceLanguage: string
  targets: string[]
}

function parsePlan(content: string, candidateLanguages: string[]): TranslationPlan {
  try {
    const parsed = JSON.parse(extractJsonContent(content)) as Partial<{ sourceLanguage: unknown; targets: unknown }>
    const targets = Array.isArray(parsed.targets)
      ? parsed.targets.filter((language): language is string => typeof language === 'string' && candidateLanguages.includes(language))
      : []
    return {
      sourceLanguage: typeof parsed.sourceLanguage === 'string' ? parsed.sourceLanguage.trim() : '',
      // An empty/unparsable plan falls back to every candidate rather than
      // silently dropping languages the user asked for.
      targets: targets.length ? targets : candidateLanguages,
    }
  } catch {
    return { sourceLanguage: '', targets: candidateLanguages }
  }
}

// Orchestrator step: decides the source language and which candidate target
// languages are actually worth dispatching to translation workers for this
// segment (skipping ones the segment is already written in). Runs once per
// finalized speech segment, ahead of the parallel worker fan-out below.
export async function planTranslationFanOut(params: {
  settings: ProviderSettings
  text: string
  candidateLanguages: string[]
  contextText: string
  signal?: AbortSignal
}): Promise<TranslationPlan> {
  if (params.candidateLanguages.length <= 1) {
    return { sourceLanguage: '', targets: params.candidateLanguages }
  }

  const content = await requestChatCompletion({
    settings: params.settings,
    signal: params.signal,
    messages: [
      {
        role: 'system',
        content:
          'You are the orchestrator for a live simultaneous-translation pipeline. Given one finalized speech segment and a list of candidate target languages, decide the segment\'s source language and which candidates should be dispatched to translation workers this turn. Drop a candidate only when the segment is already written in that language. Return only JSON: {"sourceLanguage": string, "targets": string[]}. "targets" must be a subset of candidateLanguages, in their original order, and must include every candidate that differs from the source language.',
      },
      {
        role: 'user',
        content: JSON.stringify({
          candidateLanguages: params.candidateLanguages,
          context: params.contextText,
          text: params.text,
        }),
      },
    ],
  })

  return parsePlan(content, params.candidateLanguages)
}

// Scripts used by essentially one language, so a match reliably means the
// segment is already in that language (unlike Latin, Cyrillic, Han, ...).
const singleLanguageScripts = new Set(['japanese', 'korean', 'thai', 'hebrew', 'bengali'])

/**
 * Saver/fast-mode replacement for planTranslationFanOut: no orchestrator request,
 * just a script heuristic that drops a candidate only when the segment is
 * unambiguously already written in it. Anything uncertain is still dispatched.
 */
export function planTranslationFanOutLocally(text: string, candidateLanguages: string[]): TranslationPlan {
  const script = detectScript(text)
  if (!singleLanguageScripts.has(script)) return { sourceLanguage: '', targets: candidateLanguages }
  const targets = candidateLanguages.filter((language) => !scriptMatchesLanguage(script, language))
  const source = candidateLanguages.find((language) => scriptMatchesLanguage(script, language)) ?? ''
  return { sourceLanguage: source, targets: targets.length ? targets : candidateLanguages }
}

/**
 * Two-way interpretation, normal mode only: asks the model which conversation
 * language an utterance is in when the recognizer and the text don't tell.
 * Undefined (no answer, or one outside the list) means "still unknown".
 */
export async function identifySpokenLanguage(params: {
  settings: ProviderSettings
  text: string
  languages: string[]
  contextText: string
}): Promise<string | undefined> {
  const content = await requestChatCompletion({
    settings: params.settings,
    messages: [
      {
        role: 'system',
        content:
          'You identify the language of one utterance in a live multilingual conversation. Judge the text itself; context holds earlier utterances, which may be in other languages. Return only JSON: {"sourceLanguage": string | null}. "sourceLanguage" must be copied exactly from conversationLanguages. Use null when the utterance mixes several of them, fits more than one equally well, or is in none of them.',
      },
      {
        role: 'user',
        content: JSON.stringify({
          conversationLanguages: params.languages,
          context: params.contextText,
          text: params.text,
        }),
      },
    ],
  })
  try {
    const { sourceLanguage } = JSON.parse(extractJsonContent(content)) as { sourceLanguage?: unknown }
    return params.languages.find((language) => language === sourceLanguage)
  } catch {
    return undefined
  }
}

// Worker step: translates one finalized segment into one target language.
// The orchestrator dispatches one of these per planned target, run in
// parallel by the caller.
export async function translateSegmentForLanguage(params: {
  settings: ProviderSettings
  targetLanguage: string
  text: string
  contextText: string
  /** The text may already be (partly) in targetLanguage; keep those parts. */
  mayBeInTargetLanguage?: boolean
  signal?: AbortSignal
  /** Called with the translation accumulated so far as it streams in. */
  onProgress?: (text: string) => void
}): Promise<string> {
  const content = await requestChatCompletion({
    settings: params.settings,
    signal: params.signal,
    onProgress: params.onProgress,
    messages: [
      {
        role: 'system',
        content:
          'You are a simultaneous-translation worker. Translate the given text into targetLanguage accurately and concisely, using context only as reference for continuity, not as text to translate. Reply with only the translated text - no notes, no quotation marks, no language labels.' +
          (params.mayBeInTargetLanguage ? ' If the text is already in targetLanguage, repeat it unchanged.' : ''),
      },
      {
        role: 'user',
        content: JSON.stringify({
          targetLanguage: params.targetLanguage,
          context: params.contextText,
          text: params.text,
        }),
      },
    ],
  })

  return content.trim()
}
