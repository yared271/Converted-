import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, RefreshCw, RotateCcw } from 'lucide-react';
import {
  BotStatusPayload,
  buildFormatSummary,
  DEFAULT_RENAME_CONFIG,
  formatEfaydaFilename,
  RenameConfig,
} from './shared/filename';
import { UI_COPY, UiLang } from './i18n';
import { TelegramPreview } from './components/TelegramPreview';
import { RenameWorkbench } from './components/RenameWorkbench';
import { ActivityTable } from './components/ActivityTable';
import { CommandsGuide } from './components/CommandsGuide';

function configsEqual(a: RenameConfig, b: RenameConfig): boolean {
  return (
    a.prefix === b.prefix &&
    a.separator === b.separator &&
    a.caseMode === b.caseMode &&
    a.stripExistingPrefix === b.stripExistingPrefix &&
    a.replaceInnerSpaces === b.replaceInnerSpaces &&
    a.replyLanguage === b.replyLanguage
  );
}

export default function App() {
  const [lang, setLang] = useState<UiLang>('en');
  const [status, setStatus] = useState<BotStatusPayload | null>(null);
  const [draftConfig, setDraftConfig] = useState<RenameConfig>({ ...DEFAULT_RENAME_CONFIG });
  const [isSaving, setIsSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<'idle' | 'saved' | 'error'>('idle');
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [previewSample, setPreviewSample] = useState('wudu lakew weldie.pdf');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hasInitializedDraft = useRef(false);

  const t = UI_COPY[lang];

  const fetchStatus = useCallback(async () => {
    try {
      const response = await fetch('/api/status', { cache: 'no-store' });
      if (!response.ok) return;
      const data = (await response.json()) as BotStatusPayload;
      setStatus(data);
      if (!hasInitializedDraft.current) {
        setDraftConfig(data.config);
        hasInitializedDraft.current = true;
      }
    } catch {
      // Keep previous status if transient network error occurs
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    const timer = window.setInterval(() => {
      void fetchStatus();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [fetchStatus]);

  const isDirty = status ? !configsEqual(draftConfig, status.config) : false;

  const handleSaveConfig = async () => {
    setIsSaving(true);
    setSaveFeedback('idle');
    try {
      const response = await fetch('/api/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draftConfig),
      });
      if (!response.ok) {
        setSaveFeedback('error');
        return;
      }
      const updated = (await response.json()) as BotStatusPayload;
      setStatus(updated);
      setDraftConfig(updated.config);
      setSaveFeedback('saved');
    } catch {
      setSaveFeedback('error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearActivity = async () => {
    try {
      const response = await fetch('/api/activity', { method: 'DELETE' });
      if (response.ok) {
        const updated = (await response.json()) as BotStatusPayload;
        setStatus(updated);
      }
    } catch {
      // Ignore clear failure
    }
  };

  const handleResetData = async () => {
    setIsResetting(true);
    try {
      const response = await fetch('/api/reset', { method: 'POST' });
      if (response.ok) {
        const updated = (await response.json()) as BotStatusPayload;
        setStatus(updated);
        setConfirmingReset(false);
        setResetDone(true);
        window.setTimeout(() => setResetDone(false), 2200);
      }
    } catch {
      // Ignore reset failure
    } finally {
      setIsResetting(false);
    }
  };

  const handleReconnect = async () => {
    setIsReconnecting(true);
    try {
      const response = await fetch('/api/bot/reconnect', { method: 'POST' });
      if (response.ok) {
        const updated = (await response.json()) as BotStatusPayload;
        setStatus(updated);
      }
    } finally {
      setIsReconnecting(false);
    }
  };

  const handleUploadTrigger = () => {
    const toolSection = document.getElementById('rename-tool');
    if (toolSection) {
      toolSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    window.setTimeout(() => fileInputRef.current?.click(), 180);
  };

  const botLink =
    status?.botUsername && /^[a-zA-Z0-9_]+$/.test(status.botUsername)
      ? `https://t.me/${status.botUsername}`
      : null;

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#111827]">
      <header className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <a
            href="#overview"
            className="shrink-0 whitespace-nowrap text-lg font-bold tracking-tight text-[#111827] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7]"
          >
            eFayda Bot
          </a>

          <nav className="hidden items-center gap-6 text-sm font-medium text-[#4B5563] md:flex">
            <a
              href="#overview"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[#111827] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7]"
            >
              {t.navOverview}
            </a>
            <a
              href="#rename-tool"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[#111827] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7]"
            >
              {t.navRename}
            </a>
            <a
              href="#activity"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[#111827] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7]"
            >
              {t.navActivity}
            </a>
            <a
              href="#commands"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[#111827] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7]"
            >
              {t.navCommands}
            </a>
          </nav>

          <button
            type="button"
            onClick={handleUploadTrigger}
            className="shrink-0 whitespace-nowrap rounded-lg bg-[#0B69C7] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0956A3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7] focus-visible:ring-offset-2"
          >
            {t.ctaUpload}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <section id="overview" className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
          <div className="flex flex-col justify-between rounded-xl border border-[#E5E7EB] bg-white p-6 sm:p-8 lg:col-span-7">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-medium text-[#6B7280]">
                  Telegram PDF Renamer · {buildFormatSummary(draftConfig)}
                </span>
                <div className="flex items-center gap-1 rounded-lg bg-[#F3F4F6] p-1">
                  <button
                    type="button"
                    onClick={() => setLang('en')}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7] ${
                      lang === 'en'
                        ? 'bg-white text-[#111827] shadow-sm'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang('am')}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7] ${
                      lang === 'am'
                        ? 'bg-white text-[#111827] shadow-sm'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    አማርኛ
                  </button>
                </div>
              </div>

              <h1 className="mt-5 max-w-xl text-balance text-3xl font-bold tracking-tight text-[#111827] sm:text-4xl">
                {t.heroTitle}
              </h1>
              <p className="mt-3 max-w-xl text-base leading-relaxed text-[#4B5563]">
                {t.heroSubtitle}
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-[#4B5563]">
                <span>{previewSample}</span>
                <span aria-hidden="true" className="text-[#9CA3AF]">
                  →
                </span>
                <span className="font-semibold text-[#0B69C7]">
                  {formatEfaydaFilename(previewSample, draftConfig)}
                </span>
              </div>
            </div>

            <div className="mt-8 border-t border-[#F1F5F9] pt-5">
              {status?.tokenConfigured && status.connected ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 text-sm">
                    <div className="font-semibold text-[#15803D]">
                      {t.botConnected}
                      {status.botUsername ? ` · @${status.botUsername}` : ''}
                    </div>
                    <div className="text-xs text-[#6B7280]">
                      {status.mode === 'webhook' ? t.botWebhookLabel : t.botPollingLabel}
                    </div>
                  </div>
                  {botLink ? (
                    <a
                      href={botLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D1D5DB] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F9FAFB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7]"
                    >
                      {t.openTelegram}
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              ) : status?.tokenConfigured && status.lastError ? (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-[#B91C1C]">{t.botError}</div>
                    <p className="max-w-md text-xs leading-relaxed text-[#4B5563]">
                      {status.lastError}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isReconnecting}
                    onClick={() => void handleReconnect()}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F9FAFB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7]"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${isReconnecting ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    {t.retryConnect}
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="text-sm font-semibold text-[#B45309]">
                    {t.botWaiting} · {t.botSetupTitle}
                  </div>
                  <p className="text-xs leading-relaxed text-[#4B5563]">{t.botSetupBody}</p>
                  <p className="text-xs leading-relaxed text-[#6B7280]">{t.botSetupHint}</p>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5">
            <TelegramPreview
              config={draftConfig}
              botUsername={status?.botUsername ?? null}
              botFirstName={status?.botFirstName ?? null}
              sampleName={previewSample}
              onSelectSample={setPreviewSample}
              lang={lang}
            />
          </div>
        </section>

        <section
          aria-label="Summary metrics"
          className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white"
        >
          <div className="grid grid-cols-2 divide-x divide-y divide-[#E5E7EB] md:grid-cols-4 md:divide-y-0">
            <div className="px-6 py-4">
              <div className="text-xs text-[#6B7280]">{t.metricTotal}</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
                {status?.totalRenamed ?? 0}
              </div>
            </div>
            <div className="px-6 py-4">
              <div className="text-xs text-[#6B7280]">{t.metricTelegram}</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
                {status?.telegramRenamed ?? 0}
              </div>
            </div>
            <div className="px-6 py-4">
              <div className="text-xs text-[#6B7280]">{t.metricWeb}</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
                {status?.webRenamed ?? 0}
              </div>
            </div>
            <div className="px-6 py-4">
              <div className="text-xs text-[#6B7280]">{t.metricMaxSize}</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-[#111827] tabular-nums">
                20 MB
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E5E7EB] bg-[#F9FAFB] px-6 py-2.5">
            {resetDone ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D]">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {t.resetDone}
              </span>
            ) : null}

            {confirmingReset ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={() => void handleResetData()}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#B91C1C] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#991B1B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C] disabled:opacity-60"
                >
                  {isResetting ? t.resettingData : t.confirmReset}
                </button>
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={() => setConfirmingReset(false)}
                  className="shrink-0 whitespace-nowrap rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-medium text-[#374151] transition-colors hover:bg-[#F3F4F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7]"
                >
                  {t.cancelReset}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={
                  !status ||
                  (status.totalRenamed === 0 &&
                    status.telegramRenamed === 0 &&
                    status.webRenamed === 0 &&
                    status.recentActivity.length === 0)
                }
                onClick={() => {
                  setResetDone(false);
                  setConfirmingReset(true);
                }}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-medium text-[#374151] transition-colors hover:border-[#FCA5A5] hover:bg-[#FEF2F2] hover:text-[#B91C1C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-[#D1D5DB] disabled:hover:bg-white disabled:hover:text-[#374151]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                {t.resetData}
              </button>
            )}
          </div>
        </section>

        <RenameWorkbench
          draftConfig={draftConfig}
          isDirty={isDirty}
          isSaving={isSaving}
          saveFeedback={saveFeedback}
          onChangeConfig={(next) => {
            setDraftConfig(next);
            setSaveFeedback('idle');
          }}
          onSaveConfig={handleSaveConfig}
          onRenameComplete={fetchStatus}
          lang={lang}
          fileInputRef={fileInputRef}
        />

        <ActivityTable
          entries={status?.recentActivity ?? []}
          onClear={handleClearActivity}
          onUploadClick={handleUploadTrigger}
          lang={lang}
        />

        <CommandsGuide lang={lang} />
      </main>

      <footer className="border-t border-[#E5E7EB] bg-white py-6">
        <div className="mx-auto max-w-[1200px] px-4 text-center text-xs text-[#6B7280] sm:px-6 lg:px-8">
          {t.footerNote}
        </div>
      </footer>
    </div>
  );
}
