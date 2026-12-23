import { test, expect, type Page } from '@playwright/test';

/**
 * Головна на телефоні — стрічка-слайди (CSS scroll-snap proximity). Решта сайту й десктоп — без snap.
 * Обчислене значення `y proximity` браузер серіалізує як `y` (proximity — за замовчуванням).
 */
const PROXIMITY = /^y( proximity)?$/;
const snapType = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).scrollSnapType);

test.describe('Стрічка-слайди головної', () => {
  test.skip(({ isMobile }) => !isMobile, "в'юпорти задаються в тесті");

  test('390×844: / і /ru — y proximity, слайди на висоту екрана; /price — без snap', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ['/', '/ru']) {
      await page.goto(path);
      expect(await snapType(page)).toMatch(PROXIMITY);
      // Після завантаження snap не зсуває сторінку (інакше Chrome не рахує LCP)
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => scrollY)).toBe(0);
      const slides = page.locator('[data-slide]');
      expect(await slides.count()).toBeGreaterThanOrEqual(6);
      for (const h of await slides.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) {
        expect(h).toBeGreaterThanOrEqual(844 - 64 - 1);
      }
      // FAQ — без snap
      expect(await page.locator('[aria-labelledby="home-faq-title"]').getAttribute('data-slide')).toBeNull();
      // Крапки: стільки ж, скільки слайдів, перша активна
      await expect(page.locator('[data-slide-nav] li')).toHaveCount(await slides.count());
      await expect(page.locator('[data-slide-nav] li').first()).toHaveAttribute('data-active', '');
      // Підказка: поки видно банер cookie — схована; після вибору — видна до першої прокрутки
      const banner = page.locator('#cookie-banner');
      if (await banner.isVisible()) {
        await expect(page.locator('.swipe-hint')).toBeHidden();
        await banner.locator('[data-consent="necessary"]').click();
        await expect(banner).toBeHidden();
      }
      await expect(page.locator('.swipe-hint')).toBeVisible();
      await page.mouse.wheel(0, 500);
      await expect(page.locator('.swipe-hint')).toBeHidden();
    }
    await page.goto('/price');
    expect(await snapType(page)).toBe('none');
    await expect(page.locator('[data-slide-nav]')).toHaveCount(0);
  });

  test('1280 px — без snap, без крапок', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    expect(await snapType(page)).toBe('none');
    await expect(page.locator('[data-slide-nav]')).toBeHidden();
    await expect(page.locator('.swipe-hint')).toBeHidden();
  });

  test('prefers-reduced-motion: reduce — звичайна прокрутка', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    expect(await snapType(page)).toBe('none');
    await expect(page.locator('.swipe-hint')).toBeHidden();
  });

  test('без scroll-hijacking: прокрутка до довільної точки між слайдами не «доводиться»', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    // Середина довгого блоку (міні-прайс/форма): proximity не повинен тягнути до краю слайда
    const formTop = await page.locator('#lead-form').evaluate((e) => e.getBoundingClientRect().top + scrollY);
    const y = Math.round(formTop + 400);
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
    await page.waitForTimeout(400);
    expect(Math.abs((await page.evaluate(() => scrollY)) - y)).toBeLessThanOrEqual(2);
  });
});
