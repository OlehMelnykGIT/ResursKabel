import { defineConfig } from '@playwright/test';

/**
 * npm run verify:live — перевірка розгорнутого сайту (після деплою Vercel), НЕ локальної збірки.
 *   BASE_URL=https://<preview>.vercel.app npm run verify:live   (за замовчуванням — production)
 * PUBLIC_GAS_URL — з .env.local або середовища (для звірки цін і CORS). Нічого не записує.
 */
export default defineConfig({
  testDir: 'tests/live',
  timeout: 60_000,
  retries: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.BASE_URL || 'https://resers-kabel.vercel.app',
    channel: 'chrome',
    locale: 'uk-UA',
  },
});
