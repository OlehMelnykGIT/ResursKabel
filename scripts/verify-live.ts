/**
 * npm run verify:live — перевірка розгорнутого сайту: живі заявки (smoke:concurrency), потім Playwright.
 *   npm run verify:live -- --skip-concurrency   без тестових заявок: у таблицю й Telegram нічого не пишеться
 * Решта аргументів ідуть у Playwright.
 */
import { spawnSync } from 'node:child_process';

const SKIP = '--skip-concurrency';
const args = process.argv.slice(2);
const run = (cmd: string, a: string[]) => {
  const code = spawnSync(cmd, a, { stdio: 'inherit' }).status ?? 1;
  if (code) process.exit(code);
};

if (args.includes(SKIP)) console.log(`verify:live: ${SKIP} — заявки НЕ перевіряються`);
else run('npm', ['run', '-s', 'smoke:concurrency']);
run('npx', ['playwright', 'test', '-c', 'playwright.live.config.ts', ...args.filter((a) => a !== SKIP)]);
