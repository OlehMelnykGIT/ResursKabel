import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchPrices, unplacedNew, type PriceMatch } from '../../src/lib/price-match.ts';
import type { PriceItem } from '../../src/lib/prices-schema.ts';

/** Сторінки цін беруть позиції за ID: зміна назв у таблиці не міняє складу сторінок. */
const json = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;
const metals = json<{ slug: string; tables: { match: PriceMatch[] }[] }[]>('content/metal_prices.json');
const all = metals.flatMap((m) => m.tables.flatMap((t) => t.match));

const item = (id: string, group: string, sort: number, name = id, visible = true) =>
  ({ id, group, sort, visible, name: { uk: name, ru: name } }) as PriceItem;

test('зміна назв не змінює позицій на жодній сторінці ціни', () => {
  const items = json<{ items: PriceItem[] }>('content/prices.json').items;
  const renamed = items.map((i) => ({ ...i, name: { uk: `Нова ${i.id}`, ru: `Новая ${i.id}` } }));
  for (const m of metals)
    for (const t of m.tables) {
      const ids = matchPrices(items, t.match).map((i) => i.id);
      assert.ok(ids.length > 0, m.slug);
      assert.deepEqual(
        matchPrices(renamed, t.match).map((i) => i.id),
        ids,
        m.slug,
      );
    }
});

test('кожен ID — лише в одній таблиці', () => {
  const ids = all.flatMap((m) => ('ids' in m ? m.ids : []));
  assert.deepEqual(
    ids.filter((id, n) => ids.indexOf(id) !== n),
    [],
  );
});

test('порядок — правила файла, далі «порядок» таблиці; приховані й відсутні пропущено', () => {
  const items = [
    item('b', 'x', 2),
    item('a', 'x', 1),
    item('c', 'x', 0, 'c', false),
    item('d', 'y', 1),
    item('e', 'z', 1),
  ];
  assert.deepEqual(
    matchPrices(items, [{ group: 'y' }, { ids: ['b', 'c', 'a', 'немає'] }]).map((i) => i.id),
    ['d', 'a', 'b'],
  );
});

test('нова позиція поза сторінками: підказка лише для груп, які там є', () => {
  const items = [
    item('metal-01', 'x', 1),
    item('p-0001', 'x', 2),
    item('p-0002', 'other', 1),
    item('metal-17', 'x', 3),
    item('p-0003', 'cable', 1),
  ];
  assert.deepEqual(
    unplacedNew(items, [{ ids: ['metal-01'] }, { group: 'cable' }]).map((i) => i.id),
    ['p-0001'],
  );
});
