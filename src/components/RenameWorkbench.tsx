import { useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { Check, Copy, FileUp, Loader2 } from 'lucide-react';
import {
  CaseMode,
  formatEfaydaFilename,
  MAX_PDF_BYTES,
  RenameConfig,
  ReplyLanguage,
  SeparatorStyle,
} from '../shared/filename';
import { UI_COPY, UiLang } from '../i18n';

interface RenameWorkbenchProps {
  draftConfig: RenameConfig;
  isDirty: boolean;
  isSaving: boolean;
  saveFeedback: 'idle' | 'saved' | 'error';
  onChangeConfig: (next: RenameConfig) => void;
  onSaveConfig: () => Promise<void>;
  onRenameComplete: () => Promise<void>;
  lang: UiLang;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
}

const SAMPLE_FILENAMES = [
  'yared nigusse teshome.pdf',
  'Adina Wasie Siyum.pdf',
  'efayda yared nigusse teshome.pdf',
];

export function RenameWorkbench({
  draftConfig,
  isDirty,
  isSaving,
  saveFeedback,
  onChangeConfig,
  onSaveConfig,
  onRenameComplete,
  lang,
  fileInputRef,
}: RenameWorkbenchProps) {
  const t = UI_COPY[lang];
  const [sampleInput, setSampleInput] = useState('yared nigusse teshome.pdf');
  const [overrideName, setOverrideName] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    original: string;
    renamed: string;
    sizeBytes: number;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const localRef = useRef<HTMLInputElement | null>(null);
  const activeInputRef = fileInputRef || localRef;

  const previewBase = overrideName.trim() || sampleInput;
  const previewOutput = formatEfaydaFilename(previewBase, draftConfig);

  const isSpacePreset =
    draftConfig.separator === 'space' &&
    draftConfig.caseMode === 'preserve' &&
    !draftConfig.replaceInnerSpaces;
  const isSnakePreset =
    draftConfig.separator === 'underscore' &&
    draftConfig.caseMode === 'lower' &&
    draftConfig.replaceInnerSpaces;

  const handleCopy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard may be restricted in some browser contexts
    }
  };

  const processPdfFile = async (file: File) => {
    setUploadError(null);
    setLastResult(null);

    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setUploadError(
        lang === 'am'
          ? 'እባክዎ ትክክለኛ የPDF ፋይል (.pdf) ብቻ ይምረጡ።'
          : 'Please choose a valid PDF document (.pdf).'
      );
      return;
    }

    if (file.size > MAX_PDF_BYTES) {
      setUploadError(
        lang === 'am'
          ? 'ፋይሉ ከ20 MB ይበልጣል። እባክዎ ትንሽ ፋይል ይምረጡ።'
          : 'This file exceeds the 20 MB limit. Please choose a smaller PDF.'
      );
      return;
    }

    setIsProcessing(true);
    try {
      const buffer = await file.arrayBuffer();
      const response = await fetch('/api/rename', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/pdf',
          'X-Original-Filename': encodeURIComponent(file.name),
          'X-Override-Name': encodeURIComponent(overrideName.trim()),
        },
        body: buffer,
      });

      if (!response.ok) {
        let message = 'Unable to rename PDF file.';
        try {
          const data = (await response.json()) as { error?: string };
          if (data.error) message = data.error;
        } catch {
          // Use default message
        }
        setUploadError(message);
        return;
      }

      const renamedHeader = response.headers.get('X-Renamed-Filename');
      const fallbackName = formatEfaydaFilename(overrideName.trim() || file.name, draftConfig);
      const renamedName = renamedHeader ? decodeURIComponent(renamedHeader) : fallbackName;

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = renamedName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      setLastResult({
        original: file.name,
        renamed: renamedName,
        sizeBytes: blob.size,
      });
      await onRenameComplete();
    } catch {
      setUploadError(
        lang === 'am'
          ? 'ከሰርቨሩ ጋር መገናኘት አልተቻለም። እባክዎ እንደገና ይሞክሩ።'
          : 'Could not reach the server. Please try again.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processPdfFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processPdfFile(file);
    }
  };

  return (
    <section id="rename-tool" className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="rounded-xl border border-[#E5E7EB] bg-white p-6 lg:col-span-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#F1F5F9] pb-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-[#111827]">{t.rulesTitle}</h2>
            <p className="mt-1 text-sm text-[#6B7280]">{t.rulesSubtitle}</p>
          </div>
          <button
            type="button"
            disabled={isSaving || !isDirty}
            onClick={() => void onSaveConfig()}
            className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#0B69C7] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0956A3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-[#CBD5E1] disabled:text-[#475569]"
          >
            {isSaving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {t.savingRules}
              </>
            ) : saveFeedback === 'saved' && !isDirty ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                {t.savedRules}
              </>
            ) : (
              t.saveRules
            )}
          </button>
        </div>

        <div className="mt-5 space-y-5">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                onChangeConfig({
                  ...draftConfig,
                  separator: 'space',
                  caseMode: 'preserve',
                  replaceInnerSpaces: false,
                })
              }
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7] ${
                isSpacePreset
                  ? 'bg-[#0B69C7]/10 text-[#0B69C7] ring-1 ring-[#0B69C7]/30'
                  : 'bg-[#F3F4F6] text-[#374151] hover:bg-[#E5E7EB]'
              }`}
            >
              {t.presetSpace}
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeConfig({
                  ...draftConfig,
                  separator: 'underscore',
                  caseMode: 'lower',
                  replaceInnerSpaces: true,
                })
              }
              className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7] ${
                isSnakePreset
                  ? 'bg-[#0B69C7]/10 text-[#0B69C7] ring-1 ring-[#0B69C7]/30'
                  : 'bg-[#F3F4F6] text-[#374151] hover:bg-[#E5E7EB]'
              }`}
            >
              {t.presetSnake}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-medium text-[#374151]">{t.prefixLabel}</span>
              <input
                type="text"
                maxLength={32}
                value={draftConfig.prefix}
                onChange={(e) => onChangeConfig({ ...draftConfig, prefix: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 font-mono text-sm text-[#111827] outline-none transition-colors focus:border-[#0B69C7] focus-visible:ring-2 focus-visible:ring-[#0B69C7]/20"
              />
            </label>

            <div>
              <span className="text-xs font-medium text-[#374151]">{t.separatorLabel}</span>
              <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-[#F3F4F6] p-1">
                {(
                  [
                    { id: 'space', label: t.sepSpace },
                    { id: 'underscore', label: '_' },
                    { id: 'hyphen', label: '-' },
                  ] as Array<{ id: SeparatorStyle; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChangeConfig({ ...draftConfig, separator: item.id })}
                    className={`whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7] ${
                      draftConfig.separator === item.id
                        ? 'bg-white text-[#111827] shadow-sm'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <span className="text-xs font-medium text-[#374151]">{t.caseLabel}</span>
              <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-[#F3F4F6] p-1">
                {(
                  [
                    { id: 'preserve', label: t.casePreserve },
                    { id: 'lower', label: t.caseLower },
                  ] as Array<{ id: CaseMode; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChangeConfig({ ...draftConfig, caseMode: item.id })}
                    className={`whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7] ${
                      draftConfig.caseMode === item.id
                        ? 'bg-white text-[#111827] shadow-sm'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="text-xs font-medium text-[#374151]">{t.replyLangLabel}</span>
              <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-[#F3F4F6] p-1">
                {(
                  [
                    { id: 'bilingual', label: t.langBilingual },
                    { id: 'am', label: t.langAm },
                    { id: 'en', label: t.langEn },
                  ] as Array<{ id: ReplyLanguage; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChangeConfig({ ...draftConfig, replyLanguage: item.id })}
                    className={`whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7] ${
                      draftConfig.replyLanguage === item.id
                        ? 'bg-white text-[#111827] shadow-sm'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-3 border-t border-[#F1F5F9] pt-4">
            <label className="flex cursor-pointer items-center gap-3 text-sm text-[#374151]">
              <input
                type="checkbox"
                checked={draftConfig.stripExistingPrefix}
                onChange={(e) =>
                  onChangeConfig({ ...draftConfig, stripExistingPrefix: e.target.checked })
                }
                className="h-4 w-4 rounded border-[#D1D5DB] text-[#0B69C7] focus:ring-[#0B69C7]"
              />
              <span>{t.stripPrefixLabel}</span>
            </label>

            <label className="flex cursor-pointer items-center gap-3 text-sm text-[#374151]">
              <input
                type="checkbox"
                disabled={draftConfig.separator === 'space'}
                checked={draftConfig.separator !== 'space' && draftConfig.replaceInnerSpaces}
                onChange={(e) =>
                  onChangeConfig({ ...draftConfig, replaceInnerSpaces: e.target.checked })
                }
                className="h-4 w-4 rounded border-[#D1D5DB] text-[#0B69C7] focus:ring-[#0B69C7] disabled:opacity-40"
              />
              <span className={draftConfig.separator === 'space' ? 'text-[#9CA3AF]' : ''}>
                {t.replaceSpacesLabel}
              </span>
            </label>
          </div>

          {saveFeedback === 'error' ? (
            <p className="text-xs font-medium text-[#B91C1C]">
              {lang === 'am'
                ? 'ህጎቹን ማስቀመጥ አልተቻለም። እባክዎ እንደገና ይሞክሩ።'
                : 'Could not save naming rules. Please try again.'}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col justify-between rounded-xl border border-[#E5E7EB] bg-white p-6 lg:col-span-6">
        <div>
          <div className="border-b border-[#F1F5F9] pb-4">
            <h2 className="text-lg font-semibold tracking-tight text-[#111827]">{t.testerTitle}</h2>
            <p className="mt-1 text-sm text-[#6B7280]">{t.testerSubtitle}</p>
          </div>

          <div className="mt-5 space-y-4">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="sample-input" className="text-xs font-medium text-[#374151]">
                  {t.sampleNamesLabel}
                </label>
                <div className="flex flex-wrap gap-2">
                  {SAMPLE_FILENAMES.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setSampleInput(name)}
                      className="whitespace-nowrap text-xs font-medium text-[#0B69C7] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7]"
                    >
                      {name.split(' ')[0]}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="sample-input"
                type="text"
                value={sampleInput}
                onChange={(e) => setSampleInput(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 font-mono text-sm text-[#111827] outline-none focus:border-[#0B69C7] focus-visible:ring-2 focus-visible:ring-[#0B69C7]/20"
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg bg-[#F8FAFC] px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[#6B7280]">{t.previewOutput}</div>
                <div className="break-all font-mono text-sm font-semibold text-[#0B69C7]">
                  {previewOutput}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy(previewOutput, 'preview')}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#374151] transition-colors hover:bg-[#F9FAFB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7]"
              >
                {copiedKey === 'preview' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                    {t.copied}
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    {t.copyName}
                  </>
                )}
              </button>
            </div>

            <label className="block">
              <span className="text-xs font-medium text-[#374151]">{t.overrideLabel}</span>
              <input
                type="text"
                value={overrideName}
                onChange={(e) => setOverrideName(e.target.value)}
                placeholder={t.overridePlaceholder}
                className="mt-1.5 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#111827] placeholder:text-[#9CA3AF] outline-none focus:border-[#0B69C7] focus-visible:ring-2 focus-visible:ring-[#0B69C7]/20"
              />
            </label>
          </div>
        </div>

        <div className="mt-5">
          <input
            ref={activeInputRef}
            type="file"
            accept=".pdf,application/pdf"
            onChange={handleFileChange}
            className="sr-only"
          />
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-7 text-center transition-colors ${
              isDragging
                ? 'border-[#0B69C7] bg-[#0B69C7]/5'
                : 'border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#94A3B8]'
            }`}
          >
            <FileUp className="h-6 w-6 text-[#0B69C7]" aria-hidden="true" />
            <p className="mt-2.5 text-sm font-medium text-[#111827]">{t.dropTitle}</p>
            <p className="mt-1 text-xs text-[#6B7280]">{t.dropMeta}</p>
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => activeInputRef.current?.click()}
              className="mt-4 inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#0B69C7] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#0956A3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7] focus-visible:ring-offset-2 disabled:opacity-60"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {t.processing}
                </>
              ) : (
                t.browseBtn
              )}
            </button>
          </div>

          {uploadError ? (
            <p className="mt-3 text-xs font-medium text-[#B91C1C]" role="alert">
              {uploadError}
            </p>
          ) : null}

          {lastResult ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#15803D]">
              <span className="font-medium">
                {t.renameSuccess}:{' '}
                <span className="break-all font-mono text-[#111827]">{lastResult.renamed}</span>
              </span>
              <button
                type="button"
                onClick={() => void handleCopy(lastResult.renamed, 'last')}
                className="whitespace-nowrap font-medium text-[#0B69C7] hover:underline"
              >
                {copiedKey === 'last' ? t.copied : t.copyName}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
