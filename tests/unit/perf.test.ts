import assert from 'node:assert/strict';
import test from 'node:test';
import { overloaded, percentile, summarize } from '../../scripts/lib/stats.ts';

const ok = (ms: number) => ({ ok: true, ms, bytes: 1 });
const bad = (ms: number) => ({ ok: false, ms, bytes: 0, error: 'HTTP 503' });

test('percentile: найближчий ранг, порядок не важливий, порожній список — 0', () => {
  const v = [50, 10, 40, 20, 30];
  assert.equal(percentile(v, 50), 30);
  assert.equal(percentile(v, 95), 50);
  assert.equal(percentile([], 95), 0);
  assert.deepEqual(v, [50, 10, 40, 20, 30]);
});

test('summarize: швидкі помилки не покращують час; rps — лише успішні', () => {
  const s = summarize([ok(100), ok(300), bad(1), bad(1)], 1000);
  assert.deepEqual(s, { count: 4, errors: 2, p50: 100, p95: 300, max: 300, rps: 2 });
});

test('overloaded: понад 5% помилок або p95 понад межу', () => {
  const many = Array.from({ length: 19 }, () => ok(100));
  assert.equal(overloaded(summarize([...many, bad(1)], 1000), 3000), false);
  assert.equal(overloaded(summarize([...many, bad(1), bad(1)], 1000), 3000), true);
  assert.equal(overloaded(summarize([ok(3001)], 1000), 3000), true);
});
