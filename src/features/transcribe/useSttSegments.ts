import { nextSpeechOrder } from '../../lib/speechOrder'
import { networkVoiceModelParam, resolveVoice, roomIdFromBaseUrl, type SharedLlmConfigV1 } from '@tik-choco/mistai/llm-config'
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { sttSegmentIntervalMs } from '../../constants'
import { t } from '../../i18n'
import { localizeNetworkError, requestNetworkStt } from '../../lib/network'
import { startRealtimeStt } from '../../lib/realtimeStt'
import { SilenceSegmenter } from '../../lib/silenceSegmenter'
import { resolveSttConnection, transcribeAudio, usesLanguageList } from '../../lib/voice'
import type { SttSettings } from '../../types'

// Configured-STT path for the Transcribe tab, tried in order:
// 1. Realtime: the OpenAI Realtime API transcription intent (WebSocket,
//    lib/realtimeStt.ts). Direct API connections only.
// 2. Batch: record with MediaRecorder and send each chunk to
//    /audio/transcriptions (or Network STT). Chunks are cut every
//    sttSegmentIntervalMs, or at silences in two-way mode so that one chunk
//    doesn't span two speakers.
// TranscribePanel falls back to the browser's Web Speech API when no STT is
// configured at all (or the STT engine is explicitly 'browser').
// OpenAI-compatible STT endpoints take ISO-639-1 codes, not BCP-47 tags.
function toSttLanguage(speechLang: string): string {
  const base = speechLang.trim().split('-')[0].toLowerCase()
  return base === 'fil' ? 'tl' : base
}

function tapAudio(stream: MediaStream) {
  let context: AudioContext
  let source: MediaStreamAudioSourceNode
  let processor: ScriptProcessorNode
  function close() {
    if (processor) processor.onaudioprocess = null
    processor?.disconnect()
    source?.disconnect()
    void context?.close().catch(() => {})
  }
  try {
    context = new AudioContext()
    source = context.createMediaStreamSource(stream)
    processor = context.createScriptProcessor(1024, 1, 1)
    source.connect(processor)
    processor.connect(context.destination)
    if (context.state === 'suspended') void context.resume().catch(() => {})
    return { processor, context, close, segmenter: new SilenceSegmenter(15000) }
  } catch {
    close()
    return null
  }
}

type Capture = {
  controller: AbortController
  bidirectional: boolean
  updateLanguages?: (codes: string[]) => void
}

