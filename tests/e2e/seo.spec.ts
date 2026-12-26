import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import products from '../../content/products.json' with { type: 'json' };
import videos from '../../content/videos.json' with { type: 'json' };

/** SEO зібраних сторінок (dist-e2e): title, alt, заголовки роликів, мікророзмітка, внутрішні посилання. */
const DIST = 'dist-e2e';
const pages = readdirSync(DIST, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.html'))
  .map((f) => ({ f, html: readFileSync(join(DIST, f), 'utf8') }));
const html = (f: string) => pages.find((p) => p.f === f)!.html;
const main = (h: string) => h.slice(h.indexOf('<main'), h.indexOf('</main>'));
type Node = Record<string, unknown>;
const jsonLd = (h: string) =>
  [...h.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map(
    (m) => JSON.parse(m[1]!) as Node,
  );

test.beforeEach(({ isMobile }) => test.skip(isMobile, 'перевірка файлів — одного разу досить'));

test('title: 35–65 символів, без повторів', () => {
  const seen = new Map<string, string>();
  for (const p of pages) {
    const title = p.html
      .match(/<title>(.*?)<\/title>/s)![1]!
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
    expect(title.length, `${p.f}: «${title}»`).toBeGreaterThanOrEqual(35);
    expect(title.length, `${p.f}: «${title}»`).toBeLessThanOrEqual(65);
    expect(seen.get(title), `${p.f}: такий самий title`).toBeUndefined();
    seen.set(title, p.f);
  }
});

test('факти власника: жодних старих цифр, службових позначок і поради чистити кабель', () => {
  for (const p of pages) {
    expect(p.html, p.f).not.toMatch(/\{\{|OWNER/);
    expect(main(p.html), p.f).not.toMatch(/5\+|100\+|років досвіду|лет опыта/);
  }
  for (const [file, since, official] of [
    ['about.html', 'Працюємо з 2023 року', 'Працюємо офіційно як ТОВ'],
    ['ru/about.html', 'Работаем с 2023 года', 'Работаем официально как ООО'],
  ] as const) {
    expect(html(file)).toContain(since);
    expect(html(file)).toContain(official);
  }
  for (const f of [
    'tsina-midi',
    'tsina-aliuminiiu',
    'tsina-latuni',
    'tsina-kabeliu',
    'service/pryiom-kabeliu',
  ])
    expect(html(`${f}.html`), f).toMatch(/[Чч]истити чи випалювати його не треба/);
});

test('графік (content/schedule.json) — однаковий у мікророзмітці, підвалі й на «Контактах»', () => {
  const { days, from, to } = JSON.parse(readFileSync('content/schedule.json', 'utf8')) as Record<
    string,
    string
  >;
  const label = (l: string) =>
    (JSON.parse(readFileSync(`src/i18n/${l}.json`, 'utf8')) as { schedule: { days: Record<string, string> } })
      .schedule.days[days!]!;
  for (const f of ['index.html', 'ru.html', 'contacts.html', 'ru/contacts.html']) {
    const biz = jsonLd(html(f)).find((n) => n['@type'] === 'RecyclingCenter')!;
    const [hours] = biz.openingHoursSpecification as { dayOfWeek: string[]; opens: string; closes: string }[];
    expect(hours!.dayOfWeek, f).toHaveLength({ 'mo-su': 7, 'mo-sa': 6, 'mo-fr': 5 }[days!]!);
    expect([hours!.opens, hours!.closes], f).toEqual([from, to]);
    const footer = html(f).slice(html(f).indexOf('<footer'));
    expect(footer, f).toContain(`${label(f.startsWith('ru') ? 'ru' : 'uk')}, ${from}–${to}`);
  }
});

test('alt: кожне фото в <main> описане або декоративне (alt="" і aria-hidden)', () => {
  const bad: string[] = [];
  for (const p of pages)
    for (const [img] of main(p.html).matchAll(/<img\b[^>]*>/g)) {
      const decorative = /\salt(=""|\s|\/?>)/.test(img) && /aria-hidden="true"/.test(img);
      if (!/\salt="[^"]+"/.test(img) && !decorative) bad.push(`${p.f}: ${img.slice(0, 120)}`);
    }
  expect(bad).toEqual([]);
});

test('alt: у галереї товару кожне фото має свій опис', () => {
  const h = html('products/mashyna-dlya-zachystky-kabeliv-stryper-en21.html');
  const thumbs = h.slice(h.indexOf('data-gallery-item="0"', h.indexOf('data-gallery-item="0"') + 1));
  const alts = [...thumbs.slice(0, thumbs.indexOf('</ul>')).matchAll(/<img\b[^>]*\salt="([^"]+)"/g)].map(
    (m) => m[1],
  );
  expect(alts.length).toBe(8);
  expect(new Set(alts).size).toBe(alts.length);
});

test('ролики: h3 з назвою з videos.json', () => {
  const h3 = (h: string) => [...h.matchAll(/<h3\b[^>]*>([^<]*)<\/h3>/g)].map((m) => m[1]!.trim());
  const title = (id: string, lang: 'uk' | 'ru') => videos.find((v) => v.id === id)!.title[lang];
  for (const [file, lang, ids] of [
    ['index.html', 'uk', ['reel-03']],
    ['ru.html', 'ru', ['reel-03']],
    ['pererobka.html', 'uk', ['reel-01', 'reel-02', 'reel-03', 'separation-01', 'copper-01', 'granules-01']],
    [
      'ru/pererobka.html',
      'ru',
      ['reel-01', 'reel-02', 'reel-03', 'separation-01', 'copper-01', 'granules-01'],
    ],
  ] as const)
    for (const id of ids) expect(h3(html(file)), `${file}: ${id}`).toContain(title(id, lang));
});

test('RecyclingCenter: повний лише на головній і /contacts, інде — посилання @id', () => {
  const FULL = ['index.html', 'ru.html', 'contacts.html', 'ru/contacts.html'];
  for (const p of pages) {
    const nodes = jsonLd(p.html);
    const biz = nodes.filter((n) => n['@type'] === 'RecyclingCenter');
    if (FULL.includes(p.f)) {
      expect(biz, p.f).toHaveLength(1);
      for (const k of ['address', 'telephone', 'openingHoursSpecification', 'areaServed'])
        expect(biz[0]![k], `${p.f}: ${k}`).toBeTruthy();
      const ru = p.f.startsWith('ru');
      expect(biz[0]!.address, p.f).toEqual({
        '@type': 'PostalAddress',
        streetAddress: ru ? 'Молодёжная улица, 4В' : 'Молодіжна вулиця, 4В',
        addressLocality: ru ? 'Южноукраинск' : 'Південноукраїнськ',
        addressRegion: ru ? 'Николаевская область' : 'Миколаївська область',
        postalCode: '55002',
        addressCountry: 'UA',
      });
    } else {
      expect(biz, p.f).toHaveLength(0);
      const page = nodes.find((n) => n['@type'] === 'WebPage');
      expect(page?.publisher, p.f).toEqual({ '@id': 'https://resurskabel.com.ua/#business' });
    }
  }
});

test('внутрішні посилання: послуга ↔ прайс, /pererobka → /dlya-biznesu', () => {
  for (const ru of ['', 'ru/']) {
    const base = ru ? '/ru' : '';
    const price = main(html(`${ru}price.html`));
    const services = pages.filter((p) => new RegExp(`^${ru}service/`).test(p.f));
    expect(services).toHaveLength(5);
    for (const s of services) {
      const slug = s.f.split('/').pop()!.replace('.html', '');
      expect(main(s.html), s.f).toContain(`href="${base}/price#${slug}"`);
      expect(price, `прайс: група ${slug}`).toContain(`id="${slug}"`);
      expect(price, `прайс → ${slug}`).toContain(`href="${base}/service/${slug}"`);
    }
    expect(main(html(`${ru}pererobka.html`))).toContain(`href="${base}/dlya-biznesu"`);
  }
});

test('каталог обладнання: порядок — sort, далі як у content/products.json', () => {
  const want = products
    .filter((p) => p.is_published)
    .sort((a, b) => a.sort - b.sort)
    .map((p) => `/products/${p.slug}`);
  const got = [
    ...main(html('categories/recycle-cable-equipment.html')).matchAll(/href="(\/products\/[^"]+)"/g),
  ].map((m) => m[1]);
  expect([...new Set(got)]).toEqual(want);
});

test('форма: поле page — адреса сторінки, а не файла', () => {
  const page = (f: string) => /<input type="hidden" name="page" value="([^"]*)"/.exec(html(f))?.[1];
  expect(page('index.html')).toBe('/');
  expect(page('ru.html')).toBe('/ru');
  expect(page('price.html')).toBe('/price');
});
