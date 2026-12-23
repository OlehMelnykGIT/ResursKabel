/**
 * Після `astro build`: видаляє з dist/_astro зображення, на які немає посилань
 * у HTML/CSS/JS/XML/webmanifest (Astro емітить оригінали всіх імпортованих фото,
 * навіть якщо на сторінках використовуються лише оптимізовані AVIF/WebP-варіанти).
 * Лише dist/_astro: public/video/* (відео й постери з content/videos.json) не чіпає.
 */
import { readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { join, extname } from 'node:path';

const DIST = join(import.meta.dirname, '..', process.env.PLAYWRIGHT === '1' ? 'dist-e2e' : 'dist');
const ASSETS = join(DIST, '_astro');
const IMG = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.svg']);
const TEXT = new Set(['.html', '.css', '.js', '.xml', '.webmanifest', '.json', '.txt']);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

// Шукаємо кожне ім'я файлу як підрядок (у сирому та URL-кодованому вигляді):
// імена зі старого сайту бувають із пробілами й дужками — регулярка по URL їх ламала.
const corpus = walk(DIST)
  .filter((f) => TEXT.has(extname(f)))
  .map((f) => readFileSync(f, 'utf8'))
  .join('\n');
const isReferenced = (name: string) =>
  [name, encodeURI(name), encodeURIComponent(name)].some((v) => corpus.includes(`_astro/${v}`));

let removed = 0;
let bytes = 0;
for (const name of readdirSync(ASSETS)) {
  if (!IMG.has(extname(name).toLowerCase())) continue;
  if (isReferenced(name)) continue;
  const p = join(ASSETS, name);
  bytes += statSync(p).size;
  unlinkSync(p);
  removed++;
}
console.log(
  `prune-assets: видалено ${removed} невикористаних зображень (${(bytes / 1048576).toFixed(1)} МБ)`,
);
