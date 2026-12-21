/**
 * Перший крок `build:vercel`: які змінні задано (без значень) і в якому режимі буде форма.
 * Без PUBLIC_GAS_URL або PUBLIC_FORM_KEY збірка ПАДАЄ — на сайті не повинно бути форми,
 * що мовчки нікуди не шле. Аварійний режим без форми — PUBLIC_FORM_DISABLED=1 (README → «Відкат»).
 */
import { aliasesUsed, env, GAS_URL_RE, loadEnv, maskUrl } from './lib/env';

loadEnv();
const gas = env('PUBLIC_GAS_URL');
const key = env('PUBLIC_FORM_KEY');
const disabled = env('PUBLIC_FORM_DISABLED') === '1';
const where = env('VERCEL_ENV') ? `Vercel ${env('VERCEL_ENV')}` : 'локально';

const show = (k: string, extra = '') => {
  const alias = aliasesUsed.includes(k.replace(/^PUBLIC_/, '')) ? ` (з ${k.replace(/^PUBLIC_/, '')})` : '';
  console.log(`  ${k.padEnd(26)} ${env(k) ? 'задано' + alias : '—'}${extra}`);
};
console.log(`check-env (${where}):`);
show('PUBLIC_GAS_URL', gas && !GAS_URL_RE.test(gas) ? '  ⚠ не схоже на …/macros/s/<ID>/exec' : '');
show('PUBLIC_FORM_KEY', key && key.length < 16 ? '  ⚠ коротший за 16 символів' : '');
show('PUBLIC_TURNSTILE_SITEKEY');
show('PUBLIC_FORM_DISABLED');

const errors: string[] = [];
if (disabled) {
  console.log('  Форма: ВИМКНЕНА — замість неї телефон і месенджери (PUBLIC_FORM_DISABLED=1)');
} else {
  if (!gas) errors.push('PUBLIC_GAS_URL не задано — форма нікуди не надсилала б заявки');
  else if (!GAS_URL_RE.test(gas))
    errors.push(
      `PUBLIC_GAS_URL має бути адресою web app https://script.google.com/macros/s/<ID>/exec, а зараз: ${maskUrl(gas)}` +
        (/\/dev$/.test(gas) ? ' — це /dev (тестова адреса редактора), потрібна /exec' : ''),
    );
  if (!key) errors.push('PUBLIC_FORM_KEY не задано — Apps Script відхилятиме всі заявки (error: "key")');
  if (!errors.length)
    console.log(`  Форма: заявки → Apps Script${env('PUBLIC_TURNSTILE_SITEKEY') ? ' + Turnstile' : ''}`);
}

if (errors.length) {
  for (const e of errors) console.error(`✘ check-env: ${e}`);
  // Лише НАЗВИ (без значень) схожих змінних — щоб з лога було видно, як їх названо на Vercel
  const similar = Object.keys(process.env)
    .filter((k) => /GAS|FORM|TURNSTILE|SCRIPT/i.test(k) && !/^npm_/.test(k))
    .sort();
  console.error(`  Схожі змінні в середовищі (назви): ${similar.length ? similar.join(', ') : 'немає'}`);
  console.error('  Приймаються: PUBLIC_GAS_URL або GAS_URL, PUBLIC_FORM_KEY або FORM_KEY.');
  console.error(
    '  Задайте змінні: Vercel → Settings → Environment Variables (Production, Preview, Development),\n' +
      '  локально — `npx vercel env pull .env.local`. Тимчасово без форми: PUBLIC_FORM_DISABLED=1.',
  );
  process.exit(1);
}
