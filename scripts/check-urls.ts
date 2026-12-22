/**
 * Перевірка URL після збірки:
 *  1. кожна адреса старого сайту (content/legacy_urls.json → old_site_urls) або є сторінкою в dist/,
 *     або має 301-редірект на сторінку, яка існує;
 *  2. кожна ціль редіректу існує;
 *  3. усі внутрішні посилання (href="/…") у dist/*.html ведуть на існуючі файли або редіректи;
 *  4. у dist/ немає службових сторінок /dev.
 * Друкує звіт; код виходу 1, якщо є помилки.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { buildRedirects, matchRedirect } from './redirects';

const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');

if (!existsSync(DIST)) {
  console.error('check-urls: немає dist/ — спершу npm run build');
  process.exit(1);
}

/** Шлях сайту → файл у dist (так само, як переписує .htaccess) */
function fileFor(path: string): string | null {
  const clean = decodeURIComponent(path.split(/[?#]/)[0] ?? '');
  if (clean === '/' || clean === '') return 'index.html';
  if (clean === '/ru/' || clean === '/ru') return 'ru.html';
  if (/^\/(ru\/)?404$/.test(clean)) return clean.startsWith('/ru') ? 'ru/404.html' : '404.html';
  const p = clean.replace(/^\/+/, '');
  if (!p.endsWith('/') && existsSync(join(DIST, p)) && statSync(join(DIST, p)).isFile()) return p;
  const html = `${p.replace(/\/$/, '')}.html`;
  if (existsSync(join(DIST, html))) return html;
  return null;
}

const rules = buildRedirects();
const errors: string[] = [];
const rows: string[] = [];

// 1. Старі адреси
const legacy = JSON.parse(readFileSync(join(ROOT, 'content/legacy_urls.json'), 'utf8')) as {
  old_site_urls: string[];
  existing_redirects_old_to_new: Record<string, string>;
};
let pages = 0;
let redirected = 0;
for (const url of legacy.old_site_urls) {
  const file = fileFor(url);
  if (file) {
    pages++;
    rows.push(`  200  ${url.padEnd(90)} → dist/${file}`);
    continue;
  }
  const r = matchRedirect(url, rules);
  if (r && fileFor(r.target)) {
    redirected++;
    rows.push(`  301  ${url.padEnd(90)} → ${r.target}  (${r.note})`);
  } else {
    errors.push(`Стара адреса без сторінки і без робочого редіректу: ${url}${r ? ` → ${r.target}` : ''}`);
  }
}

// 2. Цілі редіректів
for (const r of rules) {
  if (r.target.includes('$')) continue;
  if (!fileFor(r.target)) errors.push(`Ціль редіректу не існує: ${r.pattern} → ${r.target}`);
}
// Старі редіректи з legacy_urls.json — повна перевірка
for (const from of Object.keys(legacy.existing_redirects_old_to_new)) {
  const path = from.includes('/') ? `/${from}` : `/${from}`;
  const r = matchRedirect(path, rules);
  if (!r) errors.push(`Старий редірект не перенесено: ${from}`);
}

// 3. Внутрішні посилання
function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (name.endsWith('.html')) yield full;
  }
}
const broken = new Map<string, Set<string>>();
let linkCount = 0;
for (const file of walk(DIST)) {
  const html = readFileSync(file, 'utf8');
  for (const m of html.matchAll(/\shref="(\/[^"]*)"/g)) {
    const href = (m[1] ?? '').replace(/&amp;/g, '&');
    if (href.startsWith('//')) continue;
    linkCount++;
    if (fileFor(href)) continue;
    const r = matchRedirect(href, rules);
    if (r && fileFor(r.target)) continue;
    const set = broken.get(href) ?? new Set<string>();
    set.add(relative(DIST, file));
    broken.set(href, set);
  }
}
for (const [href, files] of broken) {
  errors.push(`Бите посилання ${href} (у ${[...files].slice(0, 3).join(', ')}${files.size > 3 ? '…' : ''})`);
}

// 5. Видимий текст без службового «|» (склеєні рядки перекладу / бейджі «значення|підпис»).
//    Без <head> (там «Прайс | Ресурс Кабель» у <title> — це нормально), скриптів, стилів і атрибутів.
for (const file of walk(DIST)) {
  const html = readFileSync(file, 'utf8');
  const body = html.slice(Math.max(0, html.indexOf('<body')));
  const text = body
    .replace(/<(script|style|template|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ');
  const i = text.indexOf('|');
  if (i >= 0)
    errors.push(
      `Символ «|» у тексті сторінки ${relative(DIST, file)}: «…${text.slice(Math.max(0, i - 60), i + 60).trim()}…»`,
    );
}

// 4. Службові сторінки не потрапляють у продакшн
if (existsSync(join(DIST, 'dev')))
  errors.push('dist/dev існує — службові сторінки потрапили в збірку (PUBLIC_DEV_PAGES?)');

console.log('check-urls: адреси старого сайту');
console.log(rows.join('\n'));
console.log(
  `\nСторінок: ${pages}, редіректів: ${redirected}, усього старих адрес: ${legacy.old_site_urls.length}; ` +
    `правил редіректу: ${rules.length}; внутрішніх посилань перевірено: ${linkCount}`,
);
if (errors.length) {
  console.error(`\n✗ Помилки (${errors.length}):\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log('✓ Усі адреси на місці');
