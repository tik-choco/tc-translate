import { nextSpeechOrder } from './speechOrder'
import { bytesToBase64 } from '@tik-choco/mistai'
import { normalizeBaseUrl } from '@tik-choco/mistai/llm-config'
import { SilenceSegmenter } from './silenceSegmenter'
import { needsManualCommit, transcriptionLanguages, usesLanguageList, type VoiceConnection } from './voice'

// OpenAI Realtime API-compatible streaming transcription
// (`/v1/realtime?intent=transcription` over WebSocket, GA protocol): mic audio
// is streamed as 24 kHz base64 PCM16 and the server answers with deltas while a
// turn is spoken and `.completed` once it is committed, by the server's VAD or
// by us for models without one. Completions of different turns may arrive out
// of order, so trackTurns puts them back into spoken order.

const readyTimeoutMs = 5000
const completionTimeoutMs = 5000
const sampleRate = 24000
const preRollSamples = sampleRate * 0.3

function toRealtimeUrl(baseUrl: string): string {
  return `${normalizeBaseUrl(baseUrl).replace(/^http/, 'ws')}/realtime?intent=transcription`
}

function pcm16Base64(samples: Float32Array): string {
  const pcm = new Int16Array(samples.length)
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]))
    pcm[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff
  }
  return bytesToBase64(new Uint8Array(pcm.buffer))
}

type RealtimeParams<C> = {
  signal: AbortSignal
  connection: VoiceConnection
  model: string
  micDeviceId: string
  languages?: string[]
  getContext?: () => C
  onLiveText: (text: string) => void
  onSegment: (text: string, info: { order: number; languages: string[]; context: C }) => void
  onError: (message: string) => void
  /** Fired when the server closes the socket after a successful start. */
  onClose: () => void
}

type Turn<C> = {
  context: C
  partial: string
  order?: number
  result?: { text: string; languages: string[] }
  timer?: ReturnType<typeof setTimeout>
}

function trackTurns<C>(params: RealtimeParams<C>) {
  const unfinished = new Map<string | undefined, Turn<C>>()
  const committed: Turn<C>[] = []
  const localContexts: C[] = []
  const getContext = () => params.getContext?.() as C

  function item(id?: string, commit = false): Turn<C> {
    const existing = unfinished.get(id)
    // Only a commit acknowledgement can claim the next local snapshot.
    const turn = commit && localContexts.length
      ? { context: localContexts.shift()!, partial: existing?.partial ?? '' }
      : existing ?? { context: getContext(), partial: '' }
    unfinished.set(id, turn)
    return turn
  }

  function liveText() {
    const turns = [...unfinished.values()].sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity))
    params.onLiveText(turns.map((turn) => turn.partial).join(''))
  }

  function deliver(turn: Turn<C>) {
    if (!turn.result) return
    clearTimeout(turn.timer)
    const { text, languages } = turn.result
    params.onSegment(text, { order: turn.order ?? nextSpeechOrder(), languages, context: turn.context })
  }

  // Only skip missing results on timeout or shutdown. Skipped items remain
  // in unfinished so even a very late completion keeps its original context.
  function drain(through?: Turn<C>) {
    while (committed.length && (through || committed[0].result)) {
      const turn = committed.shift()!
      deliver(turn)
      if (turn === through) through = undefined
    }
  }

  return {
    localStart: () => localContexts.push(getContext()),
    speechStart: item,
    commit(id: string) {
      if (unfinished.get(id)?.order !== undefined) return
      const turn = item(id, true)
      turn.order = nextSpeechOrder()
      committed.push(turn)
      if (turn.partial) liveText()
    },
    delta(id: string | undefined, text: string) {
      item(id).partial += text
      liveText()
    },
    finish(id: string | undefined, result?: Turn<C>['result']) {
      const turn = item(id)
      unfinished.delete(id)
      liveText()
      const index = committed.indexOf(turn)
      if (!result) {
        if (index >= 0) committed.splice(index, 1)
      } else {
        turn.result = result
        if (index < 0) deliver(turn)
        else if (index > 0) turn.timer = setTimeout(() => drain(turn), completionTimeoutMs)
      }
      drain()
    },
    flush() {
      drain(committed.at(-1))
      unfinished.clear()
      localContexts.length = 0
      liveText()
    },
  }
}

