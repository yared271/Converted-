import { useMemo, useState } from 'react';
import { Check, Copy, Search, Trash2 } from 'lucide-react';
import { ActivityEntry, formatBytes, formatDuration } from '../shared/filename';
import { UI_COPY, UiLang } from '../i18n';

interface ActivityTableProps {
  entries: ActivityEntry[];
  onClear: () => Promise<void>;
  onUploadClick: () => void;
  lang: UiLang;
}

type SourceFilter = 'all' | 'telegram' | 'web';

export function ActivityTable({
  entries,
  onClear,
  onUploadClick,
  lang,
}: ActivityTableProps) {
  const t = UI_COPY[lang];
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((item) => {
      if (sourceFilter !== 'all' && item.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        item.originalName.toLowerCase().includes(q) ||
        item.renamedName.toLowerCase().includes(q) ||
        item.chatLabel.toLowerCase().includes(q)
      );
    });
  }, [entries, query, sourceFilter]);

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore clipboard denials
    }
  };

  return (
    <section id="activity" className="rounded-xl border border-[#E5E7EB] bg-white p-6">
      <div className="flex flex-col justify-between gap-4 border-b border-[#F1F5F9] pb-4 md:flex-row md:items-center">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#111827]">
            {t.activityTitle}
          </h2>
          <p className="mt-1 text-sm text-[#6B7280]">{t.activitySubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-56 rounded-lg border border-[#D1D5DB] bg-white py-1.5 pl-8 pr-3 text-xs text-[#111827] placeholder:text-[#9CA3AF] outline-none focus:border-[#0B69C7] focus-visible:ring-2 focus-visible:ring-[#0B69C7]/20"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[#F3F4F6] p-1">
            {(
              [
                { id: 'all', label: t.filterAll },
                { id: 'telegram', label: t.filterTelegram },
                { id: 'web', label: t.filterWeb },
              ] as Array<{ id: SourceFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSourceFilter(tab.id)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7] ${
                  sourceFilter === tab.id
                    ? 'bg-white text-[#111827] shadow-sm'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {entries.length > 0 ? (
            <button
              type="button"
              onClick={() => void onClear()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-xs font-medium text-[#4B5563] transition-colors hover:bg-[#F9FAFB] hover:text-[#B91C1C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t.clearLog}
            </button>
          ) : null}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-sm font-medium text-[#111827]">{t.emptyTitle}</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#6B7280]">{t.emptyBody}</p>
          <button
            type="button"
            onClick={onUploadClick}
            className="mt-4 whitespace-nowrap rounded-lg border border-[#D1D5DB] bg-white px-4 py-2 text-xs font-medium text-[#111827] transition-colors hover:bg-[#F9FAFB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7]"
          >
            {t.browseBtn}
          </button>
        </div>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E5E7EB] text-[#6B7280]">
                <th className="py-2.5 pr-4 font-medium">{t.colTime}</th>
                <th className="py-2.5 pr-4 font-medium">{t.colSource}</th>
                <th className="py-2.5 pr-4 font-medium">{t.colOriginal}</th>
                <th className="py-2.5 pr-4 font-medium">{t.colRenamed}</th>
                <th className="py-2.5 pr-4 text-right font-medium">{t.colSize}</th>
                <th className="py-2.5 pr-4 text-right font-medium">{t.colDuration}</th>
                <th className="py-2.5 text-right font-medium">{t.colAction}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {filtered.map((item) => {
                const timeText = new Date(item.timestamp).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                return (
                  <tr key={item.id} className="transition-colors hover:bg-[#F9FAFB]">
                    <td className="whitespace-nowrap py-3 pr-4 text-[#6B7280] tabular-nums">
                      {timeText}
                    </td>
                    <td className="whitespace-nowrap py-3 pr-4 text-[#374151]">
                      {item.source === 'telegram' ? `Telegram · ${item.chatLabel}` : 'Web'}
                    </td>
                    <td className="max-w-[200px] truncate py-3 pr-4 font-mono text-[#4B5563]">
                      {item.originalName}
                    </td>
                    <td className="max-w-[240px] truncate py-3 pr-4 font-mono font-medium text-[#0B69C7]">
                      {item.renamedName}
                    </td>
                    <td className="whitespace-nowrap py-3 pr-4 text-right text-[#4B5563] tabular-nums">
                      {formatBytes(item.sizeBytes)}
                    </td>
                    <td className="whitespace-nowrap py-3 pr-4 text-right text-[#4B5563] tabular-nums">
                      {formatDuration(item.durationMs)}
                    </td>
                    <td className="whitespace-nowrap py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleCopy(item.id, item.renamedName)}
                        aria-label={`${t.copyName}: ${item.renamedName}`}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-[#374151] transition-colors hover:bg-[#EEF2F6] hover:text-[#0B69C7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B69C7]"
                      >
                        {copiedId === item.id ? (
                          <Check className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
