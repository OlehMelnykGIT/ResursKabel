import { test, expect, type Page } from '@playwright/test';

/**
 * Регресія 22.12: меню лежало в <header> з backdrop-filter і `fixed inset-0` рахувався від шапки —
 * після прокрутки було видно лише смугу 64 px. Меню має займати весь екран за будь-якої прокрутки.
 */
const VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 414, height: 896 },
];
const PAGES = ['/', '/price', '/ru'];
const SCROLL = 600;

/** Тап за координатами, як пальцем: locator.click() підкручує sticky-шапку «у видиму зону» і змінює scrollY. */
const tapAt = async (page: Page, sel: string) => {
  const b = (await page.locator(sel).boundingBox())!;
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
};

const scrollTo = (page: Page, y: number) =>
  page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);

test.describe('Мобільне меню на весь екран', () => {
  test.skip(({ isMobile }) => !isMobile, 'лише мобільний проєкт');

  for (const vp of VIEWPORTS) {
    for (const path of PAGES) {
      test(`${vp.width}×${vp.height} ${path}`, async ({ page }) => {
        await page.setViewportSize(vp);
        await page.goto(path);
        // На головній scroll-snap «доклацує» прокрутку до слайда — беремо фактичну позицію
        await scrollTo(page, SCROLL);
        await page.waitForTimeout(300);
        const y0 = await page.evaluate(() => window.scrollY);
        expect(y0).toBeGreaterThan(200);

        const opener = page.locator('[data-menu-open]');
        const menu = page.locator('#mobile-menu');
        await tapAt(page, '[data-menu-open]');
        await expect(menu).toBeVisible();
        await expect(opener).toHaveAttribute('aria-expanded', 'true');

        // Меню — прямий нащадок body і займає весь в'юпорт
        expect(await menu.evaluate((m) => m.parentElement === document.body)).toBe(true);
        const box = (await menu.boundingBox())!;
        expect(box.y).toBe(0);
        expect(Math.abs(box.height - vp.height)).toBeLessThanOrEqual(1);
        expect(Math.abs(box.width - vp.width)).toBeLessThanOrEqual(1);

        // Прокрутка меню донизу: останній пункт видно, сторінка під меню стоїть на місці
        await menu.evaluate((m) => m.scrollTo({ top: m.scrollHeight, behavior: 'instant' }));
        await expect(menu.locator('a[href]').last()).toBeInViewport();
        expect(await page.evaluate(() => -document.body.getBoundingClientRect().top)).toBe(y0);
        expect(await page.evaluate(() => getComputedStyle(document.body).position)).toBe('fixed');

        // Escape: закрито, фокус на гамбургері, позиція повернулась
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await expect(opener).toBeFocused();
        await expect(opener).toHaveAttribute('aria-expanded', 'false');
        expect(await page.evaluate(() => getComputedStyle(document.body).position)).toBe('static');
        await page.waitForTimeout(300);
        expect(Math.abs((await page.evaluate(() => window.scrollY)) - y0)).toBeLessThanOrEqual(1);

        // Перехід із меню: на новій сторінці body не заблокований
        await opener.click();
        const link = menu.locator('nav a[href^="/"]:not([aria-current])').first();
        const href = (await link.getAttribute('href'))!;
        await Promise.all([page.waitForURL((u) => u.pathname === href.split('#')[0]), link.click()]);
        expect(await page.evaluate(() => getComputedStyle(document.body).position)).toBe('static');
        await expect(page.locator('#mobile-menu')).toBeHidden();
      });
    }
  }

  test("cookie-банер схований, поки меню відкрите, і з'являється знову після закриття", async ({ page }) => {
    await page.goto('/');
    const banner = page.locator('#cookie-banner');
    await expect(banner).toBeVisible();
    await tapAt(page, '[data-menu-open]');
    await expect(page.locator('#mobile-menu')).toBeVisible();
    await expect(banner).toBeHidden();
    await page.locator('[data-menu-close]').click();
    await expect(banner).toBeVisible();
    // Меню не записує й не скидає вибір згоди
    expect(await page.evaluate(() => localStorage.getItem('rk-consent'))).toBeNull();
  });

  test('після «Назад» (bfcache) меню закрите, сторінка прокручується', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-menu-open]').click();
    const link = page.locator('#mobile-menu nav a[href^="/"]:not([aria-current])').first();
    const href = (await link.getAttribute('href'))!;
    await link.click();
    await page.waitForURL((u) => u.pathname === href);
    await page.goBack();
    await expect(page.locator('#mobile-menu')).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.body).position)).toBe('static');
  });
});
