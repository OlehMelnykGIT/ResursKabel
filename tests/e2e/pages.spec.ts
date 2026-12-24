import { test, expect } from '@playwright/test';

/** Головна (блок D) і нові сторінки (блок E). */
test.describe('Головна й нові сторінки', () => {
  test('головна: факти, 3 ключові ціни з датою, ціни «від», без блоку відгуків', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('[data-loc="hero"]');
    await expect(hero.getByText('Оплата одразу')).toBeVisible();
    await expect(hero.getByText('Зважування при вас')).toBeVisible();
    await expect(hero.getByText('Безкоштовний вивіз від 300 кг')).toBeVisible();
    await expect(hero.locator('[data-price-id]')).toHaveCount(3);
    await expect(hero.locator('[data-prices-date]')).toContainText('Ціни оновлено');
    await expect(hero.getByRole('link', { name: 'Подзвонити' })).toHaveAttribute('href', /^tel:\+380/);
    const accept = page.locator('section[aria-labelledby="accept-title"]');
    await expect(accept.locator('li [data-price-cell="svc"]')).toHaveCount(5);
    await expect(accept.locator('li').getByText(/Купуємо: /)).toHaveCount(5);
    // Ціна на картці — позиція з «на_картці», а не найдешевша в групі.
    await expect(accept.getByText('Купуємо: Мідь', { exact: true })).toBeVisible();
    // Переробка (платить клієнт) не плутається з купівлею.
    await expect(accept.getByText(/оплачує клієнт/)).toBeVisible();
    await expect(accept.getByRole('link', { name: /Переробка вашого кабелю/ })).toHaveAttribute(
      'href',
      '/pererobka',
    );
    await expect(page.locator('#reviews-title')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Партія від підприємства' })).toHaveAttribute(
      'href',
      '/dlya-biznesu',
    );
  });

  test('давальницька переробка: група в формі вибрана, вихід і терміни — «Уточнимо за телефоном»', async ({
    page,
  }) => {
    await page.goto('/pererobka');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Давальницька переробка кабелю');
    await expect(page.getByText('від 20 грн/кг').first()).toBeVisible();
    await expect(page.getByText('Уточнимо за телефоном')).toHaveCount(2);
    await expect(page.locator('#lead-form select[name=group]')).toHaveValue('pererobka');
  });

  test('для бізнесу: документи на запит, форма з типом «Компанія»', async ({ page }) => {
    await page.goto('/ru/dlya-biznesu');
    await expect(page.getByText('Перечень документов предоставим по запросу.')).toBeVisible();
    const form = page.locator('#lead-form form[data-lead-form]');
    await expect(form.locator('input[name=clientType][value=company]')).toBeChecked();
    await form.locator('select[name=group]').selectOption('pryiom-kabeliu');
    await form.locator('[data-next]').click();
    await expect(form.locator('[data-company-field]')).toBeVisible();
  });

  test('для бізнесу: без підтвердження власника — ні «на рахунок», ні «безготівк»', async ({ page }) => {
    for (const url of ['/dlya-biznesu', '/ru/dlya-biznesu', '/']) {
      await page.goto(url);
      await expect(page.locator('main')).not.toContainText(/на (рахунок|счёт|счет)|безготівк|безналичн/i);
    }
  });
});