// The GA transcription session must be acknowledged before capturing audio.
// Rejection, disconnect or timeout before startup lets callers try batch STT.
export function startRealtimeStt<C = undefined>(
  params: RealtimeParams<C>,
): Promise<{ setLanguages(languages: string[]): void }> {
  return new Promise((resolve, reject) => {
    params.signal.throwIfAborted()
    const apiKey = params.connection.apiKey.trim()
    let ws: WebSocket
    try {
      // Browser WebSockets can't set an Authorization header; OpenAI accepts
      // the key via subprotocols instead. Local keyless servers get a plain
      // connection - some reject unknown subprotocols, so only send them
      // when there's actually a key to convey.
      ws = apiKey
        ? new WebSocket(toRealtimeUrl(params.connection.baseUrl), [
            'realtime',
            `openai-insecure-api-key.${apiKey}`,
          ])
        : new WebSocket(toRealtimeUrl(params.connection.baseUrl))
    } catch (createError) {
      reject(createError)
      return
    }

    const model = params.model.trim()
    const manual = needsManualCommit(model)
    const turns = trackTurns(params)
    let ready = false
    let started = false
    let stopped = false
    let stream: MediaStream | null = null
    let audioContext: AudioContext | null = null
    let source: MediaStreamAudioSourceNode | null = null
    let processor: ScriptProcessorNode | null = null

    const readyTimer = setTimeout(() => {
      stop(new Error('Realtime transcription connection timed out.'))
    }, readyTimeoutMs)

    function stop(reason: unknown): void {
      if (stopped) return
      stopped = true
      params.signal.removeEventListener('abort', onAbort)
      clearTimeout(readyTimer)
      if (processor) processor.onaudioprocess = null
      processor?.disconnect()
      source?.disconnect()
      void audioContext?.close().catch(() => {})
      stream?.getTracks().forEach((track) => track.stop())
      processor = null
      source = null
      audioContext = null
      stream = null
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close()
      turns.flush()
      reject(reason)
    }

    function onAbort(): void {
      stop(params.signal.reason)
    }
    params.signal.addEventListener('abort', onAbort)

    let speaking = false
    let pendingLanguages: string[] | undefined

    function endSpeech() {
      speaking = false
      if (pendingLanguages) setLanguages(pendingLanguages)
      pendingLanguages = undefined
    }

    function setLanguages(codes: string[]) {
      // Session updates affect the current buffer. Apply only the latest
      // change after committing the speech captured with the previous hints.
      if (speaking) {
        pendingLanguages = codes.slice()
        return
      }
      if (stopped || ws.readyState !== WebSocket.OPEN) return
      const languages = codes.map((code) => code.trim()).filter(Boolean)
      const hints = usesLanguageList(model)
        ? (languages.length ? { languages } : {})
        : (languages.length === 1 ? { language: languages[0] } : {})
      ws.send(
        JSON.stringify({
          type: 'session.update',
          session: {
            type: 'transcription',
            audio: {
              input: {
                format: { type: 'audio/pcm', rate: sampleRate },
                transcription: { model, ...hints },
                turn_detection: manual ? null : { type: 'server_vad' },
              },
            },
          },
        }),
      )
    }
    ws.onopen = () => setLanguages(params.languages ?? [])

    function append(frame: Float32Array) {
      ws.send(JSON.stringify({ type: 'input_audio_buffer.append', audio: pcm16Base64(frame) }))
    }

    async function startCapture(): Promise<void> {
      try {
        // Plain (non-exact) deviceId falls back to the default input when
        // the chosen mic is unplugged, mirroring hooks/useTranscription.
        const micDeviceId = params.micDeviceId.trim()
        const mic = await navigator.mediaDevices.getUserMedia({
          audio: micDeviceId ? { deviceId: micDeviceId } : true,
        })
        if (stopped) {
          mic.getTracks().forEach((track) => track.stop())
          return
        }
        stream = mic
        audioContext = new AudioContext({ sampleRate })
        source = audioContext.createMediaStreamSource(stream)
        processor = audioContext.createScriptProcessor(manual ? 1024 : 4096, 1, 1)
        const segmenter = manual ? new SilenceSegmenter() : null
        const preRoll: Float32Array[] = []
        let buffered = 0
        processor.onaudioprocess = (event) => {
          if (stopped || ws.readyState !== WebSocket.OPEN) return
          const frame = event.inputBuffer.getChannelData(0)
          if (!segmenter) return append(frame)
          const boundary = segmenter.push(frame, sampleRate)
          if (boundary === 'start') {
            turns.localStart()
            speaking = true
            preRoll.forEach(append)
            preRoll.length = 0
            buffered = 0
          }
          if (!speaking) {
            // ScriptProcessor can reuse the input buffer on the next callback.
            preRoll.push(frame.slice())
            buffered += frame.length
            // Keep the full pre-roll through the detector's onset window.
            if (!segmenter.hasActivity) {
              while (buffered - preRoll[0].length >= preRollSamples) buffered -= preRoll.shift()!.length
            }
            return
          }
          append(frame)
          if (boundary === 'end') {
            ws.send(JSON.stringify({ type: 'input_audio_buffer.commit' }))
            endSpeech()
          }
        }
        source.connect(processor)
        // ScriptProcessor only runs while connected to the graph's output;
        // it produces silence, so nothing audible comes out of this.
        processor.connect(audioContext.destination)
        started = true
        resolve({ setLanguages })
      } catch (micError) {
        stop(micError)
      }
    }

    ws.onmessage = (event) => {
      if (stopped) return
      let message: {
        type?: string
        item_id?: string
        delta?: string
        transcript?: string
        languages?: unknown
        error?: { message?: string }
      }
      try {
        message = JSON.parse(String(event.data)) as typeof message
      } catch {
        return
      }
      if (!message?.type) return
      const id = message.item_id
      if (message.type === 'session.updated') {
        if (ready) return
        ready = true
        clearTimeout(readyTimer)
        void startCapture()
      } else if (message.type === 'input_audio_buffer.speech_started' && id) {
        if (!manual) speaking = true
        turns.speechStart(id)
      } else if (message.type === 'input_audio_buffer.committed' && id) {
        turns.commit(id)
        if (!manual) endSpeech()
      } else if (message.type === 'conversation.item.input_audio_transcription.delta') {
        if (message.delta) turns.delta(id, message.delta)
      } else if (message.type === 'conversation.item.input_audio_transcription.completed') {
        turns.finish(id, { text: message.transcript ?? '', languages: transcriptionLanguages(message.languages) })
      } else if (message.type === 'error' || message.type === 'conversation.item.input_audio_transcription.failed') {
        if (message.type !== 'error') turns.finish(id)
        const errorMessage = message.error?.message || 'Realtime transcription error.'
        if (ready) params.onError(errorMessage)
        else stop(new Error(errorMessage))
      }
    }

    ws.onerror = () => {
      if (!started) stop(new Error('Realtime transcription connection failed.'))
    }

    ws.onclose = () => {
      if (stopped) return
      stop(new Error('Realtime transcription connection closed.'))
      if (started) params.onClose()
    }
  })
}
