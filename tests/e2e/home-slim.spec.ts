import { test, expect, type Page } from '@playwright/test';

/** Коротка головна: висота на телефоні, форма вище, закріплена панель, вибір аудиторії. */
const H = 844;
const acceptNecessary = (page: Page) =>
  page
    .locator('[data-consent="necessary"]')
    .click({ timeout: 2000 })
    .catch(() => {});

test.describe('Коротка головна', () => {
  test.skip(({ isMobile }) => !isMobile, "в'юпорти задаються в тесті");

  test('390×844: не довша за 10,5 екрана, форма починається не нижче 8-го', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: H });
    for (const path of ['/', '/ru']) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const { total, form } = await page.evaluate(() => ({
        total: document.documentElement.scrollHeight,
        form: document.querySelector('#lead-form')!.getBoundingClientRect().top + scrollY,
      }));
      expect(total / H, `${path}: висота в екранах`).toBeLessThanOrEqual(10.5);
      // 8-й екран — це від 7 до 8 висот
      expect(form / H, `${path}: початок форми`).toBeLessThan(8);
    }
  });

  test('карта між формою та FAQ, обладнання немає, один ролик, FAQ — 3 питання', async ({ page }) => {
    await page.goto('/');
    // Форма → карта України → FAQ
    await expect(
      page.locator('#lead-form ~ [data-ukraine-map] ~ [aria-labelledby="home-faq-title"]'),
    ).toHaveCount(1);
    await expect(page.locator('main a[href^="/products/"]')).toHaveCount(0);
    await expect(page.locator('footer a[href="/categories/recycle-cable-equipment"]').first()).toBeAttached();
    await expect(page.locator('[data-reel]')).toHaveCount(1);
    await expect(page.locator('[aria-labelledby="home-faq-title"] details')).toHaveCount(3);
  });

  test('закріплена панель: «Подзвонити» і «Оцінити за фото» — великі, месенджери — значки', async ({
    page,
  }) => {
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: H });
      await page.goto('/');
      await acceptNecessary(page);
      const bar = page.locator('[data-loc="sticky"]');
      const estimate = bar.getByRole('link', { name: 'Оцінити за фото' });
      const call = bar.getByRole('link', { name: 'Подзвонити' });
      await expect(call).toHaveAttribute('href', /^tel:/);
      for (const el of await bar.locator('a').all()) {
        const b = (await el.boundingBox())!;
        expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
        expect(b.x + b.width).toBeLessThanOrEqual(width);
        expect(await el.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
      }
      await expect(bar.getByRole('link', { name: 'Viber' })).toBeVisible();
      await expect(bar.getByRole('link', { name: 'Telegram' })).toBeVisible();
      await estimate.click();
      await expect(page.locator('#lead-dialog')).toBeVisible();
    }
  });

  test('підказка «Гортай» не перекриває ні тексту, ні кнопок', async ({ page }) => {
    for (const [width, height] of [
      [320, 568],
      [360, 640],
      [390, H],
      [768, 1024],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const path of ['/', '/ru']) {
        await page.goto(path);
        await acceptNecessary(page);
        await expect(page.locator('.swipe-hint')).toBeVisible();
        const covered = await page.evaluate(() => {
          const h = document.querySelector('.swipe-hint')!.getBoundingClientRect();
          const hits = (r: DOMRect) =>
            r.width > 0 && r.left < h.right && r.right > h.left && r.top < h.bottom && r.bottom > h.top;
          const out: string[] = [];
          const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          while (walk.nextNode()) {
            const n = walk.currentNode;
            if (!n.textContent!.trim() || n.parentElement!.closest('.swipe-hint, script, style, dialog'))
              continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            if ([...range.getClientRects()].some(hits)) out.push(n.textContent!.trim());
          }
          for (const el of document.querySelectorAll('main a, main button, [data-loc="sticky"]')) {
            if (hits(el.getBoundingClientRect())) out.push(el.textContent!.trim());
          }
          const inside = h.top >= 0 && h.bottom <= innerHeight && h.right <= innerWidth;
          return inside ? out : ['поза екраном'];
        });
        expect(covered, `${path} ${width}×${height}`).toEqual([]);
      }
    }
  });

  test('«Здаєте регулярно» → сторінка з формою «Регулярно»; «Підприємство» вмикає тип «Компанія»', async ({
    page,
  }) => {
    await page.goto('/');
    await acceptNecessary(page);
    await page.getByRole('link', { name: /Здаєте регулярно/ }).click();
    await expect(page).toHaveURL(/\/postiyni-postachalnyky$/);
    const form = page.locator('#lead-form form[data-lead-form]');
    await expect(form.locator('select[name=frequency]')).toHaveValue('regular');
    await form.locator('select[name=frequency]').selectOption('company');
    await expect(form.locator('input[name=clientType][value=company]')).toBeChecked();
  });
});