export function useSttSegments<C = undefined>(params: {
  sttSettings: SttSettings
  llmConfig: SharedLlmConfigV1
  /** BCP-47 tag from the language picker (e.g. 'ja', 'en-US'). */
  speechLang: string
  /** ISO-639-1 codes of every spoken language in two-way mode, otherwise null. */
  bidirectionalLanguages?: string[] | null
  /** Snapshot taken as each utterance starts and handed back with its text. */
  getContext?: () => C
  onSegment: (text: string, info: { order: number; languages: string[]; context: C }) => void
}) {
  const { sttSettings, llmConfig, speechLang, bidirectionalLanguages } = params
  const connection = resolveSttConnection(llmConfig)
  const resolvedVoice = resolveVoice(llmConfig, 'stt')
  const roomId = roomIdFromBaseUrl(connection.baseUrl)
  const voiceModel = resolvedVoice?.model ?? ''
  const language = toSttLanguage(speechLang)
  const apiConfigured = sttSettings.engine === 'api' && Boolean(connection.baseUrl && voiceModel.trim())
  const networkConfigured = sttSettings.engine === 'network' && Boolean(roomId.trim())
  const recorderSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'
  const unresolved = Boolean(sttSettings.model && !resolvedVoice)
  const configured = (apiConfigured || networkConfigured) && recorderSupported

  const [isListening, setIsListening] = useState(false)
  const [pendingCount, setPendingCount] = useState(0)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'realtime' | 'batch' | null>(null)
  const [liveText, setLiveText] = useState('')
  const captureRef = useRef<Capture | null>(null)
  // Segments are transcribed strictly one at a time so results reach
  // onSegment in spoken order even when an earlier request is slow.
  const queueRef = useRef<Promise<void>>(Promise.resolve())
  const latest = useRef(params)
  latest.current = params
  const getContext = () => latest.current.getContext?.() as C
  const getLanguages = () => latest.current.bidirectionalLanguages?.slice() ?? [language]

  function snapshot() {
    return { order: nextSpeechOrder(), languages: getLanguages(), context: getContext() }
  }

  function enqueueSegment(blob: Blob, fileName: string, { order, languages, context }: ReturnType<typeof snapshot>): void {
    // Sub-1KB blobs are container headers with no audible audio; skip them.
    if (blob.size < 1024) return
    setPendingCount((count) => count + 1)
    queueRef.current = queueRef.current
      .then(async () => {
        const result = networkConfigured
          ? {
              text: await requestNetworkStt(roomId, { audio: blob, model: networkVoiceModelParam(voiceModel), fileName }),
              languages: [],
            }
          : await transcribeAudio({ connection, model: voiceModel, audio: blob, fileName, languages })
        if (result.text.trim()) latest.current.onSegment(result.text.trim(), { order, languages: result.languages, context })
      })
      .catch((segmentError) => {
        setError(localizeNetworkError(segmentError, t('stt-transcription-failed')))
      })
      .finally(() => setPendingCount((count) => count - 1))
  }

  function startBatch(stream: MediaStream, signal: AbortSignal): void {
    const tap = bidirectionalLanguages != null ? tapAudio(stream) : null
    let current: MediaRecorder
    let timer: ReturnType<typeof setTimeout>
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      if (current?.state === 'recording') current.stop()
      tap?.close()
      stream.getTracks().forEach((track) => track.stop())
    }, { once: true })

    function record() {
      const recorder = new MediaRecorder(stream)
      current = recorder
      const chunks: Blob[] = []
      let fixed = !tap || tap.context.state === 'suspended'
      let utterance = fixed ? snapshot() : undefined
      if (tap) {
        tap.processor.onaudioprocess = (event) => {
          if (recorder.state !== 'recording') return
          if (fixed) utterance = undefined
          fixed = false
          const frame = event.inputBuffer.getChannelData(0)
          const boundary = tap.segmenter.push(frame, tap.context.sampleRate)
          if (boundary === 'start') {
            utterance = snapshot()
          } else if (boundary === 'end') recorder.stop()
        }
      }
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data)
      }
      recorder.onstop = () => {
        clearTimeout(timer)
        if (utterance) {
          const mimeType = recorder.mimeType || 'audio/webm'
          const fileName = `segment.${mimeType.includes('mp4') ? 'mp4' : 'webm'}`
          enqueueSegment(new Blob(chunks, { type: mimeType }), fileName, utterance)
        }
        if (!signal.aborted) record()
      }
      recorder.start()
      // Bound idle files without cutting through speech or its onset window.
      timer = setTimeout(function recycle() {
        if (recorder.state !== 'recording') return
        if (tap?.context.state === 'suspended') {
          utterance ??= snapshot()
          fixed = true
        }
        if (fixed || !tap?.segmenter.hasActivity) recorder.stop()
        else timer = setTimeout(recycle, sttSegmentIntervalMs)
      }, sttSegmentIntervalMs)
    }
    record()
  }

  async function start(): Promise<void> {
    if (unresolved) { setError(t('voice-connection-unresolved')); return }
    if (!configured || captureRef.current) return
    const capture: Capture = { controller: new AbortController(), bidirectional: bidirectionalLanguages != null }
    captureRef.current = capture
    const { signal } = capture.controller
    setError('')

    // Only direct API connections support realtime. Fall through to batch
    // if the server doesn't speak the transcription protocol.
    if (apiConfigured) {
      try {
        let languages = getLanguages()
        const handle = await startRealtimeStt({
          signal,
          connection,
          model: voiceModel,
          micDeviceId: sttSettings.micDeviceId,
          languages,
          getContext,
          onLiveText: setLiveText,
          onSegment: (text, info) => {
            if (text.trim()) latest.current.onSegment(text.trim(), info)
          },
          onError: (message) => setError(message),
          onClose: () => {
            stop()
            setError(t('stt-transcription-failed'))
          },
        })
        if (signal.aborted) return
        if (capture.bidirectional) {
          capture.updateLanguages = (codes) => {
            if (codes.join() === languages.join()) return
            if (usesLanguageList(voiceModel) || codes.length === 1 || languages.length === 1) {
              handle.setLanguages(codes)
            }
            languages = codes.slice()
          }
          capture.updateLanguages(getLanguages())
        }
        setMode('realtime')
        setIsListening(true)
        return
      } catch {
        if (signal.aborted) return
        setLiveText('')
      }
    }

    try {
      const micDeviceId = sttSettings.micDeviceId.trim()
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: micDeviceId ? { deviceId: micDeviceId } : true,
      })
      if (signal.aborted) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      startBatch(stream, signal)
      setMode('batch')
      setIsListening(true)
    } catch (permissionError) {
      if (signal.aborted) return
      stop()
      setError(permissionError instanceof Error ? permissionError.message : t('stt-mic-denied'))
    }
  }

  const stop = useCallback(() => {
    captureRef.current?.controller.abort()
    captureRef.current = null
    setIsListening(false)
    setMode(null)
    setLiveText('')
  }, [])

  function toggle(): void {
    if (captureRef.current) stop()
    else void start()
  }

  useEffect(() => stop, [stop])
  useEffect(() => {
    const capture = captureRef.current
    if (!capture) return
    if (capture.bidirectional !== (bidirectionalLanguages != null)) {
      stop()
      void start()
    } else if (bidirectionalLanguages) capture.updateLanguages?.(bidirectionalLanguages)
  }, [bidirectionalLanguages?.join()])

  return { unresolved, configured, isListening, isTranscribing: pendingCount > 0, error, mode, liveText, toggle, stop }
}
