import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildFormatSummary,
  buildSafeAsciiFilename,
  DEFAULT_RENAME_CONFIG,
  formatEfaydaFilename,
  MAX_PDF_BYTES,
  sanitizeRawPrefix,
  validateConfigUpdate,
} from './src/shared/filename.ts';
import type {
  ActivityEntry,
  BotStatusPayload,
  RenameConfig,
} from './src/shared/filename.ts';

dns.setDefaultResultOrder('ipv4first');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function readEnvTrimmed(key: string): string {
  const raw = (process.env[key] || '').trim();
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    return raw.slice(1, -1).trim();
  }
  return raw;
}

const PORT = Number(process.env.PORT || 3000);
const TELEGRAM_TOKEN = readEnvTrimmed('TELEGRAM_BOT_TOKEN');
const TELEGRAM_WEBHOOK_SECRET = readEnvTrimmed('TELEGRAM_WEBHOOK_SECRET');
const TELEGRAM_MODE_ENV = readEnvTrimmed('TELEGRAM_MODE').toLowerCase() || 'polling';
const PUBLIC_APP_URL = (readEnvTrimmed('RENDER_EXTERNAL_URL') || readEnvTrimmed('APP_URL')).replace(/\/+$/, '');
const IS_DEV_RUNTIME =
  process.env.npm_lifecycle_event === 'dev' ||
  process.env.NODE_ENV === 'development' ||
  process.env.DISABLE_HMR === 'true';
const TELEGRAM_PAUSED_IN_DEV =
  IS_DEV_RUNTIME && readEnvTrimmed('ENABLE_TELEGRAM_IN_DEV').toLowerCase() !== 'true';
const MAX_ACTIVITY_ENTRIES = 100;
const PDF_MAGIC_HEADER = Buffer.from('%PDF-');
const FILE_PATH_CACHE_TTL_MS = 45 * 60 * 1000;
const filePathCache = new Map<string, { filePath: string; expiresAt: number }>();

interface TelegramUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  username?: string;
}

interface TelegramChat {
  id: number;
  type: string;
  title?: string;
  username?: string;
  first_name?: string;
}

interface TelegramDocument {
  file_id: string;
  file_unique_id?: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
}

interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: TelegramChat;
  text?: string;
  caption?: string;
  document?: TelegramDocument;
  forward_origin?: Record<string, unknown>;
  forward_from?: TelegramUser;
  forward_from_chat?: TelegramChat;
  forward_sender_name?: string;
}

interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
}

interface BotState {
  config: RenameConfig;
  recentActivity: ActivityEntry[];
  totalRenamed: number;
  telegramRenamed: number;
  webRenamed: number;
  connected: boolean;
  running: boolean;
  mode: 'polling' | 'webhook' | 'unconfigured';
  botUsername: string | null;
  botFirstName: string | null;
  lastError: string | null;
  startedAt: string | null;
  offset: number;
  stopRequested: boolean;
  lastPollAt: number;
}

const state: BotState = {
  config: { ...DEFAULT_RENAME_CONFIG },
  recentActivity: [],
  totalRenamed: 0,
  telegramRenamed: 0,
  webRenamed: 0,
  connected: false,
  running: false,
  mode: !TELEGRAM_TOKEN
    ? 'unconfigured'
    : TELEGRAM_MODE_ENV === 'webhook'
      ? 'webhook'
      : 'polling',
  botUsername: null,
  botFirstName: null,
  lastError: null,
  startedAt: null,
  offset: 0,
  stopRequested: false,
  lastPollAt: 0,
};

let pollingGeneration = 0;
let activePdfTransfers = 0;
const processedUpdateIds = new Set<number>();

function recordActivity(entry: Omit<ActivityEntry, 'id' | 'timestamp'>): ActivityEntry {
  const fullEntry: ActivityEntry = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    ...entry,
  };
  state.recentActivity.unshift(fullEntry);
  if (state.recentActivity.length > MAX_ACTIVITY_ENTRIES) {
    state.recentActivity.length = MAX_ACTIVITY_ENTRIES;
  }
  state.totalRenamed += 1;
  if (entry.source === 'telegram') {
    state.telegramRenamed += 1;
  } else {
    state.webRenamed += 1;
  }
  return fullEntry;
}

function isPdfBuffer(buffer: Buffer): boolean {
  if (buffer.length < 5) return false;
  return buffer.subarray(0, 5).equals(PDF_MAGIC_HEADER);
}

