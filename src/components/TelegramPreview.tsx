import { ArrowDownToLine, CheckCheck, FileText, Send } from 'lucide-react';
import { formatEfaydaFilename, RenameConfig } from '../shared/filename';
import { UI_COPY, UiLang } from '../i18n';

interface TelegramPreviewProps {
  config: RenameConfig;
  botUsername: string | null;
  botFirstName: string | null;
  sampleName: string;
  onSelectSample: (name: string) => void;
  lang: UiLang;
}

const PREVIEW_SAMPLES = [
  'wudu lakew weldie.pdf',
  'yared nigusse teshome.pdf',
  'Adina Wasie Siyum.pdf',
];

export function TelegramPreview({
  config,
  botUsername,
  botFirstName,
  sampleName,
  onSelectSample,
  lang,
}: TelegramPreviewProps) {
  const t = UI_COPY[lang];
  const renamed = formatEfaydaFilename(sampleName, config);
  const displayName = botFirstName || 'eFayda PDF Renamer';
  const handle = botUsername ? `@${botUsername}` : 'bot';

  const confirmText =
    config.replyLanguage === 'am'
      ? '✅ PDF በተሳካ ሁኔታ ተልኳል!'
      : config.replyLanguage === 'bilingual'
        ? '✅ PDF sent successfully!\n✅ PDF በተሳካ ሁኔታ ተልኳል!'
        : '✅ PDF sent successfully!';

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] bg-[#F9FAFB] px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0B69C7] text-sm font-semibold text-white">
            eF
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-[#111827]">{displayName}</div>
            <div className="truncate text-xs text-[#6B7280]">{handle}</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-[#6B7280]">
          <span className="hidden sm:inline">{t.switchPreviewFile}</span>
          <select
            aria-label="Preview sample filename"
            value={sampleName}
            onChange={(e) => onSelectSample(e.target.value)}
            className="max-w-[160px] rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-xs text-[#111827] outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7]"
          >
            {PREVIEW_SAMPLES.map((s) => (
              <option key={s} value={s}>
                {s.replace(/\.pdf$/i, '')}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-4 bg-[#EEF3F8] p-4">
        <div className="flex flex-col gap-2.5">
          <div className="ml-auto max-w-[90%] rounded-xl rounded-tr-sm border border-[#D4E4F7] bg-[#DCEBFC] px-3.5 py-2.5 text-[#111827]">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0B69C7] text-white">
                <FileText className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="truncate font-mono text-xs font-medium text-[#0F172A]">
                  {sampleName}
                </div>
                <div className="text-[11px] text-[#475569] tabular-nums">1.8 MB PDF</div>
              </div>
            </div>
            <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-[#475569] tabular-nums">
              <span>10:09 AM</span>
              <CheckCheck className="h-3.5 w-3.5 text-[#0B69C7]" aria-hidden="true" />
            </div>
          </div>

          <div className="mr-auto max-w-[92%] rounded-xl rounded-tl-sm border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-[#111827]">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0B69C7]/12 text-[#0B69C7]">
                <ArrowDownToLine className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="break-all font-mono text-xs font-semibold text-[#111827]">
                  {renamed}
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-4 text-[11px] text-[#6B7280] tabular-nums">
                  <span>1.8 MB PDF</span>
                  <span>10:09 AM</span>
                </div>
              </div>
            </div>
          </div>

          <div className="mr-auto max-w-[92%] rounded-xl rounded-tl-sm border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs text-[#111827]">
            <div className="whitespace-pre-line font-medium">{confirmText}</div>
            <div className="mt-0.5 text-right text-[10px] text-[#6B7280] tabular-nums">
              10:09 AM
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#6B7280]">
          <span className="truncate">{t.previewInputHint}</span>
          <Send className="h-3.5 w-3.5 shrink-0 text-[#0B69C7]" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
