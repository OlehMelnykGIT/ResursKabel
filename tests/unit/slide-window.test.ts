import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dotWindow } from '../../src/lib/slide-window.ts';

test('dotWindow: до 10 крапок — усі', () => {
  assert.deepEqual(dotWindow(10, 7), [0, 9]);
  assert.deepEqual(dotWindow(3, 0), [0, 2]);
});

test('dotWindow: більше 10 — 5 найближчих до активної, на краях притиснуто', () => {
  assert.deepEqual(dotWindow(12, 0), [0, 4]);
  assert.deepEqual(dotWindow(12, 1), [0, 4]);
  assert.deepEqual(dotWindow(12, 6), [4, 8]);
  assert.deepEqual(dotWindow(12, 10), [7, 11]);
  assert.deepEqual(dotWindow(12, 11), [7, 11]);
});
