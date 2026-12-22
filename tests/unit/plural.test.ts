import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plural, pluralText } from '../../src/lib/plural.ts';

const UK = ['позиція', 'позиції', 'позицій'] as const;
const RU = ['позиция', 'позиции', 'позиций'] as const;
const cases: [number, 0 | 1 | 2][] = [
  [0, 2],
  [1, 0],
  [2, 1],
  [4, 1],
  [5, 2],
  [11, 2],
  [12, 2],
  [14, 2],
  [21, 0],
  [22, 1],
  [25, 2],
  [101, 0],
  [111, 2],
  [112, 2],
  [122, 1],
];

test('plural: українська', () => {
  for (const [n, i] of cases) assert.equal(plural(n, UK), UK[i], String(n));
});

test('plural: російська', () => {
  for (const [n, i] of cases) assert.equal(plural(n, RU), RU[i], String(n));
});

test('pluralText: «22 позиції», «16 позицій», «1 позиція»', () => {
  assert.equal(pluralText(22, 'позиція|позиції|позицій'), '22 позиції');
  assert.equal(pluralText(16, 'позиція|позиції|позицій'), '16 позицій');
  assert.equal(pluralText(1, 'позиция|позиции|позиций'), '1 позиция');
});
