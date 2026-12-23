/**
 * check:fast — content/videos.json проти public/video/:
 *   схема (обидві мови, унікальні id); src і poster існують; loop ≤ 3 МБ, reel ≤ 6 МБ, poster ≤ 300 КБ;
 *   немає сиріт у public/video/ і посилань на відсутні файли;
 *   hasAudio: false → у mp4 справді немає аудіодоріжки (бокс hdlr з типом «soun»; без ffprobe);
 *   moov на початку (+faststart): у перших 200 КБ є відеодоріжка «vide».
 */
import { existsSync, openSync, readFileSync, readSync, closeSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { videosSchema } from '../src/lib/videos-schema.ts';

const MB = 1024 * 1024;
export const LIMITS = { loop: 3 * MB, reel: 6 * MB, poster: 300 * 1024 };

/** Типи обробників доріжок mp4 (hdlr: 4 байти version/flags + 4 pre_defined, далі handler_type). */
export function mp4Handlers(file: string, bytes = 200 * 1024): string[] {
  const fd = openSync(file, 'r');
  const buf = Buffer.alloc(Math.min(bytes, statSync(file).size));
  readSync(fd, buf, 0, buf.length, 0);
  closeSync(fd);
  const out: string[] = [];
  for (let i = buf.indexOf('hdlr'); i !== -1; i = buf.indexOf('hdlr', i + 4)) {
    out.push(buf.toString('latin1', i + 12, i + 16));
  }
  return out;
}

export function checkVideos(manifest: unknown, publicDir: string, limits = LIMITS): string[] {
  const parsed = videosSchema.safeParse(manifest);
  if (!parsed.success) {
    return parsed.error.issues.map((i) => `videos.json ${i.path.join('.')}: ${i.message}`);
  }
  const errors: string[] = [];
  const referenced = new Set<string>();
  for (const v of parsed.data) {
    for (const [what, rel, max] of [
      ['src', v.src, limits[v.kind]],
      ['poster', v.poster, limits.poster],
    ] as const) {
      referenced.add(rel);
      const file = join(publicDir, rel);
      if (!existsSync(file)) {
        errors.push(`${v.id}: ${what} ${rel} — файлу немає в public/`);
        continue;
      }
      const size = statSync(file).size;
      if (size > max) {
        errors.push(`${v.id}: ${rel} — ${(size / MB).toFixed(2)} МБ, ліміт ${(max / MB).toFixed(2)} МБ`);
      }
    }
    const mp4 = join(publicDir, v.src);
    if (existsSync(mp4)) {
      const handlers = mp4Handlers(mp4);
      if (!handlers.includes('vide')) {
        errors.push(
          `${v.id}: ${v.src} — moov не на початку файлу (потрібен +faststart, інакше iOS чекає весь файл)`,
        );
      }
      if (!v.hasAudio && handlers.includes('soun')) {
        errors.push(`${v.id}: hasAudio: false, але в ${v.src} є аудіодоріжка`);
      }
    }
  }
  const dir = join(publicDir, 'video');
  if (existsSync(dir)) {
    for (const name of readdirSync(dir)) {
      if (name.startsWith('.')) continue;
      if (!referenced.has(`/video/${name}`))
        errors.push(`public/video/${name} — немає в content/videos.json (сирота)`);
    }
  }
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(import.meta.dirname, '..');
  const manifest = JSON.parse(readFileSync(join(root, 'content/videos.json'), 'utf8'));
  const errors = checkVideos(manifest, join(root, 'public'));
  if (errors.length) {
    console.error(`✗ Відео:\n${errors.map((e) => `  ${e}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`✓ Відео: ${manifest.length} записів, файли й розміри в нормі, аудіо немає`);
}
