import { BookOpen, ClipboardPaste, Download, FileUp, LoaderCircle, Mic, NotebookText, PenLine, Play, ScanText, Square, Volume2, X } from 'lucide-preact'
import type { Ref } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { t } from '../i18n'
import type { PdfPageProgress } from '../hooks/usePdfImport'
import { formatBytes, getFirstAudioFile, getFirstImageFile, getFirstPdfFile } from '../lib/format'
import { detectScript, speechCodeForScript } from '../lib/language'
import { AutoOptionsPicker } from './AutoOptionsPicker'
import { ExampleOutput } from './ExampleOutput'
import { ExplainOutput } from './ExplainOutput'
import { HelpTip } from './HelpTip'
import { MoreActionsMenu } from './MoreActionsMenu'
import { NuancePicker } from './NuancePicker'
import { PerformanceModeSwitch } from './PerformanceModeSwitch'
import { ProofreadOutput } from './ProofreadOutput'
import { TranslateSetupHint } from './TranslateSetupHint'
import { TranslationOutput } from './TranslationOutput'
import type { ReusableConnection } from '../lib/connectionStatus'
import type {
  AppMode,
  BackTranslationCheck,
  ExampleResult,
  ExplanationResult,
  ExplanationRubyToken,
  ImageInput,
  PerformanceMode,
  ProofreadResult,
  Status,
  TranslationHistoryItem,
  TranslationNuance,
  TranslationResult,
  TranslationVariant,
} from '../types'

type TranslatorPanelProps = {
  messagesVersion: number
  inputRef: Ref<HTMLTextAreaElement>
  fileInputRef: Ref<HTMLInputElement>
  sourceText: string
  setSourceText: (value: string) => void
  imageInput: ImageInput | null
  isReadingImage: boolean
  imageImportError: string
  mode: AppMode
  onImageFile: (file: File | null | undefined) => void
  onClearImage: () => void
  onClearInput: () => void
  status: Status
  canTranslate: boolean
  canProofread: boolean
  canExplain: boolean
  canExample: boolean
  onTranslate: () => void
  canPasteAndTranslate: boolean
  onPasteAndTranslate: () => void
  translatingViaRoom: boolean
  onCancelTranslate: () => void
  onProofread: () => void
  onExplain: () => void
  onExample: () => void
  selectedHistory: TranslationHistoryItem | null
  result: TranslationResult | null
  streamingTranslations: TranslationVariant[]
  proofreadStatus: Status
  proofreadResult: ProofreadResult | null
  explainStatus: Status
  explainResult: ExplanationResult | null
  explainRubyStatus: Status
  explainRubyTokens: ExplanationRubyToken[]
  exampleStatus: Status
  exampleResult: ExampleResult | null
  targetLanguage: string
  copiedTone: string
  copiedProofread: boolean
  onCopyTranslation: (translation: TranslationVariant) => void
  autoCopy: boolean
  onAutoCopyChange: (value: boolean) => void
  autoBackCheck: boolean
  onAutoBackCheckChange: (value: boolean) => void
  onCopyProofread: () => void
  backTranslationStatus: Status
  canCheckBackTranslation: boolean
  onCheckBackTranslation: () => void
  backTranslation: BackTranslationCheck | null
  error: string
  nativeLanguage: string
  nuance: TranslationNuance
  onNuanceChange: (nuance: TranslationNuance) => void
  performanceMode: PerformanceMode
  onPerformanceModeChange: (mode: PerformanceMode) => void
  speechSupported: boolean
  playbackLanguageSupported: boolean
  speakingId: string | null
  speechLoadingId: string | null
  onSpeak: (text: string, lang: string | undefined, id: string) => void
  speechDownloadSupported: boolean
  speechDownloadingId: string | null
  onDownloadSpeech: (text: string, id: string) => void
  micSupported: boolean
  isRecording: boolean
  isTranscribing: boolean
  transcriptionError: string
  liveTranscript: string
  onToggleRecording: () => void
  onAudioFile: (file: File) => void
  isImportingPdf: boolean
  pdfImportError: string
  pdfPageProgress: PdfPageProgress | null
  onPdfFile: (file: File) => void
  providerNeedsSetup: boolean
  reusableConnections: readonly ReusableConnection[]
  onUseSavedConnection: (connection: ReusableConnection) => void
  onResumeSetup?: () => void
  onOpenSettings: (connection?: 'http' | 'room') => void
}

