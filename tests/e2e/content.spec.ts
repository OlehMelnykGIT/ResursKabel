import { test, expect } from '@playwright/test';

/** Блок G: непідтверджені твердження прибрано, юридичні сторінки без чужих реквізитів. */
const PAGES = [
  '/',
  '/about',
  '/faq',
  '/contacts',
  '/ru/faq',
  '/products/mashina-dlya-pererabotki-avtomobilnyh-provodov-v-x20-200-300-kgch',
  '/products/v-c06-mashina-dlya-granulirovaniya-medi-80-120-kgch',
];
const BANNED = [
  /24\s*\/\s*7/,
  /99[.,]9/,
  /1\s*[-–]\s*2\s*(годин|часов)/,
  /(з|с) 2014/,
  /Web Platinum/,
  /лаборатор/i,
  /NYSE/,
  /Alt (зображення|изображения)/,
];

test.describe('Контент без непідтверджених тверджень', () => {
  for (const path of PAGES) {
    test(`немає заборонених фраз: ${path}`, async ({ page }) => {
      await page.goto(path);
      const html = await page.content();
      for (const re of BANNED) expect(html, String(re)).not.toMatch(re);
    });
  }

  test('юридичні документи: володілець — ТОВ, без позначок і реквізитів, посилання з підвалу, форми й банера', async ({
    page,
  }) => {
    for (const [ru, name] of [
      ['', 'ТОВ «Ресурс Кабель»'],
      ['/ru', 'ООО «Ресурс Кабель»'],
    ] as const) {
      for (const slug of ['terms', 'privacy-policy', 'personal-data']) {
        await page.goto(`${ru}/${slug}`);
        const main = page.locator('main');
        await expect(main).toContainText(name);
        await expect(main).not.toContainText(/[{}]|ЄДРПОУ|ЕГРПОУ|оновлюється|обновляется/);
        await expect(main.locator(`a[href="${ru}/contacts"]`).first()).toBeVisible();
        await expect(main.locator('a[href^="mailto:"]').first()).toBeVisible();
        await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
        await expect(page.locator(`footer a[href="${ru}/${slug}"]`)).toHaveCount(1);
        await expect(page.locator(`form[data-lead-form] a[href="${ru}/${slug}"]`).first()).toBeAttached();
      }
      for (const slug of ['cookies-terms', 'privacy-policy'])
        await expect(page.locator(`#cookie-banner a[href="${ru}/${slug}"]`)).toBeVisible();
    }
  });

  test('персональні дані: строки, права й порядок запиту', async ({ page }) => {
    await page.goto('/personal-data');
    const main = page.locator('main');
    for (const text of [
      'Google Таблиці',
      'Google Диску',
      'Telegram-групі',
      '12 місяців',
      '30 днів',
      '10 робочих днів',
      '30 календарних днів',
      'Уповноваженого Верховної Ради України з прав людини',
    ])
      await expect(main).toContainText(text);
  });

  test('політика cookies: лише реальні cookie, без «продовжуючи користуватися»', async ({ page }) => {
    await page.goto('/cookies-terms');
    const main = page.locator('main');
    await expect(main).toContainText('_ga_*');
    await expect(main).toContainText('rk-consent');
    await expect(main).not.toContainText('продовжуючи');
    await expect(main).not.toContainText('pcom-');
  });
});
