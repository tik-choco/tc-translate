import { isTtsSpeed, MistaiError } from '@tik-choco/mistai'
import { resolveVoice, type SharedLlmConfigV1 } from '@tik-choco/mistai/llm-config'
import { isNetworkProviderBaseUrl } from '@tik-choco/mistai/llm-config'
import type { VoiceEngine } from '../types'

export type VoiceConnection = {
  baseUrl: string
  apiKey: string
}

// Resolve voice connections through the shared model-reference policy.
export function resolveTtsConnection(config: SharedLlmConfigV1): VoiceConnection {
  const resolved = resolveVoice(config, 'tts')
  return { baseUrl: resolved?.baseUrl ?? '', apiKey: resolved?.apiKey ?? '' }
}

export function resolveSttConnection(config: SharedLlmConfigV1): VoiceConnection {
  const resolved = resolveVoice(config, 'stt')
  return { baseUrl: resolved?.baseUrl ?? '', apiKey: resolved?.apiKey ?? '' }
}

// An absent voice model selects browser speech; otherwise transport follows its resolved provider.
export function deriveVoiceEngine(config: SharedLlmConfigV1, kind: 'tts' | 'stt'): VoiceEngine {
  const cfg = config[kind]
  if (!cfg || !cfg.model) return 'browser'

  const target = resolveVoice(config, kind)
  return target && isNetworkProviderBaseUrl(target.baseUrl) ? 'network' : 'api'

}

function authHeaders(apiKey: string): HeadersInit {
  return apiKey.trim() ? { Authorization: `Bearer ${apiKey}` } : {}
}

export async function synthesizeSpeech(params: {
  connection: VoiceConnection
  model: string
  voice: string
  text: string
  speed?: number
  signal?: AbortSignal
}): Promise<Blob> {
  const response = await fetch(`${params.connection.baseUrl}/audio/speech`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(params.connection.apiKey),
    },
    signal: params.signal,
    body: JSON.stringify({
      model: params.model.trim(),
      input: params.text,
      voice: params.voice.trim() || 'alloy',
      response_format: 'mp3',
      ...(isTtsSpeed(params.speed) ? { speed: params.speed } : {}),
    }),
  })

  if (!response.ok) {
    const payload = await response.json().catch(() => undefined)
    const message =
      typeof payload?.error?.message === 'string'
        ? payload.error.message
        : `Speech request failed with ${response.status}`
    throw new MistaiError('UPSTREAM_HTTP_ERROR', message, { status: response.status })
  }

  return response.blob()
}

// gpt-transcribe / gpt-live-transcribe replaced the single `language` hint with
// a `languages` list (OpenAI docs: use one or the other); every other model
// (gpt-4o-transcribe, whisper, local servers) still takes `language`.
export function usesLanguageList(model: string): boolean {
  return /(^|\/)gpt-(live-)?transcribe(-|$)/.test(model.trim())
}

// These models reject server-side VAD in realtime sessions (OpenAI docs), so the
// client has to end each turn itself.
export function needsManualCommit(model: string): boolean {
  return /(^|\/)gpt-(live-transcribe|realtime-whisper)(-|$)/.test(model.trim())
}

export function transcriptionLanguages(languages: unknown): string[] {
  if (!Array.isArray(languages)) return []
  return languages.flatMap((entry) =>
    typeof entry?.code === 'string' && /^[a-z]{2,3}(-|$)/i.test(entry.code) ? [entry.code.toLowerCase()] : [],
  )
}

export async function transcribeAudio(params: {
  connection: VoiceConnection
  model: string
  audio: Blob
  fileName?: string
  /** ISO-639-1 hints for the recognizer; omit for auto-detect. */
  languages?: string[]
}): Promise<{ text: string; languages: string[] }> {
  // fileName can be peer-supplied (LLM Network STT), so strip path separators,
  // quotes, and CR/LF before it lands in the multipart Content-Disposition header.
  const safeFileName = (params.fileName ?? 'recording.webm').replace(/[\r\n"\\/]+/g, '_').slice(0, 255)

  const form = new FormData()
  form.append('file', params.audio, safeFileName)
  form.append('model', params.model.trim())
  const languages = params.languages?.map((code) => code.trim()).filter(Boolean) ?? []
  if (usesLanguageList(params.model)) {
    for (const code of languages) form.append('languages[]', code)
  } else if (languages.length === 1) form.append('language', languages[0])

  const response = await fetch(`${params.connection.baseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: authHeaders(params.connection.apiKey),
    body: form,
  })

  const payload = await response.json().catch(() => undefined)
  if (!response.ok) {
    const message =
      typeof payload?.error?.message === 'string'
        ? payload.error.message
        : `Transcription failed with ${response.status}`
    throw new MistaiError('UPSTREAM_HTTP_ERROR', message, { status: response.status })
  }

  const text = payload?.text
  if (typeof text !== 'string' || !text.trim()) {
    throw new MistaiError('UPSTREAM_BAD_RESPONSE', 'The provider returned an empty transcription.')
  }

  return { text, languages: transcriptionLanguages(payload.languages) }
}
