import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { checkVideos, LIMITS } from '../../scripts/check-videos.ts';

const PUB = join(import.meta.dirname, 'fixtures/video/public');
const entry = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  kind: 'loop',
  src: `/video/${id}.mp4`,
  poster: `/video/${id}.webp`,
  width: 540,
  height: 960,
  duration: 3,
  hasAudio: false,
  title: { uk: 'Назва', ru: 'Название' },
  caption: { uk: 'Підпис', ru: 'Подпись' },
  ...over,
});
const all = [entry('silent-01'), entry('audio-01', { hasAudio: true }), entry('nofast-01')];
const only = (errors: string[], re: RegExp) => errors.filter((e) => !/nofast-01/.test(e) || re.test(e));

test('check-videos: усе на місці — без помилок (крім навмисного nofast)', () => {
  const errors = checkVideos(all, PUB);
  assert.deepEqual(errors, [
    'nofast-01: /video/nofast-01.mp4 — moov не на початку файлу (потрібен +faststart, інакше iOS чекає весь файл)',
  ]);
});

test('check-videos: відсутній файл', () => {
  const errors = checkVideos([...all, entry('missing-01')], PUB);
  assert.ok(
    errors.some((e) => /missing-01: src \/video\/missing-01\.mp4 — файлу немає/.test(e)),
    errors.join('\n'),
  );
  assert.ok(errors.some((e) => /missing-01: poster/.test(e)));
});

test('check-videos: сирота в public/video/', () => {
  const errors = only(checkVideos([entry('silent-01')], PUB), /сирота/);
  assert.ok(
    errors.includes('public/video/audio-01.mp4 — немає в content/videos.json (сирота)'),
    errors.join('\n'),
  );
});

test('check-videos: перевищення розміру', () => {
  // silent-01.mp4 — 142 Б, audio-01.mp4 — 184 Б
  const errors = checkVideos(all, PUB, { ...LIMITS, loop: 160 });
  assert.ok(
    errors.some((e) => /audio-01: \/video\/audio-01\.mp4 — .* ліміт/.test(e)),
    errors.join('\n'),
  );
  assert.ok(!errors.some((e) => /silent-01.*ліміт/.test(e)));
});

test('check-videos: аудіо при hasAudio: false', () => {
  const errors = checkVideos([entry('silent-01'), entry('audio-01'), entry('nofast-01')], PUB);
  assert.ok(
    errors.includes('audio-01: hasAudio: false, але в /video/audio-01.mp4 є аудіодоріжка'),
    errors.join('\n'),
  );
  assert.ok(!errors.some((e) => /silent-01/.test(e)));
});

test('check-videos: схема — обидві мови, kind', () => {
  const errors = checkVideos(
    [entry('silent-01', { title: { uk: 'Назва', ru: ' ' } }), entry('x', { kind: 'gif' })],
    PUB,
  );
  assert.ok(
    errors.some((e) => /0\.title\.ru/.test(e)),
    errors.join('\n'),
  );
  assert.ok(errors.some((e) => /1\.kind/.test(e)));
});

test('check-videos: id унікальний', () => {
  const errors = checkVideos([...all, entry('silent-01')], PUB);
  assert.ok(
    errors.some((e) => /«silent-01» повторюється/.test(e)),
    errors.join('\n'),
  );
});