function paneRects(translator: HTMLElement): DOMRect[] {
  return [...translator.querySelectorAll('.pane-grid > .text-pane')].map((pane) => pane.getBoundingClientRect())
}

export function TranslatorPanel({
  messagesVersion,
  inputRef,
  fileInputRef,
  sourceText,
  setSourceText,
  imageInput,
  isReadingImage,
  imageImportError,
  mode,
  onImageFile,
  onClearImage,
  onClearInput,
  status,
  canTranslate,
  canProofread,
  canExplain,
  canExample,
  onTranslate,
  canPasteAndTranslate,
  onPasteAndTranslate,
  onCancelTranslate,
  translatingViaRoom,
  onProofread,
  onExplain,
  onExample,
  selectedHistory,
  result,
  streamingTranslations,
  proofreadStatus,
  proofreadResult,
  explainStatus,
  explainResult,
  explainRubyStatus,
  explainRubyTokens,
  exampleStatus,
  exampleResult,
  targetLanguage,
  copiedTone,
  copiedProofread,
  onCopyTranslation,
  autoCopy,
  onAutoCopyChange,
  autoBackCheck,
  onAutoBackCheckChange,
  onCopyProofread,
  backTranslationStatus,
  canCheckBackTranslation,
  onCheckBackTranslation,
  backTranslation,
  error,
  nativeLanguage,
  nuance,
  onNuanceChange,
  performanceMode,
  onPerformanceModeChange,
  speechSupported,
  playbackLanguageSupported,
  speakingId,
  speechLoadingId,
  onSpeak,
  speechDownloadSupported,
  speechDownloadingId,
  onDownloadSpeech,
  micSupported,
  isRecording,
  isTranscribing,
  transcriptionError,
  liveTranscript,
  onToggleRecording,
  onAudioFile,
  isImportingPdf,
  pdfImportError,
  pdfPageProgress,
  onPdfFile,
  providerNeedsSetup,
  reusableConnections,
  onUseSavedConnection,
  onResumeSetup,
  onOpenSettings,
}: TranslatorPanelProps) {
  const showSetupHint = providerNeedsSetup && status !== 'loading'
  const placeholder = imageInput ? t('translator-placeholder-image') : t('translator-placeholder-default')
  const sourceSpeechId = 'source-text'
  const canSpeakSource = speechSupported && Boolean(sourceText.trim())
  const sourceSpeechLang = useMemo(
    () => (canSpeakSource ? speechCodeForScript(detectScript(sourceText)) : undefined),
    [canSpeakSource, sourceText],
  )
  const hasOutput =
    providerNeedsSetup ||
    (mode === 'proofread'
      ? Boolean(proofreadResult) || proofreadStatus === 'loading'
      : mode === 'explain'
        ? Boolean(explainResult) || (explainStatus === 'loading' || explainStatus === 'error')
        : mode === 'example'
          ? Boolean(exampleResult) || (exampleStatus === 'loading' || exampleStatus === 'error')
          : Boolean(result) || Boolean(selectedHistory) || status === 'loading')
  // Side-by-side (wide screens only, see layout.css) kicks in once the
  // stacked layout overflows the translator, i.e. the result would need
  // scrolling to read. Measure the stacked layout even while the panes are
  // side by side, so shorter content can switch back without first resetting
  // the layout and replaying the animation on every keystroke.
  const translatorRef = useRef<HTMLDivElement>(null)
  const [sideBySide, setSideBySide] = useState(false)
  const outputIdentity =
    mode === 'proofread'
      ? proofreadResult
      : mode === 'explain'
        ? explainResult
        : mode === 'example'
          ? exampleResult
          : result ?? selectedHistory
  const layoutKey = hasOutput ? mode : ''

  // Wait until input settles before changing layout. ResizeObserver alone can
  // miss edits when the output pane remains taller than the input pane.
  const previousSourceTextRef = useRef(sourceText)
  const editingRef = useRef(false)
  const editingTimerRef = useRef<number | null>(null)
  const checkLayoutRef = useRef<() => void>(() => {})
  useLayoutEffect(() => {
    if (previousSourceTextRef.current === sourceText) return
    previousSourceTextRef.current = sourceText
    editingRef.current = true
    if (editingTimerRef.current !== null) window.clearTimeout(editingTimerRef.current)
    editingTimerRef.current = window.setTimeout(() => {
      editingTimerRef.current = null
      editingRef.current = false
      checkLayoutRef.current()
    }, 400)
  }, [sourceText])

  useEffect(() => () => {
    if (editingTimerRef.current !== null) window.clearTimeout(editingTimerRef.current)
  }, [])

  // FLIP: slide the panes between their stacked and side-by-side positions.
  const flipFromRef = useRef<DOMRect[] | null>(null)
  useLayoutEffect(() => {
    const from = flipFromRef.current
    flipFromRef.current = null
    const translator = translatorRef.current
    if (!from || !translator) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const panes = translator.querySelectorAll<HTMLElement>('.pane-grid > .text-pane')
    paneRects(translator).forEach((to, index) => {
      const start = from[index]
      const pane = panes[index]
      if (!start || !pane) return
      const dx = start.left - to.left
      const dy = start.top - to.top
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
      pane.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
        duration: 420,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      })
    })
  }, [sideBySide])

  useLayoutEffect(() => {
    const translator = translatorRef.current
    const grid = translator?.querySelector('.pane-grid')
    if (!translator || !grid) return
    const el: HTMLDivElement = translator

    function check(force = false): void {
      if (editingRef.current && !force) return
      // The side-by-side layout is shorter. Measure the stacked height without
      // painting it, then restore the class before the next frame.
      const wasSideBySide = el.classList.contains('side-by-side')
      if (wasSideBySide) el.classList.remove('side-by-side')
      const overflow = el.scrollHeight - el.clientHeight
      if (wasSideBySide) el.classList.add('side-by-side')
      // Keep a little room around the threshold to avoid switching back and
      // forth when text wrapping changes by only a pixel or two.
      const nextSideBySide = Boolean(layoutKey) && overflow > (sideBySide ? -24 : 1)
      if (nextSideBySide === sideBySide) return
      flipFromRef.current = layoutKey ? paneRects(el) : null
      setSideBySide(nextSideBySide)
    }
    checkLayoutRef.current = check
    // A new result or mode should be measured immediately, even while typing.
    check(true)
    // Re-check as the output grows (streaming, late notes) or the pane resizes.
    const observer = new ResizeObserver(() => check())
    observer.observe(grid)
    observer.observe(el)
    return () => {
      observer.disconnect()
      if (checkLayoutRef.current === check) checkLayoutRef.current = () => {}
    }
  }, [layoutKey, outputIdentity, sideBySide])

  // Fallback auto-grow for browsers without `field-sizing: content` support.
  useEffect(() => {
    if (typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content')) return
    const textarea = (inputRef as { current: HTMLTextAreaElement | null }).current
    if (!textarea) return
    textarea.style.height = 'auto'
    textarea.style.height = `${Math.min(textarea.scrollHeight, 520)}px`
  }, [sourceText, imageInput, inputRef])

  function handleDrop(event: DragEvent): void {
    const files = event.dataTransfer?.files
    const audioFile = getFirstAudioFile(files)
    if (audioFile) {
      event.preventDefault()
      onAudioFile(audioFile)
      return
    }

    const pdfFile = getFirstPdfFile(files)
    if (pdfFile) {
      event.preventDefault()
      onPdfFile(pdfFile)
      return
    }

    const imageFile = getFirstImageFile(files)
    if (imageFile) {
      event.preventDefault()
      onImageFile(imageFile)
    }
  }

  return (
    <div
      ref={translatorRef}
      class={`translator ${hasOutput ? 'has-output' : 'no-output'} ${hasOutput && sideBySide ? 'side-by-side' : ''}`}
    >
      <div class="pane-grid">
        <div class="text-pane">
          <div class={`input-shell ${imageInput ? 'has-image' : ''}`}>
            <textarea
              ref={inputRef}
              value={sourceText}
              onInput={(event) => setSourceText(event.currentTarget.value)}
              onPaste={(event) => {
                const pdfFile = getFirstPdfFile(event.clipboardData?.files)
                if (pdfFile) {
                  event.preventDefault()
                  onPdfFile(pdfFile)
                  return
                }

                const imageFile = getFirstImageFile(event.clipboardData?.files)
                if (!imageFile) return
                event.preventDefault()
                onImageFile(imageFile)
              }}
              onDragOver={(event) => event.preventDefault()}
              onDrop={handleDrop}
              onKeyDown={(event) => {
                // Shift+Ctrl+Enter is paste & translate (window listener in app.tsx).
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.shiftKey) {
                  event.preventDefault()
                  onTranslate()
                }
              }}
              placeholder={placeholder}
              aria-label={t('translator-source-label')}
            />
            <input
              ref={fileInputRef}
              class="file-input"
              type="file"
              aria-label={t('translator-add-file')}
              accept="image/*,application/pdf,audio/*"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                if (!file) return
                if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
                  onPdfFile(file)
                } else if (file.type.startsWith('audio/')) {
                  onAudioFile(file)
                } else {
                  onImageFile(file)
                }
              }}
            />
            {/* Grouped by role, left to right: nuance | voice | input. The
                DOM order matches what's on screen so Tab moves left to right. */}
            <div class="input-actions">
              <NuancePicker nuance={nuance} onChange={onNuanceChange} />
              {micSupported || canSpeakSource ? (
                <div class="input-action-group" role="group" aria-label={t('translator-input-group-voice')}>
                  {micSupported ? (
                    <button
                      type="button"
                      class={`mic-input-button ${isRecording ? 'recording' : ''}`}
                      onClick={onToggleRecording}
                      disabled={isTranscribing}
                      title={
                        isRecording
                          ? t('translator-stop-recording')
                          : isTranscribing
                            ? t('translator-transcribing')
                            : t('translator-record-voice')
                      }
                      aria-label={isRecording ? t('translator-stop-recording') : t('translator-record-voice')}
                    >
                      {isTranscribing ? <LoaderCircle size={16} class="spin" /> : <Mic size={16} />}
                    </button>
                  ) : null}
                  {canSpeakSource ? (
                    <button
                      type="button"
                      class="speak-input-button"
                      onClick={() => onSpeak(sourceText, sourceSpeechLang, sourceSpeechId)}
                      title={
                        speakingId === sourceSpeechId ? t('translator-stop-reading') : t('translator-read-input-aloud')
                      }
                      aria-label={
                        speakingId === sourceSpeechId ? t('translator-stop-reading') : t('translator-read-input-aloud')
                      }
                    >
                      {speechLoadingId === sourceSpeechId ? (
                        <LoaderCircle size={16} class="spin" />
                      ) : speakingId === sourceSpeechId ? (
                        <Square size={16} />
                      ) : (
                        <Volume2 size={16} />
                      )}
                    </button>
                  ) : null}
                  {canSpeakSource && speechDownloadSupported ? (
                    <button
                      type="button"
                      class="download-input-button"
                      onClick={() => onDownloadSpeech(sourceText, sourceSpeechId)}
                      title={t('translator-download-audio')}
                      aria-label={t('translator-download-audio')}
                      disabled={speechDownloadingId === sourceSpeechId}
                    >
                      {speechDownloadingId === sourceSpeechId ? (
                        <LoaderCircle size={16} class="spin" />
                      ) : (
                        <Download size={16} />
                      )}
                    </button>
                  ) : null}
                </div>
              ) : null}
              <div class="input-action-group" role="group" aria-label={t('translator-input-group-add')}>
                {sourceText || imageInput ? (
                  <button
                    type="button"
                    class="clear-input-button"
                    onClick={onClearInput}
                    title={t('translator-clear-input')}
                    aria-label={t('translator-clear-input')}
                  >
                    <X size={17} />
                  </button>
                ) : null}
                <button
                  type="button"
                  class="file-upload-button"
                  onClick={() => (fileInputRef as { current: HTMLInputElement | null }).current?.click()}
                  title={t('translator-add-file')}
                  aria-label={t('translator-add-file')}
                >
                  <FileUp size={18} />
                </button>
                <HelpTip topic={t('translator-source-label')}>
                  <p>{t('translator-translations-empty')}</p>
                  <p>{t('translator-image-input-hint')}</p>
                </HelpTip>
              </div>
            </div>
            {imageInput ? (
              <div class="image-chip">
                <img src={imageInput.dataUrl} alt="" />
                {isReadingImage ? <LoaderCircle size={17} class="spin" /> : <ScanText size={17} />}
                <span>{imageInput.name}</span>
                <small>{formatBytes(imageInput.size)}</small>
                <button
                  type="button"
                  class="icon-button small"
                  onClick={onClearImage}
                  title={t('translator-remove-image')}
                  aria-label={t('translator-remove-image')}
                >
                  <X size={16} />
                </button>
              </div>
            ) : null}
            <span class="character-count">{t('translator-char-count', { count: sourceText.length })}</span>
          </div>
          {isRecording && liveTranscript ? (
            <p class="live-transcript" aria-live="polite">
              <Mic size={14} />
              {liveTranscript}
            </p>
          ) : null}
          <div class="submit-row">
            <div class="submit-row-lead">
              <PerformanceModeSwitch mode={performanceMode} onChange={onPerformanceModeChange} />
              <AutoOptionsPicker
                backTranslate={autoBackCheck}
                onBackTranslateChange={onAutoBackCheckChange}
                copy={autoCopy}
                onCopyChange={onAutoCopyChange}
              />
            </div>
            {/* Secondary tools share one menu so Translate reads as the main
                action; the menu names the tool whose result is showing. */}
            <MoreActionsMenu
              setupHint={providerNeedsSetup ? t('translator-setup-required-hint') : undefined}
              actions={[
                {
                  id: 'proofread',
                  label: t('translator-proofread'),
                  hint: t('translator-proofread-hint'),
                  icon: <PenLine size={16} />,
                  onSelect: onProofread,
                  disabled: !canProofread || proofreadStatus === 'loading',
                  loading: proofreadStatus === 'loading',
                  current: mode === 'proofread',
                },
                {
                  id: 'explain',
                  label: t('translator-explain'),
                  hint: t('translator-explain-hint'),
                  icon: <BookOpen size={16} />,
                  onSelect: onExplain,
                  disabled: !canExplain || explainStatus === 'loading',
                  loading: explainStatus === 'loading',
                  current: mode === 'explain',
                },
                {
                  id: 'example',
                  label: t('translator-example'),
                  hint: t('translator-example-hint'),
                  icon: <NotebookText size={16} />,
                  onSelect: onExample,
                  disabled: !canExample || exampleStatus === 'loading',
                  loading: exampleStatus === 'loading',
                  current: mode === 'example',
                },
              ]}
            />
            {/* The shortcut lives in the tooltip (and aria-keyshortcuts)
                rather than a second caption, and the button shrinks to its
                icon on phones, so it doesn't crowd the Translate button. */}
            <button
              type="button"
              class="secondary-button paste-translate-button"
              onClick={onPasteAndTranslate}
              disabled={!canPasteAndTranslate || status === 'loading'}
              title={
                providerNeedsSetup
                  ? t('translator-setup-required-hint')
                  : `${t('translator-paste-and-translate')} (Ctrl + Shift + Enter)`
              }
              aria-label={t('translator-paste-and-translate')}
              aria-keyshortcuts="Control+Shift+Enter"
            >
              <ClipboardPaste size={16} aria-hidden="true" />
              <span class="paste-translate-label">{t('translator-paste-and-translate')}</span>
            </button>
            <div class="translate-button-wrap">
              <button
                type="button"
                class={`primary-button translate-button ${status === 'loading' ? 'loading' : ''}`}
                aria-describedby={
                  status === 'loading' && translatingViaRoom
                    ? 'translation-room-stop'
                    : showSetupHint ? 'translate-setup-hint' : undefined
                }
                aria-keyshortcuts={status !== 'loading' ? 'Control+Enter Meta+Enter' : undefined}
                onClick={status === 'loading' ? onCancelTranslate : onTranslate}
                disabled={status !== 'loading' && !canTranslate}
                title={
                  status === 'loading'
                    ? t('translator-cancel')
                    : showSetupHint ? undefined : `${t('translator-translate')} (Ctrl + Enter)`
                }
              >
                {status === 'loading' ? <Square size={17} /> : <Play size={17} />}
                {status === 'loading' ? t('translator-cancel') : t('translator-translate')}
              </button>
            </div>
          </div>
          {showSetupHint ? (
            <TranslateSetupHint
              id="translate-setup-hint"
              reusable={reusableConnections}
              onUseConnection={onUseSavedConnection}
              onOpenSettings={onOpenSettings}
            />
          ) : null}
          {status === 'loading' && translatingViaRoom && (
            <p id="translation-room-stop" class="translation-room-stop">{t('destination-room-stop')}</p>
          )}
        </div>

        <section class="text-pane output-pane" aria-live="polite">
          {mode === 'proofread' ? (
            <ProofreadOutput
              status={proofreadStatus}
              result={proofreadResult}
              copied={copiedProofread}
              onCopy={onCopyProofread}
              nativeLanguage={nativeLanguage}
              speechSupported={speechSupported}
              speakingId={speakingId}
              speechLoadingId={speechLoadingId}
              onSpeak={onSpeak}
              speechDownloadSupported={speechDownloadSupported}
              speechDownloadingId={speechDownloadingId}
              onDownloadSpeech={onDownloadSpeech}
              providerNeedsSetup={providerNeedsSetup}
              onOpenSettings={onOpenSettings}
            />
          ) : mode === 'explain' ? (
            <ExplainOutput
              sourceText={sourceText}
              playbackLanguageSupported={playbackLanguageSupported}
              status={explainStatus}
              result={explainResult}
              canRetry={canExplain}
              onRetry={onExplain}
              rubyStatus={explainRubyStatus}
              rubyTokens={explainRubyTokens}
              speechSupported={speechSupported}
              speakingId={speakingId}
              speechLoadingId={speechLoadingId}
              onSpeak={onSpeak}
              speechDownloadSupported={speechDownloadSupported}
              speechDownloadingId={speechDownloadingId}
              onDownloadSpeech={onDownloadSpeech}
              providerNeedsSetup={providerNeedsSetup}
              onOpenSettings={onOpenSettings}
            />
          ) : mode === 'example' ? (
            <ExampleOutput
              sourceText={sourceText}
              playbackLanguageSupported={playbackLanguageSupported}
              status={exampleStatus}
              result={exampleResult}
              canRetry={canExample}
              onRetry={onExample}
              speechSupported={speechSupported}
              speakingId={speakingId}
              speechLoadingId={speechLoadingId}
              onSpeak={onSpeak}
              speechDownloadSupported={speechDownloadSupported}
              speechDownloadingId={speechDownloadingId}
              onDownloadSpeech={onDownloadSpeech}
              providerNeedsSetup={providerNeedsSetup}
              onOpenSettings={onOpenSettings}
            />
          ) : (
            <TranslationOutput
              onResumeSetup={onResumeSetup}
              key={messagesVersion}
              status={status}
              selectedHistory={selectedHistory}
              result={result}
              streamingTranslations={streamingTranslations}
              targetLanguage={targetLanguage}
              copiedTone={copiedTone}
              onCopyTranslation={onCopyTranslation}
              backTranslationStatus={backTranslationStatus}
              canCheckBackTranslation={canCheckBackTranslation}
              onCheckBackTranslation={onCheckBackTranslation}
              backTranslation={backTranslation}
              speechSupported={speechSupported}
              speakingId={speakingId}
              speechLoadingId={speechLoadingId}
              onSpeak={onSpeak}
              speechDownloadSupported={speechDownloadSupported}
              speechDownloadingId={speechDownloadingId}
              onDownloadSpeech={onDownloadSpeech}
              providerNeedsSetup={providerNeedsSetup}
              onOpenSettings={onOpenSettings}
            />
          )}
        </section>
      </div>

      {isImportingPdf ? (
        <div class="pdf-progress">
          <span class="loading-line">
            <LoaderCircle size={18} class="spin" />
            {pdfPageProgress
              ? t('translator-extracting-pdf-progress', { current: pdfPageProgress.current, total: pdfPageProgress.total })
              : t('translator-extracting-pdf')}
          </span>
          {pdfPageProgress ? (
            <div
              class="pdf-progress-bar"
              role="progressbar"
              aria-valuenow={pdfPageProgress.current}
              aria-valuemin={0}
              aria-valuemax={pdfPageProgress.total}
            >
              <div
                class="pdf-progress-bar-fill"
                style={{ width: `${(pdfPageProgress.current / pdfPageProgress.total) * 100}%` }}
              />
            </div>
          ) : null}
        </div>
      ) : null}
      {isReadingImage ? (
        <span class="loading-line">
          <LoaderCircle size={18} class="spin" />
          {t('translator-reading-image')}
        </span>
      ) : null}
      {error && <span class="error-text">{error}</span>}
      {transcriptionError && <span class="error-text">{transcriptionError}</span>}
      {pdfImportError && <span class="error-text">{pdfImportError}</span>}
      {imageImportError && <span class="error-text">{imageImportError}</span>}
    </div>
  )
}
