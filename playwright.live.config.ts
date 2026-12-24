import { defineConfig, devices } from '@playwright/test';

/**
 * npm run verify:live — перевірка розгорнутого сайту (після деплою Vercel), НЕ локальної збірки.
 *   BASE_URL=https://<preview>.vercel.app npm run verify:live   (за замовчуванням — production)
 * Спершу запускається smoke:concurrency (scripts/smoke-concurrency.ts): він пише тестові заявки «Спам»; без нього — `-- --skip-concurrency`.
 * PUBLIC_GAS_URL — з .env.local або середовища (для звірки цін і CORS). Самі тести Playwright нічого не записують.
 * Проєкт «mobile» повторно ганяє на проді мобільні e2e, що не залежать від моків Apps Script.
 */
const LIVE_E2E = ['mobile-menu.spec.ts', 'video.spec.ts', 'map.spec.ts'];

export default defineConfig({
  timeout: 60_000,
  retries: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.BASE_URL || 'https://resurs-kabel.vercel.app',
    channel: 'chrome',
    locale: 'uk-UA',
  },
  projects: [
    { name: 'live', testDir: 'tests/live' },
    {
      name: 'mobile',
      testDir: 'tests/e2e',
      testMatch: LIVE_E2E,
      use: { ...devices['Pixel 7'], channel: 'chrome' },
    },
  ],
});
