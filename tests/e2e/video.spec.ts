import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * Відео (content/videos.json, src/scripts/video.ts): жодного .mp4 до прокрутки, кроки «Переробник…»,
 * стрічка роликів (телефон), reduced motion, /pererobka, клавіатура, axe.
 */
const mp4Log = (page: Page) => {
  const urls: string[] = [];
  page.on('request', (r) => {
    if (/\.mp4(\?|$)/.test(r.url())) urls.push(r.url().split('/').pop()!);
  });
  return urls;
};
const scrollToEl = (page: Page, sel: string) =>
  page.evaluate((s) => {
    const el = document.querySelector(s)!;
    window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 65, behavior: 'instant' });
  }, sel);
const acceptNecessary = (page: Page) =>
  page
    .locator('[data-consent="necessary"]')
    .click({ timeout: 2000 })
    .catch(() => {});
const playing = (page: Page, sel: string) =>
  page.locator(sel).evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0);

test.describe('Відео: перше завантаження', () => {
  test('до прокрутки — жодного .mp4; LCP — не <video>', async ({ page }) => {
    const mp4 = mp4Log(page);
    await page.addInitScript(() => {
      (window as unknown as { __lcp: string[] }).__lcp = [];
      new PerformanceObserver((l) => {
        for (const e of l.getEntries() as (PerformanceEntry & { element?: Element })[]) {
          (window as unknown as { __lcp: string[] }).__lcp.push(e.element?.tagName ?? '?');
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000);
    expect(mp4).toEqual([]);
    const lcp = await page.evaluate(() => (window as unknown as { __lcp: string[] }).__lcp);
    expect(lcp.length).toBeGreaterThan(0);
    expect(lcp.at(-1)).not.toBe('VIDEO');
  });
});

test.describe('Відео: «Переробник, а не перекупник»', () => {
  test('прокрутка → один mp4 (process-01); крок 03 → separation-01, попереднє без src', async ({ page }) => {
    const mp4 = mp4Log(page);
    await page.goto('/');
    await acceptNecessary(page);
    await scrollToEl(page, '[aria-labelledby="recycler-title"]');
    // Крок 01 — фото (2,5 с), далі автоперехід на 02 — process-01
    await expect.poll(() => mp4.length, { timeout: 8000 }).toBeGreaterThan(0);
    await page.waitForTimeout(800);
    expect(mp4).toEqual(['process-01-720.mp4']);
    await expect(page.locator('#step-tab-1')).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => playing(page, '#step-panel-1 video')).toBe(true);

    await page.locator('#step-tab-2').click();
    await expect(page.locator('#step-tab-2')).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => mp4.includes('separation-01-540.mp4')).toBe(true);
    expect(await page.locator('#step-panel-1 video').getAttribute('src')).toBeNull();
    await expect(page.locator('#step-panel-1')).toBeHidden();
    // Після дії людини автоперехід вимкнено
    await page.waitForTimeout(4500);
    await expect(page.locator('#step-tab-2')).toHaveAttribute('aria-selected', 'true');
  });

  test('клавіатура: Tab доходить до кроків, ← → перемикають', async ({ page }) => {
    await page.goto('/');
    await acceptNecessary(page);
    let onTab = false;
    for (let i = 0; i < 200 && !onTab; i++) {
      await page.keyboard.press('Tab');
      onTab = await page.evaluate(() => document.activeElement?.getAttribute('role') === 'tab');
    }
    expect(onTab).toBe(true);
    await expect(page.locator('#step-tab-0')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#step-tab-1')).toBeFocused();
    await expect(page.locator('#step-tab-1')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#step-tab-0')).toHaveAttribute('aria-selected', 'false');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#step-tab-3')).toHaveAttribute('aria-selected', 'true');
  });
});

test.describe('Відео: стрічка роликів (телефон)', () => {
  test.skip(({ isMobile }) => !isMobile, 'лише телефон');

  test('грає ролик на екрані, попередній — на паузі', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await acceptNecessary(page);
    const reels = page.locator('[data-reel] video');
    await expect(reels).toHaveCount(3);
    await scrollToEl(page, '[data-reel]:nth-child(1)');
    await expect.poll(() => playing(page, '[data-reel]:nth-child(1) video')).toBe(true);
    await scrollToEl(page, '[data-reel]:nth-child(2)');
    await expect.poll(() => playing(page, '[data-reel]:nth-child(2) video')).toBe(true);
    expect(await reels.nth(0).evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    // Тап — пауза; aria-pressed відбиває стан
    const toggle = page.locator('[data-reel]:nth-child(2) [data-reel-toggle]');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click({ position: { x: 100, y: 200 } });
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(await reels.nth(1).evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    // Кнопки дії в оверлеї
    const card = page.locator('[data-reel]:nth-child(2)');
    await expect(card.locator('a[href^="tel:"]')).toBeVisible();
    await expect(card.locator('[data-open-lead]')).toBeVisible();
    // Крапок SlideNav не більше 10
    expect(await page.locator('[data-slide-nav] li').count()).toBeLessThanOrEqual(10);
  });
});

test.describe('Відео: reduced motion', () => {
  test('жодне відео не грає, постери видно', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await acceptNecessary(page);
    await scrollToEl(page, '[aria-labelledby="recycler-title"]');
    await page.waitForTimeout(1500);
    await scrollToEl(page, '[data-reel]');
    await page.waitForTimeout(1500);
    const states = await page.locator('video[data-src]').evaluateAll((vs) =>
      (vs as HTMLVideoElement[]).map((v) => ({
        paused: v.paused,
        poster: !!(v.poster || v.dataset.poster),
      })),
    );
    expect(states.length).toBeGreaterThan(0);
    for (const s of states) expect(s).toEqual({ paused: true, poster: true });
    // Крок 01 не перемикається сам
    await expect(page.locator('#step-tab-0')).toHaveAttribute('aria-selected', 'true');
  });
});

test.describe('Відео: /pererobka', () => {
  test('reel-03 не грає до кліку; клік → грає з controls', async ({ page }) => {
    const mp4 = mp4Log(page);
    await page.goto('/pererobka');
    await acceptNecessary(page);
    const host = page.locator('[data-reel-inline]');
    const video = host.locator('video');
    await page.waitForTimeout(800);
    expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    expect(mp4).toEqual([]);
    await host.locator('[data-video-play]').click();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused && v.controls)).toBe(true);
    expect(mp4).toContain('reel-03-720.mp4');
    // «Як це виглядає»: 3 фонові відео з підписами
    await expect(page.locator('[aria-labelledby="tolling-looks"] figure')).toHaveCount(3);
  });
});

test.describe('Відео: доступність (axe)', () => {
  for (const path of ['/', '/pererobka']) {
    test(`${path}: без серйозних порушень`, async ({ page }) => {
      await page.goto(path);
      await acceptNecessary(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  }
});

test('постери не вантажаться на першому завантаженні (лише поруч з екраном)', async ({ page }) => {
  const posters: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/video/') && r.url().endsWith('.webp')) posters.push(r.url().split('/').pop()!);
  });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  expect(posters).toEqual([]);
  await scrollToEl(page, '[aria-labelledby="recycler-title"]');
  await expect.poll(() => posters.length).toBeGreaterThan(0);
});

test.describe('Відео без JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('замість порожніх прямокутників — постери (<noscript>)', async ({ page }) => {
    await page.goto('/');
    const imgs = page.locator('img[src^="/video/"][src$=".webp"]');
    // 3 відео кроків + 3 ролики
    await expect(imgs).toHaveCount(6);
    await imgs.last().scrollIntoViewIfNeeded();
    await expect(imgs.last()).toBeVisible();
    expect(await imgs.last().evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  });
});
