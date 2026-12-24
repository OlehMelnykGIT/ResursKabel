/**
 * npm run gas:push — ЄДИНИЙ спосіб оновити Apps Script:
 *   перевірка «коміт уже в origin/main, без незакомічених змін» → test:gas → clasp push
 *   → нова версія ТОГО САМОГО розгортання (URL /exec не змінюється) → smoke.
 * Бойовий не випереджає main: 24.12 на бойовому двічі стояв код, якого ще не було в main (@21, @23).
 *
 * ID розгортання: GAS_DEPLOYMENT_ID → "deploymentId" у apps-script/.clasp.json → з PUBLIC_GAS_URL.
 * Якщо ID не збігається з PUBLIC_GAS_URL, нічого не робимо: інакше сайт лишився б на старій версії.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { env, GAS_URL_RE, loadEnv, ROOT } from './lib/env';

loadEnv();
const DIR = resolve(ROOT, 'apps-script');
const claspFile = resolve(DIR, '.clasp.json');
if (!existsSync(claspFile)) {
  console.error('✘ gas:push: немає apps-script/.clasp.json (README Apps Script, крок 2 Б)');
  process.exit(1);
}
const clasp = JSON.parse(readFileSync(claspFile, 'utf8')) as { scriptId?: string; deploymentId?: string };
const fromUrl = env('PUBLIC_GAS_URL').match(GAS_URL_RE)?.[1] ?? '';
const id = env('GAS_DEPLOYMENT_ID') || clasp.deploymentId || fromUrl;
if (!id) {
  console.error(
    '✘ gas:push: невідомий ID розгортання — задайте PUBLIC_GAS_URL або "deploymentId" у .clasp.json',
  );
  process.exit(1);
}
if (fromUrl && fromUrl !== id) {
  console.error('✘ gas:push: ID розгортання не збігається з PUBLIC_GAS_URL — сайт ходить в інше розгортання');
  process.exit(1);
}

const run = (cmd: string, args: string[], cwd = ROOT) => {
  console.log(`\n▶ ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { cwd, stdio: 'inherit' });
};
const git = (...a: string[]) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();

try {
  if (git('status', '--porcelain', '--', 'apps-script').length > 0) {
    console.error('✘ gas:push: в apps-script/ є незакомічені зміни — бойовий має відповідати коміту в main');
    process.exit(1);
  }
  run('git', ['fetch', '--quiet', 'origin', 'main']);
  const inMain =
    spawnSync('git', ['merge-base', '--is-ancestor', 'HEAD', 'origin/main'], { cwd: ROOT }).status === 0;
  if (!inMain) {
    console.error(
      `✘ gas:push: коміт ${git('rev-parse', '--short', 'HEAD')} ще не в origin/main.\n` +
        '  Спершу PR і злиття, потім `git checkout main && git pull` і gas:push — бойовий не випереджає main.',
    );
    process.exit(1);
  }
  const desc = `${git('rev-parse', '--short', 'HEAD')} ${git('log', '-1', '--format=%s')}`.slice(0, 100);

  run('npm', ['run', '-s', 'test:gas']);
  run('npx', ['-y', '@google/clasp', 'push', '--force'], DIR);
  run('npx', ['-y', '@google/clasp', 'deploy', '-i', id, '-d', desc], DIR);
  run('npm', ['run', '-s', 'smoke']);
  console.log('\n✓ gas:push: код у Google, нова версія розгортання, smoke зелений.');
  console.log('  Змінювали логіку заявок? Запустіть `npm run smoke:lead`.');
} catch {
  console.error(
    '\n✘ gas:push зупинено на кроці вище. Відкат: Apps Script → Розгорнути → Керувати → попередня версія.',
  );
  process.exit(1);
}
