import { BookType, ExternalLink, History, Languages, Mic, Moon, Send, Settings, Sun } from 'lucide-preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import '@tik-choco/mistai/ui.css'
import './app.css'
import { HistoryPanel } from './components/HistoryPanel'
import { LanguageSelect } from './components/LanguageSelect'
import { LazyPanel } from './components/LazyPanel'
import { isNetworkProviderBaseUrl } from '@tik-choco/mistai/llm-config'
import { NetworkConsumerIndicator } from './components/NetworkStatusPanel'
import { Onboarding } from './components/Onboarding'
import { SetupDialog } from './components/SetupDialog'
import { SettingsModal } from './components/SettingsModal'
import { AgentApprovalDialog } from './components/AgentToolsSettings'
import { useAgentTools } from './hooks/useAgentTools'
import { TabBar, type TabDefinition } from './components/TabBar'
import { TranslationDestinationNotice } from './components/TranslationDestinationNotice'
import { TranslatorPanel } from './components/TranslatorPanel'
import { TranslationSample } from './components/TranslationSample'
import { useTheme } from './hooks/useTheme'
import { useTranslator } from './hooks/useTranslator'
import {
  applyUiLanguageForNative,
  getUiSourceMessages,
  setUiOverlay,
  subscribeUiMessages,
  t as msg,
} from './i18n'
import { familyAppUrl } from './lib/familyApps'
import { translateUiMessages } from './lib/uiTranslation'
import { tabIdFromHash } from './tab-route'

const loadKanjiPanel = () => import('./features/kanji/KanjiConverterPanel').then((m) => m.KanjiConverterPanel)
const loadTranscribePanel = () => import('./features/transcribe/TranscribePanel').then((m) => m.TranscribePanel)
const loadReplyPanel = () => import('./features/reply/ReplyPanel').then((m) => m.ReplyPanel)

function currentTabId(): string {
  return tabIdFromHash(window.location.hash)
}

