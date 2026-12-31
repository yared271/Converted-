export type SeparatorStyle = 'space' | 'underscore' | 'hyphen';
export type CaseMode = 'preserve' | 'lower';
export type ReplyLanguage = 'bilingual' | 'am' | 'en';

export interface RenameConfig {
  prefix: string;
  separator: SeparatorStyle;
  caseMode: CaseMode;
  stripExistingPrefix: boolean;
  replaceInnerSpaces: boolean;
  replyLanguage: ReplyLanguage;
}

export interface ActivityEntry {
  id: string;
  timestamp: string;
  source: 'telegram' | 'web';
  chatLabel: string;
  originalName: string;
  renamedName: string;
  sizeBytes: number;
  durationMs: number;
  formatSummary: string;
  usedCaptionOverride: boolean;
}

export interface BotStatusPayload {
  tokenConfigured: boolean;
  mode: 'polling' | 'webhook' | 'unconfigured';
  running: boolean;
  connected: boolean;
  botUsername: string | null;
  botFirstName: string | null;
  lastError: string | null;
  startedAt: string | null;
  totalRenamed: number;
  telegramRenamed: number;
  webRenamed: number;
  config: RenameConfig;
  recentActivity: ActivityEntry[];
}

export const DEFAULT_RENAME_CONFIG: RenameConfig = {
  prefix: 'efayda',
  separator: 'underscore',
  caseMode: 'preserve',
  stripExistingPrefix: true,
  replaceInnerSpaces: false,
  replyLanguage: 'en',
};

export const MAX_PDF_BYTES = 20 * 1024 * 1024;
const MAX_BASENAME_LENGTH = 140;

export function getSeparatorChar(separator: SeparatorStyle): string {
  switch (separator) {
    case 'underscore':
      return '_';
    case 'hyphen':
      return '-';
    case 'space':
    default:
      return ' ';
  }
}

export function sanitizeRawPrefix(value: string): string {
  const cleaned = value
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>:"/\\|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 32) || 'efayda';
}

export function sanitizeBaseText(rawInput: string): string {
  const lastSegment = rawInput.split(/[\\/]/).pop() ?? rawInput;
  const withoutControls = lastSegment
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/\.\.+/g, '.')
    .trim();

  const withoutPdfExt = withoutControls.replace(/(\.pdf)+$/i, '').trim();
  const collapsed = withoutPdfExt.replace(/^[.\s_-]+|[.\s_-]+$/g, '').replace(/\s+/g, ' ');
  return collapsed;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function formatEfaydaFilename(rawName: string, config: RenameConfig): string {
  const safePrefixRaw = sanitizeRawPrefix(config.prefix);
  const sep = getSeparatorChar(config.separator);

  let base = sanitizeBaseText(rawName);
  if (!base) {
    base = 'document';
  }

  if (config.stripExistingPrefix && safePrefixRaw.length > 0) {
    const prefixRegex = new RegExp(`^${escapeRegExp(safePrefixRaw)}(?:[\\s_-]+|$)`, 'i');
    while (prefixRegex.test(base)) {
      const stripped = base.replace(prefixRegex, '').trim();
      if (!stripped) {
        break;
      }
      base = stripped;
    }
  }

  // Strip trailing numeric IDs appended by bots such as @pdf_downloader_fayda_bot (e.g. Name-405341598635)
  const withoutTrailingId = base.replace(/(?:[\s_-]+\d{6,})+(?:\s*\(\d+\))?$/, '').trim();
  if (withoutTrailingId && /[a-zA-Z\u1200-\u137F]/.test(withoutTrailingId)) {
    base = withoutTrailingId;
  }

  if (config.replaceInnerSpaces && (config.separator === 'underscore' || config.separator === 'hyphen')) {
    const innerPattern = config.separator === 'underscore' ? /[\s_-]+/g : /[\s_-]+/g;
    base = base.replace(innerPattern, sep).replace(new RegExp(`^${escapeRegExp(sep)}+|${escapeRegExp(sep)}+$`, 'g'), '');
  } else {
    base = base.replace(/\s+/g, ' ').trim();
  }

  if (!base) {
    base = 'document';
  }

  let finalPrefix = safePrefixRaw;
  if (config.caseMode === 'lower') {
    finalPrefix = finalPrefix.toLowerCase();
    base = base.toLowerCase();
  }

  const maxBaseAllowed = Math.max(24, MAX_BASENAME_LENGTH - finalPrefix.length - sep.length);
  const truncatedBase = base.length > maxBaseAllowed ? base.slice(0, maxBaseAllowed).trim() : base;

  const alreadyExactPrefix =
    config.stripExistingPrefix &&
    truncatedBase.toLowerCase() === finalPrefix.toLowerCase();

  const stem = alreadyExactPrefix ? truncatedBase : `${finalPrefix}${sep}${truncatedBase}`;
  return `${stem}.pdf`;
}

export function buildFormatSummary(config: RenameConfig): string {
  const prefix = config.caseMode === 'lower' ? config.prefix.toLowerCase() : config.prefix;
  if (config.separator === 'underscore' && config.replaceInnerSpaces) {
    return `${prefix}_snake_case.pdf`;
  }
  if (config.separator === 'hyphen' && config.replaceInnerSpaces) {
    return `${prefix}-kebab-case.pdf`;
  }
  const sep = getSeparatorChar(config.separator);
  return `${prefix}${sep}name.pdf`;
}

export function buildSafeAsciiFilename(unicodeName: string): string {
  const withoutExt = unicodeName.replace(/\.pdf$/i, '');
  const ascii = withoutExt
    .normalize('NFKD')
    .replace(/[^\x20-\x7E]/g, '_')
    .replace(/["\\/:*?<>|;]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/_+/g, '_')
    .trim();
  return `${ascii || 'efayda_document'}.pdf`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0s';
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  return `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)}s`;
}

export function validateConfigUpdate(input: unknown): RenameConfig | null {
  if (!input || typeof input !== 'object') return null;
  const candidate = input as Record<string, unknown>;

  const prefix = typeof candidate.prefix === 'string' ? sanitizeRawPrefix(candidate.prefix) : 'efayda';
  const separator: SeparatorStyle =
    candidate.separator === 'space' || candidate.separator === 'underscore' || candidate.separator === 'hyphen'
      ? candidate.separator
      : 'space';
  const caseMode: CaseMode =
    candidate.caseMode === 'preserve' || candidate.caseMode === 'lower' ? candidate.caseMode : 'preserve';
  const stripExistingPrefix =
    typeof candidate.stripExistingPrefix === 'boolean' ? candidate.stripExistingPrefix : true;
  const replaceInnerSpaces =
    typeof candidate.replaceInnerSpaces === 'boolean' ? candidate.replaceInnerSpaces : false;
  const replyLanguage: ReplyLanguage =
    candidate.replyLanguage === 'bilingual' || candidate.replyLanguage === 'am' || candidate.replyLanguage === 'en'
      ? candidate.replyLanguage
      : 'bilingual';

  return {
    prefix,
    separator,
    caseMode,
    stripExistingPrefix,
    replaceInnerSpaces,
    replyLanguage,
  };
}
