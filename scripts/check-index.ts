/**
 * Чи готовий сайт до індексації в Google.
 *   npm run check:index                              збірка dist/ (входить у npm run build)
 *   npm run check:index -- https://resurskabel.com.ua   те саме на живому сайті + коди й заголовки
 *
 * Кожна сторінка: або noindex і не в sitemap, або в sitemap з canonical на себе, взаємними hreflang (uk, ru,
 * x-default), одним <h1>, власними title й description, правильною мікророзміткою й хоча б одним посиланням
 * з іншої сторінки. Живий сайт: сторінки 200 без редіректів, robots.txt пускає, а X-Robots-Tag: noindex
 * є лише там, де домен не робочий (тестовий піддомен).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as cheerio from 'cheerio';
import { robotsAllows } from './lib/robots';

const SITE = 'https://resurskabel.com.ua';
const DIST = join(import.meta.dirname, '..', 'dist');
const live = process.argv[2] ? new URL(process.argv[2]).origin : '';

const errors: string[] = [];
const fail = (page: string, msg: string) => errors.push(`${page}: ${msg}`);

interface Page {
  /** Канонічний шлях: /, /ru/, /price */
  path: string;
  $: cheerio.CheerioAPI;
  noindex: boolean;
}
const parse = (path: string, html: string): Page => {
  const $ = cheerio.load(html);
  return { path, $, noindex: /noindex/.test($('meta[name=robots]').attr('content') ?? '') };
};
const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
const pathOf = (url: string) => decodeURIComponent(new URL(url, SITE).pathname);

const alternates = ({ $ }: Page) =>
  Object.fromEntries(
    $('link[rel=alternate][hreflang]')
      .toArray()
      .map((el) => [$(el).attr('hreflang')!, $(el).attr('href')!]),
  );

const pages = new Map<string, Page>();
let inSitemap: string[];
let robots: string;

if (live) {
  const get = (path: string) =>
    fetch(live + path, { redirect: 'manual', signal: AbortSignal.timeout(30_000) });
  const text = async (path: string) => {
    const r = await get(path);
    if (r.status !== 200) fail(path, `HTTP ${r.status}, очікувалось 200`);
    return r.text();
  };
  robots = await text('/robots.txt');
  const maps = await Promise.all(locs(await text('/sitemap-index.xml')).map((u) => text(pathOf(u))));
  inSitemap = maps.flatMap(locs);
  const production = /^https:\/\/resurskabel\.com\.ua$/.test(live);
  for (const url of inSitemap) {
    const path = pathOf(url);
    const r = await get(path);
    if (r.status !== 200) {
      fail(path, `HTTP ${r.status}, очікувалось 200`);
      continue;
    }
    const closed = /noindex/i.test(r.headers.get('x-robots-tag') ?? '');
    if (production && closed) fail(path, 'сервер закриває сторінку від Google (X-Robots-Tag: noindex)');
    if (!production && !closed) fail(path, 'тестовий сайт відкрито для Google (немає X-Robots-Tag: noindex)');
    pages.set(path, parse(path, await r.text()));
  }
} else {
  if (!existsSync(DIST)) {
    console.error('check-index: немає dist/ — спершу npm run build');
    process.exit(1);
  }
  const read = (f: string) => readFileSync(join(DIST, f), 'utf8');
  for (const f of readdirSync(DIST, { recursive: true, encoding: 'utf8' })) {
    if (!f.endsWith('.html')) continue;
    const path = f === 'index.html' ? '/' : f === 'ru.html' ? '/ru/' : `/${f.replace(/\.html$/, '')}`;
    pages.set(path, parse(path, read(f)));
  }
  robots = read('robots.txt');
  inSitemap = locs(read('sitemap-index.xml')).flatMap((u) => locs(read(pathOf(u).slice(1))));
}

if (!robots.includes(`Sitemap: ${SITE}/sitemap-index.xml`)) fail('/robots.txt', 'немає адреси sitemap');

