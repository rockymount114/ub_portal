import dotenv from 'dotenv';
import path from 'path';

// Load .env from project root
dotenv.config({ path: path.resolve(__dirname, '../.env') });

export interface MonitorTarget {
  name: string;
  url: string;
}

export interface AppConfig {
  targets: MonitorTarget[];
  telegramBotToken: string;
  telegramChatId: string;
  checkIntervalMs: number;
  consecutiveThreshold: number;
  requestTimeoutMs: number;
}

const DEFAULT_TARGET_URL = 'https://myutilities.rockymountnc.gov/app/login.jsp';

function getDefaultTargetName(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function parseTargets(rawTargets?: string, legacyTargetUrl?: string): MonitorTarget[] {
  const targets: MonitorTarget[] = [];

  if (rawTargets && rawTargets.trim()) {
    const entries = /[\r\n]/.test(rawTargets)
      ? rawTargets.split(/\r?\n/)
      : rawTargets.split(',');

    for (const rawEntry of entries) {
      const entry = rawEntry.trim();
      if (!entry || entry.startsWith('#')) {
        continue;
      }

      const separatorIndex = entry.indexOf('|');
      let name: string;
      let url: string;

      if (separatorIndex !== -1) {
        name = entry.slice(0, separatorIndex).trim();
        url = entry.slice(separatorIndex + 1).trim();
      } else {
        url = entry;
        name = '';
      }

      if (!url) {
        console.warn(`[Config] Skipping empty URL entry: "${entry}"`);
        continue;
      }

      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          console.warn(`[Config] Skipping unsupported URL protocol: "${url}"`);
          continue;
        }
      } catch {
        console.warn(`[Config] Skipping invalid URL entry: "${entry}"`);
        continue;
      }

      targets.push({
        name: name || getDefaultTargetName(url),
        url,
      });
    }
  }

  if (targets.length === 0) {
    const fallbackUrl = legacyTargetUrl?.trim() || DEFAULT_TARGET_URL;
    targets.push({
      name: fallbackUrl === DEFAULT_TARGET_URL ? 'UB Portal' : getDefaultTargetName(fallbackUrl),
      url: fallbackUrl,
    });
  }

  return targets;
}

export function loadConfig(): AppConfig {
  const targets = parseTargets(process.env.TARGET_URLS, process.env.TARGET_URL);
  const telegramBotToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const telegramChatId = process.env.TELEGRAM_CHAT_ID?.trim() || '';

  const checkIntervalSeconds = parseInt(process.env.CHECK_INTERVAL_SECONDS || '60', 10);
  const consecutiveThreshold = parseInt(process.env.CONSECUTIVE_THRESHOLD || '2', 10);
  const requestTimeoutSeconds = parseInt(process.env.REQUEST_TIMEOUT_SECONDS || '10', 10);

  return {
    targets,
    telegramBotToken,
    telegramChatId,
    checkIntervalMs: (isNaN(checkIntervalSeconds) ? 60 : checkIntervalSeconds) * 1000,
    consecutiveThreshold: isNaN(consecutiveThreshold) || consecutiveThreshold < 1 ? 2 : consecutiveThreshold,
    requestTimeoutMs: (isNaN(requestTimeoutSeconds) ? 10 : requestTimeoutSeconds) * 1000,
  };
}
