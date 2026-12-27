import { test, expect } from '@playwright/test';

/** Головна (блок D) і нові сторінки (блок E). */
test.describe('Головна й нові сторінки', () => {
  test('головна: факти, 3 ключові ціни з датою, ціни «від», без блоку відгуків', async ({
    page,
    isMobile,
  }) => {
    await page.goto('/');
    const hero = page.locator('[data-loc="hero"]');
    await expect(hero.getByText('Оплата одразу')).toBeVisible();
    await expect(hero.getByText('Зважування при вас')).toBeVisible();
    await expect(hero.getByText('Безкоштовний вивіз від 300 кг')).toBeVisible();
    await expect(hero.locator('[data-price-id]')).toHaveCount(3);
    await expect(hero.locator('[data-prices-date]')).toContainText('Ціни оновлено');
    // На телефоні «Подзвонити» — у закріпленій панелі, у шапці сторінки її не дублюємо
    const call = page.locator(isMobile ? '[data-loc="sticky"]' : '[data-loc="hero"]');
    await expect(call.getByRole('link', { name: 'Подзвонити' })).toHaveAttribute('href', /^tel:\+380/);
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

  test('для бізнесу: умови власника, документи, форма з типом «Компанія»', async ({ page }) => {
    await page.goto('/dlya-biznesu');
    const terms = page.locator('section[aria-labelledby="biz-terms"]');
    for (const text of [
      'платник ПДВ',
      'Від 300 кг по всій Україні',
      'наступного дня після угоди',
      'До 5 т на добу',
      'фото зважування й відео завантаження',
      'на рахунок підприємства',
      'Акт приймання-передачі',
      'Рахунок-фактура',
      'довгострокові договори з підприємствами',
    ])
      await expect(terms).toContainText(text);
    await page.goto('/ru/dlya-biznesu');
    await expect(page.getByText('Акт приёма-передачи')).toBeVisible();
    const form = page.locator('#lead-form form[data-lead-form]');
    await expect(form.locator('input[name=clientType][value=company]')).toBeChecked();
    await form.locator('select[name=group]').selectOption('pryiom-kabeliu');
    await form.locator('[data-next]').click();
    await expect(form.locator('[data-company-field]')).toBeVisible();
  });

  test('постійним постачальникам: умови, ціни, форма з «Регулярно»', async ({ page }) => {
    for (const [ru, pickup] of [
      ['', 'за індивідуальною домовленістю'],
      ['/ru', 'по индивидуальной договорённости'],
    ] as const) {
      await page.goto(`${ru}/postiyni-postachalnyky`);
      await expect(page.locator('section[aria-labelledby="sup-terms"] li')).toHaveCount(4);
      await expect(page.locator('section[aria-labelledby="sup-how"]')).toContainText(pickup);
      // Про документи для приватних осіб — нічого (рішення власника 25.12.2026)
      await expect(page.locator('main')).not.toContainText(/документ/i);
      const prices = page.locator('section[aria-labelledby="sup-prices"]');
      await expect(prices.locator('[data-metal-links] a')).toHaveCount(4);
      await expect(prices.locator(`a[href="${ru}/price"]`)).toBeVisible();
      await expect(page.locator('#lead-form select[name=frequency]')).toHaveValue('regular');
    }
  });

  test('нові сторінки: без тверджень, яких власник не підтвердив; є в меню, підвалі й sitemap', async ({
    page,
    request,
  }) => {
    const sitemap = await (await request.get('/sitemap-0.xml')).text();
    for (const url of [
      '/dlya-biznesu',
      '/postiyni-postachalnyky',
      '/ru/dlya-biznesu',
      '/ru/postiyni-postachalnyky',
    ]) {
      await page.goto(url);
      await expect(page.locator('main')).not.toContainText(/сертифік|сертифиц|лаборатор/i);
      await expect(page.locator(`footer a[href="${url}"]`)).toHaveCount(1);
      await expect(page.locator(`#mobile-menu a[href="${url}"]`)).toHaveCount(1);
      expect(sitemap).toContain(`${url}</loc>`);
    }
  });
});