const listed = new Set(inSitemap.map(pathOf));
for (const bot of ['Googlebot', 'bingbot']) {
  const shut = [...listed].filter((p) => !robotsAllows(robots, bot, p));
  if (shut.length)
    fail('/robots.txt', `не пускає ${bot}: ${shut.slice(0, 3).join(', ')} (сторінок ${shut.length})`);
}
if (listed.size !== inSitemap.length) fail('sitemap', 'адреси повторюються');
for (const url of inSitemap) {
  if (!url.startsWith(`${SITE}/`)) fail('sitemap', `чужий домен: ${url}`);
  if (!pages.has(pathOf(url))) fail('sitemap', `немає сторінки ${url}`);
}

if (!live) {
  // hreflang у sitemap — ті самі, що й на сторінці
  const xml = cheerio.load(readFileSync(join(DIST, 'sitemap-0.xml'), 'utf8'), { xml: true });
  for (const el of xml('url').toArray()) {
    const path = pathOf(xml(el).children('loc').text());
    const inMap = xml(el)
      .children('xhtml\\:link')
      .toArray()
      .map((l) => `${xml(l).attr('hreflang')} ${xml(l).attr('href')}`);
    const page = pages.get(path);
    const onPage = page && Object.entries(alternates(page)).map(([l, href]) => `${l} ${href}`);
    if (onPage && inMap.sort().join() !== onPage.sort().join())
      fail(path, 'hreflang у sitemap не такі, як на сторінці');
  }
}

const linked = new Map<string, Set<string>>();
const seen = { title: new Map<string, string>(), description: new Map<string, string>() };

for (const page of pages.values()) {
  const { path, $, noindex } = page;
  if (noindex) {
    if (listed.has(path)) fail(path, 'noindex, але є в sitemap');
    continue;
  }
  if (!listed.has(path)) fail(path, 'відкрита для Google, але не в sitemap');

  const canonical = $('link[rel=canonical]').attr('href');
  if (canonical !== SITE + path) fail(path, `canonical ${canonical}, очікувалось ${SITE + path}`);

  const alt = alternates(page);
  const lang = $('html').attr('lang')!.slice(0, 2);
  if (alt[lang] !== canonical) fail(path, `hreflang ${lang} не вказує на саму сторінку`);
  if (alt['x-default'] !== alt.uk) fail(path, 'hreflang x-default — не українська версія');
  for (const l of ['uk', 'ru']) {
    const other = alt[l] ? pages.get(pathOf(alt[l])) : undefined;
    if (!other) fail(path, `hreflang ${l}: немає сторінки ${alt[l]}`);
    else if (alternates(other)[lang] !== canonical)
      fail(path, `hreflang ${l}: ${other.path} не посилається назад`);
  }

  const h1 = $('h1').length;
  if (h1 !== 1) fail(path, `<h1>: ${h1}, має бути один`);
  for (const [k, value] of [
    ['title', $('head > title').text().trim()],
    ['description', ($('meta[name=description]').attr('content') ?? '').trim()],
  ] as const) {
    if (!value) fail(path, `немає ${k}`);
    else if (seen[k].has(value)) fail(path, `${k} такий самий, як у ${seen[k].get(value)}`);
    else seen[k].set(value, path);
  }
  const description = $('meta[name=description]').attr('content') ?? '';
  if (description.length < 70 || description.length > 160)
    fail(path, `description ${description.length} символів, треба 70–160`);

  for (const el of $('script[type="application/ld+json"]').toArray()) {
    try {
      const node = JSON.parse($(el).text());
      if (!node['@context'] || !node['@type']) fail(path, 'мікророзмітка без @context або @type');
    } catch {
      fail(path, 'мікророзмітка — не JSON');
    }
  }
  for (const el of $('a[href^="/"]').toArray()) {
    const to = pathOf($(el).attr('href')!).replace(/^\/ru$/, '/ru/');
    if (to !== path) linked.set(to, (linked.get(to) ?? new Set()).add(path));
  }
}
for (const path of listed) if (!linked.has(path)) fail(path, 'на сторінку немає жодного посилання з сайту');

const closed = [...pages.values()].filter((p) => p.noindex).map((p) => p.path);
console.log(
  `check-index${live ? ` ${live}` : ''}: у sitemap ${listed.size}` +
    (closed.length ? `, закриті від пошуку: ${closed.join(', ')}` : ''),
);
if (errors.length) {
  console.error(`✗ Помилки (${errors.length}):\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log('✓ Усі сторінки готові до індексації');
