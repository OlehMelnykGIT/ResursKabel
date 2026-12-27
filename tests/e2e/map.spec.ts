import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import site from '../../content/site.json' with { type: 'json' };
import uk from '../../src/i18n/uk.json' with { type: 'json' };

/** Карта України (UkraineMap): місто → картка з контактами → «Усі контакти». */
const PRIMARY_TEL = 'tel:+' + site.phones[0]!.replace(/\D/g, '');
/** Прокрутка до карти й очікування її скрипта (вантажиться динамічно, коли блок поруч) */
const toMap = async (page: Page) => {
  await page.evaluate(() => {
    const el = document.querySelector('[data-ukraine-map]')!;
    window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 65, behavior: 'instant' });
  });
  await page.waitForSelector('[data-ukraine-map][data-map-ready]', { state: 'attached' });
};
const acceptNecessary = (page: Page) =>
  page
    .locator('[data-consent="necessary"]')
    .click({ timeout: 2000 })
    .catch(() => {});
const card = (page: Page) => page.locator('[data-map-card]');

test.describe('Карта України', () => {
  test('скрипт карти вантажиться лише поруч з картою', async ({ page }) => {
    const chunks: string[] = [];
    page.on('request', (r) => {
      if (/ukraine-map/.test(r.url())) chunks.push(r.url());
    });
    await page.goto('/contacts');
    await page.waitForLoadState('networkidle');
    expect(chunks).toEqual([]);
    await toMap(page);
    expect(chunks.length).toBeGreaterThan(0);
  });

  test('390 px: «Київ» → картка з основним номером; «Оцінити» підставляє місто; «Усі контакти» → #contacts', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'телефон');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/contacts');
    await acceptNecessary(page);
    await toMap(page);
    await page.locator('[data-map-list] [data-city="kyiv"]').click();
    await expect(card(page)).toBeVisible();
    await expect(card(page).locator('#map-card-title')).toHaveText('Київ');
    await expect(card(page).locator('[data-map-card-text]')).toHaveText(uk.map.cityText);
    await expect(card(page).locator('a[href^="tel:"]')).toHaveAttribute('href', PRIMARY_TEL);
    // Картка над MobileCTA: «Усі контакти» видно й можна натиснути
    await expect(card(page).locator('[data-map-contacts]')).toBeInViewport();
    await expect(page.locator('.map-city[data-city="kyiv"]')).toHaveAttribute('aria-pressed', 'true');
    // Маршрут від бази намальовано
    expect(await page.locator('[data-map-route]').getAttribute('d')).toMatch(/^M[\d.]+,[\d.]+Q/);

    await card(page).locator('[data-map-estimate]').click();
    const dialog = page.locator('#lead-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('input[name=city]')).toHaveValue('Київ');
    await dialog.locator('[data-close-lead]').click();

    await page.locator('[data-map-list] [data-city="odesa"]').click();
    await card(page).locator('[data-map-contacts]').click();
    await expect(card(page)).toBeHidden();
    await expect(page.locator('#contacts')).toBeInViewport();
    await expect(page.locator('#contacts')).toHaveAttribute('data-contacts-flash', '');
  });

  test('клік по місту до завантаження скрипта: картка відкривається, щойно скрипт завантажився', async ({
    page,
  }) => {
    // Затримуємо chunk карти, доки не натиснемо місто
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route(/ukraine-map\.[\w-]+\.js/, async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto('/contacts');
    await acceptNecessary(page);
    await page.locator('[data-map-list] [data-city="kyiv"]').click();
    await expect(page.locator('[data-ukraine-map]')).not.toHaveAttribute('data-map-ready', '');
    await expect(card(page)).toBeHidden();
    release();
    await expect(card(page)).toBeVisible();
    await expect(card(page).locator('#map-card-title')).toHaveText('Київ');
  });

  test('збій завантаження скрипта: повторна спроба через 2 с — карта працює повністю', async ({ page }) => {
    let hits = 0;
    await page.route(/ukraine-map\.[\w-]+\.js/, (route) =>
      ++hits === 1 ? route.abort('connectionfailed') : route.continue(),
    );
    await page.goto('/contacts');
    await acceptNecessary(page);
    await page.locator('[data-map-list] [data-city="kyiv"]').click();
    await expect(page.locator('[data-ukraine-map]')).toHaveAttribute('data-map-ready', '', {
      timeout: 10_000,
    });
    expect(hits).toBe(2);
    await expect(card(page).locator('#map-card-title')).toHaveText('Київ');
  });

  test('скрипт не завантажився двічі: список міст відкриває картку з контактами', async ({ page }) => {
    let hits = 0;
    await page.route(/ukraine-map\.[\w-]+\.js/, (route) => {
      hits++;
      return route.abort('connectionfailed');
    });
    await page.goto('/contacts');
    await acceptNecessary(page);
    await page.locator('[data-map-list] [data-city="kyiv"]').click();
    await expect(page.locator('[data-ukraine-map]')).toHaveAttribute('data-map-basic', '', {
      timeout: 10_000,
    });
    await expect(card(page).locator('#map-card-title')).toHaveText('Київ');
    await expect(card(page).locator('a[href^="tel:"]')).toHaveAttribute('href', PRIMARY_TEL);
    await page.keyboard.press('Escape');
    await expect(card(page)).toBeHidden();
    const odesa = page.locator('[data-map-list] [data-city="odesa"]');
    await odesa.click();
    await expect(card(page).locator('#map-card-title')).toHaveText('Одеса');
    await expect(odesa).toHaveAttribute('aria-pressed', 'true');
    await card(page).locator('[data-map-estimate]').click();
    await expect(page.locator('#lead-dialog input[name=city]')).toHaveValue('Одеса');
    expect(hits).toBe(2);
  });

  test('тап по карті біля міста відкриває найближче велике місто', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'телефон');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/contacts');
    await acceptNecessary(page);
    await toMap(page);
    const dot = page.locator('.map-city[data-city="kharkiv"] .map-dot');
    await expect(dot).toBeVisible();
    const b = (await dot.boundingBox())!;
    // На 15 px убік від точки — у зоні тапу 44 px
    await page.mouse.click(b.x + b.width / 2 + 15, b.y + b.height / 2);
    await expect(card(page).locator('#map-card-title')).toHaveText('Харків');
  });

  test('клавіатура: Tab доходить до «Львів», Enter відкриває, Escape закриває й повертає фокус', async ({
    page,
  }) => {
    await page.goto('/contacts');
    await acceptNecessary(page);
    await toMap(page);
    await page.waitForFunction(() => document.querySelector('[data-ukraine-map][data-map-on]'));
    let onLviv = false;
    for (let i = 0; i < 400 && !onLviv; i++) {
      await page.keyboard.press('Tab');
      onLviv = await page.evaluate(
        () => (document.activeElement as HTMLElement | null)?.dataset?.city === 'lviv',
      );
    }
    expect(onLviv).toBe(true);
    await page.keyboard.press('Enter');
    await expect(card(page)).toBeVisible();
    await expect(card(page).locator('#map-card-title')).toHaveText('Львів');
    await page.keyboard.press('Escape');
    await expect(card(page)).toBeHidden();
    expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.city)).toBe(
      'lviv',
    );
  });

  test('reduced motion: без малювання — карта й картка одразу', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/contacts');
    await acceptNecessary(page);
    await toMap(page);
    await expect(page.locator('.map-city[data-city="kyiv"]')).toHaveCSS('opacity', '1');
    await page.locator('[data-map-list] [data-city="kyiv"]').click();
    await expect(card(page)).toHaveClass(/is-instant/);
    expect(await page.locator('[data-map-truck]').evaluate((c) => getComputedStyle(c).opacity)).toBe('0');
  });

  test('без JS: контур і всі міста видно, список міст — текст', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto('/contacts');
    await expect(page.locator('.map-city[data-city="kyiv"]')).toHaveCSS('opacity', '1');
    await expect(page.locator('[data-map-list] li')).toHaveCount(29);
    await ctx.close();
  });

  test('головна: місто на карті → картка; «Усі контакти» веде на /contacts; телефон — кнопка «Усі міста»', async ({
    page,
    isMobile,
  }) => {
    for (const [path, contacts] of [
      ['/', '/contacts'],
      ['/ru', '/ru/contacts'],
    ] as const) {
      await page.goto(path);
      await acceptNecessary(page);
      await toMap(page);
      const all = page.locator(`[data-ukraine-map] a[href="${contacts}#map-title"]`);
      if (isMobile) {
        await expect(all).toBeVisible();
        await expect(page.locator('[data-map-list]')).toBeHidden();
        await page.locator('.map-city[data-city="kyiv"] .map-dot').click();
      } else {
        await expect(all).toBeHidden();
        await page.locator('[data-map-list] [data-city="kyiv"]').click();
      }
      await expect(card(page)).toBeVisible();
      await expect(card(page).locator('a[href^="tel:"]')).toHaveAttribute('href', PRIMARY_TEL);
      await card(page).locator('[data-map-contacts]').click();
      await expect(page).toHaveURL(new RegExp(`${contacts}#contacts$`));
    }
  });

  test('JSON-LD LocalBusiness: areaServed з містами', async ({ page }) => {
    await page.goto('/');
    const ld = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((s) => s.map((x) => JSON.parse(x.textContent!)));
    const biz = ld.flat().find((x) => /LocalBusiness|RecyclingCenter/.test(JSON.stringify(x['@type'])));
    const names = (biz.areaServed as { name: string }[]).map((a) => a.name);
    expect(names).toContain('Україна');
    expect(names).toContain('Київ');
    expect(names).toContain('Південноукраїнськ');
  });

  test('/contacts: карта є, «Усі контакти» веде до блоку з телефонами; axe без серйозних порушень', async ({
    page,
  }) => {
    await page.goto('/contacts');
    await acceptNecessary(page);
    await expect(page.locator('[data-ukraine-map]')).toHaveCount(1);
    await toMap(page);
    // axe — до «Усі контакти»: мідна підсвітка номерів (1,5 с) навмисно яскрава
    const { violations } = await new AxeBuilder({ page }).analyze();
    await page.locator('[data-map-list] [data-city="lviv"]').click();
    await card(page).locator('[data-map-contacts]').click();
    await expect(page.locator('#contacts')).toBeInViewport();
    const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });
});
