import { defineConfig, devices } from '@playwright/test';

/**
 * E2E-тести. Запуск: `npm run test:e2e`. Сервер сам збирає сайт у dist-e2e з PLAYWRIGHT=1 —
 * завжди тестовий режим форми (моки Apps Script), незалежно від .env.local.
 * Браузер — встановлений Google Chrome (channel: 'chrome'), окремо нічого не завантажується.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4329', channel: 'chrome', locale: 'uk-UA' },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'], channel: 'chrome' } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 900 } } },
  ],
  webServer: {
    // --ignore-lock: сервер на передньому плані (Astro 7 сам відправляє preview у фон, коли його запускає AI-агент)
    command:
      'npm run -s build:e2e && npm run -s build:e2e:keys && PLAYWRIGHT=1 npx astro preview --port 4329 --ignore-lock',
    url: 'http://localhost:4329/',
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
