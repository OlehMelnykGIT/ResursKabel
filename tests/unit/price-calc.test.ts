import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcTotal, parseWeight } from '../../src/lib/price-calc.ts';

const plain = (s: string) => s.replace(/\s/g, ' ');

test('parseWeight: кома, пробіли, «кг»; сміття — null', () => {
  assert.equal(parseWeight('300'), 300);
  assert.equal(parseWeight(' 1 250,5 кг'), 1250.5);
  for (const bad of ['', '0', '-5', 'сто', '1e9', '1,2,3', '2000000'])
    assert.equal(parseWeight(bad), null, bad);
});

test('calcTotal: одна ціна, діапазон, лише «від» або «до»', () => {
  assert.equal(plain(calcTotal(100, 465, 465, 'uk')), '46 500 грн');
  assert.equal(plain(calcTotal(100, 80, 200, 'uk')), '8 000–20 000 грн');
  assert.equal(plain(calcTotal(2.5, 317, 317, 'uk')), '793 грн');
  assert.equal(plain(calcTotal(100, 20, undefined, 'uk')), 'від 2 000 грн');
  assert.equal(plain(calcTotal(100, 20, undefined, 'ru')), 'от 2 000 грн');
  assert.equal(plain(calcTotal(100, undefined, 50, 'uk')), 'до 5 000 грн');
});
