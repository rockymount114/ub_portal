import { loadConfig } from './config';
import { checkUrl } from './monitor';

async function testCheck() {
  const config = loadConfig();
  console.log(`Checking ${config.targets.length} configured target(s)...\n`);

  const results = await Promise.all(
    config.targets.map(async (target) => ({
      target,
      result: await checkUrl(target, config.requestTimeoutMs),
    }))
  );

  for (const { target, result } of results) {
    const status = result.isHealthy ? 'UP' : 'DOWN';
    console.log({
      name: target.name,
      url: target.url,
      status,
      ...result,
    });
  }
}

testCheck().catch((err) => {
  console.error('Fatal error during check test:', err);
  process.exit(1);
});