function isPdfArrayBuffer(data: ArrayBuffer): boolean {
  if (data.byteLength < 5) return false;
  const maxScan = Math.min(data.byteLength, 1024);
  const view = new Uint8Array(data, 0, maxScan);
  for (let i = 0; i <= maxScan - 5; i += 1) {
    if (
      view[i] === 0x25 &&
      view[i + 1] === 0x50 &&
      view[i + 2] === 0x44 &&
      view[i + 3] === 0x46 &&
      view[i + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

function buildStatusPayload(): BotStatusPayload {
  return {
    tokenConfigured: Boolean(TELEGRAM_TOKEN),
    mode: state.mode,
    running: state.running,
    connected: state.connected,
    botUsername: state.botUsername,
    botFirstName: state.botFirstName,
    lastError: state.lastError,
    startedAt: state.startedAt,
    totalRenamed: state.totalRenamed,
    telegramRenamed: state.telegramRenamed,
    webRenamed: state.webRenamed,
    config: { ...state.config },
    recentActivity: [...state.recentActivity],
  };
}

function telegramApiUrl(method: string): string {
  return `https://api.telegram.org/bot${TELEGRAM_TOKEN}/${method}`;
}

function telegramFileUrl(filePath: string): string {
  const safePath = filePath.replace(/^\/+/, '');
  return `https://api.telegram.org/file/bot${TELEGRAM_TOKEN}/${safePath}`;
}

async function withRetry<T>(label: string, fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i + 1 < attempts) {
        console.warn(`[eFayda Bot] Retrying ${label} after transient error:`, err instanceof Error ? err.message : err);
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }
  throw lastErr;
}

async function callTelegram<T>(
  method: string,
  body?: Record<string, unknown>,
  signal?: AbortSignal,
  timeoutMs = 25000
): Promise<TelegramApiResponse<T>> {
  const response = await fetch(telegramApiUrl(method), {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: signal ?? AbortSignal.timeout(timeoutMs),
  });
  const data = (await response.json()) as TelegramApiResponse<T>;
  return data;
}

function safeAnswerCallback(callbackQueryId: string, text?: string): void {
  void callTelegram(
    'answerCallbackQuery',
    {
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {}),
    },
    undefined,
    10000
  ).catch((err) => {
    console.warn('[eFayda Bot] callback ack skipped:', err instanceof Error ? err.message : err);
  });
}

function localizedText(am: string, en: string): string {
  if (state.config.replyLanguage === 'am') return am;
  if (state.config.replyLanguage === 'en') return en;
  return `${en}\n${am}`;
}

function buildFormatKeyboard() {
  const isSpace =
    state.config.separator === 'space' &&
    state.config.caseMode === 'preserve' &&
    !state.config.replaceInnerSpaces;
  const isSnake =
    state.config.separator === 'underscore' &&
    state.config.caseMode === 'lower' &&
    state.config.replaceInnerSpaces;
  const isUnderscoreKeep =
    state.config.separator === 'underscore' &&
    state.config.caseMode === 'preserve' &&
    !state.config.replaceInnerSpaces;

  return {
    inline_keyboard: [
      [
        {
          text: `${isSpace ? '✓ ' : ''}${state.config.prefix} Getawu Desie Reta.pdf`,
          callback_data: 'fmt:space',
        },
      ],
      [
        {
          text: `${isSnake ? '✓ ' : ''}${state.config.prefix.toLowerCase()}_getawu_desie_reta.pdf`,
          callback_data: 'fmt:snake',
        },
      ],
      [
        {
          text: `${isUnderscoreKeep ? '✓ ' : ''}${state.config.prefix}_Getawu Desie Reta.pdf`,
          callback_data: 'fmt:underscore_keep',
        },
      ],
      [
        {
          text: '📊 Stats · ስታቲስቲክስ',
          callback_data: 'cmd:stats',
        },
        {
          text: '❓ Help · እርዳታ',
          callback_data: 'cmd:help',
        },
      ],
    ],
  };
}

function formatWelcomeMessage(): string {
  const exampleInput = 'Getawu Desie Reta.pdf';
  const exampleOutput = formatEfaydaFilename(exampleInput, state.config);
  const am = [
    'እንኳን ወደ eFayda PDF Renamer Bot በደህና መጡ።',
    'ማንኛውንም PDF ፋይል ይላኩልኝ፤ ከስሙ በፊት ' + state.config.prefix + ' ጽፌ ወዲያውኑ እመልስልዎታለሁ።',
    '',
    `ምሳሌ: ${exampleInput}`,
    `ውጤት: ${exampleOutput}`,
    '',
    'ከፈለጉ PDF ሲልኩ ከታች (Caption) አዲስ ስም መጻፍ ይችላሉ።',
    'የአጻጻፍ ዘይቤ ለመቀየር /format ወይም ከታች ያሉትን ቁልፎች ይጠቀሙ።',
  ].join('\n');

  const en = [
    'Welcome to eFayda PDF Renamer Bot.',
    `Send me any PDF file and I will prepend "${state.config.prefix}" to its filename and send it right back.`,
    '',
    `Example: ${exampleInput}`,
    `Result: ${exampleOutput}`,
    '',
    'Tip: You can also attach a caption with a custom name when sending a PDF.',
    'Use /format or the buttons below to switch naming style.',
  ].join('\n');

  if (state.config.replyLanguage === 'am') return am;
  if (state.config.replyLanguage === 'en') return en;
  return `${en}\n\n${am}`;
}

function formatHelpMessage(): string {
  const exampleOutput = formatEfaydaFilename('Getawu Desie Reta.pdf', state.config);
  const en = [
    'How to use:',
    '1. Send or forward any PDF document.',
    `2. Receive it renamed as: ${exampleOutput}`,
    '3. Optional: Send a PDF with a caption to override the base name.',
    '',
    'Commands:',
    '/start - Welcome & quick buttons',
    '/format - Choose naming style (space or underscore)',
    '/prefix <text> - Change prefix (default: efayda)',
    '/stats - View renamed PDF count',
    '/help - Show this guide',
  ].join('\n');

  const am = [
    'አጠቃቀም:',
    '1. ማንኛውንም PDF ፋይል ይላኩ ወይም Forward ያድርጉ።',
    `2. ስሙ ተስተካክሎ ይመለስልዎታል: ${exampleOutput}`,
    '3. አማራጭ: PDF ሲልኩ Caption ላይ ስም ጽፈው መላክ ይችላሉ።',
    '',
    'ትዕዛዞች:',
    '/start - መጀመሪያ እና ምርጫ ቁልፎች',
    '/format - የአጻጻፍ ዘይቤ መቀየሪያ',
    '/prefix <ቃል> - ከፊት የሚጻፈውን ቃል መቀየሪያ',
    '/stats - የተቀየሩ PDF ብዛት',
    '/help - መመሪያ',
  ].join('\n');

  if (state.config.replyLanguage === 'am') return am;
  if (state.config.replyLanguage === 'en') return en;
  return `${en}\n\n${am}`;
}

function formatStatsMessage(): string {
  const example = formatEfaydaFilename('Adina Wasie Siyum.pdf', state.config);
  const en = [
    'Bot Statistics',
    `PDFs renamed: ${state.totalRenamed} (Telegram: ${state.telegramRenamed}, Web: ${state.webRenamed})`,
    `Active format: ${buildFormatSummary(state.config)}`,
    `Preview: Adina Wasie Siyum.pdf -> ${example}`,
  ].join('\n');

  const am = [
    'የቦቱ ስታቲስቲክስ',
    `የተቀየሩ PDF ፋይሎች: ${state.totalRenamed} (Telegram: ${state.telegramRenamed}, Web: ${state.webRenamed})`,
    `አሁን ያለው ዘይቤ: ${buildFormatSummary(state.config)}`,
    `ምሳሌ: Adina Wasie Siyum.pdf -> ${example}`,
  ].join('\n');

  if (state.config.replyLanguage === 'am') return am;
  if (state.config.replyLanguage === 'en') return en;
  return `${en}\n\n${am}`;
}

async function sendTextReply(
  chatId: number,
  text: string,
  replyToMessageId?: number,
  replyMarkup?: Record<string, unknown>
): Promise<void> {
  await callTelegram('sendMessage', {
    chat_id: chatId,
    text,
    ...(replyToMessageId ? { reply_to_message_id: replyToMessageId } : {}),
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

async function sendRenamedPdfToTelegram(
  chatId: number,
  data: ArrayBuffer,
  renamedName: string
): Promise<void> {
  const formData = new FormData();
  formData.append('chat_id', String(chatId));
  const pdfBlob = new Blob([data], { type: 'application/pdf' });
  formData.append('document', pdfBlob, renamedName);

  const response = await fetch(telegramApiUrl('sendDocument'), {
    method: 'POST',
    body: formData,
    signal: AbortSignal.timeout(60000),
  });
  const result = (await response.json()) as TelegramApiResponse<unknown>;
  if (!result.ok) {
    console.error(`[eFayda Bot] sendDocument failed: ${result.error_code ?? response.status} ${result.description || ''}`);
    throw new Error(result.description || 'Telegram sendDocument failed');
  }
}

function getChatLabel(chat: TelegramChat, from?: TelegramUser): string {
  if (from?.username) return `@${from.username}`;
  if (chat.username) return `@${chat.username}`;
  if (from?.first_name) return from.first_name;
  if (chat.title) return chat.title;
  return 'Telegram User';
}

function isUsableCaptionOverride(message: TelegramMessage): boolean {
  const caption = (message.caption || '').trim();
  if (!caption) return false;

  const isForwarded = Boolean(
    message.forward_origin ||
      message.forward_from ||
      message.forward_from_chat ||
      message.forward_sender_name
  );
  if (isForwarded) return false;

  if (caption.length > 60 || /[\r\n]/.test(caption)) return false;

  const botCaptionPattern =
    /(@|https?:\/\/|www\.|t\.me\/|powered\s*by|your pdf|pdf is ready|pdf sent|sent successfully|bot\b|balance|etb|time\s*[:·]|size\s*[:·]|የእርስዎ|ዝግጁ|ተልኳል|መጠን|ጊዜ|·)/i;
  if (botCaptionPattern.test(caption)) return false;

  if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(caption)) return false;

  return true;
}

async function handleTelegramDocument(message: TelegramMessage): Promise<void> {
  const doc = message.document;
  if (!doc) return;

  const originalName = (doc.file_name || '').trim() || 'document.pdf';
  const looksLikePdf =
    doc.mime_type === 'application/pdf' || /\.pdf$/i.test(originalName);

  if (!looksLikePdf) {
    await sendTextReply(
      message.chat.id,
      localizedText(
        'እባክዎ የPDF ፋይል (.pdf) ብቻ ይላኩ።',
        'Please send a PDF file (.pdf) only.'
      ),
      message.message_id
    );
    return;
  }

  if (doc.file_size && doc.file_size > MAX_PDF_BYTES) {
    await sendTextReply(
      message.chat.id,
      localizedText(
        'ይህ PDF ከ20 MB በላይ ነው። እባክዎ ትንሽ ፋይል ይላኩ።',
        'This PDF exceeds the 20 MB Telegram download limit. Please send a smaller file.'
      ),
      message.message_id
    );
    return;
  }

  const startMs = Date.now();
  const usedCaptionOverride = isUsableCaptionOverride(message);
  const sourceBaseName = usedCaptionOverride ? (message.caption || '').trim() : originalName;
  const renamedName = formatEfaydaFilename(sourceBaseName, state.config);

  console.log(
    `[eFayda Bot] Incoming PDF: "${originalName}" (${doc.file_size ? Math.round(doc.file_size / 1024) + ' KB' : 'size?'}) -> "${renamedName}"`
  );

  const cacheKey = doc.file_unique_id || '';
  const cachedEntry = cacheKey ? filePathCache.get(cacheKey) : undefined;
  let resolvedFilePath =
    cachedEntry && cachedEntry.expiresAt > Date.now() ? cachedEntry.filePath : '';
  let tGetFile = 0;
  let tDownload = 0;
  let tUpload = 0;
  let arrayBuffer: ArrayBuffer;

  activePdfTransfers += 1;
  try {
    if (!resolvedFilePath) {
      const t0 = Date.now();
      const fileInfo = await withRetry('getFile', () =>
        callTelegram<{ file_path?: string; file_size?: number }>('getFile', {
          file_id: doc.file_id,
        })
      );
      tGetFile = Date.now() - t0;

      if (!fileInfo.ok || !fileInfo.result?.file_path) {
        console.error(`[eFayda Bot] getFile failed: ${fileInfo.error_code ?? ''} ${fileInfo.description || ''}`);
        throw new Error(fileInfo.description || 'Could not resolve Telegram file path');
      }
      resolvedFilePath = fileInfo.result.file_path;
      if (cacheKey) {
        filePathCache.set(cacheKey, {
          filePath: resolvedFilePath,
          expiresAt: Date.now() + FILE_PATH_CACHE_TTL_MS,
        });
        if (filePathCache.size > 500) {
          const oldest = filePathCache.keys().next().value;
          if (oldest !== undefined) filePathCache.delete(oldest);
        }
      }
    }

    const tDlStart = Date.now();
    arrayBuffer = await withRetry('downloadPDF', async () => {
      const fileResponse = await fetch(telegramFileUrl(resolvedFilePath), {
        signal: AbortSignal.timeout(60000),
      });
      if (!fileResponse.ok) {
        if (fileResponse.status === 404 && cacheKey) {
          filePathCache.delete(cacheKey);
          const fresh = await callTelegram<{ file_path?: string }>('getFile', { file_id: doc.file_id });
          if (fresh.ok && fresh.result?.file_path) {
            resolvedFilePath = fresh.result.file_path;
            filePathCache.set(cacheKey, {
              filePath: resolvedFilePath,
              expiresAt: Date.now() + FILE_PATH_CACHE_TTL_MS,
            });
            const retryRes = await fetch(telegramFileUrl(resolvedFilePath), {
              signal: AbortSignal.timeout(60000),
            });
            if (retryRes.ok) return retryRes.arrayBuffer();
          }
        }
        throw new Error(`Failed to download PDF from Telegram (${fileResponse.status})`);
      }
      return fileResponse.arrayBuffer();
    });
    tDownload = Date.now() - tDlStart;

    if (arrayBuffer.byteLength > MAX_PDF_BYTES) {
      console.warn(`[eFayda Bot] Rejected oversized PDF: ${arrayBuffer.byteLength} bytes`);
      await sendTextReply(
        message.chat.id,
        localizedText(
          'የፋይሉ መጠን ከ20 MB በላይ ነው።',
          'File exceeds the 20 MB limit.'
        ),
        message.message_id
      );
      return;
    }

    if (!isPdfArrayBuffer(arrayBuffer)) {
      console.warn(`[eFayda Bot] Rejected invalid PDF header for "${originalName}" (${arrayBuffer.byteLength} bytes)`);
      await sendTextReply(
        message.chat.id,
        localizedText(
          'የተላከው ፋይል ትክክለኛ PDF አይደለም።',
          'The uploaded file is not a valid PDF document.'
        ),
        message.message_id
      );
      return;
    }

    const tUpStart = Date.now();
    await withRetry('sendDocument', () =>
      sendRenamedPdfToTelegram(message.chat.id, arrayBuffer, renamedName)
    );
    tUpload = Date.now() - tUpStart;
  } finally {
    activePdfTransfers = Math.max(0, activePdfTransfers - 1);
  }
  const totalMs = Date.now() - startMs;

  void sendTextReply(
    message.chat.id,
    localizedText('✅ PDF በተሳካ ሁኔታ ተልኳል!', '✅ PDF sent successfully!')
  ).catch((err) => {
    console.error('[eFayda Bot] Confirmation reply error:', err instanceof Error ? err.message : err);
  });

  console.log(
    `[eFayda Bot] Renamed (${Math.round(arrayBuffer.byteLength / 1024)} KB) in ${totalMs}ms [getFile=${tGetFile}ms dl=${tDownload}ms up=${tUpload}ms]`
  );

  recordActivity({
    source: 'telegram',
    chatLabel: getChatLabel(message.chat, message.from),
    originalName,
    renamedName,
    sizeBytes: arrayBuffer.byteLength,
    durationMs: totalMs,
    formatSummary: buildFormatSummary(state.config),
    usedCaptionOverride,
  });
}

async function applyFormatPreset(preset: string): Promise<string> {
  if (preset === 'space') {
    state.config = {
      ...state.config,
      separator: 'space',
      caseMode: 'preserve',
      replaceInnerSpaces: false,
    };
  } else if (preset === 'snake') {
    state.config = {
      ...state.config,
      separator: 'underscore',
      caseMode: 'lower',
      replaceInnerSpaces: true,
    };
  } else if (preset === 'underscore_keep') {
    state.config = {
      ...state.config,
      separator: 'underscore',
      caseMode: 'preserve',
      replaceInnerSpaces: false,
    };
  }
  return formatEfaydaFilename('Getawu Desie Reta.pdf', state.config);
}

async function handleTelegramUpdate(update: TelegramUpdate): Promise<void> {
  if (processedUpdateIds.has(update.update_id)) return;
  processedUpdateIds.add(update.update_id);
  if (processedUpdateIds.size > 1000) {
    const first = processedUpdateIds.values().next().value;
    if (first !== undefined) processedUpdateIds.delete(first);
  }

  try {
    if (update.callback_query) {
      const cq = update.callback_query;
      const data = cq.data || '';
      const chatId = cq.message?.chat.id;

      if (data.startsWith('fmt:')) {
        const preset = data.slice(4);
        const sample = await applyFormatPreset(preset);
        safeAnswerCallback(cq.id, `Updated: ${sample}`);
        if (chatId) {
          await sendTextReply(
            chatId,
            localizedText(
              `የአጻጻፍ ዘይቤ ተቀይሯል።\nምሳሌ: Getawu Desie Reta.pdf -> ${sample}`,
              `Naming style updated.\nExample: Getawu Desie Reta.pdf -> ${sample}`
            ),
            undefined,
            buildFormatKeyboard()
          );
        }
        return;
      }

      if (data === 'cmd:stats') {
        safeAnswerCallback(cq.id);
        if (chatId) await sendTextReply(chatId, formatStatsMessage());
        return;
      }

      if (data === 'cmd:help') {
        safeAnswerCallback(cq.id);
        if (chatId) await sendTextReply(chatId, formatHelpMessage());
        return;
      }

      safeAnswerCallback(cq.id);
      return;
    }

    const message = update.message;
    if (!message) return;

    if (message.document) {
      await handleTelegramDocument(message);
      return;
    }

    const rawText = (message.text || '').trim();
    if (!rawText) return;

    const command = rawText.split(/\s+/)[0].split('@')[0].toLowerCase();

    if (command === '/start') {
      await sendTextReply(message.chat.id, formatWelcomeMessage(), undefined, buildFormatKeyboard());
    } else if (command === '/help') {
      await sendTextReply(message.chat.id, formatHelpMessage());
    } else if (command === '/stats') {
      await sendTextReply(message.chat.id, formatStatsMessage());
    } else if (command === '/format') {
      await sendTextReply(
        message.chat.id,
        localizedText(
          'የPDF ስም አጻጻፍ ዘይቤ ይምረጡ።',
          'Choose your preferred PDF naming style:'
        ),
        undefined,
        buildFormatKeyboard()
      );
    } else if (command === '/prefix') {
      const nextRaw = rawText.slice(command.length).replace(/^@\S+/, '').trim();
      if (!nextRaw) {
        await sendTextReply(
          message.chat.id,
          localizedText(
            `አሁን ያለው ቅድመ-ቃል: ${state.config.prefix}\nለመቀየር: /prefix efayda`,
            `Current prefix: ${state.config.prefix}\nTo change: /prefix efayda`
          )
        );
        return;
      }
      const nextPrefix = sanitizeRawPrefix(nextRaw);
      state.config = { ...state.config, prefix: nextPrefix };
      const preview = formatEfaydaFilename('Getawu Desie Reta.pdf', state.config);
      await sendTextReply(
        message.chat.id,
        localizedText(
          `ቅድመ-ቃል ወደ "${nextPrefix}" ተቀይሯል።\nምሳሌ: ${preview}`,
          `Prefix updated to "${nextPrefix}".\nExample: ${preview}`
        )
      );
    } else {
      const preview = formatEfaydaFilename(rawText, state.config);
      await sendTextReply(
        message.chat.id,
        localizedText(
          `PDF ፋይል ይላኩልኝ። ይህን ስም ቢልኩ ውጤቱ እንዲህ ይሆናል:\n${preview}`,
          `Send me a PDF document to rename it.\nIf that were a filename, it would become:\n${preview}`
        )
      );
    }
  } catch (err) {
    const messageText = err instanceof Error ? err.message : 'Unexpected Telegram handler error';
    state.lastError = messageText;
    console.error('[eFayda Bot] Update error:', messageText);
    const replyChatId = update.message?.chat.id;
    if (replyChatId) {
      try {
        await sendTextReply(
          replyChatId,
          localizedText(
            'PDF ሲስተካከል ችግር ተፈጥሯል። እባክዎ እንደገና ይሞክሩ።',
            'Something went wrong while processing your PDF. Please try again.'
          ),
          update.message?.message_id
        );
      } catch {
        // Ignore secondary reply errors
      }
    }
  }
}

async function registerBotCommands(): Promise<void> {
  await callTelegram('setMyCommands', {
    commands: [
      { command: 'start', description: 'Welcome and format picker' },
      { command: 'format', description: 'Switch efayda space or underscore format' },
      { command: 'prefix', description: 'Change prefix text (default: efayda)' },
      { command: 'stats', description: 'Show renamed PDF counts' },
      { command: 'help', description: 'How to use this bot' },
    ],
  });
}

async function runPollingLoop(): Promise<void> {
  if (!TELEGRAM_TOKEN || state.mode !== 'polling') return;
  const myGen = ++pollingGeneration;
  state.running = true;
  state.startedAt = new Date().toISOString();
  state.lastPollAt = Date.now();
  console.log(`[eFayda Bot] Mode: polling (gen ${myGen}) | Connecting to Telegram API...`);

  let initialized = false;
  let initBackoffMs = 3000;
  while (!initialized && !state.stopRequested && myGen === pollingGeneration) {
    state.lastPollAt = Date.now();
    try {
      const me = await callTelegram<TelegramUser>('getMe', undefined, undefined, 15000);
      if (!me.ok || !me.result) {
        state.connected = false;
        state.lastError = me.description || 'Invalid Telegram bot token';
        console.error(`[eFayda Bot] Failed to connect (getMe): ${state.lastError}`);
        if (me.error_code === 401 || me.error_code === 404) {
          state.running = false;
          return;
        }
        await new Promise((r) => setTimeout(r, initBackoffMs));
        initBackoffMs = Math.min(initBackoffMs * 1.8, 30000);
        continue;
      }

      state.connected = true;
      state.botUsername = me.result.username || null;
      state.botFirstName = me.result.first_name || null;
      state.lastError = null;

      await callTelegram('deleteWebhook', { drop_pending_updates: false }, undefined, 15000);
      await registerBotCommands();
      initialized = true;
      console.log(`[eFayda Bot] Connected as @${state.botUsername || 'unknown'} (polling active)`);
    } catch (err) {
      state.connected = false;
      state.lastError = err instanceof Error ? err.message : 'Unable to reach Telegram API';
      console.error(`[eFayda Bot] Connection error: ${state.lastError}. Retrying...`);
      await new Promise((r) => setTimeout(r, initBackoffMs));
      initBackoffMs = Math.min(initBackoffMs * 1.8, 30000);
    }
  }

  let backoffMs = 1500;
  while (!state.stopRequested && myGen === pollingGeneration) {
    state.lastPollAt = Date.now();
    try {
      const updates = await callTelegram<TelegramUpdate[]>(
        'getUpdates',
        {
          offset: state.offset,
          timeout: 25,
          allowed_updates: ['message', 'callback_query'],
        },
        undefined,
        35000
      );

      state.lastPollAt = Date.now();
      if (myGen !== pollingGeneration || state.stopRequested) break;

      if (!updates.ok) {
        if (updates.error_code === 409) {
          state.connected = false;
          state.lastError =
            '409 Conflict: Another bot instance is polling with this same token. Stop the other instance or set TELEGRAM_MODE=webhook.';
          console.error(`[eFayda Bot] ${state.lastError} Retrying in 10s...`);
          await new Promise((r) => setTimeout(r, 10000));
          continue;
        }
        state.lastError = updates.description || 'Telegram polling failed';
        console.error(`[eFayda Bot] Polling error: ${state.lastError}`);
        await new Promise((r) => setTimeout(r, backoffMs));
        backoffMs = Math.min(backoffMs * 1.8, 15000);
        continue;
      }

      backoffMs = 1500;
      state.connected = true;
      state.lastError = null;

      for (const update of updates.result || []) {
        state.offset = Math.max(state.offset, update.update_id + 1);
        void handleTelegramUpdate(update);
      }
    } catch (err) {
      if (state.stopRequested || myGen !== pollingGeneration) break;
      state.lastPollAt = Date.now();
      state.lastError = err instanceof Error ? err.message : 'Network error during polling';
      console.error(`[eFayda Bot] Network error during polling: ${state.lastError}`);
      await new Promise((r) => setTimeout(r, backoffMs));
      backoffMs = Math.min(backoffMs * 1.8, 15000);
    }
  }

  if (myGen === pollingGeneration) {
    state.running = false;
  }
}

let lastWebhookCheckAt = 0;
let webhookCheckInFlight = false;

async function ensureWebhookHealthy(): Promise<void> {
  if (
    !TELEGRAM_TOKEN ||
    state.mode !== 'webhook' ||
    !PUBLIC_APP_URL ||
    !/^https:\/\//i.test(PUBLIC_APP_URL) ||
    webhookCheckInFlight ||
    activePdfTransfers > 0
  ) {
    return;
  }
  if (Date.now() - lastWebhookCheckAt < 60 * 1000) return;

  webhookCheckInFlight = true;
  lastWebhookCheckAt = Date.now();
  try {
    const expectedUrl = `${PUBLIC_APP_URL}/api/telegram/webhook`;
    const info = await callTelegram<{ url?: string; last_error_message?: string }>('getWebhookInfo');
    if (info.ok && info.result) {
      if (info.result.last_error_message && info.result.url === expectedUrl) {
        console.warn(`[eFayda Bot] Telegram webhook delivery error: ${info.result.last_error_message}`);
      }
      if (info.result.url !== expectedUrl) {
        console.warn(
          `[eFayda Bot] Webhook URL drifted (${info.result.url || 'DELETED by another polling instance?'}). Re-registering ${expectedUrl}...`
        );
        const hookRes = await callTelegram('setWebhook', {
          url: expectedUrl,
          allowed_updates: ['message', 'callback_query'],
          ...(TELEGRAM_WEBHOOK_SECRET ? { secret_token: TELEGRAM_WEBHOOK_SECRET } : {}),
        });
        if (hookRes.ok) {
          state.connected = true;
          state.lastError = null;
          console.log(`[eFayda Bot] Webhook restored: ${expectedUrl}`);
        } else {
          state.lastError = hookRes.description || 'Failed to restore webhook';
        }
      }
    }
  } catch (err) {
    console.warn('[eFayda Bot] Webhook check warning:', err instanceof Error ? err.message : err);
  } finally {
    webhookCheckInFlight = false;
  }
}

function ensurePollingHealthy(reason: string): void {
  if (!TELEGRAM_TOKEN || TELEGRAM_PAUSED_IN_DEV || state.stopRequested) return;
  if (state.mode === 'webhook') {
    void ensureWebhookHealthy();
    return;
  }
  if (state.mode !== 'polling') return;
  const staleMs = state.lastPollAt > 0 ? Date.now() - state.lastPollAt : Infinity;
  if (!state.running || staleMs > 75000) {
    console.warn(`[eFayda Bot] Watchdog restarting polling (${reason}, stale=${Math.round(staleMs / 1000)}s)`);
    void runPollingLoop();
  }
}

async function initTelegramBot(): Promise<void> {
  if (TELEGRAM_PAUSED_IN_DEV) {
    state.mode = 'unconfigured';
    state.connected = false;
    state.running = false;
    state.lastError = null;
    console.log(
      '[eFayda Bot] Telegram bot is disabled in AI Studio preview so your Render deployment runs without conflict.'
    );
    return;
  }

  if (!TELEGRAM_TOKEN) {
    state.mode = 'unconfigured';
    state.connected = false;
    state.running = false;
    console.warn(
      '[eFayda Bot] TELEGRAM_BOT_TOKEN is not set. Add TELEGRAM_BOT_TOKEN in Render Environment variables and redeploy.'
    );
    return;
  }

  if (TELEGRAM_MODE_ENV === 'webhook') {
    state.mode = 'webhook';
    state.startedAt = new Date().toISOString();
    console.log('[eFayda Bot] Mode: webhook | Verifying Telegram bot token...');
    try {
      const me = await callTelegram<TelegramUser>('getMe');
      if (!me.ok || !me.result) {
        state.connected = false;
        state.running = false;
        state.lastError = me.description || 'Unable to verify Telegram bot token';
        console.error(`[eFayda Bot] Failed to verify token: ${state.lastError}`);
        return;
      }

      state.botUsername = me.result.username || null;
      state.botFirstName = me.result.first_name || null;
      await registerBotCommands();

      if (PUBLIC_APP_URL && /^https:\/\//i.test(PUBLIC_APP_URL)) {
        const webhookUrl = `${PUBLIC_APP_URL}/api/telegram/webhook`;
        const hookRes = await callTelegram('setWebhook', {
          url: webhookUrl,
          allowed_updates: ['message', 'callback_query'],
          ...(TELEGRAM_WEBHOOK_SECRET ? { secret_token: TELEGRAM_WEBHOOK_SECRET } : {}),
        });
        if (!hookRes.ok) {
          state.connected = false;
          state.running = false;
          state.lastError = hookRes.description || 'Failed to register Telegram webhook';
          console.error(`[eFayda Bot] setWebhook failed: ${state.lastError}`);
          return;
        }
        console.log(`[eFayda Bot] Connected as @${state.botUsername || 'unknown'} (webhook registered: ${webhookUrl})`);
      } else {
        console.warn('[eFayda Bot] Webhook mode active, but no HTTPS RENDER_EXTERNAL_URL/APP_URL was found to auto-register setWebhook.');
      }

      state.connected = true;
      state.running = true;
      state.lastError = null;
    } catch (err) {
      state.connected = false;
      state.running = false;
      state.lastError = err instanceof Error ? err.message : 'Unable to reach Telegram API';
      console.error(`[eFayda Bot] Webhook init error: ${state.lastError}`);
    }
    return;
  }

  void runPollingLoop();
}

function isOriginAllowed(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (!host) return true;
  try {
    const originHost = new URL(origin).host;
    return originHost === host;
  } catch {
    return false;
  }
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api/config', express.json({ limit: '16kb' }));
  app.use('/api/telegram/webhook', express.json({ limit: '1mb' }));

  app.get('/health', (_req: Request, res: Response) => {
    ensurePollingHealthy('health-check');
    const lastPollAgeSec =
      state.lastPollAt > 0 ? Math.max(0, Math.round((Date.now() - state.lastPollAt) / 1000)) : null;
    res.status(200).json({
      ok: true,
      status: 'up',
      tokenConfigured: Boolean(TELEGRAM_TOKEN),
      mode: state.mode,
      botConnected: state.connected,
      botUsername: state.botUsername,
      lastPollAgeSec,
      lastError: state.lastError,
    });
  });

  app.get('/api/status', (_req: Request, res: Response) => {
    res.json(buildStatusPayload());
  });

  app.put('/api/config', (req: Request, res: Response) => {
    if (!isOriginAllowed(req)) {
      res.status(403).json({ error: 'Cross-origin config updates are not allowed.' });
      return;
    }
    const validated = validateConfigUpdate(req.body);
    if (!validated) {
      res.status(400).json({ error: 'Invalid configuration payload.' });
      return;
    }
    state.config = validated;
    res.json(buildStatusPayload());
  });

  app.delete('/api/activity', (req: Request, res: Response) => {
    if (!isOriginAllowed(req)) {
      res.status(403).json({ error: 'Cross-origin requests are not allowed.' });
      return;
    }
    state.recentActivity = [];
    res.json(buildStatusPayload());
  });

  app.post('/api/reset', (req: Request, res: Response) => {
    if (!isOriginAllowed(req)) {
      res.status(403).json({ error: 'Cross-origin requests are not allowed.' });
      return;
    }
    state.recentActivity = [];
    state.totalRenamed = 0;
    state.telegramRenamed = 0;
    state.webRenamed = 0;
    res.json(buildStatusPayload());
  });

  app.post(
    '/api/rename',
    express.raw({ type: 'application/pdf', limit: MAX_PDF_BYTES }),
    (req: Request, res: Response) => {
      if (!isOriginAllowed(req)) {
        res.status(403).json({ error: 'Cross-origin uploads are not allowed.' });
        return;
      }

      const startMs = Date.now();
      const body = req.body as Buffer | undefined;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        res.status(400).json({ error: 'Empty PDF payload.' });
        return;
      }

      if (!isPdfBuffer(body)) {
        res.status(400).json({ error: 'Uploaded file is not a valid PDF document.' });
        return;
      }

      const encodedOriginal = String(req.headers['x-original-filename'] || 'document.pdf');
      const encodedOverride = String(req.headers['x-override-name'] || '');

      let originalName = 'document.pdf';
      let overrideName = '';
      try {
        originalName = decodeURIComponent(encodedOriginal).trim() || 'document.pdf';
      } catch {
        originalName = 'document.pdf';
      }
      try {
        overrideName = decodeURIComponent(encodedOverride).trim();
      } catch {
        overrideName = '';
      }

      const baseInput = overrideName.length > 0 ? overrideName : originalName;
      const renamedName = formatEfaydaFilename(baseInput, state.config);
      const asciiFallback = buildSafeAsciiFilename(renamedName);
      const durationMs = Date.now() - startMs;

      recordActivity({
        source: 'web',
        chatLabel: 'Web Console',
        originalName,
        renamedName,
        sizeBytes: body.length,
        durationMs,
        formatSummary: buildFormatSummary(state.config),
        usedCaptionOverride: overrideName.length > 0,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(renamedName)}`
      );
      res.setHeader('X-Renamed-Filename', encodeURIComponent(renamedName));
      res.setHeader('X-Original-Filename', encodeURIComponent(originalName));
      res.setHeader('X-Process-Duration-Ms', String(durationMs));
      res.send(body);
    }
  );

  app.post('/api/telegram/webhook', (req: Request, res: Response) => {
    if (!TELEGRAM_TOKEN) {
      res.status(503).json({ error: 'Bot token is not configured.' });
      return;
    }

    if (TELEGRAM_WEBHOOK_SECRET) {
      const provided = String(req.headers['x-telegram-bot-api-secret-token'] || '');
      const expectedBuf = Buffer.from(TELEGRAM_WEBHOOK_SECRET);
      const providedBuf = Buffer.from(provided);
      if (
        expectedBuf.length !== providedBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, providedBuf)
      ) {
        res.status(401).json({ error: 'Invalid webhook secret.' });
        return;
      }
    }

    const update = req.body as TelegramUpdate | undefined;
    if (!update || typeof update.update_id !== 'number') {
      res.status(400).json({ error: 'Invalid Telegram update payload.' });
      return;
    }

    const kind = update.message?.document
      ? 'document'
      : update.message?.text
        ? 'text'
        : update.callback_query
          ? 'callback'
          : 'other';
    console.log(`[eFayda Bot] Webhook update #${update.update_id} (${kind})`);

    res.status(200).json({ ok: true });
    void handleTelegramUpdate(update);
  });

  app.post('/api/bot/reconnect', async (req: Request, res: Response) => {
    if (!isOriginAllowed(req)) {
      res.status(403).json({ error: 'Cross-origin requests are not allowed.' });
      return;
    }
    if (!TELEGRAM_TOKEN) {
      res.json(buildStatusPayload());
      return;
    }
    state.stopRequested = false;
    if (!state.running && state.mode === 'polling') {
      void runPollingLoop();
    } else if (state.mode === 'webhook') {
      await initTelegramBot();
    }
    res.json(buildStatusPayload());
  });

  const distDir = path.resolve(__dirname, 'dist');
  const isProd = !IS_DEV_RUNTIME && fs.existsSync(path.join(distDir, 'index.html'));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  let watchdogTimer: ReturnType<typeof setInterval> | null = null;
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[eFayda Bot] Server listening on port ${PORT}`);
    void initTelegramBot();
    watchdogTimer = setInterval(() => ensurePollingHealthy('interval'), 30000);
    watchdogTimer.unref();
  });

  const shutdown = () => {
    state.stopRequested = true;
    if (watchdogTimer) clearInterval(watchdogTimer);
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('unhandledRejection', (reason) => {
    console.error('[eFayda Bot] Unhandled rejection:', reason instanceof Error ? reason.message : reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[eFayda Bot] Uncaught exception:', err.message);
  });
}

void createServer();
