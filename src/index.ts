import { loadConfig, MonitorTarget } from './config';
import { checkUrl, StatusTracker } from './monitor';
import { escapeHtml, sendTelegramMessage } from './telegram';

interface MonitoredSite {
  target: MonitorTarget;
  tracker: StatusTracker;
}

function formatTimestamp(): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).formatToParts(new Date());

  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';

  return `${value('year')}-${value('month')}-${value('day')} ` +
    `${value('hour')}:${value('minute')}:${value('second')} ` +
    `${value('timeZoneName')}`;
}

async function main() {
  const config = loadConfig();
  console.log(`[${formatTimestamp()}] Starting Portal Monitor...`);
  console.log(`[Config] Monitoring ${config.targets.length} target(s):`);
  for (const target of config.targets) {
    console.log(`  - ${target.name}: ${target.url}`);
  }
  console.log(`[Config] Interval: ${config.checkIntervalMs / 1000}s | Threshold: ${config.consecutiveThreshold} | Timeout: ${config.requestTimeoutMs / 1000}s`);

  if (!config.telegramBotToken || !config.telegramChatId) {
    console.warn(`[Config] WARNING: Telegram Bot Token or Chat ID is not configured in .env!`);
    console.warn(`[Config] Telegram alerts will be skipped until .env is filled.`);
  }

  const sites: MonitoredSite[] = config.targets.map((target) => ({
    target,
    tracker: new StatusTracker(config.consecutiveThreshold),
  }));

  // Initial check on boot
  console.log(`[${formatTimestamp()}] Performing initial check for ${sites.length} target(s)...`);
  const initialLines: string[] = [];

  const initialChecks = await Promise.all(
    sites.map(async (site) => {
      const result = await checkUrl(site.target, config.requestTimeoutMs);
      const state = result.isHealthy ? 'UP' : 'DOWN';
      site.tracker.setInitialState(state);

      const emoji = result.isHealthy ? '✅' : '🚨';
      const desc = result.isHealthy
        ? `ONLINE (HTTP ${result.statusCode}, ${result.responseTimeMs}ms)`
        : `OFFLINE (${result.reason || 'Check failed'}, ${result.responseTimeMs}ms)`;

      console.log(`[${formatTimestamp()}] [${site.target.name}] Initial Status: ${state} - ${desc}`);

      return [
        `• ${emoji} <b>${escapeHtml(site.target.name)}</b> — ${escapeHtml(desc)}`,
        `  <code>${escapeHtml(site.target.url)}</code>`,
      ].join('\n');
    })
  );

  initialLines.push(...initialChecks);

  // Send startup notification
  const startupMessage = [
    `🚀 <b>Portal Monitor Started</b>`,
    ``,
    `📊 <b>Targets (${sites.length}):</b>`,
    ...initialLines,
    ``,
    `⏱️ <b>Check Interval:</b> every ${config.checkIntervalMs / 1000}s`,
    `🛡️ <b>Debounce Threshold:</b> ${config.consecutiveThreshold} consecutive checks`,
    `📅 <b>Time:</b> ${formatTimestamp()}`,
  ].join('\n');

  await sendTelegramMessage(config, startupMessage);

  let isCheckRunning = false;

  const checkSite = async ({ target, tracker }: MonitoredSite) => {
    try {
      const result = await checkUrl(target, config.requestTimeoutMs);
      const transition = tracker.evaluate(result);

      const logStatus = result.isHealthy ? 'PASS' : 'FAIL';
      const detail = result.isHealthy
        ? `HTTP ${result.statusCode} (${result.responseTimeMs}ms)`
        : `${result.reason} (${result.responseTimeMs}ms)`;

      console.log(
        `[${formatTimestamp()}] [${target.name}] [${logStatus}] State: ${tracker.getCurrentState()} | Failures: ${tracker.getConsecutiveFailures()} | Passes: ${tracker.getConsecutiveSuccesses()} | ${detail}`
      );

      if (transition === 'TRANSITION_TO_DOWN') {
        console.warn(`[${formatTimestamp()}] [${target.name}] TRIGGERING DOWN ALERT to Telegram!`);
        const downMessage = [
          `🚨 <b>ALERT: ${escapeHtml(target.name)} is DOWN!</b>`,
          ``,
          `🔗 <b>Target:</b> <code>${escapeHtml(target.url)}</code>`,
          `❌ <b>Issue:</b> ${escapeHtml(result.reason || 'Service unreachable')}`,
          `⏱️ <b>Response Time:</b> ${result.responseTimeMs}ms`,
          `⚠️ <b>Failed Checks:</b> ${tracker.getConsecutiveFailures()} consecutive times`,
          `📅 <b>Timestamp:</b> ${formatTimestamp()}`,
        ].join('\n');

        await sendTelegramMessage(config, downMessage);
      } else if (transition === 'TRANSITION_TO_UP') {
        console.log(`[${formatTimestamp()}] [${target.name}] TRIGGERING RECOVERY ALERT to Telegram!`);
        const upMessage = [
          `✅ <b>RESOLVED: ${escapeHtml(target.name)} is Back ONLINE!</b>`,
          ``,
          `🔗 <b>Target:</b> <code>${escapeHtml(target.url)}</code>`,
          `📶 <b>Status:</b> HTTP ${result.statusCode} OK`,
          `⏱️ <b>Response Time:</b> ${result.responseTimeMs}ms`,
          `✔️ <b>Passed Checks:</b> ${tracker.getConsecutiveSuccesses()} consecutive times`,
          `📅 <b>Timestamp:</b> ${formatTimestamp()}`,
        ].join('\n');

        await sendTelegramMessage(config, upMessage);
      }
    } catch (err: unknown) {
      console.error(`[${formatTimestamp()}] [${target.name}] Unexpected error in check loop:`, err);
    }
  };

  const runCheck = async () => {
    if (isCheckRunning) return;
    isCheckRunning = true;

    try {
      await Promise.all(sites.map((site) => checkSite(site)));
    } finally {
      isCheckRunning = false;
    }
  };

  const intervalId = setInterval(runCheck, config.checkIntervalMs);

  const shutdown = async (signal: string) => {
    console.log(`\n[${formatTimestamp()}] Received ${signal}. Shutting down monitor daemon...`);
    clearInterval(intervalId);
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Fatal error during startup:', err);
  process.exit(1);
});
