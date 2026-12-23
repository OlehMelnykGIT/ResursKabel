import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Згенеровані дані карти (npm run build:map): контур — державний кордон з Кримом, лише один <path>,
 * ≤ 25 КБ; усі міста й контрольні точки Криму — усередині контуру (перевірка в координатах SVG).
 */
const ROOT = join(import.meta.dirname, '../..');
const SVG = join(ROOT, 'src/assets/ukraine-map.svg');
const svg = readFileSync(SVG, 'utf8');
const data = JSON.parse(readFileSync(join(ROOT, 'src/data/cities.projected.json'), 'utf8')) as {
  checks: Record<string, [number, number]>;
  cities: { id: string; x: number; y: number }[];
};

/** Кільця з d="M…L…Z" (geoPath з digits) */
function rings(d: string): [number, number][][] {
  return d
    .split('M')
    .filter(Boolean)
    .map((part) =>
      part
        .replace(/Z/g, '')
        .split('L')
        .map((p) => p.split(',').map(Number) as [number, number]),
    );
}
/** Even-odd: точка всередині, якщо промінь перетинає межі непарну кількість разів */
function inside([x, y]: [number, number], rs: [number, number][][]): boolean {
  let c = false;
  for (const r of rs) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i]!;
      const [xj, yj] = r[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
  }
  return c;
}

const paths = [...svg.matchAll(/<path d="([^"]+)"/g)];
const rs = rings(paths[0]![1]!);

test('карта: один <path> (лише кордон, без ліній фронту чи зон), ≤ 25 КБ, з ліцензією джерела', () => {
  assert.equal(paths.length, 1);
  assert.ok(statSync(SVG).size <= 25 * 1024, `${statSync(SVG).size} Б`);
  assert.match(svg, /Natural Earth.*ne_10m_admin_0_countries_ukr.*public domain/);
  assert.match(svg, /viewBox="0 0 1000 680"/);
});

test('карта: Севастополь і Сімферополь — усередині контуру (Крим — Україна)', () => {
  assert.ok(inside(data.checks.sevastopol!, rs), 'Севастополь');
  assert.ok(inside(data.checks.simferopol!, rs), 'Сімферополь');
});

test('карта: усі міста — усередині контуру; точка поза картою — ні', () => {
  for (const c of data.cities) assert.ok(inside([c.x, c.y], rs), c.id);
  assert.ok(!inside([5, 5], rs));
  assert.ok(!inside([995, 675], rs));
});
