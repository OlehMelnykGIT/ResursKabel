import { test, expect, type Page, type Locator } from '@playwright/test';
import sharp from 'sharp';

/**
 * Форма заявки (src/components/LeadForm.astro + src/scripts/lead-form.ts).
 * Збірка без PUBLIC_GAS_URL → тестовий режим. Для «бойової» відправки endpoint підміняється
 * на мок (https://gas.test/exec), запит перехоплюється через page.route.
 */
const MOCK = 'https://gas.test/exec';

/** Форма в тілі сторінки (не в модальному вікні) */
const pageForm = (page: Page): Locator => page.locator('main [data-lead-form][data-steps]').first();

async function bigJpeg(): Promise<Buffer> {
  // 4000×3000 з шумом — щоб JPEG вийшов великим і стиснення було видно
  const w = 4000;
  const h = 3000;
  const raw = Buffer.alloc(w * h * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 2654435761) % 251;
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } })
    .jpeg({ quality: 95 })
    .toBuffer();
}

test.describe('Форма заявки', () => {
  test('два кроки, помилка телефону під полем, тестовий режим', async ({ page }) => {
    const logs: string[] = [];
    page.on('console', (m) => logs.push(m.text()));
    await page.goto('/price');
    const form = pageForm(page);
    await form.scrollIntoViewIfNeeded();

    // Крок 1 видно, крок 2 — ні
    await expect(form.locator('select[name=group]')).toBeVisible();
    await expect(form.locator('input[name=phone]')).toBeHidden();
    await form.locator('select[name=group]').selectOption('pryiom-kabeliu');
    await form.locator('input[name=weight]').fill('300 кг');
    await form.locator('[data-next]').click();

    // Крок 2
    const phone = form.locator('input[name=phone]');
    await expect(phone).toBeVisible();
    await expect(form.locator('select[name=group]')).toBeHidden();
    await expect(phone).toHaveCSS('font-size', '16px');

    // Порожній телефон → текст помилки під полем, прив'язаний через aria-describedby
    await form.locator('[data-submit]').click();
    const err = form.locator('[data-phone-error]');
    await expect(err).toBeVisible();
    await expect(err).toHaveText('Вкажіть номер телефону');
    await expect(phone).toHaveAttribute('aria-invalid', 'true');
    const errId = await err.getAttribute('id');
    await expect(phone).toHaveAttribute('aria-describedby', new RegExp(`\\b${errId}\\b`));

    // Неповний номер
    await phone.fill('067123');
    await form.locator('[data-submit]').click();
    await expect(err).toContainText('+38 (0XX) XXX XX XX');

    // Компанія → з'являється поле назви
    await expect(form.locator('input[name=company]')).toBeHidden();
    await form.locator('input[name=clientType][value=company]').check();
    await expect(form.locator('input[name=company]')).toBeVisible();

    // Коректний номер → тестовий режим (PUBLIC_GAS_URL не задано)
    await phone.fill('');
    await phone.pressSequentially('671234567');
    await expect(phone).toHaveValue('+38 (067) 123 45 67');
    await expect(err).toBeHidden();
    await form.locator('[data-submit]').click();
    await expect(form.locator('[data-success]')).toContainText('Тестовий режим');
    expect(logs.some((l) => l.includes('[Тестовий режим]'))).toBe(true);
  });

  test('відправка в Apps Script: text/plain JSON, стиснення фото, UTM', async ({ page }) => {
    let body: Record<string, unknown> | null = null;
    let contentType = '';
    await page.route(`${MOCK}**`, async (route) => {
      contentType = route.request().headers()['content-type'] ?? '';
      body = JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '{"ok":true,"id":"RK-2026-0001"}',
      });
    });

    await page.goto('/?utm_source=google&utm_medium=cpc&utm_campaign=kabel');
    await page.goto('/price'); // UTM першого входу має зберегтись між сторінками
    const form = pageForm(page);
    await form.evaluate((f, url) => ((f as HTMLFormElement).dataset.endpoint = url), MOCK);

    await form.locator('select[name=group]').selectOption('pryiom-kolorovykh-metaliv');
    const original = await bigJpeg();
    await form
      .locator('input[type=file]')
      .setInputFiles({ name: 'kabel.jpg', mimeType: 'image/jpeg', buffer: original });
    await expect(form.locator('[data-photos-label]')).toContainText('1');
    await form.locator('select[name=frequency]').selectOption('regular');
    await form.locator('input[name=city]').fill('Бровари');
    await form.locator('input[name=pickup][value=yes]').check();
    await form.locator('[data-next]').click();
    await form.locator('input[name=phone]').pressSequentially('0501112233');
    await form.locator('input[name=name]').fill('Олег');
    await form.locator('[data-submit]').click();

    await expect(form.locator('[data-success]')).toContainText('Дякуємо');
    expect(contentType).toContain('text/plain');
    // Тіло — контракт API (apps-script/README.md → «Контракт API»)
    const b = body as unknown as {
      action: string;
      key: string;
      hp: string;
      phone: string;
      group: string;
      city: string;
      pickup: boolean;
      type: string;
      utm: Record<string, string>;
      lang: string;
      page: string;
      photos: { name: string; mime: string; data: string }[];
    };
    expect(b.action).toBe('lead');
    expect(typeof b.key).toBe('string');
    expect(b.hp).toBe('');
    expect(b.phone).toBe('+380501112233');
    expect(b.group).toBe('pryiom-kolorovykh-metaliv');
    expect(b.city).toBe('Бровари');
    expect(b.pickup).toBe(true);
    expect(b.type).toBe('person');
    // До змін у apps-script частота йде рядком у коментарі
    expect((body as { comment: string }).comment).toBe('Як часто здає: регулярно');
    expect(b.utm).toEqual({ source: 'google', medium: 'cpc', campaign: 'kabel', term: '', content: '' });
    expect(b.lang).toBe('uk');
    expect(b.page).toBe('/price');
    expect(b.photos[0]!.mime).toBe('image/jpeg');
    expect(Object.keys(b).sort()).toEqual([
      'action',
      'city',
      'comment',
      'company',
      'group',
      'hp',
      'key',
      'lang',
      'name',
      'page',
      'phone',
      'photos',
      'pickup',
      'product',
      'referrer',
      'submissionId',
      'turnstile',
      'type',
      'utm',
      'weight',
    ]);

    // Фото стиснуте: довша сторона ≤ 1600 px, JPEG, менше за оригінал
    expect(b.photos).toHaveLength(1);
    const img = Buffer.from(b.photos[0]!.data, 'base64');
    const meta = await sharp(img).metadata();
    expect(meta.format).toBe('jpeg');
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(1600);
    expect(img.length).toBeLessThan(original.length);
  });

  test('помилка сервера — повідомлення без перезавантаження', async ({ page }) => {
    await page.route(`${MOCK}**`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '{"ok":false,"error":"server"}',
      }),
    );
    await page.goto('/ru/price');
    const form = pageForm(page);
    await form.evaluate((f, url) => ((f as HTMLFormElement).dataset.endpoint = url), MOCK);
    await form.locator('[data-next]').click();
    await form.locator('input[name=phone]').pressSequentially('671234567');
    await form.locator('[data-submit]').click();
    await expect(form.locator('[data-form-error]')).toBeVisible();
    await expect(form.locator('[data-form-error]')).toContainText('Не удалось');
    // Готові посилання: подзвонити, Viber, Telegram
    const fb = form.locator('[data-form-fallback]');
    await expect(fb).toBeVisible();
    await expect(fb.locator('a[href^="tel:+380"]')).toBeVisible();
    await expect(fb.locator('a[href^="viber://"]')).toBeVisible();
    await expect(fb.locator('a[href*="t.me"]')).toBeVisible();
    await expect(page).toHaveURL(/\/ru\/price$/);
  });

  test('збій мережі — ті самі посилання; помилка телефону їх не показує', async ({ page }) => {
    let mode: 'abort' | 'phone' = 'abort';
    await page.route(`${MOCK}**`, (route) =>
      mode === 'abort'
        ? route.abort('failed')
        : route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: '{"ok":false,"error":"phone"}',
          }),
    );
    await page.goto('/price');
    const form = pageForm(page);
    await form.evaluate((f, url) => ((f as HTMLFormElement).dataset.endpoint = url), MOCK);
    await form.locator('[data-next]').click();
    await form.locator('input[name=phone]').pressSequentially('671234567');
    await form.locator('[data-submit]').click();
    await expect(form.locator('[data-form-fallback]')).toBeVisible();
    await expect(form.locator('[data-submit]')).toBeEnabled();
    mode = 'phone';
    await form.locator('[data-submit]').click();
    await expect(form.locator('[data-phone-error]')).toBeVisible();
    await expect(form.locator('[data-form-fallback]')).toBeHidden();
  });

  test('поки йде запит — «Надсилаємо… до 30 секунд», кнопка неактивна', async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route(`${MOCK}**`, async (route) => {
      await gate;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '{"ok":true,"id":"RK-2026-0001"}',
      });
    });
    await page.goto('/price');
    const form = pageForm(page);
    await form.evaluate((f, url) => ((f as HTMLFormElement).dataset.endpoint = url), MOCK);
    await form.locator('[data-next]').click();
    await form.locator('input[name=phone]').pressSequentially('671234567');
    await form.locator('[data-submit]').click();
    await expect(form.locator('[data-submit]')).toBeDisabled();
    await expect(form.locator('[data-submit-text]')).toContainText('до 30 секунд');
    release();
    await expect(form.locator('[data-success]')).toContainText('Дякуємо');
  });

  test('коди помилок API: rate і phone — свої повідомлення', async ({ page }) => {
    let reply = '{"ok":false,"error":"rate"}';
    await page.route(`${MOCK}**`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: reply }),
    );
    await page.goto('/price');
    const form = pageForm(page);
    await form.evaluate((f, url) => ((f as HTMLFormElement).dataset.endpoint = url), MOCK);
    await form.locator('[data-next]').click();
    await form.locator('input[name=phone]').pressSequentially('671234567');
    await form.locator('[data-submit]').click();
    await expect(form.locator('[data-form-error]')).toContainText('кілька заявок');
    reply = '{"ok":false,"error":"phone"}';
    await form.locator('[data-submit]').click();
    await expect(form.locator('[data-phone-error]')).toBeVisible();
  });

  test('без JavaScript усі поля видно одразу', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto('/price');
    const form = pageForm(page);
    await expect(form.locator('select[name=group]')).toBeVisible();
    await expect(form.locator('input[name=phone]')).toBeVisible();
    await expect(form.locator('[data-next]')).toBeHidden();
    await ctx.close();
  });
});
