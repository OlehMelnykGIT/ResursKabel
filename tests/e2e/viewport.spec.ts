import { test, expect } from '@playwright/test';

/** Верстка від вузьких телефонів до ноутбуків: сторінка не їздить убік, вкладки прайсу не ховаються за пошук. */
const PAGES = [
  '/',
  '/ru',
  '/price',
  '/ru/price',
  '/contacts',
  '/pererobka',
  '/ru/tsina-midi',
  '/ru/service/pryiom-elektrotekhnichnoho-brukhtu',
  '/ru/products/v-c06-mashina-dlya-granulirovaniya-medi-80-120-kgch',
];
const PHONES = [320, 344, 360, 390, 430];
const WIDE = [768, 1024, 1180, 1280, 1440];

test.describe('Розміри екранів', () => {
  for (const path of PAGES) {
    test(`без бічної прокрутки: ${path}`, async ({ page, isMobile }) => {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      for (const width of isMobile ? PHONES : WIDE) {
        await page.setViewportSize({ width, height: 800 });
        // clientWidth на телефоні росте разом із вмістом, тому порівнюємо із заданою шириною
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth), { message: `${width}px` })
          .toBeLessThanOrEqual(width);
      }
    });
  }

  for (const path of ['/price', '/ru/price']) {
    test(`вкладки прайсу видно повністю поруч із пошуком: ${path}`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'на телефоні вкладки гортаються вбік окремим рядком');
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      for (const width of [1024, 1180, 1280, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        const nav = page.locator('[data-price-toolbar] nav');
        const hiddenPx = await nav.evaluate((n) => n.scrollWidth - n.clientWidth);
        expect(hiddenPx, `${width}px`).toBeLessThanOrEqual(0);
      }
    });
  }

  test('телефон: вибрана вкладка прайсу прокручується у видиму частину', async ({ page, isMobile }) => {
    test.skip(!isMobile);
    await page.goto('/price#pryiom-elektrotekhnichnoho-brukhtu');
    await expect(page.locator('[data-tab="pryiom-elektrotekhnichnoho-brukhtu"]')).toBeInViewport({
      ratio: 1,
    });
  });
});
