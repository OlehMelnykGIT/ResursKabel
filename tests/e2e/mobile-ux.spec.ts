import { test, expect } from '@playwright/test';

/** Блок F: прайс картками на телефоні, «Оцінити» біля позиції, один основний номер. */
test.describe('Мобільний UX і контакти', () => {
  test('прайс: картки до 768 px, таблиця від 768 px; «Оцінити» відкриває форму з групою', async ({
    page,
    isMobile,
  }) => {
    await page.goto('/price');
    const metals = page.locator('[data-group="pryiom-kolorovykh-metaliv"]');
    const card = metals.locator('li[data-price-row]').first();
    const table = metals.locator('table');
    if (isMobile) {
      await expect(card).toBeVisible();
      await expect(table).toBeHidden();
    } else {
      await expect(card).toBeHidden();
      await expect(table).toBeVisible();
    }
    await page
      .getByRole('button', { name: 'Лише необхідні' })
      .click()
      .catch(() => {});
    await page.getByRole('link', { name: 'Оцінити: Латунь' }).locator('visible=true').click();
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('select[name=group]')).toHaveValue('pryiom-kolorovykh-metaliv');
  });

  test('пошук фільтрує й картки, й таблицю', async ({ page }) => {
    await page.goto('/price');
    await page.locator('[data-price-search]').fill('латунь');
    const visibleRows = page.locator('[data-price-row]').locator('visible=true');
    await expect(visibleRows.first()).toBeVisible();
    for (const name of await visibleRows.allTextContents()) expect(name.toLowerCase()).toContain('латун');
  });

  test('один основний номер; обидва — лише на «Контактах»; статус графіка видно', async ({ page }) => {
    await page.goto('/');
    const tels = await page
      .locator('a[href^="tel:"]')
      .evaluateAll((a) => [...new Set(a.map((x) => x.getAttribute('href')))]);
    expect(tels).toHaveLength(1);
    await expect(page.locator('[data-work-status]').first()).toBeVisible();
    await expect(page.locator('[data-work-status]').first()).toHaveText(
      /Зараз працюємо|Відповімо (завтра )?о 08:00/,
    );
    await page.goto('/contacts');
    const all = await page
      .locator('main a[href^="tel:"]')
      .evaluateAll((a) => [...new Set(a.map((x) => x.getAttribute('href')))]);
    expect(all.length).toBeGreaterThanOrEqual(2);
    await expect(page.locator('main a[href^="https://wa.me/"]').first()).toBeVisible();
  });
});