export function App() {
  const t = useTranslator()
  const agent = useAgentTools(t.settings, t.providerNeedsSetup)
  const { theme, toggleTheme } = useTheme()
  const [activeTab, setActiveTabState] = useState(() => currentTabId())
  const [showSample, setShowSample] = useState(() =>
    activeTab === 'translate' && new URLSearchParams(window.location.search).get('sample') === '1',
  )
  const showSetupDialog = showSample || t.onboardingStep !== null
  const settingsButton = useRef<HTMLButtonElement>(null)
  const destinations = t.settings.visionTarget && activeTab === 'translate'
    ? [t.settings.baseUrl, t.settings.visionTarget.baseUrl]
    : [t.settings.baseUrl]
  const hasRoomDestination = destinations.some(isNetworkProviderBaseUrl)
  const hasApiDestination = destinations.some(url => url && !isNetworkProviderBaseUrl(url))
  const [messagesVersion, setMessagesVersion] = useState(0)
  const uiTranslationInFlight = useRef('')
  const transcribeActive = activeTab === 'transcribe'
  const transcribePanelProps = useMemo(
    () => ({
      active: transcribeActive,
      onOpenSettings: t.openSettings,
      settings: t.settings,
      sttSettings: t.sttSettings,
      llmConfig: t.llmConfig,
    }),
    [transcribeActive, t.openSettings, t.settings, t.sttSettings, t.llmConfig],
  )
  const replyPanelProps = useMemo(
    () => ({
      onOpenSettings: t.openSettings,
      settings: t.settings,
      nativeLanguage: t.nativeLanguage,
      providerNeedsSetup: t.providerNeedsSetup,
      onAddHistoryItem: t.addHistoryItem,
      nuance: t.nuance,
      onNuanceChange: t.updateNuance,
    }),
    [t.openSettings, t.settings, t.nativeLanguage, t.providerNeedsSetup, t.addHistoryItem, t.nuance, t.updateNuance],
  )

  const kanjiPanelProps = useMemo(
    () => ({
      settings: t.settings,
      providerNeedsSetup: t.providerNeedsSetup,
      onOpenSettings: t.openSettings,
    }),
    [t.settings, t.providerNeedsSetup, t.openSettings],
  )

  function setActiveTab(tab: string): void {
    setActiveTabState(tab)
    if (window.location.hash.slice(1) !== tab) window.history.replaceState(null, '', `#${tab}`)
  }

  // Keeps the active tab in sync with the URL hash for back/forward
  // navigation and manual hash edits, not just the initial load.
  useEffect(() => {
    function handleHashChange(): void {
      setActiveTabState(currentTabId())
    }
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])

  // Ctrl/Cmd+Shift+Enter = paste & translate, the sibling of the textarea's
  // Ctrl+Enter. Window-level so it works without focusing the input; the ref
  // keeps the listener from re-binding on every render.
  const canUsePasteShortcut = activeTab === 'translate' && !showSetupDialog && !t.showSettings && !agent.approval
  const pasteAndTranslateRef = useRef<typeof t.runPasteAndTranslate | null>(null)
  pasteAndTranslateRef.current = canUsePasteShortcut ? t.runPasteAndTranslate : null
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      const paste = pasteAndTranslateRef.current
      if (!paste) return
      if (event.key !== 'Enter' || !event.shiftKey || !(event.ctrlKey || event.metaKey) || event.repeat) return
      event.preventDefault()
      void paste()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => subscribeUiMessages(() => setMessagesVersion((version) => version + 1)), [])

  // The UI language follows the native language. Languages without a built-in
  // dictionary get their UI strings translated once by the configured LLM and
  // cached; until that resolves (or if no LLM is reachable) the UI is English.
  useEffect(() => {
    if (applyUiLanguageForNative(t.nativeLanguage) !== 'needs-translation') return
    const language = t.nativeLanguage
    if (uiTranslationInFlight.current === language) return
    uiTranslationInFlight.current = language
    void translateUiMessages({ settings: t.settings, language, messages: getUiSourceMessages() })
      .then((messages) => setUiOverlay(language, messages))
      .catch(() => {
        // No usable LLM or an unparsable answer: the UI stays in English.
      })
      .finally(() => {
        if (uiTranslationInFlight.current === language) uiTranslationInFlight.current = ''
      })
  }, [t.nativeLanguage, t.settings])

  // Tab labels follow the active UI language.
  const tabs: TabDefinition[] = useMemo(
    () => [
      { id: 'translate', label: msg('tab-translate'), icon: Languages },
      { id: 'reply', label: msg('tab-reply'), icon: Send },
      { id: 'kanji', label: msg('tab-kanji'), icon: BookType },
      { id: 'transcribe', label: msg('tab-transcribe'), icon: Mic },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [messagesVersion],
  )

  function closeSample(): void {
    setShowSample(false)
    t.closeOnboarding()
  }

  return (
    <main class="workspace">
      <header class="topbar">
        <div class="topbar-left">
          <div class="brand" role="img" aria-label="TC Translate">
            <span class="brand-mark" aria-hidden="true">
              <Languages size={20} />
            </span>
          </div>
          <TabBar tabs={tabs} activeId={activeTab} onChange={setActiveTab} />
        </div>

        <div class={`topbar-actions ${t.showLanguageMenu ? 'menu-open' : ''}`}>
          {activeTab === 'translate' ? (
            <>
              <LanguageSelect
                containerRef={t.languageSelectRef}
                open={t.showLanguageMenu}
                setOpen={t.setShowLanguageMenu}
                targetLanguage={t.targetLanguage}
                onTargetLanguageChange={t.updateTargetLanguage}
              />
              <button
                type="button"
                class={`icon-button ${t.showHistory ? 'active' : ''}`}
                onClick={t.toggleHistory}
                title={msg('history')}
                aria-label={msg('history')}
                aria-pressed={t.showHistory}
              >
                <History size={20} />
              </button>
            </>
          ) : null}
          <a
            class="icon-button"
            href={familyAppUrl('tc-lingo')}
            target="_blank"
            rel="noopener noreferrer"
            title={msg('open-lingo')}
            aria-label={msg('open-lingo')}
          >
            <ExternalLink size={20} />
          </a>
          <button
            type="button"
            class="icon-button"
            onClick={toggleTheme}
            title={theme === 'dark' ? msg('theme-light') : msg('theme-dark')}
            aria-label={theme === 'dark' ? msg('theme-light') : msg('theme-dark')}
          >
            {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
          </button>
          <button
            ref={settingsButton}
            type="button"
            class="icon-button"
            onClick={() => t.openSettings()}
            title={msg('settings')}
            aria-label={msg('settings')}
          >
            <Settings size={20} />
          </button>
        </div>
      </header>

      <TranslationDestinationNotice room={hasRoomDestination} api={hasApiDestination} />

      {activeTab === 'translate' && isNetworkProviderBaseUrl(t.settings.baseUrl) ? (
        <div class="network-status-bar">
          <NetworkConsumerIndicator status={t.networkConsumerStatus} />
        </div>
      ) : null}

      <div
        id="tab-panel-reply"
        class={`tab-panel ${activeTab === 'reply' ? '' : 'tab-hidden'}`}
        role="tabpanel"
        aria-labelledby="tab-reply"
      >
        <LazyPanel active={activeTab === 'reply'} load={loadReplyPanel} props={replyPanelProps} />
      </div>
      <div
        id="tab-panel-kanji"
        class={`tab-panel ${activeTab === 'kanji' ? '' : 'tab-hidden'}`}
        role="tabpanel"
        aria-labelledby="tab-kanji"
      >
        <LazyPanel active={activeTab === 'kanji'} load={loadKanjiPanel} props={kanjiPanelProps} />
      </div>
      <div
        id="tab-panel-transcribe"
        class={`tab-panel ${transcribeActive ? '' : 'tab-hidden'}`}
        role="tabpanel"
        aria-labelledby="tab-transcribe"
      >
        <LazyPanel active={transcribeActive} load={loadTranscribePanel} props={transcribePanelProps} />
      </div>

      <section
        id="tab-panel-translate"
        role="tabpanel"
        aria-labelledby="tab-translate"
        class={`translation-shell ${t.showHistory ? '' : 'history-hidden'} ${activeTab === 'translate' ? '' : 'tab-hidden'}`}
      >
        <TranslatorPanel
          messagesVersion={messagesVersion}
          inputRef={t.inputRef}
          fileInputRef={t.fileInputRef}
          sourceText={t.sourceText}
          setSourceText={t.setSourceText}
          imageInput={t.imageInput}
          isReadingImage={t.isReadingImage}
          imageImportError={t.imageImportError}
          mode={t.mode}
          onImageFile={t.handleImageFile}
          onClearImage={t.clearImageInput}
          onClearInput={t.clearSourceInput}
          status={t.status}
          canTranslate={t.canTranslate}
          canProofread={t.canProofread}
          canExplain={t.canExplain}
          canExample={t.canExample}
          onTranslate={t.runTranslate}
          canPasteAndTranslate={t.canPasteAndTranslate}
          onPasteAndTranslate={() => void t.runPasteAndTranslate()}
          onCancelTranslate={t.cancelTranslate}
          translatingViaRoom={t.translatingViaRoom}
          onProofread={t.runProofread}
          onExplain={t.runExplain}
          onExample={t.runExample}
          selectedHistory={t.selectedHistory}
          result={t.result}
          streamingTranslations={t.streamingTranslations}
          proofreadStatus={t.proofreadStatus}
          proofreadResult={t.proofreadResult}
          explainStatus={t.explainStatus}
          explainResult={t.explainResult}
          explainRubyStatus={t.explainRubyStatus}
          explainRubyTokens={t.explainRubyTokens}
          exampleStatus={t.exampleStatus}
          exampleResult={t.exampleResult}
          targetLanguage={t.targetLanguage}
          copiedTone={t.copiedTone}
          copiedProofread={t.copiedProofread}
          onCopyTranslation={t.copyTranslation}
          autoCopy={t.autoCopy}
          onAutoCopyChange={t.setAutoCopy}
          autoBackCheck={t.autoBackCheck}
          onAutoBackCheckChange={t.setAutoBackCheck}
          onCopyProofread={t.copyProofread}
          backTranslationStatus={t.backTranslationStatus}
          canCheckBackTranslation={t.canCheckBackTranslation}
          onCheckBackTranslation={t.handleCheckBackTranslation}
          backTranslation={t.backTranslation}
          error={t.error}
          nativeLanguage={t.nativeLanguage}
          nuance={t.nuance}
          onNuanceChange={t.updateNuance}
          performanceMode={t.settings.performanceMode}
          onPerformanceModeChange={t.setPerformanceMode}
          speechSupported={t.speechSupported}
          playbackLanguageSupported={t.playbackLanguageSupported}
          speakingId={t.speakingId}
          speechLoadingId={t.speechLoadingId}
          onSpeak={t.speak}
          speechDownloadSupported={t.speechDownloadSupported}
          speechDownloadingId={t.speechDownloadingId}
          onDownloadSpeech={t.downloadSpeech}
          micSupported={t.micSupported}
          isRecording={t.isRecording}
          isTranscribing={t.isTranscribing}
          transcriptionError={t.transcriptionError}
          liveTranscript={t.liveTranscript}
          onToggleRecording={t.toggleRecording}
          onAudioFile={t.transcribeFile}
          isImportingPdf={t.isImportingPdf}
          pdfImportError={t.pdfImportError}
          pdfPageProgress={t.pdfPageProgress}
          onPdfFile={t.importPdfFile}
          providerNeedsSetup={t.providerNeedsSetup}
          reusableConnections={t.reusableConnections}
          onUseSavedConnection={t.setTranslationModel}
          onResumeSetup={t.resumeOnboarding}
          onOpenSettings={t.openSettings}
        />

        <HistoryPanel
          history={t.history}
          providerNeedsSetup={t.providerNeedsSetup}
          onSelect={t.restoreHistoryItem}
          onDelete={t.deleteHistoryItem}
          onClear={t.clearHistory}
          onSend={t.sendToLingo}
          sentId={t.sentToLingoId}
        />
      </section>

      {t.showSettings ? (
        <SettingsModal
          connection={t.settingsConnection}
          nativeLanguage={t.nativeLanguage}
          onUpdateNativeLanguage={t.updateNativeLanguage}
          localSettings={t.localSettings}
          onClose={t.closeSettings}
          sttSettings={t.sttSettings}
          onUpdateSttSettings={t.updateSttSettings}
          onOpenOnboarding={t.openOnboarding}
          agentProvider={agent.provider}
          agentStatus={agent.status}
        />
      ) : null}

      {showSample ? (
        <SetupDialog label={msg('translator-sample-label')} onDismiss={closeSample} returnFocus={settingsButton}>
          <div class="ob-card">
            <div class="ob-body">
              <TranslationSample open />
            </div>
            <footer class="ob-footer">
              <button class="ob-btn ob-btn-accent" type="button" onClick={closeSample}>{msg('ob-finish')}</button>
            </footer>
          </div>
        </SetupDialog>
      ) : t.onboardingStep !== null ? (
        <Onboarding
          initialStep={t.onboardingStep}
          nativeLanguage={t.nativeLanguage}
          onNativeLanguageChange={t.updateNativeLanguage}
          settings={t.settings}
          onApplyConnection={t.applyQuickConnection}
          reusableConnections={t.reusableConnections}
          onUseSavedConnection={t.setTranslationModel}
          onOpenSettings={t.openSettings}
          onClose={t.closeOnboarding}
          returnFocus={settingsButton}
        />
      ) : null}
      {agent.approval && <AgentApprovalDialog approval={agent.approval} />}
    </main>
  )
}
